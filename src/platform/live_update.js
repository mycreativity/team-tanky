// Live updates in the Android and iOS app (@capawesome/capacitor-live-update, "manifest" mode): the app
// carries a built-in copy of the game and replaces its files with the server's (/app/*,
// server/app_bundle.js). Outside the app (window.Capacitor absent) nothing here runs: the browser
// game reloads as it always did.
//
//   start      main.js calls startLiveUpdates once the level has loaded: ready() first (a bundle that
//              cannot load the island misses it and the plugin rolls back to the built-in bundle,
//              readyTimeout 30 s in app/capacitor.config.json, and blocks it), then one check against /app/latest.json.
//   download   the new bundle is fetched and set as the next; outside a match (canSwitchNow) the
//              socket is closed and the WebView reloads into it, else it applies at the next start.
//   store      the server's bundle needs a newer app: a notice, nothing downloaded.
//   retry      a server on another protocol and nothing newer to be had: createUpdateRetry looks again by itself (#112).
//   broken     the server's bundle was rolled back here and blocked, and this bundle speaks another
//              protocol: a notice, and the Play card stays disabled.
//   iOS        the same in-process switch (#304), with two additions. Before reload() the old page
//              lets go of its WebGL contexts and gets a moment to settle (releasePage): #120 saw a
//              white page, a rollback and a blocked bundle after an in-process switch, and the old
//              page's GPU memory in the same web process is the likeliest cause (wiki
//              Research-iOS-live-update-reload). And a switch that rolls back anyway gets one more
//              chance at the next start (afterReady): the bundle is unblocked, downloaded again, set
//              as the next and RESTART_TEXT asks the player to close and reopen the app. A bundle that
//              also fails at a start stays blocked. And it checks only when the app starts: a redeploy during
//              play reloads the same files without a check (SKIP_CHECK_KEY); another protocol still checks.
//   update     an optional `update` in the options is the page's J00b (#273): {askAbove, decided(), confirm(bytes), begin({total, bundleId}),
//              progress({done, total}), end('done' | 'declined' | 'failed')}. The size is what the new manifest has that the running one has not.
//   appReload  a redeploy (onRestart) or a server on another protocol (onOutdated): a check, then
//              the new bundle, or location.reload() for a redeploy; on a protocol mismatch with no
//              new bundle a reload would bring the same old files back, so "Updating…" and Play held.
//
// The current bundle's id: getCurrentBundle() answers null for the built-in bundle, so the game
// hashes its own manifest (capawesome-live-update-manifest.json is in every bundle) the way the
// server does: the first 16 hex characters of the SHA-256 of its text. getCurrentBundle() is the
// fallback when that file cannot be read; and the bundle counts as current when either id matches
// latest (a stale or missing manifest in a downloaded bundle must not download it again and again).
// The plugin and every DOM effect come in as arguments (Node tests).

import { isApp, isIOSApp, plugin, serverBase } from './app.js';
import { PROTOCOL_VERSION } from '../net/protocol.js';

export const MANIFEST_FILE = 'capawesome-live-update-manifest.json';
export const STORE_TEXT = 'Update the app in the Play Store';
export const STORE_TEXT_IOS = 'Install a new build of the app';
export const BROKEN_TEXT = 'The server has a broken update; try again later';
export const UPDATING_TEXT = 'Updating…'; // while the app looks for the version of a server on another protocol
export const NEEDED_TEXT = 'Update needed: close and reopen the app'; // it found none, or the download failed or was put off: a new start looks again (#498)
export const RESTART_TEXT = 'Update ready: close and reopen the app';
const SHORT_TEXTS = { [STORE_TEXT]: 'Update the app', [STORE_TEXT_IOS]: 'Update the app', [BROKEN_TEXT]: 'Update failed', [RESTART_TEXT]: 'Reopen the app', [NEEDED_TEXT]: 'Reopen the app' };
/** The same in a few words, for a screen without room for the whole line (#498, J12b). */
export const shortOf = (text) => SHORT_TEXTS[text] ?? text;
export const IOS_SWITCH_KEY = 'wolfram.update.ios'; // 'try:<id>' while an in-process switch runs, 'restart:<id>' once it rolled back (#304)
export const SKIP_CHECK_KEY = 'wolfram.update.skip'; // sessionStorage, iOS: this page start is a redeploy's reload, not an app start
const SETTLE_MS = 300; // iOS: the old page's wait between letting go of its WebGL contexts and reload()

