// The tank models (tools/blender/kit/tanks.py): a light and a heavy tank, the same for both sides
// (painted per side at runtime), each a near and a far GLB in the kit conventions (glTF Y-up, metres, one
// material, vertex colours, no textures, POSITION, NORMAL, COLOR_0, _PART). The nodes: `hull`
// (hull, tracks and everything fixed to them), `turret` (a child of `hull`, its origin on the
// turret ring), `gun` (a child of `turret`, its origin at the mantlet) and the empty `muzzle` (a
// child of `gun`, at the barrel's tip). Front is +X; the base is at y = 0.
//
// "Length" in the brief's table is the hull's length with its tracks (what the 7 m tank of
// LOOK_AND_FEEL.md describes; the sim's body radius is half of it); the gun overhangs the nose on
// top of it, the heavy's by about 1.2 m so neighbours' guns stay out of each other in 8 m slots.
// The muzzle matches src/sim/rules.js muzzleForward and muzzleHeight, where shells start.
// The base building (tools/blender/kit/base_hq.py, base_hq near and far) gets the same file
// checks and its footprint is level.js BASE_HQ.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { RULES } from '../src/sim/rules.js';
import { BASE_HQ } from '../src/world/level.js';

const MODELS = fileURLToPath(new URL('../assets/models/', import.meta.url));
const KINDS = {
  light: { length: [5.4, 5.8], maxWidth: 3.1, near: 4000, far: 800 },
  heavy: { length: [7.0, 7.4], maxWidth: 3.8, near: 4500, far: 800, rebuilt: 3000 },
  salvage: { length: [6.0, 6.4], maxWidth: 3.3, near: 4000, far: 800 },
  buggy: { length: [3.4, 4.0], maxWidth: 2.2, near: 2500, far: 500 },
  artillery: { length: [7.0, 7.4], maxWidth: 3.3, near: 3000, far: 600 }, // the Scorpion (story 01): a six-wheeled truck, legs folded
};
const ATTRIBUTES = ['COLOR_0', 'NORMAL', 'POSITION', '_PART'];

/** {json, bin} of a GLB file. */
function readGlb(path) {
  const data = readFileSync(path);
  assert.equal(data.readUInt32LE(0), 0x46546c67, `${path} is not a GLB`);
  let off = 12;
  let json = null;
  let bin = null;
  while (off < data.length) {
    const len = data.readUInt32LE(off);
    const type = data.readUInt32LE(off + 4);
    const chunk = data.subarray(off + 8, off + 8 + len);
    if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'));
    else if (type === 0x004e4942) bin = chunk;
    off += 8 + len;
  }
  return { json, bin };
}

/**
 * A model's summary: per node name {parent, world (translation composed up the parent chain),
 * mesh: {tris, attributes, min, max} | null}, plus the whole model's min, max and triangles
 * (glTF axes). The nodes carry translations only (checked).
 */
function model(name) {
  const path = `${MODELS}${name}.glb`;
  assert.ok(existsSync(path), `assets/models/${name}.glb is missing`);
  const glb = readGlb(path);
  const { json } = glb;
  const parent = new Map();
  json.nodes.forEach((n, i) => (n.children ?? []).forEach((c) => parent.set(c, i)));
  const world = (i) => {
    const t = json.nodes[i].translation ?? [0, 0, 0];
    if (!parent.has(i)) return t.slice();
    const p = world(parent.get(i));
    return [p[0] + t[0], p[1] + t[1], p[2] + t[2]];
  };
  const out = { parts: new Set(), nodes: {}, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0,
    materials: (json.materials ?? []).length, textures: (json.textures ?? []).length + (json.images ?? []).length };
  json.nodes.forEach((n, i) => {
    const node = { parent: parent.has(i) ? json.nodes[parent.get(i)].name : null, world: world(i), mesh: null,
      rotation: n.rotation ?? null, scale: n.scale ?? null, matrix: n.matrix ?? null };
    if (n.mesh !== undefined) {
      const m = { tris: 0, attributes: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      for (const prim of json.meshes[n.mesh].primitives) {
        m.attributes.push(Object.keys(prim.attributes).sort());
        const acc = json.accessors[prim.attributes._PART], view = json.bufferViews[acc.bufferView];
        const at = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0), stride = view.byteStride ?? 4;
        for (let i = 0; i < acc.count; i++) out.parts.add(glb.bin.readFloatLE(at + i * stride));
        const pos = json.accessors[prim.attributes.POSITION];
        for (let k = 0; k < 3; k++) {
          m.min[k] = Math.min(m.min[k], pos.min[k] + node.world[k]);
          m.max[k] = Math.max(m.max[k], pos.max[k] + node.world[k]);
        }
        m.tris += (prim.indices !== undefined ? json.accessors[prim.indices].count : pos.count) / 3;
      }
      for (let k = 0; k < 3; k++) {
        out.min[k] = Math.min(out.min[k], m.min[k]);
        out.max[k] = Math.max(out.max[k], m.max[k]);
      }
      out.tris += m.tris;
      node.mesh = m;
    }
    out.nodes[n.name] = node;
  });
  return out;
}

