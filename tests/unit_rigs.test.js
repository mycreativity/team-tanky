// The Heron's and the Rhino's moving parts in the match (#179, #180; src/render/unit_rigs.js): the state each takes from what the page sees, then
// on the real models in tank_view.js: every part drawn, the spade in the ground and the gun up when a Heron stands and fires, the ram down when
// a Rhino shoots at a building and raised in the pines, its cylinders still on the ram's pins, and the view busy only while something moves.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';
import { UNITS, matchModelNames } from '../src/render/model_files.js';
import { RAM, LIFT } from '../src/render/breaker_pose.js';
import { STRUCTURE_ID } from '../src/sim/structures.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { hqMatch, hqOf } from './helpers/hq.js';
import { createTank } from '../src/sim/drive.js';
import { encodeSnap, decodeSnap } from '../src/net/protocol.js';
import { createSnapshotBuffer } from '../src/net/interp.js';

register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
const { createTankView } = await import('../src/render/tank_view.js');
const { ENGAGED, STILL, READY_TIME, SPADE_TIME, createRigState, rigShot, rigFelled, stepRig } = await import('../src/render/unit_rigs.js');

const DT = 1 / 60;
const run = (s, kind, u, seconds, speed = 0, now = { t: 0 }) => { for (let t = 0; t < seconds; t += DT) { now.t += DT; stepRig(s, kind, u, speed, 0, DT, now.t); } return s; };
const shot = (to, target = 7) => ({ type: 'shot', id: 1, x: 0, y: 2.4, z: 0, to, arc: 0.25 * Math.hypot(to.x, to.z), target });

test('Heron: driving it stays locked; engaged it gets ready, the spade drops only once it stands; it locks again after ENGAGED s', () => {
  const s = createRigState(), now = { t: 0 }, u = {};
  run(s, 'howitzer', u, 3, 5, now);
  assert.equal(s.ready, 0); assert.equal(s.spade, 0);
  rigShot(s, shot({ x: 80, y: 0, z: 0 }), now.t);
  run(s, 'howitzer', u, READY_TIME + 0.1, 5, now);
  assert.equal(s.ready, 1, 'firing while driving: gun out of its lock');
  assert.equal(s.spade, 0, 'but the spade stays up while it drives');
  run(s, 'howitzer', u, STILL + SPADE_TIME + 0.1, 0, now);
  assert.equal(s.spade, 1, 'standing: the spade is down');
  assert.ok(s.gun > 0.3, `the gun at the shot's elevation: ${s.gun}`);
  run(s, 'howitzer', u, ENGAGED + READY_TIME, 0, now);
  assert.equal(s.ready, 0); assert.equal(s.spade, 0); assert.equal(s.gun, 0);
  assert.equal(stepRig(s, 'howitzer', u, 0, 0, DT, now.t + DT), false, 'at rest nothing moves');
  run(s, 'howitzer', { target: 9 }, READY_TIME + 0.1, 0, now);
  assert.equal(s.ready, 1, 'a target (offline) readies it before the first shot');
});

test('Heron: a first shot from the travel lock (an enemy online: no target, only its shot event) still recoils', () => {
  const s = createRigState(), now = { t: 0 }, u = {};
  run(s, 'howitzer', u, 1, 0, now);
  rigShot(s, shot({ x: 80, y: 0, z: 0 }), now.t);
  run(s, 'howitzer', u, 0.1, 0, now);
  assert.ok(s.ready < 1, 'not ready yet');
  assert.ok(s.pose.barrel.dx < -0.3, `the barrel slides back: ${s.pose.barrel.dx}`);
  run(s, 'howitzer', u, 2, 0, now);
  assert.ok(Math.abs(s.pose.barrel.dx) < 1e-9, 'and comes forward again');
});

