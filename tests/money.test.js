import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid, regionAt, speedAt } from '../src/world/navgrid.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderBuy, orderMove, spawnSpot, stepMatch, drainEvents, baseOf, islandCentre } from '../src/sim/match.js';
import { incomeRate, canAfford } from '../src/sim/money.js';
import { duelResult } from '../src/sim/capture.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const BIG = { kind: 'capture', x: 240, z: 141, r: 12.5 };
const NORTH = { x: 240, z: 81, r: 8 }, SOUTH = { x: 240, z: 201, r: 8 };
const three = fixtureLevel({ sites: [BIG], smallPoints: [SOUTH, NORTH] });
const single = fixtureLevel({ sites: [BIG] });
// The same island with task 16's base buildings: each 30 m behind its base, facing the centre.
const withSites = { ...fixtureLevel({ sites: [BIG] }) };
withSites.baseSites = [
  { side: 0, x: baseOf(withSites, 0).x - 30, z: baseOf(withSites, 0).z, heading: 0 },
  { side: 1, x: baseOf(withSites, 1).x + 30, z: baseOf(withSites, 1).z, heading: Math.PI },
];

const duel = (level) => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });
const own = (m, owners) => owners.forEach((o, i) => { m.capture[i].owner = o; m.capture[i].progress = o === 0 ? 1 : o === 1 ? -1 : 0; });
const bars = (owners) => owners.map((owner) => ({ owner, progress: 0 }));

test('income: 2, 4, 11 and 13 a second with 0 to 3 points; 2 or 4 with a single point', () => {
  const { income: I, incomePerPoint: P, incomeBonus2: B } = RULES;
  assert.deepEqual([I, I + P, I + 2 * P + B, I + 3 * P + B], [2, 4, 11, 13]); // the owner's values, 5 December 2026
  assert.equal(incomeRate(bars([null, null, null]), 0), I);
  assert.equal(incomeRate(bars([0, null, 1]), 0), I + P);
  assert.equal(incomeRate(bars([0, null, 1]), 1), I + P);
  assert.equal(incomeRate(bars([0, 0, 1]), 0), I + 2 * P + B);
  assert.equal(incomeRate(bars([0, 0, 1]), 1), I + P);
  assert.equal(incomeRate(bars([1, 1, 1]), 1), I + 3 * P + B);
  assert.equal(incomeRate(bars([1, 1, 1]), 0), I);
  assert.equal(incomeRate(bars([null]), 0), I);
  assert.equal(incomeRate(bars([0]), 0), I + P);
  assert.equal(incomeRate(bars([0]), 1), I);
});

test('the step credits the rate every SIM_DT: ten seconds holding two points pays 110', () => {
  const m = duel(three);
  assert.deepEqual(m.money, [RULES.startMoney, RULES.startMoney]);
  assert.deepEqual(m.rate, [RULES.income, RULES.income]);
  own(m, [0, 0, null]);
  m.tanks = []; // nobody moves, nobody captures, the bars stay as set
  m.money = [100, 100]; // and nobody is out: both can buy a light tank
  for (let i = 0; i < Math.round(10 / SIM_DT); i++) stepMatch(m);
  assert.equal(m.result, null);
  assert.deepEqual(m.rate, [11, 2]);
  assert.ok(Math.abs(m.money[0] - 210) < 1e-6, String(m.money[0]));
  assert.ok(Math.abs(m.money[1] - 120) < 1e-6, String(m.money[1]));
  // A single point: 4 for its owner.
  const s = duel(single);
  own(s, [1]);
  for (let i = 0; i < Math.round(1 / SIM_DT); i++) stepMatch(s);
  assert.deepEqual(s.rate, [2, 4]);
});

test('a buy takes the money and spawns in front of the base building, facing the centre', () => {
  const m = duel(withSites);
  drainEvents(m);
  m.money = [300, 300];
  const before = m.tanks.length, id = m.nextId;
  const r = orderBuy(m, 0, 'heavy');
  assert.deepEqual(r, { ok: true, id });
  assert.equal(m.money[0], 300 - RULES.cost.heavy);
  assert.equal(m.money[1], 300);
  assert.equal(m.tanks.length, before + 1);
  assert.equal(m.nextId, id + 1);
  const t = m.tanks.at(-1);
  assert.equal(t.id, id); assert.equal(t.side, 0); assert.equal(t.kind, 'heavy'); assert.equal(t.hp, RULES.heavy.hp);
  assert.equal(t.path, null); assert.equal(t.target, null);
  const site = withSites.baseSites[0], centre = islandCentre(withSites);
  const d = Math.hypot(t.x - site.x, t.z - site.z);
  assert.ok(d >= 10 + RULES.heavy.bodyRadius && d <= 30, `spawned ${d.toFixed(1)} m from the building`);
  assert.ok((t.x - site.x) * (centre.x - site.x) > 0, 'on the side facing the island centre');
  assert.ok(speedAt(m.nav, t.x, t.z) > 0);
  const face = Math.atan2(centre.z - t.z, centre.x - t.x);
  assert.ok(Math.abs(t.heading - face) < 1e-9);
  for (const o of m.tanks) if (o !== t) assert.ok(Math.hypot(o.x - t.x, o.z - t.z) >= RULES.heavy.bodyRadius + RULES[o.kind].bodyRadius);
  assert.deepEqual(drainEvents(m), [{ type: 'bought', side: 0, kind: 'heavy', id }]);
  assert.equal(m.stats[0].bought, 1);
  assert.equal(m.stats[1].bought, 0);
  // A second buy stands beside the first, not on it.
  m.money[0] = RULES.cost.light;
  const r2 = orderBuy(m, 0, 'light');
  assert.ok(r2.ok);
  const u = m.tanks.at(-1);
  assert.ok(Math.hypot(u.x - t.x, u.z - t.z) >= RULES.heavy.bodyRadius + RULES.light.bodyRadius);
});

