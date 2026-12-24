// A server on another protocol (issue #32, protocol.js PROTOCOL_VERSION): this page's files are old. The page reloads for the new
// ones, at most once a minute (sessionStorage), so a stale cache cannot reload in a loop. Within that minute it is not left
// silent: the stop "New version" with one button, [Reload] (#492, ui/messages.js showStop).

import { showStop } from '../ui/messages.js';

export const OUTDATED_KEY = 'wolfram.outdatedReload';
export const OUTDATED_RELOAD_MS = 60000;
export const STOP = { head: 'New version', line: 'Reload the page to play on.', button: 'Reload' };

/** Whether to reload now (and the time is noted), or false: the page reloaded for this less than a minute ago. */
export function outdatedReload(storage, nowMs) {
  let last = 0;
  try { last = Number(storage?.getItem(OUTDATED_KEY)) || 0; } catch { /* no storage: reload */ }
  if (nowMs - last <= OUTDATED_RELOAD_MS) return false;
  try { storage?.setItem(OUTDATED_KEY, String(nowMs)); } catch { /* private mode */ }
  return true;
}

/** What the page does when the server says it is out of date: reload, or the stop when it reloaded within the minute. */
export function onOutdated({ storage, nowMs, doc, reload }) {
  if (outdatedReload(storage, nowMs)) { reload(); return 'reload'; }
  showStop(doc, { ...STOP, onTap: reload });
  return 'stop';
}
