// The build fails loudly, naming the place, when a route cannot be graded like a track
// (landforms.path), when a plateau ramp is too steep or a later stamp makes it undrivable,
// when a later stamp tilts a site, and when the terrain's shadow is deeper than bake.png's
// sun-clear range (tools/blender/path_selftest.py, run with the system python3 and numpy;
// skipped with a note where they are missing, as the game itself never needs Python).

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

test('plateau(): a ramp of 30 m rise over 20 m run fails, naming the ramp', { skip }, () => {
  assert.match(out['plateau ramp 30 m over 20 m'], /^plateau ramp 0 at \(70\.0, 60\.0\) is too steep: \d+\.\d\d > 0\.95$/);
});

test('plateau(): a gentle ramp passes the export\'s drivability check, cliff and bank alike', { skip }, () => {
  assert.equal(out['plateau ramp 8 m over 80 m, cliff'], 'ok');
  assert.equal(out['plateau ramp 8 m over 80 m, bank'], 'ok');
});

test('plateau(): a ramp with hairpins climbs evenly and passes the export check', { skip }, () => {
  assert.equal(out['plateau hairpin ramp 12 m'], 'ok');
});

test('export: ground stamped across a finished ramp fails, naming the ramp', { skip }, () => {
  assert.match(out['plateau ramp stamped over afterwards'], /^plateau ramp 0 at \(20\.0, 60\.0\): the finished ground at \(.+\) is not drivable \((slope \d\.\d\d > 0\.95|rock|water)\)/);
});

test('export: a site tilted by a later stamp fails, naming the site', { skip }, () => {
  assert.match(out['site made steep afterwards'], /^site capture at \(100\.0, 60\.0\): the finished ground slopes \d+\.\d\d at \(.+\), more than 0\.1/);
});

test('bake: a shadow deeper than bake.png\'s sun-clear range fails, naming the place', { skip }, () => {
  assert.match(out["sun-clear above the bake's range"], /^the sun-clear height reaches \d+\.\d m at \(.+\), more than bake\.png B holds \(\d+\.\d m in steps of 0\.\d m\)/);
});

test('plateau(): a face too low for navigation to read as a wall is refused; 6 m faces seal', { skip }, () => {
  assert.match(out['plateau 4 m'], /^plateau at \(\d+, \d+\): a height of 4(\.0)? m is less than 6(\.0)? m/);
  assert.equal(out['plateau 6 m bank sealed'], 'ok');
  assert.equal(out['plateau 6 m cliff sealed'], 'ok');
});
