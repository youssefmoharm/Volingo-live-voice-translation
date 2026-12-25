import { createHash, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import {
  ClientMessageSchema,
  FeedbackSchema,
  isSupportedDirection,
  LanguageSchema,
  type ServerMessage,
} from '@volingo/shared';
import {
  fastify,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import type { Config } from './config.ts';
import { loadConfig } from './config.ts';
import {
  buildLimits,
  refusalMessage,
  translateUnits,
  UsageLimiter,
  visitorKey,
  type LimitName,
  type Limits,
} from './limits.ts';
import { AzureSynthesizer, issueSpeechToken } from './providers/azure.ts';
import { createTranslator } from './providers/select.ts';
import { warmConnections } from './providers/http.ts';
import { FALLBACK_ICE_SERVERS, fetchMeteredIceServers } from './providers/ice.ts';
import { GroqTranscriber } from './providers/groq-stt.ts';
import { MockSynthesizer, MockTranscriber, MockTranslator } from './providers/mock.ts';
import type { SpeechSynthesizer, Transcriber, Translator } from './providers/types.ts';
import { FeedbackLog } from './pipeline/feedback.ts';
import { LatencyLog } from './pipeline/metrics.ts';
import { MAX_MEMBERS, RoomRegistry, type Member, type Room } from './pipeline/room.ts';
import { z } from 'zod';
import { TranslateOnceSchema, translateOnce } from './pipeline/translate-once.ts';
import { TranslationPipeline } from './pipeline/translate-utterance.ts';

export interface AppDeps {
  config?: Config;
  translator?: Translator;
  synthesizer?: SpeechSynthesizer;
  transcriber?: Transcriber;
  /** How long a dropped phone keeps its seat before the peer is told it left. */
  rejoinGraceMs?: number;
  /** Overrides single usage limits, for tests. */
  limits?: Partial<Limits>;
}

const sha256 = (s: string) => createHash('sha256').update(s).digest();

// Builds the app without listening, so tests can call it with app.inject().
export async function buildApp(options: FastifyServerOptions = {}, deps: AppDeps = {}) {
  const config = deps.config ?? loadConfig();
  const app = fastify(options);
  // The largest real message is a video offer (up to 100,000 characters).
  await app.register(websocket, { options: { maxPayload: 256 * 1024 } });

  const translator =
    deps.translator ??
    (config.mockAi ? null : createTranslator(config)?.translator) ??
    new MockTranslator();
  const synthesizer =
    deps.synthesizer ??
    (config.mockAi || !config.azureSpeechRegion
      ? new MockSynthesizer()
      : new AzureSynthesizer(config.azureSpeechKey!, config.azureSpeechRegion));
  // Voice messages need a whole-file transcriber (Groq Whisper, same key).
  const transcriber: Transcriber | null =
    deps.transcriber ??
    (config.mockAi
      ? new MockTranscriber()
      : config.groqApiKey
        ? new GroqTranscriber(config.groqApiKey)
        : null);
  if (config.mockAi)
    app.log.warn('MOCK AI mode: translation and speech are fake (no API keys set).');

  const latency = new LatencyLog();
  const feedback = new FeedbackLog(config.feedbackFile, (err) =>
    app.log.error({ error: String(err) }, 'could not save feedback to file'),
  );
  const limiter = new UsageLimiter({ ...buildLimits(config.dailyBudgets), ...deps.limits });
  const visitorOf = (req: FastifyRequest) =>
    visitorKey(req.headers, req.socket.remoteAddress ?? 'unknown', config.clientIpHeader);

  /** Counts the request; when over a limit, answers 429 and returns false. */
  function allow(req: FastifyRequest, reply: FastifyReply, name: LimitName, units = 1): boolean {
    const d = limiter.take(name, visitorOf(req), units);
    if (d.ok) return true;
    app.log.warn({ event: 'limited', limit: name, reason: d.reason }, 'usage limit reached');
    void reply
      .code(429)
      .header('retry-after', String(d.retryAfterSec))
      .send({ error: refusalMessage(d) });
    return false;
  }

  function isAdmin(req: FastifyRequest): boolean {
    const given = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    return (
      !!config.adminToken && !!given && timingSafeEqual(sha256(given), sha256(config.adminToken))
    );
  }
  const rooms = new RoomRegistry();
  const pipeline = new TranslationPipeline({
    translator,
    synthesizer,
    latency,
    minAsrConfidence: config.minAsrConfidence,
    log: (obj, msg) => app.log.info(obj, msg),
  });
  const graceMs = deps.rejoinGraceMs ?? 30_000;

  // Keep the TLS connections to the AI providers open while anyone is in a
  // call, so a sentence never waits for a new handshake (saves ~100-300 ms
  // per provider call). Only real providers, never in mock mode or tests.
  const warmOrigins =
    config.mockAi || deps.translator || deps.synthesizer
      ? []
      : [
          config.groqApiKey ? 'https://api.groq.com' : null,
          config.geminiApiKey ? 'https://generativelanguage.googleapis.com' : null,
          config.azureSpeechRegion
            ? `https://${config.azureSpeechRegion}.tts.speech.microsoft.com`
            : null,
        ].filter((o): o is string => o !== null);
  const warm = () => {
    if (warmOrigins.length) void warmConnections(warmOrigins);
  };
  if (warmOrigins.length) {
    const timer = setInterval(() => {
      if (rooms.size > 0) warm();
    }, 25_000);
    timer.unref();
    app.addHook('onClose', async () => clearInterval(timer));
  }

  app.get('/health', async () => ({ status: 'ok' }));

  // What the client needs to know at start-up. No secrets.
  app.get('/api/config', async () => ({
    mockAi: config.mockAi,
    speechRegion: config.mockAi ? null : config.azureSpeechRegion,
  }));

  // Short-lived Azure Speech token for in-browser recognition.
  app.get('/api/speech-token', async (req, reply) => {
    if (config.mockAi || !config.azureSpeechKey || !config.azureSpeechRegion) {
      return reply.code(503).send({ error: 'Speech recognition is not configured (mock mode).' });
    }
    if (!allow(req, reply, 'speechToken')) return reply;
    reply.header('cache-control', 'no-store');
    try {
      const token = await issueSpeechToken(config.azureSpeechKey, config.azureSpeechRegion);
      return { token, region: config.azureSpeechRegion, silenceMs: config.speechSilenceMs };
    } catch (err) {
      app.log.error({ error: String(err) }, 'speech token failed');
      return reply.code(502).send({ error: 'Could not get a speech token.' });
    }
  });

  app.get('/api/ice-servers', async (req, reply) => {
    if (config.meteredDomain && config.meteredApiKey) {
      if (!allow(req, reply, 'ice')) return reply;
      try {
        return {
          iceServers: await fetchMeteredIceServers(config.meteredDomain, config.meteredApiKey),
        };
      } catch (err) {
        app.log.error({ error: String(err) }, 'TURN credentials failed; falling back to STUN only');
      }
    }
    return { iceServers: FALLBACK_ICE_SERVERS };
  });

  // The language of the person waiting in a room, so the invite screen can
  // pick a different one for the person joining. Nothing else is shared.
  app.get<{ Params: { id: string }; Querystring: { client?: string } }>(
    '/api/rooms/:id',
    async (req, reply) => {
      if (!/^[a-zA-Z0-9_-]{4,64}$/.test(req.params.id))
        return reply.code(400).send({ error: 'Invalid room id.' });
      if (!allow(req, reply, 'lookup')) return reply;
      const room = rooms.get(req.params.id);
      // The other person's language: a phone coming back must not be told its own.
      const host = room?.members.find((m) => m.clientId !== req.query.client);
      // Full for a newcomer, but not for a phone coming back to its own seat.
      const full =
        !!room &&
        room.members.length >= MAX_MEMBERS &&
        !room.members.some((m) => m.clientId === req.query.client);
      return { language: host?.participant.language ?? null, full };
    },
  );

  // Latency report (timings only, no call content).
  app.get('/api/metrics', async () => ({ directions: latency.report(), samples: latency.all() }));

  // Post-call feedback: a rating, issue tags and an optional comment.
  app.post('/api/feedback', async (req, reply) => {
    const parsed = FeedbackSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid feedback.' });
    if (!allow(req, reply, 'feedback')) return reply;
    const deleteKey = await feedback.add(parsed.data);
    app.log.info(
      { rating: parsed.data.rating, issues: parsed.data.issues },
      'call feedback received',
    );
    return reply.code(201).send({ ok: true, deleteKey });
  });

  // One sentence outside a call: face-to-face mode (one phone, two people).
  // Logs timings only, never the text.
  app.post('/api/translate', async (req, reply) => {
    const parsed = TranslateOnceSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid request.' });
    if (!allow(req, reply, 'translate', translateUnits(parsed.data.text, parsed.data.context)))
      return reply;
    warm();
    try {
      const out = await translateOnce(
        parsed.data,
        { translator, synthesizer },
        AbortSignal.timeout(10_000),
      );
      app.log.info(
        {
          event: 'translate-once',
          direction: `${parsed.data.source}->${parsed.data.target}`,
          ...out.timings,
        },
        'one-off translation',
      );
      return out;
    } catch (err) {
      app.log.error({ error: String(err) }, 'one-off translation failed');
      return reply.code(502).send({ error: 'Translation failed. Please try again.' });
    }
  });

  // Recorded voice message (e.g. a WhatsApp voice note): audio in, transcript,
  // translation and translated voice out. The audio is processed in memory
  // and never stored; logs hold sizes and timings only.
  const VoiceQuery = z.object({
    source: z.string(),
    target: z.string(),
    speakerGender: z.string(),
    listenerGender: z.string(),
    speak: z.enum(['0', '1']).default('1'),
  });
  app.addContentTypeParser(
    /^(audio\/.*|video\/webm|video\/mp4|application\/octet-stream)$/,
    { parseAs: 'buffer', bodyLimit: 15 * 1024 * 1024 },
    (_req, body, done) => done(null, body),
  );
  app.post('/api/voice-message', async (req, reply) => {
    if (!transcriber)
      return reply.code(503).send({ error: 'Voice messages need GROQ_API_KEY (Whisper).' });
    const q = VoiceQuery.safeParse(req.query);
    const audio = req.body;
    if (!q.success || !Buffer.isBuffer(audio) || audio.length < 100)
      return reply.code(400).send({ error: 'Send an audio file with source and target.' });
    // Checked before the paid transcription, not after it.
    const from = LanguageSchema.safeParse(q.data.source);
    const to = LanguageSchema.safeParse(q.data.target);
    if (!from.success || !to.success || !isSupportedDirection(from.data, to.data))
      return reply.code(400).send({ error: 'Invalid languages.' });
    if (!allow(req, reply, 'voiceMessage', Math.ceil(audio.length / (1024 * 1024)))) return reply;
    const mime = String(req.headers['content-type'] ?? 'audio/ogg');
    const t0 = Date.now();
    let transcript: string;
    try {
      transcript = await transcriber.transcribe(
        audio,
        mime,
        from.data,
        AbortSignal.timeout(30_000),
      );
    } catch (err) {
      app.log.error({ error: String(err) }, 'voice message transcription failed');
      return reply.code(502).send({ error: 'Could not transcribe this message.' });
    }
    if (!transcript) return reply.code(422).send({ error: 'No speech found in this message.' });
    const parsed = TranslateOnceSchema.safeParse({
      ...q.data,
      speak: q.data.speak === '1',
      text: transcript.slice(0, 2000),
    });
    if (!parsed.success) return reply.code(400).send({ error: 'Invalid languages.' });
    if (!allow(req, reply, 'translate', translateUnits(parsed.data.text, parsed.data.context)))
      return reply;
    try {
      const out = await translateOnce(
        parsed.data,
        { translator, synthesizer },
        AbortSignal.timeout(15_000),
      );
      app.log.info(
        {
          event: 'voice-message',
          bytes: audio.length,
          direction: `${parsed.data.source}->${parsed.data.target}`,
          transcribeMs: Date.now() - t0 - out.timings.translateMs - out.timings.ttsMs,
          ...out.timings,
        },
        'voice message translated',
      );
      return { transcript, ...out };
    } catch (err) {
      app.log.error({ error: String(err) }, 'voice message translation failed');
      return reply.code(502).send({ error: 'Translation failed. Please try again.' });
    }
  });

  // Privacy dashboard: what the server holds for one call right now. Counts
  // only, never the content itself.
  const RoomQuery = z.object({ room: z.string().regex(/^[a-zA-Z0-9_-]{4,64}$/) });
  app.get('/api/privacy', async (req, reply) => {
    const q = RoomQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: 'Invalid room.' });
    if (!allow(req, reply, 'lookup')) return reply;
    const r = rooms.get(q.data.room);
    return {
      room: q.data.room,
      callOpen: !!r,
      peopleConnected: r?.members.length ?? 0,
      contextSentences: r?.history.length ?? 0,
      summaryOn: r?.summaryOn ?? false,
      summarySentences: r?.transcript.length ?? 0,
      feedbackEntries: feedback.countForRoom(q.data.room),
      feedbackOnDisk: !!config.feedbackFile,
    };
  });

  // Only the phone that sent the feedback holds its key. It travels in a header,
  // because addresses end up in the request log.
  app.delete('/api/feedback', async (req, reply) => {
    const key = req.headers['x-feedback-key'];
    if (typeof key !== 'string' || !/^[\w-]{32}$/.test(key))
      return reply.code(401).send({ error: 'The key from sending this feedback is needed.' });
    if (!allow(req, reply, 'feedback')) return reply;
    const removed = await feedback.remove(key);
    app.log.info({ event: 'feedback-deleted', removed }, 'feedback deleted by user');
    return { removed };
  });

  // Anyone can see the totals. Comments and room codes are for the owner only.
  app.get('/api/feedback', async (req, reply) => {
    if (req.headers.authorization === undefined) return { summary: feedback.report() };
    if (!allow(req, reply, 'lookup')) return reply;
    if (!isAdmin(req)) return reply.code(401).send({ error: 'Wrong or missing admin token.' });
    return { summary: feedback.report(), responses: feedback.all() };
  });

  /** Tells each person where the consented summary stands. */
  function sendSummaryState(r: Room): void {
    for (const m of r.members) {
      const p = r.other(m);
      const state = r.summaryOn
        ? 'on'
        : m.summaryConsent === true && p?.summaryConsent == null
          ? 'asked-by-me'
          : p?.summaryConsent === true && m.summaryConsent == null
            ? 'asked-by-peer'
            : 'off';
      m.conn?.send({ type: 'summary-state', state });
    }
  }

  app.get('/ws', { websocket: true }, (socket, req) => {
    const visitor = visitorOf(req);
    let room: Room | null = null;
    let me: Member | null = null;

    const conn = {
      send(msg: ServerMessage) {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
      },
    };

    /** Like allow(), for a message on this socket: the person sees why nothing happened. */
    const allowed = (name: LimitName, units = 1): boolean => {
      const d = limiter.take(name, visitor, units);
      if (d.ok) return true;
      app.log.warn({ event: 'limited', limit: name, reason: d.reason }, 'usage limit reached');
      conn.send({ type: 'error', message: refusalMessage(d) });
      return false;
    };

    socket.on('message', (data) => {
      let parsed;
      try {
        parsed = ClientMessageSchema.safeParse(JSON.parse(data.toString()));
      } catch {
        parsed = null;
      }
      if (!parsed?.success) {
        conn.send({ type: 'error', message: 'Invalid message.' });
        return;
      }
      const msg = parsed.data;

      if (msg.type === 'ping') {
        conn.send({ type: 'pong', clientTime: msg.clientTime, serverTime: Date.now() });
        return;
      }

      if (msg.type === 'join') {
        if (me) return;
        if (!allowed('join')) return;
        const r = rooms.getOrCreate(msg.roomId);
        const existing = r.find(msg.clientId);
        if (existing) {
          // Same phone coming back after a network drop: take its seat back.
          if (existing.graceTimer) clearTimeout(existing.graceTimer);
          existing.graceTimer = null;
          existing.conn = conn;
          existing.participant = msg.participant;
          me = existing;
        } else {
          if (r.members.length >= MAX_MEMBERS) {
            conn.send({ type: 'room-full' });
            return;
          }
          // An Arabic <-> Arabic (or English <-> French) call would translate nothing.
          const host = r.members[0];
          if (host && !isSupportedDirection(msg.participant.language, host.participant.language)) {
            conn.send({ type: 'language-clash', peerLanguage: host.participant.language });
            return;
          }
          me = {
            clientId: msg.clientId,
            participant: msg.participant,
            conn,
            consent: null,
            deliveryChain: Promise.resolve(),
            graceTimer: null,
          };
          r.members.push(me);
        }
        room = r;
        warm(); // open provider connections before the first sentence
        const peer = r.other(me);
        conn.send({
          type: 'joined',
          roomId: r.id,
          peer: peer?.participant ?? null,
          ...(existing && r.liveSince !== null ? { liveForMs: Date.now() - r.liveSince } : {}),
        });
        if (peer) {
          peer.conn?.send({ type: 'peer-joined', peer: me.participant });
          // Both present for the first time: each hears the AI disclosure.
          if (me.consent === null) void pipeline.disclose(me, r);
          if (peer.consent === null) void pipeline.disclose(peer, r);
          if (me.consent !== null)
            conn.send({ type: 'peer-consent', accepted: peer.consent === true });
        }
        return;
      }

      if (!room || !me) {
        conn.send({ type: 'error', message: 'Join a room first.' });
        return;
      }
      const peer = room.other(me);

      switch (msg.type) {
        case 'offer':
        case 'answer':
        case 'ice-candidate':
          peer?.conn?.send(msg);
          return;
        case 'consent':
          me.consent = msg.accepted;
          if (room.bothConsented() && room.liveSince === null) room.liveSince = Date.now();
          peer?.conn?.send({ type: 'peer-consent', accepted: msg.accepted });
          if (!msg.accepted) {
            peer?.conn?.send({ type: 'peer-left', reason: 'refused' });
            rooms.remove(room, me);
            room = null;
            me = null;
          }
          return;
        case 'utterance':
          if (!peer || !room.bothConsented()) {
            conn.send({
              type: 'error',
              message: 'Translation starts once both people have joined and accepted.',
            });
            return;
          }
          if (!allowed('translate', translateUnits(msg.text, room.history))) return;
          void pipeline
            .handle(me, peer, msg, room)
            .catch((err) => app.log.error({ error: String(err) }, 'pipeline error'));
          return;
        case 'summary-consent': {
          if (msg.accepted) {
            me.summaryConsent = true;
            sendSummaryState(room);
            return;
          }
          // A "no" or "stop" from either person: forget everything kept so far.
          const peerHadAsked = peer?.summaryConsent === true && !room.summaryOn;
          for (const m of room.members) m.summaryConsent = null;
          room.transcript = [];
          if (peerHadAsked) peer?.conn?.send({ type: 'summary-state', state: 'declined' });
          else peer?.conn?.send({ type: 'summary-state', state: 'off' });
          conn.send({ type: 'summary-state', state: 'off' });
          return;
        }
        case 'summary-make': {
          if (!room.summaryOn) {
            conn.send({ type: 'error', message: 'A summary needs both people to agree first.' });
            return;
          }
          if (!allowed('summary')) return;
          const lines = [...room.transcript];
          const members = [...room.members];
          app.log.info({ event: 'summary', sentences: lines.length }, 'call summary requested');
          for (const m of members) {
            const language = m.participant.language;
            void (async () => {
              if (lines.length === 0) {
                m.conn?.send({
                  type: 'call-summary',
                  text: null,
                  error: 'Nothing was said yet.',
                  reason: 'empty',
                });
                return;
              }
              try {
                if (!translator.summarize) throw new Error('No summarizer');
                const text = await translator.summarize(
                  lines,
                  language,
                  AbortSignal.timeout(20_000),
                );
                m.conn?.send({ type: 'call-summary', text });
              } catch (err) {
                app.log.error({ error: String(err) }, 'summary failed');
                m.conn?.send({
                  type: 'call-summary',
                  text: null,
                  error: 'The summary could not be made. Please try again.',
                  reason: 'failed',
                });
              }
            })();
          }
          return;
        }
        case 'interpreter-request': {
          // Prototype: tells both people, with the configured service if any.
          // In the product this would page an on-call interpreter into the call.
          const contact = config.humanInterpreterContact;
          app.log.info(
            { event: 'interpreter-request', mode: room.mode },
            'human interpreter requested',
          );
          conn.send({ type: 'interpreter-requested', byMe: true, contact });
          peer?.conn?.send({ type: 'interpreter-requested', byMe: false, contact });
          return;
        }
        case 'playback-started':
          pipeline.playbackStarted(msg.id, msg.at);
          return;
        case 'leave':
          peer?.conn?.send({ type: 'peer-left', reason: 'left' });
          rooms.remove(room, me);
          room = null;
          me = null;
          return;
      }
    });

    socket.on('close', () => {
      if (!room || !me) return;
      const r = room;
      const m = me;
      if (m.conn !== conn) return; // Already replaced by a newer connection.
      m.conn = null;
      // Keep the seat for a while: phones drop off briefly on weak networks.
      m.graceTimer = setTimeout(() => {
        r.other(m)?.conn?.send({ type: 'peer-left', reason: 'disconnected' });
        rooms.remove(r, m);
      }, graceMs);
      m.graceTimer.unref();
    });
  });

  // In production the server also serves the built client, so one HTTPS link is enough.
  const dist = config.clientDist ? resolve(config.clientDist) : null;
  if (dist && existsSync(dist)) {
    await app.register(fastifyStatic, {
      root: dist,
      // Built files carry a content hash in their name, so they never change:
      // cache them for a year. Photos for a week. The page itself is always
      // rechecked so a new deploy is picked up straight away.
      cacheControl: false,
      setHeaders(reply, path) {
        const file = path.replace(/\\/g, '/');
        if (file.includes('/assets/'))
          reply.header('cache-control', 'public, max-age=31536000, immutable');
        else if (file.includes('/images/')) reply.header('cache-control', 'public, max-age=604800');
        else if (file.endsWith('.html')) reply.header('cache-control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) return reply.sendFile('index.html');
      return reply.code(404).send({ error: 'Not found' });
    });
  }

  return app;
}