const close = (a, b, eps = 1e-4) => a.every((v, i) => Math.abs(v - b[i]) <= eps);

{
  for (const [kind, spec] of Object.entries(KINDS)) {
    const base = `tank_${kind}`;

    test(`tanks: ${base} (near and far) has hull, turret on the hull, gun on the turret and an empty muzzle`, () => {
      for (const name of [base, `${base}_far`]) {
        const m = model(name);
        for (const n of ['hull', 'turret', 'gun', 'muzzle']) assert.ok(m.nodes[n], `${name} has no node ${n}`);
        assert.equal(m.nodes.hull.parent, null, `${name}: hull is a root node`);
        assert.equal(m.nodes.turret.parent, 'hull', `${name}: turret is a child of hull`);
        assert.equal(m.nodes.gun.parent, 'turret', `${name}: gun is a child of turret`);
        assert.equal(m.nodes.muzzle.parent, 'gun', `${name}: muzzle is a child of gun`);
        assert.equal(m.nodes.muzzle.mesh, null, `${name}: muzzle is an empty`);
        for (const n of ['hull', 'turret', 'gun']) assert.ok(m.nodes[n].mesh, `${name}: ${n} has a mesh`);
        for (const [n, node] of Object.entries(m.nodes)) {
          assert.ok(!node.rotation && !node.scale && !node.matrix, `${name}: node ${n} carries only a translation`);
        }
        assert.deepEqual(m.nodes.hull.world, [0, 0, 0], `${name}: hull at the origin`);
      }
    });

    test(`tanks: ${base} uses one material, no textures, and POSITION, NORMAL, COLOR_0 and _PART`, () => {
      for (const name of [base, `${base}_far`]) {
        const m = model(name);
        assert.equal(m.materials, 1, `${name} materials`);
        assert.equal(m.textures, 0, `${name} textures`);
        for (const n of ['hull', 'turret', 'gun']) {
          for (const a of m.nodes[n].mesh.attributes) assert.deepEqual(a, ATTRIBUTES, `${name} ${n} attributes`);
        }
      }
    });

    test(`tanks: ${base} keeps to ${spec.near} triangles near and ${spec.far} far`, () => {
      const near = model(base);
      const far = model(`${base}_far`);
      assert.ok(near.tris <= spec.near, `near ${near.tris} triangles`);
      assert.ok(far.tris <= spec.far, `far ${far.tris} triangles`);
      console.log(`# ${base}: near ${near.tris}, far ${far.tris} triangles`);
    });

    // the smooth-units rebuild (bevels, round wheels, linked tracks) spends about 1.4x the old
    // triangles; a kind that has been rebuilt names the floor its near model must clear
    if (spec.rebuilt) {
      test(`tanks: ${base} near has at least 1.4× the triangles of before`, () => {
        const near = model(base);
        assert.ok(near.tris > spec.rebuilt, `near ${near.tris} triangles, want more than ${spec.rebuilt}`);
      });
    }

    test(`tanks: ${base} hull with tracks is ${spec.length[0]}-${spec.length[1]} m long, at most ${spec.maxWidth} m wide, base on y = 0, front +X`, () => {
      const m = model(base);
      const h = m.nodes.hull.mesh;
      const length = h.max[0] - h.min[0];
      const width = m.max[2] - m.min[2];
      assert.ok(length >= spec.length[0] && length <= spec.length[1], `hull length ${length.toFixed(2)} m`);
      assert.ok(width <= spec.maxWidth, `width ${width.toFixed(2)} m`);
      assert.ok(Math.abs(m.min[1]) <= 0.02, `base at y = ${m.min[1].toFixed(3)}`);
      assert.ok(Math.abs(h.max[0] + h.min[0]) <= 0.6, 'the hull is centred on the origin along x');
      assert.ok(Math.abs(m.max[2] + m.min[2]) <= 0.05, 'the model is centred on the origin along z');
      const muzzle = m.nodes.muzzle.world;
      if (kind !== 'salvage' && kind !== 'artillery') { // the salvage tank's hook hangs over the cab, the Scorpion's pod lies on its bed: own tests below
      if (kind !== 'buggy') assert.ok(muzzle[0] > h.max[0], // the buggy's gun stands on a ring above the cage, not past the nose
        `the gun points along +X, past the nose (muzzle x ${muzzle[0].toFixed(2)})`);
      assert.ok(Math.abs(muzzle[0] - m.nodes.gun.mesh.max[0]) <= 0.05, 'the muzzle is at the barrel tip');
      assert.ok(Math.abs(muzzle[2]) <= 0.01, 'the muzzle is on the centre line');
      }
      const ring = m.nodes.turret.world;
      assert.ok(Math.abs(ring[2]) <= 0.01 && ring[1] > 0.8, `the turret pivot is on the centre line, on the deck (${ring.map((v) => v.toFixed(2))})`);
      console.log(`# ${base}: hull ${length.toFixed(2)} m, overall ${(m.max[0] - m.min[0]).toFixed(2)} x ${width.toFixed(2)} x ${m.max[1].toFixed(2)} m`);
    });

    test(`tanks: ${base}_far keeps the near box within 5 % and the same pivots`, () => {
      const near = model(base);
      const far = model(`${base}_far`);
      for (let i = 0; i < 3; i++) {
        const sn = near.max[i] - near.min[i];
        const sf = far.max[i] - far.min[i];
        assert.ok(Math.abs(sf - sn) <= 0.05 * sn, `${'xyz'[i]} extent far ${sf.toFixed(2)} vs near ${sn.toFixed(2)}`);
        assert.ok(Math.abs(far.min[i] - near.min[i]) <= 0.05 * sn, `${'xyz'[i]} min far ${far.min[i].toFixed(2)} vs near ${near.min[i].toFixed(2)}`);
      }
      for (const n of ['turret', 'gun', 'muzzle']) {
        assert.ok(close(far.nodes[n].world, near.nodes[n].world), `${n} far ${far.nodes[n].world} vs near ${near.nodes[n].world}`);
      }
    });
  }

  test('tanks: the heavy is bigger than the light and has the long gun, overhanging the nose by about 1.2 m', () => {
    const light = model('tank_light');
    const heavy = model('tank_heavy');
    const reach = (m) => m.nodes.muzzle.world[0] - m.nodes.turret.world[0];
    const overhang = (m) => m.nodes.muzzle.world[0] - m.nodes.hull.mesh.max[0];
    assert.ok(reach(heavy) >= 1.5 * reach(light), `gun reach heavy ${reach(heavy).toFixed(2)} vs light ${reach(light).toFixed(2)} m`);
    assert.ok(overhang(heavy) >= 1.0 && overhang(heavy) <= 1.4, `the heavy's gun overhangs the nose by ${overhang(heavy).toFixed(2)} m`);
    assert.ok(overhang(light) <= 0.8, `the light's gun overhangs the nose by ${overhang(light).toFixed(2)} m`);
    const hullLength = (m) => m.nodes.hull.mesh.max[0] - m.nodes.hull.mesh.min[0];
    assert.ok(hullLength(heavy) >= hullLength(light) + 1.2,
      `hull length heavy ${hullLength(heavy).toFixed(2)} vs light ${hullLength(light).toFixed(2)} m`);
    const width = (m) => m.max[2] - m.min[2];
    assert.ok(width(heavy) >= width(light) + 0.3, `width heavy ${width(heavy).toFixed(2)} vs light ${width(light).toFixed(2)} m`);
  });
}

