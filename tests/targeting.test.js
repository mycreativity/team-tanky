// Auto-target rules (owner, 2026-12-08): tanks shoot enemy buildings when no unit is a target; the HQ gun keeps its lock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { BASE_HQ } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { createTank } from '../src/sim/drive.js';
import { baseOf, drainEvents, orderMove, stepMatch } from '../src/sim/match.js';
import { createHqs } from '../src/sim/hq.js';
import { isSoft } from '../src/sim/combat.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf, hqsOf } from './helpers/hq.js';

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
  const m = hqMatch(l, buildNavGrid(l), { mode: 'sandbox', seed });
  m.tanks = gaps.map((g, i) => ({ ...createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: hq.x - hq.length / 2 - g, z: hq.z + i * 6 }), hp: TOUGH }));
  return m;
}
const run = (m, n) => { const ev = []; for (let i = 0; i < n; i++) { stepMatch(m); ev.push(...drainEvents(m)); } return ev; };
const shotsBy = (ev, id) => ev.filter((e) => e.type === 'shot' && e.id === id);

test('a tank with no unit near shoots the enemy HQ by itself', () => {
  const m = setup([RULES.heavy.range - 10]);
  assert.ok(shotsBy(run(m, 200), m.tanks[0].id).some((e) => e.target === hqOf(m, 1).id), 'it fired at the HQ');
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
  assert.equal(hqOf(m, 1).lock, first.id, 'locked');
  m.tanks.push({ ...createTank({ id: m.nextId++, side: 0, kind: 'heavy', x: first.x + 25, z: first.z + 4 }), hp: TOUGH });
  const shots = shotsBy(run(m, 400), hqOf(m, 1).id);
  assert.ok(shots.length >= 2);
  assert.ok(shots.every((e) => e.target === first.id), 'never switched');
});

test('the HQ gun picks again after a kill and when the target leaves range', () => {
  const m = setup([RULES.hq.defence.range - 8, RULES.hq.defence.range - 5]);
  const [a, b] = m.tanks;
  run(m, 60);
  const locked = hqOf(m, 1).lock;
  assert.ok(locked === a.id || locked === b.id);
  const other = locked === a.id ? b : a, lockedTank = locked === a.id ? a : b;
  lockedTank.x -= 500; // out of range
  run(m, 60);
  assert.equal(hqOf(m, 1).lock, other.id, 're-locked on the other');
  other.hp = 0; // destroyed
  run(m, 150);
  assert.equal(hqOf(m, 1).lock, null);
});

test('lock and building fire are deterministic per seed', () => {
  const go = () => run(setup([RULES.hq.defence.range - 8, RULES.heavy.range - 10], 3), 300);
  assert.deepEqual(go(), go());
});

// ---- chase within a leash ----
const L = () => RULES.light.range;
/** A side 0 light at the middle of a flat fixture, a side 1 heavy (never fires) `d` metres east of it. */
function duel(d, seed = 1, kind = 'light') {
  const l = fixtureLevel();
  const m = hqMatch(l, buildNavGrid(l), { mode: 'sandbox', seed });
  hqsOf(m).forEach((h) => { h.hp = 0; });
  const c = baseOf(l, 0);
  m.tanks = [
    { ...createTank({ id: m.nextId++, side: 0, kind, x: c.x + 60, z: c.z }), hp: TOUGH },
    { ...createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: c.x + 60 + d, z: c.z }), hp: TOUGH, reload: Infinity },
  ];
  return m;
}
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

test('an idle tank drives towards an enemy it sees outside its range, within the leash, and fires', () => {
  const m = duel(L() + 15);
  const [t, foe] = m.tanks, x0 = t.x;
  const ev = run(m, 400);
  assert.ok(t.x > x0 + 3, 'it moved on');
  assert.ok(shotsBy(ev, t.id).length >= 1, 'then fired');
  assert.ok(dist(t, foe) <= L() + 1);
  assert.equal(t.target, null, 'a soft pick, not an attack order');
});

