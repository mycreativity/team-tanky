// The player's insignia on the units (#450; src/render/tank_view.js STICKERS_AT): few, small, alike left and right, and in every level of detail
// whole on one flat painted face, off the edges, seams, hatches and grilles. A new model file (an lod0) is checked as soon as it is there.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { KINDS } from '../src/sim/kinds.js';
import { UNITS, modelName, maskName } from '../src/render/model_files.js';
import { nodeTriangles, readGlb, readMask, sampleMask } from './helpers/glb.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { STICKERS_AT, HULL_DIMS } = await import('../src/render/tank_view.js');

const DRAWN = Object.keys(KINDS).filter((k) => k !== 'dragonfly'); // the Kestrel's drone: too small for one
const TOP_ONLY = new Set(['radar']); // the Owl (#404): its hull has no flat clean 0.25 m on the sides, only 45 degree slopes and what the wheels hide
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const isSide = (n) => Math.abs(n[2]) > 0.5;
/** The shader's axes on a face: right and up of the insignia as it is read from outside. */
const axes = (n) => { const right = unit(cross([0, 1, 0], n)); return { right, up: cross(n, right) }; };

test('at most three insignia a unit (a side box is two), none on the nose or the rear, no kind forgotten', () => {
  assert.deepEqual(Object.keys(STICKERS_AT).sort(), [...DRAWN].sort());
  for (const kind of DRAWN) {
    const boxes = STICKERS_AT[kind], sides = boxes.filter((b) => isSide(b[2]));
    assert.equal(sides.length, TOP_ONLY.has(kind) ? 0 : 1, `${kind}: one on each side`);
    if (TOP_ONLY.has(kind)) assert.equal(boxes.length, 1, `${kind}: one on top`);
    assert.ok(sides.length * 2 + (boxes.length - sides.length) <= 3, `${kind}: at most three`);
    for (const [node, , n] of boxes) {
      assert.ok(node === 'hull' || node === 'turret');
      assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-2, `${kind}: a unit normal`);
      assert.ok(Math.abs(n[0]) < 0.1, `${kind}: not on the nose, the glacis or the rear`);
      if (isSide(n)) assert.ok(axes(n).up[1] > 0.9, `${kind}: upright on the side`);
      else assert.ok(axes(n).up[0] > 0.99, `${kind}: on top, its head towards the front`);
    }
  }
});

test('small: at most a tenth of the vehicle, and alike in metres', () => {
  for (const kind of DRAWN) for (const [, , , size] of STICKERS_AT[kind]) {
    assert.ok(size <= 0.1 * HULL_DIMS[kind].L, `${kind}: ${size} m on ${HULL_DIMS[kind].L} m`);
    assert.ok(size >= 0.25 && size <= 0.5, `${kind}: ${size} m`);
  }
});

const meshOf = (kind, node) => (kind === 'raider' && node === 'turret' ? 'gun' : node); // the Fox's launcher (#429) is a mesh and a frame of its own; the shader knows it by its part
const isPlate = (t) => t.uv1 && t.uv1[0][0] >= 0; // the plates are not drawn on a side with a look
const nodesOf = (name) => { // [{node, at}]: the meshes with their place; a turned node (none of the hull or turret) is left out of the view from outside
  const { json } = readGlb(name), out = [];
  const walk = (i, at, turned) => {
    const n = json.nodes[i], t = n.translation ?? [0, 0, 0], here = at.map((v, k) => v + t[k]), bent = turned || !!n.rotation?.some((v, k) => Math.abs(v - (k === 3 ? 1 : 0)) > 1e-3);
    if (n.mesh !== undefined) out.push({ node: n.name, at: here, turned: bent });
    for (const c of n.children ?? []) walk(c, here, bent);
  };
  for (const r of json.scenes[json.scene ?? 0].nodes) walk(r, [0, 0, 0], false);
  return out;
};

