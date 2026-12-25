import type { Language } from '@volingo/shared';
import { throwIfLimited } from './limit-error.ts';
import * as sdk from 'microsoft-cognitiveservices-speech-sdk';

export interface RecognizedUtterance {
  text: string;
  /** Other guesses for the same audio (n-best), best first. */
  alternatives: string[];
  confidence: number;
  /** Local wall-clock ms where speech started / ended, per the recogniser's VAD. */
  speechStartedAt: number;
  speechEndedAt: number;
  /** Local wall-clock ms when the final result arrived. */
  recognizedAt: number;
}

// Words the recogniser should expect, per language. Phrase lists raise the
// odds of these being heard correctly: mixed-in English/French words
// (code-switching), common Egyptian names and places, and call vocabulary.
const PHRASES: Record<Language, string[]> = {
  'ar-EG': [
    // English and French words Egyptians mix in
    'location',
    'WhatsApp',
    'meeting',
    'email',
    'Facebook',
    'Instagram',
    'Uber',
    'Careem',
    'online',
    'cancel',
    'okay',
    'weekend',
    'deadline',
    'link',
    'voice note',
    'sorry',
    'merci',
    'bonjour',
    'ça va',
    'delivery',
    'order',
    'booking',
    'available',
    'busy',
    'call',
    'message',
    'screenshot',
    'password',
    // Places and common names
    'القاهرة',
    'الجيزة',
    'إسكندرية',
    'الدقي',
    'المهندسين',
    'الزمالك',
    'مدينة نصر',
    'المعادي',
    'التجمع',
    'شارع التحرير',
    'وسط البلد',
    'محمد',
    'أحمد',
    'محمود',
    'مصطفى',
    'عبد الرحمن',
    'يوسف',
    'فاطمة',
    'مريم',
    // Everyday Egyptian words and numbers that are easy to mishear
    'يا باشا',
    'حضرتك',
    'معلش',
    'خلاص',
    'ميتين',
    'تلتمية',
    'خمستاشر',
    'حداشر',
    'اتناشر',
    'يورو',
    'جنيه',
    'دولار',
    'الواتس',
    'الضهر',
    'العصر',
    'بالليل',
    'بكرة',
    'النهارده',
    'الخميس',
    'الجمعة',
  ],
  'ar-SA': [
    'WhatsApp',
    'location',
    'meeting',
    'Uber',
    'Careem',
    'okay',
    'الرياض',
    'جدة',
    'الدمام',
    'مكة',
    'طال عمرك',
    'يعطيك العافية',
    'الحين',
    'أبغى',
    'ريال',
    'دولار',
    'بكرة',
    'الخميس',
    'الجمعة',
  ],
  'ar-JO': [
    'WhatsApp',
    'location',
    'meeting',
    'okay',
    'merci',
    'عمّان',
    'إربد',
    'الزرقاء',
    'العقبة',
    'يعطيك العافية',
    'هلأ',
    'هسا',
    'بدي',
    'منيح',
    'دينار',
    'دولار',
    'بكرا',
    'الخميس',
    'الجمعة',
  ],
  'ar-MA': [
    'WhatsApp',
    'merci',
    'bonjour',
    'ça va',
    'rendez-vous',
    "d'accord",
    'الدار البيضاء',
    'كازا',
    'الرباط',
    'مراكش',
    'طنجة',
    'فاس',
    'دابا',
    'بغيت',
    'واخا',
    'مزيان',
    'بزاف',
    'درهم',
    'غدا',
    'الخميس',
    'الجمعة',
  ],
  'en-US': [
    'Cairo',
    'Giza',
    'Alexandria',
    'Dokki',
    'Tahrir Street',
    'touch base',
    'invoice',
    'WhatsApp',
    'bucks',
    'Riyadh',
    'Jeddah',
    'Amman',
    'Casablanca',
    'Marrakech',
    'riyal',
    'dirham',
  ],
  'fr-FR': [
    'Le Caire',
    'Gizeh',
    'Alexandrie',
    'Dokki',
    'rendez-vous',
    'tutoyer',
    'vouvoyer',
    "quart d'heure",
    'Riyad',
    'Djeddah',
    'Amman',
    'Casablanca',
    'Marrakech',
    'dirham',
    'WhatsApp',
  ],
};

