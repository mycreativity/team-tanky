// Issue #179: the Heron's pose (src/render/howitzer_pose.js), its twin numbers in tools/blender/kit/tracked_units.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GUN_DOWN, GUN_UP, LIFT_OFF, LOCK_DOWN, RECOIL, SPADE_DOWN, STEPS, emptyPose, howitzerPose, recoilOf } from '../src/render/howitzer_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';

const kit = readFileSync(new URL('../tools/blender/kit/tracked_units.py', import.meta.url), 'utf8').match(/^ {4}"howitzer": \{\n([\s\S]*?)^ {4}\},/m)[1];
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const deg = (r) => (r * 180) / Math.PI;

test('the kit has the same numbers (its lock turns front down, its spade front up)', () => {
  near(+kit.match(/"lock": (\d\d+\.\d)/)[1], -deg(LOCK_DOWN), 'lock', 1e-6);
  near(+kit.match(/"spade": (\d\d+\.\d)/)[1], deg(SPADE_DOWN), 'spade', 1e-6);
  assert.equal(+kit.match(/"recoil": ([\d.]+)/)[1], RECOIL.back);
});

test('driving, whatever the turret and the gun are told: locked, spade up', () => {
  for (const [n, v] of Object.entries(howitzerPose({ ready: 0, turret: 2, gun: 0.7, sinceShot: 0.05 }))) for (const k of ['y', 'z', 'dx']) near(v[k], 0, `${n}.${k}`);
});

test('ready: lock folded, spade down, the gun and the turret where they are told, within the limits', () => {
  const p = howitzerPose({ ready: 1, turret: 0.7, gun: 0.5 });
  near(p.travel_lock.z, LOCK_DOWN, 'lock'); near(p.spade.z, SPADE_DOWN, 'spade'); near(p.turret.y, 0.7, 'turret'); near(p.gun.z, 0.5, 'gun');
  near(howitzerPose({ ready: 1, gun: 2 }).gun.z, GUN_UP, 'up'); near(howitzerPose({ ready: 1, gun: -2 }).gun.z, GUN_DOWN, 'down');
});

test('in order and without a jump: the gun is out of the lock before the lock folds, and the lock is down before the turret turns', () => {
  assert.ok(STEPS.lift[1] <= STEPS.lock[0] && STEPS.lock[1] <= STEPS.aim[0]);
  near(howitzerPose({ ready: STEPS.lock[0], gun: 0.5 }).gun.z, LIFT_OFF, 'lifted');
  let last = howitzerPose({ ready: 0, turret: 3, gun: 0.9 });
  for (let i = 1; i <= 200; i++) {
    const p = howitzerPose({ ready: i / 200, turret: 3, gun: 0.9 });
    for (const n of Object.keys(p)) for (const k of Object.keys(p[n])) assert.ok(Math.abs(p[n][k] - last[n][k]) < 0.08, `${n}.${k} jumps at ${i / 200}`);
    last = p;
  }
});

test('a shot: the barrel slides back and returns, the nose lifts only for a shot forward; none while it is not ready', () => {
  near(recoilOf(undefined), 0, 'none'); near(recoilOf(-1), 0, 'before'); near(recoilOf(RECOIL.rise), 1, 'full'); near(recoilOf(RECOIL.time), 0, 'over');
  const p = howitzerPose({ ready: 1, sinceShot: RECOIL.rise });
  near(p.barrel.dx, -RECOIL.back, 'back'); near(p.hull.z, RECOIL.nod, 'nod');
  near(howitzerPose({ ready: 1, turret: Math.PI / 2, sinceShot: RECOIL.rise }).hull.z, 0, 'to the side');
  near(howitzerPose({ ready: 0.95, sinceShot: RECOIL.rise }).barrel.dx, 0, 'not ready');
});

test('every level has the nodes the pose moves, at the kit\'s pivots', () => {
  const pivot = Object.fromEntries([...kit.matchAll(/^ {12}"(\w+)": \((?:None|"\w+"), \((.*?)\)\)/gm)].map((r) => [r[1], r[2].split(',').map(Number)]));
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'howitzer', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    const at = (i) => { const t = json.nodes[i].translation ?? [0, 0, 0], q = parent.has(i) ? at(parent.get(i)) : [0, 0, 0]; return t.map((v, k) => v + q[k]); };
    const names = json.nodes.map((n) => n.name);
    for (const n of ['muzzle', ...Object.keys(emptyPose())]) assert.ok(names.includes(n), `lod${lod} has ${n}`);
    for (const [n, [x, y, z]] of Object.entries(pivot)) at(names.indexOf(n)).forEach((v, k) => near(v, [x, z, -y][k], `lod${lod} ${n}`, 1e-4));
  }
});
