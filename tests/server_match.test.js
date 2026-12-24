// The game server end to end: a real server (startServer) on a free port with real `ws`
// clients, on island_01 loaded from disk. The tests reach into the server's match only to
// stage what a short test cannot play out (a tank destroyed, a crater, the result) and to
// check what the server holds; everything a player does goes over the socket.
// A match is compared by identity with assert.ok(x === y), never assert.equal: a failing
// assert.equal prints and diffs the whole match (its navigation grid too), which takes minutes.

// The helper sets RULES before rules_store clones DEFAULTS; no override test here depends on the duelStart/startMoney defaults.
import './helpers/old_opening.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { startServer, startLoop, IDLE_WAKE_MS } from '../server/main.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { SIM_DT, STAMP_FLOATS, STAMP_SIDE1, MAX_CATCHUP_STEPS } from '../src/sim/drive.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { pendingCount } from '../src/sim/build.js';
import { ORDER_EVERY, createLobby, SNAP_EVERY } from '../server/lobby.js';
import { speedAt } from '../src/world/navgrid.js';
import { visibleTo } from '../src/sim/vision.js';
import { sampleHeight } from '../src/world/level.js';
import { MAX_MESSAGE_BYTES, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { createOnlineView } from '../src/net/online_view.js';
import { AFTERMATH } from '../src/sim/aftermath.js';
import { hqMatch } from './helpers/hq.js';
import { giveWorkshop } from './helpers/workshop.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { canPlace, damageStructure, footprint, hqOf, structureMaxHp } from '../src/sim/structures.js';
import { unitAt } from '../src/sim/air_trial.js';

// A welcome without its `players` (issue #109: both seats' names and avatars, checked in tests/profile.test.js): the standing alone.
const standing = (m) => { const { players, ...rest } = m; return rest; };

const START_TANKS = 2 * (RULES.duelStart.light + RULES.duelStart.heavy); // both sides at the start
const OWN_TANKS = START_TANKS / 2; // what one player is sent at the start: the enemy's tanks are out of its vision (fog of war)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level;
before(async () => { level = await loadLevelFromDisk(ROOT, 'island_01'); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Waits until `cond()` holds (polling), or fails after `ms`. */
async function until(cond, what, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** Resolves when client `c` has closed, with its close code; fails after `ms` (no hung runner). */
function closed(c, ms = 3000) {
  return new Promise((resolve, reject) => {
    if (c.closed) { resolve(c.closeCode); return; }
    const timer = setTimeout(() => reject(new Error('timed out waiting for the connection to close')), ms);
    c.ws.once('close', (code) => { clearTimeout(timer); resolve(code); });
  });
}

/** Waits until the server's loop has stepped the match `n` more times (it is running). */
async function loopRuns(server, n = 3) {
  const match = server.lobby.match;
  const t0 = match.time;
  await until(() => match.time >= t0 + (n - 0.5) * SIM_DT, `${n} steps of the loop`);
}

/** Runs `fn(server)` against a fresh server; always closes it. */
async function withServer(opts, fn) {
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level, levelName: 'island_01', seed: 1, log: () => {}, random: () => 0, ...opts });
  try {
    await fn(server);
  } finally {
    await server.close();
  }
}

/** A test client: every message it receives, read in order with next(). */
class Client {
  static async open(port, opts) {
    const c = new Client();
    c.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`, opts);
    c.msgs = [];
    c.read = 0;
    c.waiters = new Set();
    c.closed = false;
    c.closeCode = null;
    c.ws.on('message', (data) => {
      c.msgs.push(JSON.parse(data.toString()));
      for (const w of c.waiters) w();
    });
    c.ws.on('close', (code) => { c.closed = true; c.closeCode = code; for (const w of c.waiters) w(); });
    c.ws.on('error', () => {});
    await new Promise((resolve, reject) => { c.ws.once('open', resolve); c.ws.once('error', reject); });
    return c;
  }

  send(msg) { this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg?.type === 'hello' && msg.v === undefined ? { ...msg, v: PROTOCOL_VERSION } : msg)); } // the page's hello carries its protocol (issue #32)

  /** The next message (after the ones already read) that passes `pred`; those before it count as read. */
  next(pred = () => true, what = 'a message', ms = 5000) {
    return new Promise((resolve, reject) => {
      const check = () => {
        while (this.read < this.msgs.length) {
          const m = this.msgs[this.read++];
          if (pred(m)) { done(); resolve(m); return; }
        }
        if (this.closed) { done(); reject(new Error(`closed while waiting for ${what}`)); }
      };
      const timer = setTimeout(() => { done(); reject(new Error(`timed out waiting for ${what}`)); }, ms);
      const done = () => { clearTimeout(timer); this.waiters.delete(check); };
      this.waiters.add(check);
      check();
    });
  }

  welcome(state) { return this.next((m) => m.type === 'welcome' && (!state || m.state === state), `welcome ${state ?? ''}`); }
  full() { return this.next((m) => m.type === 'full', 'full'); }
  snap(pred = () => true, what = 'a snap', ms) { return this.next((m) => m.type === 'snap' && pred(m), what, ms); }

  /** Drops the connection without a close handshake, like a phone that loses the network. */
  drop() { this.ws.terminate(); }
  close() { this.ws.close(); }
}

/** Two players in a match on `name`: a (side 0) and b (side 1), both past their first full. */
async function twoPlayers(server, name = 'island_01') {
  const a = await Client.open(server.port);
  a.send({ type: 'hello' });
  const wa = await a.welcome('idle');
  a.send({ type: 'play' });
  assert.deepEqual(standing(await a.welcome('waiting')), { type: 'welcome', token: wa.token, side: 0, state: 'waiting', level: name, protocol: PROTOCOL_VERSION });
  const b = await Client.open(server.port);
  b.send({ type: 'hello' });
  const wb = await b.welcome('idle');
  b.send({ type: 'play' });
  const pb = await b.welcome('playing');
  assert.equal(pb.side, 1);
  const pa = await a.welcome('playing');
  assert.equal(pa.side, 0);
  const fa = await a.full(), fb = await b.full();
  return { a, b, tokenA: wa.token, tokenB: wb.token, fa, fb };
}

/**
 * Stages a shell landing in the coming step (the real combat path makes the scorch mark, the crater
 * and the events): a hit that destroys `targetId`, or a miss on the ground at `at`.
 */
/** Story 14 (fog memory): enemy tanks `ids` moved next to an own tank of side 0, so side 0 sees what happens to them (and they see it). Returns that spot. */
function inSight(match, ids) {
  const own = match.tanks.find((t) => t.side === 0 && t.hp > 0);
  ids.forEach((id, i) => Object.assign(match.tanks.find((t) => t.id === id), { x: own.x + 15, z: own.z + 8 * i }));
  return { x: own.x, z: own.z };
}

function strike(match, targetId, at = null) {
  const t = match.tanks.find((k) => k.id === targetId);
  const to = at ? { x: at.x, y: sampleHeight(match.level, at.x, at.z), z: at.z } : { x: t.x, y: 1, z: t.z };
  match.shells.push({ id: match.nextId++, from: { x: t.x, y: 20, z: t.z }, to, t0: match.time, flight: 0, hit: !at, shooter: 0, target: targetId, damage: 10000 });
}

test('two players get sides 0 and 1 and snaps start', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa, fb } = await twoPlayers(server);
    for (const f of [fa, fb]) {
      assert.equal(f.tanks.length, OWN_TANKS);
      assert.deepEqual(f.scorch, []);
      assert.equal(f.result, null);
      assert.equal(f.mode, 'duel');
    }
    assert.equal(fa.side, 0);
    assert.equal(fb.side, 1);
    for (const f of [fa, fb]) for (const k of ['points', 'capture']) assert.equal(k in f, false, `no ${k} in a full state`);
    assert.deepEqual([fa.score, fb.score], [[0, 0], [0, 0]]); // #356
    // Own routes only: a sees its five tanks' routes, b its own.
    assert.deepEqual(Object.keys(fa.routes).map(Number).sort((p, q) => p - q), fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]));
    assert.deepEqual(Object.keys(fb.routes).map(Number).sort((p, q) => p - q), fb.tanks.filter((t) => t[1] === 1).map((t) => t[0]));
    // A snap every step (30 a second); the wall-clock count only loosely, as a busy
    // machine may deliver them in bunches.
    const first = await a.snap();
    const start = Date.now();
    let last = first, n = 0;
    while (Date.now() - start < 1500) {
      const s = await a.snap();
      assert.ok(Math.abs(s.t - last.t - SIM_DT) < 1e-3, `snaps ${last.t} and ${s.t} are one step apart`);
      last = s; n++;
    }
    const wall = (Date.now() - start) / 1000;
    assert.ok(n >= 15 && n <= 90, `${n} snaps in ${wall} s`);
    // Match time keeps pace with the wall clock (loosely; the fake-clock loop test is exact).
    const rate = (last.t - first.t) / wall;
    assert.ok(rate > 0.5 && rate < 1.3, `${rate} match seconds per second`);
    assert.equal(last.tanks.length, OWN_TANKS);
    a.close(); b.close();
  });
});

test('a move order changes the tank\'s dest in later snaps; each stamp arrives once', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa, fb } = await twoPlayers(server);
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const id = own[0];
    assert.equal(fa.routes[id].dest, null);
    // Each player's stamps, as its snaps deliver them after its full.
    const collector = (full, who) => {
      const got = { stamps: [...full.stamps.data], expected: full.stamps.from + full.stamps.data.length / STAMP_FLOATS };
      got.first = got.expected;
      got.collect = (s) => {
        assert.equal(s.stamps.from, got.expected, `${who}: stamps follow on without a gap or a repeat`);
        assert.equal(s.stamps.stride, STAMP_FLOATS);
        got.stamps.push(...s.stamps.data);
        got.expected += s.stamps.data.length / STAMP_FLOATS;
        return s;
      };
      return got;
    };
    const ca = collector(fa, 'a'), cb = collector(fb, 'b');
    const collect = ca.collect;
    a.send({ type: 'move', ids: [id], x: 200, z: 298 });
    const bTank = fb.tanks.find((t) => t[1] === 1);
    b.send({ type: 'move', ids: [bTank[0]], x: bTank[3] - 40, z: bTank[4] }); // b's own tank drives too: its stamps must reach b
    let s, tries = 0;
    do s = collect(await a.snap()); while (!s.routesChanged?.[id]?.dest && ++tries < 60); // a route comes in the snap after it changed (issue #114)
    const { dest, path } = s.routesChanged[id];
    assert.ok(Math.hypot(dest.x - 200, dest.z - 298) < 8.5, 'dest at the order point');
    assert.ok(path.length >= 1);
    // b sees no routes of a's tanks.
    const sb = cb.collect(await b.snap());
    assert.equal(sb.routes, undefined);
    assert.equal(sb.routesChanged?.[id], undefined);
    // The tank drives: it moves in later snaps and leaves stamps, each sent once.
    const x0 = s.tanks.find((t) => t[0] === id)[3];
    const deadline = Date.now() + 8000;
    do s = collect(await a.snap()); while (Math.abs(s.tanks.find((t) => t[0] === id)[3] - x0) <= 3 && Date.now() < deadline);
    assert.ok(Math.abs(s.tanks.find((t) => t[0] === id)[3] - x0) > 3, 'the tank moved');
    for (let i = 0; i < 5; i++) collect(await a.snap());
    // b's snaps, in order, until b has had as many stamps as its own log (story 14: each side's stamps are its own fog memory's).
    const mems = server.lobby.memories;
    while (cb.expected < mems[1].tracks.count) cb.collect(await b.snap());
    for (const [who, got, side] of [['a', ca, 0], ['b', cb, 1]]) {
      const tracks = mems[side].tracks;
      assert.ok(got.expected > got.first, `${who} got new stamps (its own tank's)`);
      assert.ok(got.expected <= tracks.count);
      assert.equal(got.stamps.length, got.expected * STAMP_FLOATS);
      for (let i = 0; i < got.stamps.length; i++) assert.ok(Math.abs(got.stamps[i] - (i % STAMP_FLOATS === 4 ? (tracks.data[i] | 0) & ~STAMP_SIDE1 : tracks.data[i])) <= 0.005, `${who}: stamp float ${i}`); // the side bit stays off the wire (#167)
    }
    // b's new stamps include its own tank's tracks, by its start.
    let mine = false;
    for (let i = cb.first * STAMP_FLOATS; i < cb.stamps.length; i += STAMP_FLOATS) if (Math.hypot(cb.stamps[i] - bTank[3], cb.stamps[i + 1] - bTank[4]) < 45) mine = true;
    assert.ok(mine, 'b got the stamps of its own driving tank');
    a.close(); b.close();
  });
});

