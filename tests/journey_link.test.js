// The journey's connection (#268, src/journey/link.js) against the real server, and with a socket of our own for what a server does not
// do on demand: silence, a redeploy, a battle's room (#269).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { testDb } from './helpers/db.js';
import { startServer } from '../server/main.js';
import { connectGame } from '../src/net/client.js';
import { createLink } from '../src/journey/link.js';
import { CAMOS, STICKERS } from '../src/journey/data/looks.js';
import { catalogOf } from '../src/journey/data/progress.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel();
const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];

/** connectGame; until #267 is merged with its two options (`journey`, `onOther`), they are added here around the socket. */
function connect(opts) {
  if (connectGame.toString().includes('onOther')) return connectGame(opts);
  const known = ['welcome', 'full', 'snap', 'refused'];
  function Shim(url) {
    const ws = new opts.WebSocket(url);
    const send = ws.send.bind(ws);
    ws.send = (text) => { const m = JSON.parse(text); send(JSON.stringify(m.type === 'hello' ? { ...m, journey: 1 } : m)); };
    ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (!known.includes(m.type)) opts.onOther(m); });
    return ws;
  }
  return connectGame({ ...opts, WebSocket: Shim });
}

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const when = (link, type, pred = () => true) => new Promise((resolve) => { const off = link.on(type, (v) => { if (pred(v)) { off(); resolve(v); } }); });
const online = (link) => (link.conn === 'online' ? null : when(link, 'conn', (c) => c === 'online'));
const quiet = { document: null, navigator: null, window: null };

test('with the real server: hello, making a player, asks, a push to the other phone, offline and back', async (t) => {
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, db: await testDb(t) });
  const url = `ws://127.0.0.1:${server.port}/ws`;
  const storage = memory(), links = [];
  const link = (s) => { const l = createLink({ url, connect, WebSocket, storage: s, ...quiet }); links.push(l); return l; };
  t.after(async () => { for (const l of links) l.close(); await server.close(); });

  const a = link(storage);
  assert.equal(a.conn, 'connecting');
  assert.deepEqual(await a.ask('player.get'), { ok: false, error: 'offline' }, 'not queued');
  const w = await when(a, 'welcome');
  assert.deepEqual([w.state, w.player, w.token], ['hub', null, storage.getItem('wolfram.token')]);
  await online(a);
  assert.deepEqual(await a.ask('player.get'), { ok: false, error: 'no-player' });
  const made = await a.ask('player.create', { name: 'Marten' });
  assert.deepEqual([made.ok, made.player.name, 'id' in made, 'type' in made], [true, 'Marten', false, false]);

  const b = link(storage);
  assert.deepEqual((await when(b, 'welcome')).player, made.player);
  await online(b);
  const push = when(a, 'player');
  const [one, two] = await Promise.all([b.ask('loadout.set', { loadout: row('light') }), b.ask('loadout.set', { loadout: row() })]);
  assert.deepEqual([one.ok, two.error], [true, 'empty'], 'each answer to its own ask');
  assert.deepEqual((await push).player.loadout, row('light'));

  const again = when(a, 'welcome');
  const lost = a.ask('player.get');
  a.retry();
  assert.equal((await lost).error, 'offline');
  assert.deepEqual((await again).player.loadout, row('light'));
});

// --- a socket of our own ---

