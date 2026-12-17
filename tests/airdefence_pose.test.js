// Issue #246: the Mantis' pose (src/render/airdefence_pose.js), its twin numbers in tools/blender/kit/airdefence.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { GUN_UP, MAST_UP, LEG_OUT, RADAR_OUT, FOOT_DOWN, BEND_MAX, KICK, LIFT, MAST_LIFT, STEPS, airDefencePose, cylinder, emptyPose, kickOf } from '../src/render/airdefence_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';

const kit = readFileSync(new URL('../tools/blender/kit/airdefence.py', import.meta.url), 'utf8');
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);
const deg = (r) => (r * 180) / Math.PI;

test('the kit has the same numbers', () => {
  const m = kit.match(/^GUN_UP, MAST_UP, RADAR_OUT, LEG_OUT, FOOT_DOWN = math\.radians\((\d+)\), math\.radians\((\d+)\), ([\d.]+), math\.radians\((\d+)\), ([\d.]+)/m);
  assert.deepEqual(m.slice(1).map(Number), [deg(GUN_UP), deg(MAST_UP), RADAR_OUT, deg(LEG_OUT), FOOT_DOWN].map((v) => +v.toFixed(6)));
  for (const [name, c] of [['LIFT', LIFT], ['MAST_LIFT', MAST_LIFT]]) {
    const row = kit.match(new RegExp(`^${name} = \\{(.*)\\}`, 'm'))[1], nums = [...row.matchAll(/-?\d+\.\d+/g)].map((x) => +x[0]);
    assert.deepEqual(nums, [...c.foot, ...c.pin, ...c.pivot, c.length], name);
  }
});

test('folded, whatever the launcher and the radar are told: everything in its place, only the cylinders aim and stretch', () => {
  const p = airDefencePose({ unfold: 0, launcher: 2, radar: 1, sinceLaunch: 0.05 });
  for (const [n, v] of Object.entries(p)) if (!n.endsWith('lift')) for (const k of ['y', 'z', 'dx', 'dy']) near(v[k] || 0, 0, `${n}.${k}`);
  assert.ok(p.lift.sx > 0.3 && p.lift.sx < 1 && p.mast_lift.sx > 0.3 && p.mast_lift.sx < 1);
});

test('deployed: the tubes 60 degrees up, the radar raised and out, the feet on the ground, the cylinders as drawn', () => {
  const p = airDefencePose({ unfold: 1, launcher: 0.7, radar: -1 });
  near(p.gun.z, GUN_UP, 'tubes'); near(p.radar_mast.z, -MAST_UP, 'mast'); near(p.radar.dx, -RADAR_OUT, 'slide');
  near(p.turret.y, 0.7, 'launcher'); near(p.radar_yaw.y, -1, 'radar');
  near(p.lift.sx, 1, 'lift', 0.01); near(p.mast_lift.sx, 1, 'mast_lift', 0.01);
  near(p.leg_fl.y, -LEG_OUT, 'fl'); near(p.leg_fr.y, LEG_OUT, 'fr'); near(p.leg_rl.y, LEG_OUT, 'rl'); near(p.leg_rr.y, -LEG_OUT, 'rr');
  near(p.foot_fl.dy, -FOOT_DOWN, 'foot');
});

test('in order and without a jump: the feet are down before the tubes rise, the tubes are nearly up before the launcher turns', () => {
  assert.ok(STEPS.feet[1] <= STEPS.tubes[0] && STEPS.aim[0] > STEPS.tubes[0] + 0.8 * (STEPS.tubes[1] - STEPS.tubes[0]));
  let last = airDefencePose({ unfold: 0, launcher: 3 }, emptyPose());
  for (let i = 1; i <= 200; i++) {
    const p = airDefencePose({ unfold: i / 200, launcher: 3 }, emptyPose());
    for (const n of Object.keys(p)) for (const k of Object.keys(p[n])) assert.ok(Math.abs(p[n][k] - last[n][k]) < 0.12, `${n}.${k} jumps at ${i / 200}`);
    last = p;
  }
});

test('a cylinder reaches from its foot to its pin at every angle', () => {
  const a = 0.6, c = cylinder(LIFT, a), px = LIFT.pin[0] - LIFT.pivot[0], py = LIFT.pin[1] - LIFT.pivot[1];
  near(LIFT.foot[0] + Math.cos(c.angle) * c.stretch * LIFT.length, LIFT.pivot[0] + px * Math.cos(a) - py * Math.sin(a), 'x');
  near(LIFT.foot[1] + Math.sin(c.angle) * c.stretch * LIFT.length, LIFT.pivot[1] + px * Math.sin(a) + py * Math.cos(a), 'y');
});

test('a launch: a short kick back along the tubes that dies out; none while it folds; the trailer bends no further than BEND_MAX', () => {
  near(kickOf(undefined), 0, 'none'); near(kickOf(-1), 0, 'before'); near(kickOf(KICK.rise), 1, 'full'); near(kickOf(KICK.time), 0, 'over');
  const p = airDefencePose({ unfold: 1, sinceLaunch: KICK.rise });
  near(Math.hypot(p.gun.dx, p.gun.dy), KICK.back, 'back'); assert.ok(p.gun.dx < 0 && p.gun.dy < 0 && p.gun.z > GUN_UP);
  near(airDefencePose({ unfold: 0.95, sinceLaunch: KICK.rise }).gun.dx, 0, 'folding');
  near(airDefencePose({ bend: 2 }).trailer.y, BEND_MAX, 'bend'); near(airDefencePose({ bend: -0.2 }).trailer.y, -0.2, 'bend');
});

test('every level has the nodes the pose moves, at the kit\'s pivots (lod3 has no feet)', () => {
  const rows = [...kit.matchAll(/^ {4}"(\w+)": \((None|"\w+"), \((.*?)\)\)/gm)];
  const pivot = Object.fromEntries(rows.map((r) => [r[1], r[3].split(',').map(Number)]));
  for (const lod of [0, 1, 2, 3]) {
    const url = new URL(`../assets/models/${modelName(UNITS, 'airdefence', lod)}.glb`, import.meta.url);
    if (!existsSync(url)) continue;
    const data = readFileSync(url), json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8'));
    const parent = new Map(json.nodes.flatMap((n, i) => (n.children ?? []).map((c) => [c, i])));
    const at = (i) => { const t = json.nodes[i].translation ?? [0, 0, 0], q = parent.has(i) ? at(parent.get(i)) : [0, 0, 0]; return t.map((v, k) => v + q[k]); };
    const names = json.nodes.map((n) => n.name);
    for (const n of ['hull', 'muzzle', ...Object.keys(emptyPose())]) if (lod < 3 || !n.startsWith('foot_')) assert.ok(names.includes(n), `lod${lod} has ${n}`);
    for (const [n, [x, y, z]] of Object.entries(pivot)) at(names.indexOf(n)).forEach((v, k) => near(v, [x, z, -y][k], `lod${lod} ${n}`, 1e-4));
  }
});
