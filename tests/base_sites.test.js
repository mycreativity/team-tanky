// The base buildings (polish task 16): base_sites.json read by level.js, the footprint blocked in
// the navigation grid (tanks drive round it), and the three islands' sites passing the checks of
// tools/base_sites.mjs (the same as `node tools/base_sites.mjs --check`).

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../src/world/png.js';
import { parseLevelJson, buildLevel, baseDistance, baseGroundRange, BASE_HQ } from '../src/world/level.js';
import { buildNavGrid, speedAt, regionAt, segmentClear, TANK_RADIUS } from '../src/world/navgrid.js';
import { findNavPath } from '../src/sim/navpath.js';
import { createMatch, orderMove, stepMatch } from '../src/sim/match.js';
import { RULES } from '../src/sim/rules.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { checkSites, startProblems, FLAT_RANGE, FOOT_DROP } from '../tools/base_sites.mjs';
import { inflateNode } from './helpers/png_node.js';
import { fixtureLevel, levelFiles } from './helpers/level_fixture.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ISLANDS = ['island_01', 'island_02', 'island_03'];
const islands = Object.fromEntries(await Promise.all(ISLANDS.map(async (n) => [n, await loadLevelFromDisk(ROOT, n)])));

// A small flat test level, as in level.test.js.
const files = levelFiles(fixtureLevel({ island: [60, 40], bases: [{ kind: 'bay', x: 50, z: 60, startRadius: 6 }, { kind: 'massif', x: 90, z: 60, startRadius: 6 }], pocket: false, rise: false }));
const d = (b) => decodePng(b, inflateNode);
const buffers = {
  height: files.height, groundA: await d(files.png.groundA), groundB: await d(files.png.groundB),
  bake: await d(files.png.bake), shore: await d(files.png.shore), props: files.props, decals: files.decals,
};
const meta = () => parseLevelJson(JSON.stringify(files.meta));
const SITES = { bases: [{ side: 1, x: 100, z: 60, heading: Math.PI }, { side: 0, x: 40, z: 60, heading: 0 }] };

test('base_sites.json: optional; read as [side 0, side 1] with the building size added', () => {
  assert.deepEqual(buildLevel(meta(), buffers).baseSites, []);
  const level = buildLevel(meta(), { ...buffers, baseSites: SITES });
  assert.deepEqual(level.baseSites, [
    { side: 0, x: 40, z: 60, heading: 0, ...BASE_HQ },
    { side: 1, x: 100, z: 60, heading: Math.PI, ...BASE_HQ },
  ]);
  assert.ok(BASE_HQ.height > 3, 'the collider has a height (line of sight, task 18)');
});

test('base_sites.json: a bad file is refused with a clear message', () => {
  const build = (file) => buildLevel(meta(), { ...buffers, baseSites: file });
  const b = SITES.bases[1];
  assert.throws(() => build({ bases: [b] }), /^Error: Invalid level: base_sites\.json must hold 2 bases/);
  assert.throws(() => build({ bases: [b, b] }), /one base per side/);
  assert.throws(() => build({ bases: [b, { ...b, side: 2 }] }), /side must be 0 or 1/);
  assert.throws(() => build({ bases: [b, { ...SITES.bases[0], heading: 'east' }] }), /base 1 heading must be a number/);
  assert.throws(() => build({ bases: [b, { ...SITES.bases[0], x: -500 }] }), /lies off the level/);
  assert.throws(() => build({ nope: [] }), /must hold a list "bases"/);
});

test('base_sites.json: props that do not block are left out under a footprint, blocking ones stay', () => {
  const prop = (id, kind, x, blocks) => ({ id, kind, x, y: 1.5, z: 60, rot: 0, scale: 1, tint: [1, 1, 1], radius: 0.8, blocks });
  const props = { props: [prop('tuft', 'tuft_a', 41, false), prop('pine', 'pine_tall_a', 42, true), prop('far', 'tuft_a', 70, false)] };
  const level = buildLevel(meta(), { ...buffers, props, baseSites: SITES });
  assert.deepEqual(level.props.map((p) => p.id), ['pine', 'far']);
});

test('baseDistance: 0 inside the footprint, metres to its edge outside, turned by the heading', () => {
  const b = { x: 10, z: 20, heading: 0, ...BASE_HQ }; // 12 m along x, 16 m along z
  assert.equal(baseDistance(b, 10, 20), 0);
  assert.equal(baseDistance(b, 15.9, 27.9), 0);
  assert.ok(Math.abs(baseDistance(b, 10 + 6 + 2, 20) - 2) < 1e-9);
  assert.ok(Math.abs(baseDistance(b, 10, 20 + 8 + 3) - 3) < 1e-9);
  const t = { ...b, heading: Math.PI / 2 }; // now 12 m along z, 16 m along x
  assert.ok(Math.abs(baseDistance(t, 10 + 8 + 1, 20) - 1) < 1e-9);
  assert.equal(baseDistance(t, 10, 20 + 5.9), 0);
});

