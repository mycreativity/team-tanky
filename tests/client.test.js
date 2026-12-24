import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  backoffDelay, socketUrl, readToken, writeToken, createWakeLock, connectGame, TOKEN_KEY,
} from '../src/net/client.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';

// A fake browser: a manual clock with timers, WebSockets the test opens and closes, storage,
// document visibility and a wake lock.
function fakeWorld({ storage = new Map(), wakeLockApi = true } = {}) {
  let t = 0;
  let nextId = 1;
  const timers = new Map(); // id -> {at, fn, every}
  const sockets = [];
  class FakeSocket {
    constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); }
    send(s) { this.sent.push(JSON.parse(s)); }
    close() { this.readyState = 3; this.closedByClient = true; }
    // test side
    open() { this.readyState = 1; this.onopen?.(); }
    receive(msg) { this.onmessage?.({ data: JSON.stringify(msg) }); }
    lose(code = 1006) { this.readyState = 3; this.onclose?.({ code }); }
  }
  const docListeners = {};
  const winListeners = {};
  const document = {
    visibilityState: 'visible',
    addEventListener(type, fn) { (docListeners[type] ??= []).push(fn); },
    removeEventListener(type, fn) { docListeners[type] = (docListeners[type] ?? []).filter((f) => f !== fn); },
  };
  const window = {
    addEventListener(type, fn) { (winListeners[type] ??= []).push(fn); },
    removeEventListener(type, fn) { winListeners[type] = (winListeners[type] ?? []).filter((f) => f !== fn); },
  };
  const locks = { requests: 0, released: 0, held: null };
  const navigator = wakeLockApi ? {
    wakeLock: {
      request(kind) {
        assert.equal(kind, 'screen');
        locks.requests++;
        const listeners = [];
        const s = {
          release() { locks.released++; locks.held = null; return Promise.resolve(); },
          addEventListener(type, fn) { if (type === 'release') listeners.push(fn); },
          systemRelease() { locks.held = null; listeners.forEach((f) => f()); },
        };
        locks.held = s;
        return Promise.resolve(s);
      },
    },
  } : {};
  const store = {
    getItem: (k) => (storage instanceof Map ? storage.get(k) ?? null : storage.getItem(k)),
    setItem: (k, v) => (storage instanceof Map ? storage.set(k, v) : storage.setItem(k, v)),
  };
  const world = {
    sockets, locks, document, window, navigator, storage: store,
    get now() { return t; },
    /** Advances the clock by ms, firing due timers in order. */
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const [id, tm] of timers) if (tm.at <= end && (!best || tm.at < best[1].at)) best = [id, tm];
        if (!best) break;
        const [id, tm] = best;
        t = tm.at;
        if (tm.every) tm.at += tm.every; else timers.delete(id);
        tm.fn();
      }
      t = end;
    },
    setVisible(v) {
      document.visibilityState = v ? 'visible' : 'hidden';
      document.hidden = !v;
      (docListeners.visibilitychange ?? []).forEach((f) => f());
    },
    fire(type) { (winListeners[type] ?? []).forEach((f) => f()); },
    get last() { return sockets[sockets.length - 1]; },
    options(extra = {}) {
      return {
        url: 'ws://host/ws', WebSocket: FakeSocket, storage: store, document, window, navigator,
        now: () => t,
        setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { at: t + ms, fn }); return id; },
        clearTimeout: (id) => timers.delete(id),
        setInterval: (fn, ms) => { const id = nextId++; timers.set(id, { at: t + ms, fn, every: ms }); return id; },
        clearInterval: (id) => timers.delete(id),
        ...extra,
      };
    },
  };
  return world;
}

const flush = () => new Promise((r) => setImmediate(r));
const welcome = (state, o = {}) => ({ type: 'welcome', token: 'tok_abcdefgh12', side: 0, state, ...o });