test('without a base building the tank spawns at the side\'s start point', () => {
  const m = duel(single);
  m.tanks = m.tanks.filter((t) => t.side === 1); // side 0's start block is empty
  const base = baseOf(single, 0), centre = islandCentre(single);
  const p = spawnSpot(m, 0, 'light');
  const f = Math.atan2(centre.z - base.z, centre.x - base.x);
  const start = { x: base.x + Math.cos(f) * 16, z: base.z + Math.sin(f) * 16 };
  assert.ok(Math.hypot(p.x - start.x, p.z - start.z) < 1e-9, JSON.stringify(p));
  assert.equal(regionAt(m.nav, p.x, p.z), regionAt(m.nav, base.x, base.z));
});

test('refusals: money, cap and a blocked spot; nothing changes', () => {
  const m = duel(withSites);
  drainEvents(m);
  m.money[0] = RULES.cost.heavy - 0.01;
  assert.deepEqual(orderBuy(m, 0, 'heavy'), { ok: false, reason: 'money' });
  assert.ok(orderBuy(m, 0, 'light').ok); // a light is affordable
  m.money[0] = 10000;
  while (m.tanks.filter((t) => t.side === 0).length < RULES.unitCap) assert.ok(orderBuy(m, 0, 'light').ok);
  const n = m.tanks.length, money = m.money[0];
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'cap' });
  assert.equal(m.tanks.length, n); assert.equal(m.money[0], money);
  assert.deepEqual(orderBuy(m, 1, 'tank'), { ok: false, reason: 'kind' });
  // Blocked: a body covers everything around the building.
  const site = withSites.baseSites[1];
  m.money[1] = RULES.cost.light; // enough: only the spot refuses
  m.wrecks.push({ id: 999, side: 1, kind: 'heavy', x: site.x, z: site.z, r: 80 });
  const before = m.money[1];
  assert.deepEqual(orderBuy(m, 1, 'light'), { ok: false, reason: 'blocked' });
  assert.equal(m.money[1], before);
  assert.equal(m.stats[1].bought, 0);
  assert.ok(drainEvents(m).every((e) => e.type === 'bought' && e.side === 0));
  m.result = { winner: 0, reason: 'points' };
  assert.deepEqual(orderBuy(m, 0, 'light'), { ok: false, reason: 'ended' });
});

test('the cap counts live tanks only: a wreck frees a place', () => {
  const m = duel(withSites);
  m.money[0] = 10000;
  while (m.tanks.filter((t) => t.side === 0).length < RULES.unitCap) assert.ok(orderBuy(m, 0, 'light').ok);
  assert.equal(orderBuy(m, 0, 'light').reason, 'cap');
  const t = m.tanks.find((k) => k.side === 0);
  t.hp = 0; // destroyed (still in the list until combat moves it, and it does not count either)
  assert.ok(orderBuy(m, 0, 'light').ok);
});

test('elimination waits while a light tank is affordable', () => {
  const m = duel(single);
  for (const t of m.tanks) if (t.side === 1) t.hp = 0;
  m.money[1] = RULES.cost.light;
  assert.equal(duelResult(m), null, 'side 1 can still buy');
  m.money[1] = RULES.cost.light - 1;
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'eliminated' });
  // Both without tanks: both out is a draw; one able to buy plays on.
  for (const t of m.tanks) t.hp = 0;
  m.money = [0, 0];
  assert.deepEqual(duelResult(m), { winner: null, reason: 'draw' });
  m.money = [0, RULES.cost.light];
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'eliminated' });
  m.money = [RULES.cost.light, RULES.cost.light];
  assert.equal(duelResult(m), null);
  // In the step: income lifts a side over the light tank's price, and it is never out after.
  const s = duel(single);
  s.tanks = s.tanks.filter((t) => t.side === 0);
  s.money[1] = RULES.cost.light - RULES.income * SIM_DT / 2; // less than one step of income short: the step pays before the result
  for (let i = 0; i < 30; i++) stepMatch(s);
  assert.equal(s.result, null);
  assert.ok(canAfford(s.money[1], 'light'));
});

test('a bought tank takes orders and drives', () => {
  const m = duel(withSites);
  m.money[0] = RULES.cost.light;
  const { id } = orderBuy(m, 0, 'light');
  const t = m.tanks.find((k) => k.id === id);
  const r = orderMove(m, 0, [id], t.x + 40, t.z);
  assert.ok(r.ok, JSON.stringify(r));
  const x0 = t.x;
  for (let i = 0; i < 60; i++) stepMatch(m);
  assert.ok(t.x > x0 + 5, `drove ${(t.x - x0).toFixed(1)} m`);
});

test('a buy is deterministic and its id never repeats a wreck\'s', () => {
  const a = duel(withSites), b = duel(withSites);
  const wreck = a.tanks.find((t) => t.side === 1);
  a.tanks = a.tanks.filter((t) => t !== wreck);
  a.wrecks.push({ ...wreck, hp: undefined });
  b.tanks = b.tanks.filter((t) => t.id !== wreck.id);
  b.wrecks.push({ ...wreck, hp: undefined });
  const ra = orderBuy(a, 1, 'light'), rb = orderBuy(b, 1, 'light');
  assert.deepEqual(ra, rb);
  assert.notEqual(ra.id, wreck.id);
  assert.deepEqual(a.tanks.at(-1), b.tanks.at(-1));
});
