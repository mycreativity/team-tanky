// Issue #238: the one declaration of the models with a third match level (src/render/model_files.js LOD3), and its twin in the kit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { UNITS, BUILDINGS, LOD3, hasLod3, matchLevels, matchModelNames, modelName } from '../src/render/model_files.js';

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

test('the kit declares the same lod3 models as the game (model_files.py LOD3 = model_files.js LOD3)', () => {
  const m = kitSource.match(/^LOD3 = \{([^}]*)\}/m);
  assert.ok(m, 'model_files.py has a LOD3 dict');
  const kit = [...m[1].matchAll(/"([a-z_]+\/[a-z_0-9]+)"\s*:\s*(\d+)/g)].map((x) => x[1]).sort();
  const game = Object.entries(LOD3).flatMap(([g, ids]) => ids.map((id) => `${g}/${id}`)).sort();
  assert.deepEqual(kit, game);
});
