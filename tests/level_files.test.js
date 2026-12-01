// The level folders the Blender pipeline exports (tools/blender/build_level.py): each one
// parses, its files have the sizes level.json names, its ground weights sum to 255, it passes
// the level check, and its props stand on the ground.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../src/world/png.js';
import { buildLevel, parseLevelJson, propBlocks, sampleHeight } from '../src/world/level.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { checkLevel } from '../src/world/level_check.js';
import { inflateNode } from './helpers/png_node.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['test_patch'];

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

test('test_patch: the bake is the placeholder (full sun and sky, nothing to clear)', async () => {
  const { level } = await loadLevelFolder('test_patch');
  const b = level.bake.data;
  for (let i = 0; i < b.length; i += 4) {
    if (b[i] !== 255 || b[i + 1] !== 255 || b[i + 2] !== 0) assert.fail(`bake texel ${i / 4} is ${b[i]}, ${b[i + 1]}, ${b[i + 2]}`);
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