test('tanks: the muzzles are where the sim starts its shells (RULES muzzleForward and muzzleHeight, within 0.15 m)', () => {
  for (const kind of Object.keys(KINDS).filter((k) => k !== 'salvage' && k !== 'artillery')) { // the salvage tank has no muzzle fields; the Scorpion's is the raised pod (below)
    const m = model(`tank_${kind}`).nodes.muzzle.world; // forward along x from the hull centre, up along y
    assert.ok(Math.abs(m[0] - RULES[kind].muzzleForward) <= 0.15, `${kind}: muzzle ${m[0].toFixed(2)} m forward, RULES ${RULES[kind].muzzleForward}`);
    assert.ok(Math.abs(m[1] - RULES[kind].muzzleHeight) <= 0.15, `${kind}: muzzle ${m[1].toFixed(2)} m up, RULES ${RULES[kind].muzzleHeight}`);
  }
});

/** [[x, y, z, part]] of every vertex of node `nodeName`'s mesh in `name` (node frame, glTF axes). */
function vertices(name, nodeName) {
  const { json, bin } = readGlb(`${MODELS}${name}.glb`);
  const node = json.nodes.find((n) => n.name === nodeName);
  const out = [];
  for (const prim of json.meshes[node.mesh].primitives) {
    const read = (index, k) => {
      const acc = json.accessors[index], view = json.bufferViews[acc.bufferView];
      const at = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0), stride = view.byteStride ?? 4 * k;
      return (i, c) => bin.readFloatLE(at + i * stride + 4 * c);
    };
    const pos = read(prim.attributes.POSITION, 3), part = read(prim.attributes._PART, 1);
    for (let i = 0; i < json.accessors[prim.attributes.POSITION].count; i++) out.push([pos(i, 0), pos(i, 1), pos(i, 2), part(i, 0)]);
  }
  return out;
}