test('a Condor online (#375): the launch over the socket; the page sees the rail, the drone with its place and the empty truck, the enemy player none of it', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa, fb } = await twoPlayers(server);
    const match = server.lobby.match, own = match.tanks.find((t) => t.side === 0);
    const truck = createTank({ id: match.nextId++, side: 0, kind: 'bomber', x: own.x, z: own.z, heading: 0 });
    // A place just past the nearest reach that an own scout stands beside, far from the enemy.
    const reach = RULES.bomber.reachMin + 2;
    const enemy = match.tanks.filter((t) => t.side === 1), far = (p) => Math.min(...enemy.map((t) => Math.hypot(t.x - p.x, t.z - p.z)));
    const at = Array.from({ length: 24 }, (_, i) => ({ x: own.x + Math.cos(i * Math.PI / 12) * reach, z: own.z + Math.sin(i * Math.PI / 12) * reach }))
      .filter((p) => speedAt(match.nav, p.x, p.z) > 0).sort((p, q) => far(q) - far(p))[0];
    match.tanks.push(truck, createTank({ id: match.nextId++, side: 0, kind: 'light', x: at.x, z: at.z, heading: 0 }));
    const page = (c, full) => {
      const v = createOnlineView(); v.applyFull(full, performance.now() / 1000);
      return () => { for (; c.read < c.msgs.length; c.read++) if (c.msgs[c.read].type === 'snap') v.applySnap(c.msgs[c.read], performance.now() / 1000); return v.frame(performance.now() / 1000); };
    };
    const mine = page(a, fa), foe = page(b, fb);
    const unit = (f) => f.units.find((u) => u.id === truck.id);
    let foeSaw = false;
    const both = (cond) => () => { const g = foe(); foeSaw ||= !!unit(g) || g.drones.some((d) => d.kind === 'bomber'); return cond(mine()); };
    await until(both((f) => unit(f)?.unfold > 0.3 && unit(f).unfold < 1 && unit(f).aboard === 1), 'the rail coming up, the drone on it', 8000);
    a.send({ type: 'launch', x: at.x, z: at.z });
    await until(both((f) => !!unit(f)?.launch), 'the waiting launch', 8000);
    let d = null;
    await until(both((f) => (d = f.drones.find((k) => k.kind === 'bomber') ?? null) && d.y > 3), 'the drone in the air', 8000);
    assert.ok(Math.hypot(d.aim.x - at.x, d.aim.z - at.z) < 0.1, 'its place, for the own side');
    await until(both((f) => unit(f).aboard === 0 && !unit(f).launch), 'the truck empty', 8000);
    assert.equal(foeSaw, false, 'the other player gets neither the truck nor its drone');
    a.close(); b.close();
  });
});

