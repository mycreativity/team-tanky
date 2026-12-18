// Issue #114: a reconnect resumes the page's track log by a cursor, a backed-up connection is refused earlier and recovers
// with only the stamps it missed, and a snap carries routes, structures and build queues only when they changed for that
// connection. The lobby on its own (no sockets) on the open fixture, with pages (createOnlineView and a real wear grid)
// reading what each connection is sent.

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createLobby } from '../server/lobby.js';
import { createSend, BACKLOG_BYTES } from '../server/main.js';
import { parseClientMessage, encodeSnap, encodeFull, createKnown, stampLog, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createOnlineView, createSceneSync } from '../src/net/online_view.js';
import { createCraterLedger } from '../src/render/combat_fx.js';
import { landBounds, wearLayout, createWearGrid, stampNewTracks, restampAllTracks, stampCraterNow, stampSootNow, clearWear } from '../src/render/wear_stamp.js';
import { createFogMemory } from '../src/sim/fog_memory.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { SIM_DT, STAMP_FLOATS, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { reblockWrecks } from '../src/sim/salvage.js';
import { giveMule, hqMatch, hqOf } from './helpers/hq.js';

const level = fixtureLevel();
const wire = (msg) => JSON.parse(JSON.stringify(msg)); // as it arrives

/** A page: the online view with a real wear grid behind createSceneSync; `draw(now)` draws a frame and returns it. */
function createPage() {
  const view = createOnlineView();
  const grid = createWearGrid(wearLayout(landBounds(level), 0.5));
  const page = { view, grid, restamps: 0, stampCalls: 0, lost: 0, wrecks: [] };
  const wear = {
    clear() { clearWear(grid); },
    restampAll(tracks) { page.restamps++; restampAllTracks(grid, tracks); },
    stampNew(tracks) { page.stampCalls++; return stampNewTracks(grid, tracks); },
  };
  const craters = createCraterLedger(), soot = createCraterLedger();
  const crater = (c) => { if (craters.add(c.x, c.z)) stampCraterNow(grid, c.x, c.z, c.r); };
  const mark = (c) => { if (soot.add(c.x, c.z)) stampSootNow(grid, c.x, c.z, c.r); };
  const combat = {
    onEvents(events) { for (const e of events) { if (e.type === 'crater') crater(e); else if (e.type === 'soot') mark(e); } },
    syncCraters(list) { list.forEach(crater); },
    syncSoot(list) { list.forEach(mark); },
    reset() { craters.clear(); soot.clear(); },
  };
  const sync = createSceneSync({ wear, combat, tanks: { setWrecks(w) { page.wrecks = w; } } });
  page.receive = (msg, arrival) => {
    if (msg.type === 'full') { if (view.applyFull(msg, arrival).lost) page.lost++; } else if (msg.type === 'snap') view.applySnap(msg, arrival);
  };
  page.draw = (now) => { const f = view.frame(now); sync.apply(f); return f; };
  return page;
}

/** What a page shows: a drawn frame as plain data, the whole track log and the wear map. */
function picture(page, now) {
  const f = page.draw(now);
  const { tracks, events, rebuild, restamp, newMatch, ...rest } = f; // eslint-disable-line no-unused-vars
  return {
    ...wire(rest),
    log: { count: page.view.log.count, data: Array.from(page.view.log.data.subarray(0, page.view.log.count * STAMP_FLOATS)) },
    due: tracks.count,
    stamped: page.grid.stamped,
    tiles: page.grid.tiles.map((t) => (t ? Buffer.from(t.buffer, t.byteOffset, t.byteLength).toString('base64') : null)),
    soot: Buffer.from(page.grid.soot.data.buffer).toString('base64'),
  };
}

