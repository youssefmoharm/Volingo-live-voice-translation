import { MAX_GLOSSARY_ENTRIES, type GlossaryEntry } from '@volingo/shared';
import { useState } from 'react';
import { ArrowRightIcon, CloseIcon, PlusIcon } from './icons.tsx';
import { Button, cx, inputClass } from './ui.tsx';

const KEY = 'volingo-glossary';

/** The personal glossary lives on this phone only (localStorage). */
export function loadGlossary(): GlossaryEntry[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as GlossaryEntry[];
    return Array.isArray(list)
      ? list
          .filter((e) => typeof e?.term === 'string' && e.term.trim())
          .slice(0, MAX_GLOSSARY_ENTRIES)
      : [];
  } catch {
    return [];
  }
}

export function saveGlossary(list: GlossaryEntry[]): void {
  if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
  else localStorage.removeItem(KEY);
}

/**
 * Family names, company names and recurring terms. Each is kept exactly as
 * written, or always translated the way the user chose.
 */
export function GlossaryEditor(props: {
  value: GlossaryEntry[];
  onChange: (list: GlossaryEntry[]) => void;
}) {
  const [term, setTerm] = useState('');
  const [translation, setTranslation] = useState('');
  const full = props.value.length >= MAX_GLOSSARY_ENTRIES;

  function add() {
    const t = term.trim().slice(0, 60);
    if (!t || full) return;
    const next = [
      ...props.value.filter((e) => e.term !== t),
      { term: t, translation: translation.trim().slice(0, 60) },
    ];
    props.onChange(next);
    setTerm('');
    setTranslation('');
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px] leading-relaxed text-subtle">
        Names and words that must never be translated wrongly: family, company, products. Saved on
        this phone only.
      </p>
      {props.value.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line-strong px-3 py-3 text-center text-[13px] text-subtle">
          No terms yet.
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5" aria-label="My glossary">
          {props.value.map((e) => (
            <li
              key={e.term}
              className="flex items-center gap-2 rounded-xl border border-line bg-raised py-1.5 pr-1.5 pl-3 text-sm"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <strong className="truncate font-medium" dir="auto">
                  {e.term}
                </strong>
                <ArrowRightIcon className="h-3.5 w-3.5 shrink-0 text-subtle" />
                {e.translation ? (
                  <span className="truncate text-muted" dir="auto">
                    {e.translation}
                  </span>
                ) : (
                  <span className="truncate text-subtle">kept as is</span>
                )}
              </span>
              <button
                type="button"
                aria-label={`Remove ${e.term}`}
                onClick={() => props.onChange(props.value.filter((x) => x.term !== e.term))}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-subtle transition-colors hover:bg-white/5 hover:text-fg"
              >
                <CloseIcon className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            maxLength={60}
            dir="auto"
            placeholder="Name or term, e.g. Moharram"
            aria-label="Glossary term"
            className={cx(inputClass, 'w-full sm:flex-1')}
          />
          <input
            value={translation}
            onChange={(e) => setTranslation(e.target.value)}
            maxLength={60}
            dir="auto"
            placeholder="Say it as (optional)"
            aria-label="Fixed translation (optional)"
            className={cx(inputClass, 'w-full sm:flex-1')}
          />
        </div>
        <Button type="submit" size="sm" disabled={!term.trim() || full} className="self-start">
          {full ? (
            `Glossary full (${MAX_GLOSSARY_ENTRIES})`
          ) : (
            <>
              <PlusIcon className="h-4 w-4" />
              Add to my glossary
            </>
          )}
        </Button>
      </form>
    </div>
  );
}
