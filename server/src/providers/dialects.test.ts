import {
  AI_DISCLOSURE,
  CALL_CARD_TEXT,
  isArabic,
  isSupportedDirection,
  LanguageSchema,
} from '@volingo/shared';
import { expect, test } from 'vitest';
import { VOICES } from './azure.ts';

const dialects = ['ar-EG', 'ar-SA', 'ar-JO', 'ar-MA'] as const;

test('every Arabic dialect pairs with English and French, both ways', () => {
  for (const ar of dialects) {
    for (const other of ['en-US', 'fr-FR'] as const) {
      expect(isSupportedDirection(ar, other)).toBe(true);
      expect(isSupportedDirection(other, ar)).toBe(true);
    }
  }
});

test('dialect to dialect and English to French stay unsupported', () => {
  expect(isSupportedDirection('ar-EG', 'ar-SA')).toBe(false);
  expect(isSupportedDirection('ar-MA', 'ar-JO')).toBe(false);
  expect(isSupportedDirection('en-US', 'fr-FR')).toBe(false);
  expect(isSupportedDirection('ar-SA', 'ar-SA')).toBe(false);
});

test('each dialect has its own Azure voices and Arabic UI text', () => {
  for (const ar of dialects) {
    expect(isArabic(ar)).toBe(true);
    expect(VOICES[ar].male.startsWith(`${ar}-`)).toBe(true);
    expect(VOICES[ar].female.startsWith(`${ar}-`)).toBe(true);
    expect(AI_DISCLOSURE[ar]).toMatch(/[؀-ۿ]/);
    expect(CALL_CARD_TEXT[ar].summarize).toBe('لخّص');
  }
  expect(LanguageSchema.options).toHaveLength(6);
});