/** A lobby on a manual clock; `refuse(conn, msg)` makes send() refuse; pages attached to a connection read what it is sent. */
function setup() {
  const env = { t: 1000, wall: 0, sent: new Map(), pages: new Map(), refuse: () => false, onSend: null, n: 0 };
  const send = (conn, msg) => {
    if (env.refuse(conn, msg)) return false;
    env.onSend?.(conn, msg);
    const m = wire(msg);
    env.sent.get(conn).push(m);
    for (const p of env.pages.get(conn) ?? []) p.receive(wire(msg), env.wall);
    return true;
  };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }), now: () => env.t, send, random: () => 0,
    newMatchId: () => `match_id_${++env.n}`,
  });
  /** A new connection saying hello through parseClientMessage, with `pages` reading it. */
  env.join = (token = null, { resume, pages = [] } = {}) => {
    const c = {};
    env.sent.set(c, []);
    env.pages.set(c, pages);
    env.lobby.open(c);
    env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, ...(token && { token }), ...(resume !== undefined && { resume }) })));
    return c;
  };
  env.last = (c, type) => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.token = (c) => env.last(c, 'welcome').token;
  /** `n` steps of the match; the wall clock (the pages' arrival times) runs with it. */
  env.run = (n) => { for (let i = 0; i < n; i++) { env.lobby.step(); env.wall += SIM_DT; } };
  /** Two players in a match: a (side 0, read by `pages`) and b (side 1). Both drive towards each other. */
  env.match = (pages = []) => {
    const a = env.join(null, { pages }), b = env.join();
    env.lobby.message(a, { type: 'play' });
    env.lobby.message(b, { type: 'play' });
    assert.equal(env.lobby.state, 'playing');
    const m = env.lobby.match;
    env.lobby.message(a, { type: 'move', ids: m.tanks.filter((t) => t.side === 0).map((t) => t.id), x: 300, z: 141 });
    env.lobby.message(b, { type: 'move', ids: m.tanks.filter((t) => t.side === 1).map((t) => t.id), x: 180, z: 141 });
    return { a, b, tokenA: env.token(a), tokenB: env.token(b), m };
  };
  return env;
}

/** A shell that lands now: on tank `id` (it is destroyed), or with `at` on the ground there (a crater). */
function strike(match, id, at = null) {
  const t = match.tanks.find((k) => k.id === id);
  const to = at ? { x: at.x, y: 0, z: at.z } : { x: t.x, y: 1, z: t.z };
  match.shells.push({ id: match.nextId++, from: { x: t.x, y: 20, z: t.z }, to, t0: match.time, flight: 0, hit: !at, shooter: 0, target: id, damage: 10000 });
}

const stampCount = (full) => full.stamps.data.length / STAMP_FLOATS;

test('hello: a well-formed resume is kept, a malformed one is dropped and the hello stays', () => {
  const hello = (resume) => parseClientMessage(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, token: 'tok_abcdefgh12', resume }));
  const plain = { type: 'hello', token: 'tok_abcdefgh12', v: PROTOCOL_VERSION };
  assert.deepEqual(hello({ match: 'match_id_1', log: 's0', count: 12, more: 1 }), { ...plain, resume: { match: 'match_id_1', log: 's0', count: 12 } });
  assert.deepEqual(hello({ match: 'match_id_1', log: 'all', count: 0 }).resume, { match: 'match_id_1', log: 'all', count: 0 });
  assert.deepEqual(hello(undefined), plain, 'no key without one');
  for (const bad of [null, 5, 'x', [], { match: 'short', log: 's0', count: 1 }, { match: 'match id 1!', log: 's0', count: 1 }, { match: 7, log: 's0', count: 1 },
    { match: 'match_id_1', log: 's2', count: 1 }, { match: 'match_id_1', log: 0, count: 1 }, { match: 'match_id_1', log: 's0', count: -1 },
    { match: 'match_id_1', log: 's0', count: 1.5 }, { match: 'match_id_1', log: 's0', count: '3' }, { match: 'match_id_1', log: 's0', count: 2 ** 60 }, { match: 'match_id_1', log: 's0' }]) {
    assert.deepEqual(hello(bad), plain, `dropped: ${JSON.stringify(bad)}`);
  }
});