/**
 * What to do with the server's latest bundle. Rules, in order: no latest → none; the app is
 * older than the bundle needs → store; it is the current bundle → none; it was rolled back
 * here → broken when this bundle speaks another protocol, else none; otherwise download.
 * @returns {{action: 'none' | 'download' | 'store' | 'broken'}}
 */
export function decideUpdate({ current, latest, blocked, shell, protocol }) {
  if (!latest) return { action: 'none' };
  if (shell < latest.minShell) return { action: 'store' };
  if (latest.bundleId === current) return { action: 'none' };
  if (blocked.includes(latest.bundleId)) return { action: latest.protocol !== protocol ? 'broken' : 'none' };
  return { action: 'download' };
}

/** The JSON of /app/latest.json when it has the expected shape, else null. */
function latestOf(json) {
  if (!json || typeof json !== 'object') return null;
  const { bundleId, url, protocol, minShell } = json;
  if (typeof bundleId !== 'string' || !bundleId || typeof url !== 'string' || !url) return null;
  return { bundleId, url, protocol, minShell: Number(minShell) || 0 };
}

/**
 * The bytes a download brings: the files of the new manifest that the running bundle does not have (same path and checksum). When the running
 * manifest cannot be read it is all of them, which is the most it can be; null when the new one cannot be read (the size is unknown: the page asks anyway).
 */
export async function downloadSize({ fetchJson, fetchText, url }) {
  try {
    const items = await fetchJson(url);
    if (!Array.isArray(items)) return null;
    let have = [];
    try { have = JSON.parse(await fetchText?.(`./${MANIFEST_FILE}`)); } catch { have = []; }
    const known = new Set((Array.isArray(have) ? have : []).map((i) => `${i.href}#${i.checksum}`));
    return items.filter((i) => !known.has(`${i.href}#${i.checksum}`)).reduce((n, i) => n + (Number(i.sizeInBytes) || 0), 0);
  } catch {
    return null;
  }
}

/** The id of the running bundle, from its own manifest file (as server/app_bundle.js computes it), or null. */
export async function ownBundleId({ fetchText, digest }) {
  try {
    const text = await fetchText(`./${MANIFEST_FILE}`);
    if (typeof text !== 'string') return null;
    const hash = new Uint8Array(await digest('SHA-256', new TextEncoder().encode(text)));
    return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
  } catch {
    return null;
  }
}

/**
 * Reads the plugin's state, fetches `${base}/app/latest.json` and acts on decideUpdate: on
 * download the bundle is downloaded and set as the next. A failed fetch counts as no latest; a
 * rejected download leaves everything as it was.
 * @param {{ownId?: () => Promise<string|null>}} opts  the running bundle's own id (ownBundleId), else getCurrentBundle's
 * @returns {Promise<{action: string, bundleId?: string}>}
 */
