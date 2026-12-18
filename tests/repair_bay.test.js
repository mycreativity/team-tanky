// The repair bay's model (#242; tools/blender/kit/repair_bay.py) as the rules task will load it: three levels inside their limits with the same nodes at
// the same places, the arms' joints where repair_arms.js has them, on its footprint, the lane clear for a unit, and the flag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { BUILDINGS, buyPicture, modelName } from '../src/render/model_files.js';
import { ARM_SIDE, ARM_X, FORE, REST_IN, REST_OUT, SHOULDER, UPPER } from '../src/render/repair_arms.js';
import { nodeTriangles, readGlb } from './helpers/glb.js';

const LIMITS = [16000, 6000, 2500, 900];
const name = (lod) => modelName(BUILDINGS, 'repair_bay', lod);
const ARMS = Object.keys(ARM_X);
const NODES = ['base', 'flag', 'lights', ...ARMS.flatMap((a) => [`arm_${a}`, `arm_${a}_upper`, `arm_${a}_fore`])].sort();

/** {node: [x, y, z] in the building's frame}: no node is turned at rest. */
function places(lod) {
  const { nodes } = readGlb(name(lod)).json, parent = new Map();
  nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const at = (i) => (nodes[i].translation ?? [0, 0, 0]).map((v, k) => v + (parent.has(i) ? at(parent.get(i))[k] : 0));
  return Object.fromEntries(nodes.map((n, i) => [n.name, at(i)]));
}
const meshes = (lod) => Object.keys(places(lod));
const points = (lod, keep) => { const at = places(lod); return meshes(lod).filter(keep).flatMap((n) => nodeTriangles(name(lod), n).flatMap((t) => t.p.map((p) => p.map((v, k) => v + at[n][k])))); };
const near = (a, b, what) => a.forEach((v, k) => assert.ok(Math.abs(v - b[k]) < 2e-3, `${what}: ${a} against ${b}`));

for (const lod of [0, 1, 2, 3]) {
  test(`lod${lod}: inside its triangles, its nodes, the joints where repair_arms.js has them`, () => {
    const tris = meshes(lod).reduce((s, n) => s + nodeTriangles(name(lod), n).length, 0), at = places(lod);
    assert.ok(tris <= LIMITS[lod] && tris > LIMITS[lod] * 0.5, `${tris} of ${LIMITS[lod]}`);
    assert.deepEqual(meshes(lod).sort(), NODES);
    for (const a of ARMS) {
      const s = ARM_SIDE[a], out = SHOULDER[0] + UPPER * Math.sin(REST_OUT), h = SHOULDER[1] - UPPER * Math.cos(REST_OUT);
      near(at[`arm_${a}`], [ARM_X[a], SHOULDER[1], s * SHOULDER[0]], a);
      near(at[`arm_${a}_fore`], [ARM_X[a], h, s * out], `${a} elbow`);
      const tip = points(lod, (n) => n === `arm_${a}_fore`).reduce((m, p) => (p[1] < m[1] ? p : m));
      assert.ok(Math.hypot(tip[1] - (h - FORE * Math.cos(REST_IN)), Math.abs(tip[2]) - (out - FORE * Math.sin(REST_IN))) < 0.09, `${a}: the torch's tip ${tip}`);
    }
  });

  test(`lod${lod}: on its footprint; nothing stands in the lane up to 4.6 m; the player's colour on the beams and the flag`, () => {
    for (const p of points(lod, (n) => n !== 'flag')) {
      assert.ok(Math.abs(p[0]) < 6.05 && Math.abs(p[2]) < 5.3 && (p[1] < 5.9 || Math.hypot(p[0] + 4.6, p[2] + 3.85) < 0.2), `${p}`); // the flag's pole is the only thing higher
      assert.ok(Math.abs(p[2]) > 2.3 || p[1] < 0.4 || p[1] > 4.6, `${p} in the lane`);
    }
    for (const n of ['base', 'flag']) assert.ok(nodeTriangles(name(lod), n).some((t) => t.part === 6), n);
  });
}

test('the buy picture', () => assert.ok(existsSync(new URL(`../${buyPicture(BUILDINGS, 'repair_bay')}`, import.meta.url))));
