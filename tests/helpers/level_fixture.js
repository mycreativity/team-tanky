// In-memory levels for the tests, built without files, and a writer that turns a Level back
// into the files of a level folder (for the parser's round trip). Not a test file itself.
//
// fixtureLevel() is an island of grass at 1.5 m on a -6 m sea: by default 400 x 200 m, with
// 40 m of sea around it (the level is 480 x 280 m, origin (0, 0)). The coast falls from
// 1.5 m to -6 m over 15 m. The bay base stands 50 m from the west end, about on the centre line,
// next to an enclosed deep pocket of sea 45 m to its south; the massif base 50 m from the east
// end, next to a 12 m rise 50 m to its north. Both are off the line between the bases, so on
// open ground the two travel times to the middle are equal.

import { GROUND, propBlocks, sampleHeight } from '../../src/world/level.js';
import { nearestDrivable, regionAt, speedAt } from '../../src/world/navgrid.js';
import { writePng } from './png_node.js';

const CELL = 0.5; // height, ground and bake cell
const SHORE_CELL = 1;
const STEP = 0.01; // height step in metres
const PLATEAU = 1.5, SEA = -6, COAST = 15, MARGIN = 40;

export const PROP_RADIUS = { pine: 1.2, rock_tor: 4, rock_coast: 3, bush: 0.9, boulder: 0.8, stone: 0.3, tuft: 0.3, pebbles: 0.2, rubble: 0.5 };

const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Builds a Level. Options (all optional):
 *   island: [width, depth] of the grass plateau, default [400, 200];
 *   pocket: false to leave out the deep pocket next to the bay base;
 *   rise: false to leave out the 12 m rise next to the massif base;
 *   hills: [{x, z, h, r}] Gaussian hills, height h * exp(-(d / r)^2) added to the ground;
 *   cliffs: [{x0, z0, x1, z1}] blocks raised 10 m with vertical sides;
 *   channel: {x, bridge?: {z, width}} a sea channel across the whole level at x (core 16 m
 *            wide at -6 m, sides rising to the ground 20 m from its centre line), with an
 *            optional land bridge of that width centred on z (its flanks fall off over 3 m,
 *            too steep to drive);
 *   shape: (x, z, h) => h, a last change to the height;
 *   paint: [{ground, x0, z0, x1, z1} | {ground, x, z, r}] rectangles and discs painted with
 *          one ground (weight 255), in order;
 *   props: [{kind, x, z, ...}] the rest of each prop is filled in (y from the ground, radius by
 *          kind, blocks by propBlocks(kind)); colliders are passed through;
 *   bases: replaces the two default bases; startRadius default 12;
 *   sites: [{kind, x, z, r}] the level's sites (as level.json gives them), default none.
 *   smallPoints: [{x, z, r}] the small capture points (as capture_points.json gives them);
 *          `points` is then [the capture site, north, south] as level.js builds it.
 */
