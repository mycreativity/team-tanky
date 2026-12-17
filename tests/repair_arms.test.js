import test from 'node:test';
import assert from 'node:assert/strict';
import { ARM_SIDE, ARM_X, DRIFT, FORE, REACH_X, REST_IN, REST_OUT, SHOULDER, UPPER, WORK, armPose } from '../src/render/repair_arms.js';

const HULLS = { bison: { half: 1.85, low: 0.9, top: 2.3, long: 3.6 }, buggy: { half: 1.0, low: 0.6, top: 1.5, long: 1.8 } };
const NAMES = Object.keys(ARM_X);

/** Where the torch's tip and the elbow are, from the joints as the renderer turns them: about x, the nodes nested, drawn at rest. */
function chain(name, p) {
  const side = ARM_SIDE[name], a = -side * p.upper + REST_OUT, b = a - side * p.fore - REST_IN - REST_OUT; // leans away from the lane
  const ew = SHOULDER[0] + UPPER * Math.sin(a), eh = SHOULDER[1] - UPPER * Math.cos(a);
  return { elbow: [ew, eh], tip: [ew + FORE * Math.sin(b), eh - FORE * Math.cos(b)] };
}

test('at rest nothing is turned and the torch hangs clear of the lane', () => {
  for (const n of NAMES) {
    const p = armPose(n, 12.3, 0, HULLS.bison);
    assert.ok(Math.abs(p.x) + Math.abs(p.upper) + Math.abs(p.fore) < 1e-9 && p.spark === 0);
    assert.ok(chain(n, p).tip[0] > 2.7);
  }
});

test('at work the torch is where the pose says, beside the hull and never in it, and the elbow stays outside the lane and above the deck', () => {
  for (const hull of Object.values(HULLS)) for (const n of NAMES) for (let t = 0; t < 60; t += 0.07) {
    const p = armPose(n, t, 1, hull), { tip, elbow } = chain(n, p);
    assert.ok(Math.abs(tip[0] - Math.abs(p.tip[2])) < 1e-6 && Math.abs(tip[1] - p.tip[1]) < 1e-6, `${n} ${t}`);
    assert.ok(tip[0] >= hull.half + WORK.clear - 1e-6 && tip[1] >= hull.low && tip[1] <= hull.top);
    assert.ok(elbow[0] > hull.half + 1.1 && elbow[0] < 4.9 && elbow[1] > 1.6, `${n} ${t} elbow ${elbow}`);
    assert.ok(Math.abs(p.x) <= REACH_X + DRIFT + 1e-9);
  }
});

test('two arms on one rail never meet; the arms start from rest without a jump', () => {
  for (let t = 0; t < 60; t += 0.07) assert.ok(armPose('lf', t, 1, HULLS.bison).tip[0] - armPose('lr', t, 1, HULLS.bison).tip[0] > 1.2);
  for (const n of NAMES) for (let k = 0; k < 1; k += 0.02) {
    const a = armPose(n, 3 + k, k, HULLS.bison), b = armPose(n, 3.02 + k, k + 0.02, HULLS.bison);
    assert.ok(Math.abs(a.upper - b.upper) < 0.12 && Math.abs(a.fore - b.fore) < 0.2);
  }
});

test('sparks only at a seam, and never without power', () => {
  let burns = 0, rests = 0;
  for (let t = 0; t < 30; t += 0.05) { if (armPose('lf', t, 1, HULLS.bison).spark) burns++; else rests++; assert.equal(armPose('lf', t, 1, HULLS.bison, false).spark, 0); assert.equal(armPose('lf', t, 0.5, HULLS.bison).spark, 0); }
  assert.ok(burns > 300 && rests > 100);
});
