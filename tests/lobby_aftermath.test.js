// The seconds after the result over the lobby (issue #355, server/lobby.js playOn, src/sim/aftermath.js): who still watches keeps getting snapshots of a
// battle that plays on, and everything told, logged and handed on is what it was at the decision, once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { SIM_DT, STAMP_FLOATS } from '../src/sim/drive.js';
import { AFTERMATH } from '../src/sim/aftermath.js';
import { createMatch, orderMove } from '../src/sim/match.js';
import { unitAt } from '../src/sim/air_trial.js';
import { damageStructure, footprintSeen, hqOf } from '../src/sim/structures.js';
import { createLobby, SNAP_EVERY } from '../server/lobby.js';
import { createOnlineView } from '../src/net/online_view.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const steps = (s) => Math.round(s / SIM_DT);
const ALL = steps(AFTERMATH.seconds);

/** A duel: each side has a unit on its way that the other does not see, and with `fight` three tanks of each are shooting round side 1's HQ. */
function field(fight) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 3 });
  const [own, foe] = [hqOf(m, 0), hqOf(m, 1)];
  const movers = [unitAt(m, 0, 'light', own.x + 30, own.z), unitAt(m, 1, 'light', foe.x + 10, foe.z - 60, Math.PI)];
  if (fight) for (const across of [-9, 0, 9]) { unitAt(m, 0, 'heavy', foe.x - 44, foe.z + across); unitAt(m, 1, 'lynx', foe.x - 20, foe.z + across, Math.PI); }
  assert.ok(orderMove(m, 0, [movers[0].id], own.x + 130, own.z).ok && orderMove(m, 1, [movers[1].id], foe.x - 80, foe.z - 110).ok);
  return m;
}

/** A lobby whose connections keep what they are sent (`got`) and show it on a page's own view (`view`); `refuse(conn, msg)`: send() says no. */
function setup({ fight = true } = {}) {
  const env = { wall: 0, games: [], ends: [], refuse: () => false, tokens: 0 };
  const send = (c, msg) => {
    if (env.refuse(c, msg)) return false;
    const m = JSON.parse(JSON.stringify(msg));
    c.got.push(m);
    if (m.type === 'full') assert.ok(!c.view.applyFull(m, env.wall).lost); else if (m.type === 'snap') c.view.applySnap(m, env.wall);
    return true;
  };
  const lobby = env.lobby = createLobby({
    createMatch: () => field(fight), now: () => env.wall, random: () => 0, profileRandom: () => 0.5, newToken: () => `token_${++env.tokens}`, send, defaultLevel: 'fixture',
    gameLog: (g) => env.games.push(g), onEnd: (e) => env.ends.push({ ...e, stats: structuredClone(e.match.stats), time: e.match.time }),
  });
  env.join = (token = null) => { const c = { got: [], view: createOnlineView() }; lobby.open(c); lobby.message(c, { type: 'hello', token }); return c; };
  env.run = (n) => { for (let i = 0; i < n; i++) { lobby.step(); env.wall += SIM_DT; } };
  env.token = (c) => of(c, 'welcome')[0].token;
  /** a (side 0) and b (side 1) a second into a match; or a alone against the computer. */
  env.play = (alone = false) => {
    const a = env.join(), b = alone ? null : env.join();
    for (const c of alone ? [a] : [a, b]) lobby.message(c, { type: alone ? 'playBot' : 'play' });
    env.run(30);
    return { a, b, m: lobby.match };
  };
  return env;
}

/** The unit of `side` that is on its way. */
const mover = (m, side) => m.tanks.find((t) => t.side === side);
const of = (c, type, from = 0) => c.got.slice(from).filter((m) => m.type === type);
const told = (c, type, from = 0) => of(c, 'snap', from).flatMap((s) => s.events).filter((e) => e.type === type);
/** How a match can be decided; side 0 wins, but for `draw`. */
const decide = {
  base(env) { damageStructure(env.lobby.match, hqOf(env.lobby.match, 1), 1e9, null); env.run(1); },
  clock(env) { env.lobby.match.stats[0].damageDone = 100; env.lobby.match.time = RULES.matchTime; env.run(1); },
  draw(env) { for (const s of env.lobby.match.stats) s.damageDone = 50; env.lobby.match.time = RULES.matchTime; env.run(1); },
};