export function fixtureLevel(opts = {}) {
  const [iw, id] = opts.island ?? [400, 200];
  const width = iw + 2 * MARGIN, depth = id + 2 * MARGIN;
  const x0 = MARGIN, z0 = MARGIN, x1 = MARGIN + iw, z1 = MARGIN + id, cz = MARGIN + id / 2;
  // The bases stand off the navigation nodes (0.373 m along X, on a cell edge along Z), as
  // the old hex centres did; the stranded-escape sweep needs a tank that is not on a node.
  const bases = opts.bases ?? [
    { kind: 'bay', x: x0 + 50.373, z: cz + 1, startRadius: 12 },
    { kind: 'massif', x: x1 - 50.373, z: cz + 1, startRadius: 12 },
  ];
  const bay = bases.find((b) => b.kind === 'bay'), massif = bases.find((b) => b.kind === 'massif');
  const pocket = opts.pocket === false ? null : { x: bay.x, z: bay.z - 45 };
  const rise = opts.rise === false ? null : { x: massif.x, z: massif.z + 50 };

  const heightAt = (x, z) => {
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
    let h = PLATEAU + (SEA - PLATEAU) * smoothstep(0, COAST, Math.hypot(dx, dz));
    if (pocket) h = Math.min(h, SEA + (PLATEAU - SEA) * smoothstep(12, 26, Math.hypot(x - pocket.x, z - pocket.z)));
    if (rise) h += 12 * (1 - smoothstep(15, 30, Math.hypot(x - rise.x, z - rise.z)));
    for (const k of opts.hills ?? []) h += k.h * Math.exp(-((x - k.x) ** 2 + (z - k.z) ** 2) / (k.r * k.r));
    if (opts.channel) {
      const c = opts.channel;
      const carved = Math.min(h, SEA + (h - SEA) * smoothstep(8, 20, Math.abs(x - c.x)));
      const keep = c.bridge ? 1 - smoothstep(c.bridge.width / 2, c.bridge.width / 2 + 3, Math.abs(z - c.bridge.z)) : 0;
      h = carved + (h - carved) * keep;
    }
    for (const c of opts.cliffs ?? []) if (x >= c.x0 && x <= c.x1 && z >= c.z0 && z <= c.z1) h += 10;
    return opts.shape ? opts.shape(x, z, h) : h;
  };

  // Height, quantised exactly as height.u16 stores it, so a round trip gives the same floats.
  const nx = Math.round(width / CELL) + 1, nz = Math.round(depth / CELL) + 1;
  const raw = new Float64Array(nx * nz);
  let min = Infinity;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const h = heightAt(ix * CELL, iz * CELL);
    raw[iz * nx + ix] = h;
    if (h < min) min = h;
  }
  min = Math.floor(min / STEP) * STEP;
  const data = new Float32Array(nx * nz);
  for (let i = 0; i < raw.length; i++) data[i] = min + Math.round((raw[i] - min) / STEP) * STEP;

  // Ground: grass everywhere, then the paint in order.
  const ground = new Uint8Array(nx * nz * 8);
  for (let i = 0; i < nx * nz; i++) ground[i * 8] = 255;
  for (const p of opts.paint ?? []) {
    const k = GROUND.indexOf(p.ground);
    if (k < 0) throw new Error(`fixture: unknown ground ${p.ground}`);
    const [bx0, bz0, bx1, bz1] = p.r !== undefined ? [p.x - p.r, p.z - p.r, p.x + p.r, p.z + p.r] : [p.x0, p.z0, p.x1, p.z1];
    const ix0 = Math.max(0, Math.floor(bx0 / CELL)), ix1 = Math.min(nx - 1, Math.ceil(bx1 / CELL));
    const iz0 = Math.max(0, Math.floor(bz0 / CELL)), iz1 = Math.min(nz - 1, Math.ceil(bz1 / CELL));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const x = ix * CELL, z = iz * CELL;
      const inside = p.r !== undefined ? Math.hypot(x - p.x, z - p.z) <= p.r : x >= p.x0 && x <= p.x1 && z >= p.z0 && z <= p.z1;
      if (!inside) continue;
      const o = (iz * nx + ix) * 8;
      ground.fill(0, o, o + 8);
      ground[o + k] = 255;
    }
  }

  // Bake: full sun and sky, nothing to clear. A stand-in: these tests never read it.
  const bake = new Uint8Array(nx * nz * 4);
  for (let i = 0; i < nx * nz; i++) { bake[i * 4] = 255; bake[i * 4 + 1] = 255; bake[i * 4 + 3] = 255; }

  const level = {
    name: opts.name ?? 'fixture',
    minX: 0, minZ: 0, width, depth,
    sun: normalize([0.62, 0.40, -0.67]),
    height: { cell: CELL, nx, nz, data },
    ground: { cell: CELL, nx, nz, data: ground },
    bake: { cell: CELL, nx, nz, data: bake },
    shore: null,
    props: [],
    decals: [],
    bases: bases.map((b) => ({ ...b })),
    sites: (opts.sites ?? []).map((s) => ({ kind: s.kind, x: s.x, z: s.z, r: s.r })),
    points: [
      ...(opts.sites ?? []).filter((s) => s.kind === 'capture').slice(0, 1).map((s) => ({ x: s.x, z: s.z, r: s.r, size: 'big' })),
      ...(opts.smallPoints ?? []).map((p) => ({ x: p.x, z: p.z, r: p.r, size: 'small' })).sort((a, b) => a.z - b.z),
    ],
  };

  // Shore: a stand-in from the height (128 at the waterline, positive on land), not a true distance.
  const snx = Math.round(width / SHORE_CELL) + 1, snz = Math.round(depth / SHORE_CELL) + 1;
  const shore = new Uint8Array(snx * snz);
  for (let iz = 0; iz < snz; iz++) for (let ix = 0; ix < snx; ix++) {
    shore[iz * snx + ix] = Math.max(0, Math.min(255, Math.round(128 + 4 * sampleHeight(level, ix, iz))));
  }
  level.shore = { cell: SHORE_CELL, nx: snx, nz: snz, data: shore };

  level.props = (opts.props ?? []).map((p, i) => {
    const family = Object.keys(PROP_RADIUS).find((f) => p.kind.startsWith(f + '_'));
    return {
      id: p.id ?? `p${i}`,
      kind: p.kind,
      x: p.x, y: p.y ?? sampleHeight(level, p.x, p.z), z: p.z,
      rot: p.rot ?? 0, scale: p.scale ?? 1, tint: p.tint ?? [1, 1, 1],
      radius: p.radius ?? PROP_RADIUS[family] ?? 1,
      blocks: p.blocks ?? propBlocks(p.kind),
      ...(p.colliders ? { colliders: p.colliders } : {}),
    };
  });
  return level;
}

