import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkLevel, waterReport } from '../src/world/level_check.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from './helpers/level_fixture.js';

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
});

test('fair is a factor of 1.25, both ways', () => {
  // Mud discs round one base, 150 m from the middle: r m of mud at 2.5 m/s, the rest grass at 7.
  const ratioBroken = (r, x) => check(fixtureLevel({ paint: [{ ground: 'mud', x, z: 140, r }] })).includes('fair');
  assert.equal(ratioBroken(12, 390), false); // (12 / 2.5 + 138 / 7) / (150 / 7), about 1.14
  assert.equal(ratioBroken(45, 390), true); // about 1.54, massif side
  assert.equal(ratioBroken(45, 90), true); // bay side
});

test('water-depth: an inland pool whose lowest ground lies within DEPTH_MARGIN of DEEP_WATER breaks the rule', () => {
  // A round mud pool off the route (floor 0.1 m) with one node at `low`. The fixture's shore
  // map is a stand-in from the height (below about -0.13 m reads as sea); the island's inland
  // ground is marked land, as a real shore map would have it (the deep pocket by the bay base
  // then is inland water too, far below DEEP_WATER).
  const withPool = (low) => {
    const L = fixtureLevel({
      shape: (x, z, h) => (x === 240 && z === 210 ? low : Math.hypot(x - 240, z - 210) < 8 ? Math.min(h, 0.1) : h),
      paint: [{ ground: 'mud', x: 240, z: 210, r: 10 }],
    });
    const s = L.shore;
    for (let j = 44; j <= 236; j++) for (let i = 44; i <= 436; i++) s.data[j * s.nx + i] = Math.max(s.data[j * s.nx + i], 129);
    return L;
  };
  assert.deepEqual(check(withPool(0.05)), []); // 0.30 m above DEEP_WATER: a shallow pool
  assert.deepEqual(check(withPool(-0.2)), ['water-depth']); // 0.05 m above: too close
  assert.deepEqual(check(withPool(-0.3)), ['water-depth']); // 0.05 m below: too close
  assert.deepEqual(check(withPool(-0.6)), []); // 0.35 m below: plainly deep
  const pool = waterReport(withPool(-0.2)).find((b) => b.x0 <= 240 && b.x1 >= 240 && b.z0 <= 210 && b.z1 >= 210);
  assert.ok(pool && pool.tooClose && !pool.deep && pool.muddy && pool.cells > 20, 'the report flags the pool');
  assert.ok(Math.abs(pool.minGround - -0.2) < 0.01, `its lowest ground ${pool.minGround}`);
});
