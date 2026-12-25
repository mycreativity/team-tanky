// The tank models (tools/blender/kit/tanks.py): a light and a heavy tank, the same for both sides
// (painted per side at runtime), each a near and a far GLB in the kit conventions (glTF Y-up, metres, one
// material, vertex colours, no textures, POSITION, NORMAL, COLOR_0, _PART). The nodes: `hull`
// (hull, tracks and everything fixed to them), `turret` (a child of `hull`, its origin on the
// turret ring), `gun` (a child of `turret`, its origin at the mantlet) and the empty `muzzle` (a
// child of `gun`, at the barrel's tip). Front is +X; the base is at y = 0.
//
// "Length" in the brief's table is the hull's length with its tracks (what the 7 m tank of
// wiki Art-Look-And-Feel describes; the sim's body radius is half of it); the gun overhangs the nose on
// top of it, the heavy's by about 1.2 m so neighbours' guns stay out of each other in 8 m slots.
// The muzzle matches src/sim/rules.js muzzleForward and muzzleHeight, where shells start.
// The base building (tools/blender/kit/power_buildings.py, base_hq_lod1 to _lod3) gets the same file
// checks and its footprint is structures.js STRUCTURES.hq.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { UNITS, BUILDINGS, RETIRED, hasLod3, modelName, maskName } from '../src/render/model_files.js';
import { RULES } from '../src/sim/rules.js';
import { STRUCTURES } from '../src/sim/structures.js';
import { nodeVerticesFromGlb } from './helpers/glb_vertices.js';
import { closestOnTriangle, cross, mix, nodeTriangles, readMask, sampleMask } from './helpers/glb.js';