test('after the result both players keep getting snapshots, of a battle that goes on, for AFTERMATH.seconds and no longer', () => {
  const env = setup(), { a, b, m } = env.play();
  decide.base(env);
  assert.deepEqual([env.lobby.state, m.result], ['ended', { winner: 0, reason: 'base' }]);
  const end = m.time, from = [a, b].map((c) => c.got.length), was = [0, 1].map((side) => ({ ...mover(m, side) }));
  env.run(ALL);
  for (const [side, c] of [a, b].entries()) {
    const list = of(c, 'snap', from[side]);
    assert.ok(Math.abs(list.length - ALL / SNAP_EVERY) <= 1, `${list.length} snapshots in ${AFTERMATH.seconds} s`);
    for (let i = 1; i < list.length - 1; i++) assert.ok(Math.abs(list[i].t - list[i - 1].t - SNAP_EVERY * SIM_DT) < 2e-3, `at ${list[i].t}`);
    assert.ok(Math.abs(list.at(-1).t - end - AFTERMATH.seconds) < 2e-3, 'the last step too');
    assert.ok(told(c, 'shot', from[side]).length > 3 && told(c, 'hit', from[side]).length + told(c, 'miss', from[side]).length > 3, 'shells fly and land');
    assert.deepEqual([...new Set(c.got.slice(from[side]).map((x) => x.type))], ['snap']);
    const f = c.view.frame(env.wall + 1), own = mover(m, side), shown = f.units.find((u) => u.id === own.id); // a page of before reads them as any other snapshot
    assert.ok(Math.hypot(own.x - was[side].x, own.z - was[side].z) > 30, 'the units drive on');
    assert.ok(Math.hypot(own.x - shown.x, own.z - shown.z) < 4, 'also on the page');
    assert.deepEqual([f.result, f.structures.find((s) => s.kind === 'hq' && s.side === 1).ruin], [{ winner: 0, reason: 'base' }, true]);
  }
  const still = [a, b].map((c) => c.got.length);
  assert.equal(env.lobby.lingering, false);
  env.run(60);
  assert.deepEqual([a, b].map((c) => c.got.length), still, 'then it is over');
});

for (const [how, winner, reason] of [['base', 0, 'base'], ['clock', 0, 'damage'], ['draw', null, 'damage']]) {
  test(`decided (${how}): told, logged and handed on once, as without the seconds after it`, () => {
    const play = (after) => {
      const env = setup(), { a, b, m } = env.play();
      decide[how](env);
      const stats = structuredClone(m.stats);
      env.run(after);
      assert.deepEqual(m.stats, stats);
      const { ended, ...game } = env.games[0]; // `ended` is the time of day
      return { env, a, b, all: JSON.stringify([env.games.length, game, env.ends.map((e) => [e.result, e.left, e.stats, e.time]), [a, b].map((c) => [of(c, 'welcome'), told(c, 'ended')])]) };
    };
    const { env, a, b, all } = play(ALL + 30);
    assert.equal(all, play(0).all);
    assert.deepEqual([env.games.length, env.ends.length, env.games[0].winner, env.games[0].reason], [1, 1, winner, reason]);
    for (const c of [a, b]) assert.deepEqual([told(c, 'ended').length, of(c, 'welcome').at(-1).state], [1, 'ended']);
  });
}

for (const how of ['clock', 'draw']) {
  test(`decided on the clock (${how}): both are shown every unit, and the HQ of a loser going up, also a winner who never saw it`, () => {
    const env = setup({ fight: false }), { a, b, m } = env.play();
    assert.deepEqual([a, b].map((c) => of(c, 'snap').at(-1).tanks.length), [1, 1], 'each its own: the other is in the fog');
    decide[how](env);
    assert.equal(footprintSeen(m, 0, hqOf(m, 1)), false);
    const from = [a, b].map((c) => c.got.length);
    env.run(ALL);
    for (const [i, c] of [a, b].entries()) {
      const snaps = of(c, 'snap', from[i]), falls = snaps.filter((s) => s.events.some((e) => e.type === 'destroyed' && e.kind === 'hq'));
      assert.ok(snaps.every((s) => s.tanks.length === 2), 'the page has no fog any more');
      assert.equal(falls.length, how === 'draw' ? 0 : 1);
      for (const s of falls) { // the page draws the fall when it has both (render/ruin_fall.js)
        assert.deepEqual(s.events.filter((e) => e.type === 'destroyed').map((e) => [e.kind, e.side]), [['hq', 1]]);
        assert.deepEqual(s.structures.filter((k) => k[2] === 'hq').map((k) => [k[1], k[8]]), [[0, 0], [1, 1]], 'its ruin in the same snapshot');
        assert.ok(s.events.some((e) => e.type === 'soot'));
      }
      const orders = new Set(snaps.flatMap((s) => Object.keys(s.routesChanged ?? {})));
      assert.deepEqual([[...orders], snaps.every((s) => s.money[1 - i] === null)], [[String(mover(m, i).id)], true], 'the orders and the money of the other stay its own');
    }
  });
}

