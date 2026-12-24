// Issue #375: the Condor's pose (src/render/bomber_pose.js), its twin numbers in tools/blender/kit/bomber.py, the nodes of its models and its view.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import { DRONE_AT, FOOT, HINGE, OPEN, REACH, bomberPose, emptyPose } from '../src/render/bomber_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';
import { RAIL_AT } from '../src/sim/bomber.js';
import { RULES } from '../src/sim/rules.js';
register('./helpers/three_loader.mjs', import.meta.url);
const THREE = await import('three');
const { BOMBER_DIVE, BOMBER_DRONE_MODEL, PROP, SHADOW, bomberDroneMatrix, shadowOf } = await import('../src/render/bomber_drone_view.js');
const { DRONE_MODEL, createDroneView } = await import('../src/render/drone_view.js');
const { bomberGeometries, bomberParts, buildBomber, poseBomber } = await import('../src/render/bomber_view.js');

const kit = readFileSync(new URL('../tools/blender/kit/bomber.py', import.meta.url), 'utf8');
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const tuple = (name) => kit.match(new RegExp(`^${name} = \\(([^)]*)\\)`, 'm'))[1].split(',').map(Number);
const RODS = 0.9, BARREL = 0.8; // m: tools/sculta/units/bomber/*/bomber_ram_rod, bomber_ram_cylinder

test('the kit has the same numbers', () => {
  near(Number(kit.match(/^OPEN = math\.radians\((\d+)\)/m)[1]), (OPEN * 180) / Math.PI, 'OPEN', 1e-6);
  for (const [name, own] of [['HINGE', HINGE], ['FOOT', FOOT], ['DRONE_AT', DRONE_AT]]) { const [x, y, z] = tuple(name); assert.deepEqual([x, z], [...own], name); assert.equal(y, 0); }
  assert.equal(Number(kit.match(/^REACH = ([\d.]+)/m)[1]), REACH);
  assert.deepEqual(tuple('PROP'), [PROP.x, PROP.radius]);
});

test('flat, half-way and up: the rail turns 0 to 30 degrees, eased, never past it and without a jump', () => {
  near(bomberPose({ unfold: 0 }).rail, 0, 'flat'); near(bomberPose({ unfold: 0 }).ram, 0, 'the rams lie flat');
  near(bomberPose({ unfold: 0.5 }).rail, OPEN / 2, 'half-way');
  near(bomberPose({ unfold: 1 }).rail, OPEN, 'up'); near(bomberPose({ unfold: 7 }).rail, OPEN, 'clamped'); near(bomberPose({ unfold: NaN }).rail, 0, 'no number: flat');
  let last = bomberPose({ unfold: 0 }, emptyPose());
  for (let i = 1; i <= 100; i++) {
    const p = bomberPose({ unfold: i / 100 }, emptyPose());
    assert.ok(p.rail >= last.rail && p.rail - last.rail < 0.01 && p.ram >= last.ram && p.ram - last.ram < 0.04 && p.length >= last.length, `no jump at ${i}`);
    last = p;
  }
});

test('the rams stay on the cross beam and in their cylinders over the whole way', () => {
  for (let i = 0; i <= 60; i++) {
    const p = bomberPose({ unfold: i / 60 });
    near(FOOT[0] + p.length * Math.cos(p.ram), HINGE[0] + REACH * Math.cos(p.rail), 'head x'); near(FOOT[1] + p.length * Math.sin(p.ram), HINGE[1] + REACH * Math.sin(p.rail), 'head y');
    const tail = p.length - RODS; // where the rod ends inside, from the foot
    assert.ok(tail >= 0 && BARREL - tail >= BARREL / 3, `${((p.rail * 180) / Math.PI).toFixed(1)} degrees: ${(BARREL - tail).toFixed(2)} m of the rod in the cylinder`);
  }
});

test('loaded or empty: aboard 1, 0 and undefined (loaded)', () => {
  assert.deepEqual([1, 0, undefined].map((aboard) => bomberPose({ aboard }).drone), [true, false, true]);
});

const read = (name) => {
  const buf = readFileSync(new URL(`../assets/models/${name}.glb`, import.meta.url));
  return JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8'));
};
const LEVELS = [[0, 13000, 3000], [1, 4000, 800], [2, 1600, 350], [3, 700, 150]];
const trisOf = (js, n) => js.meshes[js.nodes.find((k) => k.name === n).mesh].primitives.reduce((s, p) => s + js.accessors[p.indices].count / 3, 0);