const MODELS = fileURLToPath(new URL('../assets/models/', import.meta.url));
// `near`, `mid`, `far`: the triangle limits of lod1, lod2 and the last level (tanks.py LIMITS, model_files.py LOD3). A model with an
// lod3 (#238, #252) has `mid` for its medium lod2 and `far` for its far lod3; one without has only `far`, its lod2.
// `plates`: per node and face (top, left +z, right -z, back -x in glTF axes) the smallest height in metres of its
// biggest number plate there (#111: a big tactical number on the roof, smaller ones on the sides and the back);
// `logos`: per node and face the smallest side in metres of its biggest logo plate (the side's logo, a decal; #174 made
// the roofs' and the Scorpion's pod's bigger)
const KINDS = {
  light: { length: [5.4, 5.8], maxWidth: 3.1, near: 4000, mid: 1600, far: 800, rebuilt: 1840, mask: true,
    plates: { 'hull top': 0.55, 'hull left': 0.4, 'hull right': 0.4, 'hull back': 0.33 }, logos: { 'hull top': 1.25, 'turret top': 0.34, 'turret left': 0.38, 'turret right': 0.38 } },
  heavy: { length: [7.0, 7.4], maxWidth: 3.8, near: 4500, mid: 1800, far: 800, rebuilt: 3000, mask: true,
    plates: { 'hull top': 0.55, 'hull back': 0.3 }, logos: { 'turret top': 1.3, 'turret left': 0.55, 'turret right': 0.55 } },
  salvage: { length: [6.0, 6.4], maxWidth: 3.3, near: 5500, mid: 2000, far: 700, accent: true, mask: true, // the Mule (#241): a six-wheeled builder truck; the player's colour as small accents (_PART 6)
    plates: { 'hull top': 0.5, 'turret left': 0.32, 'turret right': 0.32, 'hull back': 0.28 }, logos: { 'turret top': 0.6, 'hull left': 0.6, 'hull right': 0.6 } },
  buggy: { length: [3.4, 4.0], maxWidth: 2.2, near: 2500, mid: 1200, far: 500, accent: true, wear: 0.6, mask: true, // the Hare: a small MRAP since #376 (tools/blender/kit/buggy.py)
    plates: { 'hull left': 0.24, 'hull right': 0.24 }, logos: { 'hull top': 0.6 } },
  mortar: { length: [5.3, 5.7], maxWidth: 2.7, near: 3500, mid: 1400, far: 700, mask: true, // the Beetle (issue #139): a four-wheeled truck, the tube fixed at 60 degrees
    plates: { 'hull top': 0.5, 'hull left': 0.3, 'hull right': 0.3, 'hull back': 0.3 }, logos: { 'hull top': 0.55, 'hull left': 0.42, 'hull right': 0.42 } },
  lynx: { length: [4.8, 5.2], maxWidth: 2.7, near: 4000, mid: 1400, far: 800, mask: true, // the Lynx (issue #140): the Bison's lighter cousin, narrow tracks, the turret ring on the origin
    plates: { 'hull top': 0.42, 'hull back': 0.26 }, logos: { 'turret top': 0.58, 'turret left': 0.34, 'turret right': 0.34 } },
  artillery: { length: [7.0, 7.4], maxWidth: 3.3, near: 4000, mid: 1800, far: 800, rebuilt: 3000, mask: true, // the Scorpion (story 01): a six-wheeled truck, legs folded
    plates: { 'hull top': 0.5, 'hull left': 0.38, 'hull right': 0.38, 'hull back': 0.32 }, logos: { 'gun top': 1.25, 'gun left': 0.8, 'gun right': 0.8 } },
  raider: { length: [3.6, 4.0], maxWidth: 2.5, near: 3500, mid: 1400, far: 700, accent: true, wear: 0.6, mask: true, rockets: 6, // the Fox (#429; tools/blender/kit/raider.py)
    plates: { 'gun left': 0.24, 'gun right': 0.24 }, logos: { 'gun top': 0.5 } },
};
const ATTRIBUTES = ['COLOR_0', 'NORMAL', 'POSITION', '_PART'];
// the plate cover check: barycentric points across a plate's triangle (inset from its edges), how far in front of it
// a face may not be (metres)
const COVER_SAMPLES = [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [0.45, 0.45, 0.1], [0.1, 0.45, 0.45], [0.45, 0.1, 0.45]];
const COVER_REACH = 0.04;
/** Distance along unit `dir` from `o` to triangle `p` (Moller-Trumbore, either facing), or null. */
function rayHit(o, dir, p) {
  const e1 = [0, 1, 2].map((k) => p[1][k] - p[0][k]), e2 = [0, 1, 2].map((k) => p[2][k] - p[0][k]);
  const h = cross(dir, e2), a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
  if (Math.abs(a) < 1e-12) return null;
  const s = [0, 1, 2].map((k) => o[k] - p[0][k]), u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / a;
  if (u < 0 || u > 1) return null;
  const q = cross(s, e1), v = (dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]) / a;
  if (v < 0 || u + v > 1) return null;
  const d = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / a;
  return d > 0 ? d : null;
}
// kinds with a paint mask (tools/blender/kit/paint_mask.py) also carry TEXCOORD_0 (into the mask)
// and TEXCOORD_1 (the number plates: u 0..2 across two digit slots; the logo plates: u 4..5; v 0..1 up; (-1, -1) elsewhere)
const ATTRIBUTES_MASKED = ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0', 'TEXCOORD_1', '_PART'];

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
    const base = modelName(UNITS, kind, 1), farName = modelName(UNITS, kind, 2), lod3Name = modelName(UNITS, kind, 3);
    const three = hasLod3(UNITS, kind) || RETIRED[UNITS].includes(kind), levels = [base, farName, ...(three ? [lod3Name] : [])]; // the match levels, near first

    test(`tanks: ${base} (every match level) has hull, turret on the hull, gun on the turret and an empty muzzle`, () => {
      for (const name of levels) {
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

    test(`tanks: ${base} uses one material, no textures, and POSITION, NORMAL, COLOR_0 and _PART${spec.mask ? ', TEXCOORD_0 and TEXCOORD_1' : ''}`, () => {
      for (const name of levels) {
        const m = model(name);
        assert.equal(m.materials, 1, `${name} materials`);
        assert.equal(m.textures, 0, `${name} textures`);
        // every mesh of a kind (the Scorpion's legs too) carries the same set: three merges turret and
        // gun only when both have TEXCOORD_1 (mergeGeometries)
        for (const [n, node] of Object.entries(m.nodes)) {
          if (!node.mesh) continue;
          for (const a of node.mesh.attributes) assert.deepEqual(a, spec.mask ? ATTRIBUTES_MASKED : ATTRIBUTES, `${name} ${n} attributes`);
        }
      }
    });

    test(`tanks: ${base} keeps to ${spec.near} triangles near, ${three ? `${spec.mid} medium and ${spec.far} far` : `${spec.far} far`}`, () => {
      const near = model(base);
      const far = model(three ? lod3Name : farName);
      assert.ok(near.tris <= spec.near, `near ${near.tris} triangles`);
      assert.ok(far.tris <= spec.far, `far ${far.tris} triangles`);
      if (three) {
        const mid = model(farName);
        assert.ok(mid.tris <= spec.mid, `medium ${mid.tris} triangles`);
        assert.ok(mid.tris >= 0.25 * near.tris && mid.tris <= 0.5 * near.tris, `medium ${mid.tris} triangles is about 40 % of near ${near.tris}`);
        assert.ok(mid.tris > far.tris, `medium ${mid.tris} has more triangles than far ${far.tris}`);
      }
      console.log(`# ${base}: near ${near.tris}, ${three ? `medium ${model(farName).tris}, ` : ''}far ${far.tris} triangles`);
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
      if (kind !== 'salvage' && kind !== 'artillery' && kind !== 'mortar' && kind !== 'raider') { // the salvage tank's hook hangs over the cab, the Scorpion's pod lies on its bed, the Beetle's tube points up: own tests below; the Fox's launcher stands behind the cab: raider_pose.test.js
      if (kind !== 'buggy') assert.ok(muzzle[0] > h.max[0], // the Hare's gun stands in a ring on the roof, not past the nose
        `the gun points along +X, past the nose (muzzle x ${muzzle[0].toFixed(2)})`);
      assert.ok(Math.abs(muzzle[0] - m.nodes.gun.mesh.max[0]) <= 0.05, 'the muzzle is at the barrel tip');
      assert.ok(Math.abs(muzzle[2]) <= 0.01, 'the muzzle is on the centre line');
      }
      const ring = m.nodes.turret.world;
      assert.ok(Math.abs(ring[2]) <= 0.01 && ring[1] > 0.8, `the turret pivot is on the centre line, on the deck (${ring.map((v) => v.toFixed(2))})`);
      console.log(`# ${base}: hull ${length.toFixed(2)} m, overall ${(m.max[0] - m.min[0]).toFixed(2)} x ${width.toFixed(2)} x ${m.max[1].toFixed(2)} m`);
    });

    for (const farLevel of levels.slice(1)) test(`tanks: ${farLevel} keeps the near box within 5 % and the same pivots`, () => {
      const near = model(base);
      const far = model(farLevel);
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
    const light = model(modelName(UNITS, 'light', 1));
    const heavy = model(modelName(UNITS, 'heavy', 1));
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

test('tanks: the Lynx is the Bison\'s lighter cousin (owner, #140: it must read lighter and smaller next to it): shorter, narrower, lower, a thinner and shorter gun, fewer triangles; its turret ring on the origin', () => {
  const lynx = model(modelName(UNITS, 'lynx', 1)), heavy = model(modelName(UNITS, 'heavy', 1));
  const hullLength = (m) => m.nodes.hull.mesh.max[0] - m.nodes.hull.mesh.min[0];
  const width = (m) => m.max[2] - m.min[2];
  const reach = (m) => m.nodes.muzzle.world[0] - m.nodes.turret.world[0];
  const bore = (m) => m.nodes.gun.mesh.max[1] - m.nodes.gun.mesh.min[1]; // the gun's thickest part, its root
  assert.ok(hullLength(lynx) <= 0.75 * hullLength(heavy), `hull length Lynx ${hullLength(lynx).toFixed(2)} vs Bison ${hullLength(heavy).toFixed(2)} m`);
  assert.ok(width(lynx) <= 0.75 * width(heavy), `width Lynx ${width(lynx).toFixed(2)} vs Bison ${width(heavy).toFixed(2)} m`);
  assert.ok(lynx.nodes.gun.world[1] <= heavy.nodes.gun.world[1] - 0.15, `gun height Lynx ${lynx.nodes.gun.world[1].toFixed(2)} vs Bison ${heavy.nodes.gun.world[1].toFixed(2)} m`);
  assert.ok(bore(lynx) <= 0.65 * bore(heavy), `gun root Lynx ${bore(lynx).toFixed(2)} vs Bison ${bore(heavy).toFixed(2)} m`);
  assert.ok(reach(lynx) <= 0.8 * reach(heavy), `gun reach Lynx ${reach(lynx).toFixed(2)} vs Bison ${reach(heavy).toFixed(2)} m`);
  assert.ok(lynx.tris < heavy.tris && model(modelName(UNITS, 'lynx', 2)).tris <= model(modelName(UNITS, 'heavy', 2)).tris, 'no more triangles than the Bison');
  for (const name of [modelName(UNITS, 'lynx', 1), modelName(UNITS, 'lynx', 2)]) {
    const n = model(name).nodes;
    assert.ok(Math.abs(n.turret.world[0]) < 1e-4 && Math.abs(n.turret.world[2]) < 1e-4, `${name}: the turret ring on the origin (the sim turns the muzzle about the unit's centre)`);
  }
});

test('tanks: the muzzles are where the sim starts its shells (RULES muzzleForward and muzzleHeight, within 0.15 m)', () => {
  for (const kind of Object.keys(KINDS).filter((k) => k !== 'salvage' && k !== 'artillery' && k !== 'raider')) { // the salvage tank has no muzzle fields; the Scorpion's is the raised pod (below), the Fox's the lifted launcher (raider_pose.test.js)
    const m = model(modelName(UNITS, kind, 1)).nodes.muzzle.world; // forward along x from the hull centre, up along y
    assert.ok(Math.abs(m[0] - RULES[kind].muzzleForward) <= 0.15, `${kind}: muzzle ${m[0].toFixed(2)} m forward, RULES ${RULES[kind].muzzleForward}`);
    assert.ok(Math.abs(m[1] - RULES[kind].muzzleHeight) <= 0.15, `${kind}: muzzle ${m[1].toFixed(2)} m up, RULES ${RULES[kind].muzzleHeight}`);
  }
});

test('tanks: the Beetle\'s mortar tube stands on the turntable over the hull centre, raised about 60 degrees toward the front, the muzzle at its mouth above the cab', () => {
  for (const name of [modelName(UNITS, 'mortar', 1), modelName(UNITS, 'mortar', 2)]) {
    const m = model(name), n = m.nodes;
    assert.ok(Math.abs(n.turret.world[0]) < 1e-4, `${name}: the turntable on the origin (the sim turns the muzzle about the unit's centre)`);
    const dx = n.muzzle.world[0] - n.gun.world[0], dy = n.muzzle.world[1] - n.gun.world[1];
    const el = Math.atan2(dy, dx) * 180 / Math.PI;
    assert.ok(el >= 55 && el <= 65 && Math.abs(n.muzzle.world[2]) <= 0.01, `${name}: the tube rises ${el.toFixed(1)} degrees along +X on the centre line`);
    assert.ok(Math.hypot(dx, dy) >= 1.6 && Math.hypot(dx, dy) <= 2.2, `${name}: a short tube (${Math.hypot(dx, dy).toFixed(2)} m)`);
    // the mouth's rim leans past its centre by the tube's radius times cos 60: the muzzle lies just under the gun's top
    assert.ok(n.muzzle.world[1] >= n.gun.mesh.max[1] - 0.15 && n.muzzle.world[1] <= n.gun.mesh.max[1], `${name}: the muzzle at the tube's mouth (${n.muzzle.world[1].toFixed(2)}, gun top ${n.gun.mesh.max[1].toFixed(2)})`);
    assert.ok(n.muzzle.world[1] > 3, `${name}: the mouth stands well above the cab roof (${n.muzzle.world[1].toFixed(2)} m)`);
  }
});

test('tanks: the light (near) runs on eight wheels, four a side, evenly spaced (the sheet: no gap between pairs)', () => {
  // the wheels are _PART 1; on each side (glTF z > 0.5 or < -0.5) their lowest vertices (within 0.15 m of the
  // ground) fall into one cluster per wheel along x, centred on its hub
  const hull = nodeVerticesFromGlb(modelName(UNITS, 'light', 1), 'hull');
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
  const m = model(modelName(UNITS, 'salvage', 1));
  const ring = m.nodes.turret.world, hook = m.nodes.muzzle.world;
  assert.ok(hook[0] > ring[0] + 1.0, `hook ${hook[0].toFixed(2)} m forward, turret ring at ${ring[0].toFixed(2)}`);
  assert.ok(hook[1] > m.nodes.hull.mesh.max[1], `hook ${hook[1].toFixed(2)} m up, hull top at ${m.nodes.hull.mesh.max[1].toFixed(2)}`);
});

test('tanks: the Scorpion has four legs on the hull at their hinges, the pod (gun) on the turntable, the muzzle at the tube mouths', async () => {
  const { LEG_SWING } = await import('../src/render/artillery_pose.js');
  for (const name of [modelName(UNITS, 'artillery', 1), modelName(UNITS, 'artillery', 2)]) {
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
  const m = model(modelName(UNITS, 'artillery', 1)).nodes;
  const ring = m.turret.world, gun = m.gun.world, tip = m.muzzle.world;
  const dx = tip[0] - gun[0], dy = tip[1] - gun[1], c = Math.cos(LAUNCH_PITCH), s = Math.sin(LAUNCH_PITCH);
  const fwd = gun[0] - ring[0] + dx * c - dy * s, up = gun[1] + dx * s + dy * c;
  assert.ok(Math.abs(fwd - RULES.artillery.muzzleForward) <= 0.2, `forward ${fwd.toFixed(2)} m from the turntable, RULES ${RULES.artillery.muzzleForward}`);
  assert.ok(Math.abs(up - RULES.artillery.muzzleHeight) <= 0.2, `height ${up.toFixed(2)} m, RULES ${RULES.artillery.muzzleHeight}`);
});

test('tanks: every tank model uses only _PART 0..7; the paint (0, 2, 3), fittings (4), own colours (1, 5) and the player\'s colour (6: the accents of the kinds made since #241), marked metal (7: the Mule\'s rims)', () => {
  for (const kind of Object.keys(KINDS)) for (const name of [modelName(UNITS, kind, 1), modelName(UNITS, kind, 2)]) {
    const rockets = Array.from({ length: KINDS[kind].rockets ?? 0 }, (_, k) => 11 + k); // the Fox's: 11 is rocket 1 (src/render/raider_pose.js)
    for (const p of model(name).parts) assert.ok([0, 1, 2, 3, 4, 5, 6, 7, ...rockets].includes(p), `${name} _PART ${p}`);
    assert.equal(model(name).parts.has(6), !!KINDS[kind].accent, `${name}: _PART 6 on the kinds with accents`);
  }
  for (const name of [modelName(UNITS, 'salvage', 1), modelName(UNITS, 'salvage', 2)]) {
    const parts = model(name).parts;
    for (const p of [0, 2, 3]) assert.ok(parts.has(p), `${name} has painted part ${p}`);
  }
});

test('models: the units and buildings are in folders (issue #197), none is left at the old flat paths', () => {
  const flat = readdirSync(MODELS).filter((f) => /^(tank_|base_hq|workshop|turret_)/.test(f));
  assert.deepEqual(flat, [], 'old flat model files');
  for (const [group, ids] of [[UNITS, Object.keys(KINDS)], [BUILDINGS, ['base_hq', 'ext_wheeled', 'ext_tracked', 'turret_gun', 'turret_rocket', 'plant']]]) {
    for (const id of ids) for (const f of [`${modelName(group, id, 1)}.glb`, `${modelName(group, id, 2)}.glb`, `${maskName(group, id, 1)}.png`]) assert.ok(existsSync(`${MODELS}${f}`), f);
  }
});

test('tanks: no faction models are left', () => {
  for (const f of ['fleet', 'mountain']) for (const k of Object.keys(KINDS)) {
    assert.ok(!existsSync(`${MODELS}tank_${f}_${k}.glb`), `tank_${f}_${k}.glb is still there`);
  }
});

test('base: base_hq (near and far) has its nodes (the yard\'s gantry and new Mule, the radar, the flag, the lit windows, near its doors), the launcher node (yaw) with its head (pitch) in the kit format with the mask\'s texture coordinates, its footprint STRUCTURES.hq, near and far boxes alike', () => {
  const near = model(modelName(BUILDINGS, 'base_hq', 1)), far = model(modelName(BUILDINGS, 'base_hq', 2));
  for (const [name, m, limit] of [[modelName(BUILDINGS, 'base_hq', 1), near, 8000], [modelName(BUILDINGS, 'base_hq', 2), far, 3000]]) {
    assert.deepEqual(Object.keys(m.nodes).sort(), ['base', ...(m === near ? ['door_build', 'door_repair', 'door_salvage'] : []), 'flag', 'gantry', 'launcher', 'launcher_head', 'lights', 'new_mule', ...(m === near ? ['opening_repair'] : []), 'radar'], `${name} nodes`);
    assert.equal(m.nodes.launcher_head.parent, 'launcher', `${name}: the head tips on the launcher`);
    assert.equal(m.materials, 1, `${name} materials`);
    assert.equal(m.textures, 0, `${name} textures`);
    for (const n of ['base', 'launcher', 'launcher_head']) for (const a of m.nodes[n].mesh.attributes) assert.deepEqual(a, ATTRIBUTES_MASKED, `${name} ${n} attributes`);
    assert.ok(m.tris <= limit, `${name}: ${m.tris} triangles`);
    console.log(`# ${name}: ${m.tris} triangles`);
  }
  // the floor's footprint: 12 m along x (front +X), 16 m along z, centred; the plinth's earth
  // sides spread under it, below y = 0
  for (const [i, size] of [[0, STRUCTURES.hq.length], [2, STRUCTURES.hq.width]]) {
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
    const tip = model(modelName(BUILDINGS, name, 1)).nodes.head.mesh.max[0]; // the head's mesh is in the head's frame: forward along x from the yaw axis
    assert.ok(Math.abs(tip - want) <= 0.25, `${name}: barrel tip ${tip.toFixed(2)} m forward, view ${want}`);
  }
  const level = barrelTip({ x: 0, y: 0, z: 0, to: { x: 30, y: 0, z: 0 }, arc: 9 }, 'gunTurret'), up = barrelTip({ x: 0, y: 0, z: 0, to: { x: 30, y: 0, z: 0 }, arc: 9 }, 'hq');
  assert.equal(barrelTip({ x: 0, y: 0, z: 0 }, 'hq'), null, 'no target: no tip');
  assert.equal(barrelTip({ x: 0, y: 0, z: 0, to: { x: 1, y: 0, z: 0 } }, 'light'), null, 'a tank has no tip offset');
  assert.ok(Math.abs(level.x - BARREL.gun) < 1e-9 && level.y === 0 && Math.abs(level.z) < 1e-9, 'a gun points level along the shot, whatever the arc');
  const { HQ_LAUNCHER_RAISE } = await import('../src/render/combat_fx.js');
  assert.ok(up.y > HQ_LAUNCHER_RAISE && up.x < BARREL.hq, 'a rocket tips up with its launch pitch from the HQ launcher\'s tubes');
});

test('base: the HQ launcher\'s tube mouths are where the view draws its rockets from: BARREL.hq forward of the yaw axis, HQ_LAUNCHER_RAISE above the sim\'s RULES.hq.defence.muzzleHeight (level, at rest)', async () => {
  const { BARREL, HQ_LAUNCHER_RAISE } = await import('../src/render/combat_fx.js');
  const m = model(modelName(BUILDINGS, 'base_hq', 1)), head = m.nodes.launcher_head;
  assert.ok(Math.abs(head.world[0] - m.nodes.launcher.world[0]) < 1e-4 && Math.abs(head.world[2] - m.nodes.launcher.world[2]) < 1e-4, 'the trunnion is over the yaw axis');
  const tip = head.mesh.max[0] - head.world[0];
  assert.ok(Math.abs(tip - BARREL.hq) <= 0.1, `tube mouths ${tip.toFixed(2)} m forward, view ${BARREL.hq}`);
  // the mouths: the head's triangles at its front, their mean height in the model
  const front = nodeTriangles(modelName(BUILDINGS, 'base_hq', 1), 'launcher_head').filter((t) => t.p.every((p) => p[0] > tip - 0.05));
  const y = front.reduce((a, t) => a + t.p.reduce((b, p) => b + p[1], 0) / 3, 0) / front.length + head.world[1];
  assert.ok(Math.abs(y - RULES.hq.defence.muzzleHeight - HQ_LAUNCHER_RAISE) <= 0.06, `tube mouths ${y.toFixed(2)} m up, raise ${HQ_LAUNCHER_RAISE}`);
});

// the grilles to look for per kind: boxes inside the slats (off the frame), glTF axes (x forward, y up, z = -Blender y)
const GRILLES = {
  heavy: [{ name: 'engine deck', min: [-3.15, 1.4, 0.35], max: [-2.35, 1.44, 0.9], facing: [0, 1, 0] }],
  light: [{ name: 'nose', min: [2.7, 1.2, -0.5], max: [2.9, 1.32, 0.5], facing: [1, 0, 0] },
    { name: 'engine deck', min: [0.55, 1.9, 0.4], max: [1.13, 2.0, 0.85], facing: [0, 1, 0] }],
  salvage: [{ name: 'cab nose', min: [3.05, 0.98, -0.55], max: [3.1, 1.16, 0.55], facing: [1, 0, 0] }],
  mortar: [{ name: 'cab nose', min: [2.85, 1.22, -0.4], max: [2.95, 1.42, 0.4], facing: [1, 0, 0] }],
  lynx: [{ name: 'engine deck', min: [-1.95, 1.3, 0.3], max: [-1.45, 1.34, 0.7], facing: [0, 1, 0] }],
  artillery: [{ name: 'cab nose', min: [3.5, 1.15, -0.45], max: [3.65, 1.35, 0.45], facing: [1, 0, 0] }],
};

// The paint mask (tools/blender/kit/paint_mask.py): one 512 x 512 opaque RGB PNG per masked kind next to
// its GLBs. R the camo zone (0, 128, 255), G markings (128 = none), B wear; no alpha (a decoder that
// premultiplies, WebKit, would wipe RGB under A 0): the number plates come from TEXCOORD_1 alone.
// TEXCOORD_0 is glTF's (v = 0 at the image's top row): the near model's islands in the top 384
// rows, the far model's in the bottom 128.
const PAINTED_PARTS = new Set([0, 2, 3]);
// camo only on the Bison, the Scorpion, the Jackal (owner, 10 December 2026), the Beetle (#139) and the Lynx (#140; tools/blender/kit/tanks.py CAMO_KINDS),
// since #111 in bands: large angular patches whose tones touch. The Mule uses R for its paint by part and place
// (olive cab and hull 0, steel-grey load bed 128, yellow crane 255: ZONED); it keeps its
// markings, wear and plates
const CAMO_KINDS = new Set(['heavy', 'artillery', 'light', 'mortar', 'lynx', 'airdefence', 'atgm', 'uav', 'laser', 'buggy', 'bomber', 'radar', 'raider', 'picket', 'superheavy']);
const ZONED = { salvage: [1, 2] }; // the zones besides the base a kind paints by place (each on at least 3 %)
const PLATE_R = {}; // R under the number plates (0 elsewhere)
const ZONES = [0, 128, 255];
// the zone the shader picks (thresholds at 0.25 and 0.75); texels on a zone border hold the mean
// of 4 x 4 samples (anti-aliased), so R is a level (within 2) on most texels, between levels on the rest
const zoneOf = (r) => (r < 64 ? 0 : r < 192 ? 1 : 2);
const onLevel = (r) => ZONES.some((z) => Math.abs(r - z) <= 2);

/** Every texel (index y * 512 + x) under a painted triangle of `name`, rasterised through TEXCOORD_0. */
function paintedTexels(name, size) {
  const out = new Set();
  const nodes = readGlb(`${MODELS}${name}.glb`).json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
  for (const node of nodes) {
    for (const t of nodeTriangles(name, node)) {
      if (!PAINTED_PARTS.has(t.part)) continue;
      const q = t.uv0.map(([u, v]) => [u * size, v * size]);
      const x0 = Math.floor(Math.min(...q.map((c) => c[0]))), x1 = Math.ceil(Math.max(...q.map((c) => c[0])));
      const y0 = Math.floor(Math.min(...q.map((c) => c[1]))), y1 = Math.ceil(Math.max(...q.map((c) => c[1])));
      const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
      if (Math.abs(area) < 1e-9) continue;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w1 = ((px - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (py - q[0][1])) / area;
        const w2 = ((q[1][0] - q[0][0]) * (py - q[0][1]) - (px - q[0][0]) * (q[1][1] - q[0][1])) / area;
        if (w1 >= 0 && w2 >= 0 && w1 + w2 <= 1) out.add(y * size + x);
      }
    }
  }
  return out;
}

// the Mantis (#246) is here before its rules: its paint, plates and mask are tested as the others', its nodes and poses in tests/airdefence_pose.test.js
const AIRDEFENCE = { wear: 0.6, accent: true, // its chips are fainter: kit/airdefence.py paint_mask.WEAR
  plates: { 'hull left': 0.3, 'hull right': 0.3 }, logos: { 'hull top': 0.5 } };
// the Viper (#262; tools/blender/kit/atgm.py): its own kit, as the Mantis; the player's colour only as small plates (_PART 6); nodes and poses in tests/atgm_pose.test.js
const ATGM = { wear: 0.6, accent: true, // kit/atgm.py paint_mask.WEAR (0.055, 0.6)
  plates: { 'hull left': 0.22, 'hull right': 0.22 }, logos: { 'hull top': 0.4 } };
// the Kestrel (#263; tools/blender/kit/uav.py): its own kit; numbers on both cab sides and the backs of the banks, the logo on the cab roof; nodes and poses in tests/uav_pose.test.js
const UAV = { wear: 0.6, accent: true, // kit/uav.py paint_mask.WEAR (0.055, 0.6)
  plates: { 'hull left': 0.26, 'hull right': 0.26, 'bank_l right': 0.42, 'bank_r left': 0.42 }, logos: { 'hull top': 0.4 } };
// the Gecko (#349; tools/blender/kit/laser.py): its own kit
const LASER = { wear: 0.6, accent: true,
  plates: { 'hull left': 0.2, 'hull right': 0.2 }, logos: { 'hull top': 0.4 } };
// the Condor (#375; tools/blender/kit/bomber.py): its own kit; nodes and poses in tests/bomber_pose.test.js
const BOMBER = { wear: 0.6, accent: true,
  plates: { 'hull left': 0.32, 'hull right': 0.32 }, logos: { 'hull top': 0.52 } };
// the Owl (#404; tools/blender/kit/radar.py): its own kit; its nodes and poses in tests/radar_pose.test.js
const RADAR = { wear: 0.6, accent: true,
  plates: { 'hull top': 0.3 }, logos: { 'hull top': 0.4 } }; // the side numbers (0.2 m) lie on the 45 degree shoulders, which count as tops here
for (const [kind, spec] of [...Object.entries(KINDS).filter(([, s]) => s.mask), ['airdefence', AIRDEFENCE], ['atgm', ATGM], ['uav', UAV], ['laser', LASER], ['bomber', BOMBER], ['radar', RADAR]]) {
  const base = modelName(UNITS, kind, 1), farName = modelName(UNITS, kind, 2), lod3Name = modelName(UNITS, kind, 3);
  const three = hasLod3(UNITS, kind), levels = [base, farName, ...(three ? [lod3Name] : [])]; // the match levels, near first

  const camo = CAMO_KINDS.has(kind);
  const rWhat = camo ? 'R in three camo zones (anti-aliased borders), each at least 15 % of the painted texels, no speckle'
    : ZONED[kind] ? 'R paints by part and place (zones on level)' : `R 0 everywhere but under the plates (R ${PLATE_R[kind] ?? 0})`;
  test(`paint: ${maskName(UNITS, kind, 1)}.png is 512 x 512 opaque RGB (no alpha), ${rWhat}, near and far`, async () => {
    const mask = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    assert.equal(mask.width, 512);
    assert.equal(mask.height, 512);
    assert.equal(mask.colourType, 2, 'RGB without alpha (premultiplying decoders keep every texel)');
    for (let i = 0; i < 512 * 512; i++) if (mask.data[4 * i + 3] !== 255) assert.fail(`${base}: A ${mask.data[4 * i + 3]} at texel ${i}`);
    const plainR = new Set([0, PLATE_R[kind] ?? 0]);
    if (!camo && !ZONED[kind]) for (let i = 0; i < 512 * 512; i++) if (!plainR.has(mask.data[4 * i])) assert.fail(`${base}: R ${mask.data[4 * i]} at texel ${i}, but the kind has no camo`);
    let between = 0;
    for (let i = 0; i < 512 * 512; i++) if (!onLevel(mask.data[4 * i])) between++;
    assert.ok(between / (512 * 512) <= 0.08, `R between levels on ${(100 * between / 512 / 512).toFixed(1)} % of the texels (zone borders only)`);
    // lod1 has the top three quarters; a model with an lod3 gives lod2 the left half of the bottom quarter and lod3 the right half (#238)
    for (const [name, rows, cols] of [[base, [0, 384], [0, 512]], [farName, [384, 512], three ? [0, 256] : [0, 512]], ...(three ? [[lod3Name, [384, 512], [256, 512]]] : [])]) {
      const texels = paintedTexels(name, 512);
      const counts = [0, 0, 0];
      let g = 0, gDark = 0, gLight = 0, b = 0;
      for (const i of texels) {
        const y = Math.floor(i / 512);
        assert.ok(y >= rows[0] && y < rows[1], `${name}: texel row ${y} outside rows ${rows[0]}..${rows[1] - 1}`);
        const x = i % 512;
        assert.ok(x >= cols[0] && x < cols[1], `${name}: texel column ${x} outside columns ${cols[0]}..${cols[1] - 1}`);
        counts[zoneOf(mask.data[4 * i])]++;
        const gv = mask.data[4 * i + 1];
        if (Math.abs(gv - 128) <= 2) g++; else if (gv < 128) gDark++; else gLight++;
        if (mask.data[4 * i + 2] > 0) b++;
      }
      const n = texels.size;
      // bands, not speckle: a painted texel whose painted neighbours all lie in other zones is rare
      // (the tones touch along straight borders; no lone texels or hairline islands)
      let lone = 0;
      for (const i of texels) {
        const z = zoneOf(mask.data[4 * i]);
        const near = [i + 1, i - 1, i + 512, i - 512].filter((j) => texels.has(j));
        if (near.length && near.every((j) => zoneOf(mask.data[4 * j]) !== z)) lone++;
      }
      assert.ok(lone <= 0.002 * n, `${name}: ${lone} lone texels in the camo zones`);
      const share = counts.map((c) => c / n);
      console.log(`# ${name}: ${n} painted texels, camo zones ${share.map((v) => (100 * v).toFixed(1)).join(' / ')} %, `
        + `markings dark ${(100 * gDark / n).toFixed(1)} % light ${(100 * gLight / n).toFixed(1)} %, wear ${(100 * b / n).toFixed(1)} %`);
      if (camo) for (const [z, sh] of share.entries()) assert.ok(sh >= 0.15, `${name}: zone ${ZONES[z]} on ${(100 * sh).toFixed(1)} % of the painted texels`);
      for (const z of ZONED[kind] ?? []) assert.ok(share[z] >= 0.03, `${name}: zone ${ZONES[z]} on ${(100 * share[z]).toFixed(1)} % of the painted texels`);
      if (name === base) {
        assert.ok(n > 40000, `${name}: ${n} painted texels (even density over the near region)`);
        assert.ok(g / n >= 0.75, `${name}: markings stay subtle, G 128 on ${(100 * g / n).toFixed(1)} %`);
        assert.ok(gDark > 0 && gLight > 0, `${name}: panel lines (darker) and a painted marking (lighter)`);
        assert.ok(b / n >= 0.02 && b / n <= 0.4, `${name}: wear on ${(100 * b / n).toFixed(1)} %`);
        // chips are flakes a few texels across with soft (anti-aliased) rims, not lone texel squares
        let chips = 0, lone = 0, soft = 0;
        for (const i of texels) {
          const v = mask.data[4 * i + 2] / (spec.wear ?? 1);
          if (v > 70 && v < 205) soft++;
          if (v < 205) continue;
          chips++;
          if (![i + 1, i - 1, i + 512, i - 512].some((j) => texels.has(j) && mask.data[4 * j + 2] / (spec.wear ?? 1) > 70)) lone++;
        }
        assert.ok(chips > 0 && lone <= 0.05 * chips, `${name}: ${lone} of ${chips} chip texels stand alone`);
        assert.ok(soft >= 0.2 * chips, `${name}: ${soft} soft rim texels for ${chips} chip texels`);
      }
    }
  });

  if (camo) for (const other of levels.slice(1)) test(`paint: ${base} near and ${other} show the same camo (R through each model's UVs at 50 points on the hull, 90 %)`, async () => {
    const mask = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    const near = nodeTriangles(base, 'hull').filter((t) => PAINTED_PARTS.has(t.part));
    const far = nodeTriangles(other, 'hull').filter((t) => PAINTED_PARTS.has(t.part));
    const area = (t) => { const c = cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k])); return Math.hypot(...c) / 2; };
    const big = near.filter((t) => area(t) > 0.05);
    let tried = 0, same = 0;
    for (let i = 0; tried < 50 && i < big.length * 4; i++) {
      const t = big[(i * 7919) % big.length];
      const w = [[0.2, 0.3, 0.5], [0.6, 0.2, 0.2], [1 / 3, 1 / 3, 1 / 3], [0.15, 0.7, 0.15]][i % 4];
      const p = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]);
      let best = null;
      for (const f of far) {
        const c = closestOnTriangle(p, f.p);
        if (!best || c.dist < best.dist) best = { ...c, f };
      }
      if (best.dist > 0.08) continue; // a near-only surface (a hatch) or a far shortcut
      tried++;
      const rn = sampleMask(mask, ...mix(t.uv0, w))[0], rf = sampleMask(mask, ...mix(best.f.uv0, best.bary))[0];
      if (zoneOf(rn) === zoneOf(rf)) same++;
    }
    assert.equal(tried, 50, `${tried} points with a far surface within 8 cm`);
    assert.ok(same >= 45, `${same} of 50 points in the same camo zone`);
  });

  if (kind === 'heavy') test('paint: the heavy\'s engine-deck grilles are painted, not modelled: dark slats in G on the deck plate (near), their mean tone far', async () => {
    const mask = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    for (const name of levels) {
      const g = { slat: 0, gap: 0, mid: 0 };
      for (const t of nodeTriangles(name, 'hull')) {
        assert.ok(!(t.part === 5 && t.p.every((c) => Math.abs(c[1] - 1.44) < 0.02 && c[0] > -3.3 && c[0] < -2.2)), `${name}: no grille boxes on the engine deck`);
        if (t.part !== 0 || !t.p.every((c) => Math.abs(c[1] - 1.42) < 0.005)) continue;
        for (let i = 0; i <= 60; i++) for (let j = 0; j <= 60 - i; j++) {
          const w = [i / 60, j / 60, 1 - (i + j) / 60];
          const x = w[0] * t.p[0][0] + w[1] * t.p[1][0] + w[2] * t.p[2][0], z = w[0] * t.p[0][2] + w[1] * t.p[1][2] + w[2] * t.p[2][2];
          if (x < -3.15 || x > -2.35 || Math.abs(Math.abs(z) - 0.62) > 0.3) continue; // inside a grille, off its frame
          const v = sampleMask(mask, ...mix(t.uv0, w))[1];
          if (v < 70) g.slat++; else if (Math.abs(v - 128) <= 2) g.gap++; else if (v < 110) g.mid++;
        }
      }
      if (name === base) assert.ok(g.slat > 100 && g.gap > 100, `${name}: slat samples ${g.slat}, between ${g.gap}`);
      else assert.ok(g.slat + g.mid > 100, `${name}: dark grille samples ${g.slat + g.mid}`);
    }
  });

  // the painted grilles (a front grille on the wheeled kinds, the engine deck on the tracked ones):
  // inside each box (glTF axes, the hull's frame) on faces turned to `facing`, dark slats and plain gaps
  // in G alternate on the near model
  if (GRILLES[kind]) test(`paint: ${base}'s grilles are painted slats in G (${GRILLES[kind].map((g) => g.name).join(', ')})`, async () => {
    const mask = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    for (const { name: what, min, max, facing } of GRILLES[kind]) {
      const g = { slat: 0, gap: 0 };
      for (const t of nodeTriangles(base, 'hull')) {
        if (t.part !== 0) continue;
        const nrm = cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]));
        const len = Math.hypot(...nrm);
        if (len < 1e-9 || (nrm[0] * facing[0] + nrm[1] * facing[1] + nrm[2] * facing[2]) / len < 0.9) continue;
        if ([0, 1, 2].some((k) => Math.max(...t.p.map((c) => c[k])) < min[k] || Math.min(...t.p.map((c) => c[k])) > max[k])) continue;
        const steps = 300; // about 1 cm apart on a deck-sized triangle: finer than the slats
        for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
          const w = [i / steps, j / steps, 1 - (i + j) / steps];
          const p = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]);
          if (p.some((v, k) => v < min[k] || v > max[k])) continue;
          const v = sampleMask(mask, ...mix(t.uv0, w))[1];
          if (v < 70) g.slat++; else if (Math.abs(v - 128) <= 2) g.gap++;
        }
      }
      assert.ok(g.slat > 30 && g.gap > 30, `${base} ${what}: slat samples ${g.slat}, between ${g.gap}`);
    }
  });

  // #111: two-digit tactical numbers (TEXCOORD_1 u 0..2: tens, ones) on painted parts, on the roof (read from the
  // rear; the Jackal's and the Bison's glacis from the front on lod0 to lod2, #198) and the sides; the side's logo
  // (u 4..5, square) on painted parts, a decal over the camo of its place
  const where = Object.entries(spec.plates).map(([key, h]) => `${key} ${h} m`).join(', ');
  const logos = Object.entries(spec.logos).map(([key, a]) => `${key} ${a} m`).join(', ');
  test(`paint: ${base} carries number plates (${where} high at least, 1.5 times as wide; TEXCOORD_1 u 0..2, v 0..1, read left to right, upright; on plain paint: R ${PLATE_R[kind] ?? 0}, G 128, B 0) and logo plates (${logos} square at least; u 4..5 on a painted part, the camo under them: G 128, B 0), (-1, -1) elsewhere`, async () => {
    const shared = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    // #196: the hub model (HUB) carries the same plates on its own mask
    const models = levels.map((name) => [name, shared]).concat(HUB[kind] || kind === 'airdefence' || kind === 'atgm' || kind === 'laser' || kind === 'bomber' || kind === 'radar' ? [[modelName(UNITS, kind, 0), await readMask(`${maskName(UNITS, kind, 0)}.png`)]] : []);
    for (const [name, mask] of models) {
      const json = readGlb(`${MODELS}${name}.glb`).json;
      const size = {}; // per node and face: the biggest number plate's [width, height] in metres
      const logoSize = {}; // per node and face: the biggest logo plate's side in metres
      for (const node of json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name)) {
        for (const t of nodeTriangles(name, node)) {
          const plate = t.uv1.every(([u]) => u >= 0);
          if (!plate) {
            for (const c of t.uv1) assert.deepEqual(c, [-1, -1], `${name} ${node}: TEXCOORD_1 off a plate`);
            continue;
          }
          const logo = t.uv1.every(([u]) => u >= 4 - 1e-4);
          assert.ok(PAINTED_PARTS.has(t.part), `${name} ${node}: a plate is a painted part (${t.part}), or the shader draws nothing`);
          for (const [u, v] of t.uv1) assert.ok(u >= (logo ? 4 : 0) - 1e-4 && u <= (logo ? 5 : 2) + 1e-4 && v >= -1e-4 && v <= 1 + 1e-4, `${name} ${node}: plate uv ${u}, ${v}`);
          const e1 = [0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), e2 = [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]);
          const nrm = cross(e1, e2), len = Math.hypot(...nrm), n = nrm.map((x) => x / len);
          // the directions u and v grow along: solve for their gradients in the triangle's plane
          const du1 = t.uv1[1][0] - t.uv1[0][0], du2 = t.uv1[2][0] - t.uv1[0][0];
          const dv1 = t.uv1[1][1] - t.uv1[0][1], dv2 = t.uv1[2][1] - t.uv1[0][1];
          const a2 = cross(e2, n), a1 = cross(n, e1); // g . e1 = du1 and g . e2 = du2
          const gu = [0, 1, 2].map((k) => (a2[k] * du1 + a1[k] * du2) / len);
          const gv = [0, 1, 2].map((k) => (a2[k] * dv1 + a1[k] * dv2) / len);
          const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
          assert.ok(Math.abs(dot(gu, gv)) <= 0.05 * Math.hypot(...gu) * Math.hypot(...gv), `${name} ${node}: plate u and v square`);
          // the digits face out of the plate: u, v and the normal turn the right way round
          assert.ok(dot(cross(gu, gv), n) > 0, `${name} ${node}: plate digits not mirrored`);
          const top = n[1] > 0.5; // straight down: the back of the Mantis' radar, which lies flat while it drives
          if (!top && n[1] > -0.9) assert.ok(gv[1] > 0, `${name} ${node}: plate v runs up`);
          const texel = sampleMask(mask, ...mix(t.uv0, [1 / 3, 1 / 3, 1 / 3]));
          assert.equal(texel[2], 0, `${name} ${node}: no wear under a plate`);
          if (!logo) assert.equal(texel[0], PLATE_R[kind] ?? 0, `${name} ${node}: plain paint under a number plate (R ${PLATE_R[kind] ?? 0}), so the digits never sit on a camo patch`);
          assert.equal(texel[1], 128, `${name} ${node}: no markings under a plate`);
          const side = top ? 'top' : n[2] > 0.7 ? 'left' : n[2] < -0.7 ? 'right' : n[0] < -0.7 ? 'back' : n[0] > 0.7 ? 'front' : null;
          if (!side) continue;
          const key = `${node} ${side}`;
          if (logo) {
            const w = 1 / Math.hypot(...gu), h = 1 / Math.hypot(...gv);
            assert.ok(Math.abs(w - h) <= 0.01, `${name} ${key}: a logo plate is square (${w.toFixed(2)} x ${h.toFixed(2)})`);
            logoSize[key] = Math.max(logoSize[key] ?? 0, h);
            continue;
          }
          const wh = [2 / Math.hypot(...gu), 1 / Math.hypot(...gv)];
          if (!size[key] || wh[1] > size[key][1]) size[key] = wh;
        }
      }
      // every plate lies on its face: each corner 0..2.5 cm in front of the closest surface of its node
      // (along the plate's normal), neither sunk into it nor floating off it
      for (const node of json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name)) {
        const tris = nodeTriangles(name, node);
        const solid = tris.filter((t) => !t.uv1.every(([u]) => u >= 0));
        for (const t of tris.filter((q) => q.uv1.every(([u]) => u >= 0))) {
          const nrm = cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]));
          const len = Math.hypot(...nrm), n = nrm.map((x) => x / len);
          for (const c of t.p) {
            let best = null;
            for (const f of solid) {
              const q = closestOnTriangle(c, f.p);
              if (!best || q.dist < best.dist) best = { ...q, f };
            }
            const at = [0, 1, 2].map((k) => best.bary[0] * best.f.p[0][k] + best.bary[1] * best.f.p[1][k] + best.bary[2] * best.f.p[2][k]);
            const d = [0, 1, 2].reduce((a, k) => a + n[k] * (c[k] - at[k]), 0);
            assert.ok(d >= -1e-3 && d <= 0.025, `${name} ${node}: a plate corner ${d >= 0 ? 'floats' : 'is sunk'} ${(100 * d).toFixed(1)} cm off its face (${c.map((v) => v.toFixed(2))})`);
          }
        }
      }
      // and nothing covers a plate: from points across it (inset 10 %), a ray along its normal meets no face of its node
      // within COVER_REACH (a crowned deck over a sunk plate, a handle or a step in front of it)
      for (const node of json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name)) {
        const tris = nodeTriangles(name, node);
        const solid = tris.filter((t) => !t.uv1.every(([u]) => u >= 0));
        for (const t of tris.filter((q) => q.uv1.every(([u]) => u >= 0))) {
          const nrm = cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]));
          const len = Math.hypot(...nrm), n = nrm.map((x) => x / len);
          for (const w of COVER_SAMPLES) {
            const o = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k] + n[k] * 1e-4);
            const hit = solid.map((f) => rayHit(o, n, f.p)).filter((d) => d !== null && d <= COVER_REACH);
            assert.equal(hit.length, 0, `${name} ${node}: a plate is covered ${hit.length ? (100 * Math.min(...hit)).toFixed(1) : ''} cm in front of (${o.map((v) => v.toFixed(2))})`);
          }
        }
      }
      console.log(`# ${name}: number plates ${Object.entries(size).map(([k, [w, h]]) => `${k} ${w.toFixed(2)} x ${h.toFixed(2)}`).join(', ')}; logos ${Object.entries(logoSize).map(([k, a]) => `${k} ${a.toFixed(2)}`).join(', ')}`);
      for (const [key, a] of Object.entries(spec.logos)) {
        assert.ok(logoSize[key], `${name}: a logo plate on the ${key}`);
        assert.ok(logoSize[key] >= a - 1e-3, `${name}: the ${key} logo is ${logoSize[key].toFixed(2)} m, want ${a} m`);
      }
      // #111: no team-coloured panels, bands or blocks on the older kinds: none. Since #241 (the owner) a unit has a few small
      // accents in the player's colour: seen, and at most 6 % of what is painted or bare
      const flag = json.nodes.filter((n) => n.mesh !== undefined).flatMap((n) => nodeTriangles(name, n.name)).filter((t) => t.part === 6);
      if (spec.accent) {
        const area = (t) => Math.hypot(...cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]))) / 2;
        const all = json.nodes.filter((n) => n.mesh !== undefined).flatMap((n) => nodeTriangles(name, n.name)).reduce((a, t) => a + area(t), 0), share = flag.reduce((a, t) => a + area(t), 0) / all;
        assert.ok(share > 0.005 && share < 0.06, `${name}: the player's colour on ${(100 * share).toFixed(1)} % of the surface`);
      } else assert.ok(flag.length === 0, `${name}: ${flag.length} accent (_PART 6) triangles`);
      for (const [key, h] of Object.entries(spec.plates)) {
        assert.ok(size[key], `${name}: a number plate on the ${key}`);
        const [w, ph] = size[key];
        assert.ok(ph >= h - 1e-3 && w >= 1.5 * ph - 1e-3, `${name}: the ${key} plate is ${w.toFixed(2)} x ${ph.toFixed(2)} m, want ${h} m high and 1.5 times as wide`);
      }
    }
  });
}