test('a reconnect with the page\'s cursor is sent only the stamps made while away, and the page shows what a full from 0 gives', () => {
  const env = setup();
  const kept = createPage(), again = createPage(); // two pages with the same past: one resumes, one is sent everything
  const { a, tokenA, m } = env.match([kept, again]);
  const own = m.tanks.filter((t) => t.side === 0).map((t) => t.id);
  for (let i = 0; i < 20; i++) { env.run(15); kept.draw(env.wall); again.draw(env.wall); }
  strike(m, own[0], { x: m.tanks[0].x + 4, z: m.tanks[0].z }); // a crater both pages see made
  env.run(30); kept.draw(env.wall); again.draw(env.wall);
  const cursor = kept.view.cursor;
  assert.deepEqual(cursor, { match: 'match_id_1', log: 's0', count: env.lobby.memories[0].tracks.count });
  assert.ok(cursor.count > 50, `stamps before the drop (${cursor.count})`);
  // The phone drops; the match goes on: stamps, a crater and a wreck it has no events of.
  env.lobby.close(a);
  env.run(30);
  strike(m, own[0], { x: m.tanks[0].x - 5, z: m.tanks[0].z + 2 });
  strike(m, own[1]);
  env.run(60);
  const count = env.lobby.memories[0].tracks.count;
  assert.ok(count > cursor.count + 10, `stamps made while away (${count - cursor.count})`);
  // Back: one connection says what the page holds, the other says nothing.
  const a2 = env.join(tokenA, { resume: cursor, pages: [kept] });
  const a3 = env.join(tokenA, { pages: [again] });
  const part = env.last(a2, 'full'), whole = env.last(a3, 'full');
  assert.equal(part.match, 'match_id_1');
  assert.deepEqual([part.stamps.from, part.stamps.log, stampCount(part)], [cursor.count, 's0', count - cursor.count], 'only the stamps after the cursor');
  assert.deepEqual([whole.stamps.from, whole.stamps.log, stampCount(whole)], [0, 's0', count], 'no cursor: all of them');
  assert.deepEqual({ ...part, stamps: null }, { ...whole, stamps: null }, 'everything else is the same full state');
  assert.equal(part.wrecks.length, 1, 'the wreck it missed');
  assert.ok(JSON.stringify(part).length < JSON.stringify(whole).length / 2, `${JSON.stringify(part).length} bytes against ${JSON.stringify(whole).length}`);
  assert.equal(kept.lost + again.lost, 0);
  const before = [kept.restamps, again.restamps];
  assert.deepEqual(picture(kept, env.wall), picture(again, env.wall), 'the same picture: units, wrecks, craters, buildings, track log and wear map');
  assert.deepEqual([kept.restamps - before[0], again.restamps - before[1]], [0, 1], 'the kept log is not drawn again, only added to');
  assert.equal(kept.grid.stamped, count);
  assert.deepEqual(kept.view.cursor, { match: 'match_id_1', log: 's0', count });
  // And it stays the same as the match goes on (snaps follow on from either full).
  assert.equal(env.last(a2, 'snap'), undefined);
  for (let i = 0; i < 6; i++) {
    env.run(10);
    assert.deepEqual(picture(kept, env.wall), picture(again, env.wall), `the same picture ${i + 1} draws later`);
  }
  assert.equal(env.sent.get(a2).filter((s) => s.type === 'snap')[0].stamps.from, count, 'its snaps follow on');
  assert.ok(env.lobby.memories[0].tracks.count >= count);
  assert.equal(kept.view.log.count, env.lobby.memories[0].tracks.count);
});

test('a reconnect with a wrong match id, a wrong log or a count past the end gets every stamp', () => {
  const env = setup();
  const { a, tokenA, m } = env.match();
  env.run(300);
  env.lobby.close(a);
  const count = env.lobby.memories[0].tracks.count;
  assert.ok(count > 50 && m.tracks.count > count, `side 0 holds ${count} of the match's ${m.tracks.count} stamps (the fog hides the rest)`);
  const fullFor = (resume) => env.last(env.join(tokenA, { resume }), 'full');
  const good = fullFor({ match: 'match_id_1', log: 's0', count: count - 7 });
  assert.deepEqual([good.stamps.from, stampCount(good)], [count - 7, 7], 'the control: a right cursor is used');
  assert.deepEqual([fullFor({ match: 'match_id_1', log: 's0', count }).stamps.from, stampCount(fullFor({ match: 'match_id_1', log: 's0', count }))], [count, 0], 'nothing missed: no stamps');
  const cases = {
    'another match': { match: 'match_id_9', log: 's0', count: 10 },
    'the other side\'s log': { match: 'match_id_1', log: 's1', count: 10 },
    'the match\'s own log before the result': { match: 'match_id_1', log: 'all', count: 10 },
    'one more than the log holds': { match: 'match_id_1', log: 's0', count: count + 1 },
    'far more than the log holds': { match: 'match_id_1', log: 's0', count: Number.MAX_SAFE_INTEGER },
    'a negative count (malformed)': { match: 'match_id_1', log: 's0', count: -1 },
    'no count (malformed)': { match: 'match_id_1', log: 's0' },
    'no cursor': undefined,
  };
  for (const [what, resume] of Object.entries(cases)) {
    const f = fullFor(resume);
    assert.deepEqual([f.stamps.from, f.stamps.log, stampCount(f)], [0, 's0', count], `${what}: every stamp of its own side's log, never another log`);
  }
});

