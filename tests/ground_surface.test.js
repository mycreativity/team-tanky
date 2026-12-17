// The drawn ground and the ground units stand on agree (#228 review): on valley_01, at the medium preset's coarse clipmap
// (TERRAIN_DETAIL_FIELD.low) with the rim strips and feature patches (rim_strips.js), how many drivable points of the
// home region are drawn more than 0.3 m off the level's height, seen by the phone's camera at 60, 130 and 280 m, both yaws,
// from a grid of foci (the cameras are fixtures/phone_cameras.json: the real game camera on a 1704 x 786 buffer).
// The sink and the clipmap are the GLSL's (terrain_view.js RIM_DROP_GLSL, terrainSurface), in JS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { sampleHeight } from '../src/world/level.js';
import { buildNavGrid, regionAt } from '../src/world/navgrid.js';
import { baseOf } from '../src/sim/match.js';
import { placeTerrainGrid, TERRAIN_DETAIL_FIELD } from '../src/render/terrain_grid.js';
import { stripRects, stripSurface, featurePatches, RIM_OUT, RIM_IN, PATCH_RAMP } from '../src/render/rim_strips.js';

const ROOT = new URL('../', import.meta.url).pathname;
const cams = JSON.parse(fs.readFileSync(new URL('./fixtures/phone_cameras.json', import.meta.url), 'utf8'));
const sm = (a, b, x) => { const k = Math.min(Math.max((x - a) / (b - a), 0), 1); return k * k * (3 - 2 * k); };
const DROP = 4, RANGE = { min: -1.2, max: 13.28 }, REACH_MARGIN = 8;

async function measure(width) {
  const level = await loadLevelFromDisk(ROOT, 'valley_01'), nav = buildNavGrid(level), h = level.height, det = TERRAIN_DETAIL_FIELD.low;
  const home = regionAt(nav, baseOf(level, 0).x, baseOf(level, 0).z);
  const x0 = level.minX, z0 = level.minZ, x1 = x0 + level.width, z1 = z0 + level.depth;
  const patches = featurePatches(level), rects = stripRects(level, patches);
  const node = (x, z) => sampleHeight(level, Math.min(Math.max(x, x0), x1), Math.min(Math.max(z, z0), z1));
  const sink = (x, z) => {
    const r = Math.min(x - x0, x1 - x, z - z0, z1 - z);
    let f = sm(-RIM_OUT, -RIM_OUT / 2, r) * (1 - sm(RIM_IN - 4, RIM_IN, r));
    for (const p of patches) f = Math.max(f, sm(0, PATCH_RAMP, Math.min(x - p[0], p[2] - x, z - p[1], p[3] - z)));
    return DROP * f;
  };
  const clip = (pl, x, z) => {
    let st = 1;
    for (let l = 1; l < det.levels; l++) { if (Math.max(Math.abs((x - pl.x) / pl.spacing), Math.abs((z - pl.z) / pl.spacing)) <= det.quads * st) break; st *= 2; }
    const s = st * pl.spacing, c0 = Math.floor((x - pl.x) / s), c1 = Math.floor((z - pl.z) / s), fx = (x - pl.x) / s - c0, fz = (z - pl.z) / s - c1, px = pl.x + c0 * s, pz = pl.z + c1 * s;
    const H = (a, b) => node(a, b) - sink(a, b);
    const h00 = H(px, pz), h10 = H(px + s, pz), h01 = H(px, pz + s);
    if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
    const h11 = H(px + s, pz + s);
    return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
  };
  const heights = [];
  for (let z = z0; z <= z1; z += 4) for (let x = x0; x <= x1; x += 4) heights.push(sampleHeight(level, x, z));
  heights.sort((a, b) => a - b);
  const low = heights[Math.floor(heights.length * 0.1)]; // the riverbed: the lowest tenth
  const foci = [];
  for (let fx = x0 + 30; fx < x1; fx += 60) for (let fz = z0 + 30; fz < z1; fz += 50) foci.push([fx, fz]);
  foci.push([236, 58], [x0 + 8, 150], [x1 - 8, 150], [230, z0 + 6], [230, z1 - 6], [100, z0 + 10]); // the bridge, the rim, the ends
  const m = { tot: 0, bad: 0, bad1: 0, up: 0, dn: 0, rim: [0, 0], river: [0, 0], bridge: [0, 0], decals: [0, 0] };
  for (const yaw of [0, 1]) {
    const c = cams[`${width}_${yaw}`], M = c.mwi, P = c.proj, dx = c.pos[0] - c.focus[0], cy = c.pos[1];
    for (const [fx, fz] of foci) {
      let reach = 0; // the frustum's corners on the ground planes (terrain_view.js update)
      for (const y0 of [RANGE.min, RANGE.max]) for (const [nx, ny] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const vx = nx / P[0], vy = ny / P[5], ry = M[4] * vx + M[5] * vy - M[6];
        if (ry >= -1e-6) { reach = 1e6; continue; }
        const k = (y0 - cy) / ry, rx = M[0] * vx + M[1] * vy - M[2], rz = M[8] * vx + M[9] * vy - M[10];
        reach = Math.max(reach, Math.abs(dx + rx * k), Math.abs(rz * k));
      }
      const pl = placeTerrainGrid({ x: fx, z: fz }, Math.min(reach, 1e6) + REACH_MARGIN, { n: det.quads, levels: det.levels, baseSpacing: h.cell, minSpacing: h.cell * det.cells, originX: x0, originZ: z0 });
      for (let z = Math.max(z0 - 8, fz - width); z <= Math.min(z1 + 8, fz + width); z += 1) {
        for (let x = Math.max(x0 - 8, fx - 0.9 * width); x <= Math.min(x1 + 8, fx + 0.9 * width); x += 1) {
          const yy = node(x, z), wx = x - (fx + dx), wy = yy - cy, wz = z - fz;
          const vx = M[0] * wx + M[4] * wy + M[8] * wz, vy = M[1] * wx + M[5] * wy + M[9] * wz, w = -(M[2] * wx + M[6] * wy + M[10] * wz);
          if (!(w > 0 && Math.abs(P[0] * vx / w) <= 1 && Math.abs(P[5] * vy / w) <= 1)) continue;
          const rim = Math.min(x - x0, x1 - x, z - z0, z1 - z);
          const k = Math.floor((z - nav.minZ) / nav.cell + 0.5) * nav.nx + Math.floor((x - nav.minX) / nav.cell + 0.5);
          if (!(rim >= 0 && nav.speed[k] > 0 && nav.region[k] === home)) continue;
          const strip = stripSurface(rects, x, z, node), drawn = Math.max(clip(pl, x, z), strip ?? -1e9), e = drawn - yy, bad = Math.abs(e) > 0.3;
          m.tot++; if (bad) m.bad++; if (Math.abs(e) > 1) m.bad1++;
          m.up = Math.max(m.up, e); m.dn = Math.min(m.dn, e);
          const tally = (t) => { t[0]++; if (bad) t[1]++; };
          if (rim < RIM_IN) tally(m.rim);
          if (yy < low) tally(m.river);
          if (Math.abs(x - 236) < 22 && Math.abs(z - 58) < 22) tally(m.bridge);
          // decals, contact blobs and tank shadows sit on terrainSurface(): the strip where there is one, else the clipmap unsunk
          const surf = strip ?? clip(pl, x, z) + sink(x, z); m.decals[0]++; if (Math.abs(surf - yy) > 0.3) m.decals[1]++;
        }
      }
    }
  }
  const pc = (t) => (t[0] ? (100 * t[1] / t[0]) : 0);
  return { share: 100 * m.bad / m.tot, over1: 100 * m.bad1 / m.tot, up: m.up, dn: m.dn, rim: pc(m.rim), river: pc(m.river), bridge: pc(m.bridge), decals: pc(m.decals), n: m.tot };
}

