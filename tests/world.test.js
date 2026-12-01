import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../src/sim/generator.js';
import { hexCenter, neighbors } from '../src/sim/hex.js';
import { terrainAt, levelAt, elevationOf, canCross, inBounds } from '../src/sim/hexmap.js';
import { TERRAIN } from '../src/sim/terrain.js';
import {
  HF_CELL, worldBounds, buildHeightfield, sampleHeight, sampleNormal, raycastHeightfield,
} from '../src/world/heightfield.js';
import { buildGroundMap } from '../src/world/groundmap.js';

const norm = (v) => { const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };

const map = generateMap(7);
const hf = buildHeightfield(map);

test('the centre of a hex lies at the height of that hex', () => {
  for (let row = 3; row < 47; row += 2) for (let col = 3; col < 77; col += 3) {
    const c = hexCenter(col, row);
    const t = terrainAt(map, col, row);
    const dip = t === TERRAIN.MUD ? 0.4 : 0;
    assert.ok(Math.abs(sampleHeight(hf, c.x, c.z) - (elevationOf(map, col, row) - dip)) < 1.6, `${col},${row}`);
  }
});

test('sea lies below the water, land above it', () => {
  for (let i = 0; i < map.terrain.length; i++) {
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    const h = sampleHeight(hf, c.x, c.z);
    if (map.terrain[i] === TERRAIN.SEA) assert.ok(h < 0, `${col},${row}`); else assert.ok(h > 0.3, `${col},${row}`);
  }
});

test('the surface is continuous: no jumps at hex borders', () => {
  const b = worldBounds(map);
  for (let z = b.minZ + 1; z < b.maxZ - 1; z += 3.1) for (let x = b.minX + 1; x < b.maxX - 1; x += 0.5)
    assert.ok(Math.abs(sampleHeight(hf, x, z) - sampleHeight(hf, x + 0.5, z)) < 1.5);
});

test('a ray from above hits the terrain at the right spot', () => {
  const c = hexCenter(map.bases[0].col, map.bases[0].row);
  const hit = raycastHeightfield(hf, { x: c.x, y: 200, z: c.z + 150 }, norm({ x: 0, y: -200, z: -150 }), 1000);
  assert.ok(Math.hypot(hit.x - c.x, hit.z - c.z) < 1.5);
  assert.ok(Math.abs(hit.y - sampleHeight(hf, hit.x, hit.z)) < 0.2);
  assert.equal(raycastHeightfield(hf, { x: c.x, y: 200, z: c.z }, { x: 0, y: 1, z: 0 }, 1000), null);
  const sea = raycastHeightfield(hf, { x: hf.minX + 10, y: 100, z: hf.minZ + 10 }, { x: 0, y: -1, z: 0 }, 1000);
  assert.ok(Math.abs(sea.y) < 1e-6);
});

test('a slanted ray hits a high hex at its ground point, not short of it', () => {
  let best = 0;
  for (let i = 1; i < map.terrain.length; i++) if (map.level[i] > map.level[best]) best = i;
  const c = hexCenter(best % map.cols, (best / map.cols) | 0);
  const g = sampleHeight(hf, c.x, c.z);
  assert.ok(g > 8, `highest hex lies at ${g} m`);
  const hit = raycastHeightfield(hf, { x: c.x, y: g + 200, z: c.z + 150 }, norm({ x: 0, y: -200, z: -150 }), 1000);
  assert.ok(Math.hypot(hit.x - c.x, hit.z - c.z) < 1.5);
  assert.ok(Math.abs(hit.y - sampleHeight(hf, hit.x, hit.z)) < 0.2);
});

test('ground blending: the centre of a hex shows its own terrain', () => {
  const gm = buildGroundMap(map);
  const at = (x, z, ch) => gm.data[(Math.round(z - gm.minZ) * gm.width + Math.round(x - gm.minX)) * 4 + ch];
  let checked = 0;
  for (let i = 0; i < map.terrain.length; i++) {
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    const same = neighbors(col, row).every(n => terrainAt(map, n.col, n.row) === map.terrain[i]);
    if (!same) continue; checked++;
    if (map.terrain[i] === TERRAIN.MUD) assert.ok(at(c.x, c.z, 1) > 200);
    if (map.terrain[i] === TERRAIN.ROCK) assert.ok(at(c.x, c.z, 2) > 200);
    if (map.terrain[i] === TERRAIN.GRASS) assert.ok(at(c.x, c.z, 0) + at(c.x, c.z, 1) + at(c.x, c.z, 2) + at(c.x, c.z, 3) < 55);
  }
  assert.ok(checked > 200);
});

test('the same map gives exactly the same world', () => {
  assert.deepEqual(buildHeightfield(generateMap(7)).data, hf.data);
  assert.deepEqual(buildGroundMap(generateMap(7)).data, buildGroundMap(map).data);
});

