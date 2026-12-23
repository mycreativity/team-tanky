// Issue #429: the computer and the Fox (src/sim/bot_raider.js; wiki Spec-2026-12-23-fox-design, "The computer opponent").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, orderBuild, orderBuy, stepMatch } from '../src/sim/match.js';
import { finishedOf, hqOf } from '../src/sim/structures.js';
import { AGAIN, FORGET, GROUP, LINE, createRaiderBrain, raiderBuy, raiderSaw, raiderStep } from '../src/sim/bot_raider.js';

const level = fixtureLevel();
const see = (id, kind, x = 0, z = 0) => ({ id, kind, x, z, hp: RULES[kind].hp, share: 1, speed: 0 });

/** A duel in which side 0 has a finished wheeled extension and 500K. */
function duel(loadouts) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4, ...(loadouts && { loadouts }) });
  m.money[0] = 500000;
  const hq = hqOf(m, 0);
  let r = null;
  for (let dir = 0; dir < 4 && !r?.ok; dir++) for (const [dx, dz] of [[14, 0], [-14, 0], [0, 14], [0, -14]]) { r = orderBuild(m, 0, 'extWheeled', hq.x + dx, hq.z + dz, dir); if (r.ok) break; }
  assert.ok(r.ok, r.reason);
  while (!finishedOf(m, 0, 'extWheeled')) { stepMatch(m); drainEvents(m); }
  m.money[0] = 500000;
  return m;
}

test('three Foxes stand on the field within 30 s of a wheeled start', () => {
  const m = duel();
  m.money[0] = 3 * RULES.cost.raider;
  const from = m.time - RULES.structure.extWheeled.buildTime;
  for (let i = 0; i < 3; i++) assert.ok(orderBuy(m, 0, 'raider').ok);
  const out = () => m.tanks.filter((t) => t.side === 0 && t.kind === 'raider' && !(t.exit && !t.exit.arrived)).length;
  while (out() < 3 && m.time - from < 60) { stepMatch(m); drainEvents(m); }
  assert.ok(m.time - from <= 30, `${(m.time - from).toFixed(1)} s`);
});

test('it buys Foxes only against Bisons and Vipers it saw lately, behind a line of other units, as many as the group, and not again right after a loss', () => {
  const m = duel(), s = createRaiderBrain(), ask = (others = LINE) => raiderBuy(s, m, 0, m.money[0], others);
  assert.equal(ask(), null, 'nothing seen');
  raiderSaw(s, [see(900, 'light'), see(901, 'buggy')], m.time);
  assert.equal(ask(), null, 'nothing for a Fox');
  raiderSaw(s, [see(902, 'heavy')], m.time);
  assert.deepEqual(ask(), { type: 'buy', kind: 'raider', why: 'raider' });
  assert.equal(raiderBuy(s, m, 0, RULES.cost.raider - 1, LINE), null, 'no money');
  assert.equal(ask(LINE - 1), null, 'its line first');
  for (let i = 0; i < GROUP; i++) { assert.ok(ask(), `Fox ${i + 1}`); assert.ok(orderBuy(m, 0, 'raider').ok); }
  assert.equal(ask(), null, 'the group is there or being built');
  assert.ok(GROUP >= 2 && GROUP <= 3, 'two or three at a time');
  const b = duel(), u = createRaiderBrain(), foe = [see(902, 'heavy')];
  raiderSaw(u, foe, b.time, 2); raiderSaw(u, foe, b.time, 1);
  assert.equal(raiderBuy(u, b, 0, b.money[0], LINE), null, 'one was just lost');
  u.lostAt = b.time - AGAIN;
  assert.ok(raiderBuy(u, b, 0, b.money[0], LINE), 'and later again');
  const late = duel(), t = createRaiderBrain();
  raiderSaw(t, [see(902, 'atgm')], late.time - FORGET - 1);
  assert.equal(raiderBuy(t, late, 0, late.money[0], LINE), null, 'seen too long ago');
});