test('the level has one feature patch: the bridge, inside the field and away from the rim strips', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  const p = featurePatches(level);
  assert.equal(p.length, 1);
  assert.ok(p[0][0] <= 236 && p[0][2] >= 236 && p[0][1] <= 58 && p[0][3] >= 58, 'it holds the bridge');
});

for (const [width, limit] of [[60, 0.1], [130, 0.1], [280, 1]]) {
  test(`the drawn ground is the level's, at ${width} m: at most ${limit} % of the drivable points more than 0.3 m off`, async () => {
    const r = await measure(width);
    assert.ok(r.n > 1000, `${r.n} points`);
    assert.ok(r.share <= limit, `${r.share.toFixed(2)} % off (>1 m ${r.over1.toFixed(3)} %, up ${r.up.toFixed(1)}, down ${r.dn.toFixed(1)}; rim ${r.rim.toFixed(2)}, riverbed ${r.river.toFixed(2)}, bridge ${r.bridge.toFixed(2)})`);
    assert.ok(r.decals <= limit, `decals, blobs and shadows (terrainSurface) ${r.decals.toFixed(2)} % off`);
    if (width <= 130) assert.ok(r.rim <= 0.3 && r.river <= 0.5 && r.bridge <= 0.3, `rim ${r.rim.toFixed(2)}, riverbed ${r.river.toFixed(2)}, bridge ${r.bridge.toFixed(2)}`);
    else assert.ok(r.rim <= 0.5 && r.river <= 2 && r.bridge <= 2 && r.over1 <= 0.05, `rim ${r.rim.toFixed(2)}, riverbed ${r.river.toFixed(2)}, bridge ${r.bridge.toFixed(2)}, >1 m ${r.over1.toFixed(3)} %`);
  });
}
