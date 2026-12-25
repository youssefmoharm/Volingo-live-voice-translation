import { NOT_FOR_EMERGENCIES, type Language } from '@volingo/shared';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Flag } from './flags.tsx';
import { AlertIcon, ArrowLeftIcon, CheckIcon, InfoIcon, ShieldIcon, SwapIcon } from './icons.tsx';

/** Joins class names, skipping empty ones. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}

// ── Buttons ─────────────────────────────────────────────────────────────

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-soft';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.14)] hover:bg-accent-hover',
  secondary: 'border border-line-strong bg-raised text-fg hover:bg-raised-hover',
  ghost: 'text-muted hover:bg-white/5 hover:text-fg',
  danger: 'bg-danger text-white hover:bg-danger-hover',
  'danger-soft': 'border border-danger/30 bg-danger/10 text-danger-text hover:bg-danger/20',
};

const SIZE: Record<ButtonSize, string> = {
  sm: 'min-h-9 gap-1.5 rounded-lg px-3 py-1.5 text-sm',
  md: 'min-h-11 gap-2 rounded-xl px-4 py-2 text-[15px]',
  lg: 'min-h-13 gap-2 rounded-xl px-5 py-2.5 text-base',
};

/** Button styles, also for links that look like buttons. */
export function buttonClass(variant: ButtonVariant = 'secondary', size: ButtonSize = 'md'): string {
  return cx(
    'inline-flex shrink-0 items-center justify-center text-center leading-tight font-medium transition-colors select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-45',
    VARIANT[variant],
    SIZE[size],
  );
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={type} className={cx(buttonClass(variant, size), className)} {...rest} />;
}

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'inline-block animate-spin rounded-full border-2 border-current border-t-transparent opacity-80',
        className ?? 'h-4 w-4',
      )}
    />
  );
}

// ── Surfaces and text ───────────────────────────────────────────────────

/** Hairline border plus a faint top highlight, so cards read as raised. */
export const card =
  'rounded-2xl border border-line bg-surface shadow-[inset_0_1px_0_rgb(255_255_255/0.04)]';

export function FieldLabel({
  children,
  as = 'legend',
}: {
  children: ReactNode;
  as?: 'legend' | 'p';
}) {
  const Tag = as;
  return <Tag className="mb-2 text-[13px] font-medium text-muted">{children}</Tag>;
}

export function Hint({ children }: { children: ReactNode }) {
  return <p className="mt-2 text-[13px] leading-relaxed text-subtle">{children}</p>;
}

// ── Status ──────────────────────────────────────────────────────────────

export type Tone = 'neutral' | 'info' | 'ok' | 'warn' | 'danger' | 'accent';

const TONE_TEXT: Record<Tone, string> = {
  neutral: 'text-muted',
  info: 'text-info-text',
  ok: 'text-ok-text',
  warn: 'text-warn-text',
  danger: 'text-danger-text',
  accent: 'text-accent-text',
};

const TONE_BOX: Record<Tone, string> = {
  neutral: 'border-line bg-white/[0.03]',
  info: 'border-sky-400/20 bg-sky-400/[0.07]',
  ok: 'border-ok/25 bg-ok/[0.07]',
  warn: 'border-warn/25 bg-warn/[0.08]',
  danger: 'border-danger/30 bg-danger/10',
  accent: 'border-accent/35 bg-accent/10',
};

const TONE_ICON: Partial<Record<Tone, (p: { className?: string }) => ReactNode>> = {
  info: InfoIcon,
  ok: CheckIcon,
  warn: AlertIcon,
  danger: AlertIcon,
  neutral: InfoIcon,
  accent: InfoIcon,
};