test('Rhino: the ram goes down for a building, up for the pines, back as it drives; only its own pine counts', () => {
  const s = createRigState(), now = { t: 0 }, u = {};
  run(s, 'breaker', { target: STRUCTURE_ID + 3 }, 1, 2, now);
  assert.equal(s.ram, RAM.down, 'a building as its target (offline: the sim says so)');
  run(s, 'breaker', u, 2, 2, now);
  assert.equal(s.ram, RAM.drive);
  rigFelled(s, 0, 0, 0, -8, 0, now.t);
  run(s, 'breaker', u, 0.5, 2, now);
  assert.equal(s.ram, RAM.drive, 'a pine behind it is not its own');
  rigFelled(s, 0, 0, 0, 5, 0.5, now.t);
  run(s, 'breaker', u, 1.4, 2, now);
  assert.equal(s.ram, RAM.raised, 'a pine in front of it raises the ram');
  run(s, 'breaker', u, 3, 2, now);
  rigShot(s, shot({ x: 15, y: 2, z: 0 }, STRUCTURE_ID + 3), now.t);
  run(s, 'breaker', u, 1.5, 0, now);
  assert.equal(s.ram, RAM.down, 'shooting at a building: ram down');
  run(s, 'breaker', u, 2, 2, now);
  assert.equal(s.ram, RAM.drive, 'driving off lifts it, the hold of the shot ends');
});

// ---- on the real models
async function model(name) {
  const buf = readFileSync(new URL(`../assets/models/${name}.glb`, import.meta.url));
  const gltf = await new Promise((ok, no) => new GLTFLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), '', ok, no));
  gltf.scene.updateMatrixWorld(true);
  const parts = [];
  gltf.scene.traverse((o) => { if (o.isMesh) parts.push({ name: o.name, geometry: o.geometry, matrix: o.matrixWorld.clone() }); });
  return { parts };
}
const models = new Map(await Promise.all(['howitzer', 'breaker', 'artillery', 'raider'].flatMap((k) => matchModelNames(UNITS, k)).map(async (n) => [n, await model(n)])));

function setup(kind) {
  const level = fixtureLevel();
  level.height.data.fill(0); // flat ground at y 0
  const stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {} };
  const view = createTankView(stage, level, models, {});
  const x = level.minX + 80, z = level.minZ + 80;
  const unit = { id: 1, side: 0, kind, hp: 100, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0 };
  const drawn = () => view.group.children.filter((o) => o.isInstancedMesh && o.visible && !o.name.endsWith('caster'));
  /** The world points of part `i` (partGeometries' order: hull, turret, gun, barrel, then the pieces) of the one tank drawn. */
  const points = (i) => {
    const m = drawn().find((o) => o.name.endsWith(` ${i}`));
    const mat = new THREE.Matrix4().fromArray(m.instanceMatrix.array, 0), a = m.geometry.attributes.position, out = [];
    for (let k = 0; k < a.count; k++) out.push(new THREE.Vector3().fromBufferAttribute(a, k).applyMatrix4(mat));
    return out;
  };
  const matrix = (i) => new THREE.Matrix4().fromArray(drawn().find((o) => o.name.endsWith(` ${i}`)).instanceMatrix.array, 0);
  return { view, unit, drawn, points, matrix };
}
const clock = { t: 1000 }; // s: one wall clock over every play, so it never runs back
/** Runs the view for `seconds` of the wall clock (performance.now stands in for it; left there, so `animating` reads the same clock). */
function play(view, unit, seconds, events = []) {
  performance.now = () => clock.t * 1000;
  view.update([unit], 1);
  if (events.length) view.onHits(events);
  for (let t = 0; t < seconds; t += DT) { clock.t += DT; view.update([unit], 1); }
}
const minY = (ps) => Math.min(...ps.map((p) => p.y)), maxY = (ps) => Math.max(...ps.map((p) => p.y));

