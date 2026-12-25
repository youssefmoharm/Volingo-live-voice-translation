import {
  type AccessMode,
  type CallMode,
  isArabic,
  isSupportedDirection,
  LANGUAGE_LABELS,
  LANGUAGE_NATIVE_LABELS,
  LanguageSchema,
  type Formality,
  type Gender,
  type GlossaryEntry,
  type Language,
  type Participant,
} from '@volingo/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { clientId } from '../keys.ts';
import { GlossaryEditor, loadGlossary, saveGlossary } from './GlossaryEditor.tsx';
import {
  AudioLinesIcon,
  CamIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  LanguagesIcon,
  LinkIcon,
  ShieldIcon,
  SmartphoneIcon,
} from './icons.tsx';
import {
  Badge,
  Button,
  Callout,
  card,
  cx,
  EmergencyNotice,
  FieldLabel,
  Hint,
  inputClass,
  LanguageMark,
  LanguagePair,
  Segmented,
  Spinner,
  Toggle,
  Wordmark,
} from './ui.tsx';

const saved = (): Partial<Participant> => {
  try {
    return JSON.parse(localStorage.getItem('volingo-settings') ?? '{}') as Partial<Participant>;
  } catch {
    return {};
  }
};

const ROOM_RE = /^[a-zA-Z0-9_-]{4,64}$/;

/** Accepts a full invite link or a bare room code. */
function roomFromInput(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  try {
    const room = new URL(v).searchParams.get('room');
    if (room) return ROOM_RE.test(room) ? room : null;
  } catch {
    // Not a URL: treat it as a code.
  }
  return ROOM_RE.test(v) ? v : null;
}

function JoinWithCode() {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      noValidate
      className={cx(card, 'flex flex-col gap-3 p-4')}
      onSubmit={(e) => {
        e.preventDefault();
        const room = roomFromInput(value);
        if (!room) {
          setError('Paste the whole invite link, or a code of 4 to 64 letters and numbers.');
          return;
        }
        location.href = `/?room=${encodeURIComponent(room)}`;
      }}
    >
      <label htmlFor="join-code" className="flex items-center gap-2 text-sm font-medium">
        <LinkIcon className="h-4 w-4 text-muted" />
        Have an invite link?
      </label>
      <div className="flex gap-2">
        <input
          id="join-code"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError(null);
          }}
          placeholder="Paste a link or code"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-invalid={error !== null}
          aria-describedby={error ? 'join-code-error' : undefined}
          className={cx(inputClass, 'flex-1', error && 'border-danger/60')}
        />
        <Button type="submit" disabled={!value.trim()}>
          Join
        </Button>
      </div>
      {error && (
        <p id="join-code-error" role="alert" className="text-[13px] text-danger-text">
          {error}
        </p>
      )}
    </form>
  );
}

const MODES: { href: string | null; icon: ReactNode; title: string; detail: string }[] = [
  { href: null, icon: <CamIcon />, title: 'Video call', detail: 'Share a link' },
  {
    href: '/?mode=face',
    icon: <SmartphoneIcon />,
    title: 'Face to face',
    detail: 'One phone, two people',
  },
  {
    href: '/?mode=voice',
    icon: <AudioLinesIcon />,
    title: 'Voice message',
    detail: 'Record or upload',
  },
];

/** The three ways to use VoLingo, side by side. This page is the video call. */
function ModeTiles() {
  return (
    <nav aria-label="Ways to use VoLingo" className="mt-6 grid grid-cols-3 gap-2 lg:mt-8 lg:gap-3">
      {MODES.map((m) => {
        const inner = (
          <>
            <span
              className={cx(
                'grid h-9 w-9 place-items-center rounded-lg border transition-colors',
                m.href
                  ? 'border-line bg-raised text-muted group-hover:text-fg'
                  : 'border-accent/50 bg-accent/20 text-accent-text',
              )}
            >
              {m.icon}
            </span>
            <span className="mt-2.5 flex items-center gap-1 text-[13px] leading-tight font-medium lg:text-sm">
              {m.title}
              {m.href && (
                <ChevronRightIcon className="hidden h-3.5 w-3.5 text-subtle transition-transform group-hover:translate-x-0.5 min-[400px]:block" />
              )}
            </span>
            <span className="mt-0.5 text-xs leading-snug text-subtle">{m.detail}</span>
          </>
        );
        const box = 'group flex min-w-0 flex-col rounded-xl border p-3 transition-colors lg:p-4';
        return m.href ? (
          <a
            key={m.title}
            href={m.href}
            className={cx(box, 'border-line bg-surface hover:border-line-strong hover:bg-raised')}
          >
            {inner}
          </a>
        ) : (
          <div
            key={m.title}
            aria-current="page"
            className={cx(box, 'border-accent/45 bg-accent/10')}
          >
            {inner}
          </div>
        );
      })}
    </nav>
  );
}

