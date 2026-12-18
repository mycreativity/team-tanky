// The size lists (tools/write_sizes.mjs) name a file for every model. Exact sizes are not tested:
// a stale list only makes the loading bar a little uneven.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('every model a level names has a file in the asset list', () => {
  const assets = read('assets/sizes.json').files;
  for (const name of fs.readdirSync(path.join(ROOT, 'levels'))) {
    if (!fs.existsSync(path.join(ROOT, 'levels', name, 'sizes.json'))) continue;
    for (const m of read(`levels/${name}/sizes.json`).models) assert.ok(assets[`assets/models/${m}.glb`] > 0, `${name}: ${m}`);
  }
});

// The loading bar waits for the paint masks and the digit atlas too (main.js progress.only): each has a size in the
// asset list, and expectSizes registers them (the masks of every model; main.js keeps the ones the level loads).
test('the paint masks and the digit atlas are in the asset list and registered for the loading bar', async () => {
  const { register } = await import('node:module');
  register('./helpers/three_loader.mjs', import.meta.url);
  const { BUILDINGS, maskName } = await import('../src/render/model_files.js');
  const { tankMaskNames, maskFiles, DIGITS_FILE } = await import('../src/render/tank_view.js');
  const { expectSizes } = await import('../src/level/loading.js');
  const assets = read('assets/sizes.json').files;
  const files = [...maskFiles([...tankMaskNames(), ...['base_hq', 'workshop', 'turret_gun', 'turret_rocket', 'tank_works', 'plant', 'repair_bay'].map((id) => maskName(BUILDINGS, id, 1))]), DIGITS_FILE];
  for (const f of files) assert.ok(assets[f] > 0, `${f} in assets/sizes.json`);
  const seen = new Map();
  const fetchFn = async (url) => ({ ok: true, json: async () => read(url) });
  await expectSizes('valley_01', { textures: false, fetchFn, into: { expect: (p, n) => seen.set(p, n) } });
  for (const f of files) assert.equal(seen.get(f), assets[f], `${f} registered with its size`);
});
