// The paint masks of the buildings (Task 12; tools/blender/kit/buildings.py and power_buildings.py through paint_mask.py): one
// square opaque RGB PNG per model (no alpha: a premultiplying decoder would wipe RGB under A 0), assets/models/buildings/<id>/<id>_lod1_mask.png (512 px a side as the tanks'; 1024 for the big Workshop and HQ,
// so their texels are not four times coarser), covering its near model (the top three quarters of the rows) and its far
// one (the bottom quarter). R 0 everywhere (owner, 10 December 2026: camo only on the Bison, the Scorpion and the Jackal;
// the buildings show the plain side paint), G markings (128 none: painted grilles, door slats, seams,
// lattices), B wear (buildings carry no number plates: TEXCOORD_1 is (-1, -1)). Every mesh of a model carries TEXCOORD_0 (into the
// mask) and TEXCOORD_1 ((-1, -1) everywhere), so all meshes of one model have the same attributes.
// _PART 7 (buildings only) is metal in its own colour that takes the mask's markings and wear (the crane's lattice, the
// HQ's vent grille); concrete, earth, sandbags, glass, lamps and other metal (1, 4, 5, 6) keep their vertex colours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUILDINGS as GROUP, modelName, maskName } from '../src/render/model_files.js';
import { cross, mix, nodeTriangles, readGlb, readMask, sampleMask } from './helpers/glb.js';

const near = (id) => modelName(GROUP, id, 1), far = (id) => modelName(GROUP, id, 2), maskOf = (id) => maskName(GROUP, id, 1); // models/buildings/<id>/<id>_lod1, _lod2, _lod1_mask
const MODELS = fileURLToPath(new URL('../assets/models/', import.meta.url));
const ATTRIBUTES_MASKED = ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0', 'TEXCOORD_1', '_PART'];
const BUILDINGS = ['workshop', 'turret_gun', 'turret_rocket', 'base_hq', 'tank_works', 'plant', 'repair_bay', 'ext_wheeled', 'ext_tracked']; // the Workshop, Tank Works and repair bay retired (#295), still on disk
const SIZE = { workshop: 1024, turret_gun: 512, turret_rocket: 512, base_hq: 1024, tank_works: 1024, plant: 1024, repair_bay: 1024, ext_wheeled: 512, ext_tracked: 512 };
const PAINTED = new Set([0, 2, 3]);
const MARKED_METAL = 7;
/** The parts that fill the mask: the painted ones; the repair bay (#242) has no side-tinted paint but the player's colour, its steel and concrete are marked metal. */
const filling = (model) => (model === 'repair_bay' ? new Set([MARKED_METAL]) : PAINTED);

// Without the flag (#240): its cloth (_PART 6, never masked) has UVs of its own and its sticker plates a TEXCOORD_1: tests/power_buildings.test.js
const meshNodes = (name) => readGlb(name).json.nodes.filter((n) => n.mesh !== undefined && n.name !== 'flag').map((n) => n.name);
const normalOf = (t) => {
  const c = cross([0, 1, 2].map((k) => t.p[1][k] - t.p[0][k]), [0, 1, 2].map((k) => t.p[2][k] - t.p[0][k]));
  const len = Math.hypot(...c);
  return { n: len > 1e-12 ? c.map((v) => v / len) : [0, 0, 0], area: len / 2 };
};

/** Every texel (index y * size + x) under a triangle of `name` whose part is in `parts`, rasterised through TEXCOORD_0. */
function texelsOf(name, parts, size) {
  const out = new Set();
  for (const node of meshNodes(name)) {
    for (const t of nodeTriangles(name, node)) {
      if (!parts.has(t.part)) continue;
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

/** G samples (a grid of `steps` per edge) on the triangles of `name`'s node `node` that `keep(t, normal)` picks and inside `inside(p)`: {slat (< 70), gap (128), n}. */
async function gSamples(name, node, keep, inside = () => true, steps = 120) {
  const mask = await readMask(`${name.replace(/_lod2$/, '_lod1')}_mask.png`);
  const g = { slat: 0, gap: 0, n: 0 };
  for (const t of nodeTriangles(name, node)) {
    const { n } = normalOf(t);
    if (!keep(t, n)) continue;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const w = [i / steps, j / steps, 1 - (i + j) / steps];
      const p = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]);
      if (!inside(p)) continue;
      const v = sampleMask(mask, ...mix(t.uv0, w))[1];
      g.n++;
      if (v < 70) g.slat++; else if (Math.abs(v - 128) <= 2) g.gap++;
    }
  }
  return g;
}

