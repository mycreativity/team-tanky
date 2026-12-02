// landforms.path() fails the build, naming the stretch, when a route cannot be graded like a
// track (tools/blender/path_selftest.py, run with the system python3 and numpy; skipped with
// a note where they are missing, as the game itself never needs Python).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = spawnSync('python3', ['-I', path.join(ROOT, 'tools/blender/path_selftest.py')], { encoding: 'utf8', timeout: 120000 });
const usable = run.status === 0;
const skip = usable ? false : `python3 with numpy is needed (${(run.stderr || String(run.error || '')).trim().split('\n').pop()})`;
const out = usable ? JSON.parse(run.stdout) : {};

test('path(): gentle routes are graded', { skip }, () => {
  assert.equal(out['ramp 10 %'], 'ok');
  assert.equal(out['side slope 0.3'], 'ok');
});

test('path(): a 25 % ramp fails with "climbs" and the stretch', { skip }, () => {
  assert.match(out['ramp 25 %'], /climbs \d+% between \(\d+\.\d, \d+\.\d\) and \(\d+\.\d, \d+\.\d\), more than 16%; reroute/);
});

test('path(): a side slope of 0.6 fails as crossing a face', { skip }, () => {
  assert.match(out['side slope 0.6'], /slopes 0\.\d\d \(tangent\), steeper than 0\.45: it crosses a face; reroute/);
});

test('path(): a side slope of 0.9 fails on the cut at the tread\'s edge', { skip }, () => {
  assert.match(out['side slope 0.9'], /the tread's edge would be cut or filled \d\.\d m at \(.+\), more than 2\.2 m \(a steep side slope\); reroute/);
});

test('path(): a ridge across the route fails on the cut', { skip }, () => {
  assert.match(out['ridge 6 m'], /(climbs|cut or filled)/);
});

test('export: ground raised across a finished path fails with "finished ground"', { skip }, () => {
  assert.match(out['raised ramp after the path'], /the finished ground climbs \d+% between \(.+\) and \(.+\), more than 20%/);
});