function normalize(v) {
  const l = Math.hypot(...v);
  return v.map((c) => c / l);
}

/**
 * The files of a level folder for `level`: {json, buffers} where json is the text of
 * level.json and buffers are what buildLevel takes (raw height.u16 bytes, the PNG files still
 * encoded, and the parsed props.json and decals.json), plus `png` with the encoded PNG bytes.
 * The shore PNG is written as RGB to exercise that path, the others as RGBA.
 */
export function levelFiles(level) {
  const h = level.height;
  let min = Infinity;
  for (const v of h.data) if (v < min) min = v;
  min = Math.round(min / STEP) * STEP;
  const height = new Uint8Array(h.nx * h.nz * 2);
  const view = new DataView(height.buffer);
  for (let i = 0; i < h.data.length; i++) view.setUint16(2 * i, Math.round((h.data[i] - min) / STEP), true);

  const g = level.ground, n = g.nx * g.nz;
  const a = new Uint8Array(n * 4), b = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { a[i * 4 + k] = g.data[i * 8 + k]; b[i * 4 + k] = g.data[i * 8 + 4 + k]; }
  const s = level.shore, rgb = new Uint8Array(s.nx * s.nz * 3);
  for (let i = 0; i < s.nx * s.nz; i++) rgb[i * 3] = s.data[i];

  const meta = {
    format: 'team-tanky-level', version: 1, name: level.name,
    origin: [level.minX, level.minZ], size: [level.width, level.depth], sun: level.sun,
    height: { file: 'height.u16', cell: h.cell, nx: h.nx, nz: h.nz, min, step: STEP },
    ground: { files: ['ground_a.png', 'ground_b.png'], cell: g.cell, nx: g.nx, nz: g.nz, channels: [...GROUND] },
    bake: { file: 'bake.png', cell: level.bake.cell, nx: level.bake.nx, nz: level.bake.nz, clearStep: 0.1 },
    shore: { file: 'shore.png', cell: s.cell, nx: s.nx, nz: s.nz, unit: 0.5 },
    props: 'props.json', decals: 'decals.json',
    bases: level.bases,
  };
  const png = {
    groundA: writePng(g.nx, g.nz, a, { filter: (y) => y % 5 }).bytes,
    groundB: writePng(g.nx, g.nz, b, { filter: (y) => (y + 2) % 5 }).bytes,
    bake: writePng(level.bake.nx, level.bake.nz, level.bake.data, { filter: 4 }).bytes,
    shore: writePng(s.nx, s.nz, rgb, { channels: 3, filter: (y) => (y + 1) % 5 }).bytes,
  };
  return { meta, json: JSON.stringify(meta), height, png, props: { props: level.props }, decals: { decals: level.decals } };
}

/**
 * A busier island for the driving and route tests, standing in for a real level: rolling
 * hills, mud, rock patches, a raised block with cliffs, groups of pines, loose bushes and
 * stones, and a sea channel across the middle with one bridge off the centre line (so the
 * route between the bases has to detour). Everything comes from a fixed-seed random source and
 * stays at least 40 m from the bases and 25 m from the bridge.
 * `island` as in fixtureLevel; default [400, 200]. Use [1000, 400] for a 1 km level.
 */
