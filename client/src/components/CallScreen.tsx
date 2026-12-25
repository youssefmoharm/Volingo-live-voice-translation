import { CALL_CARD_TEXT, isArabic, LANGUAGE_LABELS } from '@volingo/shared';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CallSession, CallState } from '../call/session.ts';
import { Captions } from './Captions.tsx';
import { CallEnded, formatDuration } from './Feedback.tsx';
import {
  CamIcon,
  CamOffIcon,
  CheckIcon,
  ClockIcon,
  CopyIcon,
  FileTextIcon,
  HeadsetIcon,
  KeyboardIcon,
  LanguagesIcon,
  MedicalIcon,
  MicIcon,
  MicOffIcon,
  PhoneDownIcon,
  SendIcon,
  ShareIcon,
  UserIcon,
  VolumeIcon,
  VolumeOffIcon,
} from './icons.tsx';
import { KeyFacts } from './KeyFacts.tsx';
import { SummaryPanel } from './SummaryPanel.tsx';
import {
  Badge,
  Button,
  buttonClass,
  Callout,
  card,
  cx,
  EmergencyNotice,
  inputClass,
  LanguagePair,
  StatusDot,
  type Tone,
} from './ui.tsx';

function Video(props: {
  stream: MediaStream | null;
  muted?: boolean;
  mirror?: boolean;
  className: string;
  onElement?: (el: HTMLVideoElement | null) => void;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const [blocked, setBlocked] = useState(false);
  const { stream, onElement } = props;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream;
    onElement?.(el);
    // Autoplay with sound can be refused; then ask for one tap.
    if (stream)
      el.play().then(
        () => setBlocked(false),
        () => setBlocked(true),
      );
  }, [stream, onElement]);

  return (
    <div className={`relative overflow-hidden ${props.className}`}>
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={props.muted}
        className={`h-full w-full object-cover ${props.mirror ? '-scale-x-100' : ''}`}
      />
      {blocked && (
        <button
          type="button"
          className="absolute inset-0 z-10 m-auto inline-flex h-11 w-max items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-gray-950 shadow-xl"
          onClick={() => ref.current?.play().then(() => setBlocked(false))}
        >
          <VolumeIcon className="h-4 w-4" />
          Tap to turn on sound
        </button>
      )}
    </div>
  );
}

const INVITE_STEPS = [
  'Send them this link',
  'They open it and choose their language',
  'The call starts when you both accept',
] as const;

const INVITE_TEXT = 'Join my translated video call on VoLingo:';

function ShareLink() {
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const url = location.href;
  const code = new URLSearchParams(location.search).get('room');
  const canShare = typeof navigator.share === 'function';
  const whatsapp = `https://wa.me/?text=${encodeURIComponent(`${INVITE_TEXT} ${url}`)}`;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('yes');
    } catch {
      setCopied('failed');
    }
    setTimeout(() => setCopied(null), 2500);
  }
  async function share() {
    await navigator.share({ title: 'VoLingo call', text: INVITE_TEXT, url }).catch(() => undefined);
  }
  return (
    <section
      aria-labelledby="invite-title"
      className={cx(card, 'animate-fade-up mb-3 flex flex-col gap-3 p-4')}
    >
      <div>
        <h2 id="invite-title" className="text-[15px] font-semibold">
          Invite the other person
        </h2>
        <ol className="mt-2 flex flex-col gap-1.5 text-[13px] text-muted">
          {INVITE_STEPS.map((step, i) => (
            <li key={step} className="flex items-center gap-2.5">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-line-strong text-[11px] font-medium tabular-nums">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
      </div>
      <code className="truncate rounded-lg border border-line bg-canvas px-3 py-2.5 font-mono text-xs text-muted">
        {url}
      </code>
      <a
        href={whatsapp}
        target="_blank"
        rel="noopener noreferrer"
        className={cx(buttonClass('primary'), 'w-full')}
      >
        <ShareIcon className="h-4 w-4" />
        Send on WhatsApp
      </a>
      <div className="flex gap-2">
        {canShare && (
          <Button className="flex-1" onClick={share}>
            <ShareIcon className="h-4 w-4" />
            Share…
          </Button>
        )}
        <Button className="flex-1" onClick={copy}>
          {copied === 'yes' ? (
            <>
              <CheckIcon className="h-4 w-4" />
              Link copied
            </>
          ) : (
            <>
              <CopyIcon className="h-4 w-4" />
              Copy link
            </>
          )}
        </Button>
      </div>
      {copied === 'failed' && (
        <p role="alert" className="text-[13px] text-danger-text">
          Couldn't copy automatically. Select the link above and copy it.
        </p>
      )}
      {code && (
        <p className="text-center text-[13px] text-subtle">
          Or give them the code{' '}
          <span className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-[15px] tracking-[0.12em] text-fg select-all">
            {code}
          </span>
        </p>
      )}
    </section>
  );
}

function CallTimer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="tabular-nums">
      {formatDuration(Math.max(0, Math.floor((now - since) / 1000)))}
    </span>
  );
}

