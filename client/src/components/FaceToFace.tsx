import {
  FACE_TO_FACE_DISCLOSURE,
  AUTOMATIC_TRANSLATION_NOTE,
  isArabic,
  isSupportedDirection,
  LANGUAGE_LABELS,
  LANGUAGE_NATIVE_LABELS,
  LanguageSchema,
  type Gender,
  type Language,
  type ReviewWarning,
} from '@volingo/shared';
import { useEffect, useRef, useState } from 'react';
import { LimitError, throwIfLimited } from '../call/limit-error.ts';
import type { Recognizer } from '../call/recognizer.ts';
import { loadGlossary } from './GlossaryEditor.tsx';
import {
  AlertIcon,
  CloseIcon,
  InfoIcon,
  MicIcon,
  SendIcon,
  SmartphoneIcon,
  StopIcon,
  SwapIcon,
  VolumeIcon,
} from './icons.tsx';
import {
  Button,
  Callout,
  card,
  cx,
  EmergencyNotice,
  FieldLabel,
  inputClass,
  LanguageMark,
  LanguagePair,
  PageHeader,
  Segmented,
} from './ui.tsx';

type Side = 'top' | 'bottom';
interface Person {
  language: Language;
  gender: Gender;
}
interface Line {
  id: number;
  by: Side;
  original: string;
  translation: string | null;
  warnings: ReviewWarning[];
  sensitive: boolean;
  audio: string | null;
  status: 'translating' | 'done' | 'held' | 'failed';
}

const other = (s: Side): Side => (s === 'top' ? 'bottom' : 'top');

/** Plays one translated clip at a time through the phone's speaker. */
let faceAudio: HTMLAudioElement | null = null;
const player = {
  get audio() {
    faceAudio ??= new Audio();
    return faceAudio;
  },
  unlock() {
    // A silent play inside a tap lets later clips play on iOS.
    const a = player.audio;
    a.muted = true;
    void a
      .play()
      .catch(() => undefined)
      .finally(() => (a.muted = false));
  },
  play(base64: string | null) {
    if (!base64) return;
    player.audio.src = `data:audio/mpeg;base64,${base64}`;
    void player.audio.play().catch(() => undefined);
  },
  stop() {
    faceAudio?.pause();
  },
};

function PersonPicker(props: {
  title: string;
  detail: string;
  value: Person;
  onChange: (p: Person) => void;
}) {
  return (
    <fieldset className={cx(card, 'flex min-w-0 flex-col gap-4 p-4')}>
      <legend className="sr-only">{props.title}</legend>
      <div className="flex items-center gap-3">
        <LanguageMark code={props.value.language} active />
        <div className="min-w-0">
          <p className="text-[15px] font-medium">{props.title}</p>
          <p className="text-[13px] text-subtle">{props.detail}</p>
        </div>
      </div>
      <div>
        <FieldLabel as="p">Speaks</FieldLabel>
        <Segmented
          label={`${props.title}: language`}
          grid
          value={props.value.language}
          onChange={(language) => props.onChange({ ...props.value, language })}
          options={LanguageSchema.options.map((l) => ({
            value: l,
            label: <span dir="auto">{LANGUAGE_NATIVE_LABELS[l]}</span>,
          }))}
        />
      </div>
      <div>
        <FieldLabel as="p">Is</FieldLabel>
        <Segmented
          label={`${props.title}: gender`}
          value={props.value.gender}
          onChange={(gender) => props.onChange({ ...props.value, gender })}
          options={[
            { value: 'male', label: 'Male · راجل' },
            { value: 'female', label: 'Female · ست' },
          ]}
        />
      </div>
    </fieldset>
  );
}

