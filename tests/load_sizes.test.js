// The size lists next to the level files and the assets (tools/write_sizes.mjs) are current:
// a rebuilt level or a changed asset fails here until `node tools/write_sizes.mjs` has been run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { levelSizes, assetSizes } from '../tools/write_sizes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('assets/sizes.json matches the files on disk', () => {
  assert.deepEqual(read('assets/sizes.json'), assetSizes(), 'run: node tools/write_sizes.mjs');
});

for (const name of fs.readdirSync(path.join(ROOT, 'levels'))) {
  if (!fs.existsSync(path.join(ROOT, 'levels', name, 'level.json'))) continue;
  test(`levels/${name}/sizes.json matches the files on disk`, () => {
    assert.deepEqual(read(`levels/${name}/sizes.json`), levelSizes(name), 'run: node tools/write_sizes.mjs');
  });
}

test('every model a level names has a file in the asset list', () => {
  const assets = read('assets/sizes.json').files;
  for (const name of fs.readdirSync(path.join(ROOT, 'levels'))) {
    if (!fs.existsSync(path.join(ROOT, 'levels', name, 'sizes.json'))) continue;
    for (const m of read(`levels/${name}/sizes.json`).models) assert.ok(assets[`assets/models/${m}.glb`] > 0, `${name}: ${m}`);
  }
});