test('a side that left: who stayed gets those seconds and sees the HQ of the other go up, who left gets nothing', () => {
  const env = setup(), { a, b, m } = env.play();
  env.lobby.message(a, { type: 'leave' });
  assert.deepEqual([env.lobby.state, m.result], ['ended', { winner: 1, reason: 'left' }]);
  const from = [a, b].map((c) => c.got.length);
  env.run(ALL + 30);
  assert.ok(of(b, 'snap', from[1]).length >= ALL / SNAP_EVERY - 1);
  assert.equal(b.view.frame(env.wall + 1).structures.find((s) => s.kind === 'hq' && s.side === 0).ruin, true);
  assert.equal(a.got.length, from[0]);
  assert.deepEqual([env.games.length, env.ends.length], [1, 1]);
});

test('a side that left: the page of who stayed learns of the result, once, and of the HQ it never found before that goes up, whether or not the last step brought a snapshot', () => {
  for (const more of [0, 1]) {
    const env = setup(), { a, b, m } = env.play(), events = [], hq = [];
    env.run(more);
    env.lobby.message(a, { type: 'leave' });
    for (let i = 0; i < 30; i++) {
      env.run(1);
      const f = b.view.frame(env.wall);
      events.push(...f.events); hq.push(f.structures.find((s) => s.kind === 'hq' && s.side === 0)?.ruin);
    }
    assert.deepEqual(b.view.frame(env.wall).result, m.result, `${30 + more} steps`);
    assert.deepEqual(events.filter((e) => e.type === 'ended').map((e) => [e.winner, e.reason, e.stats]), [[1, 'left', told(b, 'ended')[0].stats]]);
    assert.deepEqual([...new Set(hq)].filter((r) => r !== undefined), [false, true], `${30 + more} steps: it stands, then it is a ruin`);
  }
});

test('a side that left while who stayed was backed up: a full with the result, and no event tells it again', () => {
  const env = setup(), { a, b, m } = env.play();
  env.refuse = (c, msg) => c === b && (msg.type === 'snap' || msg.type === 'full');
  env.run(10);
  env.refuse = () => false;
  const from = b.got.length;
  env.lobby.message(a, { type: 'leave' });
  env.run(ALL);
  assert.deepEqual([b.got[from].type, of(b, 'full', from).map((f) => f.result), told(b, 'ended', from)], ['full', [m.result], []]); // its page would take a second one for a new result
  assert.deepEqual(b.view.frame(env.wall).result, m.result);
  assert.equal(b.view.log.count, m.tracks.count);
});

test('a reconnect in those seconds: the full of any result, then snapshots that follow on from it', () => {
  const env = setup(), { a, b, m } = env.play();
  decide.base(env);
  env.run(30);
  env.lobby.close(a);
  const from = b.got.length;
  env.run(30);
  assert.equal(of(b, 'snap', from).length, 30 / SNAP_EVERY, 'the other one goes on');
  const back = env.join(env.token(a));
  const [welcome, full] = back.got;
  assert.deepEqual([back.got.length, welcome.type, welcome.state, welcome.side, full.type, full.state, full.result, full.stamps.log], [2, 'welcome', 'ended', 0, 'full', 'ended', m.result, 'all']);
  assert.equal(full.stamps.data.length, m.tracks.count * STAMP_FLOATS);
  env.run(ALL);
  const snaps = of(back, 'snap');
  assert.ok(snaps.length > 80);
  let next = m.tracks.count - snaps.reduce((n, s) => n + s.stamps.data.length / STAMP_FLOATS, 0);
  assert.equal(next, full.stamps.data.length / STAMP_FLOATS);
  for (const s of snaps) { assert.equal(s.stamps.from, next); next += s.stamps.data.length / STAMP_FLOATS; }
  assert.equal(back.view.log.count, m.tracks.count, 'the page has every track');
  assert.ok(told(back, 'crater').length + told(back, 'shot').length > 0);
});

