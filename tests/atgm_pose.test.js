// Issue #262: the Viper's pose (src/render/atgm_pose.js), its twin numbers in tools/blender/kit/atgm.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ARM_UP, TILT, HINGE, KNUCKLE, KICK, HANGAR_STAND, RADAR_UP, STEPS, atgmPose, emptyPose, kickOf, knuckleAt } from '../src/render/atgm_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';
import { RULES } from '../src/sim/rules.js';
import { muzzleSpot } from '../src/sim/sight.js';

const kit = readFileSync(new URL('../tools/blender/kit/atgm.py', import.meta.url), 'utf8');
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const deg = (r) => (r * 180) / Math.PI;
const pair = (name) => kit.match(new RegExp(`^${name} = \\((-?[\\d.]+), (-?[\\d.]+)\\)`, 'm')).slice(1).map(Number);

test('the kit has the same numbers', () => {
  near(+kit.match(/^ARM_UP = math\.radians\((\d+)\)/m)[1], +deg(ARM_UP).toFixed(6), 'ARM_UP', 1e-6);
  near(+kit.match(/^TILT = math\.radians\((\d+)\)/m)[1], +deg(TILT).toFixed(6), 'TILT', 1e-6);
  near(+kit.match(/^RADAR_UP = math\.radians\((\d+)\)/m)[1], +deg(RADAR_UP).toFixed(6), 'RADAR_UP', 1e-6);
  assert.deepEqual(pair('HINGE'), [...HINGE]);
  assert.deepEqual(pair('KNUCKLE'), [...KNUCKLE]);
  const steps = kit.match(/^STEPS = \{"arm": \(([\d.]+), ([\d.]+)\), "aim": \(([\d.]+), ([\d.]+)\), "radar": \(([\d.]+), ([\d.]+)\)\}/m).slice(1).map(Number);
  assert.deepEqual(steps, [...STEPS.arm, ...STEPS.aim, ...STEPS.radar]);
});

test('folded, whatever the launcher is told: everything in its place', () => {
  const p = atgmPose({ unfold: 0, launcher: 2, sinceLaunch: 0.05 });
  near(p.arm.z, 0, 'arm');
  for (const k of ['y', 'z', 'dx', 'dy']) near(p.turret[k], 0, `turret.${k}`);
  const q = atgmPose({ unfold: 0, radar: 2 }); near(q.radar.y, 0, 'radar turn'); near(q.radar.z, 0, 'radar flat');
});

test('ready: the arm up, the box tilted on its tip about 1.6 m up, turned to its aim', () => {
  const p = atgmPose({ unfold: 1, launcher: 0.7 });
  near(p.arm.z, -ARM_UP, 'arm');
  near(p.turret.y, 0.7, 'aim');
  near(p.turret.z, TILT, 'tilted');
  const k = knuckleAt(1), arm = Math.hypot(KNUCKLE[0] - HINGE[0], KNUCKLE[1] - HINGE[1]);
  near(Math.hypot(k.x - HINGE[0], k.y - HINGE[1]), arm, 'on the arm\'s arc', 1e-9);
  assert.ok(k.y > 1.5 && k.y < 1.7, `knuckle height ${k.y}`);
  assert.ok(k.x > -1.7 && k.x < -1.5, `knuckle x ${k.x}`);
});

test('in order and without a jump: the launcher turns only once the arm is up', () => {
  assert.ok(STEPS.aim[0] >= STEPS.arm[1]);
  near(atgmPose({ unfold: STEPS.arm[1], launcher: 2 }).turret.y, 0, 'no aim before the arm is up');
  let last = atgmPose({ unfold: 0, launcher: 2 }, emptyPose());
  for (let i = 1; i <= 200; i++) {
    const p = atgmPose({ unfold: i / 200, launcher: 2 }, emptyPose());
    near(p.arm.z, last.arm.z, `arm at ${i / 200}`, 0.03);
    for (const k of ['y', 'dx', 'dy']) near(p.turret[k], last.turret[k], `turret.${k} at ${i / 200}`, 0.12);
    last = p;
  }
});

test('the radar stands up on the way and turns only when all is up (#326)', () => {
  near(atgmPose({ unfold: STEPS.radar[1], radar: 2 }).radar.z, -RADAR_UP, 'stands');
  near(atgmPose({ unfold: STEPS.aim[0], radar: 2 }).radar.y, 0, 'no turn yet');
  near(atgmPose({ unfold: 1, radar: 2 }).radar.y, 2, 'turns');
});

test('a launch nods the launcher once it is ready, never while it moves', () => {
  near(kickOf(undefined), 0, 'none'); near(kickOf(KICK.rise), 1, 'full'); near(kickOf(KICK.time), 0, 'over');
  near(atgmPose({ unfold: 1, sinceLaunch: KICK.rise }).turret.z, TILT + KICK.nod, 'nod');
  near(atgmPose({ unfold: 0.95, sinceLaunch: KICK.rise }).turret.z, TILT, 'not ready');
});

