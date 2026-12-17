// Kit structures (tools/blender/kit/props.py and structures.py): the huts, the signal tower ruin
// and the old bridge each have a near and a far model, every model carries the _PART attribute
// the renderer breaks it by, the far model keeps the near model's box, and the structures'
// metadata (assets/models/<kind>.json) matches the geometry: the ruin's collider and part
// legend, the bridge's deck height and length.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUILDINGS, modelName } from '../src/render/model_files.js';
import { isTreeKind } from '../src/world/level.js';
import { DERIVED_MID_KINDS, DESERT_KINDS, hasFarModel, hasMidModel, MID_KINDS, PINE_KINDS, propFamily } from '../src/render/props_layout.js';

const MODELS = fileURLToPath(new URL('../assets/models/', import.meta.url));
const STRUCTURES = ['hut_fisher', 'hut_woodcutter', 'ruin_tower', 'bridge_old'];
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

/** Float values of a scalar float accessor. */
function floats({ json, bin }, index) {
  const acc = json.accessors[index];
  assert.equal(acc.componentType, 5126, 'float accessor');
  const view = json.bufferViews[acc.bufferView];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
  const stride = view.byteStride ?? 4 * n;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const out = [];
  for (let i = 0; i < acc.count; i++) out.push(bin.readFloatLE(base + i * stride));
  return out;
}

/**
 * A model's summary: {attributes: Set per mesh node, parts: Set of _PART values, min, max
 * (glTF axes, node translations included), tris}.
 */
function model(name) {
  const path = `${MODELS}${name}.glb`;
  assert.ok(existsSync(path), `assets/models/${name}.glb is missing`);
  const glb = readGlb(path);
  const out = { attributes: [], parts: new Set(), min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity], tris: 0 };
  for (const node of glb.json.nodes) {
    if (node.mesh === undefined) continue;
    const t = node.translation ?? [0, 0, 0];
    for (const prim of glb.json.meshes[node.mesh].primitives) {
      out.attributes.push(Object.keys(prim.attributes).sort());
      const pos = glb.json.accessors[prim.attributes.POSITION];
      for (let i = 0; i < 3; i++) {
        out.min[i] = Math.min(out.min[i], pos.min[i] + t[i]);
        out.max[i] = Math.max(out.max[i], pos.max[i] + t[i]);
      }
      out.tris += (prim.indices !== undefined ? glb.json.accessors[prim.indices].count : pos.count) / 3;
      if (prim.attributes._PART !== undefined) for (const v of floats(glb, prim.attributes._PART)) out.parts.add(v);
    }
  }
  return out;
}

/** Values of a float VEC3 or scalar accessor, or of an index accessor, as a flat array. */
function values({ json, bin }, index) {
  const acc = json.accessors[index];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[acc.type];
  const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[acc.componentType];
  const view = json.bufferViews[acc.bufferView];
  const stride = view.byteStride ?? size * n;
  const base = (view.byteOffset ?? 0) + (acc.byteOffset ?? 0);
  const read = { 5126: (o) => bin.readFloatLE(o), 5125: (o) => bin.readUInt32LE(o), 5123: (o) => bin.readUInt16LE(o),
    5121: (o) => bin.readUInt8(o) }[acc.componentType];
  const out = [];
  for (let i = 0; i < acc.count; i++) for (let k = 0; k < n; k++) out.push(read(base + i * stride + k * size));
  return out;
}

/** Every triangle of a model as [[x, y, z] x 3] (glTF axes, node translations included). */
function triangles(name) {
  const glb = readGlb(`${MODELS}${name}.glb`);
  const out = [];
  for (const node of glb.json.nodes) {
    if (node.mesh === undefined) continue;
    const t = node.translation ?? [0, 0, 0];
    for (const prim of glb.json.meshes[node.mesh].primitives) {
      const pos = values(glb, prim.attributes.POSITION);
      const idx = prim.indices !== undefined ? values(glb, prim.indices) : pos.map((_, i) => i).filter((i) => i < pos.length / 3);
      const v = (i) => [pos[3 * i] + t[0], pos[3 * i + 1] + t[1], pos[3 * i + 2] + t[2]];
      for (let i = 0; i < idx.length; i += 3) out.push([v(idx[i]), v(idx[i + 1]), v(idx[i + 2])]);
    }
  }
  return out;
}

