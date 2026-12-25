// Writes capacitor.config.json for the hosted app URL given in APP_URL.
// The APK is a thin wrapper: it loads the live web app, so the server must be online.
import { writeFileSync } from 'node:fs';

const url = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
if (!/^https:\/\/[^/]+/.test(url)) {
  console.error(`APP_URL must be an https:// address, got "${url}"`);
  process.exit(1);
}
const config = {
  appId: 'com.volingo.livetranslate',
  appName: 'VoLingo Live Translate',
  webDir: 'www',
  server: { url, cleartext: false },
  android: { allowMixedContent: false },
};
writeFileSync(
  new URL('./capacitor.config.json', import.meta.url),
  JSON.stringify(config, null, 2) + '\n',
);
console.log(`capacitor.config.json -> ${url}`);