test('after the result the full sends the match\'s own log: a cursor in the side\'s log gets all of it, one in that log resumes', () => {
  const env = setup();
  const page = createPage();
  const { a, tokenA, m } = env.match([page]);
  env.run(300);
  const side = page.view.cursor;
  assert.equal(side.log, 's0');
  m.result = { winner: 0, reason: 'eliminated' };
  env.run(1);
  assert.equal(env.lobby.state, 'ended');
  env.lobby.close(a);
  assert.ok(m.tracks.count > side.count, 'the match\'s log holds more than the side saw');
  const a2 = env.join(tokenA, { resume: side, pages: [page] });
  const f = env.last(a2, 'full');
  assert.deepEqual([f.stamps.from, f.stamps.log, stampCount(f)], [0, 'all', m.tracks.count], 'the side\'s numbers mean nothing in the match\'s log');
  assert.equal(page.lost, 0);
  assert.deepEqual(page.view.cursor, { match: 'match_id_1', log: 'all', count: m.tracks.count });
  env.lobby.close(a2);
  const a3 = env.join(tokenA, { resume: page.view.cursor, pages: [page] });
  assert.deepEqual([env.last(a3, 'full').stamps.from, stampCount(env.last(a3, 'full'))], [m.tracks.count, 0], 'the end screen again: no stamp twice');
  assert.equal(page.view.log.count, m.tracks.count);
  // A rematch is another match: the old cursor counts for nothing.
  const b = [...env.sent.keys()][1];
  env.lobby.message(a3, { type: 'rematch' });
  env.lobby.message(b, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.matchId, 'match_id_2');
  assert.deepEqual([env.last(a3, 'full').match, env.last(a3, 'full').stamps.from], ['match_id_2', 0]);
  env.lobby.message(a3, { type: 'move', ids: env.lobby.match.tanks.filter((t) => t.side === 0).map((t) => t.id), x: 300, z: 141 });
  env.run(200);
  const n = env.lobby.memories[0].tracks.count;
  assert.ok(n > 10);
  const old = env.last(env.join(tokenA, { resume: { match: 'match_id_1', log: 's0', count: 5 } }), 'full');
  assert.deepEqual([old.stamps.from, stampCount(old)], [0, n]);
});

test('a page that is sent stamps it cannot add to its log drops its cursor and says so', () => {
  const env = setup();
  const page = createPage();
  const { m } = env.match([page]);
  env.run(200);
  const count = page.view.log.count;
  const f = wire(encodeFull(m, 0, 'playing', null, env.lobby.memories[0], { from: count }));
  assert.deepEqual(page.view.applyFull({ ...f, match: 'match_id_9' }, env.wall), { newMatch: false, lost: true }, 'another match');
  assert.equal(page.view.cursor, null, 'the next hello names no stamps');
  assert.equal(page.view.log.count, count, 'nothing applied');
  const fresh = createPage();
  assert.deepEqual(fresh.view.applyFull({ ...f, match: 'match_id_1' }, env.wall), { newMatch: false, lost: true }, 'a page without a log');
  assert.equal(fresh.view.hasMatch, false);
  const other = createPage();
  other.view.applyFull({ ...wire(encodeFull(m, 0, 'playing', null, env.lobby.memories[0])), match: 'match_id_1' }, env.wall);
  assert.deepEqual(other.view.applyFull({ ...f, match: 'match_id_1', stamps: { ...f.stamps, log: 'all' } }, env.wall), { newMatch: false, lost: true }, 'another log');
  other.view.applyFull({ ...wire(encodeFull(m, 0, 'playing', null, env.lobby.memories[0])), match: 'match_id_1' }, env.wall);
  assert.deepEqual(other.view.applyFull({ ...f, match: 'match_id_1', stamps: { ...f.stamps, from: count + 3 } }, env.wall), { newMatch: false, lost: true }, 'a gap');
});

