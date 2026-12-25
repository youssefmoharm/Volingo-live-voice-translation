import { createHash, randomBytes } from 'node:crypto';
import { appendFile, readFile, writeFile } from 'node:fs/promises';
import { FEEDBACK_ISSUES, type Feedback, type FeedbackIssue } from '@volingo/shared';

export interface StoredFeedback extends Feedback {
  at: string;
  /** Hash of the key that only the sender's phone has; needed to delete the entry. */
  keyHash: string;
}

const hash = (key: string) => createHash('sha256').update(key).digest('hex');

const MAX_KEPT = 1000;

/**
 * Post-call feedback, kept in memory for the report and optionally appended
 * to a JSON Lines file so it survives restarts.
 */
export class FeedbackLog {
  private readonly items: StoredFeedback[] = [];
  private readonly file: string | null;
  /** File writes run one after another, so a delete never drops a new entry. */
  private writes: Promise<unknown> = Promise.resolve();

  private readonly onFileError: (err: unknown) => void;

  /** When the file cannot be written, the entry still counts in memory. */
  constructor(file: string | null = null, onFileError: (err: unknown) => void = () => undefined) {
    this.file = file;
    this.onFileError = onFileError;
  }

  /** Stores the entry and returns the key its sender needs to delete it. */
  async add(feedback: Feedback): Promise<string> {
    const deleteKey = randomBytes(24).toString('base64url');
    const item = { ...feedback, at: new Date().toISOString(), keyHash: hash(deleteKey) };
    this.items.push(item);
    if (this.items.length > MAX_KEPT) this.items.shift();
    const file = this.file;
    if (file)
      await this.write(() => appendFile(file, JSON.stringify(item) + '\n')).catch(this.onFileError);
    return deleteKey;
  }

  private write<T>(job: () => Promise<T>): Promise<T> {
    const done = this.writes.then(job);
    this.writes = done.catch(() => undefined);
    return done;
  }

  countForRoom(roomId: string): number {
    return this.items.filter((f) => f.roomId === roomId).length;
  }

  /** Deletes the entry that this key was given for, from memory and from the file. */
  async remove(deleteKey: string): Promise<number> {
    const keyHash = hash(deleteKey);
    const i = this.items.findIndex((f) => f.keyHash === keyHash);
    if (i !== -1) this.items.splice(i, 1);
    // The file can hold entries from before a restart, so it is searched too.
    const file = this.file;
    const inFile = file ? await this.write(() => removeLine(file, keyHash)) : false;
    return i !== -1 || inFile ? 1 : 0;
  }

  all(): StoredFeedback[] {
    return [...this.items];
  }

  report() {
    const n = this.items.length;
    const issues = Object.fromEntries(FEEDBACK_ISSUES.map((k) => [k, 0])) as Record<
      FeedbackIssue,
      number
    >;
    const ratings = [0, 0, 0, 0, 0];
    for (const f of this.items) {
      ratings[f.rating - 1]!++;
      for (const i of f.issues) issues[i]++;
    }
    const mean = n ? this.items.reduce((a, f) => a + f.rating, 0) / n : null;
    return {
      responses: n,
      averageRating: mean === null ? null : Math.round(mean * 100) / 100,
      ratings: { 1: ratings[0], 2: ratings[1], 3: ratings[2], 4: ratings[3], 5: ratings[4] },
      issues,
    };
  }
}

/** Rewrites the file without the matching entry; every other line stays as it is. */
async function removeLine(file: string, keyHash: string): Promise<boolean> {
  let text: string;
  try {
    text = await readFile(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
  const lines = text.split('\n');
  const kept = lines.filter((l) => !l.includes(`"keyHash":"${keyHash}"`));
  if (kept.length === lines.length) return false;
  await writeFile(file, kept.join('\n'));
  return true;
}