export async function checkForUpdate({ LiveUpdate, fetchJson, fetchText = null, protocol, base, ownId = async () => null, update = null }) {
  const { bundleId: reported = null } = (await LiveUpdate.getCurrentBundle()) ?? {};
  const { bundleIds: blocked = [] } = (await LiveUpdate.getBlockedBundles()) ?? {};
  const { versionCode } = (await LiveUpdate.getVersionCode()) ?? {};
  if (!Number.isFinite(Number(versionCode ?? NaN))) console.warn('live update: the app did not say its version code; it counts as new enough:', versionCode);
  let latest = null;
  try { latest = latestOf(await fetchJson(`${base}/app/latest.json`)); } catch { latest = null; }
  // Current when either id matches: the plugin's is authoritative for a downloaded bundle (its own
  // manifest file may be missing or not byte-identical); the own one covers the built-in bundle (null).
  const own = await ownId();
  const current = latest && (own === latest.bundleId || reported === latest.bundleId) ? latest.bundleId : own ?? reported;
  const { action } = decideUpdate({ current, latest, blocked: blocked ?? [], shell: Number(versionCode), protocol });
  if (action !== 'download') return { action };
  if (update) {
    const total = await downloadSize({ fetchJson, fetchText, url: latest.url });
    update.decided?.();
    if ((total === null || total > (update.askAbove ?? Infinity)) && !(await update.confirm?.(total, latest.bundleId))) { update.end?.('declined'); return { action: 'none', declined: true }; } // an unknown size asks too
    update.begin?.({ total: total ?? 0, bundleId: latest.bundleId });
    let listener = null;
    try { listener = await LiveUpdate.addListener?.('downloadBundleProgress', (e) => update.progress?.({ done: e?.downloadedBytes ?? 0, total: e?.totalBytes || total || 0 })); } catch { listener = null; }
    try {
      await LiveUpdate.downloadBundle({ artifactType: 'manifest', bundleId: latest.bundleId, url: latest.url });
    } catch (err) {
      console.warn('live update: the download failed:', err);
      update.end?.('failed');
      return { action: 'none' };
    } finally { try { await listener?.remove?.(); } catch { /* gone already */ } }
    if (total) update.progress?.({ done: total, total });
    update.end?.('done');
  } else try {
    await LiveUpdate.downloadBundle({ artifactType: 'manifest', bundleId: latest.bundleId, url: latest.url });
  } catch (err) {
    console.warn('live update: the download failed:', err);
    return { action: 'none' };
  }
  await LiveUpdate.setNextBundle({ bundleId: latest.bundleId });
  return { action, bundleId: latest.bundleId };
}

/** Whether the WebView may reload now: not while this page is waiting for, in or at the end of a match. */
export function canSwitchNow(lobbyState) {
  return lobbyState === null || lobbyState === 'idle' || lobbyState === 'full';
}

// Per plugin object: ready() once, one check at a time (appReload waits for the start-up check
// rather than downloading twice), and the bundle set as the next (a later re-download of the same
// bundle may be refused, yet the switch is still due).
const readyOf = new WeakMap();
const checking = new WeakMap();
const nextSet = new WeakMap();
const switching = new WeakMap();

function ensureReady(LiveUpdate, g) {
  if (!readyOf.has(LiveUpdate)) {
    readyOf.set(LiveUpdate, Promise.resolve().then(() => LiveUpdate.ready()).then(async (res) => {
      try { await afterReady(LiveUpdate, g, res); } catch (err) { console.warn('live update: after ready():', err); }
      return true;
    }, (err) => {
      console.warn('live update: ready() failed:', err);
      return false;
    }));
  }
  return readyOf.get(LiveUpdate);
}

function defaults(g) {
  return {
    fetchJson: async (url) => {
      const res = await g.fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.json();
    },
    fetchText: async (url) => {
      const res = await g.fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      return res.text();
    },
    digest: (alg, data) => g.crypto.subtle.digest(alg, data),
  };
}

/** Which files this app runs, for the speed log (#422): their id, as /app/latest.json has the server's. The plugin knows a downloaded bundle, the app's own manifest the built-in one. Null outside the app, or when neither tells. */
export async function runningBundle(g = globalThis) {
  if (!isApp(g)) return null;
  try {
    const { bundleId } = await plugin('LiveUpdate', g).getCurrentBundle();
    if (bundleId) return bundleId;
  } catch { /* its manifest, then */ }
  const { fetchText, digest } = defaults(g);
  return ownBundleId({ fetchText, digest });
}

/** ready(), then one check (shared with any caller while it runs); null when ready() or the check failed. */
function check(LiveUpdate, g, opts) {
  if (checking.has(LiveUpdate)) return checking.get(LiveUpdate);
  const d = { ...defaults(g), ...opts };
  const run = (async () => {
    if (!(await ensureReady(LiveUpdate, g))) return null;
    try {
      const r = await checkForUpdate({
        LiveUpdate, fetchJson: d.fetchJson, fetchText: d.fetchText, update: d.update, protocol: PROTOCOL_VERSION, base: serverBase(g),
        ownId: () => ownBundleId({ fetchText: d.fetchText, digest: d.digest }),
      });
      if (r.action === 'download') nextSet.set(LiveUpdate, r.bundleId);
      return r;
    } catch (err) {
      console.warn('live update: the check failed:', err);
      return null;
    }
  })().finally(() => { checking.delete(LiveUpdate); d.update?.decided?.(); });
  checking.set(LiveUpdate, run);
  return run;
}

