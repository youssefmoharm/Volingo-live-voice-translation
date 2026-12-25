# Permanent link on Azure (free) + Android APK

Both the web link and the APK need the server running somewhere online: the
APK is only a wrapper that opens the hosted app with camera and microphone
access. Azure App Service's **Free (F1)** plan hosts the server at no cost on
the Azure account you already use for Speech, so no new card is needed.

## Part 1: Create the free web app (about 10 minutes, once)

1. Open <https://portal.azure.com> > **Create a resource** > **Web App** > **Create**.
2. **Basics** tab:
   - Subscription: the one that has your Speech resource.
   - Resource group: **Create new** > `volingo-rg`.
   - Name: `volingo-live` (or any free name).
   - Publish: **Code**. Runtime stack: **Node 22 LTS**. Operating System: **Linux**.
   - Region: **France Central** (or North Europe / Germany West Central if Free is not offered there).
   - Pricing plan: **Create new** > then **Explore pricing plans** > **Dev/Test** > **Free F1** > **Select**.
3. Click **Review + create** > **Create**. Wait for "Your deployment is complete" > **Go to resource**.
4. Left menu **Settings** > **Environment variables** > **+ Add**, one at a time, then **Apply** > **Confirm**:
   - `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`, `GROQ_API_KEY`, `GROQ_MODEL`,
     `GEMINI_API_KEY`, `METERED_DOMAIN`, `METERED_API_KEY` (values from your `.env`)
   - `TRANSLATION_PROVIDER` = `groq`
   - `SPEECH_SILENCE_MS` = `500`
   - `SCM_DO_BUILD_DURING_DEPLOYMENT` = `false`
   - `FEEDBACK_FILE` = `/home/feedback.jsonl` (keeps call feedback across restarts)
5. Left menu **Settings** > **Configuration** > **General settings**:
   - **Startup Command**: `npm start`
   - **Web sockets**: **On**
   - **SCM Basic Auth Publishing Credentials**: **On**
   - Click **Save** > **Continue**.
6. **Overview** > **Download publish profile**. Keep the file; you need it next.
7. Copy the **Default domain** from Overview (like `volingo-live-xxxx.francecentral-01.azurewebsites.net`). Your link is `https://` + that.

## Part 2: Let GitHub deploy it (2 minutes, once)

1. Open <https://github.com/youssefmoharm/Volingo-live-voice-translation/settings/secrets/actions>.
2. **Secrets** tab > **New repository secret**: Name `AZURE_WEBAPP_PUBLISH_PROFILE`, Secret = open the downloaded publish profile in Notepad, select all, paste. **Add secret**.
3. **Variables** tab > **New repository variable**: Name `AZURE_WEBAPP_NAME`, Value = the name from Part 1 step 2 (e.g. `volingo-live`). Add a second variable `APP_URL` = your `https://...` link from Part 1 step 7.
4. Open <https://github.com/youssefmoharm/Volingo-live-voice-translation/actions/workflows/azure-deploy.yml> > **Run workflow** > **Run workflow**. Wait for the green tick (about 3 minutes). From now on every push to `main` redeploys automatically.
5. Check: `https://<your-link>/health` shows `{"status":"ok"}` and `https://<your-link>/api/config` shows `"mockAi":false`.

## Part 3: Build the APK (1 click)

1. Open <https://github.com/youssefmoharm/Volingo-live-voice-translation/actions/workflows/android-apk.yml> > **Run workflow**, paste your `https://...` link, **Run workflow**. It takes about 5 minutes.
2. Open <https://github.com/youssefmoharm/Volingo-live-voice-translation/releases>. The newest release has `VoLingo-Live-Translate.apk`.
3. On each Android phone: download the APK, open it, allow **Install unknown apps** for the browser when asked, install, open, allow camera and microphone.

iPhones cannot install APKs: they use the web link in Safari. The repo is private, so to hand the APK to the testers, download it and attach it to the submission email (or a Google Drive link) together with the web link.

## Free plan limits

- Sleeps after about 20 minutes without visitors; the first visit then takes 20 to 40 seconds. Open the link yourself a few minutes before the demo.
- 60 CPU minutes a day and 1 GB of memory: enough for test calls and the demo.
- `/api/metrics` is kept in memory and resets when the app restarts.
