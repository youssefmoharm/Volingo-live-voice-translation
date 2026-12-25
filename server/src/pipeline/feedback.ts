import { appendFile, writeFile } from 'node:fs/promises';
import { FEEDBACK_ISSUES, type Feedback, type FeedbackIssue } from '@volingo/shared';

export interface StoredFeedback extends Feedback {
  at: string;
}

const MAX_KEPT = 1000;

/**
 * Post-call feedback, kept in memory for the report and optionally appended
 * to a JSON Lines file so it survives restarts.
 */
export class FeedbackLog {
  private readonly items: StoredFeedback[] = [];
  private readonly file: string | null;

  constructor(file: string | null = null) {
    this.file = file;
  }

  async add(feedback: Feedback): Promise<StoredFeedback> {
    const item = { ...feedback, at: new Date().toISOString() };
    this.items.push(item);
    if (this.items.length > MAX_KEPT) this.items.shift();
    if (this.file) await appendFile(this.file, JSON.stringify(item) + '\n');
    return item;
  }

  countForRoom(roomId: string): number {
    return this.items.filter((f) => f.roomId === roomId).length;
  }

  /** Deletes every feedback entry of one call, from memory and from the file. */
  async removeRoom(roomId: string): Promise<number> {
    const before = this.items.length;
    const kept = this.items.filter((f) => f.roomId !== roomId);
    this.items.splice(0, this.items.length, ...kept);
    const removed = before - kept.length;
    if (removed && this.file)
      await writeFile(this.file, kept.map((f) => JSON.stringify(f) + '\n').join(''));
    return removed;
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