// #196, #198: the Bison's and the Jackal's hub models (tools/blender/kit/tanks.py HUB_KINDS): a third level of detail for the screens before a
// match, `<id>_lod0.glb` with its own 1024 x 1024 mask `<id>_lod0_mask.png`. The same nodes, pivots and
// muzzle as the near model, the same box, the kit's attributes; the camo is the near model's (a function of 3D
// position), the markings finer. `tris`: its triangle limit (tanks.py HUB_LIMITS).
const HUB = { heavy: { tris: 16000 }, light: { tris: 14000 }, lynx: { tris: 14000 }, mortar: { tris: 12000 }, buggy: { tris: 10000 }, bomber: { tris: 16000, camoOn: ['hull', 'drone'], parts: [0, 1, 4, 5, 6, 7] }, uav: { tris: 16000, camoOn: ['hull', 'bank_l', 'bank_r'], parts: [0, 1, 4, 5, 6] }, raider: { tris: 16000, camoOn: ['hull'], parts: [0, 1, 2, 3, 4, 5, 6, 11, 12, 13, 14, 15, 16] } }; // the owner: the Bison's raised from 12 000 (14 December 2026), the Jackal's (#198) 14 000 (20 December 2026), the Lynx's (#449) as the Jackal's, the Hare's (#376) 10 000 (20 December 2026), the Kestrel's (#290) 16 000 (20 December 2026), the Beetle's (#201) 12 000
for (const [kind, spec] of Object.entries(HUB)) {
  const base = modelName(UNITS, kind, 1), name = modelName(UNITS, kind, 0);

  test(`tanks: ${name} has the near model's nodes, pivots, muzzle and box, the kit's attributes, one material, no textures, at most ${spec.tris} triangles`, () => {
    const near = model(base), hub = model(name);
    assert.deepEqual(Object.keys(hub.nodes).sort(), Object.keys(near.nodes).sort(), `${name} nodes`);
    for (const [n, node] of Object.entries(near.nodes)) {
      assert.equal(hub.nodes[n].parent, node.parent, `${name}: ${n}'s parent`);
      assert.ok(close(hub.nodes[n].world, node.world), `${name}: ${n} at ${hub.nodes[n].world}, near ${node.world}`);
      const h = hub.nodes[n];
      assert.ok(!h.rotation && !h.scale && !h.matrix, `${name}: node ${n} carries only a translation`);
      if (!node.mesh) continue;
      for (const a of h.mesh.attributes) assert.deepEqual(a, ATTRIBUTES_MASKED, `${name} ${n} attributes`);
    }
    assert.equal(hub.materials, 1, `${name} materials`);
    assert.equal(hub.textures, 0, `${name} textures`);
    assert.ok(hub.tris <= spec.tris, `${name}: ${hub.tris} triangles, limit ${spec.tris}`);
    assert.ok(hub.tris > near.tris, `${name}: more detail than the near model (${hub.tris} vs ${near.tris} triangles)`);
    for (let i = 0; i < 3; i++) {
      const sn = near.max[i] - near.min[i];
      assert.ok(Math.abs(hub.max[i] - near.max[i]) <= 0.05 * sn && Math.abs(hub.min[i] - near.min[i]) <= 0.05 * sn,
        `${'xyz'[i]}: hub ${hub.min[i].toFixed(2)}..${hub.max[i].toFixed(2)} vs near ${near.min[i].toFixed(2)}..${near.max[i].toFixed(2)}`);
    }
    assert.ok(Math.abs(hub.min[1]) < 1e-3, `${name}: base on y = 0 (${hub.min[1]})`);
    for (const p of hub.parts) assert.ok((spec.parts ?? [0, 1, 2, 3, 4, 5, ...(KINDS[kind].accent ? [6] : [])]).includes(p), `${name}: _PART ${p}`);
  });

  test(`paint: ${maskName(UNITS, kind, 0)}.png is 1024 x 1024 opaque RGB, the hub model's painted faces fill it with the near model's camo, finer markings and wear`, async () => {
    const mask = await readMask(`${maskName(UNITS, kind, 0)}.png`), near = await readMask(`${maskName(UNITS, kind, 1)}.png`);
    assert.equal(mask.width, 1024);
    assert.equal(mask.height, 1024);
    assert.equal(mask.colourType, 2, 'RGB without alpha');
    for (let i = 0; i < 1024 * 1024; i++) if (mask.data[4 * i + 3] !== 255) assert.fail(`${name}: A ${mask.data[4 * i + 3]} at texel ${i}`);
    const texels = paintedTexels(name, 1024);
    const counts = [0, 0, 0];
    let gDark = 0, gLight = 0, b = 0;
    for (const i of texels) {
      counts[zoneOf(mask.data[4 * i])]++;
      const gv = mask.data[4 * i + 1];
      if (gv < 126) gDark++; else if (gv > 130) gLight++;
      if (mask.data[4 * i + 2] > 0) b++;
    }
    const n = texels.size;
    console.log(`# ${name}: ${n} painted texels, camo zones ${counts.map((c) => (100 * c / n).toFixed(1)).join(' / ')} %, markings dark ${(100 * gDark / n).toFixed(1)} % light ${(100 * gLight / n).toFixed(1)} %, wear ${(100 * b / n).toFixed(1)} %`);
    assert.ok(n > 4 * 40000, `${name}: ${n} painted texels (the near model has over 40 000 in its 512 x 384 region)`);
    for (const [z, c] of counts.entries()) assert.ok(c / n >= 0.15, `${name}: zone ${ZONES[z]} on ${(100 * c / n).toFixed(1)} %`);
    assert.ok(gDark / n > 0.01 && gLight > 0, `${name}: panel lines and a painted marking`);
    assert.ok(b / n >= 0.02 && b / n <= 0.4, `${name}: wear on ${(100 * b / n).toFixed(1)} %`);
    // the camo of the near model: R through each model's UVs at 50 points on the hull and the turret (the Condor, #375, kit/bomber.py HUB_LIMITS: its drone)
    for (const node of spec.camoOn ?? ['hull', 'turret']) {
      const nt = nodeTriangles(base, node).filter((t) => PAINTED_PARTS.has(t.part));
      const ht = nodeTriangles(name, node).filter((t) => PAINTED_PARTS.has(t.part));
      const area = (t) => Math.hypot(...cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]))) / 2;
      const big = nt.filter((t) => area(t) > 0.05);
      let tried = 0, same = 0;
      for (let i = 0; tried < 50 && i < big.length * 4; i++) {
        const t = big[(i * 7919) % big.length];
        const w = [[0.2, 0.3, 0.5], [0.6, 0.2, 0.2], [1 / 3, 1 / 3, 1 / 3], [0.15, 0.7, 0.15]][i % 4];
        const p = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]);
        let best = null;
        for (const f of ht) {
          const c = closestOnTriangle(p, f.p);
          if (!best || c.dist < best.dist) best = { ...c, f };
        }
        if (best.dist > 0.02) continue; // covered by a hub-only part
        tried++;
        if (zoneOf(sampleMask(near, ...mix(t.uv0, w))[0]) === zoneOf(sampleMask(mask, ...mix(best.f.uv0, best.bary))[0])) same++;
      }
      assert.ok(tried >= 40, `${name} ${node}: ${tried} points with a hub surface within 2 cm`);
      assert.ok(same >= 0.9 * tried, `${name} ${node}: ${same} of ${tried} points in the near model's camo zone`);
    }
  });
}

