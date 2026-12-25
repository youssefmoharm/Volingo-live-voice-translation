import { isArabic, type Language, type Tone } from '@volingo/shared';

// Deterministic tone detection: no extra model call, so it adds no delay.
// It looks at the speaker's words (and the translation's punctuation) and
// tells the voice how to say the translation.

const URGENT =
  /\b(urgent(ly)?|emergency|hurry|asap|right now|immediately|quick(ly)?|vite|tout de suite|immédiatement|dépêche[sz]?|urgence)\b/i;
const URGENT_AR = /(بسرعة|بسرعه|حالا|حالًا|فورا|فورًا|ضروري|مستعجل|الحق|إلحق|الحقني|طوارئ)/u;

const SURPRISE =
  /\b(wow|really|seriously|no way|oh my god|incredible|unbelievable|vraiment|sérieux|incroyable|c'est pas vrai|oh là là)\b/i;
const SURPRISE_AR = /(بجد|معقول|يا نهار|يا خبر|مش ممكن|إيه ده|ايه ده|يا سلام|يا ربي)/u;

// Egyptian questions often arrive without "?" from speech recognition.
const QUESTION_AR =
  /(^|\s)(هو|هي|إيه|ايه|فين|إمتى|امتى|إزاي|ازاي|ليه|مين|كام|هل|ممكن|تقدر|عندك|عندكم|إنت|انت|انتي|حضرتك)(\s|$)/u;
const QUESTION_EN =
  /^(who|what|when|where|why|how|which|is|are|am|do|does|did|can|could|would|will|should|have|has)\b/i;
const QUESTION_FR =
  /^(qui|que|quoi|quand|où|pourquoi|comment|combien|est-ce|quel(le)?s?)\b|-(tu|vous|il|elle)\b/i;

const endsWith = (s: string, chars: string) => chars.includes(s.trim().slice(-1));

export function detectTone(original: string, translation: string, source: Language): Tone {
  const both = `${original} ${translation}`;
  if (URGENT.test(both) || URGENT_AR.test(original) || URGENT_AR.test(translation)) return 'urgent';
  if (SURPRISE.test(both) || SURPRISE_AR.test(original) || SURPRISE_AR.test(translation))
    return 'surprise';
  if (endsWith(original, '?؟') || endsWith(translation, '?؟')) return 'question';
  const o = original.trim();
  const looksLikeQuestion = isArabic(source)
    ? QUESTION_AR.test(o.split(/\s+/).slice(0, 3).join(' ')) && !endsWith(o, '.!')
    : source === 'fr-FR'
      ? QUESTION_FR.test(o)
      : QUESTION_EN.test(o);
  return looksLikeQuestion ? 'question' : 'neutral';
}

/** Makes sure a question is spoken as a question (the voice follows the "?"). */
export function punctuateForTone(translation: string, tone: Tone, target: Language): string {
  if (tone !== 'question') return translation;
  const t = translation.trim();
  if (endsWith(t, '?؟')) return t;
  return `${t.replace(/[.!…]+$/u, '')}${isArabic(target) ? '؟' : '?'}`;
}
