// island_01, the first real level (levels/island_01/build.py, Task 14): it loads, passes the
// level check, every prop stands on the ground, a tank drives from base to base without
// leaving drivable ground, the island is about a kilometre long with the bay base at one end
// and the massif base at the other, the fisherman's hut stands on the bay's shore, and no
// 20 x 20 m window of open land is empty (C4, scanned at a 1 m step).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { propColliders, sampleHeight, sampleNormal } from '../src/world/level.js';
import { buildNavGrid, regionAt, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { createGame, orderMove, stepGame } from '../src/sim/game.js';
import { loadLevelFolder } from './helpers/level_folder.js';

const NAME = 'island_01';
let cached = null;
/** The level is large: read it once for all tests. */
async function island() {
  if (!cached) {
    const { meta, level } = await loadLevelFolder(NAME);
    cached = { meta, level, nav: buildNavGrid(level) };
  }
  return cached;
}

/** Ground weight 0..1 of channel c (GROUND order) at the nearest texel to (x, z). */
function weight(level, c, x, z) {
  const g = level.ground;
  const ix = Math.min(g.nx - 1, Math.max(0, Math.round((x - level.minX) / g.cell)));
  const iz = Math.min(g.nz - 1, Math.max(0, Math.round((z - level.minZ) / g.cell)));
  return g.data[(iz * g.nx + ix) * 8 + c] / 255;
}

test('island_01: the level folder loads and names two bases, a bay and a massif', async () => {
  const { meta, level } = await island();
  assert.equal(meta.name, NAME);
  assert.deepEqual(level.bases.map((b) => b.kind).sort(), ['bay', 'massif']);
  assert.ok(level.props.length > 1000, `${level.props.length} props`);
  assert.ok(level.view && level.view.width === 130, 'an opening view, at the default width');
  assert.ok(level.view.x > level.minX && level.view.x < level.minX + level.width, 'the opening view lies on the level');
});

test('island_01: passes the level check', async () => {
  const { level, nav } = await island();
  assert.deepEqual(checkLevel(level, nav), []);
});

test('island_01: two separate routes join the bases (north and south), each enough on its own', async () => {
  const { level, nav } = await island();
  const [a, b] = level.bases;
  // Three cross-sections of the island; at each, the north route and the south route cross it
  // at about these z (levels/island_01/build.py ROUTE_N, ROUTE_S). Close the whole section
  // except a 24 m gap round one route: the bases must still be joined, through that gap only.
  const sections = [{ x: 300, n: 206, s: 390 }, { x: 450, n: 235, s: 370 }, { x: 800, n: 213, s: 390 }];
  for (const { x, n, s } of sections) {
    for (const [route, gap] of [['north', n], ['south', s]]) {
      const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
      for (let iz = 0; iz < copy.nz; iz++) {
        for (let ix = 0; ix < copy.nx; ix++) {
          const cx = copy.minX + ix * copy.cell, cz = copy.minZ + iz * copy.cell;
          if (Math.abs(cx - x) < 3 && Math.abs(cz - gap) > 12) copy.speed[iz * copy.nx + ix] = 0;
        }
      }
      let onPath = false;
      for (let dz = -12; dz <= 12 && !onPath; dz += 0.5) onPath = weight(level, 3, x, gap + dz) > 0.5;
      assert.ok(onPath, `the ${route} route crosses x ${x} within 12 m of z ${gap}`);
      relabelRegions(copy);
      const ra = regionAt(copy, a.x, a.z), rb = regionAt(copy, b.x, b.z);
      assert.ok(ra > 0 && ra === rb, `with only the ${route} route open at x ${x}, the bases are cut off`);
    }
  }
});

test('island_01: about a kilometre of land, the bay base at one end and the massif base at the other', async () => {
  const { level } = await island();
  let minX = Infinity, maxX = -Infinity;
  for (let z = level.minZ; z <= level.minZ + level.depth; z += 2) {
    for (let x = level.minX; x <= level.minX + level.width; x += 2) {
      if (sampleHeight(level, x, z) > 0) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); }
    }
  }
  const length = maxX - minX;
  assert.ok(length >= 900 && length <= 1150, `the land is ${length} m long`);
  const bay = level.bases.find((b) => b.kind === 'bay'), massif = level.bases.find((b) => b.kind === 'massif');
  assert.ok(bay.x < minX + 0.2 * length, `bay base at x ${bay.x}`);
  assert.ok(massif.x > maxX - 0.2 * length, `massif base at x ${massif.x}`);
});

