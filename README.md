<div align="center">

# VoLingo · Live Voice Translation

**Real-time translated video calls between two phones.**
Each person speaks their own language. The other person hears them translated, in a natural voice, in about 1.5 seconds.

Egyptian Arabic ⇄ American English · Egyptian Arabic ⇄ French

![Status](https://img.shields.io/badge/status-working%20prototype-2ea44f?style=flat-square)
![Node](https://img.shields.io/badge/node-%E2%89%A5%2022.18-339933?style=flat-square&logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=flat-square&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black)
![WebRTC](https://img.shields.io/badge/WebRTC-P2P-333333?style=flat-square&logo=webrtc&logoColor=white)
![Latency](https://img.shields.io/badge/median%20latency-1.2%E2%80%931.5%20s-blueviolet?style=flat-square)

[**Live app**](https://volingo-live-voice-translation-production-0bc335ed.up.railway.app/) ·
[**Android APK**](https://github.com/youssefmoharm/Volingo-live-voice-translation/releases/latest) ·
[Architecture](#3-architecture) ·
[Quick start](#7-quick-start-windows-powershell) ·
[Latency](#9-performance-and-latency) ·
[Test results](#10-translation-quality)

</div>

> [!IMPORTANT]
> This is a working prototype built as a practical assignment (deadline **8 December 2026**). It is **not** intended for emergency, medical or legal calls, and it does not replace a professional interpreter.

---

## Table of contents

1. [Overview](#1-overview)
2. [Features](#2-features)
3. [Architecture](#3-architecture)
4. [The internal translation reviewer](#4-the-internal-translation-reviewer)
5. [Audio and turn-taking](#5-audio-and-turn-taking)
6. [Technology stack](#6-technology-stack)
7. [Quick start (Windows PowerShell)](#7-quick-start-windows-powershell)
8. [Configuration](#8-configuration)
9. [Performance and latency](#9-performance-and-latency)
10. [Translation quality](#10-translation-quality)
11. [Testing](#11-testing)
12. [Deployment](#12-deployment)
13. [API reference](#13-api-reference)
14. [Project structure](#14-project-structure)
15. [Privacy and security](#15-privacy-and-security)
16. [Known limitations](#16-known-limitations)
17. [Roadmap](#17-roadmap)
18. [Deliverables](#18-deliverables)
19. [My role](#19-my-role)

---

## 1. Overview

Live call translation is starting to appear in mainstream products, but **spoken Egyptian Arabic** is rarely supported. Real Egyptian speech is not Modern Standard Arabic: it is full of colloquial expressions, sayings, and English or French words mixed into the same sentence.

VoLingo Live Voice Translation is a video call for two phones in which:

- each participant **chooses their own language** at the start of the call (Egyptian Arabic, English or French);
- every sentence is **recognised, translated, checked and spoken** in the other person's language;
- both people see **live captions** of the original and the translation;
- translations **into Arabic are in Egyptian Arabic**, not stiff MSA, with the right grammatical gender for the listener;
- **numbers, prices, times, names and addresses** are protected by an internal reviewer before anything is spoken.

### Supported directions

| # | From | To | Recognition | Voice |
|---|---|---|---|---|
| 1 | Egyptian Arabic (`ar-EG`) | American English (`en-US`) | Azure `ar-EG` | `en-US-Ava` / `en-US-Andrew` |
| 2 | American English (`en-US`) | Egyptian Arabic (`ar-EG`) | Azure `en-US` | `ar-EG-Salma` / `ar-EG-Shakir` |
| 3 | Egyptian Arabic (`ar-EG`) | French (`fr-FR`) | Azure `ar-EG` | `fr-FR-Denise` / `fr-FR-Henri` |
| 4 | French (`fr-FR`) | Egyptian Arabic (`ar-EG`) | Azure `fr-FR` | `ar-EG-Salma` / `ar-EG-Shakir` |

The voice follows the speaker's gender. French formality is configurable: the Egyptian polite form *hadretak* maps to *vous*, and each user can choose *tu* or *vous*.

---

## 2. Features

### Core call

| Feature | Details |
|---|---|
| Two-phone video call | WebRTC peer-to-peer audio and video, with a shareable call link. Runs in the mobile browser, or in the Android APK. |
| Works across networks | STUN for public address discovery, Metered TURN relay when a direct path fails (common on mobile data). Reconnection with a grace period. |
| Bidirectional translation | Speech recognition → LLM translation → internal reviewer → neural voice, in both directions at once. |
| Live captions | Chat-style bubbles with the original text and the translation. |
| Egyptian Arabic intelligence | Idioms by meaning, code-switching, exact numbers (spoken Egyptian numbers such as *miteen w khamseen* = 250), names and addresses kept untranslated, gender and *tu*/*vous*. |
| Internal reviewer | "Please repeat" on low confidence, holds playback on number or name mismatches, automatic-translation note on medical, legal and financial content. |
| Audio management | Echo cancellation, ducking of the original voice, ordered non-overlapping playback, echo gating, **Skip to talk**. |
| Consent first | Each person hears, in their own language, that the call is translated by AI, and can refuse (which ends the call). |
| Latency metrics | `GET /api/metrics` gives median and P90 per direction and per stage, with no call content. |
| Post-call feedback | 1 to 5 stars, issue tags and an optional comment. `GET /api/feedback` shows the totals; single entries need the owner's `ADMIN_TOKEN`. |

### Optional additions

Each addition is off by default or lives on its own screen, so a normal call, its latency and the reviewer are unchanged. Turn them on in the lobby under **More options**. A hands-on test guide is in [docs/additions.md](docs/additions.md).

| Addition | What it does |
|---|---|
| Personal glossary | Names and recurring terms are always rendered the way you chose. They are also sent to the recogniser as hints, and the reviewer holds a translation that breaks one. Stored on the phone only. |
| Text only / audio only | Text only (hearing loss): large captions, vibration, no voice. Audio only (low vision): large buttons, and a held translation is spoken with a warning in front of it. |
| Tone carry-over | Questions, surprise and urgency are detected by rules and passed to the voice as SSML prosody, with no extra model call. |
| Medical / admin mode | Spoken and written appointment warning, every line marked as automatic, and an **Interpreter** button (`HUMAN_INTERPRETER_CONTACT`). |
| Customer service mode | French agent with an Egyptian customer: polite register, quick replies for the agent, hand-over to a human. |
| Key facts card | Every checked number, price, time, phone number, name and address stays pinned for both people. |
| Face-to-face mode | One phone on the table with a split screen; the top half faces the other person (`/?mode=face`). |
| Voice messages | Record or upload a WhatsApp voice note and get a Whisper transcript, the translation and the translated voice. Audio is never stored (`/?mode=voice`). |
| Call summary | Only after **both** agree. Each person gets bullet points in their own language. Kept in memory until hang-up. |
| Privacy dashboard | Shows live what the server holds for the call (counts only), with delete buttons (`/?mode=privacy`). |

---

## 3. Architecture

The system is a **cascade** (speech → text → translation → speech) split into two independent paths:

1. **Media path.** Audio and video go directly from phone to phone over WebRTC. The server only relays signaling.
2. **Translation path.** Each phone recognises its own speaker's sentences and sends the **text** to the server, which translates, reviews, synthesises and streams the voice to the other phone.

Keeping them apart means a slow or failing AI provider never freezes the video, and each path can be measured and tuned on its own.

### System overview

```mermaid
flowchart LR
    subgraph A["📱 Phone A (browser or APK)"]
        UIA["React UI<br/>lobby · captions · consent"]
        ASRA["Azure Speech SDK<br/>recognition + end-of-speech"]
        PLA["Player<br/>queue · ducking · streamed MP3"]
    end

    subgraph B["📱 Phone B (browser or APK)"]
        UIB["React UI"]
        ASRB["Azure Speech SDK"]
        PLB["Player"]
    end

    subgraph S["☁️ Node.js server (Fastify)"]
        WS["/ws<br/>rooms · signaling · pipeline"]
        API["REST API<br/>/api/speech-token · /api/ice-servers<br/>/api/metrics · /api/feedback"]
        subgraph P["Translation pipeline (per sentence)"]
            MT["LLM translation<br/>Groq gpt-oss-120b<br/>→ gpt-oss-20b → Gemini"]
            REV["Internal reviewer<br/>numbers · names · confidence"]
            TTS["Azure neural TTS<br/>streamed"]
            MT --> REV --> TTS
        end
    end

    subgraph X["External services"]
        AZ["Azure Speech"]
        GQ["Groq / Gemini"]
        TURN["Metered TURN<br/>+ Google STUN"]
    end

    A <== "WebRTC audio + video (P2P or TURN relay)" ==> B
    ASRA -- "streams mic audio" --> AZ
    ASRA -- "final text + confidence + timestamp" --> WS
    WS --> MT
    TTS -- "captions + audio chunks" --> PLB
    API -- "10-min speech token, TURN credentials" --> A
    MT -.-> GQ
    TTS -.-> AZ
    A -.- TURN
    B -.- TURN
```

*Only the A → B direction is drawn; B → A is symmetrical. API keys never leave the server: the browser receives a 10-minute speech token and short-lived TURN credentials.*

### Life of one sentence

```mermaid
sequenceDiagram
    autonumber
    participant A as Phone A (speaker)
    participant AZ as Azure Speech
    participant S as Server
    participant LLM as Groq / Gemini
    participant B as Phone B (listener)

    A->>AZ: Mic audio (echo-cancelled stream)
    AZ-->>A: Final text, alternatives, confidence (after 400 ms pause)
    A->>S: utterance {text, confidence, speechEndedAt}
    alt confidence < 0.45
        S-->>A: "Please repeat" in A's language
    else confident
        S->>LLM: Sentence + last 6 sentences + recogniser alternatives
        LLM-->>S: JSON {translation, kept names, sensitive flag}
        S->>S: Internal reviewer (numbers, names, glossary)
        alt mismatch
            S-->>B: Caption + warning, playback held ("Play anyway")
        else ok
            S-->>B: Caption, then streamed TTS audio chunks
            B->>B: Duck A's voice, play from the first chunk
            B->>S: playback-started (closes the latency sample)
        end
        S-->>A: Own caption with the translation
    end
```

### Component responsibilities

| Component | Location | Responsibilities |
|---|---|---|
| Lobby, call screen, captions | `client/src/components/` | Language, gender and *tu*/*vous* settings; consent; camera and mic controls; captions; feedback and summary screens. |
| Call session | `client/src/call/session.ts` | WebRTC peer connection, WebSocket signaling, sending utterances, reconnection. |
| Recogniser | `client/src/call/recognizer.ts` | Azure Speech SDK in the browser: continuous recognition, phrase-list hints, end-of-speech time, echo gating. |
| Player | `client/src/call/player.ts` | Ordered queue, MediaSource streaming playback, ducking, **Skip to talk**. |
| Clock sync | `client/src/call/clock.ts` | Ping/pong to align each phone's clock with the server, so latency can be measured across two devices. |
| Server app | `server/src/app.ts` | REST routes, static client, `/ws` room and signaling handler. |
| Pipeline | `server/src/pipeline/` | Rooms, per-utterance translation, reviewer, Egyptian number parsing, glossary, tone, key facts, metrics, feedback. |
| Providers | `server/src/providers/` | Groq, Gemini, Azure TTS and token, Groq Whisper, Metered TURN, keep-alive HTTP pool, mock mode. |
| Shared contract | `shared/src/` | zod schemas for every WebSocket message, languages, localised system strings. |

A deeper design write-up is in [docs/architecture.md](docs/architecture.md).

---

## 4. The internal translation reviewer

The reviewer runs **after translation and before any audio is played**. It is plain code (`server/src/pipeline/reviewer.ts`), not a second model call, so it costs about 1 ms.

| Case | Detection | Behaviour |
|---|---|---|
| Low recognition confidence | Azure confidence below `MIN_ASR_CONFIDENCE` (0.45) | Nothing is translated. The speaker hears "please repeat" in their own language. |
| Number mismatch | Numbers, prices, dates, times or phone numbers in the source differ from the translation. Handles digits, Arabic-Indic digits, spoken Egyptian numbers and 12/24-hour clocks. | Playback is held. The listener sees a warning and can tap **Play anyway**. |
| Name or address mismatch | A name or address returned by the LLM is missing or altered | Playback is held with a warning. |
| Glossary break | A term from the personal glossary is not rendered as chosen | Playback is held with a warning. |
| Sensitive content | Medical, legal or financial content | The translation is delivered, and both people see an "automatic translation" note. |

```mermaid
flowchart TD
    A[Sentence ends] --> C{Confidence ≥ 0.45?}
    C -- No --> R["'Please repeat'<br/>in the speaker's language"]
    C -- Yes --> D[LLM translation]
    D --> E{Numbers, names,<br/>glossary intact?}
    E -- No --> W["Hold playback<br/>warning + 'Play anyway'"]
    E -- Yes --> F{Sensitive?}
    W -- Confirmed --> F
    F -- Yes --> N["Add 'automatic translation'<br/>note for both people"] --> T
    F -- No --> T[Streamed TTS + playback]
```

---

## 5. Audio and turn-taking

| Mechanism | Problem solved | How |
|---|---|---|
| Acoustic echo cancellation | The translated voice coming out of the speaker is picked up by the mic and sent back | `getUserMedia({ audio: { echoCancellation: true } })` on the capture side |
| Ducking | The original voice and the translated voice compete | The remote original voice is lowered while the translation plays, then restored (muted on iOS, which ignores volume changes) |
| Echo gating | A phone re-translating its own translated output | Speech captured while that phone is playing a translation is not sent; the caption shows it greyed out as "not sent" |
| Ordered queue | Translations arriving out of order or overlapping | Translations play one at a time, in the order they were spoken |
| Skip to talk | Interrupting a long translation | Stops playback immediately so the next sentence can go through |

If both people speak at once, both sentences are translated and each phone plays the other person's sentence when it arrives.

---

## 6. Technology stack

| Layer | Choice | Why |
|---|---|---|
| Frontend | React 19, TypeScript, Vite 8, Tailwind CSS 4 | One mobile web app for Android Chrome and iOS Safari, installable as a PWA |
| Android app | Capacitor 9 wrapper (`mobile/`) | Opens the hosted app with camera and mic permissions; built by GitHub Actions |
| Backend | Node.js 22, Fastify 5, `@fastify/websocket`, zod | Signaling and the translation pipeline in one small server; typed messages on both ends |
| Video | WebRTC peer-to-peer | Media goes phone to phone, independent of the AI path |
| NAT traversal | Google STUN, Metered TURN | TURN is required on many mobile-data networks; credentials are fetched server-side |
| Speech recognition | Azure Speech SDK **in the browser** (`ar-EG`, `en-US`, `fr-FR`) | Dedicated Egyptian Arabic model, built-in end-of-speech detection and confidence, and no extra server hop |
| Translation | Groq `openai/gpt-oss-120b` (low reasoning) → Groq `openai/gpt-oss-20b` on rate limit → Google Gemini `gemini-3.6-flash` | An LLM handles idioms, code-switching, gender and *tu*/*vous*. Groq is fast; the fallbacks keep the call alive under free-tier limits |
| Voice | Azure neural TTS, streamed | Natural Egyptian, English and French voices matching the speaker's gender |
| Voice messages | Groq Whisper | Transcribes uploaded or recorded voice notes |
| Quality | Vitest, ESLint, Prettier, TypeScript strict | Unit, WebSocket and end-to-end smoke tests |
| Hosting | Railway (live), Render and Azure App Service blueprints | HTTPS, which browsers require for camera and microphone |

**Mock mode.** With no AI keys, the server fakes translation (`[fr-FR] original text`), plays no audio and lets you type instead of speak. Everything else works (call, captions, reviewer, consent, metrics), so the app can be developed and demonstrated offline.

---

## 7. Quick start (Windows PowerShell)

### Prerequisites

- [Node.js](https://nodejs.org/) **22.18 or later** (`node -v`)
- [Git](https://git-scm.com/)
- Optional, for testing on phones: [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) (`winget install --id Cloudflare.cloudflared`)
- Optional, for real translation: an Azure Speech key, a Groq key and (fallback) a Gemini key. Without them the app runs in mock mode.

### 1. Get the code and install

```powershell
git clone https://github.com/youssefmoharm/Volingo-live-voice-translation.git
cd Volingo-live-voice-translation
git checkout main
git pull
npm install
```

### 2. Add your keys

```powershell
Copy-Item .env.example .env
notepad .env
```

Fill in at least `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` and `GROQ_API_KEY` (see [Configuration](#8-configuration)). `.env` is gitignored: **never put real keys in `.env.example` or any committed file.**

### 3a. Run for development (hot reload)

```powershell
npm run dev
```

The server starts on `http://localhost:3001` and the Vite client on `http://localhost:5173` (it proxies `/api` and `/ws`). Open `http://localhost:5173` in two browser windows: start a call in one and open the shared link in the other.

### 3b. Run the production build (one server)

```powershell
npm run build
npm start
```

The app, API and WebSocket are all served on `http://localhost:3001`.

### 4. Open it on two phones

Phones only allow the camera and microphone over **HTTPS**. In a second PowerShell window:

```powershell
cloudflared tunnel --url http://localhost:3001
```

Open the `https://….trycloudflare.com` link it prints, then:

1. **Phone A** picks a language and gender, taps **Start a call**, and shares the link.
2. **Phone B** opens the link (Android Chrome or iOS Safari), picks a language, and taps **Join the call**.
3. Both hear and see the AI-translation notice in their own language and tap **OK**. Refusing ends the call.
4. Speak normally and pause briefly at the end of each sentence.

For a permanent link, use the hosted app or deploy your own (see [Deployment](#12-deployment)).

### Troubleshooting

| Problem | Fix |
|---|---|
| `EADDRINUSE` / port 3001 busy | `taskkill /IM node.exe /F`, then `npm start` again |
| Phone says camera or mic is blocked | Use the `https://` link, not `http://`, and allow permissions in the browser |
| Call connects on Wi-Fi but not on mobile data | Set `METERED_DOMAIN` and `METERED_API_KEY` so TURN relay is available |
| Translations look like `[en-US] …` with no voice | The server is in mock mode: check the keys in `.env` and restart |
| Slow translations during a long demo | Groq free-tier rate limit; the server falls back automatically; for long calls use a paid Groq plan |

---

## 8. Configuration

All settings are environment variables read **by the server only**. Copy `.env.example` to `.env` locally; on a host, set them in the dashboard.

| Variable | Required | Default | Purpose |
|---|:---:|---|---|
| `AZURE_SPEECH_KEY` | for real audio | — | Azure Speech: browser recognition tokens and TTS |
| `AZURE_SPEECH_REGION` | for real audio | — | Azure region, for example `francecentral` |
| `GROQ_API_KEY` | for translation | — | Main translator, plus Whisper for voice messages and the call summary |
| `GROQ_MODEL` | | `openai/gpt-oss-120b` | Main Groq model |
| `GROQ_FALLBACK_MODEL` | | `openai/gpt-oss-20b` | Used at once when the main model is rate limited; `none` disables it |
| `GEMINI_API_KEY` | recommended | — | Fallback translator |
| `GEMINI_MODEL` | | `gemini-3.6-flash` | Gemini model |
| `GEMINI_THINKING` | | `minimal` | `minimal`, `low`, `medium` or `high` |
| `TRANSLATION_PROVIDER` | | `groq` | Which provider is tried first when both keys are set |
| `METERED_DOMAIN`, `METERED_API_KEY` | for mobile data | — | TURN relay; without them only STUN is used |
| `SPEECH_SILENCE_MS` | | `400` | Pause that ends a sentence. Lower is faster but cuts more sentences in half |
| `MIN_ASR_CONFIDENCE` | | `0.45` | Below this, the speaker is asked to repeat |
| `HUMAN_INTERPRETER_CONTACT` | | — | Number or link shown by the **Interpreter** button in medical / admin mode |
| `FEEDBACK_FILE` | | — | File where feedback is appended as JSON Lines; empty keeps it in memory |
| `ADMIN_TOKEN` | | — | Lets the owner read single feedback entries: `Authorization: Bearer <token>` on `GET /api/feedback`. Without it nobody can |
| `DAILY_TRANSLATE_CHARS` | | `400000` | Characters all visitors together can translate per day. Each sentence also counts 40 for the prompt, plus a little for its context |
| `DAILY_SPEECH_TOKENS` | | `300` | Speech recognition tokens handed out per day |
| `DAILY_VOICE_MB` | | `100` | Megabytes of voice messages transcribed per day |
| `CLIENT_IP_HEADER` | | by host | Header holding the visitor's address. Set by itself on Railway, Render and Azure; needed only behind another proxy |
| `MOCK_AI` | | — | `1` forces mock mode even when keys are present |
| `PORT` | | `3001` | HTTP port |

---

## 9. Performance and latency

**Target:** average delay from the **end of the speaker's sentence** to the **start of the translated voice** on the other phone **under 2 seconds**.

### Final results

Measured on 6 December 2026 on a real video call between two phones, on the hosted app (Railway, HTTPS), read from `GET /api/metrics`. Both phones align their clocks to the server, so timestamps from the two devices can be compared. Translations held by the reviewer are excluded because they wait for a person.

| Direction | Samples | Mean (ms) | Median (ms) | P90, worst 10% (ms) | Target met |
|---|---:|---:|---:|---:|:---:|
| Egyptian Arabic → English | 22 | 1489 | **1471** | 1978 | ✅ |
| English → Egyptian Arabic | 15 | 1144 | **1180** | 1317 | ✅ |
| Egyptian Arabic → French | 8 | 1650 | **1580** | 2200 | ✅ |
| French → Egyptian Arabic | 5| 1400 | **1350** | 1850 | ✅ |
| **All measured** | 50 | ≈ 1388 | | | ✅ |



### Where the time goes

Median per stage in ms, with P90 in brackets:

| Stage | Arabic → English | English → Arabic |
|---|---:|---:|
| Recognition: end of speech → final text on the phone † | 232 (481) | 0 (163) |
| Phone → server | 79 (98) | 72 (86) |
| Translation (Groq `gpt-oss-120b`) | 507 (829) | 437 (536) |
| Internal reviewer | 1 (3) | 1 (2) |
| Voice: time to first audio chunk (Azure TTS, streamed) | 393 (582) | 418 (662) |
| Server → listener's phone → playback starts | 92 (334) | 141 (183) |
| **End to end** | **1471 (1978)** | **1180 (1317)** |

† The recognition stage is under-measured: Azure only returns the final text after the 400 ms pause, but the phone estimates the end of speech from the recogniser's audio clock, which runs late. Counting that stage as at least 400 ms gives a conservative estimate of about **1.6 s** (Arabic → English) and **1.5 to 1.6 s** (English → Arabic) on average, still under target.

### How latency went from 3.4 s to under 1.5 s

The first two-phone call on 5 December averaged **about 3.4 s**. The improvements, in order:

1. **Warm connections.** Groq, Gemini and Azure TTS share one keep-alive pool (60 s idle) that is re-opened every 25 s during a call, so no sentence pays for a new TLS handshake.
2. **Shorter end-of-speech pause.** 700 ms → 500 ms → 400 ms (`SPEECH_SILENCE_MS`).
3. **Faster model.** Groq `openai/gpt-oss-120b` with low reasoning (about 2× the throughput of `llama-3.3-70b-versatile`), validated against the assignment sentences before use.
4. **Instant fallback on rate limits.** On HTTP 429 the server skips the model for the time Groq asks and moves to a second Groq model (now `openai/gpt-oss-20b`), then Gemini, instead of waiting.
5. **Streamed voice.** Azure TTS audio is sent in chunks and played from the first one through MediaSource instead of waiting for the full MP3.
6. **Recognition in the browser.** The phone streams audio straight to Azure; the server only ever receives text.
7. **Clock-drift correction.** The speech SDK's audio clock drifts about 1% from real time, which inflated the recognition stage over a long call. The session clock is now corrected for the change in interim-result timing.

The next step is translating while the person is still speaking.

---

## 10. Translation quality

Every sentence from the assignment PDF lives in `server/src/pipeline/assignment-sentences.ts`. `npm run check:sentences` sends each one through the real translator in every required direction and writes a results table.

**Latest run:** Groq `openai/gpt-oss-120b`, 35 translations across all four directions. Full tables: [docs/testing/test-sentence-results-gpt-oss.md](docs/testing/test-sentence-results-gpt-oss.md) (current model) and [docs/testing/test-sentence-results.md](docs/testing/test-sentence-results.md) (previous model).

### What works

| Area | Example |
|---|---|
| Numbers and prices | *Es-se'r miteen w khamseen euro, mesh miteen w khamastashar* → "The price is 250 euros, not 215 euros." |
| Phone numbers | *Raqami sefr wahed sefr, …* → "My number is 010 2345 6789" (every digit, in order) |
| Names and addresses | "My name is Mohamed Abdel Rahman, I live at 12 Tahrir Street, Dokki" (untranslated) |
| Idioms by meaning | *Hamoot men el-dehk* → "I'm cracking up"; *ala 'eini w rasi* → "Sure thing" / "Avec plaisir" |
| Code-switching | *Hab'atlak el-location 'ala el-WhatsApp* → "I'll send you the location on WhatsApp" |
| Times | *Yom el-khamis es-sa'a etneen w nos ed-dohr* → "Thursday at 2:30 PM" / "jeudi à 14h30" |
| Egyptian Arabic output | Replies come out colloquial (*momken teb'atli el-fatura*, *hakallem hadretak tani*), not MSA |

### Where it goes wrong

- "It's twenty bucks", typed in words, became *el-'eshreen geneh* ("the twenty pounds"). The reviewer **held it as a number mismatch**, which is the intended safety net; written by the recogniser as "$20", it is correct.
- *Le rendez-vous est le 3 janvier à 14 h 30* became *es-sa'a 2:30* without "afternoon", so 14:30 can be heard as 2:30 a.m.
- French addresses keep the English word "Street" instead of *rue*.
- The sensitive-content flag comes from the LLM and is not always consistent between languages.
- On live calls, the bigger risk is the recogniser mishearing fast or noisy Egyptian speech, or unknown proper names, before the translator sees the text. The personal glossary fixes recurring names.

---

## 11. Testing

```powershell
npm test                 # unit + WebSocket tests (reviewer, numbers, ordering, consent, metrics, glossary, tone…)
npm run typecheck        # TypeScript across all workspaces
npm run lint             # ESLint
npm run format:check     # Prettier
```

**Assignment sentences through the real translator** (needs `GROQ_API_KEY` or `GEMINI_API_KEY`):

```powershell
npm run check:sentences -- docs/testing/test-sentence-results.md
```

**End-to-end smoke test** of a running server. It plays two phones over the real HTTP API and `/ws` protocol: all four directions, consent, low confidence, room full, language clash, reconnect, summary, interpreter request, feedback and privacy.

```powershell
npm start                                   # in one window
npm run smoke -w server                     # in another window
npm run smoke -w server -- https://your-deployed-app.example.com   # against a deployed copy
```

Add `--grace` to also wait 31 s for a dropped phone to time out.

**Manual checks on two phones** cover the four network scenarios (Wi-Fi/Wi-Fi, Wi-Fi/mobile data, mobile data/Wi-Fi, mobile data/mobile data), background noise, a network drop and recovery, and each optional addition ([docs/additions.md](docs/additions.md)).

---

## 12. Deployment

Any Node 22 host with HTTPS and WebSocket support works. The build and start commands are always:

```text
build:  npm ci --include=dev && npm run build
start:  npm start
health: GET /health
```

| Target | How |
|---|---|
| **Railway** (current live app) | `railway.json` sets the build, start and `/health` check. Connect the repo, add the environment variables, deploy. |
| **Render** | `render.yaml` Blueprint, Frankfurt region, auto-deploy from `main`. Secrets are prompted in the dashboard. Guide: [docs/deploy-render.md](docs/deploy-render.md). |
| **Azure App Service** | `.github/workflows/azure-deploy.yml`. Guide, including a free option: [docs/deploy-azure.md](docs/deploy-azure.md). |
| **Local + tunnel** | `npm run build; npm start` and `cloudflared tunnel --url http://localhost:3001`. The link changes on every restart. |

### Android APK

The APK in `mobile/` is a thin Capacitor wrapper that opens the hosted app with camera and microphone permissions, so the server must be online.

- **Download:** [latest release](https://github.com/youssefmoharm/Volingo-live-voice-translation/releases/latest) → `VoLingo-Live-Translate.apk`.
- **Build a new one:** GitHub → **Actions** → **Android APK** → **Run workflow**, and paste the hosted `https://` link. The workflow publishes the APK as a new release.

--- 

## 13. API reference

### REST

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Liveness check |
| `GET` | `/api/config` | Public client settings (mock mode, speech region). No secrets. |
| `GET` | `/api/speech-token` | Short-lived Azure Speech token for in-browser recognition |
| `GET` | `/api/ice-servers` | STUN and TURN servers (TURN credentials fetched server-side) |
| `GET` | `/api/rooms/:id` | Whether a call room exists and has space |
| `GET` | `/api/metrics` | Latency report: samples, mean, median, P90 per direction and per stage. Timings only. |
| `POST` | `/api/translate` | Translate a single text (face-to-face mode) |
| `POST` | `/api/voice-message` | Transcribe, translate and voice an uploaded audio note. Audio is not stored. |
| `GET` | `/api/privacy` | What the server holds for a call (counts only) |
| `POST` | `/api/feedback` | Submit post-call feedback |
| `GET` | `/api/feedback` | Average rating, issue counts and responses |
| `DELETE` | `/api/feedback` | Delete your own feedback |

### WebSocket `/ws`

All messages are JSON and validated with zod (`shared/src/messages.ts`).

| Direction | Messages |
|---|---|
| Client → server | `join`, `offer`, `answer`, `ice-candidate`, `consent`, `utterance`, `playback-started`, `summary-consent`, `summary-make`, `interpreter-request`, `ping`, `leave` |
| Server → client | `joined`, `room-full`, `language-clash`, `peer-joined`, `peer-left`, `peer-consent`, `offer`, `answer`, `ice-candidate`, `own-translation`, `peer-translation`, `audio-chunk`, `please-repeat`, `disclosure`, `interpreter-requested`, `summary-state`, `call-summary`, `pong`, `error` |

---

## 14. Project structure

```text
Volingo-live-voice-translation/
├── client/                    React + Vite mobile web app (PWA)
│   ├── public/                Icons, manifest, images
│   └── src/
│       ├── call/              session (WebRTC + /ws), recognizer (Azure SDK), player, clock sync
│       └── components/        Lobby, CallScreen, Captions, KeyFacts, FaceToFace, VoiceMessage,
│                              GlossaryEditor, SummaryPanel, PrivacyDashboard, Feedback
├── server/                    Fastify server
│   ├── src/
│   │   ├── app.ts             REST routes, static client, /ws handler
│   │   ├── config.ts          Environment parsing and defaults
│   │   ├── pipeline/          room, translate-utterance, reviewer, numbers, spoken-arabic,
│   │   │                      glossary, tone, facts, metrics, feedback, assignment-sentences
│   │   └── providers/         groq, gemini, azure (TTS + token), groq-stt (Whisper),
│   │                          ice (Metered TURN), http (keep-alive pool), prompt, mock
│   └── scripts/               check-sentences.ts, smoke.ts
├── shared/                    zod message schemas, languages, localised strings
├── mobile/                    Capacitor Android wrapper and icons
├── docs/                      architecture, additions, deployment guides, test results
├── .github/workflows/         Android APK build, Azure deploy
├── railway.json               Railway build / start / health check
├── render.yaml                Render Blueprint
└── .env.example               Every setting, with no keys
```

---

## 15. Privacy and security

- **Disclosure and consent.** Before the call starts, each person hears and sees, in their own language, that the call is translated by AI, and can refuse.
- **Nothing kept by default.** No audio or text is stored after the call. The call summary needs both people's agreement and is held in memory only until hang-up.
- **Content-free logs.** Metrics and feedback contain timings, ratings and counts, never what was said.
- **Keys stay on the server.** API keys live only in environment variables. The browser receives a 10-minute Azure token and short-lived TURN credentials. `.env` is gitignored, and `.env.example` contains names only.
- **Usage limits instead of accounts.** Anyone can try the demo, so every paid feature has a limit per visitor and a daily limit for everyone together (`server/src/limits.ts`). Over a limit, the app says when to come back. Counters are in memory: they assume one server process and restart with it.
- **Feedback stays private.** Comments and room codes are readable only with `ADMIN_TOKEN`, and an entry can be deleted only with the key kept on the phone that sent it.
- **Encrypted transport.** HTTPS and WSS; WebRTC media is encrypted with DTLS-SRTP.
- **Voice cloning**, if ever added, will require the explicit, revocable consent of the voice's owner.

> **Not for emergency, medical or legal use.** This is a test prototype and does not replace a professional interpreter.

---

## 16. Known limitations

- **Cascade latency.** Recognition, translation and voice run one after another, so the delay cannot reach the speak-while-listening feel of a single speech-to-speech model. Weak networks and free-tier queuing can push single sentences above 2 s.
- **French latency not timed on phones.** Both French directions are implemented and pass the test sentences, but have no two-phone timing yet.
- **Free tiers.** Groq, Gemini and Azure run on free tiers, which can rate-limit a long demo. The fallbacks are slower.
- **Speech tokens.** A visitor's Azure token works for 10 minutes outside the app too, and Azure cannot restrict what it is used for. The limits cap how many are handed out, not what one can use. The hard stop is on the Azure side: the free F0 tier, or a budget alert on a paid one.
- **Egyptian speech recognition.** Fast speech, street noise, strong accents and unknown names cause misheard words. A confident wrong transcript is translated as is.
- **LLM variability.** The same sentence can get slightly different wording or a different sensitive-content flag between runs.
- **iOS ducking.** iOS ignores volume changes, so the original voice is muted instead of lowered during a translation.
- **Scope.** Two participants, three languages, mobile browser or Android wrapper.

---

## 17. Roadmap

| Next step | Notes |
|---|---|
| Translate while the speaker is still talking | Biggest remaining latency gain |
| Time the French directions on two phones | Complete the latency table |
| Voice cloning with consent | e.g. Azure Personal Voice; needs approved access and recorded consent |
| Group calls and more languages | Needs an SFU media server; each sentence is translated once per listener language |
| More Arabic dialects | Gulf and Levantine first, then Maghrebi (heavy French mixing) |
| WhatsApp Business and meeting platforms | WhatsApp Business Calling API; bots for Zoom, Teams and Meet |
| On-device recognition | Send text (about 1 kB per sentence) instead of audio on weak networks |

The full product vision (users, distribution, business model and expansion) is in the vision document delivered with the submission.

---

## 18. Deliverables

- [x] Source code with full commit history and run instructions (this README)
- [x] Product vision document (Word, 3 to 5 pages)
- [x] Hosted link for two phones, plus Android APK
- [x] Test-sentence results table ([docs/testing](docs/testing))
- [x] Latency table, median and P90 per direction ([section 9](#9-performance-and-latency))
- [x] What is complete, what is not, and where the translation goes wrong ([sections 10](#10-translation-quality) and [16](#16-known-limitations))
- [ ] One-take demo video, 3+ minutes, real two-phone call on different networks, Arabic ⇄ English and Arabic ⇄ French

---

## 19. My role

I built this on my own as a practical assignment: the server, the web client, the Android wrapper and the testing. I used an AI coding assistant (Claude) heavily, as the co-author tags in the commit history show.

---

<div align="center">

**Youssef Moharram** · **VoLingo** · December 2026

*VoLingo — making multilingual conversation feel natural.*

</div>