// Projections for the occupancy masks: top-down (x, z), from the side (x, y), and along the
// game camera's view (50 degrees down, looking along -z: screen up is (0, cos 50, -sin 50)).
const TILT = (50 * Math.PI) / 180;
const VIEWS = {
  top: (p) => [p[0], p[2]],
  side: (p) => [p[0], p[1]],
  camera: (p) => [p[0], p[1] * Math.cos(TILT) - p[2] * Math.sin(TILT)],
};
const MASK = 64;

/** Pixels of a MASK x MASK grid over `box` ([x0, y0, x1, y1]) covered by the projected triangles. */
function coverage(tris, view, box) {
  const [x0, y0, x1, y1] = box;
  const sx = MASK / (x1 - x0);
  const sy = MASK / (y1 - y0);
  const grid = new Uint8Array(MASK * MASK);
  for (const tri of tris) {
    const q = tri.map((p) => { const [u, v] = view(p); return [(u - x0) * sx, (v - y0) * sy]; });
    const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
    if (Math.abs(area) < 1e-12) continue;
    const ia = Math.max(0, Math.floor(Math.min(q[0][0], q[1][0], q[2][0])));
    const ib = Math.min(MASK - 1, Math.ceil(Math.max(q[0][0], q[1][0], q[2][0])));
    const ja = Math.max(0, Math.floor(Math.min(q[0][1], q[1][1], q[2][1])));
    const jb = Math.min(MASK - 1, Math.ceil(Math.max(q[0][1], q[1][1], q[2][1])));
    for (let j = ja; j <= jb; j++) {
      for (let i = ia; i <= ib; i++) {
        const px = i + 0.5;
        const py = j + 0.5;
        let inside = true;
        for (let k = 0; k < 3 && inside; k++) {
          const a = q[k];
          const b = q[(k + 1) % 3];
          const e = (b[0] - a[0]) * (py - a[1]) - (px - a[0]) * (b[1] - a[1]);
          if (e * area < 0) inside = false;
        }
        if (inside) grid[j * MASK + i] = 1;
      }
    }
  }
  return grid;
}

/** {view: {near, far, iou}}: covered pixels of near and far in each view, on the near model's box. */
function silhouettes(kind) {
  const near = triangles(kind);
  const far = triangles(`${kind}_far`);
  const out = {};
  for (const [name, view] of Object.entries(VIEWS)) {
    const pts = near.flat().map(view);
    const us = pts.map((p) => p[0]);
    const vs = pts.map((p) => p[1]);
    const pad = 0.04 * Math.max(Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs));
    const box = [Math.min(...us) - pad, Math.min(...vs) - pad, Math.max(...us) + pad, Math.max(...vs) + pad];
    const a = coverage(near, view, box);
    const b = coverage(far, view, box);
    let na = 0;
    let nb = 0;
    let both = 0;
    for (let i = 0; i < a.length; i++) { na += a[i]; nb += b[i]; both += a[i] & b[i]; }
    out[name] = { near: na, far: nb, iou: both / (na + nb - both) };
  }
  return out;
}

function meta(kind) {
  const path = `${MODELS}${kind}.json`;
  assert.ok(existsSync(path), `assets/models/${kind}.json (kit metadata) is missing`);
  return JSON.parse(readFileSync(path, 'utf8'));
}

for (const kind of STRUCTURES) {
  test(`kit: ${kind} has a near and a far model with POSITION, NORMAL, COLOR_0 and _PART`, () => {
    for (const name of [kind, `${kind}_far`]) {
      const m = model(name);
      assert.ok(m.attributes.length > 0, `${name} has no mesh`);
      for (const a of m.attributes) assert.deepEqual(a, ATTRIBUTES, `${name} attributes`);
      for (const p of m.parts) assert.ok(Number.isInteger(p) && p >= 0 && p <= 15, `${name} _PART ${p} (the part mask holds 0..15)`);
    }
  });

  test(`kit: ${kind}_far keeps the near model's box within 6 %`, () => {
    const near = model(kind);
    const far = model(`${kind}_far`);
    for (let i = 0; i < 3; i++) {
      const sn = near.max[i] - near.min[i];
      const sf = far.max[i] - far.min[i];
      assert.ok(Math.abs(sf - sn) <= 0.06 * sn, `${'xyz'[i]} extent far ${sf.toFixed(2)} vs near ${sn.toFixed(2)}`);
    }
    assert.ok(far.tris < near.tris / 4, `far ${far.tris} triangles vs near ${near.tris}`);
  });
}