test('Heron in the view: six parts drawn; standing and firing the spade digs in, the lock folds down, the gun rises; driving off it locks again', () => {
  const { view, unit, drawn, points } = setup('howitzer');
  play(view, unit, 0.1);
  assert.equal(drawn().length, 6, 'hull, turret, gun, barrel, travel lock, spade');
  const spade0 = minY(points(5)), barrel0 = maxY(points(3)), lock0 = maxY(points(4));
  assert.ok(spade0 > 0.2, `driving: the spade clears the ground (${spade0.toFixed(2)} m)`);
  assert.equal(view.animating, false);
  const e = { type: 'shot', id: 1, shell: 5, x: unit.x + 6.8, y: 2.4, z: unit.z, to: { x: unit.x + 80, y: 0, z: unit.z }, arc: 20, target: 2 };
  play(view, unit, 0.5, [e]);
  assert.equal(view.animating, true, 'it is busy while it deploys');
  play(view, unit, READY_TIME + SPADE_TIME + 0.5);
  assert.ok(minY(points(5)) < 0.1, `the spade is down in the ground: ${minY(points(5)).toFixed(2)} m`);
  assert.ok(maxY(points(3)) > barrel0 + 3, `the gun is up: barrel top ${maxY(points(3)).toFixed(2)} from ${barrel0.toFixed(2)} m`);
  assert.ok(maxY(points(4)) < lock0 - 0.5, `the travel lock folded down: ${maxY(points(4)).toFixed(2)} from ${lock0.toFixed(2)} m`);
  play(view, unit, ENGAGED + READY_TIME);
  assert.ok(Math.abs(maxY(points(3)) - barrel0) < 1e-3 && Math.abs(minY(points(5)) - spade0) < 1e-3, 'locked again as it drove');
  assert.equal(view.animating, false);
  view.dispose();
});

test('Rhino in the view: six parts drawn; the ram lower when it pushes, higher in the pines, its cylinders always on the ram\'s pins', () => {
  const { view, unit, drawn, points, matrix } = setup('breaker');
  play(view, unit, 0.1);
  assert.equal(drawn().length, 6, 'hull, turret, gun, barrel, ram, cylinders');
  const pinOk = () => {
    const end = new THREE.Vector3(LIFT.length, 0, 0).applyMatrix4(matrix(5)); // the cylinder's far end
    const pin = new THREE.Vector3(LIFT.pin[0] - LIFT.pivot[0], LIFT.pin[1] - LIFT.pivot[1], 0).applyMatrix4(matrix(4)); // the ram's pin
    return end.distanceTo(pin);
  };
  const edge0 = minY(points(4));
  assert.ok(pinOk() < 0.02, `driving: on the pin (${pinOk().toFixed(3)} m)`);
  unit.target = STRUCTURE_ID + 3;
  play(view, unit, 1);
  assert.ok(minY(points(4)) < edge0 - 0.2, `at a building: the ram edge lower (${minY(points(4)).toFixed(2)} from ${edge0.toFixed(2)} m)`);
  assert.ok(pinOk() < 0.02, `down: on the pin (${pinOk().toFixed(3)} m)`);
  unit.target = null;
  play(view, unit, 0.05, [{ type: 'felled', id: 3, x: unit.x + 6, z: unit.z, dx: 1, dz: 0, t: 0 }]);
  play(view, unit, 1.4);
  assert.ok(minY(points(4)) > edge0 + 0.2, `in the pines: the ram edge higher (${minY(points(4)).toFixed(2)} m)`);
  assert.ok(pinOk() < 0.02, `raised: on the pin (${pinOk().toFixed(3)} m)`);
  play(view, unit, 3);
  assert.equal(view.animating, false);
  view.dispose();
});

test('a destroyed Scorpion and Fox (#429) throw their launcher too: it is a mesh of its own, and the pieces of a wreck come from the turret', () => {
  for (const kind of ['artillery', 'raider']) {
    const { view } = setup(kind), of = (name) => models.get(`units/${kind}/${kind}_lod1`).parts.find((p) => p.name === name).geometry;
    const count = (g) => (g.index ?? g.getAttribute('position')).count;
    assert.equal(count(view.wreckParts(kind).top), count(of('turret')) + count(of('gun')), kind);
    view.dispose();
  }
});