/**
 * Faces that float above the headline, each tagged with the language that
 * person speaks: a picture of the product's idea, not real participants.
 */
const BUBBLES = [
  {
    n: 1,
    lang: 'AR',
    left: '0%',
    top: 22,
    size: 'h-24 w-24 lg:h-30 lg:w-30',
    dur: 9,
    delay: 0,
    speaking: true,
  },
  {
    n: 2,
    lang: 'EN',
    left: '30%',
    top: 0,
    size: 'h-14 w-14 lg:h-17 lg:w-17',
    dur: 11,
    delay: -3,
    speaking: false,
  },
  {
    n: 3,
    lang: 'FR',
    left: '46%',
    top: 66,
    size: 'h-18 w-18 lg:h-22 lg:w-22',
    dur: 10,
    delay: -6,
    speaking: false,
  },
  {
    n: 4,
    lang: 'AR',
    left: '66%',
    top: 6,
    size: 'h-16 w-16 lg:h-20 lg:w-20',
    dur: 12,
    delay: -2,
    speaking: false,
  },
  {
    n: 5,
    lang: 'EN',
    left: '83%',
    top: 80,
    size: 'h-13 w-13 lg:h-15 lg:w-15',
    dur: 8,
    delay: -5,
    speaking: false,
  },
  {
    n: 6,
    lang: 'FR',
    left: '88%',
    top: 0,
    size: 'h-10 w-10 lg:h-12 lg:w-12',
    dur: 13,
    delay: -8,
    speaking: false,
  },
] as const;