for (const kind of ['ruin_tower', 'bridge_old']) {
  // props.fit_far forces the far box onto the near box, so the box test above cannot catch a far
  // model that fills it differently: this compares what they cover
  test(`kit: ${kind}_far covers the near model's silhouette within 6 % (64 x 64 masks: top, side, game camera)`, () => {
    const s = silhouettes(kind);
    for (const [view, { near, far, iou }] of Object.entries(s)) {
      const d = far / near - 1;
      assert.ok(Math.abs(d) <= 0.06, `${view}: far covers ${far} pixels, near ${near} (${(100 * d).toFixed(1)} %)`);
      assert.ok(iou >= 0.8, `${view}: far and near overlap ${(100 * iou).toFixed(1)} % (IoU)`);
    }
    console.log(`# ${kind}: ${Object.entries(s).map(([v, x]) => `${v} ${(100 * (x.far / x.near - 1)).toFixed(1)} % (IoU ${(100 * x.iou).toFixed(0)} %)`).join(', ')}`);
  });
}

test('kit: ruin_tower is a 9 to 11 m tower broken into stones, beams and the stair as their own _PART numbers', () => {
  const m = meta('ruin_tower');
  const near = model('ruin_tower');
  assert.equal(m.kind, 'ruin_tower');
  assert.ok(near.max[1] >= 9 && near.max[1] <= 11, `height ${near.max[1].toFixed(2)} m`);
  assert.ok(m.footprint[0] >= 4.5 && m.footprint[0] <= 5.5 && m.footprint[1] >= 4.5 && m.footprint[1] <= 5.5,
    `footprint ${m.footprint}`);
  const numbers = Object.values(m.parts);
  assert.equal(new Set(numbers).size, numbers.length, 'every legend entry has its own number');
  for (const [name, n] of Object.entries(m.parts)) assert.ok(near.parts.has(n), `part ${name} (${n}) is not in the model`);
  for (const p of near.parts) assert.ok(numbers.includes(p), `_PART ${p} is not in the legend`);
  for (const want of ['stair', 'beams', 'fallen_stones']) assert.ok(want in m.parts, `legend has ${want}`);
  const walls = Object.keys(m.parts).filter((k) => k.startsWith('wall_'));
  assert.ok(walls.length >= 6, `${walls.length} wall pieces break on their own`);
  assert.ok(near.parts.size >= 12, `${near.parts.size} part numbers`);
});

test('kit: ruin_tower blocks with one circle of about 3.2 m', () => {
  const m = meta('ruin_tower');
  assert.equal(m.blocks, true);
  assert.equal(m.colliders.length, 1);
  const [dx, dz, r] = m.colliders[0];
  assert.ok(Math.hypot(dx, dz) < 0.3 && r >= 3.0 && r <= 3.4, `collider ${m.colliders[0]}`);
});

test('kit: bridge_old metadata gives the deck height and length, and matches the model', () => {
  const m = meta('bridge_old');
  const near = model('bridge_old');
  assert.equal(m.kind, 'bridge_old');
  assert.equal(m.blocks, false, 'the bridge does not block; Task 3 makes the deck drivable through the height map');
  const d = m.deck;
  assert.equal(d.axis, 'x');
  assert.equal(d.length, 22);
  assert.equal(d.width, 6);
  // origin at the deck top: level_lib's place() puts y on the ground, which Task 3 raises to the deck
  assert.equal(d.height, 0, 'the origin is the top of the deck');
  assert.ok(m.arch.springing < -3 && m.arch.crown < -0.5 && m.arch.crown > m.arch.springing, `arch ${JSON.stringify(m.arch)}`);
  assert.ok(d.clear_width >= 4.2 && d.clear_width < d.width, `clear width ${d.clear_width} (a tank is 3.8 m wide)`);
  // the model: 22 m along x between its ends, 6 m across, low parapets above the deck, the
  // deck's ends at x = +-length / 2
  const sx = near.max[0] - near.min[0];
  const sz = near.max[2] - near.min[2];
  assert.ok(Math.abs(sx - d.length) <= 0.5, `x extent ${sx.toFixed(2)} vs deck length ${d.length}`);
  assert.ok(Math.abs(near.max[0] + near.min[0]) < 0.3, 'centred on the origin along x');
  assert.ok(sz >= d.width - 0.1 && sz <= d.width + 0.8, `z extent ${sz.toFixed(2)} vs width ${d.width}`);
  const parapet = near.max[1] - d.height;
  assert.ok(parapet >= 0.4 && parapet <= 1.2, `parapets ${parapet.toFixed(2)} m above the deck`);
  assert.ok(near.min[1] <= m.bottom + 0.05 && m.bottom < 0, `bottom ${near.min[1].toFixed(2)} vs metadata ${m.bottom}`);
});

