// The health bar's height over a unit (BAR_ABOVE) follows the real model: the bar clears the model's top by about as
// much as the Bison's does (issue #256), so it never hangs inside a tall unit or floats over a low one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BAR_ABOVE } from '../src/ui/health_bars.js';
import { modelBox } from './helpers/glb_box.js';
import { readGlb } from './helpers/glb.js';
import { bomberPose, DRONE_AT, HINGE } from '../src/render/bomber_pose.js';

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

test('the Condor\'s bar clears the nose of its drone on the raised rail like the Bison (#469)', () => {
  const { json, bin } = readGlb('units/bomber/bomber_lod1'), a = bomberPose({ unfold: 1 }).rail;
  const drone = json.nodes.find((n) => n.name === 'drone');
  let nose = 0;
  for (const p of json.meshes[drone.mesh].primitives) {
    const acc = json.accessors[p.attributes.POSITION], v = json.bufferViews[acc.bufferView], dv = new DataView(bin.buffer, bin.byteOffset);
    for (let k = 0; k < acc.count; k++) {
      const at = (v.byteOffset ?? 0) + (acc.byteOffset ?? 0) + k * (v.byteStride ?? 12);
      const x = DRONE_AT[0] - HINGE[0] + dv.getFloat32(at, true), y = DRONE_AT[1] - HINGE[1] + dv.getFloat32(at + 4, true);
      nose = Math.max(nose, HINGE[1] + x * Math.sin(a) + y * Math.cos(a));
    }
  }
  assert.ok(nose > top('bomber'), `the raised drone is the highest point: ${nose.toFixed(2)} m`);
  assert.ok(Math.abs(BAR_ABOVE.bomber - nose - clearance('heavy')) <= 0.06, `clearance ${(BAR_ABOVE.bomber - nose).toFixed(2)} m, Bison ${clearance('heavy').toFixed(2)} m`);
});
