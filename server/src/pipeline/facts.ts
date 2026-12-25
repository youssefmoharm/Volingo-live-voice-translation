import type { KeyFact } from '@volingo/shared';
import type { TranslationResult } from '../providers/types.ts';
import { extractNumbers } from './numbers.ts';

// A number with what makes it meaningful around it: currency, unit, time.
const NUMBER_FACT =
  /(?:[$€£]\s?)?\d+(?:[:.,/\-h\u00a0 ]\d+)*(?:\s?(?:%|€|\$|£|EGP|LE|euros?|dollars?|pounds?|jinehs?|livres?|جنيه|يورو|دولار|[AaPp]\.?[Mm]\.?|h\b|min(?:utes?)?|km|kg|mg|ml))?/gu;

const squash = (s: string) => s.toLowerCase().replace(/[\s\p{P}]+/gu, '');

/**
 * Key facts of one translated sentence (numbers, prices, times, phone numbers,
 * names and addresses), pinned for both people. Called only for translations
 * the reviewer approved, so a pinned fact has already been checked against the
 * original: each number is kept only if the original has the same digits.
 */
export function keyFacts(original: string, result: TranslationResult): KeyFact[] {
  const facts: KeyFact[] = [];
  const inOriginal = new Set(extractNumbers(original));
  for (const m of result.translation.matchAll(NUMBER_FACT)) {
    const text = m[0].trim();
    const digits = extractNumbers(text);
    if (!digits.length || !digits.every((d) => inOriginal.has(d))) continue;
    facts.push({ kind: 'number', original: null, translated: text });
  }
  const orig = squash(original);
  const trans = squash(result.translation);
  for (const { source, target } of result.names) {
    if (!source.trim() || !target.trim()) continue;
    if (!orig.includes(squash(source)) || !trans.includes(squash(target))) continue;
    facts.push({
      kind: 'name',
      original: source.trim() === target.trim() ? null : source.trim(),
      translated: target.trim(),
    });
  }
  return facts;
}
