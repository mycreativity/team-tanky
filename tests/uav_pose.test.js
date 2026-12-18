// Issue #263: the Kestrel's pose (src/render/uav_pose.js), its twin numbers in tools/blender/kit/uav.py, and the nodes of its models.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { CELLS, DRONES, HINGE, OPEN, WRECK_ABOARD, WRECK_UNFOLD, emptyPose, uavPose } from '../src/render/uav_pose.js';
import { UNITS, modelName } from '../src/render/model_files.js';

const kit = readFileSync(new URL('../tools/blender/kit/uav.py', import.meta.url), 'utf8');
const near = (a, b, why, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a}, not ${b}`);

test('the kit has the same numbers', () => {
  near(Number(kit.match(/^OPEN = math\.radians\((\d+)\)/m)[1]), (OPEN * 180) / Math.PI, 'OPEN', 1e-6);
  const h = kit.match(/^HINGE = \(([-\d.]+), ([-\d.]+), ([-\d.]+)\)/m).slice(1).map(Number); // Blender x, y (left), z (up)
  assert.deepEqual([h[0], h[2], h[1]], [...HINGE]);
  assert.equal(CELLS, DRONES.length);
});

test('closed and open: the banks turn outward by OPEN, eased, and never past it', () => {
  const c = uavPose({ unfold: 0 }), o = uavPose({ unfold: 1 });
  near(c.bank_l, 0, 'closed left'); near(c.bank_r, 0, 'closed right');
  near(o.bank_l, -OPEN, 'open left'); near(o.bank_r, OPEN, 'open right');
  near(uavPose({ unfold: 0.5 }).bank_r, OPEN / 2, 'half way');
  near(uavPose({ unfold: 3 }).bank_r, OPEN, 'clamped');
  let last = 0;
  for (let i = 1; i <= 100; i++) { const a = uavPose({ unfold: i / 100 }, emptyPose()).bank_r; assert.ok(a >= last && a - last < 0.04, `no jump at ${i}`); last = a; }
});

test('the drones in the rack: drone_N shows while N <= aboard; undefined is a full rack', () => {
  assert.deepEqual(uavPose({ aboard: 0 }).show, [false, false, false, false]);
  assert.deepEqual(uavPose({ aboard: 2 }).show, [true, true, false, false]);
  assert.deepEqual(uavPose({ aboard: 9 }).show, [true, true, true, true]);
  assert.deepEqual(uavPose({}).show, [true, true, true, true]);
  assert.ok(WRECK_UNFOLD > 0 && WRECK_UNFOLD < 1 && WRECK_ABOARD >= 0 && WRECK_ABOARD <= CELLS);
});

test('every match level has the hull, both banks and the four drones, each bank\'s drones its children, with the same pivots', () => {
  const read = (lod) => {
    const buf = readFileSync(new URL(`../assets/models/${modelName(UNITS, 'uav', lod)}.glb`, import.meta.url));
    const len = buf.readUInt32LE(12);
    return JSON.parse(buf.subarray(20, 20 + len).toString('utf8'));
  };
  let first = null;
  for (const lod of [1, 2, 3]) {
    assert.ok(existsSync(new URL(`../assets/models/${modelName(UNITS, 'uav', lod)}.glb`, import.meta.url)));
    const js = read(lod), byName = Object.fromEntries(js.nodes.map((n, i) => [n.name, { ...n, i }]));
    for (const n of ['hull', 'bank_l', 'bank_r', ...DRONES]) assert.ok(byName[n], `lod${lod}: ${n}`);
    const kids = (n) => (byName[n].children ?? []).map((i) => js.nodes[i].name).sort();
    assert.deepEqual(kids('bank_l'), ['drone_1', 'drone_3']);
    assert.deepEqual(kids('bank_r'), ['drone_2', 'drone_4']);
    assert.ok(kids('hull').includes('bank_l') && kids('hull').includes('bank_r'));
    const piv = ['bank_l', 'bank_r', ...DRONES].map((n) => byName[n].translation);
    near(piv[0][0], HINGE[0], `lod${lod} hinge x`, 1e-4); near(piv[0][1], HINGE[1], `lod${lod} hinge y`, 1e-4); near(Math.abs(piv[0][2]), HINGE[2], `lod${lod} hinge z`, 1e-4);
    near(piv[0][2], -piv[1][2], `lod${lod} mirrored hinges`, 1e-6);
    if (first) piv.forEach((p, k) => p.forEach((v, j) => near(v, first[k][j], `lod${lod} pivot ${k}`, 1e-6)));
    else first = piv;
  }
});