test('backoff is 0.5 s doubling to 5 s; the socket URL follows the page', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(backoffDelay), [0.5, 1, 2, 4, 5, 5, 5]);
  assert.equal(socketUrl({ protocol: 'https:', host: 'wolfram-valley.example' }), 'wss://wolfram-valley.example/ws');
  assert.equal(socketUrl({ protocol: 'http:', host: 'localhost:8123' }), 'ws://localhost:8123/ws');
});

test('token: read and written in try/catch, malformed ones ignored', () => {
  const m = new Map();
  const s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
  assert.equal(readToken(s), null);
  assert.equal(writeToken(s, 'good_token-123'), true);
  assert.equal(m.get(TOKEN_KEY), 'good_token-123');
  assert.equal(readToken(s), 'good_token-123');
  m.set(TOKEN_KEY, 'bad token!');
  assert.equal(readToken(s), null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(readToken(throwing), null);
  assert.equal(writeToken(throwing, 'good_token-123'), false);
  assert.equal(readToken(null), null);
});

test('hello carries the stored token; a welcome stores the new one', () => {
  const w = fakeWorld({ storage: new Map([[TOKEN_KEY, 'stored_token_1']]) });
  const states = [];
  const c = connectGame(w.options({ onState: (s) => states.push(s) }));
  w.last.open();
  assert.deepEqual(w.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, token: 'stored_token_1' });
  w.last.receive(welcome('idle', { token: 'server_token_2', side: null }));
  assert.equal(w.storage.getItem(TOKEN_KEY), 'server_token_2');
  assert.deepEqual(states, ['idle']);
  assert.equal(c.send({ type: 'play' }), true);
  assert.deepEqual(w.last.sent[1], { type: 'play' });
  c.close();
  // first visit: no token
  const w2 = fakeWorld();
  connectGame(w2.options()).close;
  w2.last.open();
  assert.deepEqual(w2.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION });
  // storage that throws on every call still connects
  const w3 = fakeWorld({ storage: { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } } });
  connectGame(w3.options());
  w3.last.open();
  assert.deepEqual(w3.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION });
  w3.last.receive(welcome('idle'));
});

test('reconnects with backoff 0.5, 1, 2, 4, 5, 5 s; a welcome resets it; orders are not queued', () => {
  const w = fakeWorld();
  const conn = [];
  const c = connectGame(w.options({ onConnection: (o) => conn.push(o) }));
  assert.equal(w.sockets.length, 1);
  const gaps = [];
  for (let i = 0; i < 6; i++) {
    const n = w.sockets.length;
    const before = w.now;
    w.last.lose();
    let waited = 0;
    while (w.sockets.length === n) { w.advance(50); waited += 50; assert.ok(waited < 10000); }
    gaps.push((w.now - before) / 1000);
  }
  assert.deepEqual(gaps, [0.5, 1, 2, 4, 5, 5]);
  assert.equal(c.send({ type: 'move', ids: [1], x: 0, z: 0 }), false, 'not open: dropped, not queued');
  w.last.open();
  assert.deepEqual(w.last.sent, [{ type: 'hello', v: PROTOCOL_VERSION }], 'the dropped order is not sent once open');
  assert.equal(c.attempt, 6, 'opening alone does not reset the backoff');
  w.last.receive(welcome('playing'));
  assert.equal(c.attempt, 0);
  w.last.lose();
  w.advance(499);
  const n = w.sockets.length;
  w.advance(1);
  assert.equal(w.sockets.length, n + 1, 'back to 0.5 s after a welcome');
  w.last.open();
  assert.deepEqual(w.last.sent, [{ type: 'hello', v: PROTOCOL_VERSION, token: 'tok_abcdefgh12' }], 'nothing queued from before');
  c.close();
  const after = w.sockets.length;
  w.advance(20000);
  assert.equal(w.sockets.length, after, 'no reconnect after close()');
});