test('a backed-up connection is sent the stamps after its last snap, and ends up with what a new connection is sent', () => {
  const env = setup();
  const page = createPage();
  const { a, tokenA, m } = env.match([page]);
  const own = m.tanks.filter((t) => t.side === 0).map((t) => t.id);
  env.run(200);
  page.draw(env.wall);
  const had = page.view.log.count;
  assert.ok(had > 20);
  env.refuse = (conn, msg) => conn === a && (msg.type === 'snap' || msg.type === 'full');
  env.run(30);
  strike(m, own[0], { x: m.tanks[0].x + 4, z: m.tanks[0].z });
  strike(m, own[1]);
  env.lobby.message(a, { type: 'move', ids: [own[0]], x: 150, z: 180 }); // a route that changes while nothing is sent
  env.run(60);
  assert.equal(page.view.log.count, had, 'nothing arrived');
  env.refuse = () => false;
  const before = env.sent.get(a).length;
  env.run(2);
  const got = env.sent.get(a).slice(before);
  assert.deepEqual(got.map((x) => x.type), ['full'], 'a full in place of the snap');
  const fresh = createPage();
  const ref = env.last(env.join(tokenA, { pages: [fresh] }), 'full'); // what a connection that knows nothing is sent in the same step
  const count = env.lobby.memories[0].tracks.count;
  assert.deepEqual([got[0].stamps.from, stampCount(got[0])], [had, count - had], 'the stamps from the connection\'s cursor');
  assert.deepEqual([ref.stamps.from, stampCount(ref)], [0, count]);
  assert.deepEqual({ ...got[0], stamps: null }, { ...ref, stamps: null }, 'and everything a missed snap can lose: wrecks, craters, routes, buildings, queues');
  assert.equal(got[0].wrecks.length, 1);
  assert.ok(got[0].routes[own[0]].dest, 'the route ordered meanwhile');
  assert.equal(page.lost, 0);
  assert.equal(page.view.log.count, count);
  assert.deepEqual(Array.from(page.view.log.data.subarray(0, count * STAMP_FLOATS)), Array.from(fresh.view.log.data.subarray(0, count * STAMP_FLOATS)), 'the same track log');
  const r = page.restamps;
  const f = page.draw(env.wall), g = fresh.draw(env.wall);
  assert.equal(page.restamps, r, 'the wear map is added to, not drawn again');
  assert.equal(page.grid.stamped, count);
  for (const k of ['wrecks', 'craters', 'soot', 'felled', 'money', 'rate', 'build', 'result', 'ghosts']) assert.deepEqual(wire(f[k]), wire(g[k]), k);
  assert.deepEqual(wire(f.units), wire(g.units));
  // After it: snaps again, from the full's stamps on, with only what changes.
  env.run(2);
  const next = env.sent.get(a).at(-1);
  assert.equal(next.type, 'snap');
  assert.equal(next.stamps.from, count);
  assert.equal(next.structures, undefined);
});

test('a connection backed up when the match ends gets the match\'s own log from 0, and its page takes it', () => {
  const env = setup();
  const page = createPage();
  const { a, m } = env.match([page]);
  env.run(200);
  const held = page.view.cursor;
  assert.ok(held.log === 's0' && held.count > 20);
  env.refuse = (conn, msg) => conn === a && (msg.type === 'snap' || msg.type === 'full');
  env.run(30);
  m.result = { winner: 1, reason: 'eliminated' };
  env.run(1);
  assert.equal(env.lobby.state, 'ended');
  env.refuse = () => false;
  env.lobby.tick();
  const f = env.sent.get(a).at(-1);
  assert.equal(f.type, 'full');
  assert.ok(m.tracks.count > held.count);
  assert.deepEqual([f.stamps.from, f.stamps.log, stampCount(f), f.result.winner], [0, 'all', m.tracks.count, 1], 'the side\'s cursor counts for nothing in the match\'s log');
  assert.equal(page.lost, 0);
  assert.equal(page.view.log.count, m.tracks.count);
  const r = page.restamps;
  assert.equal(page.draw(env.wall).result.winner, 1);
  assert.equal(page.restamps, r + 1, 'another log: the wear map is drawn again');
});

test('a connection stale across a rematch gets every stamp of the new match', () => {
  const env = setup();
  const { a, b, m } = env.match();
  env.run(200);
  env.refuse = (conn, msg) => conn === a && (msg.type === 'snap' || msg.type === 'full');
  m.result = { winner: 0, reason: 'eliminated' };
  env.run(1);
  env.lobby.message(a, { type: 'rematch' });
  env.lobby.message(b, { type: 'rematch' });
  assert.equal(env.lobby.matchId, 'match_id_2');
  const ids = env.lobby.match.tanks.filter((t) => t.side === 0).map((t) => t.id);
  env.lobby.message(a, { type: 'move', ids, x: 300, z: 141 });
  env.run(400);
  env.refuse = () => false;
  env.run(2);
  const f = env.last(a, 'full');
  const count = env.lobby.memories[0].tracks.count;
  assert.ok(count > 50);
  assert.deepEqual([f.match, f.stamps.from, stampCount(f)], ['match_id_2', 0, count]);
});