test('it buys none outside its loadout', () => {
  const other = duel([['buggy', 'light'], ['heavy']]), t = createRaiderBrain();
  raiderSaw(t, [see(902, 'heavy')], other.time);
  assert.equal(raiderBuy(t, other, 0, other.money[0], LINE), null, 'not in its loadout');
});

/** The orders for one Fox at (0, 0) with `fox` set on it, facing `seen`. */
function ask(seen, fox = {}, difficulty = 'normal') {
  const t = Object.assign(createTank({ id: 1, side: 0, kind: 'raider', x: 0, z: 0 }), fox), orders = [], used = new Set();
  raiderStep({}, { geo: { ux: 1, uz: 0 }, fighting: [t], seenNow: seen, used, usable: (m, k, p) => p, orders, max: 9, difficulty });
  return { orders, used: used.has(1) };
}

test('loaded it goes for the nearest target; empty it drives out of reach, on easy it stands', () => {
  const bison = see(7, 'heavy', 35, 0), jackal = see(8, 'light', 20, 0);
  assert.deepEqual(ask([bison, jackal]).orders.map((o) => [o.type, o.target]), [['attack', 7]], 'the Bison, not the nearer Jackal');
  assert.deepEqual(ask([see(9, 'radar', 60, 0), jackal]).orders.map((o) => [o.type, o.target]), [['attack', 9]], 'an Owl it sees (#390)');
  const { orders: [away], used } = ask([bison], { reload: 8 });
  assert.equal(away.type, 'move'); assert.ok(away.x < -20, `away from it: ${away.x}`); assert.ok(used, 'and no other order');
  assert.equal(ask([bison], { reload: 8 }, 'easy').orders.length, 0, 'on easy it stands');
  assert.equal(ask([bison], { reload: 8, burst: { left: 3, target: 7 } }).orders.some((o) => o.type === 'move'), false, 'not in the middle of a burst');
  assert.equal(ask([see(7, 'heavy', 120, 0)], { reload: 8 }).orders.length, 0, 'out of reach already');
  assert.equal(ask([bison], { reload: 1 }).orders[0].type, 'attack', 'nearly loaded: it turns back');
});

test('it keeps off Hares, Geckos and Lynxes, loaded or not', () => {
  for (const kind of ['buggy', 'laser', 'lynx']) {
    const [o] = ask([see(9, kind, 45, 0)]).orders;
    assert.equal(o?.type, 'move', kind); assert.ok(o.x < 0, `${kind}: away from it`);
  }
  assert.equal(ask([see(9, 'lynx', 45, 0), see(7, 'heavy', 30, 0)]).orders[0].type, 'attack', 'but takes a Bison in its reach first');
  assert.equal(ask([see(8, 'light', 45, 0)]).orders.length, 0, 'a Jackal is left to the other rules');
});

test('loaded it keeps out of its own minimum: another target in reach first, else it makes room', () => {
  const near = see(7, 'heavy', 9, 0), far = see(8, 'atgm', 30, 0);
  const [o] = ask([near]).orders;
  assert.equal(o?.type, 'move', 'nothing else to fire at'); assert.ok(o.x < -20, `away from it: ${o.x}`);
  const beside = ask([see(9, 'light', 9, 0)]).orders[0];
  assert.equal(beside?.type, 'move', 'also from an enemy it does not hunt'); assert.ok(beside.x < 0);
  assert.deepEqual(ask([see(9, 'light', 9, 0), far]).orders.map((q) => [q.type, q.target]), [['attack', 8]]);
  assert.deepEqual(ask([near, far]).orders.map((q) => [q.type, q.target]), [['attack', 8]], 'the Viper in reach, not the nearer Bison');
  assert.equal(ask([see(7, 'heavy', RULES.raider.minRange + 5, 0)]).orders[0].type, 'attack');
  assert.equal(ask([near], { reload: 0.05, burst: { left: 3, target: 8 } }).orders.some((q) => q.type === 'move'), false, 'not in the middle of a burst');
});
