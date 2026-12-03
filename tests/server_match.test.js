// The game server end to end: a real server (startServer) on a free port with real `ws`
// clients, on island_01 loaded from disk. The tests reach into the server's match only to
// stage what a short test cannot play out (a tank destroyed, a crater, the result) and to
// check what the server holds; everything a player does goes over the socket.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { startServer } from '../server/main.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { SIM_DT, STAMP_FLOATS } from '../src/sim/drive.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { ORDER_EVERY, createLobby } from '../server/lobby.js';
import { speedAt } from '../src/world/navgrid.js';
import { sampleHeight } from '../src/world/level.js';
import { MAX_MESSAGE_BYTES } from '../src/net/protocol.js';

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

/** Runs `fn(server)` against a fresh server; always closes it. */
async function withServer(opts, fn) {
  const server = await startServer({ port: 0, host: '127.0.0.1', root: ROOT, level, seed: 1, log: () => {}, ...opts });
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
    c.ws.on('message', (data) => {
      c.msgs.push(JSON.parse(data.toString()));
      for (const w of c.waiters) w();
    });
    c.ws.on('close', () => { c.closed = true; for (const w of c.waiters) w(); });
    c.ws.on('error', () => {});
    await new Promise((resolve, reject) => { c.ws.once('open', resolve); c.ws.once('error', reject); });
    return c;
  }

  send(msg) { this.ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); }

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

/** Two players in a match: a (side 0) and b (side 1), both past their first full. */
async function twoPlayers(server) {
  const a = await Client.open(server.port);
  a.send({ type: 'hello' });
  const wa = await a.welcome('idle');
  a.send({ type: 'play' });
  assert.deepEqual(await a.welcome('waiting'), { type: 'welcome', token: wa.token, side: 0, state: 'waiting' });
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
 * Stages a shell landing in the coming step (the real combat path makes the wreck, the crater
 * and the events): a hit that destroys `targetId`, or a miss on the ground at `at`.
 */
function strike(match, targetId, at = null) {
  const t = match.tanks.find((k) => k.id === targetId);
  const to = at ? { x: at.x, y: sampleHeight(match.level, at.x, at.z), z: at.z } : { x: t.x, y: 1, z: t.z };
  match.shells.push({ id: match.nextId++, from: { x: t.x, y: 20, z: t.z }, to, t0: match.time, flight: 0, hit: !at, shooter: 0, target: targetId, damage: 10000 });
}

test('two players get sides 0 and 1 and snaps start', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa, fb } = await twoPlayers(server);
    for (const f of [fa, fb]) {
      assert.equal(f.tanks.length, 10);
      assert.deepEqual(f.wrecks, []);
      assert.equal(f.result, null);
      assert.equal(f.mode, 'duel');
    }
    assert.equal(fa.side, 0);
    assert.equal(fb.side, 1);
    // Own routes only: a sees its five tanks' routes, b its own.
    assert.deepEqual(Object.keys(fa.routes).map(Number).sort((p, q) => p - q), fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]));
    assert.deepEqual(Object.keys(fb.routes).map(Number).sort((p, q) => p - q), fb.tanks.filter((t) => t[1] === 1).map((t) => t[0]));
    // A snap every second step (15 a second); the wall-clock count only loosely, as a busy
    // machine may deliver them in bunches.
    const first = await a.snap();
    const start = Date.now();
    let last = first, n = 0;
    while (Date.now() - start < 1000) {
      const s = await a.snap();
      assert.ok(Math.abs(s.t - last.t - 2 * SIM_DT) < 1e-3, `snaps ${last.t} and ${s.t} are two steps apart`);
      last = s; n++;
    }
    assert.ok(n >= 5 && n <= 40, `${n} snaps in a second`);
    assert.equal(last.tanks.length, 10);
    await b.snap();
    a.close(); b.close();
  });
});