test('island_01: every prop stands on the ground within 0.02 m', async () => {
  const { level } = await island();
  let worst = 0;
  for (const p of level.props) {
    const d = Math.abs(p.y - sampleHeight(level, p.x, p.z));
    worst = Math.max(worst, d);
    assert.ok(d < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${sampleHeight(level, p.x, p.z)}`);
  }
  console.log(`# ${level.props.length} props, worst ${worst.toFixed(4)} m off the ground`);
});

test('island_01: a tank drives from the bay base to the massif base and back on drivable ground', async () => {
  const { level, nav } = await island();
  const [a, b] = [level.bases.find((s) => s.kind === 'bay'), level.bases.find((s) => s.kind === 'massif')];
  const g = createGame(level, nav);
  for (const goal of [b, a]) {
    assert.equal(orderMove(g, goal.x, goal.z).ok, true);
    let steps = 0;
    for (; steps < 30 * 900 && g.tank.path; steps++) {
      stepGame(g);
      assert.ok(speedAt(g.nav, g.tank.x, g.tank.z) > 0, `off drivable ground at (${g.tank.x.toFixed(1)}, ${g.tank.z.toFixed(1)})`);
    }
    assert.equal(g.tank.path, null, 'the tank arrives');
    assert.ok(Math.hypot(g.tank.x - goal.x, g.tank.z - goal.z) < 0.3);
    console.log(`# to the ${goal.kind} base in ${(steps / 30).toFixed(0)} s`);
  }
});

test('island_01: no pine stands at the waterline, in mud, on a face or inside a rock or the hut', async () => {
  const { level } = await island();
  const solid = level.props.filter((p) => p.blocks && !p.kind.startsWith('pine_')).flatMap((p) => propColliders(p));
  const bad = [];
  for (const p of level.props.filter((q) => q.kind.startsWith('pine_'))) {
    const n = sampleNormal(level, p.x, p.z);
    const why = sampleHeight(level, p.x, p.z) < 0.6 ? 'waterline' : weight(level, 4, p.x, p.z) > 0.35 ? 'mud'
      : Math.hypot(n.x, n.z) / n.y > 1.0 ? 'face' : solid.some((c) => Math.hypot(p.x - c.x, p.z - c.z) < c.r) ? 'inside a rock' : null;
    if (why) bad.push(`${p.id} (${p.x}, ${p.z}) ${why}`);
  }
  assert.deepEqual(bad.slice(0, 10), [], `${bad.length} misplaced pines`);
});

test('island_01: two woodcutter\'s huts stand in clearings, on the ground, away from the bases', async () => {
  const { level } = await island();
  const huts = level.props.filter((p) => p.kind === 'hut_woodcutter');
  assert.equal(huts.length, 2);
  for (const h of huts) {
    assert.equal(h.blocks, true);
    assert.ok(Math.abs(h.y - sampleHeight(level, h.x, h.z)) < 0.02, 'on the ground');
    assert.ok(level.bases.every((b) => Math.hypot(h.x - b.x, h.z - b.z) > 80), 'away from the bases');
    const near = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 10);
    assert.equal(near.length, 0, 'a clearing round the hut');
    const wood = level.props.filter((p) => p.kind.startsWith('pine_') && Math.hypot(p.x - h.x, p.z - h.z) < 35);
    assert.ok(wood.length >= 10, `${wood.length} pines round the hut: it stands in or at a wood`);
  }
});

test('island_01: the fisherman\'s hut stands on the bay\'s shore, clear of the start area', async () => {
  const { level } = await island();
  const huts = level.props.filter((p) => p.kind === 'hut_fisher');
  assert.equal(huts.length, 1);
  const hut = huts[0], bay = level.bases.find((b) => b.kind === 'bay');
  assert.equal(hut.blocks, true);
  assert.ok(Array.isArray(hut.colliders) && hut.colliders.length >= 2, 'the hut has colliders');
  assert.ok(Math.hypot(hut.x - bay.x, hut.z - bay.z) < 70, 'near the bay base');
  assert.ok(hut.y > 0.5, 'on dry land');
  let water = Infinity;
  for (let a = 0; a < 2 * Math.PI; a += Math.PI / 32) {
    for (let r = 2; r <= 40; r += 1) {
      if (sampleHeight(level, hut.x + r * Math.cos(a), hut.z + r * Math.sin(a)) < 0) { water = Math.min(water, r); break; }
    }
  }
  assert.ok(water <= 30, `water ${water} m from the hut`);
});

test('island_01: no 20 x 20 m window of open land is empty (C4, 1 m step)', async () => {
  const { level } = await island();
  // Samples on a 1 m grid; a window is the 20 x 20 samples from its corner.
  const W = Math.floor(level.width), D = Math.floor(level.depth), N = 20, EDGE = 10;
  const inStart = (x, z) => level.bases.some((b) => Math.hypot(x - b.x, z - b.z) <= b.startRadius + 2);
  const open = new Uint8Array(W * D), occ = new Uint8Array(W * D);
  for (let j = 0; j < D; j++) {
    for (let i = 0; i < W; i++) {
      const x = level.minX + i + 0.5, z = level.minZ + j + 0.5;
      if (sampleHeight(level, x, z) <= 0.45 || weight(level, 7, x, z) > 0.5 || weight(level, 3, x, z) > 0.3 || inStart(x, z)) continue;
      const n = sampleNormal(level, x, z);
      if (Math.hypot(n.x, n.z) / n.y < 0.9) open[j * W + i] = 1;
    }
  }
  const mark = (x, z) => {
    const i = Math.floor(x - level.minX), j = Math.floor(z - level.minZ);
    if (i >= 0 && j >= 0 && i < W && j < D) occ[j * W + i] = 1;
  };
  for (const p of level.props) {
    mark(p.x, p.z);
    if (!p.colliders) continue;
    for (const c of propColliders(p)) {
      const r = 0.7 * c.r;
      for (let z = c.z - r; z <= c.z + r; z += 1) for (let x = c.x - r; x <= c.x + r; x += 1) mark(x, z);
    }
  }
  const table = (a) => {
    const s = new Float64Array((W + 1) * (D + 1));
    for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
      s[(j + 1) * (W + 1) + i + 1] = a[j * W + i] + s[j * (W + 1) + i + 1] + s[(j + 1) * (W + 1) + i] - s[j * (W + 1) + i];
    }
    return (i, j) => s[(j + N) * (W + 1) + i + N] - s[j * (W + 1) + i + N] - s[(j + N) * (W + 1) + i] + s[j * (W + 1) + i];
  };
  const openSum = table(open), occSum = table(occ);
  const empty = [];
  let windows = 0;
  for (let j = EDGE; j + N <= D - EDGE; j++) {
    for (let i = EDGE; i + N <= W - EDGE; i++) {
      if (openSum(i, j) < 0.95 * N * N) continue;
      windows++;
      if (occSum(i, j) === 0) empty.push(`(${level.minX + i}, ${level.minZ + j})`);
    }
  }
  console.log(`# ${windows} open windows, ${empty.length} empty`);
  assert.ok(windows > 10000, `${windows} open windows: the scan sees the island`);
  assert.deepEqual(empty.slice(0, 20), [], `${empty.length} empty 20 x 20 m windows of open land`);
});
