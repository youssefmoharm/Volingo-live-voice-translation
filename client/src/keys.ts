/** localStorage key for the last room joined, read by the privacy page. */
export const LAST_ROOM_KEY = 'volingo-last-room';

/** localStorage key for the original-voice choice in a call ('low' or 'off'). */
export const ORIGINAL_VOICE_KEY = 'volingo-original-voice';

const FEEDBACK_KEY = 'volingo-feedback-key';

/** Keeps the key that lets this phone, and no other, delete the feedback it sent. */
export function saveFeedbackKey(room: string, key: string): void {
  localStorage.setItem(FEEDBACK_KEY, JSON.stringify({ room, key }));
}

export function loadFeedbackKey(room: string | null): string | null {
  try {
    const saved = JSON.parse(localStorage.getItem(FEEDBACK_KEY) ?? 'null') as {
      room: string;
      key: string;
    } | null;
    return saved && saved.room === room ? saved.key : null;
  } catch {
    return null;
  }
}

export function forgetFeedbackKey(): void {
  localStorage.removeItem(FEEDBACK_KEY);
}

/** This tab's id in a call. Per tab, survives reloads: lets a dropped phone take its seat back. */
export function clientId(): string {
  let id = sessionStorage.getItem('volingo-client-id');
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem('volingo-client-id', id);
  }
  return id;
}