// The Owl's hub model (#404, tools/blender/kit/radar.py): the near model's nodes, places, turns and box; its mask is tested with the others' above.
test('tanks: the Owl\'s hub model has the near model\'s nodes, pivots and box, one material, no textures, at most 16 000 triangles', () => {
  const near = model(modelName(UNITS, 'radar', 1)), hub = model(modelName(UNITS, 'radar', 0));
  assert.deepEqual(Object.keys(hub.nodes).sort(), Object.keys(near.nodes).sort());
  for (const [n, node] of Object.entries(near.nodes)) {
    const h = hub.nodes[n];
    assert.equal(h.parent, node.parent, `${n}'s parent`);
    assert.ok(close(h.world, node.world), `${n} at ${h.world}, near ${node.world}`);
    assert.deepEqual(h.rotation, node.rotation, `${n}'s turn (the right wing is the left one's mesh, half round)`);
    for (const a of h.mesh.attributes) assert.deepEqual(a, ATTRIBUTES_MASKED, `${n} attributes`);
  }
  assert.equal(hub.materials, 1);
  assert.equal(hub.textures, 0);
  assert.ok(hub.tris > near.tris && hub.tris <= 16000, `${hub.tris} triangles`);
  for (let i = 0; i < 3; i++) {
    const most = 0.05 * (near.max[i] - near.min[i]);
    assert.ok(Math.abs(hub.max[i] - near.max[i]) <= most && Math.abs(hub.min[i] - near.min[i]) <= most, `${'xyz'[i]}: hub ${hub.min[i]}..${hub.max[i]}, near ${near.min[i]}..${near.max[i]}`);
  }
  assert.ok(Math.abs(hub.min[1]) < 1e-3, `on the ground (${hub.min[1]})`);
  for (const p of hub.parts) assert.ok([0, 1, 5, 6, 7].includes(p), `_PART ${p}`);
});

