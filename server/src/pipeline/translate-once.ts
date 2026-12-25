import {
  FormalitySchema,
  GenderSchema,
  GlossaryEntrySchema,
  isSupportedDirection,
  LanguageSchema,
  MAX_GLOSSARY_ENTRIES,
  type KeyFact,
  type ReviewWarning,
  type Tone,
} from '@volingo/shared';
import { z } from 'zod';
import type { SpeechSynthesizer, Translator } from '../providers/types.ts';
import { keyFacts } from './facts.ts';
import { glossaryFor } from './glossary.ts';
import { review } from './reviewer.ts';
import { detectTone, punctuateForTone } from './tone.ts';

/**
 * One sentence, outside a call: used by face-to-face mode (one phone, two
 * people) and by voice-message translation. Same translator, reviewer and
 * voice as the live call.
 */
export const TranslateOnceSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
    source: LanguageSchema,
    target: LanguageSchema,
    speakerGender: GenderSchema,
    listenerGender: GenderSchema,
    formality: FormalitySchema.default('vous'),
    glossary: z.array(GlossaryEntrySchema).max(MAX_GLOSSARY_ENTRIES).default([]),
    carryTone: z.boolean().default(false),
    /** false = text only (no voice). */
    speak: z.boolean().default(true),
    /** Previous sentences of this conversation, oldest first (context only). */
    context: z
      .array(
        z.object({
          bySpeaker: z.boolean(),
          original: z.string().max(2000),
          translation: z.string().max(2000),
        }),
      )
      .max(6)
      .default([]),
  })
  .refine((r) => isSupportedDirection(r.source, r.target), {
    message: 'Unsupported language pair.',
  });
export type TranslateOnceInput = z.input<typeof TranslateOnceSchema>;

export interface TranslateOnceResult {
  translation: string;
  warnings: ReviewWarning[];
  sensitive: boolean;
  facts: KeyFact[];
  tone?: Tone;
  /** Base64 MP3, or null (text only, mock mode, or TTS failure). */
  audio: string | null;
  timings: { translateMs: number; ttsMs: number };
}

export async function translateOnce(
  req: z.output<typeof TranslateOnceSchema>,
  deps: { translator: Translator; synthesizer: SpeechSynthesizer },
  signal?: AbortSignal,
): Promise<TranslateOnceResult> {
  const glossary = glossaryFor(req.text, req.glossary);
  const t0 = Date.now();
  const result = await deps.translator.translate(
    {
      text: req.text,
      source: req.source,
      target: req.target,
      speakerGender: req.speakerGender,
      listenerGender: req.listenerGender,
      formality: req.formality,
      context: req.context,
      ...(glossary.length ? { glossary } : {}),
    },
    signal,
  );
  const t1 = Date.now();
  const outcome = review({
    original: req.text,
    confidence: null,
    result,
    glossary,
    target: req.target,
  });
  const tone = req.carryTone ? detectTone(req.text, result.translation, req.source) : undefined;
  const said = tone ? punctuateForTone(result.translation, tone, req.target) : result.translation;
  let audio: Buffer | null = null;
  if (req.speak) {
    try {
      audio = await deps.synthesizer.synthesize(said, req.target, req.speakerGender, tone);
    } catch {
      audio = null; // captions still work
    }
  }
  return {
    translation: result.translation,
    warnings: outcome.warnings,
    sensitive: outcome.sensitive,
    facts: outcome.approved ? keyFacts(req.text, result) : [],
    ...(tone ? { tone } : {}),
    audio: audio ? audio.toString('base64') : null,
    timings: { translateMs: t1 - t0, ttsMs: Date.now() - t1 },
  };
}
