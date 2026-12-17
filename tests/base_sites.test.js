// The base buildings (polish task 16): base_sites.json read by level.js, no rule reads them any more (a side
// places its own HQ, issue #232), so the navigation grid leaves them open; the scrap generator does, and the three islands' sites passing the checks of
// tools/base_sites.mjs (the same as `node tools/base_sites.mjs --check`).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../src/world/png.js';
import { parseLevelJson, buildLevel, baseDistance, baseGroundRange, BASE_HQ } from '../src/world/level.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { checkSites, FLAT_RANGE, FOOT_DROP } from '../tools/base_sites.mjs';
import { inflateNode } from '../tools/png_node.js';
import { fixtureLevel, levelFiles } from '../tools/level_fixture.js';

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

test('nav: the base sites block nothing (the HQs are placed buildings)', () => {
  const a = buildNavGrid(buildLevel(meta(), buffers)), b = buildNavGrid(buildLevel(meta(), { ...buffers, baseSites: SITES }));
  assert.deepEqual(b.speed, a.speed);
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
}
