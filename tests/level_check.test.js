import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLevel, waterReport } from '../src/world/level_check.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';

// The default fixture: bay base at (90.4, 141) with a deep pocket 45 m south of it, massif base
// at (389.6, 141) with a 12 m rise 50 m north of it, open grass between them.

const check = (L) => checkLevel(L, buildNavGrid(L));

test('a good fixture passes the level check', () => {
  const L = fixtureLevel();
  assert.deepEqual(checkLevel(L, buildNavGrid(L)), []);
});

test('a good fixture with hills, mud, trees and a bridge off the middle also passes', () => {
  const L = fixtureLevel({
    hills: [{ x: 200, z: 90, h: 6, r: 18 }, { x: 280, z: 190, h: 6, r: 18 }],
    paint: [{ ground: 'mud', x: 240, z: 200, r: 15 }, { ground: 'mud', x: 240, z: 80, r: 15 }],
    props: [{ kind: 'pine_tall_a', x: 160, z: 150 }, { kind: 'pine_tall_b', x: 320, z: 130 }, { kind: 'bush_round_a', x: 92, z: 143 }],
  });
  assert.deepEqual(check(L), []);
});

test('the level check leaves the navigation grid as it was', () => {
  const L = fixtureLevel(), nav = buildNavGrid(L);
  const speed = nav.speed.slice(), region = nav.region.slice();
  checkLevel(L, nav);
  assert.deepEqual(nav.speed, speed);
  assert.deepEqual(nav.region, region);
});

test('the level check sees each broken rule', () => {
  // A tree inside the bay base's start area, off its centre.
  assert.deepEqual(check(fixtureLevel({ props: [{ kind: 'pine_tall_a', x: 96, z: 146 }] })), ['bases']);
  // Rock paint inside the massif base's start area (blocked ground without a prop).
  assert.deepEqual(check(fixtureLevel({ paint: [{ ground: 'rock', x: 384, z: 136, r: 3 }] })), ['bases']);
  // A sea channel across the island.
  assert.deepEqual(check(fixtureLevel({ channel: { x: 240 } })), ['connected']);
  // The only way across is a single 10 m bridge in the middle.
  assert.deepEqual(check(fixtureLevel({ channel: { x: 240, bridge: { z: 140, width: 10 } } })), ['two-routes']);
  // Mud all round the bay base.
  assert.deepEqual(check(fixtureLevel({ paint: [{ ground: 'mud', x: 90, z: 140, r: 45 }] })), ['fair']);
  // No deep pocket next to the bay base.
  assert.deepEqual(check(fixtureLevel({ pocket: false })), ['bay']);
  // No rise next to the massif base.
  assert.deepEqual(check(fixtureLevel({ rise: false })), ['massif']);
  // Neither is asked of a level closed in by slopes.
  const closed = fixtureLevel({ pocket: false, rise: false });
  closed.field = { minX: closed.minX, maxX: closed.minX + closed.width, minZ: closed.minZ, maxZ: closed.minZ + closed.depth };
  assert.deepEqual(check(closed), []);
});

test('fair is a factor of 1.25, both ways', () => {
  // Mud discs round one base, 150 m from the middle: r m of mud at 2.5 m/s, the rest grass at 7.
  const ratioBroken = (r, x) => check(fixtureLevel({ paint: [{ ground: 'mud', x, z: 140, r }] })).includes('fair');
  assert.equal(ratioBroken(12, 390), false); // (12 / 2.5 + 138 / 7) / (150 / 7), about 1.14
  assert.equal(ratioBroken(45, 390), true); // about 1.54, massif side
  assert.equal(ratioBroken(45, 90), true); // bay side
});

test('inland-water: an inland pool that comes within SEA_GAP cells of the sea\'s water breaks the rule', () => {
  // A channel of sea (ground -1 m) runs in from the west coast to x 60 at z 194-200; a square
  // mud pool (floor 0.1 m, nodes x0..x0 + 8, z 202..210) lies north-east of its end. The
  // fixture's shore map is a stand-in from the height (below about -0.13 m reads as sea); the
  // island's inland ground is marked land, as a real shore map would have it, so the channel
  // is the sea's only because it is joined to the open sea.
  const withPool = (x0) => {
    const L = fixtureLevel({
      shape: (x, z, h) => (x <= 60 && z >= 194 && z <= 200 ? Math.min(h, -1) : x >= x0 && x <= x0 + 8 && z >= 202 && z <= 210 ? 0.1 : h),
      paint: [{ ground: 'mud', x0: x0 - 2, z0: 200, x1: x0 + 10, z1: 212 }],
    });
    const s = L.shore;
    for (let j = 44; j <= 236; j++) for (let i = 44; i <= 436; i++) s.data[j * s.nx + i] = Math.max(s.data[j * s.nx + i], 129);
    return L;
  };
  const poolOf = (L) => waterReport(L).find((b) => b.z0 >= 200 && b.z1 <= 212);
  assert.deepEqual(check(withPool(62)), ['inland-water']); // its corner cell touches the channel's end at a corner
  assert.deepEqual(check(withPool(64)), []); // one dry cell between: 2 cells apart
  const near = poolOf(withPool(62)), apart = poolOf(withPool(64));
  assert.ok(near && near.gap === 1 && near.tooClose && near.muddy && near.cells === 25, 'the report flags the pool');
  assert.ok(apart && apart.gap === 2 && !apart.tooClose, 'two cells apart is enough');
  // Far from the sea the gap is Infinity: the report looks only SEA_GAP + 4 cells around.
  const L = fixtureLevel({ shape: (x, z, h) => (Math.hypot(x - 240, z - 210) < 8 ? Math.min(h, 0.1) : h), paint: [{ ground: 'mud', x: 240, z: 210, r: 10 }] });
  assert.equal(waterReport(L).find((b) => b.x0 <= 240 && b.x1 >= 240 && b.z0 <= 210 && b.z1 >= 210).gap, Infinity);
});
