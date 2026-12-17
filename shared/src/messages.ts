import { z } from 'zod';
import { FormalitySchema, GenderSchema, type Language, LanguageSchema } from './languages.ts';

// Localised strings that the server and client both need (consent prompt,
// "please repeat", and the automatic-translation note).
export * from './strings.ts';

/**
 * One personal glossary entry: a family name, company name or recurring term.
 * With a translation, it must be translated exactly that way; without one, it
 * is kept as it is (transliterated into another script if needed).
 */
export const GlossaryEntrySchema = z.object({
  term: z.string().trim().min(1).max(60),
  translation: z.string().trim().max(60).default(''),
});
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;
export const MAX_GLOSSARY_ENTRIES = 30;

/**
 * How this person takes in the call. text-only (hearing loss): captions, no
 * synthesized voice. audio-only (low vision): everything is spoken, including
 * translations the reviewer would otherwise hold behind a "Play anyway" button.
 */
export const AccessModeSchema = z.enum(['standard', 'text-only', 'audio-only']);
export type AccessMode = z.infer<typeof AccessModeSchema>;

/**
 * Call mode. appointment: medical or administrative appointment, with clear
 * warnings and a "request a human interpreter" button. customer-service: a
 * company agent (e.g. French-speaking) serving a customer (e.g. Egyptian),
 * with a polite register, quick replies for the agent and a human hand-over. Either person choosing
 * a mode puts the whole call in it.
 */
export const CallModeSchema = z.enum(['standard', 'appointment', 'customer-service']);
export type CallMode = z.infer<typeof CallModeSchema>;

export const ParticipantSchema = z.object({
  language: LanguageSchema,
  gender: GenderSchema,
  formality: FormalitySchema,
  /** Optional personal glossary; kept on the phone, sent only for this call. */
  glossary: z.array(GlossaryEntrySchema).max(MAX_GLOSSARY_ENTRIES).optional(),
  /** Optional accessibility mode; absent means standard. */
  access: AccessModeSchema.optional(),
  /** Optional: carry over questions, surprise and urgency in the translated voice. */
  carryTone: z.boolean().optional(),
  /** Optional call mode; absent means standard. */
  mode: CallModeSchema.optional(),
  /** Customer-service mode only: which side of the counter this person is on. */
  role: z.enum(['agent', 'customer']).optional(),
});

/** The call's mode: a non-standard mode chosen by either person wins. */
export function callModeOf(...people: (Participant | null | undefined)[]): CallMode {
  return people.find((p) => p?.mode && p.mode !== 'standard')?.mode ?? 'standard';
}

/** How a sentence was said, carried into the translated voice when enabled. */
export type Tone = 'neutral' | 'question' | 'surprise' | 'urgent';
export type Participant = z.infer<typeof ParticipantSchema>;

const RoomIdSchema = z
  .string()
  .min(4)
  .max(64)
  .regex(/^[a-zA-Z0-9_-]+$/);

const SdpSchema = z.string().max(100_000);

const IceCandidateSchema = z.object({
  candidate: z.string(),
  sdpMid: z.string().nullable(),
  sdpMLineIndex: z.number().int().nullable(),
});

// ---------------------------------------------------------------------------
// Client -> server
// ---------------------------------------------------------------------------

export const ClientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('join'),
    roomId: RoomIdSchema,
    // Random per browser tab; lets a phone that lost its connection rejoin the
    // same seat (keeping its consent) instead of being treated as a stranger.
    clientId: z.string().min(8).max(64),
    participant: ParticipantSchema,
  }),
  z.object({ type: z.literal('offer'), sdp: SdpSchema }),
  z.object({ type: z.literal('answer'), sdp: SdpSchema }),
  z.object({ type: z.literal('ice-candidate'), candidate: IceCandidateSchema }),
  z.object({ type: z.literal('consent'), accepted: z.boolean() }),
  z.object({
    // One finished utterance, recognised on the speaker's phone.
    type: z.literal('utterance'),
    id: z.string().min(1).max(64),
    text: z.string().min(1).max(2000),
    // The recogniser's other guesses (n-best), so the translator can fix
    // recognition errors. Empty for typed text.
    alternatives: z.array(z.string().max(2000)).max(4).default([]),
    // ASR confidence 0..1, or null when typed (no ASR involved).
    confidence: z.number().min(0).max(1).nullable(),
    // End of speech per the recogniser's VAD, in server-clock ms (see clock sync).
    speechEndedAt: z.number(),
    // When the final recognition result arrived on the phone, server-clock ms.
    recognizedAt: z.number(),
  }),
  z.object({
    // Sent by the listener when translated audio actually starts playing.
    type: z.literal('playback-started'),
    id: z.string().min(1).max(64),
    at: z.number(),
  }),
  // Call summary: true = I agree to (or ask for) a summary; false = no / stop.
  z.object({ type: z.literal('summary-consent'), accepted: z.boolean() }),
  // Make the summary now (only once both people agreed).
  z.object({ type: z.literal('summary-make') }),
  // Appointment mode: ask for a human interpreter to take over.
  z.object({ type: z.literal('interpreter-request') }),
  z.object({ type: z.literal('ping'), clientTime: z.number() }),
  z.object({ type: z.literal('leave') }),
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ---------------------------------------------------------------------------
// Server -> client
// ---------------------------------------------------------------------------