test('an Owl online (#390): its contacts over the socket, a missile at one, one mark a turn for the enemy; after a reconnect the contacts are whole within a turn', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa } = await twoPlayers(server);
    const match = server.lobby.match, own = match.tanks.find((t) => t.side === 0), R = RULES.radar;
    const add = (side, kind, x, z) => { const t = createTank({ id: match.nextId++, side, kind, x, z, heading: 0 }); if (side === 0) { t.deploy = 2; t.unfold = 1; } match.tanks.push(t); return t; };
    const owl = add(0, 'radar', own.x, own.z), viper = add(0, 'atgm', own.x, own.z);
    const spots = Array.from({ length: 48 }, (_, i) => ({ x: own.x + Math.cos(i * Math.PI / 24) * 86, z: own.z + Math.sin(i * Math.PI / 24) * 86 })).filter((p) => speedAt(match.nav, p.x, p.z) > 0 && !visibleTo(match, 0, p.x, p.z));
    assert.ok(spots.length > 1, 'ground in the fog 86 m off');
    const p = spots[0], foe = add(1, 'howitzer', p.x, p.z); foe.reload = 1e9; // it holds its place and its fire
    const q = spots.at(-1), other = add(1, 'howitzer', q.x, q.z); other.reload = 1e9;
    const news = (c, type) => { const out = []; for (const m of c.msgs) if (m.type === 'snap') for (const e of m.events) if (e.type === type) out.push({ ...e, t: m.t }); return out; };
    const at = { x: Math.round(foe.x), z: Math.round(foe.z) }, is = (e) => e.x === at.x && e.z === at.z;
    await until(() => news(a, 'contact').some(is), 'the contact', 8000);
    for (const e of news(a, 'contact')) assert.deepEqual(Object.keys(e), ['type', 'x', 'z', 't']);
    assert.ok(!JSON.stringify(a.msgs.filter((m) => m.type === 'snap').map((m) => m.tanks)).includes('howitzer'), 'the unit itself is never sent');
    a.send({ type: 'attackContact', ids: [viper.id], x: own.x, z: own.z });
    await until(() => a.msgs.some((m) => m.type === 'refused'), 'the refusal', 8000);
    assert.deepEqual(a.msgs.find((m) => m.type === 'refused'), { type: 'refused', reason: 'old', contact: true, x: own.x, z: own.z });
    a.send({ type: 'attackContact', ids: [viper.id], x: at.x + 1, z: at.z });
    await until(() => foe.hp < RULES.howitzer.hp, 'the hit', 12000);
    await until(() => news(b, 'radarSeen').length >= 3, 'three turns of the beam', 12000);
    const seen = news(b, 'radarSeen'); assert.deepEqual([seen[0].x, seen[0].z], [Math.round(owl.x), Math.round(owl.z)]);
    for (let i = 1; i < seen.length; i++) assert.ok(Math.abs(seen[i].t - seen[i - 1].t - R.turn) < 0.1, `a turn apart: ${seen[i].t - seen[i - 1].t}`);
    assert.deepEqual([news(b, 'contact'), news(a, 'radarSeen')], [[], []]);
    // away in the middle of a turn and back: within a turn both are there again
    a.close();
    const back = await Client.open(server.port);
    back.send({ type: 'hello', token: a.token ?? a.msgs.find((m) => m.type === 'welcome').token, v: PROTOCOL_VERSION });
    await until(() => back.msgs.some((m) => m.type === 'full'), 'the full', 8000);
    const full = back.msgs.find((m) => m.type === 'full');
    assert.ok(!JSON.stringify(full).includes('contact'), 'a full says nothing of contacts');
    for (const c of [at, { x: Math.round(other.x), z: Math.round(other.z) }]) {
      const first = () => news(back, 'contact').find((e) => e.x === c.x && e.z === c.z);
      await until(first, 'the contact again', 8000);
      assert.ok(first().t <= full.t + R.turn + 0.1, `within a turn: ${first().t - full.t} s`);
    }
    back.close(); b.close();
  });
});

test('orders for the other side\'s or dead or unknown tanks change nothing', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa } = await twoPlayers(server);
    const match = server.lobby.match;
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const enemy = server.lobby.match.tanks.filter((t) => t.side === 1 && t.kind === 'light').map((t) => t.id); // the page is not sent them (fog), the server knows
    // One of a's own tanks is destroyed (it leaves only a scorch mark, #294).
    const dead = own[own.length - 1];
    strike(match, dead);
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed' && e.id === dead), 'the tank destroyed');
    const scorch = JSON.stringify(match.scorch);
    assert.equal(match.scorch.length, 1, 'one scorch mark');

    const snapshot = () => JSON.stringify(match.tanks.map((t) => [t.id, t.path, t.dest, t.target]));
    const before = snapshot();
    const orders = [
      { type: 'move', ids: [enemy[0]], x: 900, z: 300 },
      { type: 'move', ids: enemy, x: 900, z: 300 },
      { type: 'move', ids: [999], x: 200, z: 298 },
      { type: 'move', ids: [dead], x: 200, z: 298 },
      { type: 'move', ids: [enemy[0]], x: 900, z: 300, side: 1 }, // the side comes from the connection
      { type: 'attack', ids: [own[0]], target: dead },
      { type: 'attack', ids: [own[0]], target: own[1] },
      { type: 'attack', ids: [own[0]], target: 999 },
      { type: 'attack', ids: [enemy[0]], target: own[0] },
      { type: 'attack', ids: [dead], target: enemy[0] },
    ];
    // One at a time, each given time to be carried out (a side gets an order every ORDER_EVERY
    // steps; the rest wait in a short queue).
    for (const o of orders) {
      a.send(o);
      for (let k = 0; k < ORDER_EVERY / 2 + 1; k++) await a.snap();
    }
    // Malformed input: nothing happens, the connection stays.
    for (const raw of ['garbage', '{', '[]', '{"type":"fly"}', '{"type":"move","ids":[1]}', '{"type":"move","ids":"all","x":1,"z":1}', 'null']) a.send(raw);
    a.ws.send(Buffer.from([1, 2, 3]), { binary: true });
    // A flood of orders does not stall the loop: snaps keep coming.
    for (let i = 0; i < 2000; i++) a.send({ type: 'move', ids: enemy, x: 900 + (i % 10), z: 300 });
    let prev = Date.now(), worst = 0;
    for (let i = 0; i < 15; i++) { await a.snap(); const now = Date.now(); worst = Math.max(worst, now - prev); prev = now; }
    assert.ok(worst < 1500, `snaps kept coming (worst gap ${worst} ms)`);
    // A message over the size cap closes that connection only; the server runs on.
    const c = await Client.open(server.port);
    c.send(`{"type":"hello","pad":"${'x'.repeat(MAX_MESSAGE_BYTES * 2)}"}`);
    await closed(c);
    await sleep(100);
    assert.equal(snapshot(), before, 'no tank got a path, a dest or a target');
    assert.equal(JSON.stringify(match.scorch), scorch, 'the scorch mark is unchanged');
    assert.equal(match.tanks.some((t) => t.id === dead), false);
    // The same connection still gives orders that count.
    a.send({ type: 'move', ids: [own[0]], x: 200, z: 298 });
    await a.snap((m) => m.routesChanged?.[own[0]] && m.routesChanged[own[0]].dest !== null, 'a valid order after the bad ones');
    assert.equal(match.tanks.filter((t) => t.side === 1).every((t) => t.dest === null && t.target === null), true);
    // A flood of real orders (each a route search across the island for four tanks) does not
    // stall the loop either.
    for (let i = 0; i < 500; i++) a.send({ type: 'move', ids: own, x: 900 + (i % 7) * 5, z: 300 - (i % 3) * 5 });
    prev = Date.now(); worst = 0;
    for (let i = 0; i < 45; i++) { await a.snap(); const now = Date.now(); worst = Math.max(worst, now - prev); prev = now; }
    assert.ok(worst < 1500, `snaps kept coming under real orders (worst gap ${worst} ms)`);
    await b.snap();
    a.close(); b.close();
  });
});

