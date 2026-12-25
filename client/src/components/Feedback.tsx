import { FEEDBACK_ISSUE_LABELS, FEEDBACK_ISSUES, type FeedbackIssue } from '@volingo/shared';
import { useState } from 'react';
import type { CallSummary } from '../call/session.ts';
import { CheckIcon, FileTextIcon, StarIcon } from './icons.tsx';
import { buttonClass, Button, Callout, card, cx, Logo, PrivacyLink, Spinner } from './ui.tsx';

const RATING_WORDS = ['', 'Bad', 'Poor', 'Okay', 'Good', 'Great'];

export function formatDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const mm = h ? String(m).padStart(2, '0') : String(m);
  return `${h ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/**
 * Shown when a call ends. After a real call (both people were live) it asks
 * for a star rating, what went wrong, and an optional comment.
 */
export function CallEnded(props: {
  reason: string | null;
  summary: CallSummary;
  onSubmit: (rating: number, issues: FeedbackIssue[], comment: string) => Promise<void>;
}) {
  const [rating, setRating] = useState(0);
  const [issues, setIssues] = useState<FeedbackIssue[]>([]);
  const [comment, setComment] = useState('');
  const [state, setState] = useState<'form' | 'sending' | 'sent' | 'skipped'>('form');
  const [error, setError] = useState<string | null>(null);
  const { summary } = props;

  function toggle(issue: FeedbackIssue) {
    setIssues((list) =>
      list.includes(issue) ? list.filter((i) => i !== issue) : [...list, issue],
    );
  }

  async function send() {
    setState('sending');
    setError(null);
    try {
      await props.onSubmit(rating, issues, comment.trim());
      setState('sent');
    } catch {
      setError("Couldn't send your feedback. Check your connection and try again.");
      setState('form');
    }
  }

  const askFeedback = summary.wasLive && state !== 'skipped';
  const newCallPrimary = !askFeedback || state === 'sent';

  return (
    <main className="bg-app photo-participants min-h-dvh">
      <div className="pt-safe pb-safe mx-auto flex min-h-dvh w-full max-w-md flex-col px-5">
        <header className="animate-fade-up flex flex-col items-center pt-12 text-center">
          <Logo size="lg" />
          <h1 className="mt-5 text-2xl font-semibold tracking-tight">Call ended</h1>
          {props.reason && <p className="mt-1.5 text-sm text-muted">{props.reason}</p>}
          {summary.wasLive && (
            <dl className="mt-6 grid w-full grid-cols-2 gap-2.5">
              <div className={cx(card, 'p-4 text-left')}>
                <dt className="text-[13px] text-subtle">Duration</dt>
                <dd className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
                  {formatDuration(summary.durationSec)}
                </dd>
              </div>
              <div className={cx(card, 'p-4 text-left')}>
                <dt className="text-[13px] text-subtle">Sentences translated</dt>
                <dd className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">
                  {summary.translations}
                </dd>
              </div>
            </dl>
          )}
        </header>

        {summary.summaryText && (
          <section className={cx(card, 'animate-fade-up mt-4 p-4')}>
            <h2 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-muted">
              <FileTextIcon className="h-4 w-4" />
              Call summary
            </h2>
            <p className="text-sm leading-relaxed whitespace-pre-line" dir="auto">
              {summary.summaryText}
            </p>
            <p className="mt-3 text-xs text-subtle">
              Shown on this phone only. The server forgot the call when it ended.
            </p>
          </section>
        )}

        {askFeedback && state !== 'sent' && (
          <section
            aria-labelledby="feedback-title"
            className={cx(card, 'animate-fade-up mt-4 flex flex-col gap-5 p-5')}
          >
            <div className="text-center">
              <h2 id="feedback-title" className="text-[17px] font-semibold">
                How was the call?
              </h2>
              <p className="mt-0.5 text-[13px] text-subtle">
                Your rating helps us improve the translation.
              </p>
            </div>

            <div className="flex flex-col items-center gap-1">
              <div className="flex gap-0.5" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={rating === n}
                    aria-label={`${n} star${n > 1 ? 's' : ''}: ${RATING_WORDS[n]}`}
                    onClick={() => setRating(n)}
                    className="rounded-lg p-1.5 transition-transform active:scale-90"
                  >
                    <StarIcon
                      filled={n <= rating}
                      className={cx(
                        'h-9 w-9 transition-colors',
                        n <= rating ? 'animate-pop text-warn' : 'text-white/20 hover:text-white/35',
                      )}
                    />
                  </button>
                ))}
              </div>
              <p className="h-5 text-sm font-medium text-warn-text" aria-live="polite">
                {RATING_WORDS[rating]}
              </p>
            </div>

            {rating > 0 && (
              <div className="animate-fade-up flex flex-col gap-5">
                <fieldset>
                  <legend className="mb-2.5 text-sm font-medium">
                    {rating >= 4 ? 'Anything we could do better?' : 'What went wrong?'}
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {FEEDBACK_ISSUES.map((issue) => {
                      const on = issues.includes(issue);
                      return (
                        <button
                          key={issue}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggle(issue)}
                          className={cx(
                            'inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] transition-colors',
                            on
                              ? 'border-accent/70 bg-accent/15 text-fg'
                              : 'border-line-strong bg-raised text-muted hover:text-fg',
                          )}
                        >
                          {on && <CheckIcon className="h-3.5 w-3.5 text-accent-text" />}
                          {FEEDBACK_ISSUE_LABELS[issue]}
                        </button>
                      );
                    })}
                  </div>
                </fieldset>

                <label className="flex flex-col gap-2">
                  <span className="text-sm font-medium">
                    Comments <span className="font-normal text-subtle">(optional)</span>
                  </span>
                  <textarea
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    maxLength={1000}
                    rows={3}
                    dir="auto"
                    placeholder="Tell us what happened…"
                    className="resize-none rounded-xl border border-line-strong bg-raised p-3 text-base placeholder:text-subtle hover:border-white/20 focus:border-accent-text focus:outline-none"
                  />
                </label>
              </div>
            )}

            {error && (
              <Callout tone="danger" role="alert">
                {error}
              </Callout>
            )}

            <div className="flex flex-col gap-1">
              <Button
                variant="primary"
                disabled={rating === 0 || state === 'sending'}
                onClick={send}
                className="w-full"
              >
                {state === 'sending' ? (
                  <>
                    <Spinner />
                    Sending…
                  </>
                ) : (
                  'Send feedback'
                )}
              </Button>
              <Button variant="ghost" onClick={() => setState('skipped')} className="w-full">
                Skip
              </Button>
            </div>
          </section>
        )}

        {state === 'sent' && (
          <section
            role="status"
            className="animate-fade-up mt-4 flex flex-col items-center gap-2 rounded-2xl border border-ok/25 bg-ok/[0.07] p-6 text-center"
          >
            <span className="animate-pop grid h-11 w-11 place-items-center rounded-full bg-ok text-gray-950">
              <CheckIcon className="h-6 w-6" />
            </span>
            <p className="text-[17px] font-semibold">Thanks for your feedback</p>
            <p className="text-sm text-muted">It helps make every call better.</p>
          </section>
        )}

        <div className="mt-6 flex justify-center">
          <PrivacyLink label="See what was kept and what was deleted" />
        </div>

        <div className="mt-auto pt-8 pb-2">
          <a
            href="/"
            className={cx(buttonClass(newCallPrimary ? 'primary' : 'secondary', 'lg'), 'w-full')}
          >
            New call
          </a>
        </div>
      </div>
    </main>
  );
}