test('a move order changes the tank\'s dest in later snaps; each stamp arrives once', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa } = await twoPlayers(server);
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const id = own[0];
    assert.equal(fa.routes[id].dest, null);
    const stamps = [...fa.stamps.data];
    let expected = fa.stamps.from + fa.stamps.data.length / STAMP_FLOATS;
    const collect = (s) => {
      assert.equal(s.stamps.from, expected, 'stamps follow on without a gap or a repeat');
      assert.equal(s.stamps.stride, STAMP_FLOATS);
      stamps.push(...s.stamps.data);
      expected += s.stamps.data.length / STAMP_FLOATS;
      return s;
    };
    a.send({ type: 'move', ids: [id], x: 200, z: 298 });
    let s, tries = 0;
    do s = collect(await a.snap()); while (!(s.routes[id] && s.routes[id].dest) && ++tries < 60);
    const { dest, path } = s.routes[id];
    assert.ok(Math.hypot(dest.x - 200, dest.z - 298) < 8.5, 'dest at the order point');
    assert.ok(path.length >= 1);
    // b sees no routes of a's tanks.
    const sb = await b.snap();
    assert.equal(sb.routes[id], undefined);
    // The tank drives: it moves in later snaps and leaves stamps, each sent once.
    const x0 = s.tanks.find((t) => t[0] === id)[3];
    const deadline = Date.now() + 8000;
    do s = collect(await a.snap()); while (Math.abs(s.tanks.find((t) => t[0] === id)[3] - x0) <= 3 && Date.now() < deadline);
    assert.ok(Math.abs(s.tanks.find((t) => t[0] === id)[3] - x0) > 3, 'the tank moved');
    for (let i = 0; i < 5; i++) collect(await a.snap());
    const tracks = server.lobby.match.tracks;
    assert.ok(expected > 0 && expected <= tracks.count);
    assert.equal(stamps.length, expected * STAMP_FLOATS);
    for (let i = 0; i < stamps.length; i++) assert.ok(Math.abs(stamps[i] - tracks.data[i]) <= 0.005, `stamp float ${i}`);
    a.close(); b.close();
  });
});