/** A boxed message. The icon and title carry the meaning, not only the color. */
export function Callout(props: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  icon?: ((p: { className?: string }) => ReactNode) | null;
  role?: 'alert' | 'status' | 'note';
  className?: string;
  dir?: 'auto';
}) {
  const tone = props.tone ?? 'neutral';
  const Icon = props.icon === undefined ? TONE_ICON[tone] : props.icon;
  return (
    <div
      role={props.role}
      dir={props.dir}
      className={cx('flex gap-3 rounded-xl border p-3 text-sm', TONE_BOX[tone], props.className)}
    >
      {Icon && (
        <span className={cx('mt-px shrink-0', TONE_TEXT[tone])}>
          <Icon className="h-[18px] w-[18px]" />
        </span>
      )}
      <div className="min-w-0 flex-1 leading-relaxed text-fg/90">
        {props.title && <p className={cx('font-medium', TONE_TEXT[tone])}>{props.title}</p>}
        {props.children}
      </div>
    </div>
  );
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-4 font-medium whitespace-nowrap',
        TONE_BOX[tone],
        TONE_TEXT[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const DOT: Record<'ok' | 'wait' | 'bad' | 'idle', string> = {
  ok: 'bg-ok',
  wait: 'bg-warn animate-pulse',
  bad: 'bg-danger animate-pulse',
  idle: 'bg-subtle',
};

export function StatusDot({ tone }: { tone: keyof typeof DOT }) {
  return <span aria-hidden="true" className={cx('h-2 w-2 shrink-0 rounded-full', DOT[tone])} />;
}

// ── Form controls ───────────────────────────────────────────────────────

/** A row of mutually exclusive choices (toggle buttons). */
export function Segmented<T extends string>(props: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  label?: string;
  /** Lay the options out in a 3-column grid (for long lists such as the six languages). */
  grid?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={props.label}
      className={cx(
        'gap-1 rounded-xl border border-line bg-surface p-1',
        props.grid ? 'grid grid-cols-3' : 'flex',
      )}
    >
      {props.options.map((o) => {
        const active = o.value === props.value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={active}
            onClick={() => props.onChange(o.value)}
            className={cx(
              'min-h-10 min-w-0 flex-1 rounded-lg px-2.5 py-2 text-sm leading-tight font-medium transition-colors',
              active
                ? 'border border-line-strong bg-raised text-fg shadow-sm'
                : 'border border-transparent text-muted hover:bg-white/[0.04] hover:text-fg',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle(props: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden="true"
        className="mt-0.5 flex h-6 w-10 shrink-0 items-center rounded-full border border-line-strong bg-raised p-0.5 transition-colors peer-checked:border-accent peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-text [&>span]:transition-transform peer-checked:[&>span]:translate-x-4"
      >
        <span className="h-[18px] w-[18px] rounded-full bg-white shadow-sm" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{props.label}</span>
        <span className="text-[13px] leading-relaxed text-subtle">{props.hint}</span>
      </span>
    </label>
  );
}

/** Text input styling shared by every screen. */
export const inputClass =
  'h-11 min-w-0 rounded-xl border border-line-strong bg-raised px-3.5 text-base text-fg placeholder:text-subtle transition-colors hover:border-white/20 focus:border-accent-text focus:outline-none';

// ── Brand and page chrome ───────────────────────────────────────────────

/** The VoLingo mark: a voice inside a circle of two halves, one per speaker. Same artwork as /favicon.svg. */
export function Logo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      className={cx('shrink-0', size === 'lg' ? 'h-14 w-14' : 'h-9 w-9')}
    >
      <rect width="64" height="64" rx="15" fill="#0f766e" />
      <g fill="none" strokeLinecap="round">
        <path d="M14.78 23.97A19 19 0 0 1 49.22 23.97" stroke="#fff" strokeWidth="4.5" />
        <path d="M49.22 40.03A19 19 0 0 1 14.78 40.03" stroke="#7fe3d5" strokeWidth="4.5" />
        <path d="M23 29V35M27.5 25V39M32 21V43M36.5 25V39M41 29V35" stroke="#fff" strokeWidth="3" />
      </g>
    </svg>
  );
}

export function Wordmark() {
  return (
    <div className="flex items-center gap-2.5">
      <Logo />
      <div className="leading-tight">
        <p className="text-[15px] font-semibold tracking-tight">VoLingo</p>
        <p className="text-xs text-subtle">Live voice translation</p>
      </div>
    </div>
  );
}

/** Header for secondary screens: a back button, a title and a subtitle. */
export function PageHeader(props: { title: string; subtitle?: string; backHref?: string }) {
  return (
    <header className="flex items-center gap-3 pt-4 pb-1">
      <a
        href={props.backHref ?? '/'}
        aria-label="Back"
        className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-surface text-muted transition-colors hover:text-fg"
      >
        <ArrowLeftIcon className="h-5 w-5" />
      </a>
      <div className="min-w-0">
        <h1 className="truncate text-[17px] leading-tight font-semibold tracking-tight">
          {props.title}
        </h1>
        {props.subtitle && <p className="truncate text-[13px] text-subtle">{props.subtitle}</p>}
      </div>
    </header>
  );
}

/** Flag tile for a language: Egypt, USA or France. */
export function LanguageMark({ code, active }: { code: Language; active?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        'grid h-10 w-10 shrink-0 place-items-center rounded-lg border transition-colors',
        active ? 'border-accent/50 bg-accent/20' : 'border-line bg-raised',
      )}
    >
      <Flag
        code={code}
        className={cx(
          'h-[22px] w-[30px] rounded-[3px] ring-1 ring-black/20 transition-opacity',
          !active && 'opacity-90',
        )}
      />
    </span>
  );
}

/** The short code shown for a language: AR, EN, FR. */
export const languageCode = (code: Language) => code.slice(0, 2).toUpperCase();

/**
 * A translation direction as two codes with arrows between them ("AR ⇄ EN").
 * `to` may be several languages ("AR ⇄ EN/FR") before the other person
 * chooses, or null while they have not joined.
 */
export function LanguagePair(props: {
  from: Language;
  to: Language | readonly Language[] | null;
  /** Spoken description, e.g. "Egyptian Arabic and English". */
  label: string;
  tone?: 'overlay' | 'surface';
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={props.label}
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold tracking-wide',
        props.tone === 'overlay'
          ? 'bg-black/55 text-white'
          : 'border border-line bg-raised text-fg',
        props.className,
      )}
    >
      {languageCode(props.from)}
      <SwapIcon className="h-3 w-3 opacity-70" />
      {props.to === null
        ? '··'
        : typeof props.to === 'string'
          ? languageCode(props.to)
          : props.to.map(languageCode).join('/')}
    </span>
  );
}

export function EmergencyNotice({ compact = false }: { compact?: boolean }) {
  const rest = NOT_FOR_EMERGENCIES.replace('Do not use it for emergency calls. ', '');
  if (compact) {
    return (
      <p role="note" className="text-center text-[11px] leading-snug text-subtle">
        <span className="font-medium text-warn-text">Not for emergency calls.</span>{' '}
        {/* Sideways phones have little height: keep only the headline there. */}
        <span className="phone-landscape:hidden">{rest}</span>
      </p>
    );
  }
  return (
    <Callout tone="warn" role="note" title="Not for emergency calls">
      <span className="text-[13px] text-fg/80">{rest}</span>
    </Callout>
  );
}

/** Small link to the privacy dashboard, shown on several screens. */
export function PrivacyLink({ label }: { label: string }) {
  return (
    <a
      href="/?mode=privacy"
      className="inline-flex min-h-10 items-center justify-center gap-1.5 self-center rounded-lg px-2 text-[13px] text-muted transition-colors hover:text-fg"
    >
      <ShieldIcon className="h-4 w-4" />
      <span className="underline decoration-line-strong underline-offset-4">{label}</span>
    </a>
  );
}