test('kit: the renderer draws the ruin and the bridge as granite with their far models', () => {
  assert.equal(propFamily('ruin_tower'), 'rock');
  assert.equal(propFamily('bridge_old'), 'rock');
  assert.ok(hasFarModel('ruin_tower') && hasFarModel('bridge_old'));
});

// The pines' mid models (props_layout.js PINE_KINDS = props.py MID_KINDS, drawn by the phone
// presets between the screen distance and the far switch): the near tree without its clumps'
// undersides.
for (const kind of PINE_KINDS) {
  test(`kit: ${kind}_mid is the near tree with fewer triangles: same parts, attributes and box`, () => {
    assert.ok(hasMidModel(kind));
    const near = model(kind);
    const mid = model(`${kind}_mid`);
    for (const a of mid.attributes) assert.deepEqual(a, ATTRIBUTES, `${kind}_mid attributes`);
    assert.deepEqual([...mid.parts].sort((a, b) => a - b), [...near.parts].sort((a, b) => a - b));
    assert.ok(mid.tris < 0.8 * near.tris && mid.tris > 0.6 * near.tris, `mid ${mid.tris} triangles vs near ${near.tris}`);
    for (let i = 0; i < 3; i++) {
      const sn = near.max[i] - near.min[i];
      assert.ok(Math.abs(mid.max[i] - near.max[i]) <= 0.02 * sn && Math.abs(mid.min[i] - near.min[i]) <= 0.02 * sn,
        `${'xyz'[i]}: mid ${mid.min[i].toFixed(2)}..${mid.max[i].toFixed(2)} vs near ${near.min[i].toFixed(2)}..${near.max[i].toFixed(2)}`);
    }
    // apex, top plate and rim of every clump, trunk and branches are the near tree's own
    // vertices (exact positions); only the clumps' bottom points may differ
    const corners = new Set(triangles(kind).flat().map((p) => p.map((c) => c.toFixed(4)).join(',')));
    const midCorners = [...new Set(triangles(`${kind}_mid`).flat().map((p) => p.map((c) => c.toFixed(4)).join(',')))];
    const shared = midCorners.filter((k) => corners.has(k)).length;
    assert.ok(shared / midCorners.length > 0.9, `${(100 * shared / midCorners.length).toFixed(1)} % of the mid vertices are near vertices`);
  });
}
// The other mid models (#217): island_04's kinds (desert.py) and the older kinds' ones made from the near file (mids.py).
for (const kind of [...DESERT_KINDS, ...DERIVED_MID_KINDS]) {
  test(`kit: ${kind}_mid has fewer triangles, the near model's parts and its box`, () => {
    const near = model(kind), mid = model(`${kind}_mid`);
    for (const a of mid.attributes) assert.deepEqual(a, ATTRIBUTES, `${kind}_mid attributes`);
    for (const p of mid.parts) assert.ok(near.parts.has ? near.parts.has(p) : near.parts.includes(p), `part ${p} is not in the near model`);
    assert.ok(mid.tris < 0.75 * near.tris, `mid ${mid.tris} triangles vs near ${near.tris}`);
    // what is under the ground may go; what stands above it keeps its outline
    for (let i = 0; i < 3; i++) {
      const tol = i === 1 ? 0.02 * (near.max[1] - near.min[1]) : 0.6; // sideways: loose bricks, pots and leaf tips may go
      assert.ok(Math.abs(mid.max[i] - near.max[i]) <= tol, `${'xyz'[i]} max: mid ${mid.max[i].toFixed(2)} vs near ${near.max[i].toFixed(2)}`);
      if (i !== 1) assert.ok(Math.abs(mid.min[i] - near.min[i]) <= tol, `${'xyz'[i]} min: mid ${mid.min[i].toFixed(2)} vs near ${near.min[i].toFixed(2)}`);
    }
  });
}
test('kit: the mid files are exactly MID_KINDS, the Python lists agree, and every level\'s trees are in it', () => {
  for (const kind of ['bush_a', 'cliff_big_a', 'boulder_a']) assert.equal(hasMidModel(kind), false, kind);
  const files = readdirSync(MODELS).filter((f) => f.endsWith('_mid.glb')).map((f) => f.slice(0, -'_mid.glb'.length)).sort();
  assert.deepEqual(files, [...MID_KINDS].sort());
  // props.py keeps its own copy of the list (Python); it must say the same
  const py = readFileSync(fileURLToPath(new URL('../tools/blender/kit/props.py', import.meta.url)), 'utf8');
  const pyList = JSON.parse(py.match(/^MID_KINDS = (\[[^\]]*\])/m)[1].replaceAll("'", '"'));
  assert.deepEqual(pyList, [...PINE_KINDS]);
  const kit = (f) => readFileSync(fileURLToPath(new URL(`../tools/blender/kit/${f}`, import.meta.url)), 'utf8');
  const derived = [...kit('mids.py').match(/^KINDS = \{([^}]*)\}/m)[1].matchAll(/"(\w+)":/g)].map((m) => m[1]);
  assert.deepEqual(derived, [...DERIVED_MID_KINDS]);
  const desert = kit('desert.py').match(/^KINDS = PALMS \+ (\[[^\]]*\])/m)[1];
  assert.deepEqual(JSON.parse(desert), DESERT_KINDS.filter((k) => !k.startsWith('palm_')));
  // a tree kind on any level without a mid model would fall back to near and far on the phones
  const levels = fileURLToPath(new URL('../levels/', import.meta.url));
  for (const level of readdirSync(levels)) {
    const path = `${levels}${level}/props.json`;
    if (!existsSync(path)) continue;
    const props = JSON.parse(readFileSync(path, 'utf8'));
    const kinds = new Set((Array.isArray(props) ? props : props.props).map((p) => p.kind));
    for (const kind of kinds) if (isTreeKind(kind)) assert.ok(hasMidModel(kind), `${level}: ${kind} has no mid model`);
  }
});

