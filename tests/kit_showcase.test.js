// kit_showcase's east end (levels/kit_showcase/build.py): a 10 m plateau climbed only by its
// ramp, a gorge out of it, a stream crossed only at its ford, and one site of each kind. Proved
// on the navigation grid, as tests/island_01.test.js does for the routes.

import { test } from 'node:test';
import { findNavPath } from '../src/sim/navpath.js';
import assert from 'node:assert/strict';
import { sampleHeight, sampleNormal, propColliders } from '../src/world/level.js';
import { blockCircle, buildNavGrid, regionAt, relabelRegions, speedAt } from '../src/world/navgrid.js';
import { loadLevelFolder } from './helpers/level_folder.js';

// Where they are (levels/kit_showcase/build.py).
const RAMP_FOOT = { x: 850, z: 136 }, RAMP_MID = { x: 890, z: 122 }, PLATEAU_TOP = { x: 900, z: 70 };
const FORD = { x: 985, z: 160 };
const WEST_BANK = { x: 970, z: 160 }, EAST_BANK = { x: 1000, z: 160 };
const STREAM_WINDOW = { x0: 955, x1: 1015, z0: 125, z1: 200 };

let cached = null;
async function showcase() {
  if (!cached) {
    const { level } = await loadLevelFolder('kit_showcase');
    cached = { level, nav: buildNavGrid(level) };
  }
  return cached;
}

/** A copy of the grid with its own speeds (and regions relabelled after `change`). */
function variant(nav, change) {
  const copy = { ...nav, speed: nav.speed.slice(), region: nav.region.slice() };
  change(copy);
  relabelRegions(copy);
  return copy;
}

/** Blocks every cell outside the window, so regions only join through it. */
function onlyWindow(nav, w) {
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell, z = nav.minZ + iz * nav.cell;
    if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) nav.speed[iz * nav.nx + ix] = 0;
  }
}

test('kit_showcase: the plateau stands 10 m above the plain, its top drivable', async () => {
  const { level, nav } = await showcase();
  const top = sampleHeight(level, PLATEAU_TOP.x, PLATEAU_TOP.z), foot = sampleHeight(level, RAMP_FOOT.x, RAMP_FOOT.z);
  assert.ok(top - foot > 8.5 && top - foot < 12, `top ${top.toFixed(2)} m, foot ${foot.toFixed(2)} m`);
  assert.ok(speedAt(nav, PLATEAU_TOP.x, PLATEAU_TOP.z) > 0, 'the top is drivable');
});

test('kit_showcase: the plateau top is reachable only by its ramp', async () => {
  const { level, nav } = await showcase();
  const base = level.bases.find((b) => b.kind === 'massif');
  const top = regionAt(nav, PLATEAU_TOP.x, PLATEAU_TOP.z);
  assert.ok(top > 0 && top === regionAt(nav, RAMP_FOOT.x, RAMP_FOOT.z), 'the ramp joins the top to the plain');
  assert.equal(top, regionAt(nav, base.x, base.z), 'the top is reached from the massif base');
  const cut = variant(nav, (c) => blockCircle(c, RAMP_MID.x, RAMP_MID.z, 9));
  const alone = regionAt(cut, PLATEAU_TOP.x, PLATEAU_TOP.z);
  assert.ok(alone > 0, 'the top itself stays drivable');
  assert.notEqual(alone, regionAt(cut, RAMP_FOOT.x, RAMP_FOOT.z), 'with the ramp closed the top is cut off from its foot');
  assert.notEqual(alone, regionAt(cut, base.x, base.z), 'and from the base');
  let cells = 0;
  for (const r of cut.region) if (r === alone) cells++;
  assert.ok(cells * cut.cell ** 2 > 3000, `the cut-off top is the whole plateau top (${cells * cut.cell ** 2} m2)`);
});

