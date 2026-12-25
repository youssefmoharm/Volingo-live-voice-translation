import { httpFetch } from './http.ts';
import { z } from 'zod';
import type { Language } from '@volingo/shared';
import {
  buildSummaryPrompt,
  buildSummaryTranscript,
  buildSystemPrompt,
  buildUserMessage,
} from './prompt.ts';
import type { SummaryLine, TranslationRequest, TranslationResult, Translator } from './types.ts';

const ResponseSchema = z.object({
  translation: z.string(),
  names: z.array(z.object({ source: z.string(), target: z.string() })).default([]),
  sensitive: z.boolean().default(false),
});

const ChatResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })),
});

// JSON mode needs the shape spelled out in the prompt (no schema parameter).
const JSON_INSTRUCTIONS =
  'Reply with a JSON object only, exactly: {"translation": string, "names": [{"source": string, "target": string}], "sensitive": boolean}.';

/** Translation through Groq's OpenAI-compatible chat completions API (JSON mode). */
export class GroqTranslator implements Translator {
  private readonly apiKey: string;
  private readonly model: string;
  /** After a rate limit (429), this model is skipped until then (ms). */
  private coolUntil = 0;
  private readonly now: () => number;

  constructor(apiKey: string, model: string, now: () => number = Date.now) {
    this.apiKey = apiKey;
    this.model = model;
    this.now = now;
  }

  async translate(req: TranslationRequest, signal?: AbortSignal): Promise<TranslationResult> {
    // Rate limited a moment ago: fail at once so the fallback answers without
    // paying for another refused round trip.
    if (this.now() < this.coolUntil)
      throw new Error(`Groq ${this.model} cooling down after HTTP 429`);
    const res = await httpFetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        // A sentence's JSON (plus brief reasoning) is well under this; the cap
        // only stops a runaway reply.
        max_tokens: 1024,
        // gpt-oss models reason before answering: keep it short for speed, and
        // don't send the reasoning back (the reply is the JSON only).
        ...(this.model.startsWith('openai/gpt-oss')
          ? { reasoning_effort: 'low', include_reasoning: false }
          : {}),
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: `${buildSystemPrompt(req)}\n${JSON_INSTRUCTIONS}` },
          { role: 'user', content: buildUserMessage(req) },
        ],
      }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 429) {
        // Groq says how long to wait (seconds); 10 s if it doesn't, 60 s at most.
        const wait = Number(res.headers.get('retry-after'));
        this.coolUntil = this.now() + Math.min(60, wait > 0 ? wait : 10) * 1000;
      }
      // Status only: the body can echo the request, which contains call content.
      throw new Error(`Groq request failed with HTTP ${res.status}`);
    }
    const body = ChatResponse.parse(await res.json());
    const parsed = ResponseSchema.parse(JSON.parse(body.choices[0]?.message.content ?? '{}'));
    return {
      translation: parsed.translation.trim(),
      names: parsed.names,
      sensitive: parsed.sensitive,
    };
  }

  /** Post-call summary (plain text), only ever called with both people's consent. */
  async summarize(lines: SummaryLine[], language: Language, signal?: AbortSignal): Promise<string> {
    if (this.now() < this.coolUntil)
      throw new Error(`Groq ${this.model} cooling down after HTTP 429`);
    const res = await httpFetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.2,
        max_tokens: 1500,
        ...(this.model.startsWith('openai/gpt-oss')
          ? { reasoning_effort: 'low', include_reasoning: false }
          : {}),
        messages: [
          { role: 'system', content: buildSummaryPrompt(language) },
          { role: 'user', content: buildSummaryTranscript(lines) },
        ],
      }),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Groq summary failed with HTTP ${res.status}`);
    }
    const body = ChatResponse.parse(await res.json());
    const text = (body.choices[0]?.message.content ?? '').trim();
    if (!text) throw new Error('Groq summary was empty');
    return text;
  }
}