function statusOf(s: CallState): { text: string; tone: 'ok' | 'wait' | 'bad' } {
  if (!s.online) return { text: 'Reconnecting…', tone: 'bad' };
  if (s.phase === 'connecting') return { text: 'Connecting…', tone: 'wait' };
  if (s.phase === 'waiting') return { text: 'Waiting for the other person', tone: 'wait' };
  if (s.phase === 'consent' && !s.disclosure)
    return { text: 'Waiting for the other person to accept', tone: 'wait' };
  if (s.rtc === 'connected') return { text: 'Connected', tone: 'ok' };
  if (s.rtc === 'failed' || s.rtc === 'disconnected')
    return { text: 'Video reconnecting…', tone: 'bad' };
  return { text: 'Connecting video…', tone: 'wait' };
}

/** What the translation is doing right now, in words (never color alone). */
function translationStatus(s: CallState): { text: string; tone: Tone; icon: React.ReactNode } {
  if (s.phase !== 'live')
    return {
      text: 'Starts when you are both in',
      tone: 'neutral',
      icon: <LanguagesIcon className="h-3 w-3" />,
    };
  if (s.playing)
    return {
      text: 'Playing translation',
      tone: 'accent',
      icon: (
        <span className="sound-bars scale-75" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      ),
    };
  if (s.speechMode === 'typing-only')
    return { text: 'Typing mode', tone: 'neutral', icon: <KeyboardIcon className="h-3 w-3" /> };
  if (!s.micOn)
    return {
      text: 'Muted: not translating',
      tone: 'warn',
      icon: <MicOffIcon className="h-3 w-3" />,
    };
  return {
    text: 'Listening',
    tone: 'ok',
    icon: <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" aria-hidden="true" />,
  };
}

function ControlButton(props: {
  label: string;
  ariaLabel?: string;
  onClick: () => void;
  danger?: boolean;
  off?: boolean;
  /** The microphone is live and being translated: a ring breathes around it. */
  listening?: boolean;
  children: React.ReactNode;
}) {
  // Circles shrink a little on narrow phones so six buttons (appointment and
  // customer-service calls) still fit across a 360 px screen.
  const color = props.danger
    ? 'w-14 min-[400px]:w-16 bg-danger text-white hover:bg-danger-hover'
    : props.off
      ? 'w-12 min-[400px]:w-14 bg-fg text-canvas hover:bg-white'
      : cx(
          'w-12 min-[400px]:w-14 border bg-raised text-fg hover:bg-raised-hover',
          props.listening ? 'listening-ring border-ok/60 text-ok-text' : 'border-line-strong',
        );
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-label={props.ariaLabel ?? props.label}
      className="group flex max-w-[4.5rem] min-w-0 flex-1 flex-col items-center gap-1.5 text-center text-[11px] leading-tight font-medium text-muted"
    >
      <span
        className={`grid h-12 min-[400px]:h-14 ${color} shrink-0 place-items-center rounded-full transition-colors group-active:scale-95`}
      >
        {props.children}
      </span>
      {props.label}
    </button>
  );
}

