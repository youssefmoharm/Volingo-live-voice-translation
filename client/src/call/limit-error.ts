/** The server refused because the demo's usage limit is reached; the message says when to return. */
export class LimitError extends Error {}

/** Throws the server's own explanation for a 429, so the person is not told to just retry. */
export async function throwIfLimited(res: Response): Promise<void> {
  if (res.status !== 429) return;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new LimitError(body?.error ?? 'Too many requests. Please try again later.');
}
