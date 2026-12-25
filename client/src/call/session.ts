import {
  AGENT_QUICK_REPLIES,
  APPOINTMENT_WARNING,
  AUTOMATIC_TRANSLATION_NOTE,
  CALL_CARD_TEXT,
  callModeOf,
  type FeedbackInput,
  type FeedbackIssue,
  type KeyFact,
  type Language,
  type Participant,
  type ReviewWarning,
  type ServerMessage,
  type SummaryState,
  type TranslationPayload,
} from '@volingo/shared';
import { ServerClock } from './clock.ts';
import { LimitError } from './limit-error.ts';
import { AudioChunks, TranslationPlayer, type OriginalVoice } from './player.ts';
import { ORIGINAL_VOICE_KEY, clientId, saveFeedbackKey } from '../keys.ts';
import type { RecognizedUtterance, Recognizer } from './recognizer.ts';
import { Signaling } from './signaling.ts';

export type Phase =
  | 'connecting' // opening the socket / joining
  | 'waiting' // alone in the room, waiting for the other person
  | 'consent' // the AI disclosure is shown, waiting for this person's answer
  | 'live' // both accepted: translation is running
  | 'ended'
  | 'room-full';

export interface Caption {
  id: string;
  mine: boolean;
  original: string;
  translation: string | null;
  sensitive: boolean;
  warnings: ReviewWarning[];
  tone?: TranslationPayload['tone'];
  status: 'translating' | 'played' | 'held' | 'ignored' | 'repeat';
  /** Kept for held translations so "Play anyway" can play them. */
  audio?: string | null;
}

export interface CallState {
  phase: Phase;
  online: boolean;
  peer: Participant | null;
  peerConsented: boolean;
  rtc: RTCPeerConnectionState | 'idle';
  captions: Caption[];
  partial: string;
  playing: boolean;
  disclosure: string | null;
  endedReason: string | null;
  micOn: boolean;
  camOn: boolean;
  /** The other person's own voice: quiet between translations, or off. */
  originalVoice: OriginalVoice;
  speechMode: 'azure' | 'typing-only';
  notice: string | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  /** Consented call summary: where it stands, and the text once made. */
  summary: { state: SummaryState; busy: boolean; text: string | null; error: string | null };
  /** Checked numbers, times, names and addresses from the whole call. */
  facts: (KeyFact & { mine: boolean })[];
  /** Set once someone asked for a human interpreter (appointment mode). */
  interpreter: { byMe: boolean; contact: string | null } | null;
  /** When the current live stretch started (Date.now()), for the call timer. */
  liveSince: number | null;
}

/** What the post-call feedback screen needs to know about the call. */
export interface CallSummary {
  wasLive: boolean;
  durationSec: number;
  translations: number;
  peerLanguage: Language | null;
  /** The consented summary, if one was made during the call. */
  summaryText: string | null;
}

const MAX_CAPTIONS = 60;

/**
 * One call, from joining the room to hanging up: WebRTC media (path 1), and
 * speech recognition -> server translation -> translated playback (path 2).
 * The two paths are independent: the video keeps going if translation fails.
 */
export class CallSession {
  private state: CallState;
  private readonly listeners = new Set<() => void>();
  private readonly signaling: Signaling;
  private readonly clock = new ServerClock();
  private readonly player: TranslationPlayer;
  private recognizer: Recognizer | null = null;
  private pc: RTCPeerConnection | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private iceServers: RTCIceServer[] = [];
  private pingTimer: number | null = null;
  private seq = 0;
  private liveMs = 0;
  /** How long the call had already been live when this phone rejoined it. */
  private resumeLiveMs = 0;
  private translations = 0;
  private lastPeerLanguage: Language | null = null;
  /** Streamed translations whose audio is still arriving, by utterance id. */
  private readonly audioStreams = new Map<string, AudioChunks>();

  private readonly roomId: string;
  private readonly me: Participant;

  /** Called when the other person speaks a language this call cannot pair with mine. */
  private readonly onLanguageClash: ((peerLanguage: Language) => void) | undefined;

