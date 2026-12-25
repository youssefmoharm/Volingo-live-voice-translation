import { expect, test } from 'vitest';
import { buildSystemPrompt } from '../providers/prompt.ts';
import { glossaryFor, glossaryMisses } from './glossary.ts';
import { review } from './reviewer.ts';

const mine = [
  { term: 'Moharram', translation: '' },
  { term: 'شركة النيل', translation: 'Nile Co.' },
  { term: 'Doudou', translation: 'دودو' },
];
const theirs = [{ term: 'VoLingo', translation: '' }];

test('picks only the entries that occur in the sentence, from both glossaries', () => {
  expect(glossaryFor('أنا شغال في شركة  النيل مع volingo', mine, theirs)).toEqual([
    mine[1],
    theirs[0],
  ]);
  expect(glossaryFor('Hello there', mine, theirs)).toEqual([]);
  expect(glossaryFor('Hello', undefined)).toEqual([]);
});

test('ignores Arabic hamza and diacritic differences', () => {
  expect(glossaryFor('أحمد جه', [{ term: 'احمد', translation: 'Ahmed' }])).toHaveLength(1);
});

test('flags an entry whose fixed translation is missing', () => {
  expect(glossaryMisses([mine[1]!], 'I work at the River Company', 'en-US')).toEqual([mine[1]]);
  expect(glossaryMisses([mine[1]!], 'I work at Nile Co.', 'en-US')).toEqual([]);
});

test('a Latin term without translation must stay unchanged in English or French', () => {
  expect(glossaryMisses([mine[0]!], 'This is Muharram speaking', 'en-US')).toHaveLength(1);
  expect(glossaryMisses([mine[0]!], 'Ici Moharram', 'fr-FR')).toHaveLength(0);
  // Into Arabic the script changes, so it cannot be checked word for word.
  expect(glossaryMisses([mine[0]!], 'معاك محرم', 'ar-EG')).toHaveLength(0);
});

test('the reviewer holds a translation that breaks the glossary', () => {
  const out = review({
    original: 'أنا من شركة النيل',
    confidence: 0.9,
    result: { translation: 'I am from the River Company', names: [], sensitive: false },
    glossary: [mine[1]!],
    target: 'en-US',
  });
  expect(out.approved).toBe(false);
  expect(out.warnings[0]?.kind).toBe('glossary-mismatch');
});

test('the prompt lists the glossary only when there is one', () => {
  const base = {
    text: 'أنا من شركة النيل',
    source: 'ar-EG' as const,
    target: 'en-US' as const,
    speakerGender: 'male' as const,
    listenerGender: 'female' as const,
    formality: 'vous' as const,
  };
  expect(buildSystemPrompt(base)).not.toContain('glossary');
  const p = buildSystemPrompt({ ...base, glossary: [mine[1]!, mine[0]!] });
  expect(p).toContain('"شركة النيل" -> always "Nile Co."');
  expect(p).toContain('"Moharram" -> keep as is');
});
