// The page's connection to the game server (server/main.js): one WebSocket at /ws carrying the
// JSON messages of src/net/protocol.js.
//
// - On every (re)connect the first message is {type: 'hello', token}, with the player's token
//   from localStorage['wolfram.token'] (absent on a first visit); the token in each welcome is
//   stored there. Both are wrapped in try/catch: a private window or blocked storage only
//   means the player gets a new identity on every visit.
// - A lost connection is retried after a backoff: 0.5 s, doubling up to 5 s (backoffDelay); it
//   is reset by a welcome, not by the socket opening, so a server that accepts and drops at
//   once is not hammered.
// - Phones: iOS Safari kills the WebSocket while the screen is locked, and may leave a socket
//   that still says OPEN but is dead. When the page becomes visible again after being hidden
//   longer than `hiddenMs` (2 s), or when it comes back (visible, 'pageshow', 'online') while
//   playing with nothing received for `staleMs` (1.5 s), or with a socket that is not open,
//   or on 'online' after an 'offline' (the Wi-Fi dropped: the server may have dropped this
//   connection while the socket here still says OPEN, in any lobby state), the socket is dropped and a new one opened at once (no backoff wait), so play resumes
//   within a second or two: the server sends a seated player the full state again. With `resume`
//   (issue #114) the hello also says which track stamps the page still holds ({match, log, count},
//   online_view.js `cursor`), and that full state brings only the later ones. Times
//   come from Date.now(), which keeps running while a phone sleeps (performance.now() may
//   not). A watchdog does the same
//   when a playing connection has received nothing for `watchdogMs` (snapshots come about 30
//   times a second while the match runs; no traffic is expected in the other states).
// - Every socket's handlers check a generation number, so a dropped socket's late close or
//   message is ignored.
// - A close with code 1001 is the server shutting down for a redeploy (server/main.js): once
//   a new connection is welcomed, onRestart is called (the page reloads: its files may have
//   changed, and the match is gone anyway).
// - Orders are not queued while disconnected: send() returns false and the order is lost.
// - The level: `level` is the level folder this page shows; the hello says it (the server
//   holds a new match until seated pages show its level). A welcome or full state naming
//   another level (the match's, chosen by the first Play: src/net/levels.js) calls
//   onLevel(that level, {token, stored}) once, after the welcome's token is stored (so the page
//   keeps its identity across the reload that follows; `stored` false means storage refused it,
//   and the page carries `token` across itself); from then on nothing more is handed to the
//   page, which would draw the match on the wrong island. When onLevel returns false (it could
//   not move), the page is not left dead: welcomes reach it again (the lobby screens work),
//   only the match state of that level stays away, and onLevel is not called again for it.
//   A welcome with level null (nobody has tapped Play yet) leaves the page on its own level.
// - The token: the stored one, else the last one a welcome gave on this page (storage may
//   refuse it), else `token` (carried across a level move by the page).
// - A screen wake lock (navigator.wakeLock, where the browser has it) is held while this page
//   has a seat (the welcome's side is 0 or 1) and the lobby state is 'waiting', 'playing' or
//   'ended', so a phone does not lock while it waits for the other player or for a rematch.
//   Outside 'playing' it is let go after `wakeIdleMs` (3 min) without a welcome or a tap, so a
//   phone left on the couch on the end screen or on "Waiting…" still turns its screen off;
//   every welcome (a lobby change, also the other player asking for a rematch) and every
//   keepAwake() starts that time again. keepAwake() asks for it straight from a tap that seats the
//   player (a user gesture: the journey's link, or ?journey=0&bot=now). It is asked for again when the page becomes visible (the
//   browser releases it when the page is hidden), unless the time ran out.
// The browser APIs are injectable, so the logic has Node tests (tests/client.test.js).

import { PROTOCOL_VERSION } from './protocol.js';

export const TOKEN_KEY = 'wolfram.token';
export const BACKOFF_FIRST = 0.5; // seconds
export const BACKOFF_MAX = 5; // seconds
const TOKEN = /^[A-Za-z0-9_-]{8,64}$/;
const OPEN = 1;
const CONNECTING = 0;

/** Seconds to wait before reconnect attempt number `attempt` (0, 1, ...): 0.5, 1, 2, 4, 5, 5, ... */
export function backoffDelay(attempt) {
  return Math.min(BACKOFF_MAX, BACKOFF_FIRST * 2 ** Math.max(0, attempt));
}