// The Heron (howitzer, #179) and the Rhino (breaker, #180) are built by tools/blender/kit/tracked_units.py, not tanks.py KINDS above. What the
// match needs of them: the nodes tank_view.js draws on their own (unit_rigs.js RIGS), on every level; the muzzle where the sim starts the shell;
// the cylinders' rest pose the one breaker_pose.js gives as it drives; camo in the kit as in the game (src/ui/sides.js CAMO_KINDS).
test('tanks: the Heron and the Rhino have the nodes the view moves on every match level, their muzzles where the sim fires, the Rhino\'s cylinders at their driving pose', async () => {
  const RIGS = { howitzer: ['travel_lock', 'spade'], breaker: ['blade', 'blade_lift'] }; // unit_rigs.js RIGS (it imports three)
  const { cylinder, LIFT, RAM } = await import('../src/render/breaker_pose.js');
  const { CAMO_KINDS: GAME_CAMO } = await import('../src/ui/sides.js');
  const kit = readFileSync(new URL('../tools/blender/kit/tanks.py', import.meta.url), 'utf8');
  for (const kind of ['howitzer', 'breaker']) {
    for (const lod of [1, 2, 3]) {
      const n = model(modelName(UNITS, kind, lod)).nodes;
      for (const node of ['hull', 'turret', 'gun', 'barrel', ...RIGS[kind]]) assert.ok(n[node]?.mesh, `${kind} lod${lod}: ${node} has a mesh`);
      assert.equal(n.barrel.parent, 'gun', `${kind} lod${lod}: the barrel recoils inside the gun`);
      for (const node of RIGS[kind]) assert.equal(n[node].parent, 'hull', `${kind} lod${lod}: ${node} on the hull`);
    }
    const m = model(modelName(UNITS, kind, 1)).nodes.muzzle.world;
    assert.ok(Math.abs(m[0] - RULES[kind].muzzleForward) <= 0.15, `${kind}: muzzle ${m[0].toFixed(2)} m forward, RULES ${RULES[kind].muzzleForward}`);
    assert.ok(Math.abs(m[1] - RULES[kind].muzzleHeight) <= 0.15, `${kind}: muzzle ${m[1].toFixed(2)} m up, RULES ${RULES[kind].muzzleHeight}`);
    assert.ok(GAME_CAMO.includes(kind) && new RegExp(`^CAMO_KINDS = \\{[^}]*"tank_${kind}"`, 'm').test(kit), `${kind}: camo in the game and the kit`);
  }
  const lift = model(modelName(UNITS, 'breaker', 1)).nodes.blade_lift, rest = cylinder(LIFT, RAM.drive);
  const angle = 2 * Math.atan2(lift.rotation[2], lift.rotation[3]);
  assert.ok(Math.abs(angle - rest.angle) < 0.01 && Math.abs(lift.scale[0] - rest.stretch) < 0.01, `the cylinders at ${angle.toFixed(3)} rad x ${lift.scale[0].toFixed(4)}, the pose ${rest.angle.toFixed(3)} x ${rest.stretch.toFixed(4)}`);
});
