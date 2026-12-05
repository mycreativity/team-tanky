// The small capture points of the level choice (levels/<name>/capture_points.json, written by
// tools/capture_points.mjs, polish task 15): each island has two that pass the script's checks
// (open, dry, level ground reachable from both bases; fair routes within 5 % only warn), loaded the same
// by the server's loader as the page's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { LEVELS } from '../src/net/levels.js';
import { checkPair } from '../tools/capture_points.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('every island of the level choice has three points: the big one and two small ones that pass the checks', async () => {
  for (const { name } of LEVELS) {
    const level = await loadLevelFromDisk(ROOT, name);
    assert.equal(level.points.length, 3, `${name}: three points`);
    assert.deepEqual(level.points.map((p) => p.size), ['big', 'small', 'small']);
    assert.ok(level.points[1].z < level.points[2].z, `${name}: north first`);
    const problems = checkPair(level, buildNavGrid(level), level.points.slice(1));
    // fairness is a warning: the owner may move points by hand on purpose
    for (const m of problems.filter((m) => m.startsWith('routes not within'))) console.warn(`${name}: ${m}`);
    assert.deepEqual(problems.filter((m) => !m.startsWith('routes not within')), [], `${name}: passes`);
  }
});