export interface RecognizerHandlers {
  onUtterance: (u: RecognizedUtterance) => void;
  onPartial: (text: string) => void;
  onError: (message: string) => void;
}

const TICKS_PER_MS = 10_000;

interface SpeechToken {
  token: string;
  region: string;
  silenceMs?: number;
}

// Tokens last 10 minutes. Face-to-face mode starts a recogniser per sentence,
// so one token is reused for 8 minutes instead of asking for one every time.
const REUSE_MS = 8 * 60_000;
let current: { value: SpeechToken; at: number } | null = null;

async function speechToken(): Promise<SpeechToken> {
  if (current && Date.now() - current.at < REUSE_MS) return current.value;
  const at = Date.now();
  const res = await fetch('/api/speech-token');
  await throwIfLimited(res);
  if (!res.ok) throw new Error('Speech recognition is not available.');
  current = { value: (await res.json()) as SpeechToken, at };
  return current.value;
}

/**
 * Continuous speech recognition in the browser with the Azure Speech SDK.
 * Azure's VAD ends each utterance after a short pause; each final result is
 * one utterance to translate. The browser holds only a 10-minute token.
 */
export class Recognizer {
  private recognizer: sdk.SpeechRecognizer | null = null;
  private sessionStartedAt = 0;
  /** Clock-drift tracking from interim results. See noteAudioPosition(). */
  private firstPartialAt: number | null = null;
  private baselineAnchor: number | null = null;
  private recentAnchors: { at: number; anchor: number }[] = [];
  private drift = 0;
  private tokenTimer: number | null = null;
  private readonly stream: MediaStream;
  private readonly language: Language;
  private readonly handlers: RecognizerHandlers;
  private readonly extraPhrases: string[];

  constructor(
    stream: MediaStream,
    language: Language,
    handlers: RecognizerHandlers,
    /** Extra words to expect, e.g. the user's glossary terms. */
    extraPhrases: string[] = [],
  ) {
    this.language = language;
    this.handlers = handlers;
    this.extraPhrases = extraPhrases;
    // The SDK may stop the tracks it is given, so it gets its own copy.
    this.stream = new MediaStream(stream.getAudioTracks().map((t) => t.clone()));
  }

