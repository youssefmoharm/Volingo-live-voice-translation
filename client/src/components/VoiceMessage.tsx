import {
  AUTOMATIC_TRANSLATION_NOTE,
  isSupportedDirection,
  LANGUAGE_NATIVE_LABELS,
  LanguageSchema,
  type Gender,
  type Language,
  type ReviewWarning,
} from '@volingo/shared';
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from './Feedback.tsx';
import { DownloadIcon, InfoIcon, MicIcon, PaperclipIcon, StopIcon, SwapIcon } from './icons.tsx';
import {
  buttonClass,
  Button,
  Callout,
  card,
  cx,
  EmergencyNotice,
  FieldLabel,
  Hint,
  PageHeader,
  Segmented,
  Spinner,
} from './ui.tsx';

interface Result {
  transcript: string;
  translation: string;
  warnings: ReviewWarning[];
  sensitive: boolean;
  audio: string | null;
}

const MAX_RECORD_MS = 2 * 60_000;

const languageOptions = LanguageSchema.options.map((l) => ({
  value: l,
  label: <span dir="auto">{LANGUAGE_NATIVE_LABELS[l]}</span>,
}));

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  return (
    <span className="tabular-nums">
      {formatDuration(Math.floor(Math.min(MAX_RECORD_MS, now - since) / 1000))}
    </span>
  );
}

/**
 * Translation of recorded voice messages: record one here or pick a file
 * (e.g. a WhatsApp voice note), then read the transcript and translation and
 * play the translated voice. Nothing is stored on the server.
 */
