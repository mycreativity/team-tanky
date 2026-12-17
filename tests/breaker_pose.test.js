// Issue #180: the Rhino's pose (src/render/breaker_pose.js), its twin numbers in tools/blender/kit/tracked_units.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GUN_DOWN, GUN_UP, LIFT, RAM, RAM_SPEED, RECOIL, breakerPose, cylinder, emptyPose, ramStep, ramTarget, recoilOf } from '../src/render/breaker_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';

const kit = readFileSync(new URL('../tools/blender/kit/tracked_units.py', import.meta.url), 'utf8').match(/^ {4}"breaker": \{\n([\s\S]*?)^ {4}\},/m)[1];
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const nums = (s) => [...s.matchAll(/-?\d+\.\d+/g)].map((x) => +x[0]);

test('the kit has the same numbers (its angles are + down)', () => {
  const deg = (r) => -(r * 180) / Math.PI;
  nums(kit.match(/"ram": \{(.*)\}/)[1]).forEach((v, i) => near(v, deg([RAM.raised, RAM.drive, RAM.down][i]), 'ram', 1e-6));
  assert.deepEqual(nums(kit.match(/"lift": \{(.*)\}/)[1]), [...LIFT.foot, ...LIFT.pin, ...LIFT.pivot, LIFT.length]);
  assert.equal(+kit.match(/"recoil": ([\d.]+)/)[1], RECOIL.back);
});

test('the ram goes down to push a wreck or break a building, up in the pines, and gets there without a jump', () => {
  assert.equal(ramTarget(), RAM.drive);
  assert.equal(ramTarget({ pines: true }), RAM.raised);
  assert.equal(ramTarget({ pushing: true, pines: true }), RAM.down);
  assert.equal(ramTarget({ breaking: true }), RAM.down);
  let a = RAM.raised;
  for (let i = 0; i < 200; i++) { const b = ramStep(a, RAM.down, 0.016); assert.ok(Math.abs(b - a) <= RAM_SPEED * 0.016 + 1e-12); a = b; }
  near(a, RAM.down, 'arrived');
});

test('down, the cutting edge touches the ground and does not go through it', () => {
  const [x, y] = [4.42, 0.35], [px, py] = LIFT.pivot; // the teeth's tip, as it drives
  const at = py + (x - px) * Math.sin(RAM.down) + (y - py) * Math.cos(RAM.down);
  assert.ok(at > -0.02 && at < 0.08, `the edge at ${at} m`);
});

test('a shot slides the barrel back and it returns; the gun keeps within its limits', () => {
  near(recoilOf(undefined), 0, 'none'); near(recoilOf(-1), 0, 'before'); near(recoilOf(RECOIL.rise), 1, 'full'); near(recoilOf(RECOIL.time), 0, 'over');
  near(breakerPose({ sinceShot: RECOIL.rise }).barrel.dx, -RECOIL.back, 'back');
  near(breakerPose({ gun: 2 }).gun.z, GUN_UP, 'up'); near(breakerPose({ gun: -2 }).gun.z, GUN_DOWN, 'down');
  for (const yaw of [0.6, Math.PI, -2.3, 4]) near(breakerPose({ gun: -2, turret: yaw }).gun.z, 0, `level over the deck at ${yaw}`);
  near(breakerPose({ ram: 5 }).blade.z, RAM.raised, 'ram');
});

test('the cylinders reach from the nose to the ram at every angle', () => {
  near(breakerPose().blade_lift.sx, 1, 'as drawn', 0.01);
  for (const a of Object.values(RAM)) {
    const c = cylinder(LIFT, a), px = LIFT.pin[0] - LIFT.pivot[0], py = LIFT.pin[1] - LIFT.pivot[1];
    near(LIFT.foot[0] + Math.cos(c.angle) * c.stretch * LIFT.length, LIFT.pivot[0] + px * Math.cos(a) - py * Math.sin(a), 'x');
    near(LIFT.foot[1] + Math.sin(c.angle) * c.stretch * LIFT.length, LIFT.pivot[1] + px * Math.sin(a) + py * Math.cos(a), 'y');
  }
});

test('every level has the nodes the pose moves, at the kit\'s pivots', () => {
  const pivot = Object.fromEntries([...kit.matchAll(/^ {12}"(\w+)": \((?:None|"\w+"), \((.*?)\)\)/gm)].map((r) => [r[1], r[2].split(',').map(Number)]));
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'breaker', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    const at = (i) => { const t = json.nodes[i].translation ?? [0, 0, 0], q = parent.has(i) ? at(parent.get(i)) : [0, 0, 0]; return t.map((v, k) => v + q[k]); };
    const names = json.nodes.map((n) => n.name);
    for (const n of ['hull', 'muzzle', ...Object.keys(emptyPose())]) assert.ok(names.includes(n), `lod${lod} has ${n}`);
    for (const [n, [x, y, z]] of Object.entries(pivot)) at(names.indexOf(n)).forEach((v, k) => near(v, [x, z, -y][k], `lod${lod} ${n}`, 1e-4));
  }
});

test('the ram is wider than the hull with its tracks and skirts, at every level: it clears the way for them (#257)', () => {
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'breaker', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const side = (name) => { // the node's reach to the left and to the right, m (the blade and the hull both stand on the middle line)
      const boxes = json.meshes[json.nodes.find((n) => n.name === name).mesh].primitives.map((p) => json.accessors[p.attributes.POSITION]);
      return [-Math.min(...boxes.map((b) => b.min[2])), Math.max(...boxes.map((b) => b.max[2]))];
    };
    const ram = side('blade'), hull = side('hull');
    for (const k of [0, 1]) assert.ok(ram[k] >= hull[k] + 0.1, `lod${lod}: the ram reaches ${ram[k].toFixed(3)} m, the hull ${hull[k].toFixed(3)} m`);
  }
});