test('the chase never passes the leash, and the tank drives back to where it stood', () => {
  const m = duel(L() + RULES.chaseLeash - 3);
  const [t, foe] = m.tanks, home = { x: t.x, z: t.z };
  let far = 0;
  for (let i = 0; i < 300; i++) { stepMatch(m); far = Math.max(far, dist(t, home)); foe.x += 0.12; }
  assert.ok(far > 5, 'it chased');
  assert.ok(far <= RULES.chaseLeash + 1, `leash is a hard cap (${far.toFixed(1)})`);
  foe.x += 400;
  run(m, 800);
  assert.ok(dist(t, home) < 1.5, `back home (${dist(t, home).toFixed(1)})`);
  assert.equal(t.home, null);
});

test('a player order cancels the chase', () => {
  const m = duel(L() + 15);
  const [t] = m.tanks;
  run(m, 10);
  assert.ok(t.pick && t.home);
  orderMove(m, 0, [t.id], t.x - 20, t.z);
  assert.equal(t.pick, null);
  assert.equal(t.home, null);
});

test('fog: a unit the side cannot see is not chased', () => {
  const m = duel(RULES.heavy.range + 8, 1, 'heavy'); // heavy vision 55 = its range
  run(m, 40);
  assert.equal(m.tanks[0].pick, null);
  assert.equal(m.tanks[0].home, null);
});

test('a unit still in the bay is not picked', () => {
  const m = duel(L() + 15);
  m.tanks[1].exit = { arrived: false };
  run(m, 20);
  assert.equal(m.tanks[0].pick, null);
});

test('a target given up (leash return) is not picked again for a while; no halted event from a chase', () => {
  const m = duel(L() + RULES.chaseLeash - 3);
  const [t, foe] = m.tanks;
  let halted = 0;
  for (let i = 0; i < 200; i++) { stepMatch(m); halted += drainEvents(m).filter((e) => e.type === 'halted').length; foe.x += 0.2; }
  assert.equal(halted, 0);
  assert.ok(t.skipPick[foe.id] > m.time || t.home, 'given up and remembered');
  foe.x = t.x + L() + 10; foe.z = t.z; // back in reach right away
  run(m, 5);
  assert.equal(t.pick, null, 'cooldown holds');
});

test('a unit in range takes priority over a chased building or far unit', () => {
  const m = duel(L() + 15);
  const [t] = m.tanks;
  run(m, 10);
  assert.ok(t.pick);
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'light', x: t.x + 10, z: t.z + 3 }));
  run(m, 5);
  assert.equal(t.pick, null);
});

test('an auto-chasing tank counts as idle for the bot and give-way logic', () => {
  const m = duel(L() + 15);
  run(m, 10);
  assert.ok(m.tanks[0].path && isSoft(m.tanks[0]));
});

test('a failed way home keeps the stand spot (no drift)', () => {
  const m = duel(L() + 15);
  const [t] = m.tanks, home = { ...(run(m, 10), t.home) };
  m.tanks[1].x += 500; // target gone
  run(m, 1);
  t.path = null; // the route is lost
  run(m, 20);
  assert.deepEqual(t.home ?? home, home);
});

test('the HQ lock never goes stale while the gun reloads', () => {
  const m = setup([RULES.hq.defence.range - 8]);
  run(m, 60);
  assert.equal(hqOf(m, 1).lock, m.tanks[0].id);
  m.tanks[0].hp = 0;
  stepMatch(m);
  assert.equal(hqOf(m, 1).lock, null, 'cleared in the very step, reload or not');
});

test('chase is deterministic', () => {
  const go = () => { const m = duel(L() + 15, 5); run(m, 300); return [m.tanks[0].x, m.tanks[0].z, m.events.length]; };
  assert.deepEqual(go(), go());
});