test('a dropped client reconnects with its token to the same side and receives full state including stamps, craters and scorch marks', async () => {
  await withServer({}, async (server) => {
    const { a, b, tokenA, tokenB, fa } = await twoPlayers(server);
    const match = server.lobby.match;
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const enemy = server.lobby.match.tanks.filter((t) => t.side === 1 && t.kind === 'light').map((t) => t.id); // the page is not sent them (fog), the server knows
    a.send({ type: 'move', ids: own, x: 200, z: 298 });
    await a.snap((m) => m.stamps.data.length > 0, 'stamps', 8000);
    const victim = match.tanks.find((t) => t.id === enemy[0]);
    inSight(match, enemy.slice(0, 2)); // a sees the kill
    strike(match, enemy[0]);
    strike(match, enemy[1], { x: victim.x - 6, z: victim.z });
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed'), 'the kill');
    assert.ok(match.craters.length >= 1, 'a crater');
    const mark = [match.scorch[0].x, match.scorch[0].z];

    // a drops mid-match and comes back with its token.
    a.drop();
    await sleep(300);
    const a2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA });
    assert.deepEqual(standing(await a2.welcome()), { type: 'welcome', token: tokenA, side: 0, state: 'playing', level: 'island_01', protocol: PROTOCOL_VERSION });
    const f = await a2.full();
    const count = f.stamps.data.length / STAMP_FLOATS;
    assert.equal(f.stamps.from, 0);
    assert.ok(count >= 1 && count <= match.tracks.count, 'all stamps so far');
    assert.equal(f.scorch.length, 1, 'the scorch mark of the kill');
    assert.ok(Math.abs(f.scorch[0][0] - mark[0]) < 0.01 && Math.abs(f.scorch[0][1] - mark[1]) < 0.01);
    assert.ok(f.craters.length >= 1);
    assert.equal(f.tanks.filter((t) => t[1] === 0).length, OWN_TANKS);
    // and its own money, never the enemy's. The server's loop runs on in real time, so a step of income can land between the
    // full state and this line (#127: 1 run in 3 on the x86 CI runner): the money sent is at most what it is now and at least
    // what it was two seconds of income ago.
    const moneyNow = match.money[0];
    assert.equal(f.money[1], null, 'never the enemy money');
    assert.ok(f.money[0] <= moneyNow + 0.01 && f.money[0] >= moneyNow - 2 * match.rate[0] - 0.01, `and its own money: ${f.money[0]} sent, ${moneyNow} now`);
    assert.ok(f.routes[own[0]], 'own routes in the full state');
    // Then snaps carry on from where the full state ended.
    const s = await a2.snap();
    assert.equal(s.stamps.from, count);

    // A second connection with the same token while the first is still open takes over the side too.
    const a3 = await Client.open(server.port);
    a3.send({ type: 'hello', token: tokenA });
    assert.equal((await a3.welcome()).side, 0);
    a3.close();

    // The match ends; b drops during the end screen and comes back.
    match.result = { winner: 0, reason: 'eliminated' };
    assert.equal((await a2.welcome('ended')).side, 0);
    await b.welcome('ended');
    b.drop();
    await sleep(300);
    const b2 = await Client.open(server.port), stamps = match.tracks.count; // the battle plays on (#355): the log still grows
    b2.send({ type: 'hello', token: tokenB });
    const wb = await b2.welcome();
    assert.equal(wb.side, 1);
    assert.equal(wb.state, 'ended');
    const fb = await b2.full();
    assert.deepEqual(fb.result, { winner: 0, reason: 'eliminated' });
    assert.ok(fb.scorch.some((s) => Math.abs(s[0] - mark[0]) < 0.01 && Math.abs(s[1] - mark[1]) < 0.01), 'the scorch mark, also for the other side');
    assert.ok(fb.craters.length >= 1);
    const sent = fb.stamps.data.length / STAMP_FLOATS;
    assert.ok(fb.stamps.log === 'all' && fb.stamps.from === 0 && sent >= stamps && sent <= match.tracks.count, 'after the result: the match\'s own log, all live');
    a2.close(); b2.close();
  });
});

/** Fills the match's track log with `n` stamps shaped like real ones (varied, not compressible to nothing). */
function stageStamps(match, n) {
  const data = new Float32Array((n + 1024) * STAMP_FLOATS);
  let x = 300, z = 300, h = 0, seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
  for (let i = 0; i < n; i++) {
    h += (rand() - 0.5) * 0.3;
    x += Math.cos(h) * 0.9; z += Math.sin(h) * 0.9;
    if (x < 50 || x > 950 || z < 50 || z > 950) { x = 200 + rand() * 600; z = 200 + rand() * 600; }
    const o = i * STAMP_FLOATS;
    data[o] = x; data[o + 1] = z; data[o + 2] = h;
    for (let k = 3; k < STAMP_FLOATS; k++) data[o + k] = rand() < 0.3 ? 1 : 0;
  }
  match.tracks = { count: n, data };
}

test('a reconnect late in a busy match (a full of megabytes) gets snaps again right after its full', async () => {
  await withServer({}, async (server) => {
    const { a, b, tokenA } = await twoPlayers(server);
    // A full of about 3.5 MB of stamps, compressed (the client negotiates permessage-deflate,
    // as browsers do). Counting the full itself as backlog refused every snap after it and
    // gave this connection nothing but fulls. A real match reaches that with about 1.5 MB
    // (60k stamps, 9 minutes of ten tanks driving) between two machines; in one process over
    // loopback the socket drains faster, so the test needs more to show it.
    const staged = {};
    stageStamps(staged, 150000);
    Object.assign(server.lobby.memories[0].tracks, staged.tracks); // a's own stamp log (story 14: the full sends the side's fog memory's)
    a.drop();
    await sleep(100);
    const a2 = await Client.open(server.port);
    assert.ok(a2.ws.extensions.includes('permessage-deflate'), 'compression negotiated');
    a2.send({ type: 'hello', token: tokenA });
    await a2.welcome('playing');
    const f = await a2.full();
    assert.ok(f.stamps.data.length / STAMP_FLOATS >= 150000);
    const first = await a2.snap(() => true, 'a snap within a second of the full', 1000);
    assert.equal(first.stamps.from, f.stamps.data.length / STAMP_FLOATS, 'snaps follow on from the full');
    await sleep(1000);
    const later = a2.msgs.slice(a2.read);
    assert.equal(later.filter((m) => m.type === 'full').length, 0, 'no second full');
    assert.ok(later.filter((m) => m.type === 'snap').length >= 8, `${later.filter((m) => m.type === 'snap').length} snaps in the next second`);
    a2.close(); b.close();
  });
});

test('a client joining mid-match receives the scorch marks of earlier explosions in its full state (#294)', async () => {
  await withServer({}, async (server) => {
    const { a, b, tokenA, fa } = await twoPlayers(server);
    const match = server.lobby.match;
    const enemy = server.lobby.match.tanks.filter((t) => t.side === 1 && t.kind === 'light').map((t) => t.id); // the page is not sent them (fog), the server knows
    inSight(match, [enemy[0]]);
    strike(match, enemy[0]);
    await a.snap((m) => m.events.some((e) => e.type === 'exploded'), 'the exploded event');
    assert.equal(match.scorch.length, 1);
    a.drop();
    await sleep(300);
    const a2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA });
    await a2.welcome();
    const f = await a2.full();
    assert.equal(f.scorch.length, 1);
    assert.ok(Math.abs(f.scorch[0][2] - RULES.soot.factor * RULES.light.bodyRadius) < 0.01);
    a2.close(); b.close();
  });
});

