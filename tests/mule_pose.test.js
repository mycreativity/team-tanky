// The Mule's pose (#241): src/render/mule_pose.js on its own, then on the real model in tank_view.js: the arms reach over the side and come back, the torch
// burns at its tip, the reel stops where the resting model stands, the upgrade's pieces are drawn only for an upgraded one, and the crane never meets an arm.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { BLEND_S, REEL_RADIUS, REEL_STEP, createMulePose, isUpgraded, jibRoom, muleInput, stepMule } from '../src/render/mule_pose.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { UNITS, matchModelNames } from '../src/render/model_files.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { createTankView } = await import('../src/render/tank_view.js');

const DT = 1 / 60;
const run = (p, input, seconds, moved = 0, heading = 0) => { for (let t = 0; t < seconds; t += DT) stepMule(p, input, heading, moved, DT); return p; };
const angles = (p) => [p.torch, p.gripper].flatMap((a) => [a.yaw, a.upper, a.fore]);

test('muleInput: the word, or the first job while it is worked at; anything else is rest', () => {
  assert.deepEqual(muleInput({}), { job: null, aim: null });
  assert.deepEqual(muleInput(undefined), { job: null, aim: null });
  assert.deepEqual(muleInput({ x: 0, z: 0, jobs: [{ type: 'build', state: 'go', x: 5, z: 0 }] }), { job: null, aim: null }, 'on its way: at rest');
  assert.deepEqual(muleInput({ x: 0, z: 0, jobs: [{ type: 'build', state: 'work', x: 0, z: 5 }] }), { job: 'build', aim: Math.PI / 2 });
  assert.equal(muleInput({ x: 0, z: 0, jobs: [{ type: 'build', state: 'lay', x: 0, z: 5 }] }).job, 'cable', 'a new building\'s cable on the way there');
  for (const type of ['continue', 'mend']) assert.equal(muleInput({ x: 0, z: 0, jobs: [{ type, state: 'work' }] }).job, 'build', type);
  assert.deepEqual(muleInput({ job: 'cable' }), { job: 'cable', aim: null });
  assert.deepEqual(muleInput({ job: 'build', jobAt: 1 }), { job: 'build', aim: 1 });
  assert.equal(muleInput({ job: 'dance' }).job, null);
  assert.equal(isUpgraded({}), false);
  assert.equal(isUpgraded({ level: 2 }), true);
  assert.equal(isUpgraded({ upgraded: true }), true, 'the sim\'s flag (#242)');
});

test('at rest nothing turns and nothing is stepped', () => {
  const p = createMulePose();
  run(p, muleInput({}), 2, 0.1);
  assert.equal(p.rest, true);
  assert.deepEqual(angles(p).map(Math.abs), [0, 0, 0, 0, 0, 0]);
  assert.equal(p.reel, 0, 'driving does not turn the reel');
});

test('building: both arms swing out over their own side, the torch burns in bursts, and they come back to rest without a jump', () => {
  const p = createMulePose(), build = { job: 'build', aim: null };
  let last = angles(p), step = 0, burn = 0, dark = 0;
  const walk = (input, seconds) => {
    for (let t = 0; t < seconds; t += DT) {
      stepMule(p, input, 0, 0, DT);
      const now = angles(p);
      step = Math.max(step, ...now.map((v, i) => Math.abs(v - last[i])));
      last = now;
      if (p.spark > 0.9) burn++; else if (p.spark === 0) dark++;
    }
  };
  walk(build, BLEND_S / 2);
  assert.equal(p.spark, 0, 'no sparks while the arms unfold');
  walk(build, 12);
  assert.ok(p.torch.yaw < -1 && p.gripper.yaw > 1, `${p.torch.yaw} ${p.gripper.yaw}`);
  assert.ok(burn > 200 && dark > 100, `${burn} steps burning, ${dark} dark`);
  walk({ job: null, aim: null }, BLEND_S + 0.1);
  assert.equal(p.rest, true);
  assert.ok(step < 0.06, `largest step ${step} rad in 1/60 s`);
});

