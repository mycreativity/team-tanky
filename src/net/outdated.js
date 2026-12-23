// A server on another protocol (issue #32, protocol.js PROTOCOL_VERSION): this page's files are old. The page reloads for the new
// ones, at most once a minute (sessionStorage), so a stale cache cannot reload in a loop. Within that minute it is not left
// silent: a visible line "New version" with a [Reload] button stays up (it catches taps; nothing else is in the way).

export const OUTDATED_KEY = 'wolfram.outdatedReload';
export const OUTDATED_RELOAD_MS = 60000;
export const NOTICE_ID = 'new-version';

/** Whether to reload now (and the time is noted), or false: the page reloaded for this less than a minute ago. */
export function outdatedReload(storage, nowMs) {
  let last = 0;
  try { last = Number(storage?.getItem(OUTDATED_KEY)) || 0; } catch { /* no storage: reload */ }
  if (nowMs - last <= OUTDATED_RELOAD_MS) return false;
  try { storage?.setItem(OUTDATED_KEY, String(nowMs)); } catch { /* private mode */ }
  return true;
}

/** Shows the "New version" line with [Reload] (once; a second call keeps the one there). Returns the element. */
export function showReloadNotice(doc, reload) {
  const had = doc.getElementById(NOTICE_ID);
  if (had) return had;
  const el = doc.createElement('div');
  el.id = NOTICE_ID;
  el.setAttribute('role', 'alert');
  const text = doc.createElement('span');
  text.textContent = 'New version';
  const button = doc.createElement('button');
  button.type = 'button';
  button.textContent = 'Reload';
  button.onclick = () => reload();
  el.append(text, button);
  doc.body.append(el);
  return el;
}

/** What the page does when the server says it is out of date: reload, or the notice when it reloaded within the minute. */
export function onOutdated({ storage, nowMs, doc, reload }) {
  if (outdatedReload(storage, nowMs)) { reload(); return 'reload'; }
  showReloadNotice(doc, reload);
  return 'notice';
}
