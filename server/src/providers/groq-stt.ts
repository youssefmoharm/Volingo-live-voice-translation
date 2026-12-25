import type { Language } from '@volingo/shared';
// undici's own FormData: Node's global one is not recognised by the undici
// fetch used in httpFetch and was sent as the text "[object FormData]" (HTTP 400).
import { FormData } from 'undici';
import { httpFetch } from './http.ts';
import type { Transcriber } from './types.ts';

const WHISPER_LANG: Record<Language, string> = {
  'ar-EG': 'ar',
  'ar-SA': 'ar',
  'ar-JO': 'ar',
  'ar-MA': 'ar',
  'en-US': 'en',
  'fr-FR': 'fr',
};

// File extension Whisper should see for each upload type (it sniffs by name too).
export function extensionFor(mime: string): string {
  const m = mime.toLowerCase();
  if (m.includes('webm')) return 'webm';
  if (m.includes('ogg') || m.includes('opus')) return 'ogg';
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) return 'm4a';
  if (m.includes('mpeg') || m.includes('mp3')) return 'mp3';
  if (m.includes('wav')) return 'wav';
  if (m.includes('flac')) return 'flac';
  return 'ogg'; // WhatsApp voice notes (.opus) are Ogg Opus
}

/** Recorded voice messages to text with Groq's hosted Whisper (same key as translation). */
export class GroqTranscriber implements Transcriber {
  private readonly apiKey: string;
  private readonly model: string;

  constructor(apiKey: string, model = 'whisper-large-v3-turbo') {
    this.apiKey = apiKey;
    this.model = model;
  }

  async transcribe(
    audio: Buffer,
    mime: string,
    language: Language,
    signal?: AbortSignal,
  ): Promise<string> {
    const form = new FormData();
    form.append(
      'file',
      new Blob([new Uint8Array(audio)], { type: mime }),
      `message.${extensionFor(mime)}`,
    );
    form.append('model', this.model);
    form.append('language', WHISPER_LANG[language]);
    form.append('response_format', 'json');
    form.append('temperature', '0');
    const res = await httpFetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      signal,
      headers: { authorization: `Bearer ${this.apiKey}` },
      body: form,
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new Error(`Groq transcription failed with HTTP ${res.status}: ${detail}`);
    }
    const body = (await res.json()) as { text?: string };
    return (body.text ?? '').trim();
  }
}