test('kit_showcase: the ford is drivable, at about mud speed', async () => {
  const { nav } = await showcase();
  const speeds = [];
  for (let dz = -4; dz <= 4; dz += 2) for (let dx = -4; dx <= 4; dx += 2) {
    const v = speedAt(nav, FORD.x + dx, FORD.z + dz);
    if (v > 0) speeds.push(v);
  }
  assert.ok(speeds.length >= 3, `${speeds.length} drivable cells within 4 m of the ford`);
  speeds.sort((a, b) => a - b);
  const median = speeds[Math.floor(speeds.length / 2)];
  assert.ok(median <= 4.5, `slow going on the ford (median ${median.toFixed(2)} m/s; mud 2.5, grass 7)`);
  const local = variant(nav, (c) => onlyWindow(c, STREAM_WINDOW));
  const w = regionAt(local, WEST_BANK.x, WEST_BANK.z);
  assert.ok(w > 0 && w === regionAt(local, EAST_BANK.x, EAST_BANK.z), 'the banks are joined across the ford');
});

test('kit_showcase: the ford is the quick way over the stream; beside it the tanks only wade', async () => {
  const { nav } = await showcase();
  const open = variant(nav, (c) => onlyWindow(c, STREAM_WINDOW));
  const closed = variant(nav, (c) => { onlyWindow(c, STREAM_WINDOW); blockCircle(c, FORD.x, FORD.z, 9); });
  const w = regionAt(closed, WEST_BANK.x, WEST_BANK.z), e = regionAt(closed, EAST_BANK.x, EAST_BANK.z);
  assert.ok(w > 0 && e > 0, 'both banks are drivable');
  // Since polish task 18 inland water is waded (down to 1.2 m/s), so with the ford closed the
  // banks may still be joined through the stream, but slower.
  const over = findNavPath(open, WEST_BANK, EAST_BANK)?.cost ?? Infinity;
  const wade = w === e ? findNavPath(closed, WEST_BANK, EAST_BANK)?.cost ?? Infinity : Infinity;
  console.log(`# kit_showcase: the stream's banks ${over.toFixed(0)} s over the ford, ${wade.toFixed(0)} s with it closed`);
  assert.ok(wade > over, 'with the ford closed the crossing is no slower');
});

test('kit_showcase: one site of each kind, sorted, level and free of all but small detail', async () => {
  const { level } = await showcase();
  assert.deepEqual(level.sites.map((s) => s.kind), ['build_pad', 'capture', 'resource']);
  for (const s of level.sites) {
    for (let a = 0; a < 16; a++) {
      for (const f of [0, 0.5, 0.95]) {
        const x = s.x + f * s.r * Math.cos(a * Math.PI / 8), z = s.z + f * s.r * Math.sin(a * Math.PI / 8);
        const n = sampleNormal(level, x, z);
        assert.ok(Math.hypot(n.x, n.z) / n.y <= 0.1, `${s.kind} slopes ${(Math.hypot(n.x, n.z) / n.y).toFixed(3)} at (${x.toFixed(1)}, ${z.toFixed(1)})`);
      }
    }
    const inside = level.props.filter((p) => !p.detail && propColliders(p).some((c) => Math.hypot(c.x - s.x, c.z - s.z) < s.r + c.r - 0.5));
    assert.deepEqual(inside.map((p) => `${p.kind} ${p.id}`), [], `${s.kind}: no props but small detail within r`);
  }
});

test('kit_showcase: the shore map counts only sea-connected water as sea (no surf in the stream or the gorge)', async () => {
  const { level } = await showcase();
  const s = level.shore;
  // Every shore texel whose ground lies under the water inside the stream and gorge window
  // must read as land (>= 128), so the sea's foam bands and waterline wash stay off it.
  let wet = 0, sea = 0;
  for (let z = 60; z <= 205; z += 1) for (let x = 920; x <= 1010; x += 1) { // the sea starts at z 220
    if (sampleHeight(level, x, z) >= -0.05) continue;
    wet++;
    if (s.data[Math.round((z - level.minZ) / s.cell) * s.nx + Math.round((x - level.minX) / s.cell)] < 128) sea++;
  }
  assert.ok(wet > 200, `${wet} stream and gorge texels under the water`);
  assert.equal(sea, 0, `${sea} of ${wet} inland water texels read as sea`);
  // The open sea still reads as sea.
  let open = 0, openSea = 0;
  for (let i = 0; i < s.nx * s.nz; i += 97) {
    const x = level.minX + (i % s.nx) * s.cell, z = level.minZ + Math.floor(i / s.nx) * s.cell;
    if (sampleHeight(level, x, z) < -3) { open++; if (s.data[i] < 128) openSea++; }
  }
  assert.ok(open > 50 && openSea === open, `${openSea} of ${open} deep sea texels read as sea`);
});