/** Calls `fn` every second until the returned stop function runs (the lobby state has no event). */
function intervalWatch(fn) {
  const timer = setInterval(fn, 1000);
  timer.unref?.(); // Node (tests): a pending wait must not keep the process alive
  return () => clearInterval(timer);
}

/** Resolves once canSwitchNow(getLobbyState()) holds; `watch(fn)` runs fn repeatedly and returns a stop function. */
function untilMatchEnds(getLobbyState, watch) {
  return new Promise((resolve) => {
    const stop = watch(() => {
      if (canSwitchNow(getLobbyState())) { stop?.(); resolve(); }
    });
  });
}

/** Resolves at once, or when `busy()` no longer holds (#112). */
const untilFree = (busy, watch) => (busy?.() ? untilMatchEnds(() => (busy() ? 'playing' : null), watch) : null);

function stored(g) {
  try { return g.localStorage?.getItem(IOS_SWITCH_KEY) ?? null; } catch { return null; }
}
function store(g, value) {
  try { if (value === null) g.localStorage?.removeItem(IOS_SWITCH_KEY); else g.localStorage?.setItem(IOS_SWITCH_KEY, value); } catch { /* no storage */ }
}

/** iOS: whether this bundle applies only at the next start (its in-process switch rolled back once, #304). False on Android and in the browser. */
export function needsRestart(bundleId, g = globalThis) {
  return isIOSApp(g) && !!bundleId && stored(g) === `restart:${bundleId}`;
}

/**
 * iOS, with ready()'s answer: the bookkeeping of the in-process switch (#304). The plugin rolled back from the bundle this page
 * switched to (`try:<id>`): it blocked and deleted it, so it is unblocked to be downloaded again and applied at the next start
 * (`restart:<id>`). It rolled back from a `restart:` bundle (that start failed too): the bundle stays blocked. The bundle runs: done.
 */
export async function afterReady(LiveUpdate, g, res) {
  const value = isIOSApp(g) ? stored(g) : null;
  if (!value) return;
  const at = value.indexOf(':'), state = value.slice(0, at), id = value.slice(at + 1);
  if (res?.rollback && res.previousBundleId === id) {
    if (state !== 'try') { store(g, null); return; }
    store(g, `restart:${id}`);
    await LiveUpdate.clearBlockedBundles(); // shortcut: clears every blocked id; fine while the server offers only its latest bundle
  } else if (state === 'try' || res?.currentBundleId === id) store(g, null);
}

/**
 * iOS, before reload(): the old page lets go of its GPU memory, so the new page does not load next to it in the same web process
 * (#304). Every canvas's WebGL context is lost (a canvas without one gets one and loses it at once: harmless), then a moment to settle.
 */
async function releasePage(g) {
  for (const canvas of g.document?.querySelectorAll?.('canvas') ?? []) {
    for (const kind of ['webgl2', 'webgl']) {
      try { canvas.getContext(kind)?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* not this kind */ }
    }
  }
  await new Promise((done) => setTimeout(done, SETTLE_MS));
}

/** iOS: whether this page start is the reload after a redeploy (appReload); true once. */
function takeSkip(g) {
  try {
    const skip = g.sessionStorage?.getItem(SKIP_CHECK_KEY) === '1';
    if (skip) g.sessionStorage.removeItem(SKIP_CHECK_KEY);
    return skip;
  } catch { return false; }
}

/** One switch at a time: at a start against a server on another protocol, startLiveUpdates and appReload both ask for it. */
function switchTo(LiveUpdate, closeSocket, g, bundleId) {
  if (!switching.has(LiveUpdate)) {
    switching.set(LiveUpdate, (async () => {
      try { closeSocket(); } catch { /* already closed */ }
      if (isIOSApp(g)) {
        store(g, `try:${bundleId}`);
        await releasePage(g);
      }
      await LiveUpdate.reload();
    })().catch((err) => { switching.delete(LiveUpdate); throw err; }));
  }
  return switching.get(LiveUpdate);
}

