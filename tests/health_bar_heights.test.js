// The health bar's height over a unit (BAR_ABOVE) follows the real model: the bar clears the model's top by about as
// much as the Bison's does (issue #256), so it never hangs inside a tall unit or floats over a low one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_ABOVE } from '../src/ui/health_bars.js';
import { modelBox } from './helpers/glb_box.js';

const top = (id, lod = 1) => modelBox(`units/${id}/${id}_lod${lod}`).max[1];
const clearance = (id) => BAR_ABOVE[id] - top(id);

test('Beetle, Lynx, Scorpion, Heron and Rhino have their own bar height', () => {
  for (const id of ['mortar', 'lynx', 'artillery', 'howitzer', 'breaker']) assert.ok(BAR_ABOVE[id] > 0, `${id} has no entry`);
  assert.notEqual(BAR_ABOVE.mortar, BAR_ABOVE.light);
});

test('Beetle, Lynx, Scorpion, Heron and Rhino clear their model like the Bison', () => {
  const bison = clearance('heavy');
  assert.ok(bison > 0, 'the Bison reference clears its roof');
  for (const id of ['mortar', 'lynx', 'artillery', 'howitzer', 'breaker']) {
    assert.ok(Math.abs(clearance(id) - bison) <= 0.06, `${id}: clearance ${clearance(id).toFixed(2)} m, Bison ${bison.toFixed(2)} m`);
  }
});

test('the bar height is the same for every level of detail of a model', () => {
  for (const id of ['mortar', 'lynx', 'artillery', 'howitzer', 'breaker']) assert.ok(Math.abs(top(id, 3) - top(id, 1)) < 0.05, id);
});
