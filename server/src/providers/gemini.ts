import { httpFetch } from './http.ts';
import { z } from 'zod';
import type { Language } from '@volingo/shared';
import {
  buildSummaryPrompt,
  buildSummaryTranscript,
  buildSystemPrompt,
  buildUserMessage,
  RESPONSE_SCHEMA,
} from './prompt.ts';
import type { SummaryLine, TranslationRequest, TranslationResult, Translator } from './types.ts';

const ResponseSchema = z.object({
  translation: z.string(),
  names: z.array(z.object({ source: z.string(), target: z.string() })).default([]),
  sensitive: z.boolean().default(false),
});

const GenerateContentResponse = z.object({
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: z.array(z.object({ text: z.string().optional() })) }).optional(),
      }),
    )
    .optional(),
});

/** Translation through the Gemini REST API (generateContent, JSON output). */
export class GeminiTranslator implements Translator {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly thinkingLevel: string | null;

  constructor(apiKey: string, model: string, thinkingLevel: string | null = null) {
    this.apiKey = apiKey;
    this.model = model;
    this.thinkingLevel = thinkingLevel;
  }

  async translate(req: TranslationRequest, signal?: AbortSignal): Promise<TranslationResult> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const res = await httpFetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(req) }] },
        contents: [{ role: 'user', parts: [{ text: buildUserMessage(req) }] }],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json',
          responseSchema: RESPONSE_SCHEMA,
          ...(this.thinkingLevel ? { thinkingConfig: { thinkingLevel: this.thinkingLevel } } : {}),
        },
      }),
    });
    if (!res.ok) {
      // Status only: the body can echo the request, which contains call content.
      throw new Error(`Gemini request failed with HTTP ${res.status}`);
    }
    const body = GenerateContentResponse.parse(await res.json());
    const text = body.candidates?.[0]?.content?.parts.map((p) => p.text ?? '').join('') ?? '';
    const parsed = ResponseSchema.parse(JSON.parse(text));
    return {
      translation: parsed.translation.trim(),
      names: parsed.names,
      sensitive: parsed.sensitive,
    };
  }

  /** Post-call summary (plain text): the fallback when Groq is rate-limited or absent. */
  async summarize(lines: SummaryLine[], language: Language, signal?: AbortSignal): Promise<string> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const res = await httpFetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSummaryPrompt(language) }] },
        contents: [{ role: 'user', parts: [{ text: buildSummaryTranscript(lines) }] }],
        generationConfig: {
          temperature: 0.2,
          ...(this.thinkingLevel ? { thinkingConfig: { thinkingLevel: this.thinkingLevel } } : {}),
        },
      }),
    });
    if (!res.ok) throw new Error(`Gemini summary failed with HTTP ${res.status}`);
    const body = GenerateContentResponse.parse(await res.json());
    const text = body.candidates?.[0]?.content?.parts.map((p) => p.text ?? '').join('') ?? '';
    if (!text.trim()) throw new Error('Gemini summary was empty');
    return text.trim();
  }
}