  constructor(
    roomId: string,
    me: Participant,
    localStream: MediaStream,
    onLanguageClash?: (peerLanguage: Language) => void,
  ) {
    this.roomId = roomId;
    this.me = me;
    this.onLanguageClash = onLanguageClash;
    this.state = {
      phase: 'connecting',
      online: false,
      peer: null,
      peerConsented: false,
      rtc: 'idle',
      captions: [],
      partial: '',
      playing: false,
      disclosure: null,
      endedReason: null,
      micOn: true,
      camOn: true,
      originalVoice: localStorage.getItem(ORIGINAL_VOICE_KEY) === 'off' ? 'off' : 'low',
      speechMode: 'typing-only',
      notice: null,
      localStream,
      remoteStream: null,
      interpreter: null,
      facts: [],
      summary: { state: 'off', busy: false, text: null, error: null },
      liveSince: null,
    };
    this.player = new TranslationPlayer((playing) => this.set({ playing }));
    this.player.setOriginalVoice(this.state.originalVoice);
    this.player.unlock(); // the constructor runs inside the Join tap
    void this.loadIceServers();
    this.signaling = new Signaling({
      onOpen: () => this.join(),
      onMessage: (m) => this.onServerMessage(m),
      onStatus: (online) => this.set({ online }),
    });
  }

  // ---- store plumbing for React (useSyncExternalStore) --------------------

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getState = () => this.state;