test('a dropped socket\'s late messages and close are ignored', () => {
  const w = fakeWorld();
  const snaps = [];
  const c = connectGame(w.options({ onSnap: (m) => snaps.push(m.t) }));
  const first = w.last;
  first.open();
  first.receive(welcome('playing'));
  w.setVisible(false);
  w.advance(5000);
  w.setVisible(true); // hidden 5 s: a fresh socket at once
  assert.equal(w.sockets.length, 2);
  assert.ok(first.closedByClient);
  first.receive({ type: 'snap', t: 1 });
  first.lose();
  w.advance(10000);
  assert.equal(w.sockets.length, 2, 'the stale close scheduled nothing');
  assert.deepEqual(snaps, []);
  w.last.open();
  w.last.receive({ type: 'snap', t: 2 });
  assert.deepEqual(snaps, [2]);
  c.close();
});

test('back from a locked screen: reconnects at once; a short hide keeps the socket', () => {
  const w = fakeWorld();
  const c = connectGame(w.options());
  w.last.open();
  w.last.receive(welcome('playing'));
  // a short hide (notification shade): same socket
  w.setVisible(false);
  w.advance(500);
  w.setVisible(true);
  assert.equal(w.sockets.length, 1);
  // iOS: the socket died while locked, its close comes late; returning reconnects at once
  w.setVisible(false);
  w.advance(30000);
  w.last.lose(); // the close arrives on return: a backoff timer starts...
  w.setVisible(true); // ...but visibility reconnects without waiting
  assert.equal(w.sockets.length, 2);
  w.advance(10000);
  assert.equal(w.sockets.length, 2, 'the backoff timer was cancelled');
  // a socket that still says OPEN after a long lock is replaced too
  w.last.open();
  w.last.receive(welcome('playing'));
  w.setVisible(false);
  w.advance(3000);
  w.setVisible(true);
  assert.equal(w.sockets.length, 3);
  // pageshow (back-forward cache) with a dead socket
  w.last.lose();
  w.fire('pageshow');
  assert.equal(w.sockets.length, 4);
  c.close();
});

test('back after more than 2 s hidden reconnects in any state; a 1.5 s hide keeps the socket', () => {
  // 'waiting': the stale check and the watchdog only run while playing, so the hidden time is
  // the only way back to a live socket after a lock (iOS may leave one that still says OPEN).
  const w = fakeWorld();
  const c = connectGame(w.options());
  w.last.open();
  w.last.receive(welcome('waiting'));
  w.setVisible(false);
  w.advance(1500);
  w.setVisible(true);
  assert.equal(w.sockets.length, 1, '1.5 s hidden: kept');
  w.setVisible(false);
  w.advance(3000);
  w.setVisible(true);
  assert.equal(w.sockets.length, 2, '3 s hidden: replaced');
  c.close();
  // 'ended' too, and 'playing' with the stale check out of the way
  for (const [state, extra] of [['ended', {}], ['playing', { staleMs: 1e9, watchdogMs: 1e9 }]]) {
    const v = fakeWorld();
    const d = connectGame(v.options(extra));
    v.last.open();
    v.last.receive(welcome(state));
    v.setVisible(false);
    v.advance(1500);
    v.setVisible(true);
    assert.equal(v.sockets.length, 1, `${state}: 1.5 s hidden kept`);
    v.setVisible(false);
    v.advance(3000);
    v.setVisible(true);
    assert.equal(v.sockets.length, 2, `${state}: 3 s hidden replaced`);
    d.close();
  }
});

test('watchdog: a silent playing connection is replaced; idle silence is fine', () => {
  const w = fakeWorld();
  const c = connectGame(w.options({ watchdogMs: 4000 }));
  w.last.open();
  w.last.receive(welcome('waiting'));
  w.advance(20000);
  assert.equal(w.sockets.length, 1, 'no traffic expected while waiting');
  w.last.receive(welcome('playing'));
  w.advance(3000);
  w.last.receive({ type: 'snap', t: 1 });
  w.advance(3500);
  assert.equal(w.sockets.length, 1);
  w.advance(1500);
  assert.equal(w.sockets.length, 2, 'more than 4 s without a message while playing');
  c.close();
});

