// Auto-target rules (owner, 2026-12-08): tanks shoot enemy buildings when no unit is a target; the HQ gun keeps its lock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { BASE_HQ } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, createMatch, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { createHqs } from '../src/sim/hq.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const sited = () => {
  const l = fixtureLevel();
  l.baseSites = [
    { side: 0, x: baseOf(l, 0).x - 30, z: baseOf(l, 0).z, heading: 0, ...BASE_HQ },
    { side: 1, x: baseOf(l, 1).x + 30, z: baseOf(l, 1).z, heading: Math.PI, ...BASE_HQ },
  ];
  return l;
};
const TOUGH = 1e6;
/** Side 1's HQ with side 0 tanks `gaps` metres in front of it (and side 1 tanks via `foes` offsets in z). */
function setup(gaps, seed = 1) {
  const l = sited(), hq = createHqs(l)[1];
  const m = createMatch(l, buildNavGrid(l), { mode: 'sandbox', opening: false, seed });
  m.tanks = gaps.map((g, i) => ({ ...createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: hq.x - hq.length / 2 - g, z: hq.z + i * 6 }), hp: TOUGH }));
  return m;
}
const run = (m, n) => { const ev = []; for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };
const shotsBy = (ev, id) => ev.filter((e) => e.type === 'shot' && e.id === id);

test('a tank with no unit near shoots the enemy HQ by itself', () => {
  const m = setup([RULES.heavy.range - 10]);
  assert.ok(shotsBy(run(m, 200), m.tanks[0].id).some((e) => e.target === m.hqs[1].id), 'it fired at the HQ');
});

test('an enemy unit in range is shot before a building', () => {
  const m = setup([RULES.heavy.range - 10]);
  const foe = createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: m.tanks[0].x + 30, z: m.tanks[0].z });
  m.tanks.push(foe); m.tanks[0].heading = 0;
  const shots = shotsBy(run(m, 200), m.tanks[0].id);
  assert.ok(shots.length >= 1);
  assert.ok(shots.every((e) => e.target === foe.id), 'only the unit');
});

test('the HQ gun keeps its lock on the first target when a closer unit arrives', () => {
  const m = setup([RULES.hq.defence.range - 8]);
  const first = m.tanks[0];
  run(m, 60);
  assert.equal(m.hqs[1].lock, first.id, 'locked');
  m.tanks.push({ ...createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: first.x + 25, z: first.z + 4 }), hp: TOUGH });
  const shots = shotsBy(run(m, 400), m.hqs[1].id);
  assert.ok(shots.length >= 2);
  assert.ok(shots.every((e) => e.target === first.id), 'never switched');
});

test('the HQ gun picks again after a kill and when the target leaves range', () => {
  const m = setup([RULES.hq.defence.range - 8, RULES.hq.defence.range - 5]);
  const [a, b] = m.tanks;
  run(m, 60);
  const locked = m.hqs[1].lock;
  assert.ok(locked === a.id || locked === b.id);
  const other = locked === a.id ? b : a, lockedTank = locked === a.id ? a : b;
  lockedTank.x -= 500; // out of range
  run(m, 60);
  assert.equal(m.hqs[1].lock, other.id, 're-locked on the other');
  other.hp = 0; // destroyed
  run(m, 150);
  assert.equal(m.hqs[1].lock, null);
});

test('lock and building fire are deterministic per seed', () => {
  const go = () => run(setup([RULES.hq.defence.range - 8, RULES.heavy.range - 10], 3), 300);
  assert.deepEqual(go(), go());
});

// ---- chase within a leash ----
/** One side 0 heavy at the middle of a flat fixture, a side 1 heavy `d` metres east of it. */
function duel(d, seed = 1) {
  const l = fixtureLevel();
  const m = createMatch(l, buildNavGrid(l), { mode: 'sandbox', opening: false, seed });
  m.hqs.forEach((h) => { h.hp = 0; });
  const c = baseOf(l, 0);
  m.tanks = [
    { ...createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: c.x + 60, z: c.z }), hp: TOUGH },
    { ...createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: c.x + 60 + d, z: c.z }), hp: TOUGH, reload: Infinity },
  ];
  return m;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('an idle tank drives towards an enemy it sees outside its range, within the leash, and fires', () => {
  const m = duel(RULES.heavy.range + 15);
  const [t, foe] = m.tanks, x0 = t.x;
  const ev = run(m, 400);
  assert.ok(t.x > x0 + 3 || shotsBy(ev, t.id).length, 'it moved on');
  assert.ok(shotsBy(ev, t.id).length >= 1, 'then fired');
  assert.ok(dist(t, foe) <= RULES.heavy.range + 1);
});

test('the chase stops at the leash and the tank drives back to where it stood', () => {
  const m = duel(RULES.heavy.range + RULES.chaseLeash - 3);
  const [t, foe] = m.tanks, home = { x: t.x, z: t.z };
  let far = 0;
  for (let i = 0; i < 300; i++) { stepMatch(m); far = Math.max(far, dist(t, home)); foe.x += 0.12; }
  assert.ok(far > 5, 'it chased');
  assert.ok(far <= RULES.chaseLeash + 8, `leash held (${far.toFixed(1)})`);
  foe.x += 400; // out of sight/leash for good
  run(m, 800);
  assert.ok(dist(t, home) < 6, `back home (${dist(t, home).toFixed(1)})`);
});

test('a player order cancels the chase; a target beyond the leash is not chased', () => {
  const m = duel(RULES.heavy.range + 15);
  const [t] = m.tanks;
  run(m, 10);
  assert.equal(t.target, m.tanks[1].id);
  orderMove(m, 0, [t.id], t.x - 20, t.z);
  assert.equal(t.target, null);
  assert.equal(t.stand, null);
  const far = duel(RULES.heavy.range + RULES.chaseLeash + 20);
  run(far, 20);
  assert.equal(far.tanks[0].target, null);
});

test('chase is deterministic', () => {
  const go = () => { const m = duel(RULES.heavy.range + 15, 5); run(m, 300); return [m.tanks[0].x, m.tanks[0].z, m.events.length]; };
  assert.deepEqual(go(), go());
});