test('tanks: the light (near) runs on eight wheels, four a side, evenly spaced (the sheet: no gap between pairs)', () => {
  // the wheels are _PART 1; on each side (glTF z > 0.5 or < -0.5) their lowest vertices (within 0.15 m of the
  // ground) fall into one cluster per wheel along x, centred on its hub
  const hull = vertices('tank_light', 'hull');
  for (const sign of [1, -1]) {
    const xs = hull.filter((v) => v[3] === 1 && sign * v[2] > 0.5 && v[1] < 0.15).map((v) => v[0]).sort((a, b) => a - b);
    const clusters = [[xs[0], xs[0]]];
    for (const x of xs.slice(1)) {
      if (x - clusters.at(-1)[1] > 0.3) clusters.push([x, x]);
      else clusters.at(-1)[1] = x;
    }
    assert.equal(clusters.length, 4, `wheels on side ${sign}: ${clusters.map((c) => c.map((v) => v.toFixed(2)).join('..')).join(', ')}`);
    const centres = clusters.map(([lo, hi]) => (lo + hi) / 2);
    const gaps = centres.slice(1).map((c, i) => c - centres[i]);
    const mean = gaps.reduce((x, y) => x + y, 0) / gaps.length;
    assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 0.1 * mean, `side ${sign}: wheel spacing ${gaps.map((g) => g.toFixed(2)).join(', ')} m`);
  }
});

test('tanks: the salvage tank has a gun node that is the crane jib: the muzzle (hook) is above the hull and ahead of the turret ring', () => {
  const m = model('tank_salvage');
  const ring = m.nodes.turret.world, hook = m.nodes.muzzle.world;
  assert.ok(hook[0] > ring[0] + 1.0, `hook ${hook[0].toFixed(2)} m forward, turret ring at ${ring[0].toFixed(2)}`);
  assert.ok(hook[1] > m.nodes.hull.mesh.max[1], `hook ${hook[1].toFixed(2)} m up, hull top at ${m.nodes.hull.mesh.max[1].toFixed(2)}`);
});

