import type { ServerMessage } from '@volingo/shared';
import { afterEach, expect, test } from 'vitest';
import WebSocket from 'ws';
import { buildApp } from './app.ts';
import { loadConfig } from './config.ts';
import { MockSynthesizer } from './providers/mock.ts';
import type { SpeechSynthesizer, Translator } from './providers/types.ts';

const config = { ...loadConfig({ MOCK_AI: '1' }) };
let close: (() => Promise<void>) | null = null;
afterEach(async () => {
  await close?.();
  close = null;
});

test('GET /health returns status ok', async () => {
  const app = await buildApp({}, { config });
  const response = await app.inject({ method: 'GET', url: '/health' });
  expect(response.statusCode).toBe(200);
  expect(response.json()).toEqual({ status: 'ok' });
  await app.close();
});

test('GET /api/config exposes no secrets', async () => {
  const app = await buildApp(
    {},
    { config: { ...config, azureSpeechKey: 'secret-key', geminiApiKey: 'secret-2' } },
  );
  const body = (await app.inject({ method: 'GET', url: '/api/config' })).body;
  expect(body).not.toContain('secret');
  await app.close();
});

class Client {
  readonly ws: WebSocket;
  readonly inbox: ServerMessage[] = [];
  private waiters: (() => void)[] = [];

  constructor(url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (d) => {
      this.inbox.push(JSON.parse(d.toString()) as ServerMessage);
      this.waiters.forEach((w) => w());
    });
  }

  open() {
    return new Promise<void>((r) => this.ws.once('open', () => r()));
  }

  send(msg: unknown) {
    this.ws.send(JSON.stringify(msg));
  }

  async next<T extends ServerMessage['type']>(
    type: T,
  ): Promise<Extract<ServerMessage, { type: T }>> {
    for (;;) {
      const i = this.inbox.findIndex((m) => m.type === type);
      if (i !== -1) return this.inbox.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }
}

