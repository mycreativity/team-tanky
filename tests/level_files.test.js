// The level folders the Blender pipeline exports (tools/blender/build_level.py): each one
// parses, its files have the sizes level.json names, its ground weights sum to 255, it passes
// the level check, and its props stand on the ground.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../src/world/png.js';
import { buildLevel, parseLevelJson, propBlocks, propColliders, sampleHeight } from '../src/world/level.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { inflateNode } from './helpers/png_node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['test_patch', 'kit_showcase', 'vignette'];

/** Reads levels/<name>/ the way the page does: level.json, then the files it names. */
async function loadLevelFolder(name) {
  const dir = path.join(ROOT, 'levels', name);
  const read = (file) => new Uint8Array(fs.readFileSync(path.join(dir, file)));
  const meta = parseLevelJson(fs.readFileSync(path.join(dir, 'level.json'), 'utf8'));
  const png = (file) => decodePng(read(file), inflateNode);
  const files = {
    height: read(meta.height.file),
    groundA: await png(meta.ground.files[0]),
    groundB: await png(meta.ground.files[1]),
    bake: await png(meta.bake.file),
    shore: await png(meta.shore.file),
    props: JSON.parse(fs.readFileSync(path.join(dir, meta.props), 'utf8')),
    decals: JSON.parse(fs.readFileSync(path.join(dir, meta.decals), 'utf8')),
  };
  if (meta.pathDir) files.pathDir = await png(meta.pathDir.file);
  return { meta, files, level: buildLevel(meta, files) };
}

for (const name of LEVELS) {
  test(`${name}: the level folder parses and its sizes match level.json`, async () => {
    const { meta, files, level } = await loadLevelFolder(name);
    const [w, d] = meta.size;
    assert.equal(level.width, w);
    assert.equal(level.depth, d);
    for (const [key, cell] of [['height', 0.5], ['ground', 0.5], ['bake', 0.5], ['shore', 1]]) {
      assert.equal(meta[key].cell, cell, `${key}.cell`);
      assert.equal(meta[key].nx, w / cell + 1, `${key}.nx`);
      assert.equal(meta[key].nz, d / cell + 1, `${key}.nz`);
    }
    assert.equal(files.height.length, meta.height.nx * meta.height.nz * 2);
    for (const [img, g] of [[files.groundA, meta.ground], [files.groundB, meta.ground], [files.bake, meta.bake], [files.shore, meta.shore]]) {
      assert.equal(img.width, g.nx);
      assert.equal(img.height, g.nz);
    }
  });

  test(`${name}: the ground weights sum to 255 in every texel`, async () => {
    const { level } = await loadLevelFolder(name);
    const g = level.ground.data;
    let worst = 0;
    for (let i = 0; i < g.length; i += 8) {
      let sum = 0;
      for (let k = 0; k < 8; k++) sum += g[i + k];
      worst = Math.max(worst, Math.abs(sum - 255));
    }
    assert.ok(worst <= 1, `a texel's weights are ${worst} away from 255`);
  });

  test(`${name}: passes the level check`, async () => {
    const { level } = await loadLevelFolder(name);
    assert.deepEqual(checkLevel(level, buildNavGrid(level)), []);
  });

  test(`${name}: every prop stands on the ground`, async () => {
    const { level } = await loadLevelFolder(name);
    assert.ok(level.props.length > 0, 'the level has props');
    for (const p of level.props) {
      const h = sampleHeight(level, p.x, p.z);
      assert.ok(Math.abs(p.y - h) < 0.02, `prop ${p.id} (${p.kind}) at y ${p.y}, ground ${h}`);
    }
  });

  test(`${name}: prop and decal ids ascend, blocking follows the kind`, async () => {
    const { level } = await loadLevelFolder(name);
    for (const list of [level.props, level.decals]) {
      for (let i = 1; i < list.length; i++) assert.ok(list[i].id > list[i - 1].id, `id ${list[i].id} after ${list[i - 1].id}`);
    }
    for (const p of level.props) assert.equal(p.blocks, propBlocks(p.kind), `prop ${p.id} (${p.kind})`);
  });
}

// Where test_patch's landforms are (levels/test_patch/build.py).
const HILL = { x: 150, z: 50 };
const MUD = { x: 150, z: 134 };
const CLIFF_FOOT = { x: 245, z: 72 }; // just past the massif's steep southern flank
const PLAIN = { x: 200, z: 120 }; // open grass, clear of the hill, mud, pocket, massif and coast