test('#498: a server on another protocol during a battle: the page does not reconnect over and over', () => {
  const w = fakeWorld();
  let outdated = 0;
  const c = connectGame(w.options({ watchdogMs: 4000, onOutdated: () => { outdated++; } }));
  w.last.open();
  w.last.receive(welcome('playing', { protocol: PROTOCOL_VERSION }));
  c.reconnect(); // the deploy
  w.last.open();
  w.last.receive(welcome('playing', { protocol: PROTOCOL_VERSION + 1 }));
  const n = w.sockets.length;
  assert.equal(c.state, null, 'no battle any more');
  w.advance(60000);
  assert.equal(w.sockets.length, n, 'the watchdog leaves it alone');
  assert.equal(outdated, 1);
  c.close();
});

test('wake lock for a seated player while waiting, playing or ended; released otherwise; asked again when visible', async () => {
  const w = fakeWorld();
  const c = connectGame(w.options());
  w.last.open();
  w.last.receive(welcome('idle', { side: null }));
  await flush();
  assert.equal(w.locks.requests, 0, 'idle: no lock');
  c.keepAwake(); // the [Play] tap asks at once (a user gesture)
  await flush();
  assert.equal(w.locks.requests, 1);
  assert.ok(w.locks.held);
  w.last.receive(welcome('waiting')); // seated: the phone must not lock while waiting
  await flush();
  assert.equal(w.locks.requests, 1, 'still the same lock');
  assert.ok(w.locks.held);
  w.last.receive(welcome('playing'));
  await flush();
  assert.ok(w.locks.held);
  // the browser releases it when the page is hidden; visible again asks again
  w.locks.held.systemRelease();
  w.setVisible(false);
  w.advance(100);
  w.setVisible(true);
  await flush();
  assert.equal(w.locks.requests, 2);
  w.last.receive(welcome('ended')); // the end screen: still held, a rematch may follow
  await flush();
  assert.ok(w.locks.held);
  assert.equal(w.locks.released, 0);
  w.last.receive(welcome('idle', { side: null })); // the seat is gone
  await flush();
  assert.equal(w.locks.released, 1);
  assert.equal(w.locks.held, null);
  // a third visitor (no seat) gets none
  w.last.receive(welcome('full', { side: null }));
  await flush();
  assert.equal(w.locks.held, null);
  assert.equal(w.locks.requests, 2);
  c.close();
  // no wake lock API: nothing breaks
  const plain = createWakeLock({ navigator: {}, document: { visibilityState: 'visible' } });
  plain.set(true);
  plain.refresh();
  plain.set(false);
  // a request that rejects
  const refusing = createWakeLock({ navigator: { wakeLock: { request: () => Promise.reject(new Error('no')) } }, document: { visibilityState: 'visible' } });
  refusing.set(true);
  await flush();
  assert.equal(refusing.held, false);
});

test('after the server went away for a redeploy (1001), the next welcome calls onRestart', () => {
  const w = fakeWorld();
  let restarts = 0;
  const c = connectGame(w.options({ onRestart: () => restarts++ }));
  w.last.open();
  w.last.receive(welcome('playing'));
  w.last.lose(1006);
  w.advance(500);
  w.last.open();
  w.last.receive(welcome('playing'));
  assert.equal(restarts, 0, 'a network loss is not a restart');
  w.last.lose(1001);
  w.advance(500);
  w.last.lose(1006); // server still down
  w.advance(1000);
  assert.equal(restarts, 0);
  w.last.open();
  w.last.receive(welcome('idle'));
  assert.equal(restarts, 1);
  c.close();
});

test('the default clock is Date.now (it runs on while a phone sleeps)', () => {
  const w = fakeWorld();
  const opts = w.options();
  delete opts.now;
  const realNow = Date.now;
  let fake = 1e12;
  Date.now = () => fake;
  try {
    const c = connectGame(opts);
    w.last.open();
    w.last.receive(welcome('playing'));
    w.setVisible(false);
    fake += 5 * 60 * 1000; // five minutes asleep: only Date.now moved, not the fake timers
    w.setVisible(true);
    assert.equal(w.sockets.length, 2, 'reconnected at once');
    c.close();
  } finally {
    Date.now = realNow;
  }
});