for (const kind of DRAWN) {
  test(`${kind}: whole on one flat, painted, clean face in every level of detail, and on no other part`, async () => {
    for (const lod of [0, 1, 2, 3]) {
      const name = modelName(UNITS, kind, lod);
      if (!fs.existsSync(new URL(`../assets/models/${name}.glb`, import.meta.url))) continue;
      const mask = await readMask(`${maskName(UNITS, kind, lod === 0 ? 0 : 1)}.png`);
      const meshes = nodesOf(name).map((m) => ({ ...m, tris: nodeTriangles(name, m.node).filter((t) => !isPlate(t)) }));
      for (const [node, c, n0, size] of STICKERS_AT[kind]) for (const mirror of isSide(n0) ? [1, -1] : [1]) {
        const n = [n0[0], n0[1], n0[2] * mirror], centre = [c[0], c[1], c[2] * mirror], { right, up } = axes(n), half = size / 2;
        const own = meshOf(kind, node), home = meshes.find((m) => m.node === own).at;
        const points = [];
        for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) if (Math.hypot(i, j) <= 6.5) points.push({ u: i / 6 * half, v: j / 6 * half, d: -Infinity, hit: null });
        for (const m of meshes) for (const t of m.tris) {
          const rel = t.p.map((p) => p.map((v, k) => v - centre[k]));
          const face = cross(rel[1].map((v, k) => v - rel[0][k]), rel[2].map((v, k) => v - rel[0][k])), len = Math.hypot(...face);
          if (len < 1e-10) continue;
          const flat = Math.abs(dot(face, n)) / len, paint = t.part === 0 || t.part === 2 || t.part === 3;
          const inSquare = (q) => [right, up].every((ax) => Math.min(...q.map((p) => dot(p, ax))) < half && Math.max(...q.map((p) => dot(p, ax))) > -half);
          // what the shader paints: a face of any mesh, in that mesh's own frame
          if (m.node !== own && paint && (t.part === 2) === (node === 'turret') && t.part !== 3 && flat >= 0.92 && rel.every((p) => Math.abs(dot(p, n)) <= 0.06) && inSquare(rel))
            assert.fail(`${kind} lod${lod}: an insignia would show on ${m.node} too`);
          if (m.turned) continue;
          const seen = rel.map((p) => p.map((v, k) => v + m.at[k] - home[k]));
          if (!inSquare(seen)) continue;
          const q = seen.map((p) => [dot(p, right), dot(p, up), dot(p, n)]);
          const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (q[1][1] - q[0][1]);
          if (Math.abs(area) < 1e-10) continue;
          for (const s of points) {
            const w1 = ((s.u - q[0][0]) * (q[2][1] - q[0][1]) - (q[2][0] - q[0][0]) * (s.v - q[0][1])) / area;
            const w2 = ((q[1][0] - q[0][0]) * (s.v - q[0][1]) - (s.u - q[0][0]) * (q[1][1] - q[0][1])) / area, w0 = 1 - w1 - w2;
            if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
            const d = w0 * q[0][2] + w1 * q[1][2] + w2 * q[2][2];
            if (d > s.d) Object.assign(s, { d, hit: { m, t, flat, w: [w0, w1, w2] } });
          }
        }
        const where = `${kind} lod${lod}, ${isSide(n) ? (mirror > 0 ? 'right' : 'left') : 'top'}`;
        let seams = 0;
        for (const { d, hit, u, v } of points) {
          const spot = `${where} at ${u.toFixed(2)}, ${v.toFixed(2)}`;
          assert.ok(hit && hit.m.node === own, `${spot}: ${hit ? `covered by ${hit.m.node}` : 'off the unit'}`);
          assert.ok(hit.t.part === (node === 'turret' ? 2 : 0), `${spot}: part ${hit.t.part}, not the paint`);
          assert.ok(Math.abs(d) <= 0.05 && hit.flat >= 0.95, `${spot}: over an edge (${d.toFixed(3)} m, ${hit.flat.toFixed(2)})`);
          const uv = [0, 1].map((k) => hit.w.reduce((sum, w, i) => sum + w * hit.t.uv0[i][k], 0));
          if (sampleMask(mask, ...uv)[1] < 100) seams++; // a seam, a hatch's outline or a grille is dark in the mask's G
        }
        assert.ok(seams <= points.length * 0.04, `${where}: ${seams} of ${points.length} points on a seam or grille`);
      }
    }
  });
}