/** Bake channel c (0 R, 1 G, 2 B) at the texels within `r` metres (a square) of (x, z). */
function bakeAround(level, c, x, z, r = 0) {
  const b = level.bake;
  const out = [];
  for (let iz = Math.ceil((z - r - level.minZ) / b.cell); iz <= Math.floor((z + r - level.minZ) / b.cell); iz++) {
    for (let ix = Math.ceil((x - r - level.minX) / b.cell); ix <= Math.floor((x + r - level.minX) / b.cell); ix++) {
      out.push(b.data[(iz * b.nx + ix) * 4 + c]);
    }
  }
  return out;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/** The hill's lee (away from the sun, horizontally) and the distance from its centre to its
 * foot that way: the first point less than 0.5 m above the plain beyond. */
function hillLee(level, meta) {
  const [sx, , sz] = meta.sun;
  const l = Math.hypot(sx, sz);
  const lee = { x: -sx / l, z: -sz / l };
  const at = (r) => ({ x: HILL.x + lee.x * r, z: HILL.z + lee.z * r });
  const plain = sampleHeight(level, at(50).x, at(50).z);
  let foot = 0;
  while (sampleHeight(level, at(foot).x, at(foot).z) >= plain + 0.5) foot += 0.5;
  return { at, foot };
}

test('test_patch: the bake shades the lee of the hill and leaves its top in the sun', async () => {
  const { meta, level } = await loadLevelFolder('test_patch');
  const { at, foot } = hillLee(level, meta);
  assert.ok(foot > 15 && foot < 40, `the hill's foot lies ${foot} m from its centre`);
  assert.equal(Math.min(...bakeAround(level, 0, HILL.x, HILL.z, 1.5)), 255, 'R on the sunny top');
  for (let r = foot - 10; r <= foot - 1; r += 1) {
    const p = at(r);
    const R = Math.max(...bakeAround(level, 0, p.x, p.z, 0.5));
    assert.ok(R < 80, `R ${R} on the lee side ${(foot - r).toFixed(1)} m from the foot`);
  }
});

test('test_patch: the sun-clear height is 0 on the sunny top and grows down the shaded lee', async () => {
  const { meta, level } = await loadLevelFolder('test_patch');
  const { at, foot } = hillLee(level, meta);
  assert.equal(Math.max(...bakeAround(level, 2, HILL.x, HILL.z, 1.5)), 0, 'B on the sunny top');
  let last = 0;
  for (const r of [foot - 19, foot - 14, foot - 9]) {
    const p = at(r);
    const B = mean(bakeAround(level, 2, p.x, p.z, 0.5));
    assert.ok(B > last, `B ${B.toFixed(1)} at ${(foot - r).toFixed(1)} m from the foot, after ${last.toFixed(1)}`);
    last = B;
  }
  assert.ok(last >= 10, `B ${last.toFixed(1)} 9 m above the foot (expected 1 m or more)`);
});

test('test_patch: the mud low and the cliff foot see less sky than the open plain', async () => {
  const { level } = await loadLevelFolder('test_patch');
  const plainR = Math.min(...bakeAround(level, 0, PLAIN.x, PLAIN.z, 5));
  const plainG = mean(bakeAround(level, 1, PLAIN.x, PLAIN.z, 5));
  assert.equal(plainR, 255, 'R on the open plain');
  assert.ok(plainG >= 240, `G ${plainG.toFixed(1)} on the open plain`);
  for (const [what, p] of [['mud low', MUD], ['cliff foot', CLIFF_FOOT]]) {
    const G = Math.max(...bakeAround(level, 1, p.x, p.z, 1));
    assert.ok(G <= plainG - 30, `G ${G} at the ${what}, open plain ${plainG.toFixed(1)}`);
  }
});

test('test_patch: the shore map crosses 128 at the waterline', async () => {
  const { level } = await loadLevelFolder('test_patch');
  const s = level.shore;
  let land = 0, sea = 0;
  for (let iz = 0; iz < s.nz; iz++) for (let ix = 0; ix < s.nx; ix++) {
    const h = sampleHeight(level, level.minX + ix * s.cell, level.minZ + iz * s.cell);
    const v = s.data[iz * s.nx + ix];
    if (h > 0.6) { land++; assert.ok(v > 128, `shore at (${ix}, ${iz}) is ${v} on land (height ${h})`); }
    if (h < -0.6) { sea++; assert.ok(v < 128, `shore at (${ix}, ${iz}) is ${v} in the sea (height ${h})`); }
  }
  assert.ok(land > 0 && sea > 0, 'the patch has land and sea');
});

// Where kit_showcase's landforms are (levels/kit_showcase/build.py).
const SHOWCASE_MUD = { x: 310, z: 80 };
const SHOWCASE_BANK_HILL = { x: 190, z: 80 };
const VIGNETTE_BANK_HILL = { x: 204, z: 101 };

/** Slope angles (degrees, central differences over one height cell) of the nodes within r of (x, z). */
function slopesAround(level, x, z, r) {
  const h = level.height, c = h.cell, out = [];
  for (let iz = 1; iz < h.nz - 1; iz++) {
    for (let ix = 1; ix < h.nx - 1; ix++) {
      const px = level.minX + ix * c, pz = level.minZ + iz * c;
      if (Math.hypot(px - x, pz - z) > r) continue;
      const at = (i, j) => h.data[j * h.nx + i];
      const gx = (at(ix + 1, iz) - at(ix - 1, iz)) / (2 * c), gz = (at(ix, iz + 1) - at(ix, iz - 1)) / (2 * c);
      out.push(Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI);
    }
  }
  return out;
}

// R3: the eroded bank is a sloped scar, clearly steeper than the hill (45 to 60 degrees over
// tens of square metres), never a near-vertical cut that reads as a wall from the camera.
for (const [name, hill, minArea] of [['kit_showcase', SHOWCASE_BANK_HILL, 60], ['vignette', VIGNETTE_BANK_HILL, 25]]) {
  test(`${name}: the eroded bank is a 45 to 60 degree scar, not a wall`, async () => {
    const { level } = await loadLevelFolder(name);
    const deg = slopesAround(level, hill.x, hill.z, 30);
    const cellArea = level.height.cell ** 2;
    const steep = deg.filter((d) => d > 45);
    assert.ok(steep.length * cellArea >= minArea, `${(steep.length * cellArea).toFixed(0)} m2 steeper than 45 degrees`);
    steep.sort((a, b) => a - b);
    const p95 = steep[Math.floor(steep.length * 0.95)];
    assert.ok(p95 <= 60, `95 % of the scar at most 60 degrees (${p95.toFixed(1)})`);
    assert.ok(Math.max(...deg) < 66, `nothing near-vertical (${Math.max(...deg).toFixed(1)} degrees)`);
  });
}
// Paths follow the terrain like a track (landforms.path grades the tread, at most 16 % along
// it) and keep their tread clear of props (level.keep_props_off, fill_detail included).
for (const name of LEVELS) {
  test(`${name}: no prop stands on a path's tread`, async () => {
    const { level } = await loadLevelFolder(name);
    const g = level.ground;
    const path = (x, z) => {
      const ix = Math.round((x - level.minX) / g.cell), iz = Math.round((z - level.minZ) / g.cell);
      return ix < 0 || iz < 0 || ix >= g.nx || iz >= g.nz ? 0 : g.data[(iz * g.nx + ix) * 8 + 3];
    };
    for (const p of level.props) {
      for (const c of propColliders(p)) {
        // The centre and the footprint's edge less half a texel's diagonal (the level script
        // tests the nodes inside the circle).
        const r = Math.max(0, c.r - 0.36);
        for (let a = 0; a < 8; a++) {
          for (const rr of a === 0 ? [0, r] : [r]) {
            const w = path(c.x + rr * Math.cos(a * Math.PI / 4), c.z + rr * Math.sin(a * Math.PI / 4));
            assert.ok(w < 240, `${p.kind} ${p.id} at (${p.x}, ${p.z}) stands on a path (weight ${w})`);
          }
        }
      }
    }
  });

  test(`${name}: path treads are graded, never a steep face`, async () => {
    const { level } = await loadLevelFolder(name);
    const g = level.ground, slopes = [];
    for (let iz = 2; iz < g.nz - 2; iz++) {
      for (let ix = 2; ix < g.nx - 2; ix++) {
        if (g.data[(iz * g.nx + ix) * 8 + 3] < 240) continue;
        const x = level.minX + ix * g.cell, z = level.minZ + iz * g.cell;
        const gx = (sampleHeight(level, x + 1, z) - sampleHeight(level, x - 1, z)) / 2;
        const gz = (sampleHeight(level, x, z + 1) - sampleHeight(level, x, z - 1)) / 2;
        slopes.push(Math.hypot(gx, gz));
      }
    }
    assert.ok(slopes.length > 500, `${slopes.length} tread texels`);
    slopes.sort((a, b) => a - b);
    const p99 = slopes[Math.floor(slopes.length * 0.99)], max = slopes[slopes.length - 1];
    assert.ok(p99 <= 0.2, `99 % of the tread at most 20 % steep (${(p99 * 100).toFixed(1)} %)`);
    assert.ok(max <= 0.3, `no tread texel steeper than 30 % (${(max * 100).toFixed(1)} %)`);
  });
}

const SHOWCASE_GROUPS = [{ x: 430, z: 75, radius: 14 }, { x: 540, z: 80, radius: 13 }];
const SHOWCASE_OUTCROP = { x: 455, z: 192 };

test('kit_showcase: the mud low lies visibly lower than the grass around it', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const g = level.ground;
  const mud = (x, z) => {
    const ix = Math.round((x - level.minX) / g.cell), iz = Math.round((z - level.minZ) / g.cell);
    return g.data[(iz * g.nx + ix) * 8 + 4];
  };
  // Along 24 rays from the centre: the mud's edge (the last texel that is mostly mud), the
  // floor 10 m inside it and the grass 8 m outside it (the low sinks over a wide, gentle
  // bank, and the mud reaches some way up it).
  let inside = 0, outside = 0, rays = 0;
  for (let a = 0; a < 2 * Math.PI; a += Math.PI / 12) {
    const at = (r) => ({ x: SHOWCASE_MUD.x + r * Math.cos(a), z: SHOWCASE_MUD.z + r * Math.sin(a) });
    let edge = 0;
    for (let r = 0; r < 70; r += 0.5) if (mud(at(r).x, at(r).z) > 128) edge = r;
    if (edge < 12) continue;
    const pi = at(edge - 10), po = at(edge + 8);
    inside += sampleHeight(level, pi.x, pi.z);
    outside += sampleHeight(level, po.x, po.z);
    rays++;
  }
  assert.ok(rays >= 18, `the mud reaches 12 m from its centre along ${rays} of 24 rays`);
  const floor = inside / rays, grass = outside / rays;
  assert.ok(floor < grass - 0.5, `mud ${floor.toFixed(2)} m, grass around ${grass.toFixed(2)} m`);
  assert.ok(floor > 0.3, `mud ${floor.toFixed(2)} m stays above the water level for navigation`);
});