test('coming back while playing with nothing received for 1.5 s reconnects, even without a hidden event', () => {
  const w = fakeWorld();
  const c = connectGame(w.options());
  w.last.open();
  w.last.receive(welcome('playing'));
  w.advance(1000);
  w.fire('pageshow');
  assert.equal(w.sockets.length, 1, 'recent traffic: kept');
  w.advance(1000); // 2 s since the last message, no visibilitychange seen
  w.fire('pageshow');
  assert.equal(w.sockets.length, 2);
  // waiting: no traffic expected, an open socket is kept
  w.last.open();
  w.last.receive(welcome('waiting'));
  w.advance(10000);
  w.fire('online');
  assert.equal(w.sockets.length, 2);
  c.close();
});

test("'online' after an 'offline' replaces a socket that still says OPEN, in any lobby state", () => {
  // The Wi-Fi drops longer than the server's heartbeat: the server ends the connection, but the
  // close never reaches the phone, so the socket here still says OPEN.
  for (const state of ['waiting', 'ended', 'idle']) {
    const w = fakeWorld();
    const c = connectGame(w.options());
    w.last.open();
    w.last.receive(welcome(state));
    w.fire('offline');
    w.advance(30000);
    assert.equal(w.last.readyState, 1, 'still says OPEN');
    w.fire('online');
    assert.equal(w.sockets.length, 2, `${state}: replaced`);
    assert.ok(w.sockets[0].closedByClient);
    // the flag is used up: a later 'online' with no 'offline' before it keeps the socket
    w.last.open();
    w.last.receive(welcome(state));
    w.fire('online');
    assert.equal(w.sockets.length, 2, `${state}: kept without an 'offline'`);
    c.close();
  }
});

test('the wake lock is let go after 3 min in waiting or ended; a welcome, a tap or playing takes it again', async () => {
  const w = fakeWorld();
  const c = connectGame(w.options({ watchdogMs: 1e9 }));
  w.last.open();
  w.last.receive(welcome('waiting'));
  await flush();
  assert.ok(w.locks.held, 'waiting: held');
  w.advance(2.5 * 60 * 1000);
  w.last.receive(welcome('waiting', { side: 0 })); // a lobby change (the same state) starts the time again
  w.advance(2.5 * 60 * 1000);
  await flush();
  assert.ok(w.locks.held, 'held 2.5 min after the last welcome');
  w.advance(31 * 1000);
  await flush();
  assert.equal(w.locks.held, null, 'let go after 3 min without a welcome');
  w.setVisible(false);
  w.setVisible(true);
  await flush();
  assert.equal(w.locks.held, null, 'not asked again when visible once the time ran out');
  w.last.receive(welcome('playing'));
  await flush();
  assert.ok(w.locks.held, 'playing: held');
  w.advance(20 * 60 * 1000);
  w.last.receive({ type: 'snap', t: 1 });
  await flush();
  assert.ok(w.locks.held, 'playing: no time limit');
  w.last.receive(welcome('ended', { rematch: [false, false] }));
  w.advance(3 * 60 * 1000 + 1000);
  await flush();
  assert.equal(w.locks.held, null, 'the end screen: let go after 3 min');
  c.keepAwake(); // the [Rematch] tap
  await flush();
  assert.ok(w.locks.held, 'a tap takes it again');
  w.advance(3 * 60 * 1000 + 1000);
  await flush();
  assert.equal(w.locks.held, null, 'and for 3 min only');
  c.close();
});