/**
 * In the app only: ready(), then a check. A new bundle reloads at once outside a match (on iOS the
 * restart notice instead when its in-process switch rolled back before), else once the match ends; `store` and `broken` show their notice (`broken` also holds the Play card).
 * @param {{g?: object, getLobbyState: () => string|null, notice: (text: string) => void,
 *   closeSocket?: () => void, holdPlay?: () => void, fetchJson?, fetchText?, digest?}} opts
 */
export async function startLiveUpdates({ g = globalThis, getLobbyState = () => null, notice = () => {}, closeSocket = () => {}, holdPlay = () => {}, watch = intervalWatch, ...opts } = {}) {
  if (!isApp(g)) return;
  const LiveUpdate = plugin('LiveUpdate', g);
  if (!LiveUpdate) return;
  if (isIOSApp(g) && takeSkip(g)) { await ensureReady(LiveUpdate, g); opts.update?.decided?.(); return; }
  const r = await check(LiveUpdate, g, opts);
  if (!r) return;
  if (r.action === 'download') {
    // The bundle is set as the next; mid-match it is kept until the match ends, then applied.
    const apply = () => (needsRestart(r.bundleId, g) ? notice(RESTART_TEXT) : switchTo(LiveUpdate, closeSocket, g, r.bundleId));
    if (canSwitchNow(getLobbyState())) await apply();
    else untilMatchEnds(getLobbyState, watch).then(apply).catch((err) => console.warn('live update: after the match:', err));
  } else if (r.action === 'store') {
    notice(isIOSApp(g) ? STORE_TEXT_IOS : STORE_TEXT);
  } else if (r.action === 'broken') {
    notice(BROKEN_TEXT);
    holdPlay();
  }
}

/**
 * onRestart and onOutdated in the app: a check, then LiveUpdate.reload() when a bundle was set
 * (now or earlier), else location.reload(). `outdated` (a server on another protocol) with no new
 * bundle does not reload the same files: the store or broken text, else NEEDED_TEXT, and Play held; "Updating…" while it looks.
 * `busy` (#112): the page's own word on what a reload would throw away (a search, an accepted challenge, a battle); it waits for that. Without it
 * nothing is asked: after a redeploy or a protocol change the old page's match is gone.
 * Resolves to what it did when `outdated`: 'switch' | 'restart' | 'store' | 'broken' | 'declined' | 'none' (createUpdateRetry looks again).
 * iOS checks only when the app starts: a redeploy waits for a start-up check that still runs, but starts none,
 * and the page it reloads skips its own. Outside the app: location.reload(), as before.
 */
export async function appReload({ g = globalThis, notice = () => {}, closeSocket = () => {}, holdPlay = () => {}, outdated = false, reload = () => g.location.reload(), busy = null, watch = intervalWatch, ...opts } = {}) {
  const LiveUpdate = isApp(g) ? plugin('LiveUpdate', g) : null;
  if (!LiveUpdate) { reload(); return; }
  delete opts.getLobbyState;
  if (outdated) notice(UPDATING_TEXT);
  const noCheck = isIOSApp(g) && !outdated;
  const r = await (noCheck ? checking.get(LiveUpdate) : check(LiveUpdate, g, opts));
  if (r?.action === 'download' || nextSet.has(LiveUpdate)) {
    const bundleId = r?.action === 'download' ? r.bundleId : nextSet.get(LiveUpdate);
    if (needsRestart(bundleId, g)) { // iOS, its in-process switch rolled back (see the header); Play waits for the restart only when this bundle cannot talk to the server
      notice(RESTART_TEXT);
      if (outdated) holdPlay();
      return 'restart';
    }
    await untilFree(busy, watch);
    try {
      await switchTo(LiveUpdate, closeSocket, g, bundleId);
      return 'switch';
    } catch (err) {
      console.warn('live update: reload() failed:', err);
    }
  }
  if (!outdated) {
    await untilFree(busy, watch);
    if (noCheck) try { g.sessionStorage?.setItem(SKIP_CHECK_KEY, '1'); } catch { /* no storage: the reloaded page checks */ }
    reload();
    return;
  }
  notice(r?.action === 'store' ? (isIOSApp(g) ? STORE_TEXT_IOS : STORE_TEXT) : r?.action === 'broken' ? BROKEN_TEXT : NEEDED_TEXT);
  holdPlay();
  return r?.declined ? 'declined' : r?.action === 'store' || r?.action === 'broken' ? r.action : 'none'; // 'store': the page may open it (#480)
}

