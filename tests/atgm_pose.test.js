// Issue #262: the Viper's pose (src/render/atgm_pose.js), its twin numbers in tools/blender/kit/atgm.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ARM_UP, HINGE, KNUCKLE, KICK, STEPS, WRECK_UNFOLD, atgmPose, emptyPose, kickOf, knuckleAt } from '../src/render/atgm_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';

const kit = readFileSync(new URL('../tools/blender/kit/atgm.py', import.meta.url), 'utf8');
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const deg = (r) => (r * 180) / Math.PI;
const pair = (name) => kit.match(new RegExp(`^${name} = \\((-?[\\d.]+), (-?[\\d.]+)\\)`, 'm')).slice(1).map(Number);

test('the kit has the same numbers', () => {
  near(+kit.match(/^ARM_UP = math\.radians\((\d+)\)/m)[1], +deg(ARM_UP).toFixed(6), 'ARM_UP', 1e-6);
  assert.deepEqual(pair('HINGE'), [...HINGE]);
  assert.deepEqual(pair('KNUCKLE'), [...KNUCKLE]);
  const steps = kit.match(/^STEPS = \{"arm": \(([\d.]+), ([\d.]+)\), "aim": \(([\d.]+), ([\d.]+)\)\}/m).slice(1).map(Number);
  assert.deepEqual(steps, [...STEPS.arm, ...STEPS.aim]);
});

test('folded, whatever the launcher is told: everything in its place', () => {
  const p = atgmPose({ unfold: 0, launcher: 2, sinceLaunch: 0.05 });
  near(p.arm.z, 0, 'arm');
  for (const k of ['y', 'z', 'dx', 'dy']) near(p.turret[k], 0, `turret.${k}`);
});

test('ready: the arm 84 degrees up, the launcher level on its tip about 3.3 m up, turned to its aim', () => {
  const p = atgmPose({ unfold: 1, launcher: 0.7 });
  near(p.arm.z, -ARM_UP, 'arm');
  near(p.turret.y, 0.7, 'aim');
  near(p.turret.z, 0, 'level');
  const k = knuckleAt(1), arm = Math.hypot(KNUCKLE[0] - HINGE[0], KNUCKLE[1] - HINGE[1]);
  near(Math.hypot(k.x - HINGE[0], k.y - HINGE[1]), arm, 'on the arm\'s arc', 1e-9);
  assert.ok(k.y > 3.2 && k.y < 3.4, `knuckle height ${k.y}`);
  assert.ok(k.x > -1.2 && k.x < -0.9, `knuckle x ${k.x}`);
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

test('a launch nods the launcher once it is ready, never while it moves; a wreck has the arm half up', () => {
  near(kickOf(undefined), 0, 'none'); near(kickOf(KICK.rise), 1, 'full'); near(kickOf(KICK.time), 0, 'over');
  near(atgmPose({ unfold: 1, sinceLaunch: KICK.rise }).turret.z, KICK.nod, 'nod');
  near(atgmPose({ unfold: 0.95, sinceLaunch: KICK.rise }).turret.z, 0, 'not ready');
  const w = atgmPose({ unfold: WRECK_UNFOLD });
  assert.ok(w.arm.z < -0.3 * ARM_UP && w.arm.z > -0.7 * ARM_UP, `wreck arm ${deg(w.arm.z)}`);
});

test('every level has the nodes the pose moves, at the kit\'s pivots', () => {
  const rows = [...kit.matchAll(/^ {4}"(\w+)": \((None|"\w+"), \((.*?)\)\)/gm)];
  const pivot = Object.fromEntries(rows.map((r) => [r[1], r[3].split(',').map(Number)]));
  assert.deepEqual(Object.keys(pivot), ['hull', 'arm', 'turret', 'gun']);
  let found = 0;
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'atgm', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    found++;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    const at = (i) => { const t = json.nodes[i].translation ?? [0, 0, 0], q = parent.has(i) ? at(parent.get(i)) : [0, 0, 0]; return t.map((v, k) => v + q[k]); };
    const names = json.nodes.map((n) => n.name);
    for (const n of ['hull', 'arm', 'turret', 'gun', 'muzzle']) assert.ok(names.includes(n), `lod${lod} has ${n}`);
    assert.equal(names[parent.get(names.indexOf('turret'))], 'hull', `lod${lod}: the launcher hangs from the hull, not the arm`);
    assert.equal(names[parent.get(names.indexOf('arm'))], 'hull', `lod${lod}: arm`);
    for (const [n, [x, y, z]] of Object.entries(pivot)) at(names.indexOf(n)).forEach((v, k) => near(v, [x, z, -y][k], `lod${lod} ${n}`, 1e-4));
  }
  assert.ok(found >= 3, 'near, medium and far are there');
});
