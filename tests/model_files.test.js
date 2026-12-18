// Issue #238: the one declaration of the models with a third match level (src/render/model_files.js LOD3), and its twin in the kit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UNITS, BUILDINGS, LOD3, RETIRED, hasLod3, matchLevels, matchModelNames, modelName } from '../src/render/model_files.js';

const kitSource = readFileSync(new URL('../tools/blender/kit/model_files.py', import.meta.url), 'utf8');

test('hasLod3 / matchLevels / matchModelNames: two levels, or three for a declared model', () => {
  assert.equal(hasLod3(UNITS, 'heavy'), LOD3[UNITS].includes('heavy'));
  assert.equal(hasLod3('props', 'heavy'), false, 'an unknown group has none');
  for (const id of ['heavy', 'workshop']) {
    const group = id === 'heavy' ? UNITS : BUILDINGS;
    assert.deepEqual(matchLevels(group, id), hasLod3(group, id) ? [1, 2, 3] : [1, 2]);
    assert.deepEqual(matchModelNames(group, id), matchLevels(group, id).map((l) => modelName(group, id, l)));
  }
});

test('lod3 names follow the lod<N> pattern', () => {
  assert.equal(modelName(UNITS, 'heavy', 3), 'units/heavy/heavy_lod3');
  assert.equal(modelName(BUILDINGS, 'base_hq', 3), 'buildings/base_hq/base_hq_lod3');
});

test('the kit declares the same lod3 models as the game (model_files.py LOD3 = model_files.js LOD3, plus the RETIRED ones it still exports)', () => {
  const m = kitSource.match(/^LOD3 = \{([^}]*)\}/m);
  assert.ok(m, 'model_files.py has a LOD3 dict');
  const kit = [...m[1].matchAll(/"([a-z_]+\/[a-z_0-9]+)"\s*:\s*(\d+)/g)].map((x) => x[1]).sort();
  const game = Object.entries(LOD3).flatMap(([g, ids]) => ids.map((id) => `${g}/${id}`));
  const retired = Object.entries(RETIRED).flatMap(([g, ids]) => ids.map((id) => `${g}/${id}`)); // #295: still on disk and in the kit, never loaded
  assert.deepEqual(kit, [...game, ...retired].sort());
  for (const id of retired) assert.ok(!game.includes(id), `${id} is not loaded`);
});

test('a model has an lod3 file exactly when it is declared in LOD3 (no file nobody loads, no declaration without a file)', () => {
  const root = fileURLToPath(new URL('../assets/models/', import.meta.url));
  for (const group of [UNITS, BUILDINGS]) {
    for (const id of readdirSync(`${root}${group}`).filter((d) => !d.startsWith('_'))) {
      assert.equal(existsSync(`${root}${modelName(group, id, 3)}.glb`), hasLod3(group, id) || RETIRED[group].includes(id), `${group}/${id}`);
    }
    for (const id of LOD3[group]) assert.ok(existsSync(`${root}${modelName(group, id, 3)}.glb`), `${group}/${id} is declared but has no lod3.glb`);
  }
});

test('the kit exporters write, limit and verify an lod3 for a declared model (tanks.py, buildings.py, power_buildings.py)', () => {
  const kit = (f) => readFileSync(new URL(`../tools/blender/kit/${f}`, import.meta.url), 'utf8');
  for (const f of ['tanks.py', 'buildings.py']) {
    const src = kit(f);
    assert.match(src, /_far3/, `${f} names the lod3`);
    assert.match(src, /lod3_limit/, `${f} checks the lod3's own limit`);
    assert.match(src, /has_lod3/, `${f} writes one only for a declared model`);
  }
  assert.match(kit('model_files.py'), /def lod3_limit/);
  for (const f of ['tanks.py', 'buildings.py', 'power_buildings.py']) {
    const src = kit(f);
    assert.match(src, /lod3_limit/, `${f} checks the lod3's own limit`);
    assert.match(src, f === 'power_buildings.py' ? /level_regions\(s, lod3=True\)/ : /far3=/, `${f} bakes the lod3 into the mask`); // power_buildings.py bakes its three levels in one go
    assert.match(src, /level_regions|split_far/, `${f} gives the lod3 its own part of the mask`);
  }
});