test('building the heightfield and the ground map together takes under 1.5 s', () => {
  const m = generateMap(7);
  const t0 = performance.now();
  buildHeightfield(m);
  buildGroundMap(m);
  const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms.toFixed(0)} ms`);
});

test('layout: heightfield and ground map cover the world bounds on their grids', () => {
  const b = worldBounds(map);
  assert.equal(HF_CELL, 2);
  for (const v of [b.minX, b.minZ, b.maxX, b.maxZ]) assert.ok(v % HF_CELL === 0, `${v}`);
  assert.equal(hf.cell, HF_CELL);
  assert.equal(hf.minX, b.minX);
  assert.equal(hf.minZ, b.minZ);
  assert.equal(hf.minX + (hf.nx - 1) * hf.cell, b.maxX);
  assert.equal(hf.minZ + (hf.nz - 1) * hf.cell, b.maxZ);
  assert.ok(hf.data instanceof Float32Array && hf.base instanceof Float32Array);
  assert.equal(hf.data.length, hf.nx * hf.nz);
  assert.equal(hf.base.length, hf.nx * hf.nz);
  // The whole map plus 60 m of sea lies inside the bounds.
  const far = hexCenter(map.cols - 1, map.rows - 1);
  assert.ok(b.minX <= -60 && b.minZ <= -60 && b.maxX >= far.x + 60 && b.maxZ >= far.z + 60);
  const gm = buildGroundMap(map);
  assert.equal(gm.texel, 1);
  assert.equal(gm.minX, b.minX);
  assert.equal(gm.minZ, b.minZ);
  assert.equal(gm.width, b.maxX - b.minX + 1);
  assert.equal(gm.height, b.maxZ - b.minZ + 1);
  assert.ok(gm.data instanceof Uint8Array);
  assert.equal(gm.data.length, gm.width * gm.height * 4);
  for (let i = 0; i < gm.data.length; i += 4) {
    assert.ok(gm.data[i] + gm.data[i + 1] + gm.data[i + 2] + gm.data[i + 3] <= 255);
  }
});

test('outside the grid the height is -3 and the normal points up on flat ground', () => {
  assert.equal(sampleHeight(hf, hf.minX - 50, hf.minZ - 50), -3);
  const n = sampleNormal(hf, hf.minX + 4, hf.minZ + 4);
  assert.ok(Math.abs(Math.hypot(n.x, n.y, n.z) - 1) < 1e-9);
  assert.ok(n.y > 0.999);
});

/** Bilinear height of `base` at (x, z). */
function baseAt(x, z, h = hf) {
  const fx = (x - h.minX) / h.cell, fz = (z - h.minZ) / h.cell;
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const b = (i, j) => h.base[j * h.nx + i];
  return (b(ix, iz) * (1 - tx) + b(ix + 1, iz) * tx) * (1 - tz) + (b(ix, iz + 1) * (1 - tx) + b(ix + 1, iz + 1) * tx) * tz;
}

test('the base surface lies at the exact hex height at every hex centre', () => {
  // Only the bilinear interpolation of the peak at a hex centre separates them (measured max 0.13 m over seeds 0-49).
  for (let i = 0; i < map.terrain.length; i++) {
    const col = i % map.cols, row = (i / map.cols) | 0, c = hexCenter(col, row);
    assert.ok(Math.abs(baseAt(c.x, c.z) - elevationOf(map, col, row)) < 0.2, `${col},${row}`);
  }
});

// Seeds 15 and 19 hold the steepest one-level crossings found over seeds 0-49 with the
// plan's plain mean (a hex 3+ levels higher on one side, 3+ lower on the other).
for (const seed of [7, 15, 19]) {
  test(`slope margins on base, seed ${seed}: one-level crossings stay drivable, cliffs do not, walls are capped`, () => {
    // Guards CLIFF_CLAMP and MAX_BASE_SLOPE: navigation blocks base slopes above MAX_SLOPE_TAN 0.95.
    const m = seed === 7 ? map : generateMap(seed), h = seed === 7 ? hf : buildHeightfield(m);
    const MAX_SLOPE_TAN = 0.95, e = 0.25;
    const at = (x, z) => baseAt(x, z, h);
    const slope = (x, z) => Math.hypot((at(x + e, z) - at(x - e, z)) / (2 * e), (at(x, z + e) - at(x, z - e)) / (2 * e));
    const maxOnLine = (a, b) => {
      const p = hexCenter(a.col, a.row), q = hexCenter(b.col, b.row), len = Math.hypot(q.x - p.x, q.z - p.z);
      let top = 0;
      for (let s = 0; s <= len + 1e-9; s += 0.25) top = Math.max(top, slope(p.x + (q.x - p.x) * s / len, p.z + (q.z - p.z) * s / len));
      return top;
    };
    let allowedMax = 0, cliffMin = Infinity, cliffs = 0;
    for (let row = 0; row < m.rows; row++) for (let col = 0; col < m.cols; col++) {
      for (const n of neighbors(col, row)) {
        if (!inBounds(m, n.col, n.row) || n.row < row || (n.row === row && n.col < col)) continue;
        const a = { col, row };
        if (canCross(m, a, n)) allowedMax = Math.max(allowedMax, maxOnLine(a, n));
        const land = terrainAt(m, col, row) !== TERRAIN.SEA && terrainAt(m, n.col, n.row) !== TERRAIN.SEA;
        if (land && Math.abs(levelAt(m, col, row) - levelAt(m, n.col, n.row)) >= 2) { cliffs++; cliffMin = Math.min(cliffMin, maxOnLine(a, n)); }
      }
    }
    assert.ok(cliffs > 50);
    assert.ok(allowedMax < MAX_SLOPE_TAN, `steepest allowed crossing ${allowedMax}`);
    assert.ok(cliffMin > MAX_SLOPE_TAN, `gentlest cliff ${cliffMin}`);
    // The wall cap: no two neighbouring grid points differ by more than slope 2.6.
    let steepest = 0;
    for (let iz = 0; iz < h.nz; iz++) for (let ix = 0; ix < h.nx; ix++) {
      const o = iz * h.nx + ix;
      if (ix + 1 < h.nx) steepest = Math.max(steepest, Math.abs(h.base[o + 1] - h.base[o]) / h.cell);
      if (iz + 1 < h.nz) steepest = Math.max(steepest, Math.abs(h.base[o + h.nx] - h.base[o]) / h.cell);
    }
    assert.ok(steepest < 2.6 + 1e-3, `steepest grid slope ${steepest}`);
  });
}
