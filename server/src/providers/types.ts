import type { Formality, Gender, GlossaryEntry, Language, Tone } from '@volingo/shared';

export interface TranslationRequest {
  text: string;
  /** Other speech-recognition guesses for the same audio, best first. */
  alternatives?: string[];
  source: Language;
  target: Language;
  speakerGender: Gender;
  listenerGender: Gender;
  /** French register to use when the target is French. */
  formality: Formality;
  /** The last few sentences of this call, oldest first, for context only. */
  context?: ContextTurn[];
  /** Personal glossary entries that occur in this sentence (both people's). */
  glossary?: GlossaryEntry[];
  /** Customer-service call: who is speaking (absent in other calls). */
  serviceRole?: 'agent' | 'customer';
}

export interface ContextTurn {
  /** True if said by the person speaking now, false if by the other person. */
  bySpeaker: boolean;
  original: string;
  translation: string;
}

export interface TranslationResult {
  translation: string;
  /** Names and addresses as found in the source, and as written in the translation. */
  names: { source: string; target: string }[];
  /** Medical, legal or financial content. */
  sensitive: boolean;
}

export interface SummaryLine {
  /** The speaker's language; it also tells the two people apart. */
  language: Language;
  original: string;
  translation: string;
}

export interface Translator {
  translate(req: TranslationRequest, signal?: AbortSignal): Promise<TranslationResult>;
  /** Optional: a short summary of a whole call, written in `language`. */
  summarize?(lines: SummaryLine[], language: Language, signal?: AbortSignal): Promise<string>;
}

export interface SpeechSynthesizer {
  /** Returns MP3 bytes, or null when synthesis is unavailable (mock mode). */
  synthesize(text: string, language: Language, gender: Gender, tone?: Tone): Promise<Buffer | null>;
  /**
   * Optional: the same MP3, as chunks while it is being synthesized. Resolves
   * once the provider has accepted the request (rejects on an HTTP error).
   */
  synthesizeStream?(
    text: string,
    language: Language,
    gender: Gender,
    tone?: Tone,
  ): Promise<AsyncIterable<Buffer>>;
}

/** Speech to text for a whole recorded message (voice-message translation). */
export interface Transcriber {
  transcribe(
    audio: Buffer,
    mime: string,
    language: Language,
    signal?: AbortSignal,
  ): Promise<string>;
}