/** The WebSocket URL for a page at `loc` (window.location): ws(s)://<host>/ws, wss on an https page. */
export function socketUrl(loc) {
  return `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
}

/** localStorage, or null when the browser refuses it (reading the property itself can throw). */
export function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** The stored token, or null (none, malformed, or no storage). */
export function readToken(storage) {
  try {
    const t = storage?.getItem(TOKEN_KEY) ?? null;
    return typeof t === 'string' && TOKEN.test(t) ? t : null;
  } catch {
    return null;
  }
}

/** Stores `token`; false when the browser does not allow it. */
export function writeToken(storage, token) {
  try {
    if (!storage || typeof token !== 'string' || !TOKEN.test(token)) return false;
    storage.setItem(TOKEN_KEY, token);
    return true;
  } catch {
    return false;
  }
}

/**
 * A screen wake lock that is wanted or not: set(true) asks for one (when the page is visible),
 * set(false) lets it go, refresh() asks again after the page became visible. Silent where the
 * browser has no wake lock or refuses it.
 */
export function createWakeLock({ navigator = globalThis.navigator, document = globalThis.document } = {}) {
  let wanted = false;
  let sentinel = null;
  let asking = false;
  const visible = () => !document || document.visibilityState === undefined || document.visibilityState === 'visible';

  function ask() {
    if (!wanted || sentinel || asking || !visible() || !navigator?.wakeLock?.request) return;
    asking = true;
    let p;
    try {
      p = Promise.resolve(navigator.wakeLock.request('screen'));
    } catch {
      asking = false;
      return;
    }
    p.then((s) => {
      asking = false;
      if (!s) return;
      if (!wanted) { s.release?.().catch?.(() => {}); return; }
      sentinel = s;
      s.addEventListener?.('release', () => { if (sentinel === s) sentinel = null; });
    }, () => { asking = false; });
  }

  return {
    get held() { return !!sentinel; },
    get wanted() { return wanted; },
    set(on) {
      wanted = !!on;
      if (wanted) { ask(); return; }
      const s = sentinel;
      sentinel = null;
      try { s?.release?.()?.catch?.(() => {}); } catch { /* already released */ }
    },
    refresh() { ask(); },
  };
}

/**
 * Connects at once and keeps the connection up until close().
 * @param {object} opts
 * @param {string} opts.url
 * @param {(msg) => void} [opts.onWelcome]  every welcome
 * @param {(msg) => void} [opts.onFull]
 * @param {(msg) => void} [opts.onSnap]
 * @param {(msg) => void} [opts.onRefused]
 * @param {(state: string, msg) => void} [opts.onState]  the lobby state of each welcome
 * @param {(open: boolean) => void} [opts.onConnection]  the socket opened or was lost
 * @param {() => void} [opts.onRestart]  welcomed again after the server went away for a redeploy (1001)
 * @param {(protocol: number) => void} [opts.onOutdated]  welcomed by a server on another PROTOCOL_VERSION (issue #32): the page reloads
 * @param {string} [opts.level]  the level folder this page shows
 * @param {(level: string, info: {token: string|null, stored: boolean}) => boolean|void} [opts.onLevel]
 *   the match is on another level than `level` (once); return false when the page cannot move
 * @param {string} [opts.token]  the player's token when storage has none (carried across a level move)
 * @param {() => ({match: string, log: string, count: number} | null)} [opts.resume]  asked at every hello: the track stamps
 *   the page holds (protocol.js hello `resume`), or null
 * The rest are the browser's own by default (tests pass fakes): WebSocket, storage,
 * setTimeout, clearTimeout, setInterval, clearInterval, now (ms, Date.now), document, navigator,
 * window (for 'pageshow', 'online' and 'offline'), wakeLock; and hiddenMs, staleMs, watchdogMs, wakeIdleMs.
 * @returns {{send(msg): boolean, close(): void, resume(): void, reconnect(): void, keepAwake(): void, readonly state: string|null,
 *   readonly connected: boolean, readonly attempt: number}}
 */
export function connectGame({
  url, onWelcome, onFull, onSnap, onRefused, onState, onConnection, onRestart, onOutdated, level = null, onLevel, token: carried = null, resume: held = null,
  ranks = 0, // #452: how many ranks the journey's page knows
  camos = 0, // #472: and how many camos
  insignia = 0, // ... and insignia
  emotes = 0, // ... and emotes (#503)
  journey = false, // #267: the page runs the player journey; the hello says so and the server answers as for one
  onOther, // (msg) => void: every message type this file does not know (the journey's, src/net/journey_protocol.js)
  levels = null, built = null, // #500: the names of the levels the page has the files of, and () => the one it has built (or null)
  app = null, // #480: () => the version of the page's files ('' while it is not known), sent in every hello
  profile = () => null, // issue #109: the player's {name, avatar} (src/ui/profile_store.js), sent in every hello
  WebSocket: WS = globalThis.WebSocket, storage = defaultStorage(),
  setTimeout: later = globalThis.setTimeout.bind(globalThis), clearTimeout: cancel = globalThis.clearTimeout.bind(globalThis),
  setInterval: every = globalThis.setInterval.bind(globalThis), clearInterval: stopEvery = globalThis.clearInterval.bind(globalThis),
  now = () => Date.now(), document = globalThis.document, navigator = globalThis.navigator,
  window: win = globalThis.window, wakeLock = createWakeLock({ navigator, document }),
  hiddenMs = 2000, staleMs = 1500, watchdogMs = 4000, wakeIdleMs = 3 * 60 * 1000,
}) {
  let ws = null;
  let gen = 0;
  let attempt = 0;
  let timer = null;
  let closed = false;
  let state = null;
  let lastMessage = now();
  let hiddenAt = null;
  let restarted = false; // the last close was the server's 1001
  let wakeTimer = null; // lets the wake lock go outside 'playing'
  let wentOffline = false; // an 'offline' event since the last resume
  let moved = null; // the match's level, once it turned out not to be this page's
  let unmovable = null; // a level onLevel could not move to: its match state stays away
  let lastToken = TOKEN.test(carried ?? '') ? carried : null; // the last token known on this page
  let tokenStored = false; // whether storage took the last welcome's token

  function connect() {
    timer = null;
    const my = ++gen;
    let sock;
    try {
      sock = new WS(url);
    } catch {
      schedule();
      return;
    }
    ws = sock;
    sock.onopen = () => {
      if (my !== gen) return;
      lastMessage = now();
      const token = readToken(storage) ?? lastToken;
      const hello = token ? { type: 'hello', token, v: PROTOCOL_VERSION } : { type: 'hello', v: PROTOCOL_VERSION };
      if (level !== null) hello.level = level;
      let have = null;
      try { have = held?.() ?? null; } catch { /* no cursor: every stamp again */ }
      if (have) hello.resume = { match: have.match, log: have.log, count: have.count };
      if (journey) { hello.journey = 1; hello.ranks = ranks; hello.camos = camos; hello.insignia = insignia; hello.emotes = emotes; }
      if (levels) hello.levels = levels;
      const shown = built?.();
      if (shown) hello.level = shown;
      if (app) hello.app = app();
      const p = profile();
      if (p) hello.profile = p;
      sock.send(JSON.stringify(hello));
      onConnection?.(true);
    };
    sock.onmessage = (e) => {
      if (my !== gen) return;
      lastMessage = now();
      let msg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg && typeof msg === 'object') dispatch(msg);
    };
    sock.onclose = (e) => {
      if (my !== gen) return;
      ws = null;
      if (e?.code === 1001) restarted = true;
      onConnection?.(false);
      schedule();
    };
    sock.onerror = () => {}; // a close follows
  }

  /** Whether `msg` names a level other than this page's (then onLevel, once, and nothing more). */
  function elsewhere(msg) {
    if (moved !== null) return true;
    if (level === null || typeof msg.level !== 'string' || msg.level === '' || msg.level === level) return false;
    if (msg.level === unmovable) return msg.type !== 'welcome'; // could not move there: lobby screens only
    moved = msg.level;
    let ok;
    try { ok = onLevel?.(moved, { token: lastToken, stored: tokenStored }); } catch { ok = false; }
    if (ok === false) { unmovable = moved; moved = null; return msg.type !== 'welcome'; }
    return true;
  }

  function dispatch(msg) {
    if (moved !== null) return; // the page is on its way to the match's level
    switch (msg.type) {
      case 'welcome':
        attempt = 0;
        if (typeof msg.token === 'string' && TOKEN.test(msg.token)) lastToken = msg.token;
        tokenStored = writeToken(storage, msg.token);
        if (Number.isSafeInteger(msg.protocol) && msg.protocol !== PROTOCOL_VERSION) { state = null; wake(false); onOutdated?.(msg.protocol); return; } // a new server: reload (issue #32). The battle is over: a state left at 'playing' would have the watchdog reconnect every few seconds (#498)
        if (elsewhere(msg)) return;
        state = msg.state ?? null;
        wake((msg.side === 0 || msg.side === 1) && (state === 'waiting' || state === 'playing' || state === 'ended'));
        if (restarted) { restarted = false; onRestart?.(); }
        onWelcome?.(msg);
        onState?.(state, msg);
        break;
      case 'full': if (!elsewhere(msg)) onFull?.(msg); break;
      case 'snap': onSnap?.(msg); break;
      case 'refused': onRefused?.(msg); break;
      default: onOther?.(msg); break;
    }
  }

  /** Wants the wake lock or not; outside 'playing' only for wakeIdleMs from now. */
  function wake(on) {
    if (wakeTimer !== null) { cancel(wakeTimer); wakeTimer = null; }
    wakeLock.set(on);
    if (on && state !== 'playing') {
      wakeTimer = later(() => { wakeTimer = null; if (state !== 'playing') wakeLock.set(false); }, wakeIdleMs);
    }
  }

  function schedule() {
    if (closed || timer !== null) return;
    timer = later(connect, backoffDelay(attempt++) * 1000);
  }

  /** Forgets the current socket (its handlers go stale) and closes it. */
  function drop() {
    gen++;
    const old = ws;
    ws = null;
    if (old) {
      try { old.close(); } catch { /* already closing */ }
      onConnection?.(false);
    }
  }

  function reconnectNow() {
    if (closed) return;
    if (timer !== null) { cancel(timer); timer = null; }
    drop();
    attempt = 0;
    connect();
  }

  /** The page came back (visible, pageshow, online): reconnect at once when the socket may be dead. */
  function resume() {
    if (closed) return;
    const hiddenFor = hiddenAt === null ? 0 : now() - hiddenAt;
    const offline = wentOffline;
    hiddenAt = null;
    wentOffline = false;
    wakeLock.refresh();
    if (!ws || offline) { reconnectNow(); return; } // back online: the server may have dropped us
    if (ws.readyState === CONNECTING) return;
    const stale = state === 'playing' && now() - lastMessage > staleMs; // a missed 'hidden', or a dead OPEN socket
    if (ws.readyState !== OPEN || hiddenFor > hiddenMs || stale) reconnectNow();
  }

  const onVisibility = () => {
    if (document.visibilityState === 'hidden' || document.hidden === true) {
      if (hiddenAt === null) hiddenAt = now();
    } else {
      resume();
    }
  };
  const onPageShow = () => resume();
  const onOffline = () => { wentOffline = true; };
  document?.addEventListener?.('visibilitychange', onVisibility);
  win?.addEventListener?.('pageshow', onPageShow);
  win?.addEventListener?.('online', onPageShow);
  win?.addEventListener?.('offline', onOffline);
  const watchdog = every(() => {
    if (closed || hiddenAt !== null || !ws || ws.readyState !== OPEN || state !== 'playing') return; // hidden: resume() decides
    if (now() - lastMessage > watchdogMs) reconnectNow();
  }, 1000);

  connect();

  return {
    get state() { return state; },
    get connected() { return !!ws && ws.readyState === OPEN; },
    get attempt() { return attempt; },
    /** The match's level when it is not this page's (onLevel was called), else null. */
    get moved() { return moved; },
    send(msg) {
      if (!ws || ws.readyState !== OPEN) return false;
      try {
        ws.send(JSON.stringify(msg));
        return true;
      } catch {
        return false;
      }
    },
    resume,
    /** Drops the socket and opens a new one at once (the page could not use what it was sent: online_view.js applyFull `lost`). */
    reconnect: reconnectNow,
    /** Asks for the wake lock now (a tap that seats the player: a user gesture), for wakeIdleMs outside 'playing'; the next welcome decides whether it stays. */
    keepAwake() { if (!closed) wake(true); },
    close() {
      closed = true;
      if (timer !== null) { cancel(timer); timer = null; }
      stopEvery(watchdog);
      document?.removeEventListener?.('visibilitychange', onVisibility);
      win?.removeEventListener?.('pageshow', onPageShow);
      win?.removeEventListener?.('online', onPageShow);
      win?.removeEventListener?.('offline', onOffline);
      drop();
      if (wakeTimer !== null) { cancel(wakeTimer); wakeTimer = null; }
      wakeLock.set(false);
    },
  };
}
