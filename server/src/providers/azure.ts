import { httpFetch } from './http.ts';
import type { Gender, Language, Tone } from '@volingo/shared';
import type { SpeechSynthesizer } from './types.ts';

// Neural voices per language and speaker gender, so the listener hears a
// voice that matches the person talking to them.
export const VOICES: Record<Language, Record<Gender, string>> = {
  'ar-EG': { male: 'ar-EG-ShakirNeural', female: 'ar-EG-SalmaNeural' },
  'ar-SA': { male: 'ar-SA-HamedNeural', female: 'ar-SA-ZariyahNeural' },
  'ar-JO': { male: 'ar-JO-TaimNeural', female: 'ar-JO-SanaNeural' },
  'ar-MA': { male: 'ar-MA-JamalNeural', female: 'ar-MA-MounaNeural' },
  'en-US': { male: 'en-US-AndrewNeural', female: 'en-US-AvaNeural' },
  'fr-FR': { male: 'fr-FR-HenriNeural', female: 'fr-FR-DeniseNeural' },
};

const escapeXml = (s: string) =>
  s.replace(
    /[<>&'"]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!,
  );

// Prosody per tone. Every voice supports <prosody>, unlike speaking styles,
// which few Arabic and French voices have. Neutral adds nothing.
const PROSODY: Record<Exclude<Tone, 'neutral'>, string> = {
  question: 'pitch="+6%"',
  surprise: 'pitch="+12%" rate="+5%"',
  urgent: 'pitch="+5%" rate="+15%" volume="+15%"',
};

export function buildSsml(text: string, language: Language, gender: Gender, tone?: Tone): string {
  const body =
    tone && tone !== 'neutral'
      ? `<prosody ${PROSODY[tone]}>${escapeXml(text)}</prosody>`
      : escapeXml(text);
  return `<speak version="1.0" xml:lang="${language}"><voice name="${VOICES[language][gender]}">${body}</voice></speak>`;
}

/** Azure text-to-speech over REST. Returns MP3 bytes. */
export class AzureSynthesizer implements SpeechSynthesizer {
  private readonly key: string;
  private readonly region: string;

  constructor(key: string, region: string) {
    this.key = key;
    this.region = region;
  }

  async synthesize(text: string, language: Language, gender: Gender, tone?: Tone): Promise<Buffer> {
    const res = await this.request(text, language, gender, tone);
    return Buffer.from(await res.arrayBuffer());
  }

  /** Azure sends the MP3 while it synthesizes; this hands it on chunk by chunk. */
  async synthesizeStream(
    text: string,
    language: Language,
    gender: Gender,
    tone?: Tone,
  ): Promise<AsyncIterable<Buffer>> {
    const res = await this.request(text, language, gender, tone);
    const body = res.body;
    if (!body) throw new Error('Azure TTS returned no body');
    return (async function* () {
      for await (const chunk of body as AsyncIterable<Uint8Array>) {
        if (chunk.byteLength) yield Buffer.from(chunk);
      }
    })();
  }

  private async request(
    text: string,
    language: Language,
    gender: Gender,
    tone?: Tone,
  ): Promise<Response> {
    const res = await httpFetch(
      `https://${this.region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': this.key,
          'Content-Type': 'application/ssml+xml',
          // Small, quick-to-start MP3 that every mobile browser can play.
          'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
          'User-Agent': 'volingo-prototype',
        },
        body: buildSsml(text, language, gender, tone),
      },
    );
    if (!res.ok) {
      await res.body?.cancel();
      throw new Error(`Azure TTS failed with HTTP ${res.status}`);
    }
    return res;
  }
}

/**
 * Issues a short-lived (10 minute) Azure Speech token, so the browser can run
 * speech recognition without ever seeing the subscription key.
 */
export async function issueSpeechToken(key: string, region: string): Promise<string> {
  const res = await httpFetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
    method: 'POST',
    headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Length': '0' },
  });
  if (!res.ok) throw new Error(`Azure token request failed with HTTP ${res.status}`);
  return res.text();
}