test('kit: the Workshop has its moving nodes, fits round its footprint (14 x 12 m, a metre or so of plinth, fence and lamps beyond) and stays under its triangle budget', () => {
  const nodes = (name) => readGlb(`${MODELS}${name}.glb`).json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name).sort();
  const all = ['base', 'crane_arm', 'flag', 'lights', 'lights_lvl2', 'lvl2', 'opening_repair'], doors = ['door_build', 'door_repair'];
  for (const lod of [1, 2, 3]) assert.deepEqual(nodes(modelName(BUILDINGS, 'workshop', lod)), [...all, ...(lod < 3 ? doors : [])].sort(), `lod${lod}`);
  const m = model(modelName(BUILDINGS, 'workshop', 1));
  assert.ok(m.min[0] >= -8.6 && m.max[0] <= 8.6 && m.min[2] >= -7.2 && m.max[2] <= 7.2, `footprint ${m.min} .. ${m.max}`);
  assert.ok(m.min[1] >= -1.3 && m.min[1] < 0, 'the plinth reaches below the floor');
  [7800, 2500, 1000].forEach((limit, i) => assert.ok(model(modelName(BUILDINGS, 'workshop', i + 1)).tris <= limit, `lod${i + 1}`)); // power_buildings.py LIMITS: level 1 near 6000 + level 2 1800
});

/** Triangles per mesh node of a GLB, by node name. */
function nodeTris(name) {
  const glb = readGlb(`${MODELS}${name}.glb`);
  const out = {};
  for (const node of glb.json.nodes) {
    if (node.mesh === undefined) continue;
    out[node.name] = 0;
    for (const prim of glb.json.meshes[node.mesh].primitives) {
      out[node.name] += (prim.indices !== undefined ? glb.json.accessors[prim.indices].count : glb.json.accessors[prim.attributes.POSITION].count) / 3;
    }
  }
  return out;
}