test('backed up in those seconds: one full in place of what it missed, and no event twice', () => {
  const env = setup(), { a, m } = env.play();
  decide.base(env);
  env.run(20);
  env.refuse = (c, msg) => c === a && (msg.type === 'snap' || msg.type === 'full');
  env.run(39);
  m.craters.push({ x: 1, z: 2, r: 1 }); m.events.push({ type: 'crater', x: 1, z: 2, r: 1 });
  env.run(1); // the tick comes between two snapshots, and no snapshot has told of this crater
  env.refuse = () => false;
  const from = a.got.length;
  env.lobby.tick();
  assert.deepEqual(a.got.slice(from).map((x) => [x.type, x.state, x.result]), [['full', 'ended', m.result]]);
  const { craters } = a.got.at(-1);
  env.run(ALL);
  assert.equal(of(a, 'full', from).length, 1);
  assert.ok(Math.abs(of(a, 'snap', from)[0].t - a.got[from].t - SIM_DT) < 2e-3, 'a step later the next snapshot');
  const later = told(a, 'crater', from).map((e) => `${e.x},${e.z}`);
  assert.deepEqual(later.filter((k) => craters.some((c) => `${c[0]},${c[1]}` === k)), [], 'what the full held does not come again');
  assert.equal(craters.length + later.length, m.craters.length);
  assert.equal(a.view.log.count, m.tracks.count);
});

test('a rematch ends them: from the new full on there is nothing of the old match', () => {
  const env = setup(), { a, b, m } = env.play();
  decide.clock(env);
  env.run(60);
  env.lobby.message(a, { type: 'rematch' });
  env.run(10);
  assert.ok(env.lobby.lingering, 'one of the two is no rematch yet');
  const from = [a, b].map((c) => c.got.length), was = m.time;
  env.lobby.message(b, { type: 'rematch' });
  assert.deepEqual([env.lobby.state, env.lobby.lingering, env.lobby.match === m], ['playing', false, false]);
  env.run(60);
  assert.equal(m.time, was, 'the old one is not stepped again');
  for (const [i, c] of [a, b].entries()) {
    const list = c.got.slice(from[i]).filter((x) => 't' in x);
    assert.equal(list[0].type, 'full');
    assert.ok(list.length > 30 && list.every((x) => x.t < 3), 'the new match\'s own time');
  }
  assert.equal(env.games.length, 1);
});

test('nobody left: over at once and for good, also when somebody comes back', () => {
  for (const alone of [true, false]) {
    const env = setup(), { a, b, m } = env.play(alone);
    decide.base(env);
    env.run(30);
    assert.ok(env.lobby.lingering);
    env.lobby.close(a);
    if (b) env.lobby.message(b, { type: 'leave' }); // on the end screen: its seat is the computer's now
    env.run(1);
    assert.equal(env.lobby.lingering, false);
    const t = m.time;
    const back = env.join(env.token(a));
    env.run(30);
    assert.equal(m.time, t);
    assert.deepEqual(back.got.map((x) => [x.type, x.state]), [['welcome', 'ended'], ['full', 'ended']], 'as after any result');
  }
});

test('those seconds take no order, and a failure in them is told once and ends them; the rematch still comes', () => {
  const env = setup(), { a, b, m } = env.play();
  decide.base(env);
  const mine = mover(m, 0), dest = { ...mine.dest }, from = a.got.length;
  env.lobby.message(a, { type: 'move', ids: [mine.id], x: 200, z: 60 });
  env.lobby.message(a, { type: 'buy', kind: 'light' });
  env.run(10);
  assert.deepEqual({ ...mine.dest }, dest);
  assert.equal(of(a, 'refused', from).length, 0);
  const { tanks } = m;
  m.tanks = null;
  assert.throws(() => env.lobby.step());
  assert.equal(env.lobby.lingering, false);
  env.run(5);
  m.tanks = tanks;
  for (const c of [a, b]) env.lobby.message(c, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.games.length, 1);
});