function world(opts = {}) {
  const env = { sockets: [], timers: new Map(), seen: [], t: 0, n: 0 };
  class FakeSocket {
    constructor() { this.readyState = 0; this.sent = []; this.ears = []; env.sockets.push(this); }
    addEventListener(type, fn) { this.ears.push([type, fn]); }
    send(text) { this.sent.push(JSON.parse(text)); }
    fire(type, e) { for (const [k, fn] of this.ears) if (k === type) fn(e); this[`on${type}`]?.(e); }
    open() { this.readyState = 1; this.fire('open', {}); }
    get(msg) { this.fire('message', { data: JSON.stringify(msg) }); }
    close(code = 1000) { if (this.readyState === 3) return; this.readyState = 3; this.fire('close', { code }); }
  }
  const setTimeout = (fn, ms) => { env.timers.set(++env.n, { fn, at: env.t + ms }); return env.n; };
  env.pass = (ms) => {
    const end = env.t + ms;
    for (;;) {
      const due = [...env.timers].filter(([, x]) => x.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      env.timers.delete(due[0]);
      env.t = due[1].at;
      due[1].fn();
    }
    env.t = end;
  };
  env.link = createLink({
    url: 'ws://x/ws', connect, WebSocket: FakeSocket, storage: memory(), ...quiet, setTimeout, clearTimeout: (id) => env.timers.delete(id),
    setInterval: () => 0, clearInterval: () => {}, now: () => env.t, wakeLock: { set() {}, refresh() {} }, ...opts,
  });
  env.link.on('conn', (c) => env.seen.push(c));
  Object.defineProperty(env, 'ws', { get: () => env.sockets.at(-1) });
  env.welcome = (m) => env.ws.get({ type: 'welcome', token: 'tok_abcdefgh12', protocol: PROTOCOL_VERSION, side: null, level: null, state: 'hub', player: null, catalog: catalogOf(), battle: null, results: [], ...m });
  env.up = (m) => { env.ws.open(); env.welcome(m); };
  return env;
}

test('the hello says journey: 1 and how many ranks the page knows; no answer in 8 seconds is a timeout, and a dead socket is replaced', async () => {
  const env = world();
  env.up();
  assert.deepEqual([env.ws.sent[0].type, env.ws.sent[0].journey, env.ws.sent[0].ranks], ['hello', 1, 15], 'without `ranks` the server tells it of ten (#452)');
  assert.deepEqual([env.ws.sent[0].camos, env.ws.sent[0].insignia], [CAMOS.length, STICKERS.length], 'without them the server takes it for an app from before #472');
  const first = env.link.ask('player.get');
  env.pass(8000);
  assert.deepEqual(await first, { ok: false, error: 'timeout' });
  assert.equal(env.sockets.length, 2, 'nothing was heard: a new socket');
  env.up();
  const second = env.link.ask('player.get');
  env.ws.get({ type: 'catalog', catalog: {} });
  env.pass(8000);
  assert.equal((await second).error, 'timeout');
  assert.equal(env.sockets.length, 2, 'the socket lives');
  env.ws.get({ type: 'answer', id: 2, ok: true }); // too late: nobody minds
});

test('a short break shows nothing; a long one is offline; it comes back by itself', async () => {
  const env = world();
  env.up();
  env.ws.close(1006);
  env.pass(600);
  env.up();
  assert.deepEqual(env.seen, ['online', 'connecting', 'online']);
  env.ws.close(1006);
  const ask = env.link.ask('player.get');
  assert.deepEqual(await ask, { ok: false, error: 'offline' });
  env.pass(1600);
  assert.equal(env.link.conn, 'offline');
  env.ws.close(1006);
  env.pass(5000);
  env.up();
  assert.equal(env.link.conn, 'online');
});

test('never reached: offline after a while, also when the server refuses at once', () => {
  const env = world();
  env.pass(7999);
  assert.equal(env.link.conn, 'connecting');
  env.pass(1);
  assert.equal(env.link.conn, 'offline');
  const no = world();
  for (let i = 0; i < 3; i++) { no.ws.close(1006); no.pass(1000); }
  assert.equal(no.link.conn, 'offline');
});

test('a redeploy is maintenance, then restart; no store is maintenance and it tries again', () => {
  const env = world();
  let restarts = 0;
  const welcomes = [];
  env.link.on('restart', () => restarts++);
  env.link.on('welcome', (w) => welcomes.push(w));
  env.up();
  env.ws.close(1001);
  assert.equal(env.link.conn, 'maintenance');
  env.pass(3000);
  assert.equal(env.link.conn, 'maintenance');
  env.up();
  assert.deepEqual([restarts, env.link.conn], [1, 'online']);
  const n = env.sockets.length;
  env.welcome({ state: 'maintenance' });
  assert.equal(env.link.conn, 'maintenance');
  assert.equal(welcomes.length, 2, 'nobody is told "no player"');
  env.pass(10000);
  assert.equal(env.sockets.length, n + 1);
  env.up();
  assert.equal(env.link.conn, 'online');
});

test('a server on another protocol: outdated, no welcome', () => {
  const env = world();
  const got = [];
  env.link.on('outdated', (p) => got.push(p));
  env.link.on('welcome', () => got.push('welcome'));
  env.up({ protocol: PROTOCOL_VERSION + 1 });
  assert.deepEqual(got, [PROTOCOL_VERSION + 1]);
});

const OLD = { protocol: PROTOCOL_VERSION + 1 };
test('a server on another protocol did answer: never offline, however long it lasts (#498)', async () => {
  const env = world(), conns = [];
  env.link.on('conn', (c) => conns.push(c));
  env.up(OLD);
  env.pass(60000);
  assert.deepEqual([env.link.conn, conns], ['old', ['old']]);
  assert.deepEqual(await env.link.ask('player.get'), { ok: false, error: 'old' });
  assert.equal(env.sockets.length, 1, 'the connection stays, nothing is tried over and over');
});

test('a deploy raises the protocol under a page that was online: maintenance while it is away, then old, not maintenance for good', () => {
  const env = world();
  let restarts = 0;
  env.link.on('restart', () => restarts++);
  env.up();
  env.ws.close(1001);
  assert.equal(env.link.conn, 'maintenance');
  env.pass(3000);
  env.up(OLD);
  env.pass(60000);
  assert.deepEqual([env.link.conn, restarts], ['old', 0]);
});

test('too old, and the connection is really lost: offline after the grace; then old again, maintenance, or online on this version', () => {
  const env = world();
  env.up(OLD);
  env.ws.close(1006);
  assert.equal(env.link.conn, 'connecting');
  env.pass(1500);
  assert.equal(env.link.conn, 'offline');
  env.pass(3000);
  env.up(OLD);
  assert.equal(env.link.conn, 'old');
  env.welcome({ state: 'maintenance' });
  assert.equal(env.link.conn, 'maintenance');
  env.pass(10000);
  env.up();
  assert.equal(env.link.conn, 'online');
});

test('the battle over the same socket: only its room\'s messages, its orders, its cursor at a reconnect; the hangar\'s go on', () => {
  const env = world();
  env.up();
  const got = [];
  const note = (name) => (a) => got.push([name, a?.state ?? a?.t ?? a]);
  const cursor = { match: 'match_id_1', log: 's0', count: 4 };
  const battle = env.link.connect({ url: 'x', level: 'valley_01', onWelcome: note('welcome'), onState: note('state'), onFull: note('full'), onSnap: note('snap'), onRefused: note('refused'), onConnection: note('conn'), resume: () => cursor });
  env.pass(0);
  env.ws.get({ type: 'found', battle: 'match_id_1', side: 0, level: 'valley_01' });
  env.welcome({ token: undefined, state: 'playing', side: 0, level: 'valley_01' });
  env.ws.get({ type: 'full', level: 'valley_01', t: 0 });
  env.ws.get({ type: 'snap', t: 1 });
  env.ws.get({ type: 'player', player: { rev: 9 } });
  assert.deepEqual(got, [['conn', true], ['welcome', 'playing'], ['state', 'playing'], ['full', 0], ['snap', 1]]);
  assert.equal(battle.state, 'playing');
  assert.equal(battle.send({ type: 'buy', kind: 'light' }), true);
  assert.deepEqual(env.ws.sent.at(-1), { type: 'buy', kind: 'light' });
  battle.reconnect();
  env.ws.open();
  assert.deepEqual(env.ws.sent[0].resume, cursor);
  assert.equal(env.ws.sent[0].token, 'tok_abcdefgh12', 'the room\'s welcome without a token keeps the player\'s own');
  battle.close();
  assert.equal(battle.send({ type: 'buy', kind: 'light' }), false);
  const n = got.length;
  env.ws.get({ type: 'snap', t: 2 });
  assert.equal(got.length, n);
});

test('a battle that connects late still gets its room: the welcome, or all of it when the match has begun', () => {
  const env = world();
  env.up();
  env.welcome({ state: 'playing', side: 0, level: 'valley_01' });
  const got = [];
  env.link.connect({ level: 'valley_01', onWelcome: (w) => got.push(w.state) }).close();
  const b = env.link.connect({ level: 'valley_01', onWelcome: (w) => got.push(w.state) });
  env.pass(0);
  assert.deepEqual(got, ['playing']);
  b.close();
  env.ws.get({ type: 'snap', t: 1 });
  const n = env.sockets.length;
  env.link.connect({ level: 'valley_01' });
  env.pass(0);
  assert.equal(env.sockets.length, n + 1, 'a new connection brings a full state');
});

test('a match on another level is told once, and its match stays away', () => {
  const env = world();
  env.up();
  const got = [];
  env.link.connect({ level: 'valley_01', onWelcome: () => got.push('welcome'), onFull: () => got.push('full'), onLevel: (l) => { got.push(l); } });
  env.welcome({ state: 'playing', side: 0, level: 'island_09' });
  env.ws.get({ type: 'full', level: 'island_09' });
  assert.deepEqual(got, ['island_09']);
});

test('after a break the hello names the battle the page is in, also while it loads; not after its result or when the page left it (#269)', async () => {
  const env = world();
  const again = () => { env.ws.close(1006); env.pass(600); env.ws.open(); const { resume } = env.ws.sent[0]; env.welcome(); return resume; };
  const found = () => env.ws.get({ type: 'found', battle: 'battle_1', side: 1, level: 'valley_01' });
  env.up();
  found();
  assert.equal(env.link.battle, 'battle_1');
  assert.deepEqual(again(), { match: 'battle_1', log: 's1', count: 0 });
  let cursor = { match: 'battle_0', log: 's0', count: 9 }; // the parked battle of before
  env.link.connect({ level: 'valley_01', resume: () => cursor });
  assert.deepEqual(again(), { match: 'battle_1', log: 's1', count: 0 });
  cursor = { match: 'battle_1', log: 's1', count: 5 };
  assert.deepEqual(again(), cursor);
  env.ws.get({ type: 'result', id: 'battle_1' });
  assert.deepEqual([again(), env.link.battle], [undefined, null]);
  found();
  env.ws.get({ type: 'search', state: 'stopped' });
  assert.equal(again(), undefined);
  found();
  env.link.leaveBattle();
  assert.equal(again(), undefined);
  const back = env.link.ask('battle.back', { battle: 'battle_1' });
  env.ws.get({ type: 'answer', id: env.ws.sent.at(-1).id, ok: true });
  await back;
  env.ws.get({ type: 'full', match: 'battle_1', side: 1 });
  assert.deepEqual(again(), cursor);
});

test('a search goes on by itself after a break, and not when it was stopped (#269)', async () => {
  const env = world();
  const asked = () => env.ws.sent.filter((m) => m.type === 'ask').map((m) => [m.do, m.vs]);
  const again = () => { env.ws.close(1006); env.pass(600); env.up(); return asked(); };
  const ask = async (what, args, answer = { ok: true }) => { const a = env.link.ask(what, args); env.ws.get({ type: 'answer', id: env.ws.sent.at(-1).id, ...answer }); return a; };
  env.up();
  await ask('search.start', { vs: 'any' });
  env.ws.get({ type: 'search', state: 'searching', elapsed: 0 });
  assert.deepEqual(again(), [['search.start', 'any']]);
  const start = env.link.ask('search.start', { vs: 'any' }), stop = env.link.ask('search.stop');
  env.ws.get({ type: 'search', state: 'searching', elapsed: 0 }); // of the start, on its way when the stop was asked
  env.ws.get({ type: 'found', battle: 'battle_1', side: 0 }); // just too late
  env.ws.get({ type: 'answer', id: env.ws.sent.at(-1).id, ok: true });
  await stop;
  assert.deepEqual([again(), env.link.battle], [[], null]);
  await start;
  await ask('search.start', { vs: 'any' });
  env.ws.get({ type: 'found', battle: 'battle_1', side: 0 });
  assert.deepEqual(again(), []);
  env.ws.get({ type: 'search', state: 'searching', elapsed: 4 }); // the other one left
  assert.deepEqual(again(), [['search.start', 'any']]);
  await ask('search.start', { vs: 'computer' }, { ok: false, error: 'in-battle' });
  assert.deepEqual(again(), []);
});

test('a search for the computer goes on after a break with its difficulty (#302)', async () => {
  const env = world();
  env.up();
  const a = env.link.ask('search.start', { vs: 'computer', difficulty: 'hard' });
  env.ws.get({ type: 'answer', id: env.ws.sent.at(-1).id, ok: true });
  await a;
  env.ws.get({ type: 'search', state: 'searching', elapsed: 0 });
  env.ws.close(1006); env.pass(600); env.up();
  const asks = env.ws.sent.filter((m) => m.type === 'ask' && m.do === 'search.start');
  assert.deepEqual([asks.at(-1).vs, asks.at(-1).difficulty], ['computer', 'hard']);
});

// #354: no PROTOCOL_VERSION bump. A page from before the rematch has no listener for the new push, and link.js is as it was.
test('a push nobody listens for is dropped: no error, and the connection stays', () => {
  const env = world();
  env.up();
  env.ws.get({ type: 'rematch', battle: 'b1', state: 'wants' });
  assert.equal(env.link.conn, 'online');
  assert.equal(env.sockets.length, 1);
  assert.equal(env.ws.readyState, 1);
});
