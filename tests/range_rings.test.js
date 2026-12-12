// #172: which shooters get which range rings, and their radii.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rangeRings, footprintReach } from '../src/render/range_rings.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';

test('every unit with a gun gets a max ring at its range; the salvage truck gets none', () => {
  for (const kind of UNIT_KINDS) {
    const r = rangeRings(kind);
    assert.equal(r.max, RULES[kind].range > 0 ? RULES[kind].range : 0, kind);
    assert.equal(r.min, RULES[kind].range > 0 ? RULES[kind].minRange ?? 0 : 0, kind);
  }
  assert.deepEqual(rangeRings('salvage'), { max: 0, min: 0 });
});

test('min rings: Scorpion 100, Beetle 12; the other units have none', () => {
  assert.equal(rangeRings('artillery').min, 100);
  assert.equal(rangeRings('mortar').min, 12);
  for (const kind of UNIT_KINDS) if (kind !== 'artillery' && kind !== 'mortar') assert.equal(rangeRings(kind).min, 0, kind);
});

test('turrets and the HQ are measured to the footprint edge; Hornet turret and HQ have a min ring', () => {
  const reach = footprintReach(10, 6);
  assert.equal(reach, 4);
  const hornet = rangeRings('rocketTurret', 10, 6);
  assert.equal(hornet.max, RULES.structure.rocketTurret.range + reach);
  assert.equal(hornet.min, 20 + reach);
  const gun = rangeRings('gunTurret', 10, 6);
  assert.equal(gun.max, RULES.structure.gunTurret.range + reach);
  assert.equal(gun.min, 0);
  const hq = rangeRings('hq', 10, 6);
  assert.equal(hq.max, RULES.hq.defence.range + reach);
  assert.equal(hq.min, 12 + reach);
});

test('a building without a gun and an unknown kind get no ring; `out` is reused', () => {
  assert.deepEqual(rangeRings('workshop', 10, 6), { max: 0, min: 0 });
  assert.deepEqual(rangeRings('nope'), { max: 0, min: 0 });
  const out = { max: 9, min: 9 };
  assert.equal(rangeRings('light', 0, 0, out), out);
});