export function CallScreen({ session }: { session: CallSession }) {
  const s = useSyncExternalStore(session.subscribe, session.getState);
  const [typed, setTyped] = useState('');
  const setRemoteEl = useCallback(
    (el: HTMLVideoElement | null) => session.setRemoteElement(el),
    [session],
  );

  if (s.phase === 'ended' || s.phase === 'room-full') {
    return (
      <CallEnded
        reason={s.endedReason}
        summary={session.summary}
        onSubmit={(rating, issues, comment) => session.sendFeedback(rating, issues, comment)}
      />
    );
  }

  const status = statusOf(s);
  const tr = translationStatus(s);
  const hasRemoteVideo = !!s.remoteStream && s.rtc === 'connected';
  const access = session.access;
  const audioOnly = access === 'audio-only';
  const appointment = session.mode === 'appointment';
  const service = session.mode === 'customer-service';
  const quickReplies = session.quickReplies;

  return (
    <main
      className={cx(
        'bg-app photo-call flex h-dvh flex-col',
        !audioOnly && 'lg:flex-row phone-landscape:flex-row',
      )}
    >
      {audioOnly && (
        // Screen readers announce call status changes (low-vision mode).
        <p className="sr-only" aria-live="polite">
          {status.text}
        </p>
      )}

      {/* Video stage */}
      <section
        aria-label="Video"
        className={cx(
          'relative shrink-0 overflow-hidden bg-surface/70',
          audioOnly
            ? 'h-[16dvh]'
            : 'h-[42dvh] lg:m-3 lg:mr-0 lg:h-auto lg:flex-1 lg:rounded-2xl lg:border lg:border-line phone-landscape:h-auto phone-landscape:w-[55%]',
        )}
      >
        <Video stream={s.remoteStream} className="h-full w-full" onElement={setRemoteEl} />

        {!hasRemoteVideo && (
          // pb-24 keeps the text clear of the self-view tile in the bottom-right corner.
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 pb-24 text-center lg:pb-0 phone-landscape:pb-0">
            <span className="grid h-16 w-16 place-items-center rounded-full border border-line-strong bg-raised lg:h-20 lg:w-20">
              <UserIcon className="h-8 w-8 text-subtle lg:h-9 lg:w-9" />
            </span>
            <p className="text-sm font-medium text-fg/90">
              {s.peer ? `${LANGUAGE_LABELS[s.peer.language]} speaker` : status.text}
            </p>
            {s.peer && !audioOnly && (
              <p className="-mt-2 text-xs text-subtle">Camera off or video connecting</p>
            )}
          </div>
        )}

        {/* Top bar: connection, peer language, timer */}
        <div className="pt-safe absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-linear-to-b from-black/60 to-transparent px-3 pb-10">
          <div className="flex min-w-0 flex-col gap-1.5">
            <span
              role="status"
              className="inline-flex max-w-full items-center gap-2 self-start rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white"
            >
              <StatusDot tone={status.tone} />
              <span className="truncate">{status.text}</span>
            </span>
            <LanguagePair
              tone="overlay"
              className="self-start"
              from={session.language}
              to={s.peer?.language ?? null}
              label={
                s.peer
                  ? `You speak ${LANGUAGE_LABELS[session.language]}, they speak ${LANGUAGE_LABELS[s.peer.language]}`
                  : `You speak ${LANGUAGE_LABELS[session.language]}. The other person has not joined yet.`
              }
            />
          </div>
          {s.liveSince !== null && (
            <span
              className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white"
              aria-label="Call duration"
            >
              <ClockIcon className="h-3.5 w-3.5 text-white/70" />
              <CallTimer since={s.liveSince} />
            </span>
          )}
        </div>

        {/* Self view (hidden in audio-only mode, where the video area is small) */}
        <div
          hidden={audioOnly}
          className="absolute right-3 bottom-3 h-32 w-24 overflow-hidden rounded-xl border border-white/20 bg-raised shadow-lg shadow-black/40 lg:h-40 lg:w-[120px]"
        >
          <Video stream={s.localStream} muted mirror className="h-full w-full" />
          {!s.camOn && (
            <div className="absolute inset-0 grid place-items-center bg-raised">
              <CamOffIcon className="h-6 w-6 text-subtle" />
            </div>
          )}
          {!s.micOn && (
            <span
              className="absolute bottom-1.5 left-1.5 grid h-6 w-6 place-items-center rounded-full bg-danger text-white"
              title="Your microphone is off"
            >
              <MicOffIcon className="h-3.5 w-3.5" />
            </span>
          )}
        </div>

        {s.playing && (
          <button
            type="button"
            onClick={() => session.skipPlayback()}
            aria-label="Translation playing. Skip it and talk"
            className="animate-fade-up absolute bottom-3 left-3 inline-flex h-10 items-center gap-2 rounded-full bg-accent pr-4 pl-3 text-xs font-semibold text-white shadow-lg shadow-black/40 transition-colors hover:bg-accent-hover"
          >
            <span className="sound-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Translating · Tap to talk
          </button>
        )}
      </section>

      {/* Conversation panel */}
      <div
        className={cx(
          'flex min-h-0 flex-1 flex-col',
          !audioOnly &&
            'lg:w-[440px] lg:flex-none phone-landscape:w-[45%] phone-landscape:flex-none',
        )}
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-3 pb-1">
          <h2 className="text-[13px] font-medium text-muted">Conversation</h2>
          <Badge tone={tr.tone}>
            {tr.icon}
            {tr.text}
          </Badge>
        </div>

        {s.notice && (
          <Callout tone="warn" role="status" className="animate-fade-up mx-3 mt-2">
            {s.notice}
          </Callout>
        )}

        <section
          aria-label="Captions and call messages"
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-3 pb-2"
        >
          {appointment && s.phase !== 'consent' && (
            <Callout
              tone="warn"
              role="note"
              dir="auto"
              icon={MedicalIcon}
              title="Medical / admin appointment"
              className="mb-3"
            >
              {session.appointmentWarning}
            </Callout>
          )}
          {s.interpreter && (
            <Callout
              tone="info"
              role="status"
              icon={HeadsetIcon}
              className="animate-fade-up mb-3"
              title={
                s.interpreter.byMe
                  ? 'You asked for a human interpreter.'
                  : 'The other person asked for a human interpreter.'
              }
            >
              {s.interpreter.contact ? (
                <p>
                  Interpreter service:{' '}
                  <a
                    className="font-semibold underline underline-offset-4"
                    href={
                      /^https?:/.test(s.interpreter.contact)
                        ? s.interpreter.contact
                        : `tel:${s.interpreter.contact.replace(/[^+\d]/g, '')}`
                    }
                  >
                    {s.interpreter.contact}
                  </a>
                </p>
              ) : (
                <p className="text-fg/80">
                  In the full service an on-call interpreter joins this call. This prototype has no
                  interpreter service connected, so please pause on important points.
                </p>
              )}
            </Callout>
          )}
          {service && s.phase !== 'consent' && (
            <Callout tone="ok" icon={HeadsetIcon} className="mb-3">
              <span className="text-[13px]">
                Customer service call ·{' '}
                {quickReplies.length ? 'you are the agent' : 'you are the customer'}
              </span>
            </Callout>
          )}
          <KeyFacts facts={s.facts} />
          <SummaryPanel s={s} session={session} />
          {s.phase === 'waiting' && <ShareLink />}
          {s.phase === 'consent' && s.disclosure && (
            // Laid out in this person's own language: right to left for Arabic.
            <section
              aria-labelledby="consent-title"
              className="animate-fade-up mb-3 flex flex-col gap-4 rounded-2xl border border-accent/40 bg-accent/10 p-5"
              dir={isArabic(session.language) ? 'rtl' : 'ltr'}
              lang={session.language}
            >
              <p
                id="consent-title"
                className="flex items-center gap-2 text-[13px] font-semibold text-accent-text"
              >
                <LanguagesIcon className="h-4 w-4" />
                {CALL_CARD_TEXT[session.language].aiTranslation}
              </p>
              <p className="text-lg leading-snug" dir="auto">
                {s.disclosure}
              </p>
              <div className="flex flex-col gap-2 min-[400px]:flex-row">
                <Button
                  variant="primary"
                  className="flex-1"
                  onClick={() => session.answerConsent(true)}
                >
                  {CALL_CARD_TEXT[session.language].accept}
                </Button>
                <Button className="flex-1" onClick={() => session.answerConsent(false)}>
                  {CALL_CARD_TEXT[session.language].refuse}
                </Button>
              </div>
            </section>
          )}
          {s.phase === 'live' && s.captions.length === 0 && !s.partial && (
            <div className="animate-fade-up flex flex-col items-center gap-3 py-10 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-full border border-line bg-raised text-muted">
                {s.speechMode === 'azure' ? (
                  <MicIcon className="h-5 w-5" />
                ) : (
                  <KeyboardIcon className="h-5 w-5" />
                )}
              </span>
              <p className="max-w-60 text-sm text-muted">
                {s.speechMode === 'azure'
                  ? 'Start talking. What you both say appears here, translated.'
                  : 'Type a sentence below to translate it.'}
              </p>
            </div>
          )}
          <Captions
            large={access === 'text-only'}
            captions={s.captions}
            sensitiveNote={session.sensitiveNote}
            onPlayHeld={(id) => session.playHeld(id)}
            myLanguage={session.language}
            peerLanguage={s.peer?.language ?? null}
          />
          {s.partial && (
            <div className="animate-fade-up mt-2.5 ml-auto flex max-w-[88%] flex-col gap-1 rounded-2xl rounded-br-md border border-dashed border-accent/40 px-3.5 py-2.5 text-sm text-muted">
              <span className="flex items-center gap-2 text-[11px] font-medium text-accent-text">
                You · speaking
                <span className="typing-dots" aria-hidden="true">
                  <span />
                  <span />
                  <span />
                </span>
              </span>
              <span dir="auto">{s.partial}</span>
            </div>
          )}
        </section>

        <footer
          className={cx(
            audioOnly && '[&_button>span]:h-20 [&_button>span]:w-20',
            'pb-safe flex flex-col gap-3 border-t border-line bg-surface px-3 pt-3',
          )}
        >
          {s.phase === 'live' && quickReplies.length > 0 && (
            <div
              className="-mx-3 flex gap-2 overflow-x-auto px-3 pb-0.5"
              role="group"
              aria-label="Quick replies"
            >
              {quickReplies.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => session.sendTyped(q)}
                  className="h-8 shrink-0 rounded-full border border-line-strong bg-raised px-3 text-xs text-fg transition-colors hover:bg-raised-hover"
                  dir="auto"
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          {s.phase === 'live' && (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (typed.trim()) session.sendTyped(typed.trim());
                setTyped('');
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                dir="auto"
                enterKeyHint="send"
                aria-label="Type a sentence to translate"
                placeholder={
                  s.speechMode === 'azure' ? 'Speak, or type here' : 'Type a sentence to translate'
                }
                className={cx(inputClass, 'flex-1 rounded-full px-4')}
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!typed.trim()}
                className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-white transition-colors hover:bg-accent-hover disabled:bg-raised disabled:text-subtle"
              >
                <SendIcon className="h-[18px] w-[18px]" />
              </button>
            </form>
          )}
          <div className="flex items-start justify-center gap-1 min-[400px]:gap-3 sm:gap-4">
            <ControlButton
              label={s.micOn ? 'Mute' : 'Unmute'}
              ariaLabel={s.micOn ? 'Mute microphone' : 'Unmute microphone'}
              off={!s.micOn}
              listening={
                s.phase === 'live' && s.micOn && !s.playing && s.speechMode !== 'typing-only'
              }
              onClick={() => session.toggleMic()}
            >
              {s.micOn ? <MicIcon /> : <MicOffIcon />}
            </ControlButton>
            <ControlButton
              label={s.originalVoice === 'off' ? 'Original off' : 'Original low'}
              ariaLabel={
                s.originalVoice === 'off'
                  ? "Play the other person's original voice quietly"
                  : "Turn off the other person's original voice"
              }
              off={s.originalVoice === 'off'}
              onClick={() => session.toggleOriginalVoice()}
            >
              {s.originalVoice === 'off' ? <VolumeOffIcon /> : <VolumeIcon />}
            </ControlButton>
            <ControlButton
              label={s.camOn ? 'Camera' : 'Camera on'}
              ariaLabel={s.camOn ? 'Turn camera off' : 'Turn camera on'}
              off={!s.camOn}
              onClick={() => session.toggleCam()}
            >
              {s.camOn ? <CamIcon /> : <CamOffIcon />}
            </ControlButton>
            {s.phase === 'live' &&
              (s.summary.state === 'off' || s.summary.state === 'declined') && (
                <ControlButton
                  label="Summary"
                  ariaLabel="Ask for a call summary"
                  onClick={() => session.summaryConsent(true)}
                >
                  <FileTextIcon />
                </ControlButton>
              )}
            {(appointment || service) && s.phase === 'live' && (
              <ControlButton
                label={service ? 'Human' : 'Interpreter'}
                ariaLabel="Ask for a human interpreter"
                onClick={() => session.requestInterpreter()}
              >
                <HeadsetIcon />
              </ControlButton>
            )}
            <ControlButton label="End" ariaLabel="End call" danger onClick={() => session.hangUp()}>
              <PhoneDownIcon className="h-6 w-6" />
            </ControlButton>
          </div>
          <EmergencyNotice compact />
        </footer>
      </div>
    </main>
  );
}