test('a site to the left: the torch reaches out, the gripper stays over the bed; to the right the other way round; the heading counts', () => {
  for (const [aim, heading, out, bed] of [[-Math.PI / 2, 0, 'torch', 'gripper'], [Math.PI / 2, 0, 'gripper', 'torch'], [0, Math.PI / 2, 'torch', 'gripper']]) {
    const p = run(createMulePose(), { job: 'build', aim }, 4, 0, heading);
    assert.ok(Math.abs(p[out].yaw) > 1 && Math.abs(p[bed].yaw) < 0.5, `${out} out, ${bed} at the bed`);
  }
});

test('laying cable: the reel turns with the metres driven, then runs on to a sixth turn and stands as the model does', () => {
  const p = createMulePose();
  stepMule(p, { job: 'cable', aim: null }, 0, REEL_RADIUS, DT);
  assert.ok(Math.abs(p.reel - 1) < 1e-9);
  run(p, { job: 'cable', aim: null }, 3, 0);
  assert.ok(Math.abs(p.reel - 1) < 1e-9, 'it stands still when the truck does');
  assert.equal(p.rest, false);
  run(p, { job: null, aim: null }, REEL_STEP / 1.6 + 0.1, 0);
  assert.equal(p.rest, true);
  assert.equal(p.reel, 0);
});

// ---- on the real model
async function model(name) {
  const buf = readFileSync(new URL(`../assets/models/${name}.glb`, import.meta.url));
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, no));
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: o.name, geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
  return { parts };
}
const models = new Map(await Promise.all(matchModelNames(UNITS, 'salvage').map(async (n) => [n, await model(n)])));
function setup() {
  const level = fixtureLevel();
  level.height.data.fill(0); // flat ground: the truck stands level
  const stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} };
  const view = createTankView(stage, level, models, {});
  const x = level.minX + 80, z = level.minZ + 80;
  const unit = { id: 1, side: 0, kind: 'salvage', hp: 100, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 };
  const drawn = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible && !o.name.endsWith('caster'));
  const triangles = () => drawn().reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3, 0);
  return { view, unit, drawn, triangles };
}
/** Runs the view for `seconds` of the wall clock (performance.now stands in for it). */
function play(view, unit, seconds, each = () => {}) {
  const real = performance.now, t0 = real.call(performance);
  let t = 0;
  performance.now = () => t0 + t * 1000;
  try { for (; t < seconds; t += 1 / 30) { view.update([unit], 1); each(); } } finally { performance.now = real; }
}

test('in the view: three draws at rest, the arms and the reel on their own while it works, three again after', () => {
  const { view, unit, drawn, triangles } = setup();
  play(view, unit, 0.1);
  assert.equal(drawn().length, 3);
  const rest = triangles();
  assert.equal(view.animating, false);
  unit.job = 'build';
  let burnt = null;
  play(view, unit, 4, () => { if (view.welds.length && !burnt) burnt = { ...view.welds[0] }; });
  assert.equal(drawn().length, 10, 'hull, crane, jib, two arms of three, the reel');
  assert.equal(triangles(), rest, 'the same truck in pieces');
  assert.equal(view.animating, true);
  assert.ok(burnt, 'the torch burns');
  assert.ok(unit.z - burnt.z > 2.6 && unit.z - burnt.z < 4 && Math.abs(burnt.x - unit.x) < 2, `at its tip, out to the left: ${burnt.x - unit.x}, ${burnt.z - unit.z}`);
  assert.ok(burnt.y - burnt.floor > 0.5 && burnt.y - burnt.floor < 2.6, `${burnt.y - burnt.floor} m up`);
  unit.job = null;
  play(view, unit, 1.5);
  assert.equal(drawn().length, 3);
  assert.equal(view.welds.length, 0);
  assert.equal(view.animating, false);
  view.dispose();
});

