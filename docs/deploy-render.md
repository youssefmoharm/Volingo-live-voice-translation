# Host the app on Render (permanent HTTPS link)

This gives the app a fixed address like
`https://cyrkil-live-voice-translation.onrender.com` that works when your PC
is off. Render reads `render.yaml` in this repo, builds the app, serves it over
HTTPS (needed for the phone camera and microphone) and keeps the WebSocket at
`/ws` open. Every push to `main` redeploys it automatically.

Your keys are typed into Render's dashboard only. They are never in the repo.

## 1. Create the service (about 10 minutes)

1. Go to <https://dashboard.render.com/register> and sign up with **GitHub**.
2. Open this link:
   <https://render.com/deploy?repo=https://github.com/youssefmoharm/cyrkil-live-voice-translation>
   (or in the dashboard: **New +** > **Blueprint** > pick the
   `cyrkil-live-voice-translation` repo).
3. If Render cannot see the repo (it is private), click
   **Configure GitHub App** / **Connect GitHub**, allow access to
   `cyrkil-live-voice-translation`, then go back to step 2.
4. Blueprint name: `volingo`. Branch: `main`.
5. Render now lists the secret settings. Paste each value from your local
   `.env` file (open it with `notepad "C:\Users\DELL\OneDrive\Desktop\cyrkil live voice translation\cyrkil-live-voice-translation\.env"`):
   - `AZURE_SPEECH_KEY`
   - `AZURE_SPEECH_REGION`
   - `GROQ_API_KEY`
   - `GROQ_MODEL` (can be left empty to use the default)
   - `GEMINI_API_KEY`
   - `METERED_DOMAIN`
   - `METERED_API_KEY`
6. Click **Deploy Blueprint** (or **Apply**). The first build takes 3 to 5
   minutes. Wait until the service shows **Live** in green.
7. Open the service. The link at the top
   (`https://cyrkil-live-voice-translation.onrender.com` or similar) is your
   permanent link. Send that link to the testers.

## 2. Check that it works

On your PC, open these in a browser (replace the address with yours):

- `https://<your-app>.onrender.com/health` must show `{"status":"ok"}`.
- `https://<your-app>.onrender.com/api/config` must show `"mockAi":false`.
  If it says `true`, a key is missing or wrong: go to **Environment** in the
  service, fix it, and click **Save, rebuild and deploy**.

Then make a real call: phone A on Wi-Fi opens the link and starts a call,
phone B on mobile data opens the invite link.

## 3. Keep it awake for the demo

The `free` plan goes to sleep after 15 minutes with no visitors, and the next
visit then takes about a minute to load. Pick one:

- **Safest (recommended for demo day):** in the service go to **Settings** >
  **Instance Type** > choose **Starter** (about 7 USD a month, never sleeps).
  You can switch back to Free after the assessment.
- **Free:** create a free monitor at <https://uptimerobot.com>: **New
  monitor** > type **HTTP(s)** > URL `https://<your-app>.onrender.com/health` >
  interval **5 minutes**. The pings keep the app awake.

Either way, open the link yourself 5 minutes before the call.

## Notes

- Region is Frankfurt (closest Render region to Egypt and France). To change
  it you must create the service again.
- `SPEECH_SILENCE_MS` is set to 500 and `TRANSLATION_PROVIDER` to `groq`. Change
  them under **Environment** if needed.
- Post-call feedback and `/api/metrics` are kept in memory, so they reset when
  the service restarts or redeploys. Copy them out before you push new code.
- Logs: service page > **Logs**.
