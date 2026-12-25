import { useEffect, useState, type ReactNode } from 'react';
import { loadGlossary, saveGlossary } from './GlossaryEditor.tsx';
import { CheckIcon, ClockIcon, InfoIcon, RefreshIcon, TrashIcon } from './icons.tsx';
import { Badge, Button, Callout, card, cx, PageHeader, Spinner, type Tone } from './ui.tsx';

interface ServerView {
  callOpen: boolean;
  peopleConnected: number;
  contextSentences: number;
  summaryOn: boolean;
  summarySentences: number;
  feedbackEntries: number;
  feedbackOnDisk: boolean;
}

import { forgetFeedbackKey, LAST_ROOM_KEY, loadFeedbackKey, ORIGINAL_VOICE_KEY } from '../keys.ts';
export { LAST_ROOM_KEY };

type Status = 'never' | 'none' | 'deleted' | 'memory' | 'kept';
const BADGE: Record<Status, { text: string; tone: Tone; icon: ReactNode }> = {
  never: { text: 'Never stored', tone: 'ok', icon: <CheckIcon className="h-3 w-3" /> },
  none: { text: 'Nothing stored', tone: 'ok', icon: <CheckIcon className="h-3 w-3" /> },
  deleted: { text: 'Deleted', tone: 'ok', icon: <CheckIcon className="h-3 w-3" /> },
  memory: { text: 'In memory now', tone: 'warn', icon: <ClockIcon className="h-3 w-3" /> },
  kept: { text: 'Kept', tone: 'info', icon: <InfoIcon className="h-3 w-3" /> },
};

function Row(props: {
  title: string;
  status: Status;
  detail: string;
  action?: { label: string; run: () => void | Promise<void> };
}) {
  const b = BADGE[props.status];
  return (
    <li className="flex flex-col gap-1.5 p-4">
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1 text-sm font-medium">{props.title}</span>
        <Badge tone={b.tone}>
          {b.icon}
          {b.text}
        </Badge>
      </div>
      <p className="text-[13px] leading-relaxed text-subtle">{props.detail}</p>
      {props.action && (
        <Button
          variant="danger-soft"
          size="sm"
          onClick={() => void props.action!.run()}
          className="mt-1 self-start"
        >
          <TrashIcon className="h-3.5 w-3.5" />
          {props.action.label}
        </Button>
      )}
    </li>
  );
}

function Group(props: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 className="text-[13px] font-medium text-muted">{props.title}</h2>
        {props.aside}
      </div>
      <ul className={cx(card, 'divide-y divide-line')}>{props.children}</ul>
    </section>
  );
}

/**
 * Privacy dashboard: what was kept and what was deleted, for the last call
 * (asked live from the server, counts only) and on this phone, with delete
 * buttons for everything that is kept.
 */