test('tanks: the Scorpion has four legs on the hull at their hinges, the pod (gun) on the turntable, the muzzle at the tube mouths', async () => {
  const { LEG_SWING } = await import('../src/render/artillery_pose.js');
  for (const name of ['tank_artillery', 'tank_artillery_far']) {
    const m = model(name);
    for (const leg of ['leg_fl', 'leg_fr', 'leg_rl', 'leg_rr']) {
      const n = m.nodes[leg];
      assert.ok(n && n.mesh && n.parent === 'hull', `${name}: ${leg} is a mesh on the hull`);
      assert.ok(Math.abs(Math.abs(n.world[2]) - 1.43) < 0.01 && Math.abs(n.world[1] - 1.0) < 0.01, `${name}: ${leg} hinges at the bed's side, 1 m up`);
      const len = n.mesh.max[1] - n.world[1]; // folded straight up: the foot pad's top LEG_LEN (1.18) above the hinge
      assert.ok(Math.abs(Math.PI - Math.acos(1.0 / len) - LEG_SWING) < 0.02, `${name}: ${leg} swung by LEG_SWING puts its foot on the ground (${len.toFixed(2)} m)`);
    }
    assert.ok(Math.abs(m.nodes.muzzle.world[0] - m.nodes.gun.mesh.max[0]) <= 0.05, `${name}: the muzzle is at the tube mouths`);
  }
});

test('tanks: the Scorpion\'s raised muzzle is where the sim starts its rockets (RULES.artillery muzzleForward from the hull centre along the turret, muzzleHeight; within 0.2 m)', async () => {
  const { LAUNCH_PITCH } = await import('../src/render/artillery_pose.js');
  if (!RULES.artillery) return; // the sim's kind lands with story 01
  const m = model('tank_artillery').nodes;
  const ring = m.turret.world, gun = m.gun.world, tip = m.muzzle.world;
  const dx = tip[0] - gun[0], dy = tip[1] - gun[1], c = Math.cos(LAUNCH_PITCH), s = Math.sin(LAUNCH_PITCH);
  const fwd = gun[0] - ring[0] + dx * c - dy * s, up = gun[1] + dx * s + dy * c;
  assert.ok(Math.abs(fwd - RULES.artillery.muzzleForward) <= 0.2, `forward ${fwd.toFixed(2)} m from the turntable, RULES ${RULES.artillery.muzzleForward}`);
  assert.ok(Math.abs(up - RULES.artillery.muzzleHeight) <= 0.2, `height ${up.toFixed(2)} m, RULES ${RULES.artillery.muzzleHeight}`);
});

test('tanks: every tank model uses only _PART 0..6; the side paint (0, 2, 3, 4, 6) and own colours (1, 5)', () => {
  for (const kind of Object.keys(KINDS)) for (const name of [`tank_${kind}`, `tank_${kind}_far`]) {
    for (const p of model(name).parts) assert.ok([0, 1, 2, 3, 4, 5, 6].includes(p), `${name} _PART ${p}`);
  }
  for (const name of ['tank_salvage', 'tank_salvage_far']) {
    const parts = model(name).parts;
    for (const p of [0, 2, 3, 6]) assert.ok(parts.has(p), `${name} has painted part ${p}`);
  }
});

test('tanks: no faction models are left', () => {
  for (const f of ['fleet', 'mountain']) for (const k of Object.keys(KINDS)) {
    assert.ok(!existsSync(`${MODELS}tank_${f}_${k}.glb`), `tank_${f}_${k}.glb is still there`);
  }
});

