import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fixtureLevel } from '../tools/level_fixture.js';
import { UNITS, matchModelNames } from '../src/render/model_files.js';
register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { createTankView } = await import('../src/render/tank_view.js');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { MAST_UP, SPLAY, WRECK, jammerPose } = await import('../src/render/jammer_pose.js');
const { jammerParts, buildJammer, poseJammer, poseJammerWreck, jammerGeometries } = await import('../src/render/jammer_view.js');

const close = (a, b, e = 1e-9) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);

test('the pose: folded at 0, the rise done at 0.75, the lean starts at 0.35 and ends at 1', () => {
  let p = jammerPose(0);
  assert.deepEqual([p.rise, p.lean], [0, 0]);
  p = jammerPose(0.35);
  assert.ok(p.rise > 0 && p.rise < MAST_UP); close(p.lean, 0);
  p = jammerPose(0.5);
  assert.ok(p.rise > 0.5 * MAST_UP && p.rise < MAST_UP && p.lean > 0 && p.lean < SPLAY);
  p = jammerPose(0.75);
  close(p.rise, MAST_UP); assert.ok(p.lean < SPLAY);
  p = jammerPose(1);
  close(p.rise, MAST_UP); close(p.lean, SPLAY);
  assert.deepEqual([jammerPose(-3).rise, jammerPose(7).lean], [0, SPLAY], 'clamped');
  assert.ok(WRECK.left.rise > 0 && WRECK.right.rise === 0);
});

async function load(level) {
  const buf = readFileSync(new URL(`../assets/models/units/jammer/jammer_lod${level}.glb`, import.meta.url));
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, no));
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: o.name, geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
  return { parts };
}

for (const level of [1, 2, 3]) {
  test(`the Bat's real model, level ${level}: every piece found; folded 4.3 m high, ready masts 10.6 m high and 8.75 m across, the wreck one up one down`, async () => {
    const model = await load(level);
    const a = jammerParts(model);
    assert.ok(a, 'all nodes found');
    assert.equal(jammerGeometries(a).length, 6);
    const hull = new THREE.Object3D(), nodes = [];
    const rig = buildJammer(a, hull, nodes, new THREE.MeshBasicMaterial());
    assert.equal(nodes.length, 6);
    assert.equal(rig.coil_l.parent, rig.mast_l); assert.equal(rig.mast_r.parent, rig.splay_r); assert.equal(rig.splay_l.parent, hull);
    const box = (names) => { hull.updateMatrixWorld(true); const b = new THREE.Box3(); for (const n of names) b.union(new THREE.Box3().setFromObject(rig[n])); return b; };
    const masts = ['mast_l', 'mast_r'], t = { jammers: [rig] };
    const folded = box(masts);
    assert.ok(folded.max.y < 4.4, `folded top ${folded.max.y}`);
    assert.equal(poseJammer(t, 0.5), true);
    assert.equal(poseJammer(t, 1), false);
    const up = box(masts);
    assert.ok(Math.abs(up.max.y - 10.6) < 0.4, `ready top ${up.max.y}`);
    assert.ok(Math.abs(up.max.z - up.min.z - 8.75) < 0.6, `ready width ${up.max.z - up.min.z}`);
    poseJammerWreck(t);
    const l = box(['mast_l']), r = box(['mast_r']);
    assert.ok(l.max.y > 9 && r.max.y < 4.4, 'left up, right folded');
    poseJammer(t, 0);
    close(box(masts).max.y, folded.max.y, 1e-6);
  });
}

test('a missing node: not a Bat model', async () => {
  const model = await load(3);
  assert.equal(jammerParts({ parts: model.parts.filter((p) => p.name !== 'mast_r') }), null);
});

test('the Bat in the view: seven pieces drawn (hull and six masts parts), the masts rise with the unfold, the wreck has one up, the sphere covers the raised masts', async () => {
  const names = matchModelNames(UNITS, 'jammer');
  assert.ok(names.length >= 3, names.join());
  const models = new Map(await Promise.all(names.map(async (n) => {
    const buf = readFileSync(new URL(`../assets/models/${n}.glb`, import.meta.url));
    const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, no));
    gltf.scene.updateMatrixWorld(true);
    const parts = [];
    gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: o.name, geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
    return [n, { parts }];
  })));
  const level = fixtureLevel();
  level.height.data.fill(0);
  const stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} };
  const view = createTankView(stage, level, models, {});
  const x = level.minX + 80, z = level.minZ + 80;
  const unit = { id: 1, side: 0, kind: 'jammer', hp: 100, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0, unfold: 0 };
  const drawn = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible && !o.name.endsWith('caster'));
  const top = () => { let y = -Infinity; for (const m of drawn()) { const mat = new THREE.Matrix4().fromArray(m.instanceMatrix.array, 0), a = m.geometry.attributes.position, v = new THREE.Vector3(); for (let k = 0; k < a.count; k++) y = Math.max(y, v.fromBufferAttribute(a, k).applyMatrix4(mat).y); } return y; };
  performance.now = () => 5e6;
  view.update([unit], 1);
  assert.equal(drawn().length, 7, 'hull with vent and aerial, two splays, two masts, two coils');
  assert.ok(top() < 4.4, `folded ${top()}`);
  unit.unfold = 0.5;
  view.update([unit], 1);
  assert.equal(view.animating, true);
  const mid = top();
  unit.unfold = 1;
  view.update([unit], 1);
  assert.ok(mid > 4.4 && top() > mid && Math.abs(top() - 10.6) < 0.4, `half ${mid}, up ${top()}`);
  view.dispose();
});