async function startRoom(translator?: Translator, synthesizer?: SpeechSynthesizer) {
  const app = await buildApp(
    {},
    { config, translator, synthesizer: synthesizer ?? new MockSynthesizer() },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  a.send({
    type: 'join',
    roomId: 'room1',
    clientId: 'client-a-123',
    participant: { language: 'ar-EG', gender: 'male', formality: 'vous' },
  });
  expect((await a.next('joined')).peer).toBeNull();
  b.send({
    type: 'join',
    roomId: 'room1',
    clientId: 'client-b-123',
    participant: { language: 'en-US', gender: 'female', formality: 'vous' },
  });
  expect((await b.next('joined')).peer?.language).toBe('ar-EG');
  expect((await a.next('peer-joined')).peer.language).toBe('en-US');
  await a.next('disclosure');
  await b.next('disclosure');
  a.send({ type: 'consent', accepted: true });
  b.send({ type: 'consent', accepted: true });
  await a.next('peer-consent');
  await b.next('peer-consent');
  return { app, a, b };
}

test('translates an utterance for the listener and records latency', async () => {
  const { app, a, b } = await startRoom();
  const now = Date.now();
  a.send({
    type: 'utterance',
    id: 'u1',
    text: 'السعر ميتين وخمسين يورو',
    confidence: 0.9,
    speechEndedAt: now - 600,
    recognizedAt: now - 100,
  });

  const got = await b.next('peer-translation');
  expect(got.payload).toMatchObject({ id: 'u1', sourceLanguage: 'ar-EG', targetLanguage: 'en-US' });
  expect(got.payload.translation).toContain('ميتين');
  expect((await a.next('own-translation')).payload.id).toBe('u1');

  b.send({ type: 'playback-started', id: 'u1', at: Date.now() });
  await new Promise((r) => setTimeout(r, 50));
  const metrics = (await app.inject({ method: 'GET', url: '/api/metrics' })).json();
  expect(metrics.directions[0].direction).toBe('ar-EG->en-US');
  expect(metrics.directions[0].endToEnd.samples).toBe(1);
  expect(JSON.stringify(metrics)).not.toContain('ميتين'); // no call content
});

test('low ASR confidence asks the speaker to repeat, in their language', async () => {
  const { a } = await startRoom();
  a.send({
    type: 'utterance',
    id: 'u2',
    text: 'مم',
    confidence: 0.1,
    speechEndedAt: Date.now(),
    recognizedAt: Date.now(),
  });
  const msg = await a.next('please-repeat');
  expect(msg.text).toContain('تعيد');
});

test('delivers translations in spoken order even when a later one is faster', async () => {
  const slowFirst: Translator = {
    async translate(req) {
      await new Promise((r) => setTimeout(r, req.text === 'first' ? 150 : 5));
      return { translation: req.text, names: [], sensitive: false };
    },
  };
  const { a, b } = await startRoom(slowFirst);
  const t = Date.now();
  a.send({
    type: 'utterance',
    id: 'first',
    text: 'first',
    confidence: 0.9,
    speechEndedAt: t,
    recognizedAt: t,
  });
  a.send({
    type: 'utterance',
    id: 'second',
    text: 'second',
    confidence: 0.9,
    speechEndedAt: t,
    recognizedAt: t,
  });
  expect((await b.next('peer-translation')).payload.id).toBe('first');
  expect((await b.next('peer-translation')).payload.id).toBe('second');
});

test('a third person cannot join a full room', async () => {
  const { app } = await startRoom();
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const c = new Client(`ws://127.0.0.1:${port}/ws`);
  await c.open();
  c.send({
    type: 'join',
    roomId: 'room1',
    clientId: 'client-c-123',
    participant: { language: 'fr-FR', gender: 'male', formality: 'tu' },
  });
  await c.next('room-full');
  c.ws.close();
});

test('GET /api/rooms/:id says a room is full, except to a phone coming back to its seat', async () => {
  const { app } = await startRoom();
  expect((await app.inject('/api/rooms/room1')).json()).toEqual({
    language: 'ar-EG',
    full: true,
  });
  // The host reloading its page is told the other person's language, not its own.
  expect((await app.inject('/api/rooms/room1?client=client-a-123')).json()).toEqual({
    language: 'en-US',
    full: false,
  });
});

test('a phone that rejoins a live call is told how long the call has run', async () => {
  const { app, b } = await startRoom();
  await new Promise((r) => setTimeout(r, 30));
  b.ws.close();
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const b2 = new Client(`ws://127.0.0.1:${port}/ws`);
  await b2.open();
  b2.send({
    type: 'join',
    roomId: 'room1',
    clientId: 'client-b-123',
    participant: { language: 'en-US', gender: 'female', formality: 'vous' },
  });
  const joined = await b2.next('joined');
  expect(joined.liveForMs).toBeGreaterThanOrEqual(25);
  b2.ws.close();
});

test('a second person with the same language is turned away, and can rejoin with another', async () => {
  const app = await buildApp({}, { config, synthesizer: new MockSynthesizer() });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  expect((await app.inject('/api/rooms/clash1')).json()).toEqual({ language: null, full: false });
  a.send({
    type: 'join',
    roomId: 'clash1',
    clientId: 'client-a-123',
    participant: { language: 'ar-EG', gender: 'male', formality: 'vous' },
  });
  await a.next('joined');
  // The invite screen can ask which language the host speaks.
  expect((await app.inject('/api/rooms/clash1')).json()).toEqual({
    language: 'ar-EG',
    full: false,
  });
  b.send({
    type: 'join',
    roomId: 'clash1',
    clientId: 'client-b-123',
    participant: { language: 'ar-EG', gender: 'female', formality: 'vous' },
  });
  expect((await b.next('language-clash')).peerLanguage).toBe('ar-EG');
  // Not seated: the same socket can join again with a language that pairs.
  b.send({
    type: 'join',
    roomId: 'clash1',
    clientId: 'client-b-123',
    participant: { language: 'fr-FR', gender: 'female', formality: 'vous' },
  });
  expect((await b.next('joined')).peer?.language).toBe('ar-EG');
});

test('gives the translator the recent conversation as context', async () => {
  const seen: (string | undefined)[][] = [];
  const recording: Translator = {
    async translate(req) {
      seen.push((req.context ?? []).map((t) => `${t.bySpeaker ? 'me' : 'them'}:${t.original}`));
      return { translation: `T(${req.text})`, names: [], sensitive: false };
    },
  };
  const { a, b } = await startRoom(recording);
  const t = Date.now();
  a.send({
    type: 'utterance',
    id: 'c1',
    text: 'hello',
    confidence: 0.9,
    speechEndedAt: t,
    recognizedAt: t,
  });
  await b.next('peer-translation');
  b.send({
    type: 'utterance',
    id: 'c2',
    text: 'hi',
    confidence: 0.9,
    speechEndedAt: t,
    recognizedAt: t,
  });
  await a.next('peer-translation');
  expect(seen).toEqual([[], ['them:hello']]);
});

test('POST /api/feedback stores a rating and GET /api/feedback summarises it', async () => {
  const app = await buildApp({}, { config });
  const good = {
    roomId: 'abcd12',
    rating: 4,
    issues: ['delay'],
    comment: 'Worked well',
    language: 'ar-EG',
    peerLanguage: 'fr-FR',
    durationSec: 95,
    translations: 7,
  };
  const ok = await app.inject({ method: 'POST', url: '/api/feedback', payload: good });
  expect(ok.statusCode).toBe(201);

  const bad = await app.inject({
    method: 'POST',
    url: '/api/feedback',
    payload: { ...good, rating: 9 },
  });
  expect(bad.statusCode).toBe(400);

  const report = (await app.inject({ method: 'GET', url: '/api/feedback' })).json() as {
    summary: { responses: number; averageRating: number; issues: Record<string, number> };
  };
  expect(report.summary.responses).toBe(1);
  expect(report.summary.averageRating).toBe(4);
  expect(report.summary.issues.delay).toBe(1);
  await app.close();
});

test('streams approved translation audio to the listener chunk by chunk', async () => {
  const streaming: SpeechSynthesizer = {
    async synthesize() {
      return Buffer.from('whole');
    },
    async synthesizeStream() {
      return (async function* () {
        yield Buffer.from('part1');
        yield Buffer.from('part2');
      })();
    },
  };
  const { a, b } = await startRoom(undefined, streaming);
  const now = Date.now();
  a.send({
    type: 'utterance',
    id: 's1',
    text: 'أهلا',
    confidence: 0.9,
    speechEndedAt: now - 600,
    recognizedAt: now - 100,
  });
  const got = await b.next('peer-translation');
  expect(got).toMatchObject({ audio: null, streamed: true });
  const chunks = [
    await b.next('audio-chunk'),
    await b.next('audio-chunk'),
    await b.next('audio-chunk'),
  ];
  expect(chunks.map((c) => [c.id, Buffer.from(c.data, 'base64').toString(), c.last])).toEqual([
    ['s1', 'part1', false],
    ['s1', 'part2', false],
    ['s1', '', true],
  ]);
});

/** Two consented people in a fresh room, with optional extra participant fields. */
async function startCustomRoom(opts: {
  translator?: Translator;
  synthesizer?: SpeechSynthesizer;
  a?: Record<string, unknown>;
  b?: Record<string, unknown>;
}) {
  const app = await buildApp(
    {},
    {
      config,
      translator: opts.translator,
      synthesizer: opts.synthesizer ?? new MockSynthesizer(),
    },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  a.send({
    type: 'join',
    roomId: 'custom1',
    clientId: 'client-a-123',
    participant: { language: 'ar-EG', gender: 'male', formality: 'vous', ...opts.a },
  });
  await a.next('joined');
  b.send({
    type: 'join',
    roomId: 'custom1',
    clientId: 'client-b-123',
    participant: { language: 'en-US', gender: 'female', formality: 'vous', ...opts.b },
  });
  await b.next('joined');
  await a.next('disclosure');
  await b.next('disclosure');
  a.send({ type: 'consent', accepted: true });
  b.send({ type: 'consent', accepted: true });
  await a.next('peer-consent');
  await b.next('peer-consent');
  return { app, a, b, port };
}

const say = (c: Client, id: string, text: string) => {
  const t = Date.now();
  c.send({ type: 'utterance', id, text, confidence: 0.9, speechEndedAt: t, recognizedAt: t });
};

test('passes glossary entries found in the sentence to the translator', async () => {
  const seen: unknown[] = [];
  const recording: Translator = {
    async translate(req) {
      seen.push(req.glossary);
      return { translation: 'I work at Nile Co.', names: [], sensitive: false };
    },
  };
  const glossary = [
    { term: 'شركة النيل', translation: 'Nile Co.' },
    { term: 'Unused', translation: '' },
  ];
  const { a, b } = await startCustomRoom({ translator: recording, a: { glossary } });
  say(a, 'g1', 'أنا شغال في شركة النيل');
  const got = await b.next('peer-translation');
  expect(got.payload.warnings).toEqual([]);
  expect(seen).toEqual([[{ term: 'شركة النيل', translation: 'Nile Co.' }]]);
});

/** Records what was synthesized; returns 'mp3' bytes so audio is non-null. */
function recordingSynth() {
  const texts: string[] = [];
  const synth: SpeechSynthesizer = {
    async synthesize(text) {
      texts.push(text);
      return Buffer.from('mp3');
    },
  };
  return { synth, texts };
}

test('text-only listener gets captions with no synthesized voice', async () => {
  const { synth, texts } = recordingSynth();
  const { a, b } = await startCustomRoom({ synthesizer: synth, b: { access: 'text-only' } });
  const before = texts.length; // the speaker's spoken disclosure
  say(a, 't1', 'أهلا');
  const got = await b.next('peer-translation');
  expect(got.audio).toBeNull();
  expect(got.payload.translation).toContain('أهلا');
  expect(texts.length).toBe(before);
});

test('text-only person gets the AI disclosure as text only', async () => {
  const { synth, texts } = recordingSynth();
  await startCustomRoom({ synthesizer: synth, a: { access: 'text-only' } });
  // Only the other (standard) person's disclosure was spoken.
  expect(texts).toHaveLength(1);
  expect(texts[0]).toContain('translated by AI');
});

test('audio-only listener hears a held translation with a spoken warning', async () => {
  const { synth, texts } = recordingSynth();
  const wrong: Translator = {
    async translate() {
      return { translation: 'The price is 215 euros.', names: [], sensitive: false };
    },
  };
  const { a, b } = await startCustomRoom({
    translator: wrong,
    synthesizer: synth,
    b: { access: 'audio-only' },
  });
  say(a, 'h1', 'السعر ميتين وخمسين يورو');
  const got = await b.next('peer-translation');
  expect(got.payload.warnings[0]?.kind).toBe('number-mismatch');
  expect(got.audio).not.toBeNull();
  expect(texts.at(-1)).toBe(
    'Careful: the next translation may have a wrong number or name. The price is 215 euros.',
  );
});

test('standard listener: a held translation is synthesized without the spoken warning', async () => {
  const { synth, texts } = recordingSynth();
  const wrong: Translator = {
    async translate() {
      return { translation: 'The price is 215 euros.', names: [], sensitive: false };
    },
  };
  const { a, b } = await startCustomRoom({ translator: wrong, synthesizer: synth });
  say(a, 'h2', 'السعر ميتين وخمسين يورو');
  await b.next('peer-translation');
  expect(texts.at(-1)).toBe('The price is 215 euros.');
});

test('tone carry-over: off by default, and a speaker who turns it on gets prosody', async () => {
  const tones: unknown[] = [];
  const synth: SpeechSynthesizer = {
    async synthesize(_text, _lang, _gender, tone) {
      tones.push(tone);
      return Buffer.from('mp3');
    },
  };
  const echo: Translator = {
    async translate(req) {
      return {
        translation: req.text === 'تعالى بسرعة' ? 'Come quickly' : 'Hi',
        names: [],
        sensitive: false,
      };
    },
  };
  const { a, b } = await startCustomRoom({
    translator: echo,
    synthesizer: synth,
    a: { carryTone: true },
  });
  tones.length = 0; // disclosures
  say(a, 'tone1', 'تعالى بسرعة');
  expect((await b.next('peer-translation')).payload.tone).toBe('urgent');
  say(b, 'tone2', 'Hi');
  expect((await a.next('peer-translation')).payload.tone).toBeUndefined();
  expect(tones).toEqual(['urgent', undefined]);
});

test('appointment mode: warning in the disclosure, every translation marked sensitive', async () => {
  const app = await buildApp({}, { config, synthesizer: new MockSynthesizer() });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  a.send({
    type: 'join',
    roomId: 'appt1',
    clientId: 'client-a-123',
    participant: { language: 'fr-FR', gender: 'female', formality: 'vous', mode: 'appointment' },
  });
  await a.next('joined');
  b.send({
    type: 'join',
    roomId: 'appt1',
    clientId: 'client-b-123',
    participant: { language: 'ar-EG', gender: 'male', formality: 'vous' },
  });
  expect((await a.next('disclosure')).text).toContain('rendez-vous médical');
  expect((await b.next('disclosure')).text).toContain('موعد طبي');
  a.send({ type: 'consent', accepted: true });
  b.send({ type: 'consent', accepted: true });
  await a.next('peer-consent');
  await b.next('peer-consent');
  say(b, 'ap1', 'أنا كويس');
  expect((await a.next('peer-translation')).payload.sensitive).toBe(true);
});

test('standard mode: an everyday sentence is not marked sensitive', async () => {
  const { a, b } = await startCustomRoom({});
  say(b, 'st1', 'Hello');
  expect((await a.next('peer-translation')).payload.sensitive).toBe(false);
});

test('a human-interpreter request reaches both people with the configured contact', async () => {
  const app = await buildApp(
    {},
    {
      config: { ...config, humanInterpreterContact: '+33 1 23 45 67 89' },
      synthesizer: new MockSynthesizer(),
    },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  for (const [c, id, language] of [
    [a, 'client-a-123', 'fr-FR'],
    [b, 'client-b-123', 'ar-EG'],
  ] as const) {
    c.send({
      type: 'join',
      roomId: 'interp1',
      clientId: id,
      participant: { language, gender: 'male', formality: 'vous', mode: 'appointment' },
    });
    await c.next('joined');
  }
  a.send({ type: 'interpreter-request' });
  expect(await a.next('interpreter-requested')).toMatchObject({
    byMe: true,
    contact: '+33 1 23 45 67 89',
  });
  expect(await b.next('interpreter-requested')).toMatchObject({ byMe: false });
});

test('customer-service mode tells the translator who is the agent', async () => {
  const roles: unknown[] = [];
  const recording: Translator = {
    async translate(req) {
      roles.push(req.serviceRole);
      return { translation: 'ok', names: [], sensitive: false };
    },
  };
  const { a, b } = await startCustomRoom({
    translator: recording,
    a: { mode: 'customer-service', role: 'customer' },
    b: { language: 'fr-FR', mode: 'customer-service', role: 'agent' },
  });
  say(b, 'cs1', 'Bonjour, comment puis-je vous aider ?');
  await a.next('peer-translation');
  say(a, 'cs2', 'عايز أرجع الطلب');
  await b.next('peer-translation');
  expect(roles).toEqual(['agent', 'customer']);
});

test('a standard call sends no customer-service role', async () => {
  const roles: unknown[] = [];
  const recording: Translator = {
    async translate(req) {
      roles.push(req.serviceRole);
      return { translation: 'ok', names: [], sensitive: false };
    },
  };
  const { a, b } = await startCustomRoom({ translator: recording });
  say(a, 'n1', 'أهلا');
  await b.next('peer-translation');
  expect(roles).toEqual([undefined]);
});

test('approved translations carry key facts; held ones do not', async () => {
  const fixed: Translator = {
    async translate(req) {
      return {
        translation: req.text.includes('ميتين') ? 'It costs 250 euros.' : 'It costs 215 euros.',
        names: [],
        sensitive: false,
      };
    },
  };
  const { a, b } = await startCustomRoom({ translator: fixed });
  say(a, 'f1', 'بميتين وخمسين يورو');
  expect((await b.next('peer-translation')).payload.facts).toEqual([
    { kind: 'number', original: null, translated: '250 euros' },
  ]);
  say(a, 'f2', 'بمية وخمسة وعشرين يورو');
  expect((await b.next('peer-translation')).payload.facts).toBeUndefined();
});

test('POST /api/translate translates one sentence with the reviewer (face-to-face mode)', async () => {
  const fixed: Translator = {
    async translate(req) {
      return {
        translation: req.text.includes('ميتين') ? 'It is 250 euros.' : 'It is 215 euros.',
        names: [],
        sensitive: false,
      };
    },
  };
  const app = await buildApp(
    {},
    { config, translator: fixed, synthesizer: recordingSynth().synth },
  );
  const body = {
    text: 'بميتين وخمسين يورو',
    source: 'ar-EG',
    target: 'en-US',
    speakerGender: 'male',
    listenerGender: 'female',
  };
  const ok = await app.inject({ method: 'POST', url: '/api/translate', payload: body });
  expect(ok.statusCode).toBe(200);
  expect(ok.json()).toMatchObject({
    translation: 'It is 250 euros.',
    warnings: [],
    facts: [{ kind: 'number', translated: '250 euros' }],
    audio: Buffer.from('mp3').toString('base64'),
  });

  const held = await app.inject({
    method: 'POST',
    url: '/api/translate',
    payload: { ...body, text: 'بمية وخمسة وعشرين يورو', speak: false },
  });
  expect(held.json()).toMatchObject({ audio: null, facts: [] });
  expect(held.json().warnings[0].kind).toBe('number-mismatch');

  const bad = await app.inject({
    method: 'POST',
    url: '/api/translate',
    payload: { ...body, source: 'en-US', target: 'fr-FR' },
  });
  expect(bad.statusCode).toBe(400);
  await app.close();
});

test('POST /api/voice-message: audio in, transcript + translation + voice out, nothing kept', async () => {
  const seen: { bytes: number; mime: string; lang: string }[] = [];
  const app = await buildApp(
    {},
    {
      config,
      synthesizer: recordingSynth().synth,
      transcriber: {
        async transcribe(audio, mime, lang) {
          seen.push({ bytes: audio.length, mime, lang });
          return 'أنا جاي الساعة تلاتة';
        },
      },
    },
  );
  const res = await app.inject({
    method: 'POST',
    url: '/api/voice-message?source=ar-EG&target=fr-FR&speakerGender=male&listenerGender=female',
    headers: { 'content-type': 'audio/ogg' },
    payload: Buffer.alloc(2000, 1),
  });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toMatchObject({
    transcript: 'أنا جاي الساعة تلاتة',
    translation: '[fr-FR] أنا جاي الساعة تلاتة',
    audio: Buffer.from('mp3').toString('base64'),
  });
  expect(seen).toEqual([{ bytes: 2000, mime: 'audio/ogg', lang: 'ar-EG' }]);

  const unsupported = await app.inject({
    method: 'POST',
    url: '/api/voice-message?source=en-US&target=fr-FR&speakerGender=male&listenerGender=female',
    headers: { 'content-type': 'audio/webm' },
    payload: Buffer.alloc(2000, 1),
  });
  expect(unsupported.statusCode).toBe(400);

  const empty = await app.inject({
    method: 'POST',
    url: '/api/voice-message?source=ar-EG&target=en-US&speakerGender=male&listenerGender=male',
    headers: { 'content-type': 'audio/webm' },
    payload: Buffer.alloc(10),
  });
  expect(empty.statusCode).toBe(400);
  await app.close();
});

test('summary: nothing kept without consent; with both, each gets one in their language', async () => {
  const { a, b } = await startCustomRoom({ b: { language: 'fr-FR' } });
  say(a, 'before', 'كلام قبل الموافقة');
  await b.next('peer-translation');

  a.send({ type: 'summary-consent', accepted: true });
  expect((await a.next('summary-state')).state).toBe('asked-by-me');
  expect((await b.next('summary-state')).state).toBe('asked-by-peer');
  // Asking for it before the other person agrees is refused.
  a.send({ type: 'summary-make' });
  expect((await a.next('error')).message).toContain('both people');

  b.send({ type: 'summary-consent', accepted: true });
  expect((await a.next('summary-state')).state).toBe('on');
  expect((await b.next('summary-state')).state).toBe('on');

  say(a, 's1', 'الموعد يوم الخميس الساعة 3');
  await b.next('peer-translation');
  say(b, 's2', "D'accord, à jeudi");
  await a.next('peer-translation');

  b.send({ type: 'summary-make' });
  const forA = (await a.next('call-summary')).text!;
  const forB = (await b.next('call-summary')).text!;
  expect(forA).toContain('[ar-EG summary]');
  expect(forB).toContain('[fr-FR summary]');
  expect(forA).toContain('الموعد يوم الخميس الساعة 3');
  expect(forA).toContain("D'accord, à jeudi");
  expect(forA).not.toContain('قبل الموافقة'); // said before consent: never kept
});

test('summary: asking before anything was said tells both why', async () => {
  const { a, b } = await startCustomRoom({});
  a.send({ type: 'summary-consent', accepted: true });
  await a.next('summary-state');
  await b.next('summary-state');
  b.send({ type: 'summary-consent', accepted: true });
  await a.next('summary-state');
  await b.next('summary-state');
  a.send({ type: 'summary-make' });
  expect(await a.next('call-summary')).toMatchObject({ text: null, reason: 'empty' });
  expect(await b.next('call-summary')).toMatchObject({ text: null, reason: 'empty' });
});

test('summary: a "no" tells the asker and keeps nothing', async () => {
  const { a, b } = await startCustomRoom({});
  a.send({ type: 'summary-consent', accepted: true });
  await a.next('summary-state');
  await b.next('summary-state');
  b.send({ type: 'summary-consent', accepted: false });
  expect((await a.next('summary-state')).state).toBe('declined');
  expect((await b.next('summary-state')).state).toBe('off');
  say(a, 'x1', 'سر');
  await b.next('peer-translation');
  a.send({ type: 'summary-make' });
  expect((await a.next('error')).message).toContain('both people');
});

test('privacy: GET /api/privacy shows counts only, DELETE /api/feedback removes a call', async () => {
  const { app, a, b } = await startCustomRoom({});
  say(a, 'p1', 'سر خاص جدا');
  await b.next('peer-translation');
  const live = await app.inject({ method: 'GET', url: '/api/privacy?room=custom1' });
  expect(live.json()).toMatchObject({
    callOpen: true,
    peopleConnected: 2,
    contextSentences: 1,
    summaryOn: false,
    summarySentences: 0,
    feedbackEntries: 0,
  });
  expect(live.body).not.toContain('سر'); // never the content

  const fb = {
    roomId: 'custom1',
    rating: 5,
    issues: [],
    comment: 'great',
    language: 'ar-EG',
    peerLanguage: 'en-US',
    durationSec: 10,
    translations: 1,
  };
  const { deleteKey } = (
    await app.inject({ method: 'POST', url: '/api/feedback', payload: fb })
  ).json();
  await app.inject({ method: 'POST', url: '/api/feedback', payload: { ...fb, roomId: 'other1' } });
  expect(
    (await app.inject({ method: 'GET', url: '/api/privacy?room=custom1' })).json(),
  ).toMatchObject({
    feedbackEntries: 1,
  });
  // Knowing the room code is not enough.
  const byRoom = await app.inject({ method: 'DELETE', url: '/api/feedback?room=custom1' });
  expect(byRoom.statusCode).toBe(401);
  const del = await app.inject({
    method: 'DELETE',
    url: '/api/feedback',
    headers: { 'x-feedback-key': deleteKey },
  });
  expect(del.json()).toEqual({ removed: 1 });
  const left = (await app.inject({ method: 'GET', url: '/api/feedback' })).json();
  expect(left.summary.responses).toBe(1); // the other call's feedback stays

  a.send({ type: 'leave' });
  b.send({ type: 'leave' });
  await new Promise((r) => setTimeout(r, 50));
  expect(
    (await app.inject({ method: 'GET', url: '/api/privacy?room=custom1' })).json(),
  ).toMatchObject({
    callOpen: false,
    contextSentences: 0,
  });
  expect((await app.inject({ method: 'GET', url: '/api/privacy?room=bad!' })).statusCode).toBe(400);
});

test('feedback: anyone sees the totals, only the admin token shows the entries', async () => {
  const entry = {
    roomId: 'secretroom',
    rating: 2,
    issues: [],
    comment: 'private words',
    language: 'ar-EG',
    peerLanguage: null,
    durationSec: 5,
    translations: 1,
  };
  const read = async (adminToken: string | null, authorization?: string) => {
    const app = await buildApp({}, { config: { ...config, adminToken } });
    await app.inject({ method: 'POST', url: '/api/feedback', payload: entry });
    const res = await app.inject({
      url: '/api/feedback',
      headers: authorization ? { authorization } : {},
    });
    await app.close();
    return res;
  };
  const open = await read('owner-token');
  expect(open.json().summary.responses).toBe(1);
  expect(open.body).not.toContain('private words');
  expect(open.body).not.toContain('secretroom');
  expect((await read('owner-token', 'Bearer guess')).statusCode).toBe(401);
  // No token configured: nobody is the admin.
  expect((await read(null, 'Bearer null')).statusCode).toBe(401);
  expect((await read('owner-token', 'Bearer owner-token')).json().responses).toHaveLength(1);
});

const sentence = {
  text: 'Hello',
  source: 'en-US',
  target: 'ar-EG',
  speakerGender: 'male',
  listenerGender: 'male',
};
const post = (visitor: string) =>
  ({
    method: 'POST',
    url: '/api/translate',
    payload: sentence,
    headers: { 'x-real-ip': visitor },
  }) as const;

test('one visitor over the limit is refused before any paid call; others still work', async () => {
  let paid = 0;
  const translator: Translator = {
    async translate() {
      paid++;
      return { translation: 'أهلا', names: [], sensitive: false };
    },
  };
  const app = await buildApp(
    {},
    {
      config: { ...config, clientIpHeader: 'x-real-ip' },
      translator,
      synthesizer: new MockSynthesizer(),
      limits: { translate: { perMinute: 2, visitorPerDay: 1000, totalPerDay: 1000 } },
    },
  );
  expect((await app.inject(post('1.1.1.1'))).statusCode).toBe(200);
  expect((await app.inject(post('1.1.1.1'))).statusCode).toBe(200);
  const refused = await app.inject(post('1.1.1.1'));
  expect(refused.statusCode).toBe(429);
  expect(Number(refused.headers['retry-after'])).toBeGreaterThan(0);
  expect(paid).toBe(2);
  expect((await app.inject(post('2.2.2.2'))).statusCode).toBe(200);
  await app.close();
});

test('the shared daily budget stops everyone, whatever address they use', async () => {
  const app = await buildApp(
    {},
    {
      config: { ...config, clientIpHeader: 'x-real-ip' },
      limits: { translate: { perMinute: 60, visitorPerDay: 1000, totalPerDay: 100 } },
    },
  );
  expect((await app.inject(post('1.1.1.1'))).statusCode).toBe(200);
  expect((await app.inject(post('2.2.2.2'))).statusCode).toBe(200);
  const refused = await app.inject(post('3.3.3.3'));
  expect(refused.statusCode).toBe(429);
  expect(refused.json().error).toContain('tomorrow');
  await app.close();
});

test('a made-up address header does not reset the limit on an unknown host', async () => {
  const app = await buildApp(
    {},
    {
      config,
      limits: { translate: { perMinute: 1, visitorPerDay: 1000, totalPerDay: 1000 } },
    },
  );
  expect((await app.inject(post('1.1.1.1'))).statusCode).toBe(200);
  expect((await app.inject(post('2.2.2.2'))).statusCode).toBe(429);
  await app.close();
});

test('speech tokens are refused over the limit, before asking Azure', async () => {
  const app = await buildApp(
    {},
    {
      config: { ...config, mockAi: false, azureSpeechKey: 'k', azureSpeechRegion: 'r' },
      translator: { translate: async () => ({ translation: '', names: [], sensitive: false }) },
      synthesizer: new MockSynthesizer(),
      limits: { speechToken: { perMinute: 5, visitorPerDay: 5, totalPerDay: 0 } },
    },
  );
  expect((await app.inject('/api/speech-token')).statusCode).toBe(429);
  await app.close();
});

test('a call over the limit tells the speaker and translates nothing', async () => {
  const seen: string[] = [];
  const app = await buildApp(
    {},
    {
      config,
      translator: {
        async translate(req) {
          seen.push(req.text);
          return { translation: 'ok', names: [], sensitive: false };
        },
      },
      synthesizer: new MockSynthesizer(),
      limits: { translate: { perMinute: 1, visitorPerDay: 1000, totalPerDay: 1000 } },
    },
  );
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const a = new Client(`ws://127.0.0.1:${port}/ws`);
  const b = new Client(`ws://127.0.0.1:${port}/ws`);
  close = async () => {
    a.ws.close();
    b.ws.close();
    await app.close();
  };
  await Promise.all([a.open(), b.open()]);
  for (const [c, clientId, language] of [
    [a, 'client-a-123', 'ar-EG'],
    [b, 'client-b-123', 'en-US'],
  ] as const) {
    c.send({
      type: 'join',
      roomId: 'limited1',
      clientId,
      participant: { language, gender: 'male', formality: 'vous' },
    });
    await c.next('joined');
  }
  a.send({ type: 'consent', accepted: true });
  b.send({ type: 'consent', accepted: true });
  await a.next('peer-consent');
  await b.next('peer-consent');
  say(a, 'l1', 'one');
  await b.next('peer-translation');
  say(a, 'l2', 'two');
  expect((await a.next('error')).message).toContain('wait a minute');
  expect(seen).toEqual(['one']);
});

test('the spoken disclosure is synthesized once per language and voice, not per call', async () => {
  const { synth, texts } = recordingSynth();
  const { a, b, port } = await startCustomRoom({ synthesizer: synth });
  const before = texts.length;
  a.send({ type: 'leave' });
  await b.next('peer-left');
  const c = new Client(`ws://127.0.0.1:${port}/ws`);
  await c.open();
  c.send({
    type: 'join',
    roomId: 'custom1',
    clientId: 'client-c-123',
    participant: { language: 'ar-EG', gender: 'male', formality: 'vous' },
  });
  expect((await c.next('disclosure')).audio).not.toBeNull();
  expect(texts.length).toBe(before);
  c.ws.close();
});