export function PrivacyDashboard() {
  const [room, setRoom] = useState<string | null>(
    () => new URLSearchParams(location.search).get('room') ?? localStorage.getItem(LAST_ROOM_KEY),
  );
  const [server, setServer] = useState<ServerView | null>(null);
  // "loading" is set where a fetch starts (first render, Refresh), not inside the effect.
  const [load, setLoad] = useState<'loading' | 'done' | 'error'>(() => (room ? 'loading' : 'done'));
  const [tick, setTick] = useState(0);
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const [local, setLocal] = useState(() => ({
    settings: localStorage.getItem('volingo-settings') !== null,
    glossary: loadGlossary().length,
  }));

  useEffect(() => {
    if (!room) return;
    let gone = false;
    fetch(`/api/privacy?room=${encodeURIComponent(room)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((v: ServerView | null) => {
        if (gone) return;
        setServer(v);
        setLoad(v ? 'done' : 'error');
      })
      .catch(() => !gone && setLoad('error'));
    return () => {
      gone = true;
    };
  }, [room, tick]);

  const refreshLocal = () =>
    setLocal({
      settings: localStorage.getItem('volingo-settings') !== null,
      glossary: loadGlossary().length,
    });

  async function deleteFeedback() {
    if (!feedbackKey) return;
    try {
      const res = await fetch('/api/feedback', {
        method: 'DELETE',
        headers: { 'x-feedback-key': feedbackKey },
      });
      if (!res.ok) throw new Error(String(res.status));
      const { removed } = (await res.json()) as { removed: number };
      forgetFeedbackKey();
      setMessage({
        tone: 'ok',
        text: removed ? 'Deleted your feedback for this call.' : 'Your feedback was already gone.',
      });
      setLoad('loading');
      setTick((t) => t + 1);
    } catch {
      setMessage({ tone: 'danger', text: "Couldn't delete your feedback. Try again." });
    }
  }

  /** Removes everything VoLingo keeps in this browser. */
  function clearPhone() {
    localStorage.removeItem('volingo-settings');
    localStorage.removeItem(LAST_ROOM_KEY);
    localStorage.removeItem(ORIGINAL_VOICE_KEY);
    forgetFeedbackKey();
    saveGlossary([]);
    refreshLocal();
    setRoom(null);
    setServer(null);
    setLoad('done');
    setMessage({ tone: 'ok', text: 'Cleared. Nothing from VoLingo is stored on this phone now.' });
  }

  const s = server;
  // Only the phone that sent feedback holds the key to delete it.
  const feedbackKey = loadFeedbackKey(room);
  return (
    <main className="bg-app photo-participants min-h-dvh">
      <div className="pt-safe pb-safe mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 px-5 pb-8 md:max-w-xl">
        <PageHeader title="Privacy dashboard" subtitle="What was kept, and what was deleted" />

        <p className="text-sm leading-relaxed text-muted">
          This page asks the server about your last call. The server only answers with counts, never
          with what was said.
        </p>

        {message && (
          <Callout tone={message.tone} role={message.tone === 'ok' ? 'status' : 'alert'}>
            {message.text}
          </Callout>
        )}

        <Group
          title={
            room ? (
              <>
                Last call <span className="font-mono text-subtle">{room}</span>
              </>
            ) : (
              'Calls'
            )
          }
          aside={
            room && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setLoad('loading');
                  setTick((t) => t + 1);
                }}
                disabled={load === 'loading'}
                aria-label="Refresh the last call status"
              >
                {load === 'loading' ? (
                  <Spinner className="h-3.5 w-3.5" />
                ) : (
                  <RefreshIcon className="h-4 w-4" />
                )}
                Refresh
              </Button>
            )
          }
        >
          {load === 'error' && (
            <li className="p-3">
              <Callout tone="warn" role="status">
                <span className="text-[13px]">
                  Couldn't reach the server. The rows below show what VoLingo does by default.
                </span>
              </Callout>
            </li>
          )}
          <Row
            title="Your voice (audio)"
            status="never"
            detail="Streamed to Azure for speech recognition and voice, never recorded or saved by VoLingo."
          />
          <Row
            title="Video"
            status="never"
            detail="Goes phone to phone (WebRTC), or through a relay on mobile data. It is not stored by our server."
          />
          <Row
            title="What was said (text and translations)"
            status={!room ? 'none' : s?.contextSentences ? 'memory' : 'deleted'}
            detail={
              s?.contextSentences
                ? `The call is still open: the last ${s.contextSentences} sentence(s) are in server memory as translation context. They are deleted when the call ends.`
                : room
                  ? 'Only the last 6 sentences are kept, in memory, during the call. Deleted when the call ended. Never written to disk or logs.'
                  : 'No call on this phone yet. During a call only the last 6 sentences are kept, in memory, and deleted when it ends. Never written to disk or logs.'
            }
          />
          <Row
            title="Call summary transcript"
            status={!room ? 'none' : s?.summarySentences ? 'memory' : 'deleted'}
            detail={
              s?.summaryOn
                ? `Both people agreed to a summary: ${s.summarySentences} sentence(s) in memory until the call ends.`
                : 'Only kept if both people agree to a summary, and only until the call ends.'
            }
          />
          <Row
            title="Feedback on this call"
            status={!room ? 'none' : s?.feedbackEntries ? 'kept' : 'deleted'}
            detail={
              s?.feedbackEntries
                ? `${s.feedbackEntries} entry: rating, issue tags, optional comment, duration and number of sentences (no call content)${s.feedbackOnDisk ? ', saved in a file on the server' : ', in server memory'}.${feedbackKey ? '' : ' It can only be deleted from the phone that sent it.'}`
                : 'No feedback is stored for this call.'
            }
            action={
              s?.feedbackEntries && feedbackKey
                ? { label: 'Delete my feedback', run: deleteFeedback }
                : undefined
            }
          />
          <Row
            title="Delay measurements"
            status="kept"
            detail="Timings per stage (milliseconds) and the language pair, used for the latency report. No words, no audio."
          />
          <Row
            title="Server logs"
            status="kept"
            detail="Message ids, language pairs, timings and error codes only, never what was said."
          />
        </Group>

        <Group
          title="On this phone"
          aside={
            (local.settings || local.glossary > 0 || room) && (
              <Button size="sm" variant="danger-soft" onClick={clearPhone}>
                <TrashIcon className="h-3.5 w-3.5" />
                Clear this phone
              </Button>
            )
          }
        >
          <Row
            title="My settings (language, gender, options)"
            status={local.settings ? 'kept' : 'none'}
            detail="Saved in this browser so you don't pick them every time."
            action={
              local.settings
                ? {
                    label: 'Delete',
                    run: () => {
                      localStorage.removeItem('volingo-settings');
                      refreshLocal();
                    },
                  }
                : undefined
            }
          />
          <Row
            title="My glossary"
            status={local.glossary ? 'kept' : 'none'}
            detail={
              local.glossary
                ? `${local.glossary} entr${local.glossary === 1 ? 'y' : 'ies'}, saved in this browser only. Sent with each call, never stored on the server.`
                : 'Saved in this browser only when you add terms. Sent with each call, never stored on the server.'
            }
            action={
              local.glossary
                ? {
                    label: 'Delete',
                    run: () => {
                      saveGlossary([]);
                      refreshLocal();
                    },
                  }
                : undefined
            }
          />
          <Row
            title="Last call link"
            status={room ? 'kept' : 'none'}
            detail="The id of your last call, so this page can show it."
            action={
              room
                ? {
                    label: 'Forget',
                    run: () => {
                      localStorage.removeItem(LAST_ROOM_KEY);
                      setRoom(null);
                      setServer(null);
                      setLoad('done');
                    },
                  }
                : undefined
            }
          />
        </Group>
      </div>
    </main>
  );
}