test('a felled pine (issue #33): the side that sees it gets the event and its full state has it; the side in fog learns of it only once it sees the spot', async () => {
  await withServer({}, async (server) => {
    const { a, b, tokenA, tokenB } = await twoPlayers(server);
    const match = server.lobby.match;
    const { fellableIds, fellNear } = await import('../src/sim/trees.js');
    const { visibleTo } = await import('../src/sim/vision.js');
    const ids = fellableIds(match.level);
    const pines = match.level.props.filter((p) => ids.has(p.id) && !visibleTo(match, 1, p.x, p.z));
    const drivableNear = (p) => {
      for (let r = 5; r < 12; r += 1) for (let k = 0; k < 16; k++) {
        const x = p.x + r * Math.cos(k * Math.PI / 8), z = p.z + r * Math.sin(k * Math.PI / 8);
        if (speedAt(match.nav, x, z) > 0) return { x, z };
      }
      return null;
    };
    const pine = pines.find((p) => drivableNear(p) && !visibleTo(match, 1, p.x, p.z));
    assert.ok(pine, 'a fellable pine in side 1\'s fog');
    // A side-0 tank (a Bison's view) beside it: side 0 sees it fall, side 1 does not.
    const own = match.tanks.find((t) => t.side === 0 && t.hp > 0);
    Object.assign(own, drivableNear(pine), { path: null, dest: null });
    assert.ok(visibleTo(match, 0, pine.x, pine.z) && !visibleTo(match, 1, pine.x, pine.z));
    assert.ok(fellNear(match, pine.x - 1, pine.z, 1, 0, true) >= 1, 'a Bison shell lands 1 m west of it');
    const has = (m) => m.events.some((e) => e.type === 'felled' && e.id === pine.id);
    const ea = await a.snap(has, 'a: the felled event');
    assert.equal(ea.events.find((k) => k.type === 'felled' && k.id === pine.id).dx, 1, 'away from the impact');
    for (let i = 0; i < 6; i++) assert.ok(!has(await b.snap()), 'b, in the fog, is not told');
    assert.ok(match.fallen.has(pine.id) && match.nav.fellTree, 'the sim felled it for both (fog is view only)');
    // Reconnects: a's full has it, b's does not.
    a.drop(); b.drop();
    await sleep(300);
    const a2 = await Client.open(server.port), b2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA }); b2.send({ type: 'hello', token: tokenB });
    await a2.welcome(); await b2.welcome();
    const [fa2, fb2] = await Promise.all([a2.full(), b2.full()]);
    const row = fa2.felled.find((k) => k[0] === pine.id);
    assert.ok(row, 'in a\'s full state');
    assert.deepEqual(row.slice(2), [1, 0]);
    const t = match.felled.find((k) => k.id === pine.id).t;
    assert.ok(Math.abs(row[1] - t) < 0.001, 'its start time');
    assert.ok(!fb2.felled.some((k) => k[0] === pine.id), 'not in b\'s full state: it still stands there');
    // A side-1 tank comes to see the spot: b is told, with the real start time (drawn down, not falling again).
    const foe = match.tanks.find((t) => t.side === 1 && t.hp > 0);
    Object.assign(foe, drivableNear(pine), { path: null, dest: null });
    const eb = await b2.snap(has, 'b: the felled event once it sees the spot');
    assert.ok(Math.abs(eb.events.find((k) => k.type === 'felled' && k.id === pine.id).t - t) < 0.001);
    b2.drop();
    await sleep(300);
    const b3 = await Client.open(server.port);
    b3.send({ type: 'hello', token: tokenB });
    await b3.welcome();
    assert.ok((await b3.full()).felled.some((k) => k[0] === pine.id), 'now in b\'s full state');
    a2.close(); b3.close();
  });
});

test('third visitor gets full', async () => {
  await withServer({}, async (server) => {
    const { a, b } = await twoPlayers(server);
    const c = await Client.open(server.port);
    c.send({ type: 'hello' });
    const w = await c.welcome();
    assert.equal(w.state, 'full');
    assert.equal(w.side, null);
    c.send({ type: 'play' });
    assert.equal((await c.welcome()).state, 'full');
    c.send({ type: 'move', ids: [1], x: 200, z: 298 });
    for (let i = 0; i < 4; i++) await a.snap(); // the loop ran on meanwhile
    assert.equal(c.msgs.some((m) => m.type === 'snap' || m.type === 'full'), false, 'a visitor gets no match state');
    assert.equal(server.lobby.match.tanks.find((t) => t.id === 1).dest, null);
    a.close(); b.close(); c.close();
  });
});

test('both gone 120 s ends the match', async () => {
  const clock = { t: 1000 };
  await withServer({ now: () => clock.t }, async (server) => {
    const { a, b, tokenA } = await twoPlayers(server);
    // One gone for long: the match goes on.
    a.close();
    await until(() => server.lobby.seats[0].goneSince !== null, 'a gone');
    clock.t += 500;
    for (let i = 0; i < 4; i++) await b.snap(); // the loop ran (and ticked) meanwhile
    assert.ok(server.lobby.match, 'one player left: the match stays');
    b.close();
    await until(() => server.lobby.seats[1].goneSince !== null, 'b gone');
    clock.t += 119;
    await loopRuns(server);
    const c = await Client.open(server.port);
    c.send({ type: 'hello' });
    assert.equal((await c.welcome()).state, 'full', 'not yet after 119 s');
    clock.t += 2;
    // Whoever is connected hears the lobby is free again.
    assert.equal((await c.welcome('idle')).side, null);
    assert.ok(server.lobby.match === null, 'server.lobby.match === null');
    // The old token no longer has a side; a new match can start.
    const a2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA });
    assert.deepEqual(standing(await a2.welcome()), { type: 'welcome', token: tokenA, side: null, state: 'idle', level: null, protocol: PROTOCOL_VERSION });
    a2.send({ type: 'play' });
    assert.equal((await a2.welcome('waiting')).side, 0);
    a2.close(); c.close();
  });
});

test('a silent client is dropped by the heartbeat', async () => {
  await withServer({ heartbeatMs: 100 }, async (server) => {
    const quiet = await Client.open(server.port, { autoPong: false });
    quiet.send({ type: 'hello' });
    await quiet.welcome();
    await closed(quiet);
    // A client that answers pings stays.
    const fine = await Client.open(server.port);
    fine.send({ type: 'hello' });
    await fine.welcome();
    await sleep(400);
    assert.equal(fine.closed, false);
    fine.close();
  });
});

test('rematch when both ask', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa } = await twoPlayers(server);
    const old = server.lobby.match;
    const enemy = server.lobby.match.tanks.filter((t) => t.side === 1 && t.kind === 'light').map((t) => t.id); // the page is not sent them (fog), the server knows
    inSight(old, [enemy[0]]);
    const victim = { ...old.tanks.find((t) => t.id === enemy[0]) };
    strike(old, enemy[0]);
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed'), 'the kill');
    assert.equal(old.scorch.length, 1, 'a scorch mark');
    assert.ok(speedAt(old.nav, victim.x, victim.z) > 0, 'nothing blocks the grid (#294)');
    a.send({ type: 'rematch' }); // not yet ended: nothing
    b.send({ type: 'rematch' });
    for (let i = 0; i < 3; i++) await a.snap(); // both read and ignored before the end
    assert.ok(server.lobby.match === old, 'no rematch during play');
    old.result = { winner: 0, reason: 'eliminated' };
    assert.deepEqual((await a.welcome('ended')).rematch, [false, false]);
    await b.welcome('ended');
    a.send({ type: 'rematch' });
    const wa = await a.welcome('ended');
    assert.deepEqual(wa.rematch, [true, false]);
    assert.ok(server.lobby.match === old, 'server.lobby.match === old');
    b.send({ type: 'rematch' });
    assert.equal((await a.welcome('playing')).side, 0);
    assert.equal((await b.welcome('playing')).side, 1);
    const f = await a.full();
    await b.full();
    const fresh = server.lobby.match;
    assert.ok(fresh !== old, 'fresh !== old');
    assert.ok(fresh.nav !== old.nav, 'a navigation grid of its own');
    assert.equal(f.tanks.length, OWN_TANKS);
    assert.deepEqual(f.scorch, []);
    assert.deepEqual(f.craters, []);
    assert.equal(f.stamps.data.length, 0);
    assert.equal(f.result, null);
    const s = await a.snap();
    assert.equal(s.tanks.length, OWN_TANKS);
    assert.equal(s.stamps.from, 0);
    a.close(); b.close();
  });
});

