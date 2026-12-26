import { expect, test } from 'vitest';
import {
  buildSummaryPrompt,
  buildSummaryTranscript,
  buildSystemPrompt,
  buildUserMessage,
} from './prompt.ts';
import type { TranslationRequest } from './types.ts';

const base: TranslationRequest = {
  text: 'أناتعبان شويةومحتاج دكتور',
  source: 'ar-EG',
  target: 'en-US',
  speakerGender: 'male',
  listenerGender: 'female',
  formality: 'vous',
};

test('plain sentence has no extra sections', () => {
  expect(buildUserMessage(base)).toBe(
    `New sentence from the speaker, translate this:\n${base.text}`,
  );
});

test('adds conversation context and other recognition guesses', () => {
  const msg = buildUserMessage({
    ...base,
    alternatives: ['أنا تعبان شوية ومحتاج دكتور', base.text],
    context: [{ bySpeaker: false, original: 'How are you?', translation: 'عامل إيه؟' }],
  });
  expect(msg).toContain('Other person: How are you?');
  expect(msg).toContain('- أنا تعبان شوية ومحتاج دكتور');
  expect(msg.match(/أناتعبان/g)).toHaveLength(1); // the duplicate guess is dropped
});

test('system prompt explains run-together words and Egyptian تعبان', () => {
  const p = buildSystemPrompt(base);
  expect(p).toContain('run together');
  expect(p).toContain('unwell');
});

test('French target uses vous by default', () => {
  expect(buildSystemPrompt({ ...base, target: 'fr-FR' })).toContain('"vous"');
});

test('customer-service rules appear only in a customer-service call', () => {
  expect(buildSystemPrompt(base)).not.toContain('customer-service');
  expect(buildSystemPrompt({ ...base, serviceRole: 'agent' })).toContain('company agent');
  expect(buildSystemPrompt({ ...base, serviceRole: 'customer' })).toContain('never softened');
});

test('summary prompt asks for exact numbers in the reader language', () => {
  const p = buildSummaryPrompt('ar-EG');
  expect(p).toContain('Egyptian Arabic');
  expect(p).toContain('EXACTLY');
  expect(
    buildSummaryTranscript([
      { language: 'fr-FR', original: 'À jeudi', translation: 'نتقابل الخميس' },
    ]),
  ).toBe('French speaker: À jeudi  (translated: نتقابل الخميس)');
});

test('each Arabic dialect gets its own style, both as target and as source', () => {
  const toGulf = buildSystemPrompt({ ...base, source: 'en-US', target: 'ar-SA', text: 'Hi' });
  expect(toGulf).toContain('Gulf Arabic');
  expect(toGulf).toContain('الحين');
  expect(toGulf).not.toContain('Egyptian Arabic style examples');

  const toLevant = buildSystemPrompt({ ...base, source: 'fr-FR', target: 'ar-JO', text: 'Salut' });
  expect(toLevant).toContain('Levantine Arabic');
  expect(toLevant).toContain('بدي');

  const fromMorocco = buildSystemPrompt({ ...base, source: 'ar-MA', target: 'fr-FR' });
  expect(fromMorocco).toContain('Moroccan Arabic');
  expect(fromMorocco).toContain('Darija');
  expect(fromMorocco).toContain('"vous"');

  // Egyptian keeps its existing prompt and gets no dialect hint.
  const egypt = buildSystemPrompt(base);
  expect(egypt).not.toContain('The speaker talks');
});

test('clock examples in the prompt convert 24-hour times correctly', () => {
  const p = buildSystemPrompt({ ...base, source: 'fr-FR', target: 'ar-EG' });
  const examples = [...p.matchAll(/"(\d+) h (\d+)" -> "(\d+):(\d+)"/g)];
  expect(examples.length).toBeGreaterThan(0);
  for (const [, h24, m24, h12, m12] of examples) {
    expect(Number(h12)).toBe(Number(h24) > 12 ? Number(h24) - 12 : Number(h24));
    expect(m12).toBe(m24);
  }
});
