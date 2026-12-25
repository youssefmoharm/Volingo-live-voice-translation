# Optional additions: how to try each one

Every addition is off by default or on its own screen. Start the app as usual (Windows PowerShell):

```powershell
cd "C:\path\to\Volingo-live-voice-translation"
git checkout main; git pull; npm install; npm run build; npm start
```

Then open the tunnel link on two phones (`cloudflared tunnel --url http://localhost:3001`). Options are under **More options** in the lobby, before you tap Start or Join.

Automated tests for all of them: `npm test`.

| #   | Addition               | Try it                                                                                                                                                                                                                                                     |
| --- | ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Personal glossary      | Phone A (Arabic): add `شركة النيل` → `Nile Co.`. Say "أنا شغال في شركة النيل". Phone B hears "Nile Co.".                                                                                                                                                   |
| 2   | Text only / Audio only | Phone B: Accessibility → Text only. Captions are large and the phone vibrates, with no voice. Audio only: the video area is small and buttons are large. A wrong number is spoken with "Careful: …" in front.                                              |
| 3   | Tone                   | Phone A: Carry over my tone. Say "إنت فين دلوقتي" (no question mark) or "تعالى بسرعة". Phone B sees ❓ or ⚡ and hears it as a question or urgent.                                                                                                         |
| 4   | Medical / admin        | Either phone: Call type → Medical / admin. Both hear the appointment warning, and every caption has the "automatic translation" note. Tap **Interpreter**: both phones see the request. Set `HUMAN_INTERPRETER_CONTACT=+33...` in `.env` to show a number. |
| 5   | Customer service       | Phone A: Customer service → Preset: French agent. Phone B: Preset: Egyptian customer. The agent gets quick replies, and **Human** hands over.                                                                                                              |
| 6   | Key facts              | Say a price, a time and a phone number. Tap 📌 Key facts on either phone.                                                                                                                                                                                  |
| 7   | Face-to-face           | Lobby → Face-to-face mode. Pick both languages, tap "We both agree", then each person taps their own half to speak.                                                                                                                                        |
| 8   | Voice message          | Lobby → Translate a voice message. Record, or upload a WhatsApp voice note (`.opus`). Needs `GROQ_API_KEY` (Whisper).                                                                                                                                      |
| 9   | Call summary           | In the call, Phone A taps 📝 Summary, Phone B taps Agree. Talk, then tap **Summarize**. Each phone gets a summary in its own language, also shown after hanging up.                                                                                        |
| 10  | Privacy dashboard      | After a call, tap "See what was kept and what was deleted". Send feedback first to try **Delete my feedback**.                                                                                                                                             |
