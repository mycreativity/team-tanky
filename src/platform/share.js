// Sends the player's invite link (#399): the app's share plugin when the shell has one, else the phone's own share sheet, else a copy.
import { APP_SERVER, isApp, plugin } from './app.js';

export const inviteUrl = (code, g = globalThis) => `${isApp(g) ? APP_SERVER : g.location.origin}/i/${code}`;

/** 'shared' | 'closed' (the player closed the sheet) | 'copied' | 'failed'. */
export async function shareLink(code, name = null, g = globalThis) {
  const url = inviteUrl(code, g), text = name ? `${name} challenges you in Team Tanky.` : 'Play me in Team Tanky.';
  const share = plugin('Share', g)?.share ? (o) => plugin('Share', g).share(o) : g.navigator?.share ? (o) => g.navigator.share(o) : null;
  if (share) {
    try { await share({ title: 'Team Tanky', text, url }); return 'shared'; } catch (err) { if (err?.name === 'AbortError' || /cancel/i.test(err?.message ?? '')) return 'closed'; } // else: a copy
  }
  try { await g.navigator.clipboard.writeText(url); return 'copied'; } catch { return 'failed'; }
}