test('every match level and the hub model: the same nodes on the same pivots, the truck and the drone each within its own limit', () => {
  for (const [lod, truck, drone] of LEVELS) {
    const js = read(modelName(UNITS, 'bomber', lod)), node = (n) => js.nodes.find((k) => k.name === n), kids = (n) => (node(n).children ?? []).map((i) => js.nodes[i].name).sort();
    assert.deepEqual(kids('hull'), ['rail', 'ram_cylinder', 'ram_rod']); assert.deepEqual(kids('rail'), ['drone']);
    const at = (n, want) => node(n).translation.forEach((v, k) => near(v, want[k], `lod${lod} ${n}`, 1e-4));
    at('rail', [...HINGE, 0]); at('ram_cylinder', [...FOOT, 0]); at('ram_rod', [HINGE[0] + REACH, HINGE[1], 0]); at('drone', [DRONE_AT[0] - HINGE[0], DRONE_AT[1] - HINGE[1], 0]);
    const t = ['hull', 'rail', 'ram_cylinder', 'ram_rod'].reduce((s, n) => s + trisOf(js, n), 0);
    assert.ok(t <= truck && trisOf(js, 'drone') <= drone, `lod${lod}: truck ${t}, drone ${trisOf(js, 'drone')}`);
  }
  const fly = read(BOMBER_DRONE_MODEL);
  assert.deepEqual(fly.nodes.map((n) => n.name), ['drone']);
  assert.ok(trisOf(fly, 'drone') <= 800);
  const a = fly.meshes[0].primitives[0].attributes;
  for (const n of ['TEXCOORD_0', 'TEXCOORD_1', '_PART', 'COLOR_0']) assert.ok(n in a, `the flying drone has ${n}, as the truck's material wants`);
});

test('the pieces in the view: the drone rides on the rail and is switched off once it has left', () => {
  const at = { hull: [0, 0, 0], rail: [...HINGE, 0], drone: [...DRONE_AT, 0], ram_cylinder: [...FOOT, 0], ram_rod: [HINGE[0] + REACH, HINGE[1], 0] };
  const model = { parts: Object.entries(at).map(([name, p]) => ({ name, geometry: new THREE.BufferGeometry(), matrix: new THREE.Matrix4().makeTranslation(...p) })) };
  assert.equal(bomberParts({ parts: model.parts.filter((p) => p.name !== 'ram_rod') }), null, 'a missing node: not a Condor model');
  const parts = bomberParts(model), hull = new THREE.Object3D(), nodes = [], rig = buildBomber(parts, hull, nodes, new THREE.MeshBasicMaterial());
  assert.equal(bomberGeometries(parts).length, nodes.length);
  const world = (o) => { hull.updateMatrixWorld(true); return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); };
  const t = { bombers: [rig] };
  assert.equal(poseBomber(t, 0, 1), false);
  assert.ok(world(rig.drone).distanceTo(new THREE.Vector3(...at.drone)) < 1e-9, 'flat: where the model has it');
  assert.equal(poseBomber(t, 0.5, 1), true, 'moving: a frame is wanted');
  assert.equal(poseBomber(t, 1, 1), false);
  assert.ok(world(rig.drone).y > DRONE_AT[1] + 0.9, 'the front goes up, the drone with it');
  assert.ok(world(rig.ram_rod).distanceTo(new THREE.Vector3(HINGE[0] + REACH * Math.cos(OPEN), HINGE[1] + REACH * Math.sin(OPEN), 0)) < 1e-9);
  assert.equal(rig.drone.userData.off, false);
  poseBomber(t, 1, 0);
  assert.equal(rig.drone.userData.off, true);
});

const flat = (n) => {
  const g = new THREE.BoxGeometry(6, 0.3, 6);
  g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count), 1));
  return [n, { parts: [{ geometry: g, matrix: new THREE.Matrix4() }] }];
};
test('for the preparation behind the loading screen (#359) both kinds of drone are there before the first one flies, hidden, and made once', () => {
  const s = new THREE.Scene(), view = createDroneView({ scene: s }, new Map([flat(DRONE_MODEL), flat(BOMBER_DRONE_MODEL)])), parts = view.prewarm();
  assert.deepEqual(parts, [view.mesh, ...view.bombers.bodies, view.bombers.discs]);
  assert.ok(parts.every((o) => o.parent === s && !o.visible) && !view.animating);
  assert.deepEqual(view.prewarm(), parts);
  assert.deepEqual(createDroneView({ scene: s }, new Map()).prewarm(), [], 'no models');
});