test('after the result the server plays on for both at the normal pace, then its loop rests; a stop in those seconds waits for nothing (#355)', async () => {
  await withServer({}, async (server) => {
    const { a, b } = await twoPlayers(server);
    const { lobby } = server, { match } = lobby;
    match.result = { winner: 0, reason: 'base' };
    for (const c of [a, b]) await c.welcome('ended');
    const at = performance.now();
    for (const c of [a, b]) {
      const { t } = await c.snap();
      let last;
      for (let i = 0; i < 30 / SNAP_EVERY; i++) last = await c.snap();
      assert.ok(Math.abs(last.t - t - 1) < 0.01, `${last.t - t} s of battle in a second of snapshots`);
    }
    const took = (performance.now() - at) / 1000;
    assert.ok(took > 0.9 && took < 2, `they took ${took} s`);
    match.aftermath.from -= AFTERMATH.seconds; // the rest of the seconds
    await until(() => !lobby.lingering, 'the end of those seconds');
    await sleep(50);
    const still = [match.time, a.msgs.length, b.msgs.length];
    await sleep(3 * IDLE_WAKE_MS);
    assert.deepEqual([match.time, a.msgs.length, b.msgs.length], still);
    // The rematch, decided too, and the server goes down in its seconds.
    for (const c of [a, b]) c.send({ type: 'rematch' });
    await until(() => lobby.state === 'playing', 'the rematch');
    lobby.match.result = { winner: 1, reason: 'base' };
    await until(() => lobby.lingering, 'the decision');
    const down = performance.now(), codes = Promise.all([a, b].map((c) => closed(c)));
    await server.close();
    assert.ok(performance.now() - down < 2000, `${performance.now() - down} ms`);
    assert.deepEqual(await codes, [1001, 1001]);
  });
});

test('a backed-up connection gets the full state again instead of its next snap', () => {
  // The lobby on its own, with a send that can refuse (main.js refuses snaps and fulls to a
  // socket with a long unsent backlog).
  const sent = new Map(); // conn -> messages
  let refuse = null;
  const send = (conn, msg) => {
    if (conn === refuse && (msg.type === 'snap' || msg.type === 'full')) return false;
    sent.get(conn).push(msg);
    return true;
  };
  const lobby = createLobby({ createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), now: () => 0, send, random: () => 0 });
  const a = {}, b = {};
  for (const c of [a, b]) { sent.set(c, []); lobby.open(c); lobby.message(c, { type: 'hello', token: null }); lobby.message(c, { type: 'play' }); }
  assert.equal(lobby.state, 'playing');
  const own = lobby.match.tanks.filter((t) => t.side === 0).map((t) => t.id);
  lobby.message(a, { type: 'move', ids: own, x: 200, z: 298 });
  for (let i = 0; i < 20; i++) lobby.step();
  // a backs up: its snaps are refused while the match goes on (and a scorch mark appears).
  refuse = a;
  const foe = lobby.match.tanks.find((t) => t.side === 1).id;
  inSight(lobby.match, [foe]);
  strike(lobby.match, foe);
  for (let i = 0; i < 20; i++) lobby.step();
  refuse = null;
  const before = sent.get(a).length;
  for (let i = 0; i < SNAP_EVERY; i++) lobby.step();
  const next = sent.get(a).slice(before);
  assert.equal(next.length, 1);
  assert.equal(next[0].type, 'full', 'a full in place of the snap');
  assert.equal(next[0].scorch.length, 1, 'with the scorch mark it missed the event of');
  // Issue #114: its stamps follow on from the last snap the connection took, up to the end of the log.
  const had = sent.get(a).slice(0, before).filter((m) => m.type === 'snap').at(-1);
  assert.equal(next[0].stamps.from, had.stamps.from + had.stamps.data.length / STAMP_FLOATS, 'stamps from the connection\'s cursor');
  assert.ok(next[0].stamps.from > 0 && next[0].stamps.data.length > 0, 'some before, some missed');
  assert.equal(next[0].stamps.from + next[0].stamps.data.length / STAMP_FLOATS, lobby.memories[0].tracks.count);
  for (let i = 0; i < SNAP_EVERY; i++) lobby.step();
  const after = sent.get(a).at(-1);
  assert.equal(after.type, 'snap');
  assert.equal(after.stamps.from, next[0].stamps.from + next[0].stamps.data.length / STAMP_FLOATS);
  // A seated player's repeated Play repeats only the welcome.
  const n = sent.get(b).length;
  lobby.message(b, { type: 'play' });
  assert.deepEqual(sent.get(b).slice(n).map((m) => m.type), ['welcome']);
});

/**
 * The lobby on its own (no sockets, no timers): `t` is its clock, `refuse(conn, msg)` makes
 * send() refuse a message the way main.js refuses a snap or full to a backed-up socket.
 */
function pureLobby() {
  const env = { t: 1000, refuse: () => false, sent: new Map() };
  const send = (conn, msg) => {
    if (env.refuse(conn, msg)) return false;
    env.sent.get(conn).push(msg);
    return true;
  };
  env.lobby = createLobby({ createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), now: () => env.t, send, random: () => 0 });
  /** A new connection that says hello (with `token`, or as a first visit). */
  env.join = (token = null) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, { type: 'hello', token });
    return c;
  };
  env.token = (c) => env.sent.get(c).find((m) => m.type === 'welcome').token;
  /** Two players a (side 0) and b (side 1) in a match. */
  env.match = () => {
    const a = env.join(), b = env.join();
    env.lobby.message(a, { type: 'play' });
    env.lobby.message(b, { type: 'play' });
    assert.equal(env.lobby.state, 'playing');
    return { a, b, tokenA: env.token(a), tokenB: env.token(b) };
  };
  return env;
}

test('a player who drops and comes back with its token keeps the match when the other leaves', () => {
  const env = pureLobby();
  const { lobby } = env;
  const { a, b, tokenA } = env.match();
  const match = lobby.match;
  lobby.close(a);
  const a2 = env.join(tokenA); // back, on a new connection
  lobby.close(b);
  env.t += 200;
  lobby.tick();
  assert.ok(lobby.match === match, 'a is back: one player gone keeps the match');
  assert.equal(lobby.state, 'playing');
  // Now a leaves too: both gone, counted from a's leaving.
  lobby.close(a2);
  env.t += 119;
  lobby.tick();
  assert.ok(lobby.match === match, 'not yet 120 s since both were gone');
  env.t += 2;
  lobby.tick();
  assert.ok(lobby.match === null, 'lobby.match === null');
  assert.equal(lobby.state, 'idle');
});

test('a new connection of a player that takes over from its open old one keeps the match', () => {
  const env = pureLobby();
  const { lobby } = env;
  const { a, b, tokenA } = env.match();
  const match = lobby.match;
  const a2 = env.join(tokenA); // the phone reconnects before the old socket is closed
  lobby.close(a); // the heartbeat closes the old one
  lobby.close(b);
  env.t += 200;
  lobby.tick();
  assert.ok(lobby.match === match, 'a is still there on its new connection');
  lobby.close(a2);
  env.t += 121;
  lobby.tick();
  assert.ok(lobby.match === null, 'lobby.match === null');
});