test('kit_showcase: the mud low sinks over a wide gentle bank, not a trench edge', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  // Within 30 m of the centre's floor and out to the grass around (48 m): no steep rim. The old
  // 1 m drop over 3.5 m (about 23 degrees) drew a dark line in the light and the bake.
  const deg = slopesAround(level, SHOWCASE_MUD.x, SHOWCASE_MUD.z, 48);
  deg.sort((a, b) => a - b);
  const p99 = deg[Math.floor(deg.length * 0.99)];
  assert.ok(p99 < 12, `99 % of the low and its bank under 12 degrees (${p99.toFixed(1)})`);
});

test('kit_showcase: tree groups hold 5 to 20 pines, taller in the middle, bushes at the edge', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  for (const g of SHOWCASE_GROUPS) {
    const near = level.props.filter((p) => Math.hypot(p.x - g.x, p.z - g.z) < g.radius * 2.2);
    const pines = near.filter((p) => p.kind.startsWith('pine_') && p.scale > 0.7);
    assert.ok(pines.length >= 5 && pines.length <= 20, `${pines.length} pines at (${g.x}, ${g.z})`);
    assert.ok(near.some((p) => p.kind.startsWith('bush_')), `bushes at (${g.x}, ${g.z})`);
    assert.ok(near.some((p) => p.kind.startsWith('pine_') && p.scale < 0.7), `a young tree at (${g.x}, ${g.z})`);
    const d = (p) => Math.hypot(p.x - g.x, p.z - g.z);
    const sorted = [...pines].sort((a, b) => d(a) - d(b));
    const half = Math.floor(sorted.length / 2);
    const avg = (list) => list.reduce((s, p) => s + p.scale, 0) / list.length;
    assert.ok(avg(sorted.slice(0, half)) > avg(sorted.slice(half)), `inner pines not larger at (${g.x}, ${g.z})`);
  }
});

test('kit_showcase: stones lie around the rock outcrop', async () => {
  const { level } = await loadLevelFolder('kit_showcase');
  const near = level.props.filter((p) => Math.hypot(p.x - SHOWCASE_OUTCROP.x, p.z - SHOWCASE_OUTCROP.z) < 35);
  assert.ok(near.some((p) => p.kind.startsWith('rock_tor_')), 'a tor');
  assert.ok(near.filter((p) => p.kind.startsWith('stone_')).length >= 10, 'ten or more stones');
});
