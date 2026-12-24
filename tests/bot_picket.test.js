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
import { AGAIN, AHEAD, AHEAD_BY, FORGET, GROUP, LINE, ROW, SPREAD, createPicketBrain, dugIn, picketBuy, picketSaw, picketStep } from '../src/sim/bot_picket.js';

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

test('it buys Armadillos against light and fast units it saw lately, behind a line, two at most, and not right after a loss', () => {
  const m = duel(), s = createPicketBrain(), two = [see(900, 'light'), see(901, 'buggy')], ask = (others = LINE, known = two) => picketBuy(s, m, 0, m.money[0], others, known);
  assert.equal(ask(), null, 'nothing seen');
  picketSaw(s, two, m.time);
  assert.deepEqual(ask(), { type: 'buy', kind: 'picket', why: 'picket' });
  assert.equal(ask(LINE - 1), null, 'its line first');
  assert.equal(ask(two.length + AHEAD_BY + 1), null, 'it outnumbers the enemy: it attacks and digs nothing in');
  assert.equal(picketBuy(s, m, 0, RULES.cost.picket - 1, LINE, two), null, 'no money');
  picketSaw(s, [see(902, 'heavy'), see(903, 'mortar')], m.time);
  assert.equal(ask(), null, 'as many that break it as it would stop');
  s.seen.delete(902); s.seen.delete(903);
  for (let i = 0; i < GROUP; i++) { assert.ok(ask()); assert.ok(orderBuy(m, 0, 'picket').ok); }
  assert.equal(ask(), null, 'the group is there or being built');
  const b = duel(), u = createPicketBrain(), foes = [see(900, 'light'), see(901, 'laser')];
  picketSaw(u, foes, b.time, 2); picketSaw(u, foes, b.time, 1);
  assert.equal(picketBuy(u, b, 0, b.money[0], LINE, foes), null, 'one was just lost');
  u.lostAt = b.time - AGAIN;
  assert.ok(picketBuy(u, b, 0, b.money[0], LINE, foes));
  picketSaw(u, [], b.time + FORGET + 1, 1);
  assert.equal(u.seen.size, 0, 'and forgets them');
  const none = duel(['extTracked'], [['light', 'lynx', 'heavy'], ['light', 'lynx', 'heavy']]), w = createPicketBrain();
  picketSaw(w, foes, none.time);
  assert.equal(picketBuy(w, none, 0, none.money[0], LINE, []), null, 'not in its loadout');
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

test('in a whole think it is no fighting tank: no strike and no focus order for it', () => {
  const m = duel(), bot = createBot(0, { seed: 3 });
  const own = createTank({ id: 700, side: 0, kind: 'picket', x: hqOf(m, 0).x + 30, z: hqOf(m, 0).z });
  m.tanks.push(own);
  for (let i = 0; i < 30 * 40; i++) {
    for (const o of bot.think(m) ?? []) if (o.ids?.includes(700)) assert.equal(o.why, 'picket-place');
    stepMatch(m); drainEvents(m);
  }
});
