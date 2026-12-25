import type { GlossaryEntry, Language, ReviewWarning } from '@volingo/shared';
import type { TranslationResult } from '../providers/types.ts';
import { glossaryMisses } from './glossary.ts';
import { missingNumbers } from './numbers.ts';

// Words that mark medical, legal or financial content, as a deterministic
// backstop to the model's own `sensitive` flag.
const SENSITIVE_LATIN =
  /\b(doctors?|hospital|ambulance|medic\w*|medicine|surgery|prescription|pain|lawyer|attorney|court|lawsuit|contract|police|loan|mortgage|bank|médecin|docteur|hôpital|urgences|douleur|ordonnance|avocat|tribunal|contrat|banque|prêt)\b/i;
const SENSITIVE_ARABIC = [
  'دكتور',
  'دكتوره',
  'مستشفى',
  'مستشفي',
  'اسعاف',
  'إسعاف',
  'دوا',
  'دواء',
  'علاج',
  'عمليه',
  'عملية',
  'محامي',
  'محكمه',
  'محكمة',
  'قضيه',
  'قضية',
  'عقد',
  'بنك',
  'قرض',
];
// Arabic has no \b in JS regexes: match whole words, allowing the common
// prefixes و (and), ب (with/at), ل (to), ال (the) and combinations.
const SENSITIVE_ARABIC_RE = new RegExp(
  `(^|[^\\p{L}])(و|ف)?(ب|ل|لل)?(ال)?(${SENSITIVE_ARABIC.join('|')})(?=$|[^\\p{L}])`,
  'u',
);
const isSensitive = (text: string) => SENSITIVE_LATIN.test(text) || SENSITIVE_ARABIC_RE.test(text);

export interface ReviewInput {
  original: string;
  confidence: number | null;
  result: TranslationResult;
  /** Glossary entries found in the original (optional). */
  glossary?: GlossaryEntry[];
  target?: Language;
}

export interface ReviewOutcome {
  /** False when the translation must not be played without confirmation. */
  approved: boolean;
  warnings: ReviewWarning[];
  sensitive: boolean;
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s\p{P}]+/gu, '');

// Words around a name that a translation may phrase its own way ("Tahrir
// Street" / "rue Tahrir" / "شارع التحرير"): they are not the name itself.
const GENERIC = new Set([
  'street',
  'st',
  'road',
  'rd',
  'avenue',
  'ave',
  'square',
  'district',
  'city',
  'the',
  'of',
  'rue',
  'avenue',
  'boulevard',
  'place',
  'quartier',
  'ville',
  'du',
  'de',
  'des',
  'la',
  'le',
  'les',
  'l',
  'al',
  'el',
  'شارع',
  'ميدان',
  'حي',
  'مدينة',
  'منطقة',
]);

/**
 * True when the translation keeps the name, even if the model's own name
 * list spells the wrapper differently: every distinctive word of it must be
 * there ("rue du Tahrir" is kept by "12, rue Tahrir"). A changed or dropped
 * name ("Mohamed" -> "Ahmed") is still caught.
 */
function keepsName(target: string, translation: string): boolean {
  const trans = squash(translation);
  if (trans.includes(squash(target))) return true;
  const words = target
    .split(/[\s\p{P}]+/u)
    .map(squash)
    .filter((w) => w.length >= 2 && !GENERIC.has(w));
  return words.length > 0 && words.every((w) => trans.includes(w));
}

/**
 * Reviews a translation before it is played. Low ASR confidence is handled
 * earlier (the pipeline says "please repeat" and never translates).
 */
export function review({ original, result, glossary, target }: ReviewInput): ReviewOutcome {
  const warnings: ReviewWarning[] = [];

  const missing = missingNumbers(original, result.translation);
  if (missing.length > 0) {
    warnings.push({
      kind: 'number-mismatch',
      detail: `Number(s) ${missing.join(', ')} from the original are not in the translation.`,
    });
  }

  // Names the model reported: the source form must really be in the original
  // (otherwise ignore it), and the target form must really be in the translation.
  const orig = squash(original);
  for (const { source, target } of result.names) {
    if (!source.trim() || !orig.includes(squash(source))) continue;
    if (!target.trim() || !keepsName(target, result.translation)) {
      warnings.push({
        kind: 'name-mismatch',
        detail: `"${source}" may have been changed or dropped.`,
      });
    }
  }

  if (glossary?.length && target) {
    for (const miss of glossaryMisses(glossary, result.translation, target)) {
      warnings.push({
        kind: 'glossary-mismatch',
        detail: `Glossary term "${miss.term}" should be "${miss.translation || miss.term}".`,
      });
    }
  }

  return {
    approved: warnings.length === 0,
    warnings,
    sensitive: result.sensitive || isSensitive(original) || isSensitive(result.translation),
  };
}