export const RETRY_FIRST_MS = 30000;
export const RETRY_MAX_MS = 300000;
export const RETRIED_KEY = 'wolfram.update.retried'; // sessionStorage: the bundle a retry switched to, so that one that does not solve it is not switched to again and again
/** How long until look number `attempt` (0, 1, ...): 30 s, doubling to 5 minutes, and half of it more or less: after a deploy every app waits for the same server. */
export const retryDelay = (attempt, random = Math.random) => Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** attempt) * (0.5 + random());

/**
 * In the app, while the server is on another protocol and nothing newer could be had (appReload said 'none'): looks again by itself (#112).
 * Nothing shows meanwhile: no download screen and no other text, until there is something to say. A download that the player would be asked
 * about is not begun here, but for one they said yes to (`agreed`). Nothing runs while the page is hidden or `busy`.
 *   const retry = createUpdateRetry({ waiting, busy, notice, closeSocket });
 *   retry.start()   after a look that found nothing; again while it waits changes nothing
 *   retry.stop()    it is solved, or there is nothing to wait for
 * @param {{waiting: () => boolean, busy?: () => boolean, agreed?: (bundleId: string) => boolean, askAbove?: number}} opts
 *   waiting: the server still answers on another protocol; asked again after every wait, so a retry that comes late does nothing
 */
export function createUpdateRetry({ g = globalThis, doc = g.document, waiting, busy = () => false, agreed = () => false, askAbove = Infinity, notice = () => {}, closeSocket = () => {},
  random = Math.random, setTimeout: later = (fn, ms) => setTimeout(fn, ms), clearTimeout: cancel = (t) => clearTimeout(t), ...opts }) {
  let on = false, timer = null, attempt = 0, looking = false;
  const hidden = () => doc?.visibilityState === 'hidden';
  const unset = () => { if (timer !== null) cancel(timer); timer = null; };
  const plan = () => { if (on && timer === null && !looking && !hidden()) timer = later(tick, retryDelay(attempt, random)); };
  const seen = () => { if (hidden()) unset(); else plan(); };
  function stop() { on = false; attempt = 0; unset(); doc?.removeEventListener?.('visibilitychange', seen); }

  async function tick() {
    timer = null;
    if (!waiting()) { stop(); return; }
    if (!busy()) {
      looking = true;
      try { await look(); } catch (err) { console.warn('live update: the retry failed:', err); } finally { looking = false; }
      attempt++;
    }
    plan();
  }
  async function look() {
    const LiveUpdate = isApp(g) ? plugin('LiveUpdate', g) : null;
    if (!LiveUpdate) { stop(); return; }
    let r = null, unknown = false; // unknown: the size could not be read this time, so it may be a big one
    if (!nextSet.has(LiveUpdate)) r = await check(LiveUpdate, g, { ...opts, update: { askAbove, confirm: (total, id) => { unknown = total === null; return agreed(id); } } }); // one at a time with any other look
    if (!on) return;
    if (!waiting() || (r?.declined && !unknown)) { stop(); return; }
    if (r?.action === 'store' || r?.action === 'broken') { notice(r.action === 'broken' ? BROKEN_TEXT : isIOSApp(g) ? STORE_TEXT_IOS : STORE_TEXT); stop(); return; } // only a deploy helps now, and that is a new welcome
    const bundleId = nextSet.get(LiveUpdate);
    if (!bundleId || busy() || hidden()) return; // it is kept: the next look switches
    if (needsRestart(bundleId, g)) { notice(RESTART_TEXT); stop(); return; }
    let store = null;
    try { store = g.sessionStorage ?? null; } catch { /* no storage */ }
    if (!store || store.getItem(RETRIED_KEY) === bundleId) { stop(); return; }
    store.setItem(RETRIED_KEY, bundleId);
    try { await switchTo(LiveUpdate, closeSocket, g, bundleId); stop(); } catch (err) { store.removeItem(RETRIED_KEY); throw err; }
  }
  return {
    start() { if (on) return; on = true; doc?.addEventListener?.('visibilitychange', seen); plan(); },
    stop,
  };
}
