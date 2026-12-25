// End-to-end smoke test against a RUNNING server (local or deployed).
// Drives the real HTTP API and the /ws call protocol the way two phones do.
//
//   npm run smoke -w server                           (http://localhost:3001)
//   npm run smoke -w server -- https://your-app.example.com
//   npm run smoke -w server -- http://localhost:3001 --grace   (also waits 31 s for a dropped phone)
//
// Works in mock mode and with real keys. Leaves one feedback entry per run
// under a random smoke-* room, and deletes it again at the end.

const args = process.argv.slice(2);
const BASE = (args.find((a) => /^https?:\/\//.test(a)) ?? 'http://localhost:3001').replace(
  /\/+$/,
  '',
);
const WS_URL = BASE.replace(/^http/, 'ws') + '/ws';
const WITH_GRACE = args.includes('--grace');

type Lang = 'ar-EG' | 'en-US' | 'fr-FR';
type Msg = { type: string; [k: string]: unknown };

let passed = 0;
const failures: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  FAIL ${name}\n       ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: unknown, why: string): asserts cond {
  if (!cond) throw new Error(why);
}

const rid = (p = 'smoke') => `${p}-${Math.random().toString(36).slice(2, 10)}`;

async function http(
  method: string,
  path: string,
  body?: unknown,
  extra: Record<string, string> = {},
) {
  const res = await fetch(BASE + path, {
    method,
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, json: json as Record<string, unknown>, text, headers: res.headers };
}

/** One phone: a WebSocket with a queue of received messages. */
class Phone {
  ws: WebSocket;
  inbox: Msg[] = [];
  waiters: { pred: (m: Msg) => boolean; resolve: (m: Msg) => void }[] = [];
  clientId: string;
  constructor(clientId = rid('client')) {
    this.clientId = clientId;
    this.ws = new WebSocket(WS_URL);
    this.ws.addEventListener('message', (ev) => {
      const m = JSON.parse(String(ev.data)) as Msg;
      const i = this.waiters.findIndex((w) => w.pred(m));
      if (i >= 0) this.waiters.splice(i, 1)[0]!.resolve(m);
      else this.inbox.push(m);
    });
  }
  open() {
    return new Promise<void>((res, rej) => {
      if (this.ws.readyState === WebSocket.OPEN) return res();
      this.ws.addEventListener('open', () => res(), { once: true });
      this.ws.addEventListener('error', () => rej(new Error(`cannot open ${WS_URL}`)), {
        once: true,
      });
    });
  }
  send(m: Msg) {
    this.ws.send(JSON.stringify(m));
  }
  wait(type: string, ms = 15_000, extra: (m: Msg) => boolean = () => true): Promise<Msg> {
    const pred = (m: Msg) => m.type === type && extra(m);
    const i = this.inbox.findIndex(pred);
    if (i >= 0) return Promise.resolve(this.inbox.splice(i, 1)[0]!);
    return new Promise((resolve, reject) => {
      const w = { pred, resolve };
      this.waiters.push(w);
      setTimeout(() => {
        const k = this.waiters.indexOf(w);
        if (k >= 0) {
          this.waiters.splice(k, 1);
          reject(new Error(`no "${type}" within ${ms} ms (got: ${this.types()})`));
        }
      }, ms);
    });
  }
  /** Resolves true if no message of this type arrives within ms. */
  async none(type: string, ms = 800) {
    try {
      await this.wait(type, ms);
      return false;
    } catch {
      return true;
    }
  }
  types() {
    return this.inbox.map((m) => m.type).join(', ') || 'nothing';
  }
  join(roomId: string, language: Lang, extra: Record<string, unknown> = {}) {
    this.send({
      type: 'join',
      roomId,
      clientId: this.clientId,
      participant: { language, gender: 'male', formality: 'vous', ...extra },
    });
  }
  close() {
    this.ws.close();
  }
}

/** Two phones in one room, both consented. */
async function call(a: Lang, b: Lang, extraA = {}, extraB = {}) {
  const room = rid();
  const pa = new Phone();
  const pb = new Phone();
  await Promise.all([pa.open(), pb.open()]);
  pa.join(room, a, extraA);
  await pa.wait('joined');
  pb.join(room, b, extraB);
  await pb.wait('joined');
  await pa.wait('peer-joined');
  await Promise.all([pa.wait('disclosure'), pb.wait('disclosure')]);
  pa.send({ type: 'consent', accepted: true });
  pb.send({ type: 'consent', accepted: true });
  await Promise.all([pa.wait('peer-consent'), pb.wait('peer-consent')]);
  return { room, pa, pb };
}

async function clockOffset(p: Phone) {
  const t = Date.now();
  p.send({ type: 'ping', clientTime: t });
  const pong = await p.wait('pong');
  return (pong.serverTime as number) - (t + Date.now()) / 2;
}

const SENTENCES: Record<Lang, string> = {
  'ar-EG': 'أنا عايز أحجز ترابيزة لاتنين الساعة ٨ بالليل',
  'en-US': 'My flight number is MS 985 and it lands at 7:40 PM.',
  'fr-FR': 'Le rendez-vous est au 12 rue de la Paix, à 15 h 30.',
};

async function main() {
  console.log(`Smoke test against ${BASE}\n`);

  console.log('HTTP');
  let mock = true;
  await check('GET /health is ok', async () => {
    const r = await http('GET', '/health');
    assert(r.status === 200 && r.json?.status === 'ok', `got ${r.status} ${r.text}`);
  });
  await check('GET /api/config has no secrets', async () => {
    const r = await http('GET', '/api/config');
    assert(r.status === 200, `status ${r.status}`);
    mock = r.json.mockAi === true;
    assert(!/key|secret|token/i.test(Object.keys(r.json).join()), `config keys: ${r.text}`);
    console.log(`       (server is in ${mock ? 'MOCK' : 'LIVE'} mode)`);
  });
  await check('GET /api/speech-token: token in live mode, 503 in mock mode', async () => {
    const r = await http('GET', '/api/speech-token');
    if (mock) assert(r.status === 503, `expected 503, got ${r.status}`);
    else
      assert(
        r.status === 200 && typeof r.json.token === 'string' && r.json.region,
        `got ${r.status} ${r.text.slice(0, 120)}`,
      );
  });
  await check('GET /api/ice-servers returns at least one server', async () => {
    const r = await http('GET', '/api/ice-servers');
    const list = r.json.iceServers as unknown[];
    assert(r.status === 200 && Array.isArray(list) && list.length > 0, r.text);
    const turn = JSON.stringify(list).includes('turn:');
    console.log(
      `       (${turn ? 'TURN relay configured' : 'STUN only: no TURN for mobile data'})`,
    );
  });
  await check('GET /api/rooms/:id rejects bad ids and is empty for new rooms', async () => {
    assert((await http('GET', '/api/rooms/a')).status === 400, 'short id accepted');
    const r = await http('GET', `/api/rooms/${rid()}`);
    assert(r.status === 200 && r.json.language === null, r.text);
  });
  await check('GET / serves the app page, unknown pages fall back to it', async () => {
    const r = await http('GET', '/');
    assert(r.status === 200 && r.text.includes('<div id="root">'), `got ${r.status}`);
    const r2 = await http('GET', '/some/deep/link');
    assert(r2.status === 200 && r2.text.includes('<div id="root">'), `got ${r2.status}`);
    assert((await http('GET', '/api/missing')).status === 404, '/api/missing is not 404');
  });

  console.log('\nFace-to-face translation (POST /api/translate), all 4 directions');
  const dirs: [Lang, Lang][] = [
    ['ar-EG', 'en-US'],
    ['en-US', 'ar-EG'],
    ['ar-EG', 'fr-FR'],
    ['fr-FR', 'ar-EG'],
  ];
  for (const [s, t] of dirs) {
    await check(`${s} -> ${t}`, async () => {
      const r = await http('POST', '/api/translate', {
        text: SENTENCES[s],
        source: s,
        target: t,
        speakerGender: 'female',
        listenerGender: 'male',
        formality: 'vous',
      });
      assert(r.status === 200, `status ${r.status} ${r.text.slice(0, 200)}`);
      assert(typeof r.json.translation === 'string' && r.json.translation, 'no translation');
      assert(Array.isArray(r.json.warnings), 'no warnings array');
      if (!mock) assert(typeof r.json.audio === 'string', 'no audio in live mode');
      const tm = r.json.timings as { translateMs: number; ttsMs: number };
      console.log(
        `       "${String(r.json.translation).slice(0, 70)}"  (translate ${tm.translateMs} ms, tts ${tm.ttsMs} ms, warnings ${(r.json.warnings as unknown[]).length})`,
      );
    });
  }
  await check('rejects a bad request (same language, empty text)', async () => {
    const bad = await http('POST', '/api/translate', { text: '', source: 'xx', target: 'en-US' });
    assert(bad.status === 400, `got ${bad.status}`);
  });
  await check('POST /api/voice-message: 503 without Whisper, 400 for empty audio', async () => {
    const res = await fetch(
      `${BASE}/api/voice-message?source=ar-EG&target=en-US&speakerGender=male&listenerGender=male`,
      { method: 'POST', headers: { 'content-type': 'audio/ogg' }, body: new Uint8Array(10) },
    );
    assert([400, 503].includes(res.status), `got ${res.status}`);
  });

  console.log('\nLive call over /ws, all 4 directions');
  for (const [s, t] of dirs) {
    await check(`call ${s} speaks, ${t} hears`, async () => {
      const { pa, pb } = await call(s, t);
      const off = await clockOffset(pa);
      const id = rid('utt');
      const now = Date.now() + off;
      pa.send({
        type: 'utterance',
        id,
        text: SENTENCES[s],
        alternatives: [],
        confidence: 0.92,
        speechEndedAt: now - 300,
        recognizedAt: now,
      });
      const own = await pa.wait('own-translation', 20_000);
      const peer = await pb.wait('peer-translation', 20_000);
      const payload = peer.payload as Record<string, unknown>;
      assert(payload.original === SENTENCES[s], 'original text changed');
      assert(payload.sourceLanguage === s && payload.targetLanguage === t, 'wrong languages');
      assert((own.payload as { id: string }).id === id, 'own-translation has another id');
      if (peer.streamed) await pb.wait('audio-chunk', 20_000, (m) => m.last === true);
      pb.send({ type: 'playback-started', id, at: Date.now() + off });
      console.log(`       "${String(payload.translation).slice(0, 70)}"`);
      pa.send({ type: 'leave' });
      await pb.wait('peer-left');
      pa.close();
      pb.close();
    });
  }
  await check('latency appears in /api/metrics', async () => {
    await new Promise((r) => setTimeout(r, 300));
    const r = await http('GET', '/api/metrics');
    const d = r.json.directions as { direction?: string }[];
    assert(Array.isArray(d) && d.length > 0, `no directions: ${r.text.slice(0, 200)}`);
    console.log(`       ${JSON.stringify(d).slice(0, 300)}`);
  });

  console.log('\nCall rules');
  await check('low ASR confidence asks the speaker to repeat', async () => {
    const { pa, pb } = await call('en-US', 'ar-EG');
    pa.send({
      type: 'utterance',
      id: 'low',
      text: 'mumble',
      alternatives: [],
      confidence: 0.1,
      speechEndedAt: Date.now(),
      recognizedAt: Date.now(),
    });
    await pa.wait('please-repeat');
    assert(await pb.none('peer-translation'), 'listener still got a translation');
    pa.close();
    pb.close();
  });
  await check('translation waits until both accepted', async () => {
    const room = rid();
    const pa = new Phone();
    const pb = new Phone();
    await Promise.all([pa.open(), pb.open()]);
    pa.join(room, 'ar-EG');
    await pa.wait('joined');
    pb.join(room, 'en-US');
    await pb.wait('joined');
    pa.send({
      type: 'utterance',
      id: 'early',
      text: 'hello',
      alternatives: [],
      confidence: null,
      speechEndedAt: Date.now(),
      recognizedAt: Date.now(),
    });
    const e = await pa.wait('error');
    assert(String(e.message).includes('accepted'), String(e.message));
    pa.close();
    pb.close();
  });
  await check('refusing consent ends the call for the other person', async () => {
    const room = rid();
    const pa = new Phone();
    const pb = new Phone();
    await Promise.all([pa.open(), pb.open()]);
    pa.join(room, 'ar-EG');
    await pa.wait('joined');
    pb.join(room, 'fr-FR');
    await pb.wait('joined');
    pb.send({ type: 'consent', accepted: false });
    const left = await pa.wait('peer-left');
    assert(left.reason === 'refused', `reason ${left.reason}`);
    pa.close();
    pb.close();
  });
  await check('same language / English-French pair is turned away', async () => {
    for (const [a, b] of [
      ['ar-EG', 'ar-EG'],
      ['en-US', 'fr-FR'],
    ] as [Lang, Lang][]) {
      const room = rid();
      const pa = new Phone();
      const pb = new Phone();
      await Promise.all([pa.open(), pb.open()]);
      pa.join(room, a);
      await pa.wait('joined');
      const r = await http('GET', `/api/rooms/${room}`);
      assert(r.json.language === a, `room shows ${r.json.language}`);
      pb.join(room, b);
      const clash = await pb.wait('language-clash');
      assert(clash.peerLanguage === a, 'wrong peerLanguage');
      pa.close();
      pb.close();
    }
  });
  await check('a third phone gets room-full', async () => {
    const { room, pa, pb } = await call('ar-EG', 'en-US');
    const pc = new Phone();
    await pc.open();
    pc.join(room, 'fr-FR');
    await pc.wait('room-full');
    [pa, pb, pc].forEach((p) => p.close());
  });
  await check('video signaling (offer, answer, ICE) is relayed to the other phone', async () => {
    const { pa, pb } = await call('ar-EG', 'en-US');
    pa.send({ type: 'offer', sdp: 'v=0 offer' });
    assert((await pb.wait('offer')).sdp === 'v=0 offer', 'offer changed');
    pb.send({ type: 'answer', sdp: 'v=0 answer' });
    assert((await pa.wait('answer')).sdp === 'v=0 answer', 'answer changed');
    pa.send({
      type: 'ice-candidate',
      candidate: { candidate: 'candidate:1', sdpMid: '0', sdpMLineIndex: 0 },
    });
    await pb.wait('ice-candidate');
    pa.close();
    pb.close();
  });
  await check('a phone that drops reconnects to its seat with consent kept', async () => {
    const { room, pa, pb } = await call('ar-EG', 'en-US');
    pa.close();
    await new Promise((r) => setTimeout(r, 300));
    const pa2 = new Phone(pa.clientId);
    await pa2.open();
    pa2.join(room, 'ar-EG');
    const j = await pa2.wait('joined');
    assert((j.peer as { language: string }).language === 'en-US', 'peer not kept');
    pa2.send({
      type: 'utterance',
      id: 'back',
      text: SENTENCES['ar-EG'],
      alternatives: [],
      confidence: 0.9,
      speechEndedAt: Date.now(),
      recognizedAt: Date.now(),
    });
    await pb.wait('peer-translation');
    assert(await pb.none('peer-left', 300), 'listener was told the caller left');
    pa2.close();
    pb.close();
  });
  await check('human interpreter request reaches both phones', async () => {
    const { pa, pb } = await call('fr-FR', 'ar-EG', { mode: 'appointment' });
    pa.send({ type: 'interpreter-request' });
    const [a, b] = await Promise.all([
      pa.wait('interpreter-requested'),
      pb.wait('interpreter-requested'),
    ]);
    assert(a.byMe === true && b.byMe === false, 'byMe flags wrong');
    pa.close();
    pb.close();
  });
  await check('ping/pong and bad messages', async () => {
    const p = new Phone();
    await p.open();
    await clockOffset(p);
    p.ws.send('not json');
    await p.wait('error');
    p.send({ type: 'consent', accepted: true });
    const e = await p.wait('error');
    assert(String(e.message).includes('Join'), String(e.message));
    p.close();
  });

  console.log('\nCall summary (needs both people to agree)');
  await check('summary is refused before both agree, then made in each language', async () => {
    const { pa, pb } = await call('ar-EG', 'fr-FR');
    pa.send({ type: 'summary-make' });
    await pa.wait('error');
    pa.send({ type: 'summary-consent', accepted: true });
    await pa.wait('summary-state', 5000, (m) => m.state === 'asked-by-me');
    await pb.wait('summary-state', 5000, (m) => m.state === 'asked-by-peer');
    pb.send({ type: 'summary-consent', accepted: true });
    await pa.wait('summary-state', 5000, (m) => m.state === 'on');
    pa.send({ type: 'summary-make' });
    const empty = await pa.wait('call-summary');
    assert(empty.reason === 'empty', `expected empty, got ${JSON.stringify(empty)}`);
    await pb.wait('call-summary');
    pa.send({
      type: 'utterance',
      id: 's1',
      text: SENTENCES['ar-EG'],
      alternatives: [],
      confidence: 0.9,
      speechEndedAt: Date.now(),
      recognizedAt: Date.now(),
    });
    await pb.wait('peer-translation');
    pa.send({ type: 'summary-make' });
    const [sa, sb] = await Promise.all([
      pa.wait('call-summary', 25_000),
      pb.wait('call-summary', 25_000),
    ]);
    assert(sa.text && sb.text, `summary missing: ${JSON.stringify([sa, sb]).slice(0, 200)}`);
    console.log(`       ${String(sb.text).replace(/\n/g, ' | ').slice(0, 120)}`);
    pb.send({ type: 'summary-consent', accepted: false });
    await pa.wait('summary-state', 5000, (m) => m.state === 'off');
    pa.close();
    pb.close();
  });

  console.log('\nFeedback and privacy');
  await check('feedback: save, count in privacy, delete', async () => {
    const room = rid();
    const bad = await http('POST', '/api/feedback', { roomId: room, rating: 9 });
    assert(bad.status === 400, `bad feedback got ${bad.status}`);
    const ok = await http('POST', '/api/feedback', {
      roomId: room,
      rating: 4,
      issues: ['delay'],
      comment: 'smoke test',
      language: 'ar-EG',
      peerLanguage: 'en-US',
      durationSec: 65,
      translations: 3,
    });
    assert(ok.status === 201, `got ${ok.status} ${ok.text}`);
    const pv = await http('GET', `/api/privacy?room=${room}`);
    assert(pv.json.feedbackEntries === 1 && pv.json.callOpen === false, pv.text);
    const all = await http('GET', '/api/feedback');
    assert(all.json.summary, 'no feedback summary');
    assert(!('responses' in all.json), 'feedback entries are public');
    const noKey = await http('DELETE', `/api/feedback?room=${room}`);
    assert(noKey.status === 401, `delete without the key got ${noKey.status}`);
    const del = await http('DELETE', '/api/feedback', undefined, {
      'x-feedback-key': String(ok.json.deleteKey),
    });
    assert(del.json.removed === 1, del.text);
    const pv2 = await http('GET', `/api/privacy?room=${room}`);
    assert(pv2.json.feedbackEntries === 0, 'feedback still counted after delete');
  });
  await check('privacy shows an open call while people are in it', async () => {
    const { room, pa, pb } = await call('en-US', 'ar-EG');
    const pv = await http('GET', `/api/privacy?room=${room}`);
    assert(pv.json.callOpen === true && pv.json.peopleConnected === 2, pv.text);
    pa.send({ type: 'leave' });
    pb.send({ type: 'leave' });
    await new Promise((r) => setTimeout(r, 300));
    const pv2 = await http('GET', `/api/privacy?room=${room}`);
    assert(pv2.json.callOpen === false, `room still open after both left: ${pv2.text}`);
    pa.close();
    pb.close();
  });

  if (WITH_GRACE) {
    console.log('\nDropped phone (waits 31 s)');
    await check('a phone that never comes back is reported after the grace period', async () => {
      const { pa, pb } = await call('ar-EG', 'en-US');
      pa.close();
      const left = await pb.wait('peer-left', 35_000);
      assert(left.reason === 'disconnected', `reason ${left.reason}`);
      pb.close();
    });
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length) {
    console.log('Failed:\n - ' + failures.join('\n - '));
    process.exit(1);
  }
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