// The buildings rebuilt in the smooth shape (bevelled walls and plates, lofted heads, smooth barrels): each near model has more
// triangles than the old blocky one's whole budget (workshop level 1 4000, a turret 1800, the HQ 3500), within the new limits
// (buildings.py LIMITS, 1.5 times the old ones; the HQ of #241: power_buildings.py).
test('kit: the Workshop, the turrets and the HQ are rebuilt in the smooth shape (near triangles over the old budgets, under the new)', () => {
  const ws = nodeTris(modelName(BUILDINGS, 'workshop', 1));
  const level2 = ws.lvl2 + ws.lights_lvl2 + ws.crane_arm, level1 = Object.values(ws).reduce((a, b) => a + b, 0) - level2; // what the upgrade adds, what level 1 draws
  assert.ok(level1 > 4000 && level1 <= 6000, `workshop level 1: ${level1} triangles`);
  assert.ok(level2 <= 1800, `workshop level 2 (annex, crane arm, their lights): ${level2} triangles`);
  for (const name of ['turret_gun', 'turret_rocket']) {
    const tris = model(modelName(BUILDINGS, name, 1)).tris;
    assert.ok(tris > 1800 && tris <= 2700, `${name}: ${tris} triangles`);
  }
  const hq = model(modelName(BUILDINGS, 'base_hq', 1)).tris;
  assert.ok(hq > 3500 && hq <= 8000, `base_hq: ${hq} triangles`);
});

test('kit: the turrets have a base and a head node (the head yaws), stay under their triangle budgets and round their 4 x 4 m footprint', () => {
  const nodes = (name) => readGlb(`${MODELS}${name}.glb`).json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name).sort();
  for (const name of ['turret_gun', 'turret_rocket']) {
    assert.deepEqual(nodes(modelName(BUILDINGS, name, 1)), ['base', 'head'], name);
    assert.deepEqual(nodes(modelName(BUILDINGS, name, 2)), ['base', 'head'], modelName(BUILDINGS, name, 2));
    const m = model(modelName(BUILDINGS, name, 1)), far = model(modelName(BUILDINGS, name, 2)), far3 = model(modelName(BUILDINGS, name, 3));
    assert.ok(m.tris <= 2700 && far.tris <= 1100 && far3.tris <= 400, `${name}: ${m.tris} / ${far.tris} / ${far3.tris} triangles (near, medium, far)`);
    assert.ok(m.min[0] >= -2.9 && m.max[2] <= 2.9 && m.min[2] >= -2.9, `${name} footprint ${m.min} .. ${m.max}`);
    assert.ok(m.min[1] >= -1.4 && m.min[1] < 0, 'the foot reaches below the floor');
    assert.ok(m.max[1] > 2.5 && m.max[1] <= 4, `${name}: about 3 m high (${m.max[1]})`);
  }
  const head = readGlb(`${MODELS}${modelName(BUILDINGS, 'turret_gun', 1)}.glb`).json.nodes.find((n) => n.name === 'head');
  assert.ok(Math.abs(head.translation[1] - 1.1) < 1e-6, 'the gun head turns about its pivot');
  const hr = readGlb(`${MODELS}${modelName(BUILDINGS, 'turret_rocket', 1)}.glb`).json.nodes.find((n) => n.name === 'head');
  assert.ok(Math.abs(hr.translation[1] - 2.25) < 1e-6, 'the rocket head turns and tips about its trunnion');
  // the rocket turret's pedestal ends under its bearing plate (2.05 m), below the trunnion: nothing of the base rises into the
  // pod, which tips about the trunnion (near and far)
  for (const name of [modelName(BUILDINGS, 'turret_rocket', 1), modelName(BUILDINGS, 'turret_rocket', 2)]) {
    const glb = readGlb(`${MODELS}${name}.glb`).json;
    const base = glb.nodes.find((n) => n.name === 'base');
    const top = glb.accessors[glb.meshes[base.mesh].primitives[0].attributes.POSITION].max[1] + (base.translation?.[1] ?? 0);
    assert.ok(top <= 2.06, `${name}: the base reaches ${top.toFixed(2)} m, above the bearing plate`);
  }
});
