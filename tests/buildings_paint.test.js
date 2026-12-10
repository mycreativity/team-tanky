// The paint masks of the buildings (Task 12; tools/blender/kit/buildings.py and base_hq.py through paint_mask.py): one
// square RGBA PNG per model, assets/models/<model>_mask.png (512 px a side as the tanks'; 1024 for the big Workshop and HQ,
// so their texels are not four times coarser), covering its near model (the top three quarters of the rows) and its far
// one (the bottom quarter). R the camo zone (0, 128, 255) on the painted parts, G markings (128 none: painted grilles, door slats, seams,
// lattices), B wear, A 0 everywhere (buildings carry no number plates). Every mesh of a model carries TEXCOORD_0 (into the
// mask) and TEXCOORD_1 ((-1, -1) everywhere), so all meshes of one model have the same attributes.
// _PART 7 (buildings only) is metal in its own colour that takes the mask's markings and wear (the crane's lattice, the
// HQ's vent grille); concrete, earth, sandbags, glass, lamps and other metal (1, 4, 5, 6) keep their vertex colours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { closestOnTriangle, cross, mix, nodeTriangles, readGlb, readMask, sampleMask } from './helpers/glb.js';

const MODELS = fileURLToPath(new URL('../assets/models/', import.meta.url));
const ATTRIBUTES_MASKED = ['COLOR_0', 'NORMAL', 'POSITION', 'TEXCOORD_0', 'TEXCOORD_1', '_PART'];
// per model: the node whose painted faces near and far are compared (the turrets' bases are concrete: their heads)
const BUILDINGS = { workshop: 'base', turret_gun: 'head', turret_rocket: 'head', base_hq: 'base' };
const SIZE = { workshop: 1024, turret_gun: 512, turret_rocket: 512, base_hq: 1024 };
const PAINTED = new Set([0, 2, 3]);
const MARKED_METAL = 7;
const ZONES = [0, 128, 255];
const zoneOf = (r) => (r < 64 ? 0 : r < 192 ? 1 : 2);

const meshNodes = (name) => readGlb(name).json.nodes.filter((n) => n.mesh !== undefined).map((n) => n.name);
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
  const mask = await readMask(`${name.replace(/_far$/, '')}_mask.png`);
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