test('a page that cannot move is not left dead: welcomes again, no match state of that level, onLevel not again', () => {
  const w = fakeWorld();
  const got = [];
  const calls = [];
  const c = connectGame(w.options({
    level: 'island_02', onLevel: (n) => { calls.push(n); return false; },
    onWelcome: (m) => got.push(m.state), onFull: () => got.push('full'), onSnap: () => got.push('snap'),
  }));
  w.last.open();
  w.last.receive(welcome('idle', { side: null, level: 'island_09' }));
  assert.deepEqual(calls, ['island_09']);
  assert.equal(c.moved, null);
  assert.deepEqual(got, ['idle'], 'the welcome reaches the page');
  w.last.receive(welcome('full', { side: null, level: 'island_09' }));
  w.last.receive({ type: 'full', level: 'island_09', tanks: [] });
  w.last.receive({ type: 'snap', tanks: [] });
  assert.deepEqual(calls, ['island_09'], 'not called again for the same level');
  assert.deepEqual(got.filter((x) => x !== 'snap'), ['idle', 'full'], 'lobby screens yes, its full state no');
  // a throwing onLevel counts as could not move
  const w2 = fakeWorld();
  const c2 = connectGame(w2.options({ level: 'island_02', onLevel: () => { throw new Error('no'); } }));
  w2.last.open();
  w2.last.receive(welcome('idle', { side: null, level: 'valley_01' }));
  assert.equal(c2.moved, null);
  c.close(); c2.close();
});

test('the token without storage: kept on the page for reconnects, handed to onLevel (stored false), and a carried token is used', () => {
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  const w = fakeWorld({ storage: throwing });
  const infos = [];
  const c = connectGame(w.options({ level: 'island_02', onLevel: (n, info) => { infos.push(info); return true; } }));
  w.last.open();
  assert.deepEqual(w.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, level: 'island_02' }, 'the hello names the page\'s level');
  w.last.receive(welcome('waiting', { token: 'page_token_123', level: 'island_02' }));
  w.last.lose();
  w.advance(1000);
  w.last.open();
  assert.deepEqual(w.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, token: 'page_token_123', level: 'island_02' }, 'a reconnect keeps the identity');
  w.last.receive(welcome('playing', { token: 'page_token_123', level: 'valley_01' }));
  assert.deepEqual(infos, [{ token: 'page_token_123', stored: false }], 'the page must carry the token itself');
  c.close();
  // with storage the page need not carry it
  const w2 = fakeWorld();
  const infos2 = [];
  const c2 = connectGame(w2.options({ level: 'island_02', onLevel: (n, info) => { infos2.push(info); return true; } }));
  w2.last.open();
  w2.last.receive(welcome('playing', { token: 'page_token_456', level: 'valley_01' }));
  assert.deepEqual(infos2, [{ token: 'page_token_456', stored: true }]);
  c2.close();
  // the moved page (no storage) says hello with the carried token
  const w3 = fakeWorld({ storage: throwing });
  const c3 = connectGame(w3.options({ level: 'valley_01', token: 'page_token_123' }));
  w3.last.open();
  assert.deepEqual(w3.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, token: 'page_token_123', level: 'valley_01' });
  c3.close();
});

test("a page on the wrong level is moved to the match's level: onLevel once, token kept, nothing more handed on", () => {
  const w = fakeWorld();
  const got = [];
  const moved = [];
  const c = connectGame(w.options({
    level: 'island_02',
    onLevel: (name) => moved.push(name),
    onWelcome: (m) => got.push(['welcome', m.level]), onFull: () => got.push(['full']), onSnap: () => got.push(['snap']),
    onRefused: () => got.push(['refused']),
  }));
  w.last.open();
  // nobody has tapped Play: the page stays on its own island
  w.last.receive(welcome('idle', { side: null, level: null }));
  // the same level: as before
  w.last.receive(welcome('idle', { side: null, level: 'island_02' }));
  assert.deepEqual(got, [['welcome', null], ['welcome', 'island_02']]);
  assert.deepEqual(moved, []);
  assert.equal(c.moved, null);
  // the first player chose Tiny: moved once, the welcome's token stored first (the reload keeps it)
  w.last.receive(welcome('idle', { side: null, level: 'valley_01', token: 'new_token_after' }));
  assert.deepEqual(moved, ['valley_01']);
  assert.equal(c.moved, 'valley_01');
  assert.equal(w.storage.getItem(TOKEN_KEY), 'new_token_after');
  // nothing reaches the page any more: it would draw the match on the wrong island
  w.last.receive(welcome('playing', { side: 1, level: 'valley_01' }));
  w.last.receive({ type: 'full', level: 'valley_01', tanks: [] });
  w.last.receive({ type: 'snap', tanks: [] });
  w.last.receive({ type: 'refused', x: 1, z: 2 });
  assert.equal(got.length, 2, 'no welcome, full, snap or refused after the move');
  assert.deepEqual(moved, ['valley_01'], 'onLevel only once');
  c.close();

  // a full state naming another level moves the page too (a seated reconnect)
  const w2 = fakeWorld();
  const moved2 = [];
  const fulls = [];
  const c2 = connectGame(w2.options({ level: 'island_01', onLevel: (n) => moved2.push(n), onFull: (m) => fulls.push(m) }));
  w2.last.open();
  w2.last.receive({ type: 'full', level: 'island_02', tanks: [] });
  assert.deepEqual(moved2, ['island_02']);
  assert.equal(fulls.length, 0);
  c2.close();

  // a page without a level never moves
  const w3 = fakeWorld();
  const moved3 = [];
  const c3 = connectGame(w3.options({ onLevel: (n) => moved3.push(n) }));
  w3.last.open();
  w3.last.receive(welcome('idle', { side: null, level: 'valley_01' }));
  assert.deepEqual(moved3, []);
  c3.close();
});