test('in the air: a Kestrel\'s and a Condor\'s drone from one list, each with its own model; a disc per Condor drone; gone when they are', () => {
  const s = new THREE.Scene(), view = createDroneView({ scene: s }, new Map([flat(DRONE_MODEL), flat(BOMBER_DRONE_MODEL)]));
  assert.ok(!view.animating);
  assert.ok(s.children.every((o) => !o.visible), 'made for the prewarm, but hidden');
  const d = (kind, side) => ({ x: 1, y: 20, z: 2, heading: 0, side, dive: 0, kind });
  view.update([d(undefined, 0), d('bomber', 1), d('bomber', 0), d('bomber', 1)], 1);
  assert.equal(view.mesh.count, 1);
  assert.deepEqual(view.bombers.bodies.map((m) => m.count), [1, 2]);
  assert.equal(view.bombers.discs.count, 3);
  assert.ok(view.animating);
  view.update(Array.from({ length: 9 }, () => d('bomber', 0)), 2);
  assert.equal(view.bombers.bodies[0].count, 9, 'grown');
  view.update([], 3);
  assert.ok(!view.animating && view.bombers.bodies.every((m) => !m.visible) && !view.bombers.discs.visible);
  view.dispose();
  assert.equal(s.children.length, 0);
});

test('the dive: the nose goes down with it, along the heading; the shadow grows and darkens', () => {
  const nose = (dive) => new THREE.Vector3(1, 0, 0).transformDirection(bomberDroneMatrix({ x: 0, y: 0, z: 0, heading: Math.PI / 2, dive }, 0, new THREE.Matrix4()));
  assert.ok(nose(0).z > 0.999);
  near(Math.asin(-nose(1).y), BOMBER_DIVE, 'at the end', 1e-6);
  assert.ok(nose(1).z > 0.4 && nose(0.5).y < -0.2 && nose(0.5).y > nose(1).y);
  const a = shadowOf(0), b = shadowOf(1);
  assert.ok(b.dark > a.dark && b.size > a.size && b.dark === SHADOW.dark[1]);
});

test('the flying drone stands at its own origin: the propeller, the shadow and the sim are placed about it', () => {
  const b = readFileSync(new URL(`../assets/models/${BOMBER_DRONE_MODEL}.glb`, import.meta.url)), j = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)));
  const n = j.nodes[0], a = j.accessors[j.meshes[n.mesh].primitives[0].attributes.POSITION];
  assert.equal(j.nodes.length, 1);
  assert.deepEqual([n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]], [[0, 0, 0], [0, 0, 0, 1], [1, 1, 1]]);
  assert.ok(a.min[1] < 0 && a.max[1] > 0, 'its body is about the origin'); near(a.min[2], -a.max[2], 'both wings', 1e-3);
  assert.ok(Math.abs(a.min[0] - PROP.x) < 0.4, 'the disc is at its tail');
});

test('its size beside a tank (#469): the drone a Shahed-136\'s 3.5 x 2.5 m, about half a Bison\'s hull; the truck shorter than that hull', () => {
  const box = (js, name) => { const n = js.nodes.find((k) => k.name === name), a = js.accessors[js.meshes[n.mesh].primitives[0].attributes.POSITION]; return a.max.map((v, k) => v - a.min[k]); };
  const tank = box(read(modelName(UNITS, 'heavy', 1)), 'hull');
  for (const lod of [0, 1, 2, 3]) {
    const js = read(modelName(UNITS, 'bomber', lod)), drone = box(js, 'drone'), hull = box(js, 'hull');
    near(drone[0], 3.5, `lod${lod} long`, 0.1); near(drone[2], 2.5, `lod${lod} wide`, 0.1);
    assert.ok(drone[0] < 0.52 * tank[0] && hull[0] < 0.87 * tank[0], `lod${lod}: ${drone[0]} and ${hull[0]} m beside ${tank[0]} m`);
  }
});

test('the drone leaves the rail from where it lies on it, raised (#469)', () => {
  const p = bomberPose({ unfold: 1 }), x = DRONE_AT[0] - HINGE[0], y = DRONE_AT[1] - HINGE[1];
  near(HINGE[0] + x * Math.cos(p.rail) - y * Math.sin(p.rail), RAIL_AT, 'along', 0.02);
  near(HINGE[1] + x * Math.sin(p.rail) + y * Math.cos(p.rail), RULES.bomber.launchHeight, 'up', 0.02);
});
