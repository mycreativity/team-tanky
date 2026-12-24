// Issue #431: the computer and the Armadillo (src/sim/bot_picket.js; wiki Spec-2026-12-23-armadillo-design, "The computer opponent").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuild, orderBuy, stepMatch } from '../src/sim/match.js';
import { finishedOf, hqOf } from '../src/sim/structures.js';
import { createBot } from '../src/sim/bot.js';
import { AGAIN, AHEAD, BEHIND_BY, FORGET, FRESH, GROUP, LINE, ROW, SPREAD, STOP_AT, createPicketBrain, dugIn, picketBuy, picketSaw, picketStep } from '../src/sim/bot_picket.js';

const level = fixtureLevel(), see = (id, kind, o) => ({ id, kind, x: 0, z: 0, hp: 1, share: 1, speed: 0, ...o });

/** A duel in which side 0 has the finished extension(s) `kinds` and 500K. */
function duel(kinds = ['extTracked'], loadouts) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4, ...(loadouts && { loadouts }) }), hq = hqOf(m, 0);
  for (const kind of kinds) {
    m.money[0] = 500000;
    let r = null;
    for (let dir = 0; dir < 4 && !r?.ok; dir++) for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) { r = orderBuild(m, 0, kind, hq.x + dx, hq.z + dz, dir); if (r.ok) break; }
    assert.ok(r.ok, r.reason);
    while (!finishedOf(m, 0, kind)) { stepMatch(m); drainEvents(m); }
  }
  m.money[0] = 500000;
  return m;
}

test('it buys Armadillos against light and fast units it saw lately, behind a line, one at a time, only when it is outnumbered, and not right after a loss', () => {
  const m = duel(), s = createPicketBrain(), two = [see(900, 'light'), see(901, 'buggy')], many = Array.from({ length: LINE + BEHIND_BY }, (_, i) => see(900 + i, 'light')), ask = (others = LINE, known = many) => picketBuy(s, m, 0, m.money[0], others, known);
  assert.equal(ask(), null, 'nothing seen');
  picketSaw(s, two, m.time);
  assert.deepEqual(ask(), { type: 'buy', kind: 'picket', why: 'picket' });
  assert.equal(ask(LINE - 1), null, 'its line first');
  assert.equal(ask(LINE + 1), null, 'as many guns as the enemy: it attacks and digs nothing in');
  assert.equal(picketBuy(s, m, 0, RULES.cost.picket - 1, LINE, many), null, 'no money');
  picketSaw(s, [see(902, 'heavy'), see(903, 'mortar')], m.time);
  assert.equal(ask(), null, 'as many that break it as it would stop');
  s.seen.delete(902); s.seen.delete(903);
  for (let i = 0; i < GROUP; i++) { assert.ok(ask()); assert.ok(orderBuy(m, 0, 'picket').ok); }
  assert.equal(ask(), null, 'the group is there or being built');
  const b = duel(), u = createPicketBrain(), foes = [see(900, 'light'), see(901, 'laser'), ...many.slice(2)];
  picketSaw(u, foes, b.time, 2); picketSaw(u, foes, b.time, 1);
  assert.equal(picketBuy(u, b, 0, b.money[0], LINE, foes), null, 'one was just lost');
  u.lostAt = b.time - AGAIN;
  assert.ok(picketBuy(u, b, 0, b.money[0], LINE, foes));
  picketSaw(u, [], b.time + FORGET + 1, 1);
  assert.equal(u.seen.size, 0, 'and forgets them');
  const none = duel(['extTracked'], [['light', 'lynx', 'heavy'], ['light', 'lynx', 'heavy']]), w = createPicketBrain();
  picketSaw(w, foes, none.time);
  assert.equal(picketBuy(w, none, 0, none.money[0], LINE, foes), null, 'not in its loadout');
});

test('it orders no more than the maximum the control room allows', () => {
  const m = duel(), s = createPicketBrain(), foes = Array.from({ length: LINE + BEHIND_BY }, (_, i) => see(900 + i, 'light')), before = RULES.picket.max;
  picketSaw(s, foes, m.time);
  assert.ok(picketBuy(s, m, 0, m.money[0], LINE, foes));
  try {
    RULES.picket.max = 0;
    assert.equal(picketBuy(s, m, 0, m.money[0], LINE, foes), null, 'a purchase the match refuses');
    assert.equal(orderBuy(m, 0, 'picket').ok, false);
  } finally { if (before === undefined) delete RULES.picket.max; else RULES.picket.max = before; }
});