test('snaps send routes, structures, cables and build queues only on a change, and a page ends up with exactly what the whole snap tells', () => {
  const env = setup();
  const state = new Map(); // conn -> {side, routes, structures, cables, build}: what a page holds
  const seen = { routesChanged: 0, structures: 0, build: 0, snaps: 0, whole: 0, sent: 0 };
  env.onSend = (conn, raw) => {
    const msg = wire(raw);
    if (msg.type === 'full') { state.set(conn, { side: msg.side, routes: msg.routes, structures: msg.structures, cables: msg.cables, build: msg.build, planned: msg.planned, blackouts: msg.blackouts }); return; }
    if (msg.type !== 'snap') return;
    const s = state.get(conn);
    assert.equal(msg.routes, undefined, 'never every route in a snap');
    for (const k of ['routesChanged', 'structures', 'build']) if (k in msg) seen[k]++;
    if ('planned' in msg) s.planned = msg.planned; // sent only on a change (issue #235)
    Object.assign(s.routes, msg.routesChanged);
    for (const id of Object.keys(s.routes)) if (!msg.tanks.some((t) => String(t[0]) === id)) delete s.routes[id];
    for (const k of ['structures', 'cables', 'build', 'blackouts']) if (k in msg) s[k] = msg[k]; // blackouts: the Bat's rings (issue #264), also only on a change
    // The whole snap, as it was sent before issue #114 (and as the fog rules make it): encoded again for this side at this moment.
    const whole = wire(encodeSnap(env.lobby.match, [], 0, s.side, env.lobby.memories[s.side]));
    assert.deepEqual({ routes: s.routes, structures: s.structures, cables: s.cables, build: s.build, planned: s.planned, blackouts: s.blackouts }, { routes: whole.routes, structures: whole.structures, cables: whole.cables, build: whole.build, planned: whole.planned, blackouts: whole.blackouts });
    for (const k of Object.keys(msg)) if (!['routesChanged', 'events', 'stamps'].includes(k)) assert.deepEqual(msg[k], whole[k], `${k} as in the whole snap`);
    for (const k of Object.keys(whole)) if (!['routes', 'structures', 'cables', 'build', 'planned', 'blackouts'].includes(k)) assert.ok(k in msg, `${k} in every snap`);
    seen.snaps++;
    seen.sent += JSON.stringify(msg).length;
    seen.whole += JSON.stringify({ ...whole, events: msg.events, stamps: msg.stamps }).length;
  };
  const page = createPage();
  const { a, b, tokenA, m } = env.match([page]);
  m.money = [900000, 900000];
  const hq = hqOf(m, 0);
  if (!m.tanks.some((t) => t.kind === 'salvage' && t.side === 0)) for (const side of [0, 1]) giveMule(m, side);
  for (const t of m.tanks) if (t.kind === 'salvage') t.upgraded = true; // only an upgraded Mule builds a turret (#242)
  env.run(60);
  env.lobby.message(a, { type: 'buy', kind: 'salvage' });
  env.lobby.message(a, { type: 'place', kind: 'gunTurret', x: hq.x + 20, z: hq.z + 20, dir: 0 });
  env.lobby.message(b, { type: 'place', kind: 'workshop', x: hqOf(m, 1).x - 30, z: hqOf(m, 1).z - 20, dir: 2 });
  env.run(300);
  assert.equal(m.structures.length, 4, 'both buildings were placed');
  env.lobby.message(a, { type: 'buy', kind: 'salvage' });
  env.lobby.message(a, { type: 'move', ids: [m.tanks.find((t) => t.side === 0).id], x: 150, z: 200 });
  env.run(300);
  // A second connection of the same player mid-match starts from its own full; a refused snap starts again from a full.
  const a2 = env.join(tokenA);
  env.run(60);
  let dropped = 0;
  env.refuse = (conn, msg) => conn === a && msg.type === 'snap' && dropped++ < 3;
  env.run(120);
  env.refuse = () => false;
  strike(m, m.tanks.find((t) => t.side === 0 && t.hp > 0).id); // a tank is destroyed: its route goes
  env.run(120);
  assert.ok(seen.snaps > 1000, `${seen.snaps} snaps checked`);
  for (const k of ['routesChanged', 'build']) assert.ok(seen[k] > 0 && seen[k] < seen.snaps / 2, `${k} in ${seen[k]} of ${seen.snaps} snaps`);
  assert.ok(seen.structures > 0 && seen.structures < seen.snaps, `structures in ${seen.structures} of ${seen.snaps} snaps (a turret under construction and its turning head change them often here)`);
  assert.ok(seen.sent < seen.whole * 0.8, `${seen.sent} bytes sent, ${seen.whole} as whole snaps`);
  assert.ok(env.sent.get(a).filter((x) => x.type === 'full').length >= 2, 'the refused connection got a full');
  assert.ok(state.has(a2));
  // The page (online_view.js) holds the same: its units carry the routes, its frame the buildings and queues.
  const s = state.get(a);
  const f = page.draw(env.wall);
  assert.deepEqual(wire(f.units.filter((u) => u.side === 0).map((u) => [u.id, u.dest ?? null, u.path ?? null, u.target ?? null])), Object.entries(s.routes).map(([id, r]) => [Number(id), r.dest, r.path, r.target]));
  assert.deepEqual(wire(f.structures.map((x) => x.id)), s.structures.map((x) => x[0]));
  assert.deepEqual(wire(f.build), s.build);
});