/** One person's half of the screen. The top half is turned to face across the table. */
function Half(props: {
  side: Side;
  me: Person;
  lines: Line[];
  listening: boolean;
  speech: boolean;
  onSpeak: () => void;
  onType: (text: string) => void;
  onPlay: (line: Line) => void;
}) {
  const [typed, setTyped] = useState('');
  const end = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [props.lines]);
  const top = props.side === 'top';
  const name = top ? 'Across the table' : 'Holding the phone';
  return (
    <section
      className={cx('flex min-h-0 flex-1 flex-col gap-2 p-3', top && 'rotate-180')}
      aria-label={top ? 'Person across the table' : 'Person holding the phone'}
    >
      <header className="flex items-center gap-2.5 px-1">
        <LanguageMark code={props.me.language} active={props.listening} />
        <div className="min-w-0 flex-1">
          {/* text-left: an Arabic name would otherwise sit apart from its subtitle. */}
          <p className="truncate text-left text-sm font-medium" dir="auto">
            {LANGUAGE_NATIVE_LABELS[props.me.language]}
          </p>
          <p className="truncate text-xs text-subtle">{name}</p>
        </div>
        {props.listening && (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-[11px] font-medium text-danger-text">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-danger" aria-hidden="true" />
            Listening
          </span>
        )}
      </header>

      <ol
        role="log"
        aria-label={`Conversation (${name})`}
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-0.5"
      >
        {props.lines.length === 0 && (
          <li className="m-auto max-w-64 text-center text-[13px] text-subtle">
            {props.speech
              ? 'Tap the microphone and speak. The translation appears on the other side.'
              : 'Type below. The translation appears on the other side.'}
          </li>
        )}
        {props.lines.map((l) => {
          const mine = l.by === props.side;
          return (
            <li
              key={l.id}
              dir="auto"
              className={cx(
                'max-w-[88%] rounded-2xl border px-3.5 py-2.5 break-words',
                mine
                  ? 'self-end rounded-br-md border-accent/30 bg-accent/[0.14] text-sm text-fg/85'
                  : 'self-start rounded-bl-md border-line bg-raised',
              )}
            >
              {mine ? (
                l.original
              ) : l.status === 'translating' ? (
                <span className="typing-dots text-muted" aria-label="Translating">
                  <span />
                  <span />
                  <span />
                </span>
              ) : l.status === 'failed' ? (
                <span className="flex items-center gap-2 text-sm text-danger-text">
                  <AlertIcon className="h-4 w-4 shrink-0" />
                  {l.translation}
                </span>
              ) : (
                <>
                  <span className="block text-lg leading-snug font-medium">
                    {l.translation ?? '—'}
                  </span>
                  {l.warnings.length > 0 && (
                    <span className="mt-2 block rounded-xl border border-warn/25 bg-warn/[0.08] p-2.5 text-[13px] text-fg/85">
                      <span className="flex items-start gap-1.5">
                        <AlertIcon className="mt-px h-4 w-4 shrink-0 text-warn-text" />
                        <span>{l.warnings.map((w) => w.detail).join(' ')}</span>
                      </span>
                      {l.audio && (
                        <button
                          type="button"
                          onClick={() => props.onPlay(l)}
                          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-warn px-3 text-xs font-semibold text-gray-950 transition-colors hover:bg-warn-text"
                        >
                          <VolumeIcon className="h-3.5 w-3.5" />
                          Play anyway
                        </button>
                      )}
                    </span>
                  )}
                  {l.sensitive && (
                    <span className="mt-1.5 flex gap-1.5 text-xs text-info-text">
                      <InfoIcon className="mt-px h-3.5 w-3.5 shrink-0" />
                      {AUTOMATIC_TRANSLATION_NOTE[props.me.language]}
                    </span>
                  )}
                </>
              )}
            </li>
          );
        })}
        <li ref={end} aria-hidden="true" className="h-0" />
      </ol>

      <div className="flex items-center gap-2">
        {props.speech && (
          <button
            type="button"
            onClick={props.onSpeak}
            aria-label={props.listening ? 'Stop listening' : 'Tap to speak'}
            aria-pressed={props.listening}
            className={cx(
              'inline-flex h-13 shrink-0 items-center gap-2 rounded-full px-5 text-[15px] font-semibold text-white transition-colors active:scale-[0.97]',
              props.listening
                ? 'listening-ring bg-danger text-white before:border-danger hover:bg-danger-hover'
                : 'bg-accent hover:bg-accent-hover',
            )}
          >
            {props.listening ? <StopIcon className="h-4 w-4" /> : <MicIcon className="h-5 w-5" />}
            {props.listening ? (
              'Stop'
            ) : (
              <span dir="auto">{LANGUAGE_NATIVE_LABELS[props.me.language]}</span>
            )}
          </button>
        )}
        <form
          className="flex min-w-0 flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (typed.trim()) props.onType(typed.trim());
            setTyped('');
          }}
        >
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            dir="auto"
            placeholder={props.speech ? 'or type' : 'Type here'}
            aria-label={`Type (${props.side})`}
            className={cx(inputClass, 'flex-1 rounded-full px-4')}
          />
          <button
            type="submit"
            aria-label={`Send (${props.side})`}
            disabled={!typed.trim()}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line-strong bg-raised text-fg transition-colors hover:bg-raised-hover disabled:text-subtle"
          >
            <SendIcon className="h-[18px] w-[18px]" />
          </button>
        </form>
      </div>
    </section>
  );
}

