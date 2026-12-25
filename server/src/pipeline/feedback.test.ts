import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { FeedbackLog } from './feedback.ts';

const fb = (roomId: string) => ({
  roomId,
  rating: 4,
  issues: [],
  comment: '',
  language: 'ar-EG' as const,
  peerLanguage: null,
  durationSec: 1,
  translations: 0,
});

const newFile = async () => join(await mkdtemp(join(tmpdir(), 'fb-')), 'feedback.jsonl');
const roomsIn = async (file: string) =>
  (await readFile(file, 'utf8'))
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l).roomId);

test('a key deletes only the entry it was given for, from memory and the file', async () => {
  const file = await newFile();
  const log = new FeedbackLog(file);
  await log.add(fb('room1'));
  const key = await log.add(fb('room1'));
  await log.add(fb('room2'));
  expect(await log.remove('wrong')).toBe(0);
  expect(await log.remove(key)).toBe(1);
  expect(log.all().map((f) => f.roomId)).toEqual(['room1', 'room2']);
  expect(await roomsIn(file)).toEqual(['room1', 'room2']);
  expect(await log.remove(key)).toBe(0);
  expect(await readFile(file, 'utf8')).not.toContain(key);
});

test('after a restart, deleting one entry keeps the older ones in the file', async () => {
  const file = await newFile();
  const before = new FeedbackLog(file);
  await before.add(fb('old1'));
  const key = await before.add(fb('old2'));
  const after = new FeedbackLog(file);
  await after.add(fb('new1'));
  expect(await after.remove(key)).toBe(1);
  expect(await roomsIn(file)).toEqual(['old1', 'new1']);
});
