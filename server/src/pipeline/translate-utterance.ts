import {
  AI_DISCLOSURE,
  APPOINTMENT_WARNING,
  HELD_SPOKEN_WARNING,
  PLEASE_REPEAT,
  type ClientMessage,
  type Language,
  type Tone,
  type TranslationPayload,
} from '@volingo/shared';
import type { SpeechSynthesizer, Translator } from '../providers/types.ts';
import type { LatencyLog, LatencySample } from './metrics.ts';
import { keyFacts } from './facts.ts';
import { glossaryFor } from './glossary.ts';
import { review } from './reviewer.ts';
import { detectTone, punctuateForTone } from './tone.ts';
import { toSpokenEgyptian } from './spoken-arabic.ts';
import type { Member, Room } from './room.ts';

type Utterance = Extract<ClientMessage, { type: 'utterance' }>;

export interface PipelineDeps {
  translator: Translator;
  synthesizer: SpeechSynthesizer;
  latency: LatencyLog;
  minAsrConfidence: number;
  /** Logs timings and ids only, never text. */
  log: (obj: Record<string, unknown>, msg: string) => void;
  now?: () => number;
}

interface PendingPlayback {
  sample: LatencySample;
  speechEndedAt: number;
  sentAt: number;
  expires: NodeJS.Timeout;
}

const TRANSLATE_TIMEOUT_MS = 8000;

const toBase64 = (b: Buffer | null) => (b ? b.toString('base64') : null);

export class TranslationPipeline {
  private readonly deps: PipelineDeps;
  private readonly now: () => number;
  // Keyed by utterance id: waiting for the listener to report playback start.
  private readonly pending = new Map<string, PendingPlayback>();
  // Voice of the app's own sentences, which never change.
  private readonly phrases = new Map<string, Buffer>();

  constructor(deps: PipelineDeps) {
    this.deps = deps;
    this.now = deps.now ?? Date.now;
  }

  /** Spoken + written AI disclosure, in the member's own language. */
  async disclose(member: Member, room?: Room): Promise<void> {
    const { language, gender } = member.participant;
    const text =
      room?.mode === 'appointment'
        ? `${AI_DISCLOSURE[language]} ${APPOINTMENT_WARNING[language]}`
        : AI_DISCLOSURE[language];
    const audio =
      member.participant.access === 'text-only'
        ? null
        : await this.fixedPhrase(text, language, gender === 'male' ? 'female' : 'male');
    member.conn?.send({ type: 'disclosure', text, audio: toBase64(audio) });
  }

  /**
   * Runs one utterance through review -> translate -> review -> TTS. Work
   * starts at once, but delivery waits for the speaker's earlier utterances,
   * so the listener always hears them in the order they were spoken.
   */
  handle(speaker: Member, listener: Member, msg: Utterance, room?: Room): Promise<void> {
    const receivedAt = this.now();
    const work = this.process(speaker, listener, msg, receivedAt, room);
    const delivered = speaker.deliveryChain.then(async () => {
      const deliver = await work;
      deliver();
    });
    speaker.deliveryChain = delivered.catch(() => undefined);
    return delivered;
  }