test('orders for the other side\'s or dead or unknown tanks change nothing', async () => {
  await withServer({}, async (server) => {
    const { a, b, fa } = await twoPlayers(server);
    const match = server.lobby.match;
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const enemy = fa.tanks.filter((t) => t[1] === 1).map((t) => t[0]);
    // One of a's own tanks is destroyed (a dead tank: a wreck now).
    const dead = own[4];
    strike(match, dead);
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed' && e.id === dead), 'the tank destroyed');
    const wreck = { ...match.wrecks.find((w) => w.id === dead) };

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
    await new Promise((resolve) => { if (c.closed) resolve(); else c.ws.once('close', resolve); });
    await sleep(100);
    assert.equal(snapshot(), before, 'no tank got a path, a dest or a target');
    assert.deepEqual(match.wrecks.find((w) => w.id === dead), wreck);
    assert.equal(match.tanks.some((t) => t.id === dead), false);
    // The same connection still gives orders that count.
    a.send({ type: 'move', ids: [own[0]], x: 200, z: 298 });
    await a.snap((m) => m.routes[own[0]] && m.routes[own[0]].dest !== null, 'a valid order after the bad ones');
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

test('a dropped client reconnects with its token to the same side and receives full state including stamps, craters and wrecks', async () => {
  await withServer({}, async (server) => {
    const { a, b, tokenA, tokenB, fa } = await twoPlayers(server);
    const match = server.lobby.match;
    const own = fa.tanks.filter((t) => t[1] === 0).map((t) => t[0]);
    const enemy = fa.tanks.filter((t) => t[1] === 1).map((t) => t[0]);
    a.send({ type: 'move', ids: own, x: 200, z: 298 });
    await a.snap((m) => m.stamps.data.length > 0, 'stamps', 8000);
    const victim = match.tanks.find((t) => t.id === enemy[0]);
    strike(match, enemy[0]);
    strike(match, enemy[1], { x: victim.x - 6, z: victim.z });
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed'), 'the wreck');
    assert.ok(match.craters.length >= 1, 'a crater');

    // a drops mid-match and comes back with its token.
    a.drop();
    await sleep(300);
    const a2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA });
    assert.deepEqual(await a2.welcome(), { type: 'welcome', token: tokenA, side: 0, state: 'playing' });
    const f = await a2.full();
    const count = f.stamps.data.length / STAMP_FLOATS;
    assert.equal(f.stamps.from, 0);
    assert.ok(count >= 1 && count <= match.tracks.count, 'all stamps so far');
    assert.deepEqual(f.wrecks.map((w) => w[0]), [enemy[0]]);
    assert.ok(f.craters.length >= 1);
    assert.equal(f.tanks.length, 9);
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
    const b2 = await Client.open(server.port);
    b2.send({ type: 'hello', token: tokenB });
    const wb = await b2.welcome();
    assert.equal(wb.side, 1);
    assert.equal(wb.state, 'ended');
    const fb = await b2.full();
    assert.deepEqual(fb.result, { winner: 0, reason: 'eliminated' });
    assert.deepEqual(fb.wrecks.map((w) => w[0]), [enemy[0]]);
    assert.ok(fb.craters.length >= 1);
    assert.equal(fb.stamps.data.length, match.tracks.count * STAMP_FLOATS);
    a2.close(); b2.close();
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
    await sleep(300);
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
    await sleep(300); // a few loop wake-ups
    assert.ok(server.lobby.match, 'one player left: the match stays');
    b.close();
    await until(() => server.lobby.seats[1].goneSince !== null, 'b gone');
    clock.t += 119;
    await sleep(300);
    const c = await Client.open(server.port);
    c.send({ type: 'hello' });
    assert.equal((await c.welcome()).state, 'full', 'not yet after 119 s');
    clock.t += 2;
    // Whoever is connected hears the lobby is free again.
    assert.equal((await c.welcome('idle')).side, null);
    assert.equal(server.lobby.match, null);
    // The old token no longer has a side; a new match can start.
    const a2 = await Client.open(server.port);
    a2.send({ type: 'hello', token: tokenA });
    assert.deepEqual(await a2.welcome(), { type: 'welcome', token: tokenA, side: null, state: 'idle' });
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
    await new Promise((resolve) => { if (quiet.closed) resolve(); else quiet.ws.once('close', resolve); });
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
    const enemy = fa.tanks.filter((t) => t[1] === 1).map((t) => t[0]);
    const victim = { ...old.tanks.find((t) => t.id === enemy[0]) };
    strike(old, enemy[0]);
    await a.snap((m) => m.events.some((e) => e.type === 'destroyed'), 'the wreck');
    assert.equal(speedAt(old.nav, victim.x, victim.z), 0, 'the wreck blocks the grid');
    a.send({ type: 'rematch' }); // not yet ended: nothing
    old.result = { winner: 0, reason: 'eliminated' };
    await a.welcome('ended');
    await b.welcome('ended');
    a.send({ type: 'rematch' });
    const wa = await a.welcome('ended');
    assert.deepEqual(wa.rematch, [true, false]);
    assert.equal(server.lobby.match, old);
    b.send({ type: 'rematch' });
    assert.equal((await a.welcome('playing')).side, 0);
    assert.equal((await b.welcome('playing')).side, 1);
    const f = await a.full();
    await b.full();
    const fresh = server.lobby.match;
    assert.notEqual(fresh, old);
    assert.notEqual(fresh.nav, old.nav, 'a navigation grid of its own');
    assert.ok(speedAt(fresh.nav, victim.x, victim.z) > 0, 'no wreck in the new grid');
    assert.equal(f.tanks.length, 10);
    assert.deepEqual(f.wrecks, []);
    assert.deepEqual(f.craters, []);
    assert.equal(f.stamps.data.length, 0);
    assert.equal(f.result, null);
    const s = await a.snap();
    assert.equal(s.tanks.length, 10);
    assert.equal(s.stamps.from, 0);
    a.close(); b.close();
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
  const lobby = createLobby({ createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), now: () => 0, send });
  const a = {}, b = {};
  for (const c of [a, b]) { sent.set(c, []); lobby.open(c); lobby.message(c, { type: 'hello', token: null }); lobby.message(c, { type: 'play' }); }
  assert.equal(lobby.state, 'playing');
  const own = lobby.match.tanks.filter((t) => t.side === 0).map((t) => t.id);
  lobby.message(a, { type: 'move', ids: own, x: 200, z: 298 });
  for (let i = 0; i < 20; i++) lobby.step();
  // a backs up: its snaps are refused while the match goes on (and a wreck appears).
  refuse = a;
  strike(lobby.match, lobby.match.tanks.find((t) => t.side === 1).id);
  for (let i = 0; i < 20; i++) lobby.step();
  refuse = null;
  const before = sent.get(a).length;
  lobby.step(); lobby.step();
  const next = sent.get(a).slice(before);
  assert.equal(next.length, 1);
  assert.equal(next[0].type, 'full', 'a full in place of the snap');
  assert.equal(next[0].wrecks.length, 1, 'with the wreck it missed the event of');
  assert.equal(next[0].stamps.data.length, lobby.match.tracks.count * STAMP_FLOATS);
  lobby.step(); lobby.step();
  const after = sent.get(a).at(-1);
  assert.equal(after.type, 'snap');
  assert.equal(after.stamps.from, next[0].stamps.data.length / STAMP_FLOATS);
  // A seated player's repeated Play repeats only the welcome.
  const n = sent.get(b).length;
  lobby.message(b, { type: 'play' });
  assert.deepEqual(sent.get(b).slice(n).map((m) => m.type), ['welcome']);
});