export function VoiceMessage() {
  const [source, setSource] = useState<Language>('ar-EG');
  const [target, setTarget] = useState<Language>('fr-FR');
  const [gender, setGender] = useState<Gender>('male');
  const [recording, setRecording] = useState(false);
  const [recordStart, setRecordStart] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopTimer = useRef<number | null>(null);
  const ok = isSupportedDirection(source, target);

  useEffect(
    () => () => {
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  async function send(blob: Blob) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const q = new URLSearchParams({
        source,
        target,
        speakerGender: gender,
        listenerGender: gender,
      });
      const res = await fetch(`/api/voice-message?${q}`, {
        method: 'POST',
        headers: { 'content-type': blob.type || 'audio/ogg' },
        body: blob,
      });
      const body = (await res.json()) as Result & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setResult(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function toggleRecord() {
    if (recording) {
      recorder.current?.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = () => {
        if (stopTimer.current !== null) clearTimeout(stopTimer.current);
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        void send(new Blob(chunks, { type: rec.mimeType || 'audio/webm' }));
      };
      recorder.current = rec;
      rec.start();
      setRecordStart(Date.now());
      setRecording(true);
      stopTimer.current = window.setTimeout(() => rec.stop(), MAX_RECORD_MS);
    } catch {
      setError('Microphone access was refused.');
    }
  }

  const locked = !ok || busy;

  return (
    <main className="bg-app photo-voice min-h-dvh">
      <div className="pt-safe pb-safe mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5">
        <PageHeader title="Voice message" subtitle="Translate a recorded message" />

        <section className={cx(card, 'flex flex-col gap-4 p-4')} aria-label="Languages">
          <fieldset className="min-w-0">
            <FieldLabel>Message is in</FieldLabel>
            <Segmented
              label="Message is in"
              value={source}
              onChange={setSource}
              options={languageOptions}
              grid
            />
          </fieldset>
          <div className="-my-2 flex justify-center">
            <button
              type="button"
              onClick={() => {
                setSource(target);
                setTarget(source);
              }}
              aria-label="Swap languages"
              className="grid h-8 w-8 place-items-center rounded-full border border-line-strong bg-raised text-muted transition-colors hover:text-fg"
            >
              <SwapIcon className="h-4 w-4 rotate-90" />
            </button>
          </div>
          <fieldset className="min-w-0">
            <FieldLabel>Translate to</FieldLabel>
            <Segmented
              label="Translate to"
              value={target}
              onChange={setTarget}
              options={languageOptions}
              grid
            />
          </fieldset>
          <fieldset>
            <FieldLabel>Speaker</FieldLabel>
            <Segmented
              label="Speaker"
              value={gender}
              onChange={setGender}
              options={[
                { value: 'male', label: 'Male · راجل' },
                { value: 'female', label: 'Female · ست' },
              ]}
            />
            <Hint>Used for Arabic grammar and the translated voice.</Hint>
          </fieldset>
        </section>

        {!ok && (
          <Callout tone="warn" role="alert">
            One side must be Arabic (any dialect) and the other English or French.
          </Callout>
        )}

        <section aria-label="Record or upload" className="flex flex-col gap-2">
          <div className="flex gap-2">
            <Button
              variant={recording ? 'danger' : 'primary'}
              size="lg"
              disabled={locked}
              onClick={() => void toggleRecord()}
              aria-pressed={recording}
              className="flex-1"
            >
              {recording ? (
                <>
                  <StopIcon className="h-4 w-4" />
                  Stop and translate
                </>
              ) : (
                <>
                  <MicIcon className="h-5 w-5" />
                  Record
                </>
              )}
            </Button>
            <label
              className={cx(
                buttonClass('secondary', 'lg'),
                'flex-1 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent-text',
                (locked || recording) && 'pointer-events-none opacity-45',
              )}
            >
              <PaperclipIcon className="h-[18px] w-[18px]" />
              Upload file
              <input
                type="file"
                accept="audio/*,.opus,.ogg,.m4a,.mp3,.wav,.webm"
                className="sr-only"
                aria-label="Upload a voice message"
                disabled={locked || recording}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void send(f);
                }}
              />
            </label>
          </div>
          {recording ? (
            <p
              role="status"
              className="flex items-center justify-center gap-2 text-[13px] text-danger-text"
            >
              <span className="h-2 w-2 animate-pulse rounded-full bg-danger" aria-hidden="true" />
              Recording <Elapsed since={recordStart} />
              <span className="text-subtle">/ 2:00</span>
            </p>
          ) : (
            <p className="text-center text-[13px] text-subtle">
              Up to 2 minutes or 15 MB, e.g. a WhatsApp voice note. Translated in memory and never
              stored.
            </p>
          )}
        </section>

        {busy && (
          <div role="status" className={cx(card, 'flex items-center gap-3 p-4 text-sm text-muted')}>
            <Spinner />
            Transcribing and translating…
          </div>
        )}
        {error && (
          <Callout tone="danger" role="alert" title="Couldn't translate this message">
            {error}
          </Callout>
        )}

        {result && (
          <section
            aria-label="Result"
            className={cx(card, 'animate-fade-up flex flex-col divide-y divide-line')}
          >
            <div className="p-4">
              <h2 className="mb-1 text-[13px] font-medium text-subtle">
                Transcript · {LANGUAGE_NATIVE_LABELS[source]}
              </h2>
              <p dir="auto" className="text-sm leading-relaxed text-muted">
                {result.transcript}
              </p>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <div>
                <h2 className="mb-1 text-[13px] font-medium text-accent-text">
                  Translation · {LANGUAGE_NATIVE_LABELS[target]}
                </h2>
                <p dir="auto" className="text-lg leading-snug font-medium">
                  {result.translation}
                </p>
              </div>
              {result.warnings.length > 0 && (
                <Callout tone="warn" title="Check before trusting this translation">
                  <span className="text-[13px]">
                    {result.warnings.map((w) => w.detail).join(' ')}
                  </span>
                </Callout>
              )}
              {result.sensitive && (
                <p className="flex gap-1.5 text-xs text-info-text" dir="auto">
                  <InfoIcon className="mt-px h-3.5 w-3.5 shrink-0" />
                  {AUTOMATIC_TRANSLATION_NOTE[target]}
                </p>
              )}
            </div>
            {result.audio && (
              <div className="flex flex-col gap-3 p-4">
                <audio
                  controls
                  autoPlay={result.warnings.length === 0}
                  src={`data:audio/mpeg;base64,${result.audio}`}
                  className="h-10 w-full"
                  aria-label="Translated voice"
                />
                <a
                  download="translated-message.mp3"
                  href={`data:audio/mpeg;base64,${result.audio}`}
                  className={cx(buttonClass('secondary', 'sm'), 'self-start')}
                >
                  <DownloadIcon className="h-4 w-4" />
                  Download MP3
                </a>
              </div>
            )}
          </section>
        )}

        <div className="mt-auto pt-2 pb-4">
          <EmergencyNotice />
        </div>
      </div>
    </main>
  );
}