export type ReviewWarningKind =
  'number-mismatch' | 'name-mismatch' | 'glossary-mismatch' | 'low-confidence';

export interface ReviewWarning {
  kind: ReviewWarningKind;
  detail: string;
}

/** A number, price, time, phone number, name or address worth pinning. */
export interface KeyFact {
  kind: 'number' | 'name';
  /** As said, when it differs from the translated form (names in another script). */
  original: string | null;
  translated: string;
}

export interface TranslationPayload {
  id: string;
  original: string;
  translation: string;
  sourceLanguage: z.infer<typeof LanguageSchema>;
  targetLanguage: z.infer<typeof LanguageSchema>;
  /** Medical, legal or financial content: show the automatic-translation note. */
  sensitive: boolean;
  /** Non-empty when the reviewer held playback until the listener confirms. */
  warnings: ReviewWarning[];
  /** Checked facts from this sentence, for the key facts card. */
  facts?: KeyFact[];
  /** Set when the speaker turned on tone carry-over. */
  tone?: Tone;
}

/**
 * off: nothing kept. asked-by-me / asked-by-peer: waiting for the other
 * person's consent. on: both agreed, sentences are kept in memory until the
 * call ends. declined: the other person said no (nothing kept).
 */
export type SummaryState = 'off' | 'asked-by-me' | 'asked-by-peer' | 'on' | 'declined';

export type ServerMessage =
  // liveForMs: on a rejoin, how long the call has been live (keeps the timer going).
  | { type: 'joined'; roomId: string; peer: Participant | null; liveForMs?: number }
  | { type: 'room-full' }
  // The person already in the room speaks a language this one cannot be
  // translated to or from (the same language, or English <-> French).
  // Nobody is seated: they can pick another language and join again.
  | { type: 'language-clash'; peerLanguage: Language }
  | { type: 'peer-joined'; peer: Participant }
  | { type: 'peer-left'; reason: 'left' | 'refused' | 'disconnected' }
  | { type: 'peer-consent'; accepted: boolean }
  | { type: 'offer'; sdp: string }
  | { type: 'answer'; sdp: string }
  | { type: 'ice-candidate'; candidate: z.infer<typeof IceCandidateSchema> }
  // To the speaker: what they said and how it was translated (no audio).
  | { type: 'own-translation'; payload: TranslationPayload }
  // To the listener: the translation, with synthesized audio (base64 MP3).
  // streamed: the audio follows in 'audio-chunk' messages instead, so
  // playback can start on the first chunk.
  | {
      type: 'peer-translation';
      payload: TranslationPayload;
      audio: string | null;
      streamed?: boolean;
    }
  // One piece of a streamed translation's MP3 audio (base64), in order.
  | { type: 'audio-chunk'; id: string; data: string; last: boolean }
  // To the speaker, in their own language, when ASR confidence was too low.
  | { type: 'please-repeat'; id: string; text: string; audio: string | null }
  // Spoken AI-translation disclosure, in the receiver's language.
  | { type: 'disclosure'; text: string; audio: string | null }
  // To both people: someone asked for a human interpreter. contact is the
  // configured interpreter service, or null when none is set up (prototype).
  | { type: 'interpreter-requested'; byMe: boolean; contact: string | null }
  // Where the consented summary stands, from this person's point of view.
  | { type: 'summary-state'; state: SummaryState }
  // The call summary, written in this person's language.
  | { type: 'call-summary'; text: string | null; error?: string; reason?: 'empty' | 'failed' }
  | { type: 'pong'; clientTime: number; serverTime: number }
  | { type: 'error'; message: string };
