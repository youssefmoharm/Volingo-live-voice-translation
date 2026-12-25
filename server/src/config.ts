import type { DailyBudgets } from './limits.ts';

export interface Config {
  port: number;
  host: string;
  /** Use fake translation/TTS so the app runs without any API keys. */
  mockAi: boolean;
  azureSpeechKey: string | null;
  azureSpeechRegion: string | null;
  /** Which translator to try first when both keys are set. */
  translationProvider: 'groq' | 'gemini';
  groqApiKey: string | null;
  groqModel: string;
  /** Second Groq model, tried at once when the first is rate limited (separate limits). */
  groqFallbackModel: string | null;
  geminiApiKey: string | null;
  geminiModel: string;
  /** Gemini thinking level ("minimal" is fastest); empty = model default. */
  geminiThinking: string | null;
  meteredDomain: string | null;
  meteredApiKey: string | null;
  /** ASR confidence below this triggers "please repeat" instead of translating. */
  minAsrConfidence: number;
  /** Pause (ms) that ends a sentence for the recogniser. Longer = fewer cut sentences, more delay. */
  speechSilenceMs: number;
  /** Folder with the built client, served at / in production. */
  clientDist: string | null;
  /** Optional JSON Lines file where post-call feedback is appended. */
  feedbackFile: string | null;
  /** Phone number or link of a human interpreter service (appointment mode). */
  humanInterpreterContact: string | null;
  /** Lets the owner read individual feedback entries; without it nobody can. */
  adminToken: string | null;
  /** Header in which this host reports the visitor's address; null = use the connection's. */
  clientIpHeader: string | null;
  /** Most that all visitors together can use per day. */
  dailyBudgets: DailyBudgets;
}

const blank = (v: string | undefined) => (v && v.trim() ? v.trim() : null);

function count(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const n = Number(blank(env[name]) ?? fallback);
  if (!Number.isInteger(n) || n < 0) throw new Error(`Invalid ${name}: ${env[name]}`);
  return n;
}

// Each host overwrites its own header, so a visitor cannot fake it there.
function defaultClientIpHeader(env: NodeJS.ProcessEnv): string | null {
  if (env.RAILWAY_ENVIRONMENT_NAME || env.RAILWAY_ENVIRONMENT) return 'x-real-ip';
  if (env.RENDER) return 'cf-connecting-ip';
  if (env.WEBSITE_SITE_NAME) return 'x-forwarded-for'; // Azure App Service
  return null;
}

// All configuration comes from environment variables; nothing is hard-coded.
// `||` (not `??`) so an empty `PORT=` from .env.example falls back to the default.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const port = Number(env.PORT || 3001);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT: ${env.PORT}`);
  }
  const minAsrConfidence = Number(env.MIN_ASR_CONFIDENCE || 0.45);
  if (!(minAsrConfidence >= 0 && minAsrConfidence <= 1)) {
    throw new Error(`Invalid MIN_ASR_CONFIDENCE: ${env.MIN_ASR_CONFIDENCE}`);
  }

  const speechSilenceMs = Number(env.SPEECH_SILENCE_MS || 400);
  if (!Number.isInteger(speechSilenceMs) || speechSilenceMs < 100 || speechSilenceMs > 5000) {
    throw new Error(`Invalid SPEECH_SILENCE_MS: ${env.SPEECH_SILENCE_MS}`);
  }

  const azureSpeechKey = blank(env.AZURE_SPEECH_KEY);
  const geminiApiKey = blank(env.GEMINI_API_KEY);
  // Mock mode is on when asked for, or automatically when keys are missing.
  const groqApiKey = blank(env.GROQ_API_KEY);
  const mockAi = env.MOCK_AI === '1' || !azureSpeechKey || !(geminiApiKey || groqApiKey);

  return {
    port,
    host: env.HOST || '0.0.0.0',
    mockAi,
    azureSpeechKey,
    azureSpeechRegion: blank(env.AZURE_SPEECH_REGION),
    translationProvider: env.TRANSLATION_PROVIDER === 'gemini' ? 'gemini' : 'groq',
    groqApiKey,
    groqModel: blank(env.GROQ_MODEL) ?? 'openai/gpt-oss-120b',
    groqFallbackModel:
      env.GROQ_FALLBACK_MODEL === 'none'
        ? null
        : (blank(env.GROQ_FALLBACK_MODEL) ?? 'llama-3.3-70b-versatile'),
    geminiApiKey,
    // Flash (not Flash-Lite) for better Egyptian Arabic, with minimal thinking to keep it fast.
    geminiModel: blank(env.GEMINI_MODEL) ?? 'gemini-3.6-flash',
    geminiThinking: blank(env.GEMINI_THINKING) ?? 'minimal',
    meteredDomain: blank(env.METERED_DOMAIN),
    meteredApiKey: blank(env.METERED_API_KEY),
    minAsrConfidence,
    speechSilenceMs,
    clientDist: blank(env.CLIENT_DIST),
    feedbackFile: blank(env.FEEDBACK_FILE),
    humanInterpreterContact: blank(env.HUMAN_INTERPRETER_CONTACT),
    adminToken: blank(env.ADMIN_TOKEN),
    clientIpHeader: blank(env.CLIENT_IP_HEADER)?.toLowerCase() ?? defaultClientIpHeader(env),
    dailyBudgets: {
      translateChars: count(env, 'DAILY_TRANSLATE_CHARS', 400_000),
      speechTokens: count(env, 'DAILY_SPEECH_TOKENS', 300),
      voiceMb: count(env, 'DAILY_VOICE_MB', 100),
    },
  };
}