/**
 * Face-to-face mode: one phone on the table between two people. Each one taps
 * their half to speak; the translation is shown on the other half (turned to
 * face them) and spoken from the phone's speaker.
 */
export function FaceToFace() {
  const [stage, setStage] = useState<'setup' | 'consent' | 'live'>('setup');
  const [people, setPeople] = useState<Record<Side, Person>>({
    bottom: { language: 'ar-EG', gender: 'male' },
    top: { language: 'en-US', gender: 'female' },
  });
  const [lines, setLines] = useState<Line[]>([]);
  const [listening, setListening] = useState<Side | null>(null);
  const [speech, setSpeech] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const mic = useRef<MediaStream | null>(null);
  const rec = useRef<Recognizer | null>(null);
  const seq = useRef(0);
  const linesRef = useRef<Line[]>([]);
  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  const pairOk = isSupportedDirection(people.bottom.language, people.top.language);

  useEffect(
    () => () => {
      rec.current?.stop();
      mic.current?.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  function update(id: number, patch: Partial<Line>) {
    setLines((list) => list.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }

  async function translate(by: Side, text: string) {
    const id = ++seq.current;
    const me = people[by];
    const them = people[other(by)];
    const context = linesRef.current
      // Failed lines hold an error message, not a translation: never send them as context.
      .filter((l) => l.translation && l.status !== 'failed')
      .slice(-6)
      .map((l) => ({
        bySpeaker: l.by === by,
        original: l.original,
        translation: l.translation!,
      }));
    setLines((list) => [
      ...list,
      {
        id,
        by,
        original: text,
        translation: null,
        warnings: [],
        sensitive: false,
        audio: null,
        status: 'translating',
      },
    ]);
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          text,
          source: me.language,
          target: them.language,
          speakerGender: me.gender,
          listenerGender: them.gender,
          glossary: loadGlossary(),
          context,
        }),
      });
      await throwIfLimited(res);
      if (!res.ok) throw new Error(String(res.status));
      const out = (await res.json()) as {
        translation: string;
        warnings: ReviewWarning[];
        sensitive: boolean;
        audio: string | null;
      };
      const held = out.warnings.length > 0;
      update(id, { ...out, status: held ? 'held' : 'done' });
      if (!held) player.play(out.audio);
    } catch (err) {
      update(id, {
        status: 'failed',
        translation: err instanceof LimitError ? err.message : 'Translation failed, please repeat.',
      });
    }
  }

  async function speak(side: Side) {
    player.unlock();
    if (listening) {
      rec.current?.stop();
      rec.current = null;
      const was = listening;
      setListening(null);
      if (was === side) return;
    }
    player.stop();
    try {
      mic.current ??= await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      const { Recognizer } = await import('../call/recognizer.ts');
      const r = new Recognizer(
        mic.current,
        people[side].language,
        {
          onUtterance: (u) => {
            r.stop();
            if (rec.current === r) rec.current = null;
            setListening(null);
            void translate(side, u.text);
          },
          onPartial: () => undefined,
          onError: (detail) => setError(`Speech recognition error: ${detail}`),
        },
        loadGlossary().map((g) => g.term),
      );
      rec.current = r;
      setListening(side);
      await r.start();
    } catch (err) {
      rec.current = null;
      setListening(null);
      setSpeech(false);
      setError(
        err instanceof LimitError
          ? err.message
          : 'Speech recognition is not available here (mock mode?). Type instead.',
      );
    }
  }

  if (stage === 'setup') {
    return (
      <main className="bg-app photo-captions min-h-dvh">
        <div className="pt-safe pb-safe mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5">
          <PageHeader title="Face-to-face" subtitle="One phone on the table, two languages" />
          <Callout icon={SmartphoneIcon}>
            <span className="text-[13px] text-muted">
              Put the phone flat between you. Each person taps their own half to speak. The
              translation appears on the other half, turned to face the other person, and is spoken
              aloud.
            </span>
          </Callout>
          <PersonPicker
            title="Across the table"
            detail="Uses the top half (shown upside down)"
            value={people.top}
            onChange={(top) => setPeople({ ...people, top })}
          />
          <div className="-my-2 flex items-center justify-center gap-3">
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
            <LanguagePair
              from={people.top.language}
              to={people.bottom.language}
              label={`${LANGUAGE_LABELS[people.top.language]} and ${LANGUAGE_LABELS[people.bottom.language]}`}
            />
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setPeople({ top: people.bottom, bottom: people.top })}
              aria-label="Swap the two people's settings"
            >
              <SwapIcon className="h-4 w-4 rotate-90" />
              Swap
            </Button>
            <span className="h-px flex-1 bg-line" aria-hidden="true" />
          </div>
          <PersonPicker
            title="Holding the phone"
            detail="Uses the bottom half"
            value={people.bottom}
            onChange={(bottom) => setPeople({ ...people, bottom })}
          />
          {!pairOk && (
            <Callout tone="warn" role="alert">
              One person must speak Arabic (any dialect) and the other English or French.
            </Callout>
          )}
          <EmergencyNotice />
          <div className="mt-auto pt-2 pb-4">
            <Button
              variant="primary"
              size="lg"
              disabled={!pairOk}
              className="w-full"
              onClick={() => {
                player.unlock();
                setStage('consent');
              }}
            >
              Continue
            </Button>
          </div>
        </div>
      </main>
    );
  }

  if (stage === 'consent') {
    return (
      <main className="bg-app photo-captions flex h-dvh flex-col">
        {(['top', 'bottom'] as const).map((side) => (
          <section
            key={side}
            className={cx(
              'flex flex-1 items-center justify-center p-5',
              side === 'top' && 'rotate-180',
            )}
          >
            <div className={cx(card, 'max-w-sm p-5 text-center')}>
              <p className="mb-2 text-xs font-medium text-accent-text">
                {LANGUAGE_LABELS[people[side].language]}
              </p>
              <p
                className="text-lg leading-snug"
                dir={isArabic(people[side].language) ? 'rtl' : 'ltr'}
                lang={people[side].language}
              >
                {FACE_TO_FACE_DISCLOSURE[people[side].language]}
              </p>
            </div>
          </section>
        ))}
        <div className="pb-safe flex gap-2 px-4">
          <Button variant="primary" size="lg" className="flex-1" onClick={() => setStage('live')}>
            We both agree · موافقين · D'accord
          </Button>
          <a
            href="/"
            aria-label="Cancel and go back"
            className="grid h-13 w-13 shrink-0 place-items-center rounded-xl border border-line-strong bg-raised text-muted transition-colors hover:text-fg"
          >
            <CloseIcon className="h-5 w-5" />
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="bg-app photo-captions flex h-dvh flex-col">
      <div className="flex min-h-0 flex-1 flex-col bg-accent/[0.05]">
        <Half
          side="top"
          me={people.top}
          lines={lines}
          listening={listening === 'top'}
          speech={speech}
          onSpeak={() => void speak('top')}
          onType={(t) => void translate('top', t)}
          onPlay={(l) => {
            update(l.id, { status: 'done' });
            player.play(l.audio);
          }}
        />
      </div>
      <div className="flex items-center gap-2 border-y border-line bg-surface px-3 py-1.5">
        <LanguagePair
          from={people.bottom.language}
          to={people.top.language}
          label={`${LANGUAGE_LABELS[people.bottom.language]} and ${LANGUAGE_LABELS[people.top.language]}`}
        />
        <p
          className="min-w-0 flex-1 truncate text-xs text-warn-text"
          role={error ? 'alert' : undefined}
        >
          {error}
        </p>
        <a
          href="/"
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted transition-colors hover:bg-white/5 hover:text-fg"
        >
          <CloseIcon className="h-3.5 w-3.5" />
          End
        </a>
      </div>
      <div className="pb-safe flex min-h-0 flex-1 flex-col">
        <Half
          side="bottom"
          me={people.bottom}
          lines={lines}
          listening={listening === 'bottom'}
          speech={speech}
          onSpeak={() => void speak('bottom')}
          onType={(t) => void translate('bottom', t)}
          onPlay={(l) => {
            update(l.id, { status: 'done' });
            player.play(l.audio);
          }}
        />
      </div>
    </main>
  );
}