export function richLevel({ island = [400, 200] } = {}) {
  const [iw, id] = island;
  const x0 = MARGIN, z0 = MARGIN, cz = MARGIN + id / 2;
  const bases = [
    { kind: 'bay', x: x0 + 50, z: cz, startRadius: 12 },
    { kind: 'massif', x: x0 + iw - 50, z: cz, startRadius: 12 },
  ];
  const channelX = x0 + iw * 0.55, bridge = { z: z0 + id * 0.3, width: 14 };
  let s = 12345;
  const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  const pick = (margin) => ({ x: x0 + margin + rnd() * (iw - 2 * margin), z: z0 + margin + rnd() * (id - 2 * margin) });
  const awayFromBases = (p, d) => bases.every((b) => Math.hypot(p.x - b.x, p.z - b.z) > d);
  const awayFromBridge = (p, d) => Math.hypot(p.x - channelX, p.z - bridge.z) > d;
  const ok = (p, d = 40) => awayFromBases(p, d) && awayFromBridge(p, 25) && Math.abs(p.x - channelX) > 24;
  const area = (iw * id) / 80000; // 1 for the default island

  const hills = [], paint = [], props = [], cliffs = [];
  for (let i = 0; i < 10 * area; i++) { const p = pick(20); if (ok(p, 50)) hills.push({ ...p, h: 2 + rnd() * 5, r: 12 + rnd() * 18 }); }
  for (let i = 0; i < 6 * area; i++) { const p = pick(20); if (ok(p, 45)) paint.push({ ground: 'mud', ...p, r: 5 + rnd() * 9 }); }
  for (let i = 0; i < 4 * area; i++) { const p = pick(20); if (ok(p, 45)) paint.push({ ground: 'rock', ...p, r: 3 + rnd() * 5 }); }
  for (let i = 0; i < 4 * area; i++) { const p = pick(20); if (ok(p, 45)) paint.push({ ground: i % 2 ? 'earth' : 'sand', ...p, r: 6 + rnd() * 10 }); }
  for (let i = 0; i < 2 * area; i++) {
    const p = pick(40);
    if (ok(p, 70)) cliffs.push({ x0: p.x - 12, z0: p.z - 8, x1: p.x + 12, z1: p.z + 8 });
  }
  for (let g = 0; g < 8 * area; g++) {
    const c = pick(15);
    if (!ok(c, 55)) continue;
    const n = 5 + Math.floor(rnd() * 12);
    for (let k = 0; k < n; k++) {
      const p = { x: c.x + (rnd() - 0.5) * 24, z: c.z + (rnd() - 0.5) * 24 };
      if (ok(p)) props.push({ kind: k % 3 ? 'pine_dense_a' : 'pine_tall_a', ...p });
    }
  }
  for (let i = 0; i < 6 * area; i++) { const p = pick(15); if (ok(p, 45)) props.push({ kind: 'rock_tor_a', ...p }); }
  for (let i = 0; i < 60 * area; i++) {
    const p = pick(10);
    props.push({ kind: ['bush_round_a', 'stone_a', 'tuft_a', 'boulder_a'][i % 4], ...p });
  }
  return fixtureLevel({ island, bases, hills, paint, cliffs, props, channel: { x: channelX, bridge }, name: 'rich' });
}

/**
 * A point in the water (ground below y = 0, so not drivable), off a cell centre, at most
 * `maxDist` metres from a drivable cell in the region of the first base. The one closest to
 * that base is returned, or null.
 */
export function findShorePointInWater(level, nav, maxDist) {
  const home = level.bases[0];
  const region = regionAt(nav, home.x, home.z);
  let best = null, bestD = Infinity;
  for (let iz = 0; iz < nav.nz; iz++) for (let ix = 0; ix < nav.nx; ix++) {
    const x = nav.minX + ix * nav.cell + 0.3, z = nav.minZ + iz * nav.cell - 0.2;
    if (!(sampleHeight(level, x, z) < 0)) continue;
    if (speedAt(nav, x, z) > 0) continue;
    const d = Math.hypot(x - home.x, z - home.z);
    if (d >= bestD) continue;
    if (!nearestDrivable(nav, x, z, maxDist, region)) continue;
    best = { x, z }; bestD = d;
  }
  return best;
}