  async start(): Promise<void> {
    const { token, region, silenceMs } = await speechToken();
    const config = sdk.SpeechConfig.fromAuthorizationToken(token, region);
    config.speechRecognitionLanguage = this.language;
    config.outputFormat = sdk.OutputFormat.Detailed; // gives a confidence score
    // Pause that ends a sentence. Too short cuts sentences in half (worse
    // translations); too long adds delay. Server setting, default 400 ms.
    config.setProperty(
      sdk.PropertyId.Speech_SegmentationSilenceTimeoutMs,
      String(silenceMs ?? 400),
    );
    config.setProfanity(sdk.ProfanityOption.Raw);

    const audio = sdk.AudioConfig.fromStreamInput(this.stream);
    const rec = new sdk.SpeechRecognizer(config, audio);
    this.recognizer = rec;

    const phrases = sdk.PhraseListGrammar.fromRecognizer(rec);
    [...PHRASES[this.language], ...this.extraPhrases].forEach((p) => phrases.addPhrase(p));

    rec.sessionStarted = () => {
      // Only the first session: later reconnects show up as drift instead.
      if (!this.sessionStartedAt) this.sessionStartedAt = Date.now();
    };
    rec.recognizing = (_s, e) => {
      this.noteAudioPosition(e.result.offset + e.result.duration);
      this.handlers.onPartial(e.result.text);
    };
    rec.recognized = (_s, e) => {
      const r = e.result;
      if (r.reason !== sdk.ResultReason.RecognizedSpeech || !r.text.trim()) return;
      let confidence = 1;
      let alternatives: string[] = [];
      try {
        const detail = JSON.parse(r.json) as {
          NBest?: { Confidence?: number; Display?: string; Lexical?: string }[];
        };
        const best = detail.NBest ?? [];
        confidence = best[0]?.Confidence ?? 1;
        // Runner-up guesses, plus the raw word form of the best one (its
        // spacing is sometimes cleaner than the formatted display text).
        alternatives = [...best.slice(1, 3).map((n) => n.Display ?? ''), best[0]?.Lexical ?? '']
          .map((a) => a.trim())
          .filter((a, i, all) => a && a !== r.text.trim() && all.indexOf(a) === i);
      } catch {
        /* keep defaults */
      }
      const recognizedAt = Date.now();
      const start = this.audioToWallClock(r.offset);
      const end = Math.min(this.audioToWallClock(r.offset + r.duration), recognizedAt);
      this.handlers.onUtterance({
        text: r.text.trim(),
        alternatives,
        confidence,
        speechStartedAt: Math.min(start, end),
        speechEndedAt: end,
        recognizedAt,
      });
    };
    rec.canceled = (_s, e) => {
      if (e.reason === sdk.CancellationReason.Error) this.handlers.onError(e.errorDetails);
    };

    await new Promise<void>((resolve, reject) =>
      rec.startContinuousRecognitionAsync(resolve, reject),
    );

    // Checked every minute: a reused token may already be up to 8 minutes old.
    this.tokenTimer = window.setInterval(async () => {
      try {
        const fresh = await speechToken();
        if (this.recognizer) this.recognizer.authorizationToken = fresh.token;
      } catch {
        /* retried on the next tick */
      }
    }, 60_000);
  }

  /**
   * Called on every interim result, with how far into the audio it reaches.
   *
   * The SDK's audio clock drifts from the phone's real clock (its resampler
   * rounds every 128-sample block), so offsets counted from the session start
   * fall further behind as a call goes on: in the first two-phone test the
   * recognition stage seemed to grow from 0.7 s to 2.6 s in a few minutes.
   *
   * Each interim result gives "wall clock now minus audio position", which is
   * the audio-to-wall-clock anchor plus that result's delivery delay. Interim
   * results arrive a few hundred ms after the audio they cover, so using that
   * value directly times the end of speech too late (asrMs then read near 0).
   * Instead, only its change is used: the lowest value in the first 20 s is
   * the baseline, the lowest value in the last 20 s is the current one, and
   * the difference is the drift. The constant delivery delay cancels out.
   */
  private noteAudioPosition(audioTicks: number): void {
    const now = Date.now();
    const anchor = now - audioTicks / TICKS_PER_MS;
    this.firstPartialAt ??= now;
    if (now - this.firstPartialAt < 20_000)
      this.baselineAnchor = Math.min(this.baselineAnchor ?? anchor, anchor);
    this.recentAnchors = [
      ...this.recentAnchors.filter((x) => now - x.at < 20_000),
      { at: now, anchor },
    ];
    const current = Math.min(...this.recentAnchors.map((x) => x.anchor));
    this.drift = current - (this.baselineAnchor ?? current);
  }

  /** Audio offset (SDK ticks) to local wall-clock ms, corrected for drift. */
  private audioToWallClock(audioTicks: number): number {
    return this.sessionStartedAt + this.drift + audioTicks / TICKS_PER_MS;
  }

  stop(): void {
    if (this.tokenTimer) clearInterval(this.tokenTimer);
    const rec = this.recognizer;
    this.recognizer = null;
    rec?.stopContinuousRecognitionAsync(
      () => rec.close(),
      () => rec.close(),
    );
    this.stream.getTracks().forEach((t) => t.stop());
  }
}