for (const model of BUILDINGS) {
  test(`paint: ${model} (near and far): every mesh carries TEXCOORD_0 and TEXCOORD_1, (-1, -1) everywhere (no number plates); _PART 0..7`, () => {
    for (const name of [near(model), far(model)]) {
      const { json } = readGlb(name);
      for (const node of json.nodes.filter((n) => meshNodes(name).includes(n.name))) {
        for (const prim of json.meshes[node.mesh].primitives) assert.deepEqual(Object.keys(prim.attributes).sort(), ATTRIBUTES_MASKED, `${name} ${node.name} attributes`);
        for (const t of nodeTriangles(name, node.name)) {
          assert.ok(t.part >= 0 && t.part <= 7, `${name} ${node.name} _PART ${t.part}`);
          for (const c of t.uv1) assert.deepEqual(c, [-1, -1], `${name} ${node.name}: TEXCOORD_1 off a plate`);
        }
      }
    }
  });

  const size = SIZE[model];
  test(`paint: ${maskOf(model)}.png is ${size} x ${size} opaque RGB, R 0 everywhere (no camo); the painted parts in their rows (near, far), subtle markings, some wear`, async () => {
    assert.ok(existsSync(`${MODELS}${maskOf(model)}.png`), `assets/models/${maskOf(model)}.png is missing`);
    const mask = await readMask(`${maskOf(model)}.png`);
    assert.equal(mask.width, size);
    assert.equal(mask.height, size);
    assert.equal(mask.colourType, 2, 'RGB without alpha (premultiplying decoders keep every texel)');
    for (let i = 0; i < size * size; i++) {
      if (mask.data[4 * i] !== 0) assert.fail(`R ${mask.data[4 * i]} at texel ${i}: no camo on a building`);
      if (mask.data[4 * i + 3] !== 255) assert.fail(`A ${mask.data[4 * i + 3]} at texel ${i}: the mask is opaque`);
    }
    for (const [name, rows] of [[near(model), [0, size * 3 / 4]], [far(model), [size * 3 / 4, size]]]) {
      const texels = texelsOf(name, filling(model), size);
      let g = 0, gDark = 0, b = 0;
      for (const i of texels) {
        const y = Math.floor(i / size);
        assert.ok(y >= rows[0] && y < rows[1], `${name}: texel row ${y} outside rows ${rows[0]}..${rows[1] - 1}`);
        const gv = mask.data[4 * i + 1];
        if (Math.abs(gv - 128) <= 2) g++; else if (gv < 128) gDark++;
        if (mask.data[4 * i + 2] > 0) b++;
      }
      const n = texels.size;
      console.log(`# ${name}: ${n} painted texels, markings dark ${(100 * gDark / n).toFixed(1)} %, wear ${(100 * b / n).toFixed(1)} %`);
      assert.ok(n > (name === near(model) ? 5000 : 200), `${name}: ${n} painted texels`);
      if (name === near(model)) {
        assert.ok(g / n >= 0.6, `${name}: markings stay subtle, G 128 on ${(100 * g / n).toFixed(1)} %`);
        assert.ok(gDark > 0, `${name}: some painted lines (darker G)`);
        assert.ok(b / n >= 0.01 && b / n <= 0.3, `${name}: wear on ${(100 * b / n).toFixed(1)} %`);
      }
    }
  });

  test(`paint: ${model}: concrete, earth, glass, lamps and plain metal point at neutral texels (R 0, G 128, B 0); marked metal R 0`, async () => {
    const mask = await readMask(`${maskOf(model)}.png`);
    for (const name of [near(model), far(model)]) {
      for (const node of meshNodes(name)) {
        for (const t of nodeTriangles(name, node)) {
          if (PAINTED.has(t.part)) continue;
          const [r, g, bl, a] = sampleMask(mask, ...mix(t.uv0, [1 / 3, 1 / 3, 1 / 3]));
          assert.equal(r, 0, `${name} ${node}: R ${r} on _PART ${t.part}`);
          assert.equal(a, 255, `${name} ${node}: A on _PART ${t.part} (opaque)`);
          if (t.part !== MARKED_METAL) assert.ok(g === 128 && bl === 0, `${name} ${node}: _PART ${t.part} samples G ${g}, B ${bl}`);
        }
      }
    }
  });
}

// The detail Task 11 left for the mask, painted in G (glTF axes in each node's own frame: x forward, y up, z = -Blender y).
test('paint: the Workshop\'s roller doors are painted slats in G (dark lines across, plain between)', async () => {
  for (const [node, facing] of [['door_build', [1, 0, 0]], ['door_repair', [0, 0, -1]]]) {
    const g = await gSamples(near('workshop'), node, (t, n) => t.part === 0 && n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] > 0.9);
    assert.ok(g.slat > 50 && g.gap > 50, `${node}: slat samples ${g.slat}, between ${g.gap}`);
  }
});

test('the Workshop\'s crane mast and jib are a modelled lattice of marked metal (_PART 7), near: many thin members, none of it painted on a solid bar', async () => {
  for (const node of ['lvl2', 'crane_arm']) {
    const steep = nodeTriangles(near('workshop'), node).filter((t) => t.part === MARKED_METAL);
    assert.ok(steep.length > 250, `${node}: ${steep.length} triangles of marked metal`);
    // the mast stands at Blender (-6.3, -5.5), glTF (x, z) = (-6.3, 5.5); the annex's seams, door ribs and grilles round it are marked metal too
    const g = await gSamples(near('workshop'), node, (t) => t.part === MARKED_METAL, (p) => node === 'crane_arm' || Math.hypot(p[0] + 6.3, p[2] - 5.5) < 0.5);
    assert.ok(g.n > 1000 && g.slat === 0, `${node}: ${g.n} samples, ${g.slat} painted gaps`);
  }
});

test('paint: the HQ\'s roof vent unit carries its grille in G (marked metal, _PART 7)', async () => {
  const g = await gSamples(near('base_hq'), 'base', (t, n) => t.part === MARKED_METAL && Math.abs(n[1]) < 0.3);
  assert.ok(g.slat > 30 && g.gap > 30, `vent grille samples ${g.slat}, between ${g.gap}`);
});
