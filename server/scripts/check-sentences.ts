// Runs every assignment test sentence through the real translator and the
// internal reviewer, and prints a Markdown results table.
//
//   npm run check:sentences                 # print the table
//   npm run check:sentences -- results.md   # also write it to a file
//
// Needs GEMINI_API_KEY in .env. Prints no keys.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Language } from '@volingo/shared';
import { loadConfig } from '../src/config.ts';
import { ASSIGNMENT_SENTENCES } from '../src/pipeline/assignment-sentences.ts';
import { review } from '../src/pipeline/reviewer.ts';
import { createTranslator } from '../src/providers/select.ts';

const config = loadConfig();
const selected = createTranslator(config);
if (!selected) {
  console.error('Set GROQ_API_KEY or GEMINI_API_KEY in .env.');
  process.exit(1);
}
const { translator, label } = selected;
console.error(`Translator: ${label}`);

// Pause between requests (default 7 s, about 8 per minute). CHECK_DELAY_MS=0 on paid tiers.
const PACE_MS = Number(process.env.CHECK_DELAY_MS ?? (config.groqApiKey ? 2500 : 7000));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// One call at a time, with a 20 s timeout and up to 3 retries with back-off,
// so a slow or rate-limited (HTTP 429) request never hangs the whole run.
async function translateWithRetry(req: Parameters<typeof translator.translate>[0]) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await translator.translate(req, AbortSignal.timeout(20_000));
    } catch (err) {
      // Retry only what can succeed later: rate limits, server errors, timeouts, network.
      const retryable = /HTTP (429|5\d\d)|timeout|aborted|fetch failed/i.test(String(err));
      if (!retryable || attempt >= 4) throw err;
      // Free-tier rate limits reset per minute: wait 20 s, 40 s, 60 s.
      const delay = 20_000 * attempt;
      console.error(`  attempt ${attempt} failed (${String(err)}), retrying in ${delay / 1000} s`);
      await wait(delay);
    }
  }
}

const seen = new Set<string>();
const rows: string[] = [
  `Translator: \`${label}\`, run ${new Date().toISOString()}`,
  '',
  '| Direction | Sentence | Must keep | Translation | Reviewer | Translate ms |',
  '|---|---|---|---|---|---:|',
];
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

for (const c of ASSIGNMENT_SENTENCES) {
  if (seen.has(c.sentence)) continue;
  seen.add(c.sentence);
  const targets: Language[] = c.source === 'ar-EG' ? ['en-US', 'fr-FR'] : ['ar-EG'];
  for (const target of targets) {
    const t0 = performance.now();
    let translation: string;
    let verdict: string;
    try {
      const result = await translateWithRetry({
        text: c.sentence,
        source: c.source,
        target,
        speakerGender: 'male',
        listenerGender: 'male',
        formality: 'vous',
      });
      const out = review({ original: c.sentence, confidence: 0.9, result });
      translation = result.translation;
      verdict = [
        out.approved ? 'played' : `HELD: ${out.warnings.map((w) => w.detail).join(' ')}`,
        out.sensitive ? 'automatic-translation note' : '',
      ]
        .filter(Boolean)
        .join('; ');
    } catch (err) {
      translation = '';
      verdict = `ERROR: ${String(err)}`;
    }
    const ms = Math.round(performance.now() - t0);
    rows.push(
      `| ${c.source} → ${target} | ${cell(c.sentence)} | ${cell(c.mustKeep)} | ${cell(translation)} | ${cell(verdict)} | ${ms} |`,
    );
    console.error(
      `${c.source} → ${target}: ${ms} ms${verdict.startsWith('ERROR') ? ` ${verdict}` : ''}`,
    );
    await wait(PACE_MS); // stay under free-tier requests-per-minute limits
  }
}

const table = rows.join('\n');
console.log(table);
if (process.argv[2]) {
  // npm runs this from server/; resolve the path from where the user typed the command.
  const out = resolve(process.env.INIT_CWD ?? process.cwd(), process.argv[2]);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${table}\n`);
  console.error(`Saved ${out}`);
}