for (const [model, compare] of Object.entries(BUILDINGS)) {
  test(`paint: ${model} (near and far): every mesh carries TEXCOORD_0 and TEXCOORD_1, (-1, -1) everywhere (no number plates); _PART 0..7`, () => {
    for (const name of [model, `${model}_far`]) {
      const { json } = readGlb(name);
      for (const node of json.nodes.filter((n) => n.mesh !== undefined)) {
        for (const prim of json.meshes[node.mesh].primitives) assert.deepEqual(Object.keys(prim.attributes).sort(), ATTRIBUTES_MASKED, `${name} ${node.name} attributes`);
        for (const t of nodeTriangles(name, node.name)) {
          assert.ok(t.part >= 0 && t.part <= 7, `${name} ${node.name} _PART ${t.part}`);
          for (const c of t.uv1) assert.deepEqual(c, [-1, -1], `${name} ${node.name}: TEXCOORD_1 off a plate`);
        }
      }
    }
  });

  const size = SIZE[model];
  test(`paint: ${model}_mask.png is ${size} x ${size} RGBA, A 0; R in three camo zones on the painted parts (near and far in their rows), subtle markings, some wear`, async () => {
    assert.ok(existsSync(`${MODELS}${model}_mask.png`), `assets/models/${model}_mask.png is missing`);
    const mask = await readMask(`${model}_mask.png`);
    assert.equal(mask.width, size);
    assert.equal(mask.height, size);
    assert.equal(mask.colourType, 6, 'RGBA');
    for (let i = 0; i < size * size; i++) if (mask.data[4 * i + 3] !== 0) assert.fail(`A ${mask.data[4 * i + 3]} at texel ${i}`);
    for (const [name, rows] of [[model, [0, size * 3 / 4]], [`${model}_far`, [size * 3 / 4, size]]]) {
      const texels = texelsOf(name, PAINTED, size);
      const counts = [0, 0, 0];
      let g = 0, gDark = 0, b = 0;
      for (const i of texels) {
        const y = Math.floor(i / size);
        assert.ok(y >= rows[0] && y < rows[1], `${name}: texel row ${y} outside rows ${rows[0]}..${rows[1] - 1}`);
        counts[zoneOf(mask.data[4 * i])]++;
        const gv = mask.data[4 * i + 1];
        if (Math.abs(gv - 128) <= 2) g++; else if (gv < 128) gDark++;
        if (mask.data[4 * i + 2] > 0) b++;
      }
      const n = texels.size;
      let touching = 0;
      for (const i of texels) {
        if (zoneOf(mask.data[4 * i]) !== 0) continue;
        for (const j of [i + 1, i - 1, i + size, i - size]) if (texels.has(j) && zoneOf(mask.data[4 * j]) === 2) touching++;
      }
      const share = counts.map((c) => c / n);
      console.log(`# ${name}: ${n} painted texels, camo zones ${share.map((v) => (100 * v).toFixed(1)).join(' / ')} %, `
        + `markings dark ${(100 * gDark / n).toFixed(1)} %, wear ${(100 * b / n).toFixed(1)} %`);
      assert.ok(n > (name === model ? 5000 : 200), `${name}: ${n} painted texels`);
      assert.ok(touching <= 0.002 * n, `${name}: ${touching} base texels next to third-tone texels`);
      const least = name === model ? 0.15 : 0.08; // the far heads are small: a few hundred texels
      for (const [z, sh] of share.entries()) assert.ok(sh >= least, `${name}: zone ${ZONES[z]} on ${(100 * sh).toFixed(1)} % of the painted texels`);
      if (name === model) {
        assert.ok(g / n >= 0.6, `${name}: markings stay subtle, G 128 on ${(100 * g / n).toFixed(1)} %`);
        assert.ok(gDark > 0, `${name}: some painted lines (darker G)`);
        assert.ok(b / n >= 0.01 && b / n <= 0.3, `${name}: wear on ${(100 * b / n).toFixed(1)} %`);
      }
    }
  });

  test(`paint: ${model}: concrete, earth, glass, lamps and plain metal point at neutral texels (R 0, G 128, B 0); marked metal has no camo`, async () => {
    const mask = await readMask(`${model}_mask.png`);
    for (const name of [model, `${model}_far`]) {
      for (const node of meshNodes(name)) {
        for (const t of nodeTriangles(name, node)) {
          if (PAINTED.has(t.part)) continue;
          const [r, g, bl, a] = sampleMask(mask, ...mix(t.uv0, [1 / 3, 1 / 3, 1 / 3]));
          assert.equal(r, 0, `${name} ${node}: R ${r} on _PART ${t.part}`);
          assert.equal(a, 0, `${name} ${node}: A on _PART ${t.part}`);
          if (t.part !== MARKED_METAL) assert.ok(g === 128 && bl === 0, `${name} ${node}: _PART ${t.part} samples G ${g}, B ${bl}`);
        }
      }
    }
  });

  test(`paint: ${model} near and far show the same camo (R through each model's UVs on the ${compare} node's painted faces, 85 %)`, async () => {
    const mask = await readMask(`${model}_mask.png`);
    const near = nodeTriangles(model, compare).filter((t) => PAINTED.has(t.part));
    const far = nodeTriangles(`${model}_far`, compare).filter((t) => PAINTED.has(t.part));
    const big = near.filter((t) => normalOf(t).area > 0.02);
    let tried = 0, same = 0;
    for (let i = 0; tried < 60 && i < big.length * 4; i++) {
      const t = big[(i * 7919) % big.length];
      const w = [[0.2, 0.3, 0.5], [0.6, 0.2, 0.2], [1 / 3, 1 / 3, 1 / 3], [0.15, 0.7, 0.15]][i % 4];
      const p = [0, 1, 2].map((k) => w[0] * t.p[0][k] + w[1] * t.p[1][k] + w[2] * t.p[2][k]);
      let best = null;
      for (const f of far) {
        const c = closestOnTriangle(p, f.p);
        if (!best || c.dist < best.dist) best = { ...c, f };
      }
      if (!best || best.dist > 0.08) continue; // a near-only surface or a far shortcut
      tried++;
      const rn = sampleMask(mask, ...mix(t.uv0, w))[0], rf = sampleMask(mask, ...mix(best.f.uv0, best.bary))[0];
      if (zoneOf(rn) === zoneOf(rf)) same++;
    }
    assert.ok(tried >= 30, `${tried} points with a far surface within 8 cm`);
    assert.ok(same >= 0.85 * tried, `${same} of ${tried} points in the same camo zone`);
  });
}

// The detail Task 11 left for the mask, painted in G (glTF axes in each node's own frame: x forward, y up, z = -Blender y).
test('paint: the Workshop\'s roller doors are painted slats in G (dark lines across, plain between)', async () => {
  for (const [node, facing] of [['door_build', [1, 0, 0]], ['door_repair', [0, 0, -1]]]) {
    const g = await gSamples('workshop', node, (t, n) => t.part === 0 && n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] > 0.9);
    assert.ok(g.slat > 50 && g.gap > 50, `${node}: slat samples ${g.slat}, between ${g.gap}`);
  }
});

test('paint: the Workshop\'s crane mast and jib carry their lattice in G (marked metal, _PART 7), near', async () => {
  for (const node of ['lvl2', 'crane_arm']) {
    const g = await gSamples('workshop', node, (t, n) => t.part === MARKED_METAL && Math.abs(n[1]) < 0.3);
    assert.ok(g.slat > 50 && g.gap > 50, `${node}: lattice samples ${g.slat}, between ${g.gap}`);
  }
});

test('paint: the HQ\'s roof vent unit carries its grille in G (marked metal, _PART 7)', async () => {
  const g = await gSamples('base_hq', 'base', (t, n) => t.part === MARKED_METAL && Math.abs(n[1]) < 0.3);
  assert.ok(g.slat > 30 && g.gap > 30, `vent grille samples ${g.slat}, between ${g.gap}`);
});