  private set(patch: Partial<CallState>): void {
    // Keep the live-time total right whenever the phase changes.
    if (patch.phase && patch.phase !== this.state.phase) {
      if (patch.phase === 'live') {
        // Back in a call that was already running (after a reload): keep the timer going.
        patch.liveSince = Date.now() - this.resumeLiveMs;
        this.resumeLiveMs = 0;
      } else if (this.state.liveSince !== null) {
        this.liveMs += Date.now() - this.state.liveSince;
        patch.liveSince = null;
      }
    }
    if (patch.peer) this.lastPeerLanguage = patch.peer.language;
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  private upsertCaption(id: string, patch: Partial<Caption> & { mine: boolean }): void {
    const list = this.state.captions;
    const i = list.findIndex((c) => c.id === id && c.mine === patch.mine);
    const next =
      i === -1
        ? [
            ...list,
            {
              id,
              original: '',
              translation: null,
              sensitive: false,
              warnings: [],
              status: 'translating',
              ...patch,
            } as Caption,
          ].slice(-MAX_CAPTIONS)
        : list.map((c, j) => (j === i ? { ...c, ...patch } : c));
    this.set({ captions: next });
  }

  // ---- user actions -------------------------------------------------------

  setRemoteElement(el: HTMLMediaElement | null): void {
    this.player.setRemoteElement(el);
  }

  answerConsent(accepted: boolean): void {
    this.signaling.send({ type: 'consent', accepted });
    if (accepted) {
      this.set({ disclosure: null });
      this.maybeGoLive();
    } else {
      this.end('You declined the AI-translated call.');
    }
  }

  toggleMic(): void {
    const micOn = !this.state.micOn;
    this.state.localStream?.getAudioTracks().forEach((t) => (t.enabled = micOn));
    // The recogniser uses its own clone of the track, so stop it too.
    if (!micOn) this.stopRecognizer();
    else if (this.state.phase === 'live') void this.startRecognizer();
    this.set({ micOn });
  }

  /** Switches the other person's original voice between quiet and off. */
  toggleOriginalVoice(): void {
    const originalVoice: OriginalVoice = this.state.originalVoice === 'off' ? 'low' : 'off';
    localStorage.setItem(ORIGINAL_VOICE_KEY, originalVoice);
    this.player.setOriginalVoice(originalVoice);
    this.set({ originalVoice });
  }

  toggleCam(): void {
    const camOn = !this.state.camOn;
    this.state.localStream?.getVideoTracks().forEach((t) => (t.enabled = camOn));
    this.set({ camOn });
  }

  /** Stops translated audio now, so this person can talk (turn-taking). */
  skipPlayback(): void {
    this.player.skip();
  }

  /** Text fallback (and the only input in mock mode). */
  sendTyped(text: string): void {
    const now = Date.now();
    this.sendUtterance({ text, confidence: null, speechEndedAt: now, recognizedAt: now });
  }

  playHeld(id: string): void {
    const c = this.state.captions.find((x) => x.id === id && !x.mine);
    if (!c) return;
    this.upsertCaption(id, { mine: false, status: 'played' });
    this.player.enqueue({ id, audioBase64: c.audio ?? null });
  }

  /** Ask for (or agree to) a call summary; false declines or stops it. */
  summaryConsent(accepted: boolean): void {
    this.signaling.send({ type: 'summary-consent', accepted });
  }

  makeSummary(): void {
    this.set({ summary: { ...this.state.summary, busy: true, error: null } });
    this.signaling.send({ type: 'summary-make' });
  }

  requestInterpreter(): void {
    this.signaling.send({ type: 'interpreter-request' });
  }

  hangUp(): void {
    this.signaling.send({ type: 'leave' });
    this.end('You left the call.');
  }

  // ---- internals ------------------------------------------------------------

  private async loadIceServers(): Promise<void> {
    try {
      const res = await fetch('/api/ice-servers');
      if (!res.ok) throw new Error(String(res.status));
      this.iceServers = ((await res.json()) as { iceServers: RTCIceServer[] }).iceServers;
    } catch {
      this.iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    }
  }

  private join(): void {
    this.signaling.send({
      type: 'join',
      roomId: this.roomId,
      clientId: clientId(),
      participant: this.me,
    });
    this.syncClock();
    if (this.pingTimer === null)
      this.pingTimer = window.setInterval(() => this.syncClock(), 20_000);
  }

  private syncClock(): void {
    for (let i = 0; i < 4; i++) {
      setTimeout(() => this.signaling.send({ type: 'ping', clientTime: Date.now() }), i * 250);
    }
  }

  private onServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'pong':
        this.clock.onPong(msg.clientTime, msg.serverTime);
        return;
      case 'joined':
        this.resumeLiveMs = msg.liveForMs ?? 0;
        this.set({ peer: msg.peer });
        if (this.state.phase === 'connecting')
          this.set({ phase: msg.peer ? 'consent' : 'waiting' });
        return;
      case 'room-full':
        this.end('This call already has two people.', 'room-full');
        return;
      case 'language-clash':
        this.end('The other person speaks the same language as you.');
        this.onLanguageClash?.(msg.peerLanguage);
        return;
      case 'peer-joined':
        // The person already in the room starts (or restarts) the WebRTC call.
        this.set({ peer: msg.peer, notice: null });
        if (this.state.phase === 'waiting') this.set({ phase: 'consent' });
        void this.makeOffer();
        return;
      case 'disclosure':
        this.set({ disclosure: msg.text, phase: this.state.phase === 'live' ? 'live' : 'consent' });
        if (msg.audio) this.player.enqueue({ id: 'disclosure', audioBase64: msg.audio });
        return;
      case 'peer-consent':
        this.set({ peerConsented: msg.accepted });
        this.maybeGoLive();
        return;
      case 'peer-left':
        if (msg.reason === 'refused') {
          this.end('The other person declined the AI-translated call.');
        } else {
          this.closePeerConnection();
          this.stopRecognizer();
          this.set({
            phase: 'waiting',
            peer: null,
            peerConsented: false,
            remoteStream: null,
            // The server forgets a pending or running summary when someone leaves.
            summary: { ...this.state.summary, state: 'off', busy: false },
            interpreter: null,
            notice:
              msg.reason === 'left'
                ? 'The other person ended the call. Share the link below to call again.'
                : 'The other person lost their connection.',
          });
        }
        return;
      case 'offer':
        void this.acceptOffer(msg.sdp);
        return;
      case 'answer':
        void this.pc
          ?.setRemoteDescription({ type: 'answer', sdp: msg.sdp })
          .then(() => this.flushIce());
        return;
      case 'ice-candidate':
        if (this.pc?.remoteDescription)
          void this.pc.addIceCandidate(msg.candidate).catch(() => undefined);
        else this.pendingIce.push(msg.candidate);
        return;
      case 'own-translation':
        this.translations++;
        this.pinFacts(msg.payload, true);
        this.upsertCaption(msg.payload.id, {
          mine: true,
          ...this.captionFields(msg.payload),
          status: 'played',
        });
        return;
      case 'peer-translation':
        this.translations++;
        this.pinFacts(msg.payload, false);
        this.onPeerTranslation(msg.payload, msg.audio, msg.streamed === true);
        return;
      case 'audio-chunk': {
        const stream = this.audioStreams.get(msg.id);
        stream?.push(msg.data, msg.last);
        if (msg.last) this.audioStreams.delete(msg.id);
        return;
      }
      case 'please-repeat':
        this.upsertCaption(msg.id, { mine: true, translation: msg.text, status: 'repeat' });
        this.player.enqueue({ id: `repeat-${msg.id}`, audioBase64: msg.audio });
        return;
      case 'summary-state':
        this.set({ summary: { ...this.state.summary, state: msg.state } });
        return;
      case 'call-summary':
        this.set({
          summary: {
            ...this.state.summary,
            busy: false,
            text: msg.text ?? this.state.summary.text,
            error: msg.reason
              ? CALL_CARD_TEXT[this.me.language][
                  msg.reason === 'empty' ? 'summaryEmpty' : 'summaryFailed'
                ]
              : (msg.error ?? null),
          },
        });
        return;
      case 'interpreter-requested':
        this.set({ interpreter: { byMe: msg.byMe, contact: msg.contact } });
        return;
      case 'error':
        this.set({ notice: msg.message });
        return;
    }
  }

  private pinFacts(p: TranslationPayload, mine: boolean): void {
    if (!p.facts?.length) return;
    const known = new Set(this.state.facts.map((f) => f.translated));
    const fresh = p.facts.filter((f) => !known.has(f.translated)).map((f) => ({ ...f, mine }));
    if (fresh.length) this.set({ facts: [...this.state.facts, ...fresh].slice(-40) });
  }

  private captionFields(p: TranslationPayload) {
    return {
      original: p.original,
      translation: p.translation,
      sensitive: p.sensitive,
      warnings: p.warnings,
      tone: p.tone,
    };
  }

  private onPeerTranslation(p: TranslationPayload, audio: string | null, streamed: boolean): void {
    const held = p.warnings.length > 0;
    // The server streams only approved translations, so a streamed one plays now.
    const stream = streamed ? new AudioChunks() : undefined;
    if (stream) this.audioStreams.set(p.id, stream);
    this.upsertCaption(p.id, {
      mine: false,
      ...this.captionFields(p),
      status: held ? 'held' : 'played',
      audio: held ? audio : null,
    });
    // The reviewer wants a person to confirm first. Audio-only listeners cannot
    // see the button, so the server already put a spoken warning in front.
    if (held && this.me.access !== 'audio-only') return;
    if (held) this.upsertCaption(p.id, { mine: false, status: 'played' });
    if (this.me.access === 'text-only') navigator.vibrate?.(60);
    this.player.enqueue({
      id: p.id,
      audioBase64: audio,
      stream,
      onStart: () =>
        this.signaling.send({ type: 'playback-started', id: p.id, at: this.clock.now() }),
    });
  }

  private maybeGoLive(): void {
    if (
      this.state.disclosure === null &&
      this.state.peerConsented &&
      this.state.phase === 'consent'
    ) {
      this.set({ phase: 'live', notice: null });
      if (this.state.micOn) void this.startRecognizer();
    }
  }

  private async startRecognizer(): Promise<void> {
    if (this.recognizer || !this.state.localStream) return;
    // Loaded on demand: the Speech SDK is most of the bundle.
    const { Recognizer } = await import('./recognizer.ts');
    if (this.recognizer || !this.state.localStream) return;
    const rec = new Recognizer(
      this.state.localStream,
      this.me.language,
      {
        onUtterance: (u) => this.onRecognized(u),
        onPartial: (partial) => {
          if (!this.player.isPlaying) this.set({ partial });
        },
        onError: (detail) => this.set({ notice: `Speech recognition error: ${detail}` }),
      },
      (this.me.glossary ?? []).flatMap((g) => [g.term, g.translation]).filter(Boolean),
    );
    this.recognizer = rec;
    try {
      await rec.start();
      this.set({ speechMode: 'azure' });
    } catch (err) {
      this.recognizer = null;
      this.set({
        speechMode: 'typing-only',
        ...(err instanceof LimitError ? { notice: err.message } : {}),
      });
    }
  }

  private stopRecognizer(): void {
    this.recognizer?.stop();
    this.recognizer = null;
    this.set({ partial: '' });
  }

  private onRecognized(u: RecognizedUtterance): void {
    this.set({ partial: '' });
    // Turn-taking / feedback-loop rule: speech heard while a translation was
    // playing on this phone is not translated. It is most likely our own
    // speaker's output (echo); to talk over a translation, tap Skip first.
    if (this.player.overlapsPlayback(u.speechStartedAt, u.speechEndedAt)) {
      this.upsertCaption(`ignored-${++this.seq}`, {
        mine: true,
        original: u.text,
        status: 'ignored',
      });
      return;
    }
    this.sendUtterance(u);
  }

  private sendUtterance(u: {
    text: string;
    alternatives?: string[];
    confidence: number | null;
    speechEndedAt: number;
    recognizedAt: number;
  }): void {
    if (this.state.phase !== 'live') return;
    const id = `${clientId().slice(0, 8)}-${++this.seq}`;
    this.upsertCaption(id, { mine: true, original: u.text, status: 'translating' });
    this.signaling.send({
      type: 'utterance',
      id,
      text: u.text,
      alternatives: u.alternatives ?? [],
      confidence: u.confidence,
      speechEndedAt: this.clock.toServer(u.speechEndedAt),
      recognizedAt: this.clock.toServer(u.recognizedAt),
    });
  }

  // ---- WebRTC ---------------------------------------------------------------

  private newPeerConnection(): RTCPeerConnection {
    this.closePeerConnection();
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    this.pc = pc;
    this.pendingIce = [];
    this.state.localStream?.getTracks().forEach((t) => pc.addTrack(t, this.state.localStream!));
    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      this.signaling.send({
        type: 'ice-candidate',
        candidate: {
          candidate: e.candidate.candidate,
          sdpMid: e.candidate.sdpMid,
          sdpMLineIndex: e.candidate.sdpMLineIndex,
        },
      });
    };
    pc.ontrack = (e) => {
      this.set({ remoteStream: e.streams[0] ?? new MediaStream([e.track]) });
      // A track added to a stream already on screen: apply the voice level to it too.
      this.player.syncRemote();
    };
    pc.onconnectionstatechange = () => {
      this.set({ rtc: pc.connectionState });
      // Network changed (e.g. Wi-Fi -> mobile data): try to recover the media path.
      if (pc.connectionState === 'failed' && this.state.peer) void this.makeOffer(true);
    };
    return pc;
  }

  private async makeOffer(iceRestart = false): Promise<void> {
    const pc = iceRestart && this.pc ? this.pc : this.newPeerConnection();
    const offer = await pc.createOffer({ iceRestart });
    await pc.setLocalDescription(offer);
    this.signaling.send({ type: 'offer', sdp: offer.sdp ?? '' });
  }

  private async acceptOffer(sdp: string): Promise<void> {
    const existing = this.pc;
    const pc =
      existing &&
      existing.signalingState === 'stable' &&
      existing.connectionState !== 'closed' &&
      existing.remoteDescription
        ? existing // renegotiation / ICE restart on a live connection
        : this.newPeerConnection();
    await pc.setRemoteDescription({ type: 'offer', sdp });
    await this.flushIce();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    this.signaling.send({ type: 'answer', sdp: answer.sdp ?? '' });
  }

  private async flushIce(): Promise<void> {
    const pc = this.pc;
    if (!pc) return;
    const queued = this.pendingIce;
    this.pendingIce = [];
    for (const c of queued) await pc.addIceCandidate(c).catch(() => undefined);
  }

  private closePeerConnection(): void {
    this.pc?.close();
    this.pc = null;
    this.set({ rtc: 'idle' });
  }

  private end(reason: string, phase: Phase = 'ended'): void {
    this.stopRecognizer();
    this.player.skip();
    this.closePeerConnection();
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.signaling.close();
    this.state.localStream?.getTracks().forEach((t) => t.stop());
    this.set({ phase, endedReason: reason, localStream: null, remoteStream: null });
  }

  /** Call facts for the feedback screen (no call content). */
  get summary(): CallSummary {
    const live = this.liveMs + (this.state.liveSince ? Date.now() - this.state.liveSince : 0);
    return {
      wasLive: live > 0 || this.translations > 0,
      durationSec: Math.round(live / 1000),
      translations: this.translations,
      peerLanguage: this.lastPeerLanguage,
      summaryText: this.state.summary.text,
    };
  }

  async sendFeedback(rating: number, issues: FeedbackIssue[], comment: string): Promise<void> {
    const s = this.summary;
    const body: FeedbackInput = {
      roomId: this.roomId,
      rating,
      issues,
      comment,
      language: this.me.language,
      peerLanguage: s.peerLanguage,
      durationSec: s.durationSec,
      translations: s.translations,
    };
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Feedback failed: ${res.status}`);
    const { deleteKey } = (await res.json()) as { deleteKey: string };
    saveFeedbackKey(this.roomId, deleteKey);
  }

  /** The call's mode: a mode chosen by either person applies to both. */
  get mode() {
    return callModeOf(this.me, this.state.peer);
  }

  /** Quick replies when this person is the agent of a customer-service call. */
  get quickReplies(): string[] {
    return this.mode === 'customer-service' && this.me.role === 'agent'
      ? AGENT_QUICK_REPLIES[this.me.language]
      : [];
  }

  get appointmentWarning(): string {
    return APPOINTMENT_WARNING[this.me.language];
  }

  get access() {
    return this.me.access ?? 'standard';
  }

  /** The language this person speaks (for the call screen's language pair). */
  get language(): Language {
    return this.me.language;
  }

  /** Note shown on sensitive captions, in this person's own language. */
  get sensitiveNote(): string {
    return AUTOMATIC_TRANSLATION_NOTE[this.me.language];
  }
}