test('base: base_hq (near and far) is the base node plus the launcher node in the kit format, its footprint BASE_HQ, near and far boxes alike', () => {
  const near = model('base_hq'), far = model('base_hq_far');
  for (const [name, m, limit] of [['base_hq', near, 3500], ['base_hq_far', far, 700]]) {
    assert.deepEqual(Object.keys(m.nodes), ['base', 'launcher'], `${name} nodes`);
    assert.equal(m.materials, 1, `${name} materials`);
    assert.equal(m.textures, 0, `${name} textures`);
    for (const n of ['base', 'launcher']) for (const a of m.nodes[n].mesh.attributes) assert.deepEqual(a, ATTRIBUTES, `${name} ${n} attributes`);
    assert.ok(m.tris <= limit, `${name}: ${m.tris} triangles`);
    console.log(`# ${name}: ${m.tris} triangles`);
  }
  // the floor's footprint: 12 m along x (front +X), 16 m along z, centred; the plinth's earth
  // sides spread under it, below y = 0
  for (const [i, size] of [[0, BASE_HQ.length], [2, BASE_HQ.width]]) {
    assert.ok(near.max[i] - near.min[i] >= size && near.max[i] - near.min[i] <= size + 2, `${'xyz'[i]} extent ${(near.max[i] - near.min[i]).toFixed(2)} vs ${size}`);
    assert.ok(Math.abs(near.max[i] + near.min[i]) <= 0.05, `centred along ${'xyz'[i]}`);
  }
  assert.ok(near.min[1] < -1, `the plinth reaches below the floor (${near.min[1].toFixed(2)})`);
  for (let i = 0; i < 3; i++) {
    const sn = near.max[i] - near.min[i], sf = far.max[i] - far.min[i];
    assert.ok(Math.abs(sf - sn) <= 0.05 * sn && Math.abs(far.min[i] - near.min[i]) <= 0.05 * sn, `${'xyz'[i]} far [${far.min[i].toFixed(2)}, ${far.max[i].toFixed(2)}] vs near [${near.min[i].toFixed(2)}, ${near.max[i].toFixed(2)}]`);
  }
});

test('turrets: the barrel tips of the models are where the view draws building shots from (combat_fx BARREL)', async () => {
  const { BARREL, barrelTip } = await import('../src/render/combat_fx.js');
  for (const [name, want] of [['turret_gun', BARREL.gun], ['turret_rocket', BARREL.rocket]]) {
    const tip = model(name).nodes.head.mesh.max[0]; // the head's mesh is in the head's frame: forward along x from the yaw axis
    assert.ok(Math.abs(tip - want) <= 0.25, `${name}: barrel tip ${tip.toFixed(2)} m forward, view ${want}`);
  }
  const level = barrelTip({ x: 0, y: 0, z: 0, to: { x: 30, y: 0, z: 0 }, arc: 9 }, 'gunTurret'), up = barrelTip({ x: 0, y: 0, z: 0, to: { x: 30, y: 0, z: 0 }, arc: 9 }, 'hq');
  assert.equal(barrelTip({ x: 0, y: 0, z: 0 }, 'hq'), null, 'no target: no tip');
  assert.equal(barrelTip({ x: 0, y: 0, z: 0, to: { x: 1, y: 0, z: 0 } }, 'light'), null, 'a tank has no tip offset');
  assert.ok(Math.abs(level.x - BARREL.gun) < 1e-9 && level.y === 0 && Math.abs(level.z) < 1e-9, 'a gun points level along the shot, whatever the arc');
  assert.ok(up.y > 1.06 && up.x < BARREL.rocket, 'a rocket tips up with its launch pitch, the HQ launcher stands higher');
});

test('base: the HQ launcher is drawn HQ_LAUNCHER_RAISE above where the sim starts its rockets (model launcher node + trunnion 2.25 + tube 0.45 - RULES.hq.defence.muzzleHeight)', async () => {
  const { HQ_LAUNCHER_RAISE } = await import('../src/render/combat_fx.js');
  const pivot = model('base_hq').nodes.launcher.world[1];
  assert.ok(Math.abs(pivot + 2.25 + 0.45 - RULES.hq.defence.muzzleHeight - HQ_LAUNCHER_RAISE) <= 0.06, `launcher pivot ${pivot.toFixed(2)} m, raise ${HQ_LAUNCHER_RAISE}`);
});