test('issue #32: a welcome from a server on another protocol calls onOutdated and is not acted on', () => {
  const w = fakeWorld();
  let outdated = null, states = 0;
  const c = connectGame(w.options({ onOutdated: (p) => { outdated = p; }, onState: () => states++ }));
  w.last.open();
  assert.equal(w.last.sent[0].v, PROTOCOL_VERSION, 'the hello names the page\'s protocol');
  w.last.receive(welcome('idle', { protocol: PROTOCOL_VERSION }));
  assert.equal(outdated, null);
  assert.equal(states, 1);
  w.last.receive(welcome('playing', { protocol: PROTOCOL_VERSION + 1 }));
  assert.equal(outdated, PROTOCOL_VERSION + 1);
  assert.equal(states, 1, 'the newer server\'s welcome is not acted on');
  c.close();
});

test('issue #114: the hello of every connection names the stamps the page holds; reconnect() opens a new socket at once', () => {
  const w = fakeWorld({ storage: new Map([[TOKEN_KEY, 'stored_token_1']]) });
  let cursor = null;
  const c = connectGame(w.options({ resume: () => cursor }));
  w.last.open();
  assert.deepEqual(w.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, token: 'stored_token_1' }, 'no cursor: no resume key');
  w.last.receive(welcome('playing'));
  cursor = { match: 'match_id_1', log: 's0', count: 41, more: 'left out' };
  const first = w.last;
  c.reconnect();
  assert.notEqual(w.last, first, 'a new socket, no backoff wait');
  assert.equal(first.closedByClient, true);
  w.last.open();
  assert.deepEqual(w.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION, token: 'tok_abcdefgh12', resume: { match: 'match_id_1', log: 's0', count: 41 } }); // the welcome's token
  // a lost connection: the cursor as it is when the new socket opens
  cursor = { match: 'match_id_1', log: 's0', count: 57 };
  w.last.lose();
  w.advance(600);
  w.last.open();
  assert.equal(w.last.sent[0].resume.count, 57);
  // a cursor that throws costs only the resume
  const w2 = fakeWorld();
  connectGame(w2.options({ resume: () => { throw new Error('x'); } }));
  w2.last.open();
  assert.deepEqual(w2.last.sent[0], { type: 'hello', v: PROTOCOL_VERSION });
  c.close();
});

test('the player journey (#267): the hello says so only when it is on, and unknown messages reach onOther', () => {
  for (const journey of [false, true]) {
    const w = fakeWorld(), other = [];
    const client = connectGame(w.options({ journey, onOther: (m) => other.push(m.type) }));
    w.sockets[0].open();
    assert.equal(w.sockets[0].sent[0].journey, journey ? 1 : undefined);
    w.sockets[0].receive({ type: 'answer', id: 1, ok: true });
    w.sockets[0].receive({ type: 'snap' });
    assert.deepEqual(other, ['answer']);
    client.close();
  }
});