  playbackStarted(id: string, at: number): void {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.expires);
    this.pending.delete(id);
    p.sample.deliveryMs = Math.max(0, at - p.sentAt);
    p.sample.endToEndMs = Math.max(0, at - p.speechEndedAt);
    this.deps.latency.add(p.sample);
    this.deps.log({ event: 'latency', ...p.sample }, 'utterance latency');
  }

  private async process(
    speaker: Member,
    listener: Member,
    msg: Utterance,
    receivedAt: number,
    room?: Room,
  ): Promise<() => void> {
    const source = speaker.participant.language;
    const target = listener.participant.language;
    const direction = `${source}->${target}` as const;

    // 1. Low ASR confidence: do not guess, ask the speaker to repeat.
    if (msg.confidence !== null && msg.confidence < this.deps.minAsrConfidence) {
      this.deps.log(
        { event: 'please-repeat', id: msg.id, direction, confidence: msg.confidence },
        'low ASR confidence',
      );
      const text = PLEASE_REPEAT[source];
      const audio =
        speaker.participant.access === 'text-only'
          ? null
          : await this.fixedPhrase(text, source, 'female');
      return () =>
        speaker.conn?.send({ type: 'please-repeat', id: msg.id, text, audio: toBase64(audio) });
    }

    // 2. Translation.
    const glossary = glossaryFor(
      msg.text,
      speaker.participant.glossary,
      listener.participant.glossary,
    );
    const t0 = this.now();
    let result;
    try {
      result = await this.deps.translator.translate(
        {
          text: msg.text,
          alternatives: msg.alternatives,
          source,
          target,
          speakerGender: speaker.participant.gender,
          listenerGender: listener.participant.gender,
          formality:
            listener.participant.language === 'fr-FR'
              ? listener.participant.formality
              : speaker.participant.formality,
          context: room?.history.map((t) => ({
            bySpeaker: t.speakerId === speaker.clientId,
            original: t.original,
            translation: t.translation,
          })),
          ...(glossary.length ? { glossary } : {}),
          ...(room?.mode === 'customer-service'
            ? { serviceRole: speaker.participant.role ?? 'customer' }
            : {}),
        },
        AbortSignal.timeout(TRANSLATE_TIMEOUT_MS),
      );
    } catch (err) {
      this.deps.log(
        { event: 'translate-failed', id: msg.id, direction, error: String(err) },
        'translation failed',
      );
      const text = PLEASE_REPEAT[source];
      return () => speaker.conn?.send({ type: 'please-repeat', id: msg.id, text, audio: null });
    }
    const t1 = this.now();

    room?.remember({
      speakerId: speaker.clientId,
      original: msg.text,
      translation: result.translation,
    });
    // Only when both people agreed to a summary (in memory, gone with the room).
    room?.keepForSummary({ language: source, original: msg.text, translation: result.translation });

    // 3. Internal reviewer.
    const outcome = review({
      original: msg.text,
      confidence: msg.confidence,
      result,
      glossary,
      target,
    });
    const t2 = this.now();

    // 4. Speech. Approved translations are streamed: the listener's phone
    // starts playing on the first chunk instead of waiting for the whole MP3.
    // Held ones are synthesized in full, so "play anyway" is instant.
    // Text-only listeners (hearing loss) get captions and no voice: no TTS at all.
    // Audio-only listeners (low vision) cannot see a held warning, so a held
    // translation is synthesized with a spoken warning in front of it.
    const gender = speaker.participant.gender;
    const access = listener.participant.access ?? 'standard';
    // Optional tone carry-over (the speaker's choice): no model call, just
    // punctuation and prosody, so it adds no delay.
    const tone: Tone | undefined = speaker.participant.carryTone
      ? detectTone(msg.text, result.translation, source)
      : undefined;
    const said = tone ? punctuateForTone(result.translation, tone, target) : result.translation;
    const withWarning =
      access === 'audio-only' && !outcome.approved
        ? `${HELD_SPOKEN_WARNING[target]} ${said}`
        : said;
    // The Arabic voice reads digits in formal Arabic ("مئتان وخمسون"); give it
    // the words an Egyptian would say. Captions keep the digits.
    const spoken = target === 'ar-EG' ? toSpokenEgyptian(withWarning) : withWarning;
    const stream =
      outcome.approved && access !== 'text-only'
        ? await this.openSpeechStream(spoken, target, gender, msg.id, tone)
        : null;
    const audio =
      stream || access === 'text-only'
        ? null
        : await this.safeSynthesize(spoken, target, gender, tone);
    // With streaming, this is the time to the first audio chunk.
    const t3 = this.now();

    const payload: TranslationPayload = {
      id: msg.id,
      original: msg.text,
      translation: result.translation,
      sourceLanguage: source,
      targetLanguage: target,
      // Appointment mode: every sentence carries the automatic-translation note.
      sensitive: outcome.sensitive || room?.mode === 'appointment',
      warnings: outcome.warnings,
      ...(tone ? { tone } : {}),
    };
    // Only reviewer-approved sentences: a pinned fact must be a checked one.
    const facts = outcome.approved ? keyFacts(msg.text, result) : [];
    if (facts.length) payload.facts = facts;

    const sample: LatencySample = {
      direction,
      asrMs: Math.max(0, msg.recognizedAt - msg.speechEndedAt),
      uplinkMs: Math.max(0, receivedAt - msg.recognizedAt),
      translateMs: t1 - t0,
      reviewMs: t2 - t1,
      ttsMs: t3 - t2,
      deliveryMs: null,
      endToEndMs: null,
      at: new Date(receivedAt).toISOString(),
    };
    this.deps.log(
      {
        event: 'translated',
        id: msg.id,
        direction,
        held: !outcome.approved,
        sensitive: outcome.sensitive,
        warnings: outcome.warnings.map((w) => w.kind),
      },
      'utterance translated',
    );

    return () => {
      const sentAt = this.now();
      // Only auto-played translations count for latency; held ones wait on a person.
      if (outcome.approved) {
        this.pending.set(msg.id, {
          sample,
          speechEndedAt: msg.speechEndedAt,
          sentAt,
          expires: setTimeout(() => this.pending.delete(msg.id), 60_000).unref(),
        });
      }
      if (stream) {
        listener.conn?.send({ type: 'peer-translation', payload, audio: null, streamed: true });
        void this.forwardAudio(listener, msg.id, stream);
      } else {
        listener.conn?.send({ type: 'peer-translation', payload, audio: toBase64(audio) });
      }
      speaker.conn?.send({ type: 'own-translation', payload });
    };
  }

  /**
   * Starts streamed synthesis and waits for its first chunk. Null when the
   * provider cannot stream or fails before any audio: the caller then falls
   * back to one whole MP3.
   */
  private async openSpeechStream(
    text: string,
    language: Language,
    gender: 'male' | 'female',
    id: string,
    tone?: Tone,
  ): Promise<{ first: Buffer; rest: AsyncIterator<Buffer> } | null> {
    const synth = this.deps.synthesizer;
    if (!synth.synthesizeStream) return null;
    try {
      const rest = (await synth.synthesizeStream(text, language, gender, tone))[
        Symbol.asyncIterator
      ]();
      const first = await rest.next();
      return first.done ? null : { first: first.value, rest };
    } catch (err) {
      this.deps.log({ event: 'tts-stream-failed', id, error: String(err) }, 'streamed TTS failed');
      return null;
    }
  }

  /** Sends each audio chunk to the listener as soon as it arrives, then an end marker. */
  private async forwardAudio(
    listener: Member,
    id: string,
    stream: { first: Buffer; rest: AsyncIterator<Buffer> },
  ): Promise<void> {
    const send = (data: string, last: boolean) =>
      listener.conn?.send({ type: 'audio-chunk', id, data, last });
    send(stream.first.toString('base64'), false);
    try {
      for (let next = await stream.rest.next(); !next.done; next = await stream.rest.next()) {
        send(next.value.toString('base64'), false);
      }
    } catch (err) {
      // Whatever arrived still plays; the end marker below closes the clip.
      this.deps.log({ event: 'tts-stream-broken', id, error: String(err) }, 'streamed TTS cut');
    }
    send('', true);
  }

  /** Pays for each of the app's own sentences once, not at every join. */
  private async fixedPhrase(text: string, language: Language, gender: 'male' | 'female') {
    const key = `${language}|${gender}|${text}`;
    const known = this.phrases.get(key);
    if (known) return known;
    const audio = await this.safeSynthesize(text, language, gender);
    if (audio) this.phrases.set(key, audio);
    return audio;
  }

  private async safeSynthesize(
    text: string,
    language: Language,
    gender: 'male' | 'female',
    tone?: Tone,
  ) {
    try {
      return await this.deps.synthesizer.synthesize(text, language, gender, tone);
    } catch (err) {
      // Captions still go through; the listener just gets no audio.
      this.deps.log(
        { event: 'tts-failed', language, error: String(err) },
        'speech synthesis failed',
      );
      return null;
    }
  }
}