test('a reconnect between two snaps does not get the events its full already holds', () => {
  const env = pureLobby();
  const { lobby, sent } = env;
  const { b, tokenA } = env.match();
  const craters = (m) => m.events.filter((e) => e.type === 'crater').map((e) => [e.x, e.z, e.r]);
  const p = inSight(lobby.match, [lobby.match.tanks.find((t) => t.side === 1).id]); // both sides see the craters (story 14)
  const c1 = { x: p.x + 1, z: p.z + 2, r: 3 }, c2 = { x: p.x + 4, z: p.z + 5, r: 6 };
  lobby.step(); lobby.step(); // a snap
  const had = sent.get(b).length;
  // An event before the reconnect, its effect in the match.
  lobby.match.craters.push({ ...c1 });
  lobby.match.events.push({ type: 'crater', ...c1 });
  lobby.step();
  const a2 = env.join(tokenA);
  const full = sent.get(a2).find((m) => m.type === 'full');
  const r3 = (v) => Math.round(v * 1000) / 1000, t = (c) => [r3(c.x), r3(c.z), c.r];
  assert.deepEqual(full.craters, [t(c1)]);
  // An event on the next step, after the full: a2 must get that one.
  lobby.match.craters.push({ ...c2 });
  lobby.match.events.push({ type: 'crater', ...c2 });
  lobby.step(); // a snap
  const snapA2 = sent.get(a2).filter((m) => m.type === 'snap');
  assert.equal(snapA2.length, 1);
  // The tanks next to each other fight (#294: the start force is in range at once): their own craters may come too, so only c1 and c2 are looked at.
  const ours = (m) => craters(m).filter((c) => [t(c1), t(c2)].some((x) => JSON.stringify(x) === JSON.stringify(c)));
  assert.deepEqual(ours(snapA2[0]), [t(c2)], 'only the event after the full');
  assert.deepEqual(sent.get(b).slice(had).filter((m) => m.type === 'snap').flatMap(ours), [t(c1), t(c2)], 'b had no full: both, once');
  // And the snaps after that carry no old events for anyone.
  lobby.step(); lobby.step();
  const last = JSON.stringify(sent.get(a2).filter((m) => m.type === 'snap').slice(1).map(craters)); // the tanks next to each other fight: their own craters may come
  assert.ok(!last.includes(JSON.stringify(t(c1))) && !last.includes(JSON.stringify(t(c2))));
});

test('a connection backed up when the match ends still gets the result', () => {
  const env = pureLobby();
  const { lobby, sent } = env;
  const { a } = env.match();
  for (let i = 0; i < 4; i++) lobby.step();
  env.refuse = (conn, msg) => conn === a && (msg.type === 'snap' || msg.type === 'full');
  lobby.match.result = { winner: 1, reason: 'eliminated' };
  lobby.step();
  assert.equal(lobby.state, 'ended');
  env.refuse = () => false;
  const n = sent.get(a).length;
  for (let i = 0; i < 3; i++) { lobby.step(); lobby.tick(); }
  const fulls = sent.get(a).slice(n).filter((m) => m.type === 'full');
  assert.equal(fulls.length, 1, 'one full, once the socket takes it');
  assert.deepEqual(fulls[0].result, { winner: 1, reason: 'eliminated' });
  assert.equal(fulls[0].state, 'ended');
});

test('rematch during play does nothing', () => {
  const env = pureLobby();
  const { lobby, sent } = env;
  const { a, b } = env.match();
  const match = lobby.match;
  lobby.message(a, { type: 'rematch' });
  lobby.message(b, { type: 'rematch' });
  assert.ok(lobby.match === match, 'lobby.match === match');
  assert.equal(lobby.state, 'playing');
  match.result = { winner: 0, reason: 'eliminated' };
  lobby.step();
  assert.equal(lobby.state, 'ended');
  assert.deepEqual(sent.get(a).filter((m) => m.type === 'welcome').at(-1).rematch, [false, false]);
});

/**
 * The server's match loop on a fake clock: wake-ups are fired by hand, each `late` seconds
 * after the time the loop asked for (a busy machine).
 */
function fakeLoop(lobby) {
  const env = { t: 50, next: null };
  env.stop = startLoop(lobby, { monotonic: () => env.t, schedule: (fn, ms) => { env.next = { fn, ms }; return 0; }, cancel: () => {} });
  env.wake = (late = 0) => { env.t += env.next.ms / 1000 + late; env.next.fn(); };
  env.jump = (seconds) => { env.t += seconds; env.next.fn(); };
  return env;
}

test('the match loop steps 30 times a second of its clock and does not drift', () => {
  const lobby = { state: 'playing', steps: 0, step() { this.steps++; }, tick() {} };
  const loop = fakeLoop(lobby);
  assert.equal(lobby.steps, 1, 'a match starting now: one step');
  let seed = 3;
  const late = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32) * 0.004; // 0 to 4 ms late
  const t0 = loop.t, s0 = lobby.steps;
  while (loop.t - t0 < 1) loop.wake(late());
  assert.ok(Math.abs(lobby.steps - s0 - (loop.t - t0) / SIM_DT) <= 1, `${lobby.steps - s0} steps in ${loop.t - t0} s`);
  while (loop.t - t0 < 10) loop.wake(late());
  assert.ok(Math.abs(lobby.steps - s0 - (loop.t - t0) / SIM_DT) <= 1, `${lobby.steps - s0} steps in ${loop.t - t0} s: no drift`);
  // A long stall (the process was paused): a capped catch-up, the rest dropped, no burst after.
  let before = lobby.steps;
  loop.jump(10);
  assert.equal(lobby.steps - before, MAX_CATCHUP_STEPS);
  before = lobby.steps;
  loop.wake();
  assert.equal(lobby.steps - before, 1, 'one step on the next wake-up');
  loop.stop();
});

test('a lobby cleared by tick() and a new match before the next wake-up: no catch-up burst', () => {
  let clear = false;
  const lobby = { state: 'playing', steps: 0, step() { this.steps++; }, tick() { if (clear) this.state = 'idle'; } };
  const loop = fakeLoop(lobby);
  for (let i = 0; i < 10; i++) loop.wake();
  clear = true;
  loop.wake();
  clear = false;
  assert.equal(lobby.state, 'idle');
  assert.equal(loop.next.ms, IDLE_WAKE_MS);
  lobby.state = 'playing'; // two players tap Play within the idle wait
  const before = lobby.steps;
  loop.wake();
  assert.equal(lobby.steps - before, 1, 'the new match starts with one step');
  loop.stop();
});

test('a match started by tick() (the bot after the wait): one step on the next wake-up, which comes a step later', () => {
  let start = false;
  const lobby = { state: 'waiting', steps: 0, step() { this.steps++; }, tick() { if (start) this.state = 'playing'; } };
  const loop = fakeLoop(lobby);
  for (let i = 0; i < 4; i++) loop.wake();
  assert.equal(loop.next.ms, IDLE_WAKE_MS);
  start = true;
  loop.wake(); // the wait is over: tick() starts the match
  start = false;
  assert.equal(lobby.state, 'playing');
  assert.ok(loop.next.ms <= SIM_DT * 1000 + 1e-9, `the next wake-up within a step (${loop.next.ms} ms)`);
  const before = lobby.steps;
  loop.wake();
  assert.equal(lobby.steps - before, 1, 'no catch-up burst');
  loop.stop();
});

test('shutdown closes clients with 1001 going away; HTTP keep-alive outlasts Traefik\'s idle pool', async () => {
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level, seed: 1, log: () => {} });
  let closedServer = false;
  try {
    const agent = new http.Agent({ keepAlive: true });
    const headers = await new Promise((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: server.port, path: '/', agent }, (res) => { res.resume(); res.on('end', () => resolve(res.headers)); }).on('error', reject);
    });
    agent.destroy();
    assert.equal(headers['keep-alive'], 'timeout=95');
    const c = await Client.open(server.port);
    c.send({ type: 'hello' });
    await c.welcome();
    const code = closed(c);
    await server.close();
    closedServer = true;
    assert.equal(await code, 1001);
  } finally {
    if (!closedServer) await server.close();
  }
});

test('a lone player plays the computer after BOT_WAIT on the real server; the bot\'s tanks move', async () => {
  await withServer({ botWait: 0.3 }, async (server) => {
    const a = await Client.open(server.port);
    a.send({ type: 'hello' });
    await a.welcome('idle');
    a.send({ type: 'play' });
    await a.welcome('waiting');
    const w = await a.welcome('playing');
    assert.equal(w.side, 0);
    const full = await a.full();
    assert.equal(full.tanks.length, OWN_TANKS, 'the bot\'s tanks are in the fog');
    assert.equal(server.lobby.botSide, 1);
    // Within a few seconds of match time the bot's tanks drive (read from the server's match: the player is not sent them while unseen).
    const bots = server.lobby.match.tanks.filter((t) => t.side === 1);
    const start = new Map(bots.map((t) => [t.id, { x: t.x, z: t.z }]));
    await a.snap(() => bots.some((t) => Math.hypot(t.x - start.get(t.id).x, t.z - start.get(t.id).z) > 3), 'a bot tank moving', 8000);
    a.close();
  });
});

