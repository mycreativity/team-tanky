// Issue #429: the Fox's launcher (render/raider_pose.js) against its model (tools/blender/kit/raider.py, raider_lod1.glb) and the sim's muzzle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nodeTriangles } from './helpers/glb.js';
import { nodeVerticesFromGlb } from './helpers/glb_vertices.js';
import { LIFT, MOUTH, TILT_BACK, TILT_Y, TUBES, createTubes, liftOf, tubeTip } from '../src/render/raider_pose.js';
import { RULES } from '../src/sim/rules.js';
import { createSnapshotBuffer } from '../src/net/interp.js';

const FILE = new URL('../assets/models/units/raider/raider_lod1.glb', import.meta.url), R = RULES.raider;
const read = () => { const b = readFileSync(FILE), n = b.readUInt32LE(12); return JSON.parse(b.subarray(20, 20 + n).toString()); };
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} against ${b}`);

test('the launcher lies level, comes up at least 7 degrees, and is the angle of the model script', () => {
  assert.equal(liftOf(0), 0); assert.equal(liftOf(undefined), 0); near(liftOf(1), LIFT, 1e-12);
  assert.ok(liftOf(0.5) > 0 && liftOf(0.5) < LIFT);
  assert.ok(LIFT >= 7 * Math.PI / 180);
  const script = readFileSync(new URL('../tools/blender/kit/raider.py', import.meta.url), 'utf8');
  near(Number(/^LIFT = math\.radians\((\d+)\)/m.exec(script)[1]) * Math.PI / 180, LIFT, 1e-9);
});

test('the model: hull > turret > gun > muzzle, pivots where the pose has them, 2500 to 5000 triangles, one mask', () => {
  const j = read(), node = (name) => j.nodes.find((n) => n.name === name), child = (a, b) => (node(a).children ?? []).includes(j.nodes.indexOf(node(b)));
  assert.ok(child('hull', 'turret') && child('turret', 'gun') && child('gun', 'muzzle'));
  const [t, g, m] = ['turret', 'gun', 'muzzle'].map((n) => node(n).translation);
  near(t[0], R.muzzlePivot, 1e-3, 'yaw axis'); near(g[0], -TILT_BACK, 1e-3, 'tilt axis behind it'); near(t[1] + g[1], TILT_Y, 1e-3); near(m[0], MOUTH, 1e-3);
  const tris = j.meshes.flatMap((x) => x.primitives).reduce((s, p) => s + j.accessors[p.indices].count / 3, 0);
  assert.ok(tris >= 2500 && tris <= 3500, `${tris} triangles`);
  assert.equal(j.materials.length, 1); assert.equal((j.images ?? []).length, 0);
});

test('the middle of the front plate, launcher up, is where the sim starts its rockets', () => {
  near(MOUTH * Math.cos(LIFT) - TILT_BACK, R.muzzleForward, 0.02); near(TILT_Y + MOUTH * Math.sin(LIFT), R.muzzleHeight, 0.02);
});

test('six rockets, each a part of its own in its own hole; the pose knows the places', () => {
  const gun = nodeVerticesFromGlb('units/raider/raider_lod1', 'gun');
  for (let k = 1; k <= 6; k++) {
    const own = gun.filter((v) => Math.round(v[3]) === 10 + k), mid = (a) => (Math.min(...own.map((v) => v[a])) + Math.max(...own.map((v) => v[a]))) / 2;
    assert.ok(own.length > 6, `rocket ${k}`);
    near(-mid(2), TUBES[k - 1][0], 0.01, `rocket ${k} to the left`); near(mid(1), TUBES[k - 1][1], 0.01, `rocket ${k} up`);
  }
});

test('no rocket passes through the cab or the deck, whichever way it fires, at the smallest distance and beyond', () => {
  const hull = nodeTriangles('units/raider/raider_lod1', 'hull').map((t) => t.p).filter((p) => !p.every((v) => v[0] < -1.2)); // the thin aerial stands at the tail
  let hits = 0;
  for (let h = 0; h < 360; h += 10) for (let k = 1; k <= 6; k++) for (const range of [R.minRange, 25]) {
    const c = Math.cos(h * Math.PI / 180), s = Math.sin(h * Math.PI / 180), tip = tubeTip(k, c, s, R);
    const from = [R.muzzlePivot + c * R.muzzleForward + tip.x, R.muzzleHeight + tip.y, s * R.muzzleForward + tip.z], to = [R.muzzlePivot + c * range, 1, s * range];
    for (const p of hull) if (crosses(from, to, p)) { hits++; break; }
  }
  assert.equal(hits, 0);
});
function crosses(a, b, p) { // segment against triangle (Moller-Trumbore)
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const d = sub(b, a), e1 = sub(p[1], p[0]), e2 = sub(p[2], p[0]), h = cross(d, e2), det = dot(e1, h);
  if (Math.abs(det) < 1e-12) return false;
  const s = sub(a, p[0]), u = dot(s, h) / det, q = cross(s, e1), v = dot(d, q) / det, t = dot(e2, q) / det;
  return u >= 0 && v >= 0 && u + v <= 1 && t > 0 && t < 1;
}

test('a tube to the left of the way it fires, also when it fires sideways', () => {
  const left = TUBES.findIndex(([x]) => x < 0) + 1, right = TUBES.findIndex(([x]) => x > 0) + 1;
  assert.ok(tubeTip(left, 1, 0, R).z > 0.3 && tubeTip(right, 1, 0, R).z < -0.3);
  assert.ok(tubeTip(left, 0, 1, R).x < -0.3 && tubeTip(right, 0, 1, R).x > 0.3);
});

test('the rockets of a burst count down from 6 to 1, per Fox; a later burst starts again; asking twice changes nothing', () => {
  const t = createTubes(), got = [];
  for (let i = 0; i < 6; i++) { got.push(t.rocketOf(1, 100 + i, 5 + i * 0.12)); if (i === 2) assert.equal(t.rocketOf(2, 900, 5.3), 6, 'another Fox'); }
  assert.deepEqual(got, [6, 5, 4, 3, 2, 1]);
  assert.equal(t.rocketOf(1, 102, 9), 4);
  assert.equal(t.rocketOf(1, 200, 16), 6);
});

test('online: the lift is smooth between two snapshots, the rockets left are the newer one\'s', () => {
  const buf = createSnapshotBuffer({ delay: 0.1 });
  const fox = (o) => ({ id: 1, side: 1, kind: 'raider', x: 0, z: 0, heading: 0, turret: 0, hp: 60, mud: 0, ...o });
  buf.push({ t: 1, tanks: [fox({ unfold: 0.4, aboard: 6 })] }, 1); buf.push({ t: 1.1, tanks: [fox({ unfold: 0.8, aboard: 5 })] }, 1.1);
  const u = buf.sample(1.15)[0];
  near(u.unfold, 0.6, 1e-6); assert.equal(u.aboard, 5);
});
