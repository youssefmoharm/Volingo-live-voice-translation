import { expect, test, vi } from 'vitest';
import { loadConfig } from '../config.ts';
import { createTranslator, FallbackTranslator } from './select.ts';
import type { Translator } from './types.ts';

const req = {
  text: 'hi',
  source: 'en-US',
  target: 'ar-EG',
  speakerGender: 'male',
  listenerGender: 'male',
  formality: 'vous',
} as const;

test('falls back to the next translator when the first fails', async () => {
  const failing: Translator = { translate: async () => Promise.reject(new Error('HTTP 429')) };
  const working: Translator = {
    translate: async () => ({ translation: 'أهلا', names: [], sensitive: false }),
  };
  const out = await new FallbackTranslator([failing, working]).translate(req);
  expect(out.translation).toBe('أهلا');
});

test('Groq first when both keys are set, Gemini first on request', () => {
  const env = { AZURE_SPEECH_KEY: 'k', GROQ_API_KEY: 'g', GEMINI_API_KEY: 'm' };
  expect(createTranslator(loadConfig(env))?.label).toMatch(/^groq:.*fallback gemini:/);
  expect(createTranslator(loadConfig({ ...env, TRANSLATION_PROVIDER: 'gemini' }))?.label).toMatch(
    /^gemini:/,
  );
  expect(createTranslator(loadConfig({ GROQ_API_KEY: 'g' }))?.label).toBe(
    'groq:openai/gpt-oss-120b → fallback groq:openai/gpt-oss-20b',
  );
  expect(
    createTranslator(loadConfig({ GROQ_API_KEY: 'g', GROQ_FALLBACK_MODEL: 'none' }))?.label,
  ).toMatch(/^groq:[^ ]+$/);
  expect(createTranslator(loadConfig({}))).toBeNull();
});

test('a Groq key alone (with Azure) turns mock mode off', () => {
  expect(loadConfig({ AZURE_SPEECH_KEY: 'k', GROQ_API_KEY: 'g' }).mockAi).toBe(false);
});

const fetchMock = vi.hoisted(() => ({ calls: [] as string[] }));
vi.mock('./http.ts', () => ({
  httpFetch: async (url: string) => {
    const u = String(url);
    fetchMock.calls.push(u.includes('groq') ? 'groq' : 'gemini');
    if (u.includes('groq')) return new Response('', { status: 429 });
    return Response.json({
      candidates: [{ content: { parts: [{ text: '- الموعد الخميس 3' }] } }],
    });
  },
}));

test('the summary falls back to Gemini when Groq is rate-limited', async () => {
  const env = {
    AZURE_SPEECH_KEY: 'k',
    GROQ_API_KEY: 'g',
    GEMINI_API_KEY: 'm',
    GROQ_FALLBACK_MODEL: 'none',
  };
  const { translator } = createTranslator(loadConfig(env))!;
  const text = await translator.summarize!(
    [{ language: 'ar-EG', original: 'الموعد الخميس 3', translation: 'Thursday at 3' }],
    'ar-EG',
  );
  expect(text).toBe('- الموعد الخميس 3');
  expect(fetchMock.calls).toEqual(['groq', 'gemini']);
});