test('encodeSnap with a connection\'s known: unchanged fields are left out, a new known sends all, without one the snap is whole', () => {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
  const mem = createFogMemory(0);
  mem.update(m);
  const whole = encodeSnap(m, [], 0, 0, mem);
  for (const k of ['routes', 'structures', 'build']) assert.ok(k in whole, `${k} without a known`);
  assert.equal(whole.routesChanged, undefined);
  const known = createKnown();
  const first = encodeSnap(m, [], 0, 0, mem, known);
  assert.deepEqual(first.routesChanged, whole.routes, 'nothing known: every route');
  assert.deepEqual([first.structures, first.build], [whole.structures, whole.build]);
  const second = encodeSnap(m, [], 0, 0, mem, known);
  for (const k of ['routes', 'routesChanged', 'structures', 'build']) assert.ok(!(k in second), `${k} unchanged: not sent`);
  const own = m.tanks.filter((t) => t.side === 0);
  own[0].dest = { x: 200, z: 141 };
  const third = encodeSnap(m, [], 0, 0, mem, known);
  assert.deepEqual(Object.keys(third.routesChanged), [String(own[0].id)], 'only the changed tank\'s route');
  assert.deepEqual(third.routesChanged[own[0].id].dest, { x: 200, z: 141 });
  // A full fills a known: the snap after it sends nothing again.
  const k2 = createKnown();
  const full = encodeFull(m, 0, 'playing', null, mem, { known: k2 });
  assert.deepEqual(Object.keys(full.routes).sort(), own.map((t) => String(t.id)).sort(), 'a full always carries every route');
  assert.ok(full.structures && full.build !== undefined);
  const after = encodeSnap(m, [], 0, 0, mem, k2);
  for (const k of ['routesChanged', 'structures', 'build']) assert.ok(!(k in after), `${k} after a full`);
  assert.equal(stampLog(m, 0, mem), 's0');
  assert.equal(stampLog(m, 1, createFogMemory(1)), 's1');
  assert.equal(stampLog(m, null, null), 'all');
  assert.equal(stampLog({ ...m, result: { winner: 0 } }, 0, mem), 'all');
});

// server/main.js createSend with a socket that writes nothing until told (a phone that stopped reading).
function slowSocket() {
  const ws = { readyState: 1, waiting: [], sent: 0, send(text, done) { ws.sent++; ws.waiting.push(done); }, drain() { for (const d of ws.waiting.splice(0)) d(); } };
  return ws;
}
const LARGEST_SNAP = 39633; // bytes: the largest snap of `bench.mjs 7 900` (island_03, a fog reveal burst)
const snapOf = (bytes) => { const s = { type: 'snap', pad: '' }; s.pad = 'x'.repeat(bytes - JSON.stringify(s).length); return s; };

