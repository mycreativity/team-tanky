import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_NAMES } from '../src/ui/names.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { STRUCTURE_ID, footprint } from '../src/sim/structures.js';
import { hqGap } from '../src/sim/hq.js';
import { hqMatch, hqOf, link } from './helpers/hq.js';

test('the Lynx is a tracked-extension kind with the spec values', () => {
  assert.equal(KINDS.lynx.code, 7);
  assert.equal(KINDS.lynx.class, 'vehicle');
  assert.equal(KINDS.lynx.buyAt, 'extTracked');
  assert.equal(KINDS.lynx.needLevel, undefined);
  assert.equal(KINDS.lynx.gun, 'cannon');
  assert.equal(KINDS.lynx.engine, 'heavy');
  assert.equal(KINDS.lynx.shot, 'light');
  assert.notEqual(KINDS.lynx.model, false, 'its model is built (tank_lynx, #151)');
  assert.ok(!KINDS.lynx.fells, 'it does not fell pines');
  assert.equal(UNIT_NAMES.lynx, 'Lynx');
  const r = RULES.lynx;
  assert.deepEqual(
    [r.hp, r.speedFactor, r.range, r.damage, r.reload, r.shellSpeed, r.uphillK, r.waterFactor, r.crater, r.turretRate, r.bodyRadius, r.muzzleForward, r.muzzleHeight],
    [90, 1.15, 48, 10, 1.8, 100, 1.4, 1, 1.0, 1.5, 2.8, 3.68, 1.64]); // bodyRadius and the muzzle measured on tank_lynx (#151); damage 20 -> 10 with #170 (its autocannon x 1.5 on light armour and buildings)
  assert.equal(RULES.cost.lynx, 90000);
  assert.equal(RULES.buildTime.lynx, 5);
  assert.equal(RULES.vision.lynx, 60);
});

// Fights: setup as tests/mortar.test.js (both HQs moved off the island, so only the units see and shoot).
const level = fixtureLevel();
const nav = buildNavGrid(level);
function setup({ seed = 1, tanks = [], structures = [] } = {}) {
  const m = hqMatch(level, nav, { mode: 'duel', seed });
  m.money = [10000000, 10000000];
  hqOf(m, 0).x = hqOf(m, 0).z = -1000; hqOf(m, 1).x = hqOf(m, 1).z = -2000;
  m.tanks = tanks.map((t) => createTank(t));
  for (const s of structures) { m.structures.push(s); link(m, s); }
  m.nextId = 1000;
  return m;
}
const alive = (m, side) => m.tanks.filter((t) => t.side === side && t.hp > 0).length;
/** Steps until one side has no live tank (or `max` seconds); returns the survivors per side. */
function fight(m, max = 120) {
  for (let i = 0; i < Math.round(max / SIM_DT) && alive(m, 0) > 0 && alive(m, 1) > 0; i++) { stepMatch(m); drainEvents(m); }
  return [alive(m, 0), alive(m, 1)];
}

test('a Lynx loses to one Bison', () => {
  for (const seed of [1, 2, 3]) {
    const m = setup({ seed, tanks: [{ id: 1, side: 0, kind: 'lynx', x: 100, z: 140 }, { id: 2, side: 1, kind: 'heavy', x: 140, z: 140 }] });
    assert.deepEqual(fight(m), [0, 1], `seed ${seed}`);
  }
});

test('a Lynx loses to two Jackals', () => {
  for (const seed of [1, 2, 3]) {
    const m = setup({ seed, tanks: [{ id: 1, side: 0, kind: 'lynx', x: 100, z: 140 }, { id: 2, side: 1, kind: 'light', x: 140, z: 136 }, { id: 3, side: 1, kind: 'light', x: 140, z: 144 }] });
    const [a, b] = fight(m);
    assert.equal(a, 0, `seed ${seed}: the Lynx is gone`);
    assert.ok(b >= 1, `seed ${seed}: a Jackal is left`);
  }
});

/** A built, firing enemy Badger as orderPlace makes one (structures.js: the footprint, and turret, reload and lock), finished, at full health. */
function builtBadger(x, z) {
  const fp = footprint(level, 'gunTurret', x, z);
  return { id: STRUCTURE_ID + 50, side: 1, kind: 'gunTurret', ...fp, hp: RULES.structure.gunTurret.hp, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null, turret: fp.heading, reload: 0, lock: null };
}
/** The point `gap` metres from `b`'s footprint edge (hqGap, the measure both guns use), due west of it. */
function westOf(b, gap) {
  let r = gap + b.length / 2;
  for (let i = 0; i < 20; i++) r += gap - hqGap(b, b.x - r, b.z);
  return { x: b.x - r, z: b.z };
}
/** A Lynx `gap` m from a firing Badger's edge, stepped until one is gone (60 s at most). */
function lynxBadger(gap, seed = 1) {
  const badger = builtBadger(147, 140);
  badger.turret = Math.PI; // facing the Lynx: it fires as soon as the Lynx is in its reach
  const p = westOf(badger, gap);
  const m = setup({ seed, tanks: [{ id: 1, side: 0, kind: 'lynx', x: p.x, z: p.z }], structures: [badger] });
  const lynx = m.tanks[0];
  for (let i = 0; i < Math.round(60 / SIM_DT) && !badger.ruin && badger.hp > 0 && lynx.hp > 0; i++) { stepMatch(m); drainEvents(m); }
  return { badger, lynx, gap: hqGap(badger, lynx.x, lynx.z) };
}

test('the Lynx outranges a firing Badger: 46 to 47 m from its footprint edge it destroys it and takes no damage', () => {
  for (const [gap, seed] of [[46, 1], [46.5, 2], [47, 3]]) {
    const { badger, lynx, gap: g } = lynxBadger(gap, seed);
    assert.ok(Math.abs(g - gap) < 0.5, `seed ${seed}: it stood ${g.toFixed(2)} m from the edge`);
    assert.ok(badger.ruin || badger.hp <= 0, `seed ${seed}, ${gap} m: the Badger is destroyed (${badger.hp} hp left)`);
    assert.equal(lynx.hp, RULES.lynx.hp, `seed ${seed}, ${gap} m: the Lynx took no damage`);
  }
  // The control: the same Badger fires; 44 m from its edge (inside its 45 m) it hits the Lynx.
  const { lynx } = lynxBadger(44);
  assert.ok(lynx.hp < RULES.lynx.hp, `inside the Badger's reach the Lynx is hit (${lynx.hp} hp)`);
});
