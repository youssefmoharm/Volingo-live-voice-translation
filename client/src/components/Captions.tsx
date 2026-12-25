import type { Language } from '@volingo/shared';
import { useEffect, useRef } from 'react';
import type { Caption } from '../call/session.ts';
import { AlertIcon, InfoIcon, VolumeIcon } from './icons.tsx';
import { Badge, cx, languageCode } from './ui.tsx';

const TONE_LABEL = { question: 'Question', surprise: 'Surprise', urgent: 'Urgent' } as const;

function Translating() {
  return (
    <p className="flex items-center gap-2 text-sm text-muted">
      <span className="typing-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </span>
      Translating
    </p>
  );
}

/**
 * Live captions. For the other person's speech the translation is the main
 * text and their original is shown underneath; for your own speech it is the
 * other way round ("They hear: ...").
 */
export function Captions(props: {
  captions: Caption[];
  sensitiveNote: string;
  /** Text-only mode: larger translation text. */
  large?: boolean;
  onPlayHeld: (id: string) => void;
  myLanguage?: Language;
  peerLanguage?: Language | null;
}) {
  const end = useRef<HTMLLIElement | null>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a Promise from scrollIntoView,
    // which React would mistake for a cleanup function.
    end.current?.scrollIntoView({ block: 'end' });
  }, [props.captions]);

  return (
    <ol role="log" aria-label="Live captions" className="flex flex-col gap-2.5">
      {props.captions.map((c) => {
        const tone = c.tone && c.tone !== 'neutral' ? TONE_LABEL[c.tone] : null;
        const repeat = c.status === 'repeat';
        const spoken = c.mine ? props.myLanguage : props.peerLanguage;
        return (
          <li
            key={`${c.mine ? 'me' : 'peer'}-${c.id}`}
            className={cx(
              'animate-fade-up flex max-w-[88%] flex-col gap-1 rounded-2xl border px-3.5 py-2.5 break-words',
              c.mine
                ? 'self-end rounded-br-md border-accent/30 bg-accent/[0.14]'
                : 'self-start rounded-bl-md border-line bg-raised',
              c.status === 'ignored' && 'opacity-50',
            )}
          >
            <p className="flex items-center gap-2 text-[11px] font-medium text-subtle">
              <span>
                {c.mine ? 'You' : 'Them'}
                {/* The language this line was spoken in, as in "Them · EN". */}
                {spoken && ` · ${languageCode(spoken)}`}
              </span>
              {tone && <Badge tone="accent">{tone}</Badge>}
            </p>

            {c.mine ? (
              <>
                <p className="text-[15px] leading-snug" dir="auto">
                  {c.original}
                </p>
                {c.status === 'translating' && <Translating />}
                {c.translation && (
                  <p
                    className={cx(
                      'text-[13px] leading-snug',
                      repeat ? 'text-warn-text' : 'text-muted',
                    )}
                    dir="auto"
                  >
                    {!repeat && <span className="text-subtle">They hear: </span>}
                    {c.translation}
                  </p>
                )}
              </>
            ) : (
              <>
                {c.status === 'translating' && <Translating />}
                {c.translation && (
                  <p
                    className={cx(
                      'leading-snug font-medium',
                      props.large ? 'text-2xl' : 'text-[17px]',
                      repeat && 'text-warn-text',
                    )}
                    dir="auto"
                  >
                    {c.translation}
                  </p>
                )}
                <p className="text-[13px] leading-snug text-subtle" dir="auto">
                  {c.original}
                </p>
              </>
            )}

            {c.status === 'ignored' && (
              <p className="text-xs text-muted">
                Not sent: heard while a translation was playing. Tap Skip first to talk over it.
              </p>
            )}

            {c.warnings.length > 0 && (
              <div className="mt-1 rounded-xl border border-warn/25 bg-warn/[0.08] p-2.5 text-[13px]">
                <p className="flex items-center gap-1.5 font-medium text-warn-text">
                  <AlertIcon className="h-4 w-4 shrink-0" />
                  Check before trusting this translation
                </p>
                <ul className="mt-1 list-disc pl-5 text-fg/85 marker:text-warn-text/60">
                  {c.warnings.map((w, i) => (
                    <li key={i}>{w.detail}</li>
                  ))}
                </ul>
                {!c.mine && c.status === 'held' && (
                  <button
                    type="button"
                    onClick={() => props.onPlayHeld(c.id)}
                    className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-lg bg-warn px-3 text-xs font-semibold text-gray-950 transition-colors hover:bg-warn-text"
                  >
                    <VolumeIcon className="h-3.5 w-3.5" />
                    Play anyway
                  </button>
                )}
                {c.mine && (
                  <p className="mt-1 text-fg/75">
                    The other person was asked to confirm. You may want to repeat it.
                  </p>
                )}
              </div>
            )}

            {c.sensitive && (
              <p className="mt-0.5 flex gap-1.5 text-xs text-info-text" dir="auto">
                <InfoIcon className="mt-px h-3.5 w-3.5 shrink-0" />
                {props.sensitiveNote}
              </p>
            )}
          </li>
        );
      })}
      <li ref={end} aria-hidden="true" className="h-0" />
    </ol>
  );
}
