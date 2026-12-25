import { type GlossaryEntry, isArabic, type Language } from '@volingo/shared';

/** Lower case, no spaces or punctuation, no Arabic diacritics or tatweel. */
export const squashTerm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/[\s\p{P}]+/gu, '');

/**
 * Glossary entries whose term occurs in the sentence, from both people's
 * glossaries (a family or company name matters to both sides of the call).
 * Only these go into the prompt, so a long glossary does not slow every sentence.
 */
export function glossaryFor(
  text: string,
  ...lists: (GlossaryEntry[] | undefined)[]
): GlossaryEntry[] {
  const hay = squashTerm(text);
  const seen = new Set<string>();
  const out: GlossaryEntry[] = [];
  for (const list of lists) {
    for (const e of list ?? []) {
      const key = squashTerm(e.term);
      if (!key || seen.has(key) || !hay.includes(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

const LATIN = /^[\p{Script=Latin}\d\s\p{P}]+$/u;

/**
 * Glossary entries the translation does not respect. An entry with a fixed
 * translation must appear as given. One without is checked only when it can
 * appear unchanged (a Latin-script term going into English or French).
 */
export function glossaryMisses(
  entries: GlossaryEntry[],
  translation: string,
  target: Language,
): GlossaryEntry[] {
  const hay = squashTerm(translation);
  return entries.filter((e) => {
    const expected = e.translation || (LATIN.test(e.term) && !isArabic(target) ? e.term : '');
    return expected !== '' && !hay.includes(squashTerm(expected));
  });
}