test('buying online: the unit is queued and built; each page sees only its own money, the queue comes to the buyer only, a reconnect restores it, onlookers cannot buy', async () => {
  const oldTime = RULES.buildTime.light;
  RULES.buildTime.light = 2; // seconds of match time: a real-time test cannot wait for 15
  try {
    await withServer({}, async (server) => {
      const { a, b, tokenA, fa, fb } = await twoPlayers(server);
      const match = server.lobby.match;
      assert.deepEqual(fa.money, [RULES.startMoney, null]);
      assert.deepEqual(fb.money, [null, RULES.startMoney]);
      assert.deepEqual(fa.rate, [RULES.income, null]);
      const empty = { queue: [], left: 0, ready: 0 };
      const none = { hq: empty, extWheeled: null, extTracked: null }; // the HQ stands from the start (#294), no extension yet (#295)
      assert.deepEqual([fa.build, fb.build], [none, none], 'only the HQ\'s (empty) queue');
      giveWorkshop(match, 0); giveWorkshop(match, 1);
      const queue = { ...none, extWheeled: empty };
      assert.deepEqual((await a.snap((m) => m.build?.extWheeled, 'the wheeled extension\'s queue')).build, queue, 'an empty queue once it stands');
      assert.deepEqual((await b.snap((m) => m.build?.extWheeled, 'the wheeled extension\'s queue')).build, queue);
      match.money = [150000, 150000]; // the start holds no money: give both sides enough for one light tank
      // a buys a light tank: it is queued (not spawned); a sees its money drop and the queue, b neither.
      a.send({ type: 'buy', kind: 'light' });
      const sa = await a.snap((m) => m.build?.extWheeled?.queue.length === 1, 'the queue on a');
      const sb = await b.snap(() => true, 'a snap on b');
      assert.deepEqual(sa.build.extWheeled.queue, ['light']);
      assert.ok(sa.build.extWheeled.left > 0 && sa.build.extWheeled.left <= 2, `time left ${sa.build.extWheeled.left}`);
      assert.ok(b.msgs.every((x) => !x.build?.extWheeled || x.build.extWheeled.queue.length === 0), 'the enemy sees nothing of the queue'); // b's own (empty) queue did not change: no snap sends it again (issue #114)
      assert.equal(sb.build, undefined);
      assert.ok(sa.money[0] < 150000 - RULES.cost.light + 10000, `side 0 paid (${sa.money[0]})`);
      assert.equal(sb.money[0], null, 'the enemy sees nothing of the money');
      // Refused: not enough money left for a second one.
      a.send({ type: 'buy', kind: 'light' });
      assert.deepEqual(await a.next((m) => m.type === 'refused'), { type: 'refused', reason: 'money', buy: 'light' });
      // A reconnect while it is queued restores the queue.
      a.drop();
      await sleep(200);
      const a2 = await Client.open(server.port);
      a2.send({ type: 'hello', token: tokenA });
      await a2.welcome('playing');
      const f = await a2.full();
      assert.equal(f.build.extWheeled.queue[0], 'light', 'the queue is restored');
      assert.deepEqual(f.money, [Math.round(match.money[0] * 100) / 100, null]);
      assert.equal(f.stats[0].bought, 1);
      // Built: the tank drives out of the bay (an `exit` in its tuple while it does) and takes orders after.
      const built = (await a2.snap((m) => m.events.some((e) => e.type === 'built' && e.side === 0 && e.kind === 'light'), 'the unit is built')).events.find((e) => e.type === 'built' && e.kind === 'light');
      assert.ok(!f.tanks.some((t) => t[0] === built.id), 'a new id');
      await a2.snap((m) => m.tanks.some((t) => t[0] === built.id), 'the tank is in the snaps');
      assert.equal(a2.msgs.filter((m) => m.build).at(-1).build.extWheeled.queue.length, 0, 'the queue is empty again'); // the last build a2 was sent: only sent when it changed (issue #114)
      // An onlooker's buy is dropped.
      const c = await Client.open(server.port);
      c.send({ type: 'hello' });
      await c.welcome('full');
      const queued = pendingCount(match, 0) + pendingCount(match, 1);
      c.send({ type: 'buy', kind: 'light' });
      c.send({ type: 'buy', kind: 'light' });
      await a2.snap(); await a2.snap();
      assert.equal(pendingCount(match, 0) + pendingCount(match, 1), queued, 'the onlooker bought nothing');
      a2.close(); b.close(); c.close();
    });
  } finally {
    RULES.buildTime.light = oldTime;
  }
});

test('#400: a hall away from the HQ, on the level played: refused with the reason and no money taken where it may not stand; then it stands where the player put it, the other side sees it there, and it falls there', async () => {
  const name = DEFAULT_LEVEL;
  await withServer({ level: await loadLevelFromDisk(ROOT, name), levelName: name }, async (server) => {
    const { a, b } = await twoPlayers(server, name), match = server.lobby.match, hq = hqOf(match, 0), kind = 'extTracked', dir = (hq.dir + 1) % 4; // its door sideways
    const c = Math.cos(hq.heading), n = Math.sin(hq.heading), ahead = (d) => { const f = footprint(match.level, kind, hq.x + c * d - n * 6, hq.z + n * d + c * 6, dir); return { type: 'place', kind, x: f.x, z: f.z, dir }; };
    const at = [22, 20, 18].map(ahead).find((p) => canPlace(match, 0, kind, p.x, p.z, dir).ok), money = 500000; // the furthest ahead that is free
    match.money = [money, money]; // the start holds none in this file (helpers/old_opening.js)
    assert.ok(at && Math.hypot(at.x - hq.x, at.z - hq.z) > 18, 'well away from the HQ');
    const far = ahead(34);
    a.send(far);
    const { type, kind: k, ...where } = far;
    assert.deepEqual(await a.next((m) => m.type === 'refused'), { type: 'refused', reason: 'far', place: k, ...where });
    assert.ok(match.money[0] >= money && match.structures.length === 2, 'nothing built, nothing paid');
    a.send(at);
    const row = (m) => m.structures?.find((s) => s[1] === 0 && s[2] === kind), spot = (s) => [s[3], s[4], s[5]];
    const seen = row(await a.snap(row, 'the hall on its own page'));
    assert.deepEqual(spot(seen), [at.x, at.z, dir]);
    assert.ok(match.money[0] < money, 'paid');
    await b.snap(); await b.snap();
    assert.ok(!b.msgs.some(row), 'the other side does not know of it: no unit of it is near');
    unitAt(match, 1, 'light', at.x + c * 26, at.z + n * 26, hq.heading + Math.PI);
    assert.deepEqual(spot(row(await b.snap(row, 'the hall on the other page'))), [at.x, at.z, dir], 'where the player put it');
    const hall = match.structures.find((s) => s.kind === kind), hp = hq.hp;
    damageStructure(match, hall, 40, null); // a shell on the hall that stands free is one on the base
    assert.equal(hq.hp, hp - 40);
    damageStructure(match, hall, structureMaxHp(hq), null);
    const fall = (m) => m.events?.find((e) => e.type === 'destroyed' && e.id === hall.id);
    const e = fall(await b.snap(fall, 'the fall of the hall, after its HQ', 8000));
    assert.deepEqual([e.x, e.z], [at.x, at.z], 'it goes up where it stood');
    assert.ok(hq.ruin && hall.ruin && match.result.winner === 1);
    a.close(); b.close();
  });
});
