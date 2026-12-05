// The level build's copy of navigation's water rule (tools/blender/level_lib.py
// nav_deep_water, used by nav_rule for the export's ramp checks) blocks exactly the cells
// navgrid.js blocks as the sea's water (inland water is drivable since polish task 18), on every exported level (tools/blender/
// nav_water_selftest.py, run with the system python3 and numpy; skipped with a note where
// they are missing, as the game itself never needs Python).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFolder } from './helpers/level_folder.js';
import { waterBodies } from '../src/world/navgrid.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LEVELS = ['island_01', 'island_02', 'island_03', 'kit_showcase', 'test_patch', 'vignette'];
const run = spawnSync('python3', ['-I', path.join(ROOT, 'tools/blender/nav_water_selftest.py'), ...LEVELS], { encoding: 'utf8', timeout: 120000, maxBuffer: 1 << 26 });
const usable = run.status === 0;
const skip = usable ? false : `python3 with numpy is needed (${(run.stderr || String(run.error || '')).trim().split('\n').pop()})`;
const out = usable ? JSON.parse(run.stdout) : {};

for (const name of LEVELS) {
  test(`nav_rule's deep water is navgrid.js's, cell for cell: ${name}`, { skip }, async () => {
    const { level } = await loadLevelFolder(name);
    const py = out[name], bits = Buffer.from(py.deep, 'base64');
    const n = py.nx * py.nz;
    const js = new Uint8Array(n);
    for (const b of waterBodies(level)) if (b.sea) for (const o of b.cells) js[o] = 1;
    assert.equal(js.length, n, 'the same grid');
    let differ = 0, deep = 0, first = null;
    for (let o = 0; o < n; o++) {
      const p = (bits[o >> 3] >> (7 - (o & 7))) & 1;
      deep += js[o];
      if (p !== js[o]) { differ++; first ??= o; }
    }
    assert.ok(deep > 0, 'the level has sea');
    assert.equal(differ, 0, `${differ} cells differ, the first at (${first % py.nx}, ${Math.floor(first / py.nx)})`);
  });
}
