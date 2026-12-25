import { LANGUAGE_LABELS, type Participant } from '@volingo/shared';
import { lazy, Suspense, useState, type ReactNode } from 'react';
import type { CallSession } from './call/session.ts';
import { Lobby } from './components/Lobby.tsx';
import { LAST_ROOM_KEY } from './keys.ts';

// Each screen is its own download, so the home page loads only what it shows.
const CallScreen = lazy(() =>
  import('./components/CallScreen.tsx').then((m) => ({ default: m.CallScreen })),
);
const FaceToFace = lazy(() =>
  import('./components/FaceToFace.tsx').then((m) => ({ default: m.FaceToFace })),
);
const VoiceMessage = lazy(() =>
  import('./components/VoiceMessage.tsx').then((m) => ({ default: m.VoiceMessage })),
);
const PrivacyDashboard = lazy(() =>
  import('./components/PrivacyDashboard.tsx').then((m) => ({ default: m.PrivacyDashboard })),
);

function Screen({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={<main className="bg-app min-h-dvh" aria-busy="true" aria-label="Loading" />}
    >
      {children}
    </Suspense>
  );
}

function roomFromUrl(): string | null {
  const room = new URLSearchParams(location.search).get('room');
  return room && /^[a-zA-Z0-9_-]{4,64}$/.test(room) ? room : null;
}

function newRoomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((b) => (b % 36).toString(36)).join('');
}

export function App() {
  const [session, setSession] = useState<CallSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const invitedRoom = roomFromUrl();

  async function start(participant: Participant) {
    setError(null);
    const roomId = invitedRoom ?? newRoomId();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        // Echo cancellation keeps translated audio from our own speaker out of
        // the mic (first defence against re-translating it).
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
    } catch {
      setError(
        window.isSecureContext
          ? 'Camera and microphone access was refused. Allow it in your browser settings and try again.'
          : 'Camera and microphone need HTTPS. Open this page through its https:// link.',
      );
      return;
    }
    if (!invitedRoom) history.replaceState(null, '', `?room=${roomId}`);
    localStorage.setItem(LAST_ROOM_KEY, roomId); // for the privacy dashboard
    const { CallSession } = await import('./call/session.ts');
    setSession(
      new CallSession(roomId, participant, stream, (peerLanguage) => {
        // Back to the lobby, which now knows the other person's language.
        setSession(null);
        setError(
          `The other person speaks ${LANGUAGE_LABELS[peerLanguage]}. Choose a different language to join.`,
        );
      }),
    );
  }

  if (session)
    return (
      <Screen>
        <CallScreen session={session} />
      </Screen>
    );
  const mode = new URLSearchParams(location.search).get('mode');
  if (mode === 'face')
    return (
      <Screen>
        <FaceToFace />
      </Screen>
    );
  if (mode === 'voice')
    return (
      <Screen>
        <VoiceMessage />
      </Screen>
    );
  if (mode === 'privacy')
    return (
      <Screen>
        <PrivacyDashboard />
      </Screen>
    );
  return <Lobby invitedRoom={invitedRoom} error={error} onStart={start} />;
}