test('the upgrade (#242): its pieces at every level, drawn only for an upgraded Mule, at no extra draw', () => {
  for (const [name, m] of models) assert.deepEqual(m.parts.filter((p) => p.name.startsWith('up_')).map((p) => p.name).sort(), ['up_beacon', 'up_gripper_fore', 'up_gripper_upper', 'up_mark', 'up_torch_fore', 'up_torch_upper'], name);
  const { view, unit, drawn, triangles } = setup();
  play(view, unit, 0.1);
  const plain = triangles(), ups = models.get(matchModelNames(UNITS, 'salvage').at(-1)).parts.filter((p) => p.name.startsWith('up_')).reduce((n, p) => n + p.geometry.index.count / 3, 0);
  unit.level = 2;
  play(view, unit, 0.1);
  assert.equal(drawn().length, 3);
  assert.equal(triangles(), plain + ups);
  view.dispose();
});

test('the crane swings round without meeting an arm, the cab or the second beacon, raised and with its jib down for the tow', () => {
  const near = models.get(matchModelNames(UNITS, 'salvage')[0]);
  const points = (p) => { const a = p.geometry.attributes.position, out = []; for (let i = 0; i < a.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(a, i).applyMatrix4(p.matrix)); return out; };
  const find = (n) => near.parts.find((p) => p.name === n);
  const ring = new THREE.Vector3().setFromMatrixPosition(find('turret').matrix), pin = new THREE.Vector3().setFromMatrixPosition(find('gun').matrix).sub(ring);
  const still = near.parts.filter((p) => /^(hull|arm_|up_(torch|gripper))/.test(p.name)).flatMap(points).filter((p) => p.y > ring.y + 0.5);
  const JIB = 0.35; // tank_view.js TOW_JIB; below: the jib's lower chord (salvage_jib.sculta), its thickness taken off
  let least = Infinity, where = null;
  for (let deg = 0; deg <= 180; deg += 2) for (const side of [1, -1]) {
    const off = side * deg * Math.PI / 180, droop = JIB * jibRoom(off), c = Math.cos(off), s = Math.sin(off);
    for (const p of still) {
      const dx = p.x - ring.x, dz = p.z - ring.z;
      const fwd = dx * c + dz * s, across = -dx * s + dz * c;
      if (Math.abs(across) > 0.36 || fwd - pin.x < 0.1 || fwd - pin.x > 2.6) continue;
      // the chord turned down by `droop` about the pin, at this distance
      const d = fwd - pin.x, slope = Math.tan(Math.atan(0.8755) - droop), y = ring.y + pin.y - 0.3 + (d - 0.05) * slope - 0.02;
      if (y - p.y < least) { least = y - p.y; where = `${deg * side} deg, ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)}`; }
    }
  }
  assert.ok(least > 0, `${least.toFixed(2)} m at ${where}`);
  // the counterweight's sweep: nothing of the hull or the arms inside it at its height
  const weight = points(find('turret')).filter((p) => p.x < ring.x - 0.5 && p.y > ring.y + 0.6); // without the slewing ring under it
  const r = Math.max(...weight.map((p) => Math.hypot(p.x - ring.x, p.z - ring.z))), lo = Math.min(...weight.map((p) => p.y));
  for (const p of [...still, ...points(find('reel'))]) if (p.y > lo) assert.ok(Math.hypot(p.x - ring.x, p.z - ring.z) > r, `${p.x} ${p.y} ${p.z}`);
});

test('towing is as it was: the crane node, the jib\'s pin and the hook stand where #152 had them', () => {
  const near = models.get(matchModelNames(UNITS, 'salvage')[0]);
  const at = (n) => new THREE.Vector3().setFromMatrixPosition(near.parts.find((p) => p.name === n).matrix).toArray().map((v) => Math.round(v * 1000) / 1000 + 0);
  assert.deepEqual(at('turret'), [-1.25, 1.3, 0]);
  assert.deepEqual(at('gun'), [-0.95, 1.85, 0]);
  assert.equal(jibRoom(Math.PI), 1);
  assert.equal(jibRoom(0), 0);
});