test('nav: a base footprint and TANK_RADIUS round it are blocked, the ground beyond is not', () => {
  const plain = buildLevel(meta(), buffers);
  const level = buildLevel(meta(), { ...buffers, baseSites: SITES });
  const a = buildNavGrid(plain), b = buildNavGrid(level);
  let blocked = 0;
  for (let o = 0; o < b.speed.length; o++) {
    const x = b.minX + (o % b.nx) * b.cell, z = b.minZ + Math.floor(o / b.nx) * b.cell;
    const dist = Math.min(...level.baseSites.map((s) => baseDistance(s, x, z)));
    if (dist <= TANK_RADIUS) { assert.equal(b.speed[o], 0, `(${x}, ${z}) under a base is blocked`); blocked++; } else assert.equal(b.speed[o], a.speed[o], `(${x}, ${z}) beyond the bases is as before`);
  }
  assert.ok(blocked >= 2 * 48, `${blocked} cells blocked`);
});

for (const name of ISLANDS) {
  const level = islands[name];

  test(`${name}: base_sites.json holds two bases that pass every check (tools/base_sites.mjs --check)`, () => {
    assert.equal(level.baseSites.length, 2);
    assert.deepEqual(level.baseSites.map((b) => b.side), [0, 1]);
    assert.deepEqual(checkSites(level, level.baseSites), []);
    for (const b of level.baseSites) {
      const [lo, hi] = baseGroundRange(level, b);
      assert.ok(hi - lo <= FLAT_RANGE && FLAT_RANGE < FOOT_DROP, `base ${b.side}: ground ${lo.toFixed(2)}..${hi.toFixed(2)} m, the plinth reaches ${FOOT_DROP} m down`);
    }
  });

  test(`${name}: no start tank stands on or next to a base, and the bases move none`, () => {
    assert.deepEqual(startProblems(level, level.baseSites), []);
    const match = createMatch(level, buildNavGrid(level), { mode: 'duel' , opening: false});
    for (const t of match.tanks) {
      for (const b of level.baseSites) assert.ok(baseDistance(b, t.x, t.z) > RULES[t.kind].bodyRadius, `tank ${t.id} clear of base ${b.side}`);
    }
  });
}

test('island_01: a route past a base goes round it, and a tank driving it never enters the footprint', () => {
  const level = islands.island_01;
  const nav = buildNavGrid(level);
  const b = level.baseSites[1]; // the massif base, behind the start block
  // Two drivable points either side of the building, across it from each other.
  const c = Math.cos(b.heading), s = Math.sin(b.heading);
  const at = (u, v) => ({ x: b.x + u * c - v * s, z: b.z + u * s + v * c });
  let from = null, to = null;
  for (let v = 12; v <= 30 && !from; v += 2) {
    const p = at(0, v), q = at(0, -v);
    if (speedAt(nav, p.x, p.z) > 0 && speedAt(nav, q.x, q.z) > 0 && regionAt(nav, p.x, p.z) === regionAt(nav, q.x, q.z)) { from = p; to = q; }
  }
  assert.ok(from, 'there is drivable ground either side of the base');
  assert.ok(!segmentClear(nav, from, to), 'the straight line runs through the base');
  const route = findNavPath(nav, from, to);
  assert.ok(route, 'there is a route round the base');
  for (let i = 1; i < route.points.length; i++) assert.ok(segmentClear(nav, route.points[i - 1], route.points[i]), `leg ${i} is clear`);
  // The sim: a light tank put at `from` and sent to `to`.
  const match = createMatch(level, nav, { mode: 'sandbox', opening: false, combat: false });
  const tank = match.tanks.find((t) => t.side === 1 && t.kind === 'light');
  for (const t of match.tanks) if (t !== tank) t.hp = 0; // the others out of the way
  Object.assign(tank, { x: from.x, z: from.z, prevX: from.x, prevZ: from.z });
  orderMove(match, 1, [tank.id], to.x, to.z);
  let closest = Infinity;
  for (let i = 0; i < 20 * 60 && Math.hypot(tank.x - to.x, tank.z - to.z) > 4; i++) {
    stepMatch(match);
    closest = Math.min(closest, baseDistance(b, tank.x, tank.z));
  }
  assert.ok(Math.hypot(tank.x - to.x, tank.z - to.z) <= 4, `the tank arrived (${tank.x.toFixed(1)}, ${tank.z.toFixed(1)})`);
  assert.ok(closest >= TANK_RADIUS - 0.5, `it kept ${closest.toFixed(2)} m off the footprint`);
});
