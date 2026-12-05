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