test('every level has the nodes the pose moves, at the kit\'s pivots', () => {
  const rows = [...kit.matchAll(/^ {4}"(\w+)": \((None|"\w+"), \((.*?)\)\)/gm)];
  const pivot = Object.fromEntries(rows.map((r) => [r[1], r[3].split(',').map(Number)]));
  assert.deepEqual(Object.keys(pivot), ['hull', 'arm', 'turret', 'gun', 'radar']);
  let found = 0;
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'atgm', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    found++;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    const at = (i) => { const t = json.nodes[i].translation ?? [0, 0, 0], q = parent.has(i) ? at(parent.get(i)) : [0, 0, 0]; return t.map((v, k) => v + q[k]); };
    const names = json.nodes.map((n) => n.name);
    for (const n of ['hull', 'arm', 'turret', 'gun', 'muzzle', 'radar']) assert.ok(names.includes(n), `lod${lod} has ${n}`);
    assert.equal(names[parent.get(names.indexOf('turret'))], 'hull', `lod${lod}: the launcher hangs from the hull, not the arm`);
    assert.equal(names[parent.get(names.indexOf('arm'))], 'hull', `lod${lod}: arm`);
    for (const [n, [x, y, z]] of Object.entries(pivot)) at(names.indexOf(n)).forEach((v, k) => near(v, [x, z, -y][k], `lod${lod} ${n}`, 1e-4));
  }
  assert.equal(found, 4, 'hub, near, medium and far are there');
});

test('the launcher box leaves the recess without touching it, and turns the full circle clear of the hull (#326)', () => {
  const RECESS = [-2.43, 0.8], DECK = 1.36; // tools/sculta/units/atgm/lod1/atgm_hull.sculta: the recess along x, the deck's height at its rear edge
  for (const lod of [0, 1, 2, 3]) {
    const data = readFileSync(new URL(`../assets/models/${modelName(UNITS, 'atgm', lod)}.glb`, import.meta.url)), len = data.readUInt32LE(12);
    const json = JSON.parse(data.subarray(20, 20 + len).toString('utf8')), bin = 20 + len + 8;
    const points = (name) => {
      const node = json.nodes.find((n) => n.name === name), a = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION], v = json.bufferViews[a.bufferView];
      return Array.from({ length: a.count }, (_, i) => [0, 1, 2].map((k) => data.readFloatLE(bin + (v.byteOffset ?? 0) + (a.byteOffset ?? 0) + i * (v.byteStride ?? 12) + 4 * k)));
    };
    const box = [...points('turret'), ...points('gun')], top = Math.max(...points('hull').map((p) => p[1]));
    const placed = (pose) => box.map(([x, y, z]) => {
      const c = Math.cos(pose.turret.z), s = Math.sin(pose.turret.z), u = x * c - y * s; // tilt, then turn (Euler XYZ: z first)
      return [KNUCKLE[0] + pose.turret.dx + u * Math.cos(pose.turret.y) + z * Math.sin(pose.turret.y), KNUCKLE[1] + pose.turret.dy + x * s + y * c, z * Math.cos(pose.turret.y) - u * Math.sin(pose.turret.y)];
    });
    for (let i = 0; i <= 100; i++) for (const [x, y] of placed(atgmPose({ unfold: i / 100 * STEPS.arm[1] }))) {
      if (y < DECK) assert.ok(x > RECESS[0] - 0.005 && x < RECESS[1] + 0.005, `lod${lod}: x ${x} in the deck at ${i} %`);
    }
    for (const swing of [0, -14, 14]) { // in the hangar, with the turn frames.js standing() adds
      const pose = atgmPose({ unfold: HANGAR_STAND.unfold });
      pose.turret.y = HANGAR_STAND.yaw + swing * Math.PI / 180;
      for (const [x, y, z] of placed(pose)) if (y < 1.41) assert.ok(x > RECESS[0] && x < RECESS[1] && Math.abs(z) < 0.7, `lod${lod}: the box in the deck in the hangar, at ${x}, ${y}, ${z}`);
    }
    for (let a = -180; a <= 180; a += 5) {
      const pose = atgmPose({ unfold: 1, launcher: a * Math.PI / 180 });
      const low = Math.min(...placed(pose).map((p) => p[1]));
      assert.ok(low > DECK + 0.05, `lod${lod}: the box ${low} m up at ${a} degrees, over the deck at ${DECK}`);
      for (const [x, y] of placed(pose)) if (x > 0.7) assert.ok(y > top, `lod${lod}: over the sensor head`);
      for (const [x] of placed(pose)) assert.ok(x < 1.1, `lod${lod}: the box ${x} m forward at ${a} degrees, clear of the standing radar (from x 1.2)`);
    }
  }
});

test('the missile leaves from the front of the raised box, wherever it aims (RULES.atgm muzzlePivot, muzzleForward, muzzleHeight)', () => {
  const [x, , z] = kit.match(/^MUZZLE = \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/m).slice(1).map(Number), u = x - KNUCKLE[0], v = z - KNUCKLE[1];
  for (const launcher of [0, 1, Math.PI / 2, 3, -2]) for (const heading of [0, 2]) {
    const { turret } = atgmPose({ unfold: 1, launcher }), pivot = KNUCKLE[0] + turret.dx, reach = u * Math.cos(turret.z) - v * Math.sin(turret.z);
    const model = [pivot + reach * Math.cos(turret.y), -reach * Math.sin(turret.y)]; // in the hull's frame: + about y turns towards -z
    const at = muzzleSpot({ kind: 'atgm', x: 5, z: -3, heading }, heading - launcher), c = Math.cos(heading), s = Math.sin(heading);
    near(at.x, 5 + model[0] * c - model[1] * s, `x at aim ${launcher}, heading ${heading}`, 0.06);
    near(at.z, -3 + model[0] * s + model[1] * c, `z at aim ${launcher}, heading ${heading}`, 0.06);
    near(RULES.atgm.muzzleHeight, KNUCKLE[1] + turret.dy + u * Math.sin(turret.z) + v * Math.cos(turret.z), 'height', 0.06);
  }
});