function FaceBubbles() {
  return (
    <div aria-hidden="true" className="relative mb-6 h-36 lg:mb-8 lg:h-44">
      {BUBBLES.map((b) => (
        <div
          key={b.n}
          className="animate-drift absolute"
          style={{
            left: b.left,
            top: b.top,
            animationDuration: `${b.dur}s`,
            animationDelay: `${b.delay}s`,
          }}
        >
          <div
            className={cx(
              'rounded-full',
              b.speaking ? 'listening-ring text-accent-text' : 'text-line-strong',
            )}
          >
            <img
              src={`/images/faces/face-${b.n}.webp`}
              alt=""
              width={192}
              height={192}
              decoding="async"
              className={cx(
                'block rounded-full border-2 object-cover shadow-lg shadow-black/40',
                b.speaking ? 'border-accent-text' : 'border-white/25',
                b.size,
              )}
            />
          </div>
          <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-full border border-line-strong bg-canvas/90 px-1.5 py-px text-[10px] font-semibold tracking-wide text-muted">
            {b.lang}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Facts about the product that hold for every call. */
const TRUST = ['Works in the browser', 'No account needed', 'Live captions for both'] as const;

/** What a call looks like: each line in the listener's language, with the original under it. */
function ExampleConversation() {
  return (
    <section aria-labelledby="example-title" className={cx(card, 'flex flex-col gap-3 p-4')}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="example-title" className="text-[13px] font-medium text-muted">
          What you see during a call
        </h2>
        <Badge>Example</Badge>
      </div>
      <ol className="flex flex-col gap-2" aria-label="Example captions">
        <li className="flex max-w-[88%] flex-col gap-1 self-start rounded-2xl rounded-bl-md border border-line bg-raised px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-subtle">Them · EN</span>
          <span className="text-[15px] leading-snug font-medium" dir="rtl" lang="ar-EG">
            ممكن نتقابل الساعة خمسة؟
          </span>
          <span className="text-[13px] leading-snug text-subtle" lang="en">
            Can we meet at five?
          </span>
        </li>
        <li className="flex max-w-[88%] flex-col gap-1 self-end rounded-2xl rounded-br-md border border-accent/30 bg-accent/[0.14] px-3.5 py-2.5">
          <span className="text-[11px] font-medium text-subtle">You · AR</span>
          <span className="text-[15px] leading-snug" dir="rtl" lang="ar-EG">
            أيوه، خمسة تمام
          </span>
          <span className="text-[13px] leading-snug text-muted" lang="en">
            <span className="text-subtle">They hear: </span>Yes, five works.
          </span>
        </li>
      </ol>
    </section>
  );
}

/**
 * A photo from /public/images, in two widths. Width and height are set so the
 * layout does not jump while it loads; the box ratio comes from `className`.
 */
function Photo(props: {
  name: string;
  alt: string;
  height960: number;
  sizes: string;
  className?: string;
}) {
  const base = `/images/${props.name}`;
  return (
    <img
      src={`${base}-960.webp`}
      srcSet={`${base}-480.webp 480w, ${base}-960.webp 960w`}
      sizes={props.sizes}
      width={960}
      height={props.height960}
      alt={props.alt}
      loading="lazy"
      decoding="async"
      className={cx('block w-full bg-raised object-cover', props.className)}
    />
  );
}

/** The face-to-face screen in miniature: the top half faces the other person. */
function FaceToFacePreview() {
  return (
    <div
      role="img"
      aria-label="Example of the face-to-face screen: one phone between two people, the top half turned to face the person across the table."
      className="relative flex aspect-video flex-col justify-between border-b border-line bg-raised/60 p-4 lg:aspect-[3/2]"
    >
      <Badge className="absolute top-3 right-3">Example</Badge>
      <span className="max-w-[70%] rotate-180 self-start rounded-2xl rounded-br-md border border-line bg-surface px-3 py-2 text-[13px] leading-snug">
        Hello, where is the station?
      </span>
      <div className="flex items-center gap-2 text-[11px] font-medium text-subtle">
        <span className="h-px flex-1 bg-line" />
        <LanguagePair from="ar-EG" to="en-US" label="Arabic and English" />
        <span className="h-px flex-1 bg-line" />
      </div>
      <span
        className="max-w-[70%] self-end rounded-2xl rounded-br-md border border-accent/30 bg-accent/[0.14] px-3 py-2 text-[13px] leading-snug"
        dir="rtl"
        lang="ar-EG"
      >
        أهلا، فين المحطة؟
      </span>
    </div>
  );
}

/** The three ways to use VoLingo, each with what it is for. */
const WAYS = [
  {
    photo: 'volingo-voice-translation',
    position: 'object-[50%_25%]',
    alt: 'A woman wearing headphones talks and gestures during an online video call.',
    title: 'Video calls',
    detail:
      'Share a link. Each of you speaks naturally, hears the other in your own language and sees captions with the original underneath.',
    link: null,
  },
  {
    photo: null,
    position: '',
    alt: '',
    title: 'Face to face',
    detail:
      'One phone on the table between two people. Each person taps their half to speak, and the translation appears turned towards the other.',
    link: { href: '/?mode=face', label: 'Start face to face' },
  },
  {
    photo: 'volingo-voice-messaging',
    position: 'object-center',
    alt: 'A man in headphones and a winter hat speaks into his phone on a city street.',
    title: 'Voice messages',
    detail:
      'Record or upload a message, such as a WhatsApp voice note, and get it back as translated text and speech.',
    link: { href: '/?mode=voice', label: 'Translate a voice message' },
  },
] as const;

const BUILT_FOR = [
  'Family abroad',
  'Travel',
  'Medical and admin appointments',
  'Customer service',
  'Remote work',
] as const;

function WaysToTalk() {
  return (
    <section aria-labelledby="ways-title" className="mt-14 lg:col-span-2 lg:mt-20">
      <h2 id="ways-title" className="text-xl font-semibold tracking-tight text-balance lg:text-2xl">
        Three ways to talk
      </h2>
      <p className="mt-1.5 max-w-prose text-[15px] leading-relaxed text-muted">
        On a call, across a table, or by voice message. Always in your own language.
      </p>
      <ul className="mt-6 grid gap-4 lg:grid-cols-3 lg:gap-6">
        {WAYS.map((u) => (
          <li key={u.title} className={cx(card, 'flex flex-col overflow-hidden')}>
            {u.photo ? (
              <Photo
                name={u.photo}
                alt={u.alt}
                height960={640}
                sizes="(min-width: 1024px) 304px, (min-width: 448px) 408px, 100vw"
                className={cx('aspect-video border-b border-line lg:aspect-[3/2]', u.position)}
              />
            ) : (
              <FaceToFacePreview />
            )}
            <div className="flex flex-1 flex-col gap-1.5 p-4 lg:p-5">
              <h3 className="text-[15px] font-medium">{u.title}</h3>
              <p className="text-sm leading-relaxed text-muted">{u.detail}</p>
              {u.link && (
                <a
                  href={u.link.href}
                  className="mt-auto inline-flex min-h-10 items-center gap-1 self-start text-sm font-medium text-accent-text hover:underline"
                >
                  {u.link.label}
                  <ChevronRightIcon className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <span className="mr-1 text-[13px] text-subtle">Built for</span>
        {BUILT_FOR.map((b) => (
          <span
            key={b}
            className="rounded-full border border-line bg-surface/80 px-3 py-1 text-[13px] text-muted"
          >
            {b}
          </span>
        ))}
      </div>
    </section>
  );
}

/** Only what the server actually does; the privacy dashboard shows it per call. */
const PRIVACY = [
  [
    'Your voice is not recorded',
    'Speech is streamed to Azure for recognition and the translated voice. VoLingo never saves the audio.',
  ],
  [
    'Video is not stored',
    'The picture travels between the two browsers (WebRTC), through a relay on mobile data. It is not stored by our server.',
  ],
  [
    'Words are deleted when the call ends',
    'Only the last few sentences are kept in memory during the call, never written to disk or logs.',
  ],
  ['No account', 'Nothing to sign up for. Your settings stay in this browser.'],
] as const;

function PrivacySection() {
  return (
    <section
      aria-labelledby="privacy-title"
      className="mt-14 rounded-2xl border border-line bg-surface/80 p-5 lg:col-span-2 lg:mt-20 lg:p-8"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2
            id="privacy-title"
            className="flex items-center gap-2 text-xl font-semibold tracking-tight lg:text-2xl"
          >
            <ShieldIcon className="h-5 w-5 text-accent-text" />
            Private by design
          </h2>
          <p className="mt-1.5 max-w-prose text-[15px] leading-relaxed text-muted">
            What happens to your voice, video and words.
          </p>
        </div>
        <a
          href="/?mode=privacy"
          className="inline-flex min-h-10 items-center gap-1 text-sm font-medium text-accent-text hover:underline"
        >
          Open the privacy dashboard
          <ChevronRightIcon className="h-3.5 w-3.5" />
        </a>
      </div>
      <ul className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-2">
        {PRIVACY.map(([title, detail]) => (
          <li key={title} className="flex gap-3">
            <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-ok-text" />
            <span className="text-sm leading-relaxed">
              <span className="block font-medium">{title}</span>
              <span className="text-muted">{detail}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Last prompt on the page: back to the language choice at the top. */
function FinalCta() {
  function toSettings() {
    const chosen = document.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    chosen?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    chosen?.focus({ preventScroll: true });
  }
  return (
    <section
      aria-labelledby="cta-title"
      className="mt-14 flex flex-col items-start gap-4 lg:col-span-2 lg:mt-20 lg:flex-row lg:items-center lg:justify-between"
    >
      <div>
        <h2 id="cta-title" className="text-xl font-semibold tracking-tight lg:text-2xl">
          Ready when you are
        </h2>
        <p className="mt-1.5 text-[15px] text-muted">
          Choose your language and share the link. It takes a few seconds.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="lg" onClick={toSettings}>
          Start a call
        </Button>
        <a
          href="/?mode=face"
          className="inline-flex h-12 items-center rounded-xl border border-line-strong px-5 text-[15px] font-medium transition-colors hover:bg-raised"
        >
          Face to face
        </a>
      </div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="mt-14 flex flex-col gap-5 border-t border-line pt-8 lg:col-span-2 lg:mt-20 lg:flex-row lg:items-start lg:justify-between">
      <div className="flex flex-col gap-2">
        <Wordmark />
        <p className="text-[13px] text-subtle">
          Arabic (Egyptian, Gulf, Levantine, Moroccan) · English · French
        </p>
      </div>
      <nav aria-label="Footer" className="flex flex-wrap gap-x-6 gap-y-1 text-sm text-muted">
        <a className="inline-flex min-h-10 items-center hover:text-fg" href="/">
          Video call
        </a>
        <a className="inline-flex min-h-10 items-center hover:text-fg" href="/?mode=face">
          Face to face
        </a>
        <a className="inline-flex min-h-10 items-center hover:text-fg" href="/?mode=voice">
          Voice message
        </a>
        <a className="inline-flex min-h-10 items-center hover:text-fg" href="/?mode=privacy">
          Privacy dashboard
        </a>
      </nav>
    </footer>
  );
}

const STEPS = [
  ['Choose your language', 'Arabic (Egyptian, Gulf, Levantine or Moroccan), English or French.'],
  ['Share the link', 'The other person opens it on their phone and picks their own language.'],
  ['Just talk', 'Each of you hears the other in your own language, with live captions.'],
] as const;

/** The language an invited person gets by default, given the host's. */
function partnerOf(host: Language): Language {
  return isArabic(host) ? 'en-US' : 'ar-EG';
}

export function Lobby(props: {
  invitedRoom: string | null;
  error: string | null;
  onStart: (p: Participant) => Promise<void>;
}) {
  const invited = props.invitedRoom !== null;
  const initial = saved();
  const [language, setLanguage] = useState<Language>(initial.language ?? 'ar-EG');
  // The language of the person who sent the invite, once the server tells us.
  const [hostLanguage, setHostLanguage] = useState<Language | null>(null);
  // The call already has two people (checked before asking for camera and mic).
  const [roomFull, setRoomFull] = useState(false);
  const [gender, setGender] = useState<Gender>(initial.gender ?? 'male');
  const [formality, setFormality] = useState<Formality>(initial.formality ?? 'vous');
  const [mode, setMode] = useState<CallMode>(initial.mode ?? 'standard');
  const [role, setRole] = useState<'agent' | 'customer'>(initial.role ?? 'customer');
  const [carryTone, setCarryTone] = useState(initial.carryTone ?? false);
  const [access, setAccess] = useState<AccessMode>(initial.access ?? 'standard');
  const [glossary, setGlossary] = useState<GlossaryEntry[]>(loadGlossary);
  const [busy, setBusy] = useState(false);
  const room = props.invitedRoom;
  useEffect(() => {
    if (!room) return;
    let gone = false;
    fetch(`/api/rooms/${encodeURIComponent(room)}?client=${encodeURIComponent(clientId())}`)
      .then((r) =>
        r.ok ? (r.json() as Promise<{ language: Language | null; full?: boolean }>) : null,
      )
      .then((v) => {
        if (!gone && v?.full) setRoomFull(true);
        const host = v?.language ? LanguageSchema.safeParse(v.language).data : undefined;
        if (gone || !host) return;
        setHostLanguage(host);
        // Never start an invited person on a language that cannot pair with the host's.
        setLanguage((cur) => (isSupportedDirection(cur, host) ? cur : partnerOf(host)));
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [room]);

  // The languages the other person can speak, given mine.
  const partners = hostLanguage
    ? [hostLanguage]
    : LanguageSchema.options.filter((l) => isSupportedDirection(language, l));
  const clash = hostLanguage !== null && !isSupportedDirection(language, hostLanguage);

  function updateGlossary(list: GlossaryEntry[]) {
    setGlossary(list);
    saveGlossary(list);
  }

  async function submit() {
    if (clash) return;
    const p: Participant = { language, gender, formality };
    if (access !== 'standard') p.access = access;
    if (carryTone) p.carryTone = true;
    if (mode !== 'standard') p.mode = mode;
    if (mode === 'customer-service') p.role = role;
    localStorage.setItem('volingo-settings', JSON.stringify(p));
    if (glossary.length) p.glossary = glossary;
    setBusy(true);
    await props.onStart(p);
    setBusy(false);
  }

  return (
    <main className="bg-app photo-home min-h-dvh">
      <div className="pt-safe mx-auto w-full max-w-md px-5 lg:max-w-5xl lg:px-8">
        <header className="flex items-center justify-between gap-3 py-4">
          <Wordmark />
          <a
            href="/?mode=privacy"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-muted transition-colors hover:bg-white/5 hover:text-fg"
          >
            <ShieldIcon className="h-4 w-4" />
            Privacy
          </a>
        </header>

        <div
          className={cx(
            // Room for the pinned action bar (taller when it shows an error).
            props.error ? 'pb-80' : 'pb-52',
            'lg:grid lg:grid-cols-[minmax(0,1fr)_420px] lg:items-start lg:gap-x-16 lg:pt-10 lg:pb-16',
          )}
        >
          {/* Introduction */}
          <section className="animate-fade-up pt-6 lg:pt-0">
            {!invited && <FaceBubbles />}
            {invited ? (
              <Badge tone="ok" className="mb-4">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden="true" />
                You've been invited to a call
              </Badge>
            ) : (
              <Badge tone="neutral" className="mb-4">
                <LanguagesIcon className="h-3.5 w-3.5" />
                Arabic (Egyptian, Gulf, Levantine, Moroccan) · English · French
              </Badge>
            )}
            <h1 className="text-[28px] leading-[1.15] font-semibold tracking-tight text-balance lg:text-5xl lg:leading-[1.08]">
              {invited ? (
                'Join the call in your own language'
              ) : (
                <>
                  Video calls,
                  <span className="block text-muted">each in your own language.</span>
                </>
              )}
            </h1>
            <p className="mt-3 max-w-prose text-[15px] leading-relaxed text-muted lg:mt-5 lg:text-lg">
              {invited
                ? hostLanguage
                  ? `The other person speaks ${LANGUAGE_LABELS[hostLanguage]}. Choose the language you speak. Everything you say is translated and spoken to them.`
                  : 'Choose the language you speak. The other person has already chosen theirs. Everything you say is translated and spoken to them.'
                : 'A video call where everything you say is translated and spoken to the other person, with live captions for both of you.'}
            </p>
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted lg:mt-6">
              {TRUST.map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <CheckIcon className="h-3.5 w-3.5 text-ok-text" />
                  {t}
                </li>
              ))}
            </ul>
            {!invited && <ModeTiles />}
          </section>

          {/* Your settings: right column on large screens */}
          <section
            aria-label="Your settings"
            className="mt-8 flex flex-col gap-6 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:rounded-2xl lg:border lg:border-line lg:bg-surface/80 lg:p-6"
          >
            <fieldset>
              <FieldLabel>I speak</FieldLabel>
              <div className="flex flex-col gap-2" role="radiogroup" aria-label="I speak">
                {LanguageSchema.options.map((code) => {
                  const active = language === code;
                  // An invited person cannot pick a language the host's cannot pair with.
                  const blocked =
                    hostLanguage !== null && !isSupportedDirection(code, hostLanguage);
                  return (
                    <button
                      key={code}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={blocked}
                      onClick={() => setLanguage(code)}
                      className={cx(
                        'flex items-center gap-3 rounded-xl border p-3 text-left transition-colors',
                        active
                          ? 'border-accent/70 bg-accent/10'
                          : blocked
                            ? 'cursor-not-allowed border-line bg-surface opacity-45'
                            : 'border-line bg-surface hover:border-line-strong hover:bg-raised',
                      )}
                    >
                      <LanguageMark code={code} active={active} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="text-[15px] font-medium" dir="auto">
                          {LANGUAGE_NATIVE_LABELS[code]}
                        </span>
                        <span className="text-[13px] text-subtle">
                          {LANGUAGE_LABELS[code]}
                          {blocked &&
                            hostLanguage &&
                            (code === hostLanguage
                              ? ' · the other person speaks it already'
                              : ` · can't be paired with ${LANGUAGE_LABELS[hostLanguage]}`)}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className={cx(
                          'grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors',
                          active ? 'border-accent bg-accent text-white' : 'border-line-strong',
                        )}
                      >
                        {active && <CheckIcon className="h-3.5 w-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
              <div
                className="mt-3 flex items-center gap-3 rounded-xl border border-line bg-white/[0.02] px-3 py-2.5"
                aria-live="polite"
              >
                <LanguagePair
                  from={language}
                  to={partners}
                  label={`Translated between ${LANGUAGE_LABELS[language]} and ${partners.map((l) => LANGUAGE_LABELS[l]).join(' or ')}`}
                />
                <p className="min-w-0 text-[13px] leading-snug text-muted">
                  {invited ? 'Translated to and from ' : 'They can speak '}
                  <span className="text-fg">
                    {partners.map((l) => LANGUAGE_LABELS[l]).join(' or ')}
                  </span>
                  {invited ? '.' : '. They choose when they open your link.'}
                </p>
              </div>
            </fieldset>

            <fieldset>
              <FieldLabel>I am</FieldLabel>
              <Segmented
                label="I am"
                value={gender}
                onChange={setGender}
                options={[
                  { value: 'male', label: 'Male · راجل' },
                  { value: 'female', label: 'Female · ست' },
                ]}
              />
              <Hint>So Arabic addressed to you uses the right grammar.</Hint>
            </fieldset>

            {language === 'fr-FR' && (
              <fieldset className="animate-fade-up">
                <FieldLabel>On s'adresse à moi en…</FieldLabel>
                <Segmented
                  label="On s'adresse à moi en"
                  value={formality}
                  onChange={setFormality}
                  options={[
                    { value: 'vous', label: 'vous' },
                    { value: 'tu', label: 'tu' },
                  ]}
                />
              </fieldset>
            )}

            <details className={cx(card, 'group')}>
              <summary className="flex min-h-12 list-none items-center justify-between gap-3 px-4 text-sm font-medium select-none [&::-webkit-details-marker]:hidden">
                <span>
                  More options{' '}
                  <span className="font-normal text-subtle">
                    (optional{glossary.length ? `, glossary: ${glossary.length}` : ''})
                  </span>
                </span>
                <ChevronDownIcon className="h-4 w-4 text-subtle transition-transform group-open:rotate-180" />
              </summary>
              <div className="flex flex-col gap-6 border-t border-line px-4 pt-4 pb-5">
                <fieldset className="min-w-0">
                  <FieldLabel>Call type</FieldLabel>
                  <Segmented
                    label="Call type"
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'standard', label: 'Everyday' },
                      { value: 'appointment', label: 'Medical / admin' },
                      { value: 'customer-service', label: 'Customer service' },
                    ]}
                  />
                  {mode === 'customer-service' && (
                    <div className="animate-fade-up mt-3 flex flex-col gap-2">
                      <Segmented
                        label="My role"
                        value={role}
                        onChange={setRole}
                        options={[
                          { value: 'agent', label: "I'm the agent" },
                          { value: 'customer', label: "I'm the customer" },
                        ]}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => {
                            setRole('agent');
                            setLanguage('fr-FR');
                            setFormality('vous');
                          }}
                        >
                          Preset: French agent
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1"
                          onClick={() => {
                            setRole('customer');
                            setLanguage('ar-EG');
                          }}
                        >
                          Preset: Egyptian customer
                        </Button>
                      </div>
                      <Hint>
                        Polite register both ways, quick replies for the agent, and a button to hand
                        the call to a human interpreter.
                      </Hint>
                    </div>
                  )}
                  {mode === 'appointment' && (
                    <Callout tone="warn" className="animate-fade-up mt-3">
                      <span className="text-[13px]">
                        Appointment mode: clear warnings for both people, every translation marked
                        as automatic, and a button to ask for a human interpreter.
                      </span>
                    </Callout>
                  )}
                </fieldset>

                <Toggle
                  checked={carryTone}
                  onChange={setCarryTone}
                  label="Carry over my tone"
                  hint="Questions, surprise and urgency are heard in the translated voice."
                />

                <fieldset className="min-w-0">
                  <FieldLabel>Accessibility</FieldLabel>
                  <Segmented
                    label="Accessibility"
                    value={access}
                    onChange={setAccess}
                    options={[
                      { value: 'standard', label: 'Standard' },
                      { value: 'text-only', label: 'Text only' },
                      { value: 'audio-only', label: 'Audio only' },
                    ]}
                  />
                  <Hint>
                    {access === 'text-only'
                      ? 'For hearing loss: large captions and a vibration for each new one, no translated voice.'
                      : access === 'audio-only'
                        ? 'For low vision: no video, large buttons, and every translation is spoken, with a spoken warning when one needs checking.'
                        : 'Captions and translated voice (the normal call).'}
                  </Hint>
                </fieldset>

                <fieldset className="min-w-0">
                  <FieldLabel>
                    My glossary{glossary.length ? ` · ${glossary.length}` : ''}
                  </FieldLabel>
                  <GlossaryEditor value={glossary} onChange={updateGlossary} />
                </fieldset>
              </div>
            </details>

            {/* Primary action: pinned to the bottom on phones, inline on large screens */}
            <div className="pb-safe fixed inset-x-0 bottom-0 z-20 bg-linear-to-t from-canvas from-60% to-transparent px-5 pt-8 lg:static lg:bg-none lg:p-0">
              <div className="mx-auto flex max-w-md flex-col gap-2.5 lg:max-w-none">
                {props.error && (
                  <Callout tone="danger" role="alert">
                    {props.error}
                  </Callout>
                )}
                {roomFull && !props.error && (
                  <Callout tone="danger" role="alert">
                    This call already has two people. Ask for a new invite link.
                  </Callout>
                )}
                <Button
                  variant="primary"
                  size="lg"
                  disabled={busy || clash || roomFull}
                  onClick={submit}
                  className="w-full"
                >
                  {busy ? (
                    <>
                      <Spinner />
                      Waiting for camera and microphone…
                    </>
                  ) : invited ? (
                    'Join the call'
                  ) : (
                    'Start a call'
                  )}
                </Button>
                <p className="text-center text-xs text-subtle">
                  Your browser will ask to use your camera and microphone.
                </p>
              </div>
            </div>
          </section>

          {/* Everything secondary: left column on large screens */}
          {!invited && (
            <div className="mt-10 flex flex-col gap-8 lg:col-start-1 lg:row-start-2 lg:mt-12">
              <section aria-labelledby="how-title">
                <Photo
                  name="volingo-business-meeting"
                  alt="Seen over someone's shoulder: a laptop showing a video call between two people."
                  height960={540}
                  sizes="(min-width: 1024px) 476px, (min-width: 448px) 408px, 100vw"
                  className="mb-5 aspect-video rounded-xl border border-line"
                />
                <h2 id="how-title" className="mb-3 text-[13px] font-medium text-muted">
                  How it works
                </h2>
                <ol className="flex flex-col gap-3">
                  {STEPS.map(([title, detail], i) => (
                    <li key={title} className="flex gap-3">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line-strong text-xs font-medium text-muted tabular-nums">
                        {i + 1}
                      </span>
                      <span className="text-sm leading-6">
                        <span className="font-medium">{title}.</span>{' '}
                        <span className="text-muted">{detail}</span>
                      </span>
                    </li>
                  ))}
                </ol>
              </section>

              <ExampleConversation />

              <JoinWithCode />
            </div>
          )}

          {!invited && <WaysToTalk />}
          {!invited && <PrivacySection />}
          {!invited && <FinalCta />}

          <div className="mt-10 lg:col-span-2 lg:mt-14">
            <EmergencyNotice />
          </div>

          <Footer />
        </div>
      </div>
    </main>
  );
}