test('a row of enemy ones in the ground makes it buy what hits from above', () => {
  const row = Array.from({ length: ROW }, (_, i) => see(900 + i, 'picket', { dug: true })), s = createPicketBrain();
  assert.equal(dugIn([...row, see(950, 'picket')]).length, ROW);
  const wheels = duel(['extWheeled']), tracks = duel();
  assert.equal(picketBuy(s, wheels, 0, 500000, 0, row.slice(1)), null, 'one is no row');
  assert.deepEqual(picketBuy(s, wheels, 0, 500000, 0, row), { type: 'buy', kind: 'mortar', why: 'dug-in' });
  assert.deepEqual(picketBuy(s, tracks, 0, 500000, 0, row), { type: 'buy', kind: 'howitzer', why: 'dug-in' });
});

test('each drives to its place in front of the muster and is then left in the ground', () => {
  const m = duel(), s = createPicketBrain(), geo = { site: { x: 100, z: 100, r: 10 }, ux: 1, uz: 0, nx: 0, nz: 1 }, orders = [], used = new Set();
  const mine = [1, 2].map((id) => createTank({ id, side: 0, kind: 'picket', x: 60, z: 100 })), go = () => { orders.length = 0; used.clear(); picketStep(s, m, { geo, mine, used, usable: (_, t, p) => ({ ...p }), orders, max: 9 }); };
  go();
  assert.deepEqual(orders.map((o) => [o.ids[0], o.x, o.z]), [[1, 100 + AHEAD, 100 + SPREAD], [2, 100 + AHEAD, 100 - SPREAD]]);
  mine.forEach((t, i) => { t.x = orders[i].x; t.z = orders[i].z; });
  m.time += 100;
  go();
  assert.deepEqual([orders.length, [...used]], [0, [1, 2]], 'no order wakes it, and no other rule may use it');
});

test('on the road it digs in at once when an enemy gun comes near, once, and not for an old sighting or an unarmed one', () => {
  const m = duel(), geo = { site: { x: 100, z: 100, r: 10 }, ux: 1, uz: 0, nx: 0, nz: 1 };
  const run = (foe) => {
    const s = createPicketBrain(), orders = [], t = createTank({ id: 1, side: 0, kind: 'picket', x: 60, z: 100 });
    const go = () => { orders.length = 0; picketStep(s, m, { geo, mine: [t], known: [foe], used: new Set(), usable: (_, u, p) => ({ ...p }), orders, max: 9 }); return orders.map((o) => o.why); };
    const first = go();
    t.path = [{ x: 142, z: 111 }];
    const second = go(), at = orders[0] && [orders[0].x, orders[0].z];
    t.path = null; m.time += 100;
    return { first, second, at, later: go() };
  };
  const near = { x: 60 + STOP_AT - 1, z: 100 };
  assert.deepEqual(run(see(900, 'light', { ...near, at: m.time })), { first: ['picket-place'], second: ['picket-stop'], at: [60, 100], later: [] });
  assert.deepEqual(run(see(900, 'light', { x: 60 + STOP_AT + 1, z: 100, at: m.time })).second, [], 'too far away to matter');
  assert.deepEqual(run(see(900, 'light', { ...near, at: m.time - FRESH - 1 })).second, [], 'seen too long ago');
  assert.deepEqual(run(see(900, 'radar', { ...near, at: m.time })).second, [], 'no gun');
});

test('in a whole think it is no fighting tank: no strike and no focus order for it', () => {
  const m = duel(), bot = createBot(0, { seed: 3 });
  const own = createTank({ id: 700, side: 0, kind: 'picket', x: hqOf(m, 0).x + 30, z: hqOf(m, 0).z });
  m.tanks.push(own);
  for (let i = 0; i < 30 * 40; i++) {
    for (const o of bot.think(m) ?? []) if (o.ids?.includes(700)) assert.match(o.why, /^picket-(place|stop)$/);
    stepMatch(m); drainEvents(m);
  }
});