test('a healthy connection is never refused by a reveal burst: the largest measured snap, and a run of them, pass', () => {
  const send = createSend();
  assert.equal(Buffer.byteLength(JSON.stringify(snapOf(LARGEST_SNAP))), LARGEST_SNAP);
  assert.ok(BACKLOG_BYTES >= 3 * LARGEST_SNAP, 'the limit is well above the largest snap');
  // A connection that keeps up (every frame written before the next snap): the burst and the snaps after it all go.
  const ok = { ws: slowSocket(), unsent: 0, fulls: 0 };
  for (let i = 0; i < 30; i++) {
    assert.equal(send(ok, snapOf(i === 3 ? LARGEST_SNAP : 1600)), true, `snap ${i}`);
    ok.ws.drain();
  }
  assert.equal(ok.unsent, 0);
  // Even with nothing written for a whole second (15 snaps), a burst in it is not refused.
  const late = { ws: slowSocket(), unsent: 0, fulls: 0 };
  for (let i = 0; i < 15; i++) assert.equal(send(late, snapOf(i === 3 ? LARGEST_SNAP : 1600)), true, `snap ${i} of a second without a write`);
  // One snap is never refused for its own size.
  assert.equal(send({ ws: slowSocket(), unsent: 0, fulls: 0 }, snapOf(4 * BACKLOG_BYTES)), true);
});

test('a connection that stops reading is refused after about 128 KiB of snaps, not 1 MiB, and takes a full once it has caught up', () => {
  const send = createSend();
  const conn = { ws: slowSocket(), unsent: 0, fulls: 0 };
  let taken = 0;
  while (send(conn, snapOf(1600))) taken++;
  assert.ok(taken * 1600 > BACKLOG_BYTES && taken * 1600 <= BACKLOG_BYTES + 1600, `${taken} snaps (${taken * 1600} bytes) before the first refusal`);
  assert.equal(BACKLOG_BYTES, 128 * 1024);
  assert.equal(send(conn, { type: 'full', stamps: {} }), false, 'no full on top of the backlog either');
  assert.equal(send(conn, { type: 'welcome' }), true, 'other messages still go');
  conn.ws.drain();
  assert.equal(conn.unsent, 0);
  assert.equal(send(conn, { type: 'full', stamps: {} }), true, 'the recovery full');
  assert.equal(send(conn, snapOf(1600)), true, 'snaps queue behind a full in flight');
  assert.equal(send(conn, { type: 'full', stamps: {} }), false, 'but no second full');
  conn.ws.drain();
  assert.deepEqual([conn.unsent, conn.fulls], [0, 0]);
  const closed = { ws: { ...slowSocket(), readyState: 3 }, unsent: 0, fulls: 0 };
  assert.equal(send(closed, snapOf(100)), false);
});

test('#257: pushed wrecks lie on both pages where they lie on the server, and a page that comes back later sees the same', () => {
  const env = setup(), own = createPage();
  const { b, tokenB, m } = env.match([own]);
  const keep = { push: RULES.heavy.push, weight: RULES.heavy.weight };
  Object.assign(RULES.heavy, { push: 24, weight: 12 }); // the Rhino's numbers: straight through
  try {
    m.tanks = m.tanks.filter((t) => t.kind === 'salvage');
    for (const t of m.tanks) t.path = null;
    const tank = createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: 190, z: 141, heading: 0 });
    m.tanks.push(tank);
    const wrecks = [134, 141, 148].flatMap((z, i) => [0, 1].map((k) => ({ id: 900 + 2 * i + k, side: k, kind: 'light', x: 215 + 8 * k, z, heading: i, turret: 0 })));
    m.wrecks.push(...wrecks); reblockWrecks(m);
    const was = wrecks.map((w) => ({ x: w.x, z: w.z }));
    env.lobby.message([...env.sent.keys()][0], { type: 'move', ids: [tank.id], x: 250, z: 141 });
    for (let i = 0; i < 24 * 30; i += 2) { env.run(2); own.draw(env.wall); }
    const pushed = wrecks.filter((w, i) => Math.hypot(w.x - was[i].x, w.z - was[i].z) > 0.5);
    assert.ok(pushed.length >= 2, `${pushed.length} wrecks pushed`);
    const far = (page) => Math.max(...wrecks.map((w) => { const s = page.wrecks.find((k) => k.id === w.id); return s ? Math.hypot((s.sx ?? s.x) - w.x, (s.sz ?? s.z) - w.z) : Infinity; }));
    assert.ok(far(own) < 0.06, `own page: ${far(own).toFixed(3)} m off`);
    env.lobby.close(b);
    const back = createPage(), other = env.lobby.memories[1];
    env.join(tokenB, { pages: [back] }); env.run(2); back.draw(env.wall);
    for (const w of other.wrecks) { const s = back.wrecks.find((k) => k.id === w.id); assert.ok(s && Math.hypot(s.x - w.x, s.z - w.z) < 0.06, `wreck ${w.id} as side 1 last saw it`); }
  } finally { Object.assign(RULES.heavy, keep); }
});
