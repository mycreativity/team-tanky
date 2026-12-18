// #172: which shooters get which range rings, their radii, the footprint outline and the vertex budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import { rangeRings } from '../src/render/range_rings.js';
import { roundedRectLoop } from '../src/render/mark_shapes.js';
import { baseDistance } from '../src/world/level.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { register } from 'node:module';

register('./helpers/three_loader.mjs', import.meta.url);
const { createGroundMarks } = await import('../src/render/tank_view.js');

test('every unit with a gun gets a max ring at its range, a circle; the salvage truck gets none', () => {
  for (const kind of UNIT_KINDS) {
    const r = rangeRings(kind);
    if (kind === 'airdefence') { assert.equal(r.max, RULES.airdefence.radius, 'the Mantis rings the circle it guards'); continue; }
    if (kind === 'jammer') { assert.deepEqual(r, { max: RULES.jammer.reach, min: 0, foot: false }, 'the Bat rings how far it may set off a blackout (#264)'); continue; }
    assert.equal(r.max, RULES[kind].range > 0 ? RULES[kind].range : 0, kind);
    assert.equal(r.min, RULES[kind].range > 0 ? RULES[kind].minRange ?? 0 : 0, kind);
    assert.equal(r.foot, false, kind);
  }
  assert.deepEqual(rangeRings('salvage'), { max: 0, min: 0, foot: false });
});

test('min rings: Scorpion 40, Beetle 12, Heron 30; the other units have none', () => {
  assert.equal(rangeRings('artillery').min, RULES.artillery.minRange, 'the Scorpion shows both its range ring and its minimum ring');
  assert.equal(rangeRings('mortar').min, 12);
  assert.deepEqual(rangeRings('howitzer'), { max: 95, min: 30, foot: false }, 'the Heron (#179): 30 to 95 m');
  for (const kind of UNIT_KINDS) if (!['artillery', 'mortar', 'howitzer'].includes(kind)) assert.equal(rangeRings(kind).min, 0, kind);
});

test('turrets and the HQ ring the footprint; Hornet turret and HQ have a min ring', () => {
  assert.deepEqual(rangeRings('rocketTurret'), { max: RULES.structure.rocketTurret.range, min: 20, foot: true });
  assert.deepEqual(rangeRings('gunTurret'), { max: RULES.structure.gunTurret.range, min: 0, foot: true });
  assert.deepEqual(rangeRings('hq'), { max: RULES.hq.defence.range, min: 12, foot: true });
});

test('a building without a gun and an unknown kind get no ring; `out` is reused', () => {
  assert.deepEqual(rangeRings('workshop'), { max: 0, min: 0, foot: false });
  assert.deepEqual(rangeRings('nope'), { max: 0, min: 0, foot: false });
  const out = { max: 9, min: 9, foot: true };
  assert.equal(rangeRings('light', out), out);
});

test('the footprint ring: every point is exactly r from the footprint by the sim\'s baseDistance, whatever the heading', () => {
  for (const heading of [0, 0.7, 2.4, -1.1]) {
    const f = { x: 40, z: -15, heading, length: 14, width: 9 };
    for (const r of [12, 20, 35, 60]) {
      const pts = roundedRectLoop(f, r);
      assert.deepEqual(pts[0], pts.at(-1), 'closed');
      for (const p of pts) assert.ok(Math.abs(baseDistance(f, p.x, p.z) - r) < 0.05, `heading ${heading} r ${r}`);
      for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) < 2.6, 'no gap');
    }
  }
});

test('the range rings of a 20-unit selection with a Scorpion stay well under the mark vertex budget', () => {
  const marks = createGroundMarks({ uHeight: {}, uHeightOffset: {}, uGrid: {}, uGridSize: {}, uPlace: {}, uRings: {} });
  const kinds = ['artillery', 'mortar', 'mortar', 'light', 'heavy', 'buggy', 'lynx'];
  const m = marks.builder, out = { max: 0, min: 0, foot: false };
  m.begin();
  for (let i = 0; i < 20; i++) { rangeRings(kinds[i % kinds.length], out); m.rangeRings(100, 100, out.max, out.min); }
  m.end();
  const tris = marks.mesh.geometry.drawRange.count / 3;
  console.log(`# 20-unit selection incl. 3 Scorpions: ${tris} triangles (~${tris + 80} vertices) of 32768`);
  assert.ok(tris < 32768 / 2, `${tris} triangles`);
});