// #429: the pictures of the finished Fox showed no red tips. It was the picture tool (it held every unit in a reload), but nothing would have failed had the game lost them.
/** The Fox as the view draws it at `level` (0 near, 1 medium, 2 far): the rockets left that reach the shader, and per rocket in the model its colour. */
function foxDrawn(u, level) {
  const map = fixtureLevel(), hooks = [];
  map.height.data.fill(0);
  const stage = { shadows: 'off', addMover: () => () => {}, invalidateShadow() {}, staticCaster() {}, onRender(fn) { hooks.push(fn); return () => {}; } };
  const view = createTankView(stage, map, models, {}), x = map.minX + 80, z = map.minZ + 80;
  view.setLod3Distances(...[[1e6, 2e6], [0.001, 1e6], [0.001, 0.002]][level]);
  const camera = new THREE.PerspectiveCamera(50, 1.5, 0.5, 2000);
  camera.position.set(x + 20, 60, z); camera.lookAt(x, 0, z); camera.updateMatrixWorld();
  view.update([{ hp: 60, x, z, prevX: x, prevZ: z, heading: 0, prevHeading: 0, turret: 0, prevTurret: 0, ...u }], 1);
  for (const fn of hooks) fn(camera);
  let left = null; const tips = new Map();
  for (const m of view.group.children.filter((o) => o.isInstancedMesh && o.visible && o.count > 0 && !o.name.endsWith('caster'))) {
    const { _part: part, color, aTankPlate } = m.geometry.attributes;
    for (let i = 0; part && color && i < part.count; i++) if (part.getX(i) > 10.5) {
      left = aTankPlate.getW(0);
      const k = Math.round(part.getX(i)) - 10, c = [color.getX(i), color.getY(i), color.getZ(i)];
      if (!tips.has(k) || c[0] - c[1] > tips.get(k)[0] - tips.get(k)[1]) tips.set(k, c); // its reddest corner
    }
  }
  view.dispose();
  return { left, tips };
}

test('a Fox just built is drawn with its six red rockets, own and enemy, in the sandbox and online, near, medium and far; empty after a burst (#429)', () => {
  const ground = fixtureLevel(), match = hqMatch(ground, buildNavGrid(ground), { mode: 'sandbox', seed: 5, scrap: false });
  for (const side of [0, 1]) { const hq = hqOf(match, side); hq.x = 100; hq.z = 104 - 8 * side; } // near, so that each side sees it
  const online = (viewer) => (t) => { // over the wire and through the page's buffer
    const buf = createSnapshotBuffer({ delay: 0.1 }), tank = decodeSnap(JSON.parse(JSON.stringify(encodeSnap(Object.assign(match, { tanks: [t] }), [], 0, viewer)))).tanks[0];
    buf.push({ t: 1, tanks: [tank] }, 1); buf.push({ t: 1.1, tanks: [tank] }, 1.1);
    return { ...buf.sample(1.15)[0] };
  };
  for (const side of [0, 1]) {
    const built = createTank({ id: 7, side, kind: 'raider', x: 100, z: 100 }), place = ({ x, z, prevX, prevZ, heading, prevHeading, turret, prevTurret, ...u }) => u;
    for (const level of [0, 1, 2]) for (const [where, of] of [['sandbox', (t) => t], ['online, own', online(side)], ['online, enemy', online(1 - side)]]) {
      const what = `side ${side}, ${where}, level ${level}`, { left, tips } = foxDrawn(place(of(built)), level);
      assert.equal(left, 6, `${what}: just built`);
      assert.deepEqual([...tips.keys()].sort(), [1, 2, 3, 4, 5, 6], what);
      for (const [k, [r, g, b]] of tips) assert.ok(r > 3 * g && r > 3 * b, `${what}: rocket ${k} is red, not ${[r, g, b].map((v) => v.toFixed(2))}`);
      assert.equal(foxDrawn(place(of({ ...built, reload: 9 })), level).left, 0, `${what}: after its burst`);
      assert.equal(foxDrawn(place(of({ ...built, reload: 0 })), level).left, 6, `${what}: after its reload`);
    }
  }
  assert.equal(foxDrawn({ id: 7, side: 0, kind: 'raider' }, 0).left, 6, 'nothing known about it: loaded');
  const buf = createSnapshotBuffer({ delay: 0.1 }), bare = { id: 7, side: 1, kind: 'raider', x: 0, z: 0, heading: 0, turret: 0, hp: 60, mud: 0 };
  buf.push({ t: 1, tanks: [bare] }, 1); buf.push({ t: 1.1, tanks: [bare] }, 1.1);
  assert.equal(buf.sample(1.15)[0].aboard, 6, 'a snapshot without a count: loaded');
});
