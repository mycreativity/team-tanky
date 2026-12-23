// A link that opens the app (#412): https://<server>/i/<code> or wolframvalley://i/<code>. Both platforms keep the link of a cold start until the
// page listens, and give it once, so one listener is enough and a reload of the page never opens it again.
import { APP_SERVER, isApp, plugin } from './app.js';

const LINK = new RegExp(`^(?:(?:wolframvalley|teamtanky)://|https://(?:wolfram-valley|team-tanky)\\.home\\.mycreativity\\.nl/)i/([A-Za-z0-9]{6,32})/?(?:[?#].*)?$`, 'i');

/** The invite code in `url`, or null. */
export const codeOf = (url) => LINK.exec(String(url ?? ''))?.[1] ?? null;

/** Calls open(code) for every invite link the app is opened with. A shell from before the links has no plugin for it: nothing happens. */
export function followLinks(open, g = globalThis) {
  if (!isApp(g)) return;
  const app = plugin('App', g);
  if (!app?.addListener) return;
  const off = app.addListener('appUrlOpen', (e) => { const code = codeOf(e?.url); if (code) open(code); });
  off?.catch?.((err) => console.warn('links:', err));
}
