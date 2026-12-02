// Kit structures (tools/blender/kit/props.py and structures.py): the huts, the signal tower ruin
// and the old bridge each have a near and a far model, every model carries the _PART attribute
// the renderer breaks it by, the far model keeps the near model's box, and the structures'
// metadata (assets/models/<kind>.json) matches the geometry: the ruin's collider and part
// legend, the bridge's deck height and length.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasFarModel, propFamily } from '../src/render/props_layout.js';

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
