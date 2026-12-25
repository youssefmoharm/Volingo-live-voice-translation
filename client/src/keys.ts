/** localStorage key for the last room joined, read by the privacy page. */
export const LAST_ROOM_KEY = 'volingo-last-room';

/** localStorage key for the original-voice choice in a call ('low' or 'off'). */
export const ORIGINAL_VOICE_KEY = 'volingo-original-voice';

/** This tab's id in a call. Per tab, survives reloads: lets a dropped phone take its seat back. */
export function clientId(): string {
  let id = sessionStorage.getItem('volingo-client-id');
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem('volingo-client-id', id);
  }
  return id;
}

/**
 * The app was called CYRKIL before. Moves what that version saved on this phone to the VoLingo
 * keys, so settings and the personal glossary survive the rename.
 */
export function migrateOldKeys(): void {
  for (const name of ['settings', 'glossary', 'last-room', 'original-voice']) {
    const old = localStorage.getItem(`cyrkil-${name}`);
    if (old === null) continue;
    if (localStorage.getItem(`volingo-${name}`) === null) {
      localStorage.setItem(`volingo-${name}`, old);
    }
    localStorage.removeItem(`cyrkil-${name}`);
  }
}
