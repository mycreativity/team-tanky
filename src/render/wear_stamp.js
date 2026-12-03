// The wear map's contents, without Three.js (so Node tests can check them): where the map
// lies, how a track stamp or a crater is written into it, and which parts changed since the
// last upload. src/render/wear_map.js puts it on the GPU; the terrain shader reads it.
//
// The map: RGBA bytes, one texel per `cell` metres (WEAR_CELL per `tracks` quality level:
// 0.25 m, or 0.5 m on low), over the level's land (height above WATER_LEVEL) plus
// WEAR_MARGIN metres, rounded up to whole tiles of WEAR_TILE x WEAR_TILE texels. Texel
// (i, j) has its centre at (minX + (i + 0.5) cell, minZ + (j + 0.5) cell). Channels:
//   R  track: how much of the texel a track band covers (255 all of it); the shader cuts
//      the band's edge at 128 (half covered), so the edge is sharper than a texel
//   G  scorch (stampCrater)
//   B  the track's heading in HEADING_BINS fixed turns over 180 degrees, stored as bin + 1
//      (0: no heading); the shader lays the tread's ribs across it. CHURN_CODE: ground torn
//      up by turning on the spot, drawn as churned earth without ribs
//   A  wet: R of the stamps made in mud (the stamp's `wet` flag)
// Stamps write R and A by the maximum, so tracks over tracks saturate instead of getting
// darker without end, and nothing ever lowers them except a crater (the destruction design:
// tracks inside a crater are wiped out). B is written where a stamp covers at least half
// a texel: the newest track lies on top where two cross.
//
// The CPU copy is kept in tiles that are allocated when first written (a match drives over a
// part of the island only), each with its own dirty rectangle, so a frame uploads only the
// texels that changed, tile by tile; ten tanks far apart touch a few small rectangles, never
// one rectangle across the island.
//
// A track stamp (src/sim/drive.js: x, z, heading, wet; one every TRACK_SPACING metres
// driven, or one per TURN_STAMP rad turned on the spot) is two bands, one under each track,
// at +-GAUGE[kind] metres from the stamp across the heading, BAND[kind] metres wide and
// TRACK_SPACING + 2 STAMP_OVERLAP long, so stamps in a row join into one band. Coverage is a
// box filter of the rectangle over the texel (it falls from 1 to 0 over one texel at the
// edge, 0.5 on the edge itself).
// Turning on the spot: the log does not say so, but such a stamp lies exactly where an
// earlier one of the last PIVOT_LOOKBACK stamps lies (the tank stands still), with another
// heading (a driving tank's stamps are TRACK_SPACING apart). Then the whole track scrubs the
// ground: each band is the track's full LENGTH[kind], PIVOT_WIDEN times as wide, with ends
// that fade over PIVOT_END_SOFT metres (so the ring is round, not toothed) and messier
// (coverage times a per-texel noise), and marked CHURN_CODE, so turning tears up a wide ring.
// Tank kind: the log has none, so wear_map.js attributes each new stamp to the live tank
// within ATTRIBUTE_REACH metres (tanks stand at least 5.8 m apart) and keeps the answer per
// stamp, so restamping draws the same; a stamp without a tank uses the middle gauge.
//
// A crater (stampCrater) scorches G from the centre outwards and wipes R and A inside it.
// Craters are kept with the number of stamps drawn before them, so restampAll replays stamps
// and craters in their original order and gives the same bytes.

import { TRACK_SPACING } from '../sim/drive.js';
import { WATER_LEVEL } from '../world/navgrid.js';

export const WEAR_TILE = 64; // texels along a tile's side
export const WEAR_MARGIN = 8; // metres around the land
export const WEAR_CELL = { low: 0.5, high: 0.25 }; // metres per texel per `tracks` level
export const HEADING_BINS = 32; // fixed turns over 180 degrees (5.6 degrees apart)
export const STAMP_OVERLAP = 0.1; // metres each stamp reaches past its spacing, both ends
export const PIVOT_LOOKBACK = 48; // stamps searched back for one at the same spot
export const PIVOT_WIDEN = 1.5;
export const PIVOT_END_SOFT = 0.8; // metres over which a turning band's ends fade
export const CHURN_CODE = 255; // B of ground churned by turning on the spot
const MESSY_CELL = 3; // texels between the lattice points of a turning stamp's noise
export const ATTRIBUTE_REACH = 3; // metres from a stamp to the tank that made it

// Per tank kind (tools/blender/kit/tanks.py running_gear: the band centre is the track's
// middle, the width its track_w), and 'unknown' between the two.
export const KIND_CODE = { unknown: 0, light: 1, heavy: 2 };
const KIND_NAMES = ['unknown', 'light', 'heavy'];
export const GAUGE = { unknown: 1.25, light: 1.11, heavy: 1.39 }; // metres, stamp to band centre
export const BAND = { unknown: 0.64, light: 0.57, heavy: 0.71 }; // metres, band width
export const LENGTH = { unknown: 6.2, light: 5.5, heavy: 7.0 }; // metres, a track's length on the ground

const STAMP_FLOATS = 4;
const CRATER_WIPE = [0.55, 0.9]; // tracks fade back in from 55 % to 90 % of the radius
const CRATER_SCORCH = [0.25, 1.1]; // scorch full inside 25 % of the radius, none past 110 %

/** Land rectangle of a level: every height node above WATER_LEVEL. */
export function landBounds(level) {
  const h = level.height;
  let minI = Infinity, maxI = -Infinity, minJ = Infinity, maxJ = -Infinity;
  for (let j = 0; j < h.nz; j++) {
    const row = j * h.nx;
    for (let i = 0; i < h.nx; i++) {
      if (h.data[row + i] <= WATER_LEVEL) continue;
      if (i < minI) minI = i;
      if (i > maxI) maxI = i;
      if (j < minJ) minJ = j;
      if (j > maxJ) maxJ = j;
    }
  }
  if (minI > maxI) return { minX: level.minX, minZ: level.minZ, maxX: level.minX, maxZ: level.minZ };
  return {
    minX: level.minX + minI * h.cell, maxX: level.minX + maxI * h.cell,
    minZ: level.minZ + minJ * h.cell, maxZ: level.minZ + maxJ * h.cell,
  };
}

/**
 * Where the map lies: `bounds` {minX, minZ, maxX, maxZ} plus WEAR_MARGIN, at `cell` metres
 * per texel, in whole tiles. When that would be wider or deeper than `maxSize` texels (the
 * GPU's largest texture), the cell grows until it fits.
 */
export function wearLayout(bounds, cell, maxSize = Infinity) {
  const minX = bounds.minX - WEAR_MARGIN, minZ = bounds.minZ - WEAR_MARGIN;
  const w = bounds.maxX - bounds.minX + 2 * WEAR_MARGIN, d = bounds.maxZ - bounds.minZ + 2 * WEAR_MARGIN;
  const tilesFor = (metres, c) => Math.max(1, Math.ceil(metres / c / WEAR_TILE));
  const fitting = Math.floor(maxSize / WEAR_TILE) * WEAR_TILE;
  while (tilesFor(w, cell) * WEAR_TILE > fitting || tilesFor(d, cell) * WEAR_TILE > fitting) cell *= 1.25;
  const tilesX = tilesFor(w, cell), tilesZ = tilesFor(d, cell);
  return { minX, minZ, cell, tilesX, tilesZ, nx: tilesX * WEAR_TILE, nz: tilesZ * WEAR_TILE };
}

/** An empty map over `layout` (wearLayout). */
export function createWearGrid(layout) {
  const n = layout.tilesX * layout.tilesZ;
  const dirty = new Int32Array(n * 4);
  for (let t = 0; t < n; t++) dirty[t * 4] = WEAR_TILE; // x0 past x1: clean
  return {
    layout,
    tiles: new Array(n).fill(null), // Uint8Array(WEAR_TILE^2 * 4) per tile, or null (all zero)
    dirty, // per tile x0, z0, x1, z1 (texels in the tile, inclusive); x0 = WEAR_TILE: clean
    dirtyList: [],
    stamped: 0, // stamps of the log drawn so far
    kinds: new Uint8Array(1024), // KIND_CODE per stamp
    craters: [], // {x, z, r, at}: `at` stamps were drawn before it
  };
}

/** Bytes of CPU memory the tiles hold now. */
export function wearBytes(grid) {
  let n = 0;
  for (const t of grid.tiles) if (t) n += t.length;
  return n;
}

/** The four bytes of texel (i, j), or null outside the map (zeros where never written). */
export function texelAt(grid, i, j) {
  const L = grid.layout;
  if (i < 0 || j < 0 || i >= L.nx || j >= L.nz) return null;
  const tile = grid.tiles[Math.floor(j / WEAR_TILE) * L.tilesX + Math.floor(i / WEAR_TILE)];
  if (!tile) return [0, 0, 0, 0];
  const o = ((j % WEAR_TILE) * WEAR_TILE + (i % WEAR_TILE)) * 4;
  return [tile[o], tile[o + 1], tile[o + 2], tile[o + 3]];
}

function tileOf(grid, t) {
  return grid.tiles[t] ?? (grid.tiles[t] = new Uint8Array(WEAR_TILE * WEAR_TILE * 4));
}

/** Marks texels i0..i1, j0..j1 (inclusive, inside the map) as changed, tile by tile. */
export function markDirty(grid, i0, j0, i1, j1) {
  const L = grid.layout, d = grid.dirty;
  for (let tz = Math.floor(j0 / WEAR_TILE); tz <= Math.floor(j1 / WEAR_TILE); tz++) {
    for (let tx = Math.floor(i0 / WEAR_TILE); tx <= Math.floor(i1 / WEAR_TILE); tx++) {
      const t = tz * L.tilesX + tx, o = t * 4;
      const x0 = Math.max(i0 - tx * WEAR_TILE, 0), x1 = Math.min(i1 - tx * WEAR_TILE, WEAR_TILE - 1);
      const z0 = Math.max(j0 - tz * WEAR_TILE, 0), z1 = Math.min(j1 - tz * WEAR_TILE, WEAR_TILE - 1);
      if (d[o] === WEAR_TILE) {
        grid.dirtyList.push(t);
        d[o] = x0; d[o + 1] = z0; d[o + 2] = x1; d[o + 3] = z1;
      } else {
        if (x0 < d[o]) d[o] = x0;
        if (z0 < d[o + 1]) d[o + 1] = z0;
        if (x1 > d[o + 2]) d[o + 2] = x1;
        if (z1 > d[o + 3]) d[o + 3] = z1;
      }
    }
  }
}

/**
 * Hands every changed rectangle to `fn(x, z, w, h, tile, tx0, tz0)` and marks it clean: (x, z)
 * the rectangle's first texel in the map, w x h its size, `tile` the tile's bytes (rows of
 * WEAR_TILE texels), (tx0, tz0) the rectangle's first texel inside the tile. Returns how many.
 */
export function takeDirty(grid, fn) {
  const d = grid.dirty, L = grid.layout;
  const n = grid.dirtyList.length;
  for (const t of grid.dirtyList) {
    const o = t * 4;
    const tx = t % L.tilesX, tz = Math.floor(t / L.tilesX);
    fn(tx * WEAR_TILE + d[o], tz * WEAR_TILE + d[o + 1], d[o + 2] - d[o] + 1, d[o + 3] - d[o + 1] + 1, tileOf(grid, t), d[o], d[o + 1]);
    d[o] = WEAR_TILE;
  }
  grid.dirtyList.length = 0;
  return n;
}

/** Deterministic noise in [0, 1) for texel (i, j) and stamp `s`. */
function hash3(i, j, s) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s + 1, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Smooth deterministic noise in [0, 1) at texel (i, j) for stamp `s`: hash3 on a lattice of
 * MESSY_CELL texels, blended bilinearly, so a turning stamp's ragged edge is lumpy rather
 * than a staircase of single texels.
 */
function smoothNoise(i, j, s) {
  const x = i / MESSY_CELL, z = j / MESSY_CELL, x0 = Math.floor(x), z0 = Math.floor(z);
  const fx = x - x0, fz = z - z0;
  const a = hash3(x0, z0, s), b = hash3(x0 + 1, z0, s), c = hash3(x0, z0 + 1, s), d = hash3(x0 + 1, z0 + 1, s);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}

/** The heading's bin + 1 (1 to HEADING_BINS): its fixed turn over 180 degrees. */
export function headingCode(heading) {
  let a = heading % Math.PI;
  if (a < 0) a += Math.PI;
  return (Math.round((a / Math.PI) * HEADING_BINS) % HEADING_BINS) + 1;
}

/**
 * The texel rectangle a band covers: centre (cx, cz), unit forward (fx, fz), half length
 * `hl` along it and half width `hw` across, plus one texel for the edge's falloff; clipped to
 * the map. {i0, j0, i1, j1} inclusive, or null when it misses the map.
 */
export function bandRect(layout, cx, cz, fx, fz, hl, hw) {
  const ex = Math.abs(fx) * hl + Math.abs(fz) * hw + layout.cell;
  const ez = Math.abs(fz) * hl + Math.abs(fx) * hw + layout.cell;
  const i0 = Math.max(0, Math.floor((cx - ex - layout.minX) / layout.cell));
  const i1 = Math.min(layout.nx - 1, Math.floor((cx + ex - layout.minX) / layout.cell));
  const j0 = Math.max(0, Math.floor((cz - ez - layout.minZ) / layout.cell));
  const j1 = Math.min(layout.nz - 1, Math.floor((cz + ez - layout.minZ) / layout.cell));
  return i0 > i1 || j0 > j1 ? null : { i0, j0, i1, j1 };
}

/** Writes one band (see the header); `messy` > 0 seeds the turning noise and softens the ends. */
function stampBand(grid, cx, cz, fx, fz, hl, hw, wet, code, messy) {
  const endSoft = messy ? PIVOT_END_SOFT : 0;
  const L = grid.layout, c = L.cell;
  const r = bandRect(L, cx, cz, fx, fz, hl, hw);
  if (!r) return;
  let touched = false;
  for (let j = r.j0; j <= r.j1; j++) {
    const wz = L.minZ + (j + 0.5) * c - cz;
    const tz = Math.floor(j / WEAR_TILE), oz = (j % WEAR_TILE) * WEAR_TILE;
    for (let i = r.i0; i <= r.i1; i++) {
      const wx = L.minX + (i + 0.5) * c - cx;
      const u = wx * fx + wz * fz, v = -wx * fz + wz * fx;
      const cu = Math.min(1, (hl - Math.abs(u)) / (c + endSoft) + 0.5), cv = Math.min(1, (hw - Math.abs(v)) / c + 0.5);
      if (cu <= 0 || cv <= 0) continue;
      let cov = cu * cv;
      if (messy) cov *= 0.55 + 0.6 * smoothNoise(i, j, messy);
      const val = Math.min(255, Math.round(cov * 255));
      if (val === 0) continue;
      const tile = tileOf(grid, tz * L.tilesX + Math.floor(i / WEAR_TILE));
      const o = (oz + (i % WEAR_TILE)) * 4;
      if (val > tile[o]) tile[o] = val;
      if (val >= 128) tile[o + 2] = code;
      if (wet && val > tile[o + 3]) tile[o + 3] = val;
      touched = true;
    }
  }
  if (touched) markDirty(grid, r.i0, r.j0, r.i1, r.j1);
}

/** True when stamp `k` of the log lies where one of the PIVOT_LOOKBACK before it lies, with another heading. */
export function isPivotStamp(data, k) {
  const o = k * STAMP_FLOATS, x = data[o], z = data[o + 1], h = data[o + 2];
  for (let m = k - 1; m >= 0 && m >= k - PIVOT_LOOKBACK; m--) {
    const p = m * STAMP_FLOATS;
    if (Math.abs(data[p] - x) < 1e-4 && Math.abs(data[p + 1] - z) < 1e-4 && data[p + 2] !== h) return true;
  }
  return false;
}

/** Draws stamp `k` of the log `data` (see the header). */
export function drawStamp(grid, data, k) {
  const o = k * STAMP_FLOATS;
  const x = data[o], z = data[o + 1], heading = data[o + 2], wet = data[o + 3] > 0.5;
  const kind = KIND_NAMES[grid.kinds[k]] ?? 'unknown';
  const fx = Math.cos(heading), fz = Math.sin(heading);
  const pivot = isPivotStamp(data, k);
  const hl = pivot ? LENGTH[kind] / 2 : TRACK_SPACING / 2 + STAMP_OVERLAP;
  const hw = (BAND[kind] / 2) * (pivot ? PIVOT_WIDEN : 1);
  const code = pivot ? CHURN_CODE : headingCode(heading);
  const g = GAUGE[kind];
  stampBand(grid, x - fz * g, z + fx * g, fx, fz, hl, hw, wet, code, pivot ? 2 * k + 1 : 0);
  stampBand(grid, x + fz * g, z - fx * g, fx, fz, hl, hw, wet, code, pivot ? 2 * k + 2 : 0);
}

/** Writes a crater at (x, z) of radius r (see the header) and returns the texel rectangle or null. */
export function drawCrater(grid, x, z, r) {
  const L = grid.layout, c = L.cell;
  const reach = r * CRATER_SCORCH[1] + c;
  const rect = bandRect(L, x, z, 1, 0, reach, reach);
  if (!rect || !(r > 0)) return null;
  const smooth = (a, b, t) => { const s = Math.min(1, Math.max(0, (t - a) / (b - a))); return s * s * (3 - 2 * s); };
  for (let j = rect.j0; j <= rect.j1; j++) {
    const wz = L.minZ + (j + 0.5) * c - z;
    for (let i = rect.i0; i <= rect.i1; i++) {
      const wx = L.minX + (i + 0.5) * c - x;
      const d = Math.hypot(wx, wz) / r;
      if (d > CRATER_SCORCH[1] + 0.2) continue;
      const ragged = d + (hash3(i, j, 7919) - 0.5) * 0.2;
      const scorch = Math.round(255 * (1 - smooth(CRATER_SCORCH[0], CRATER_SCORCH[1], ragged)));
      const keep = smooth(CRATER_WIPE[0], CRATER_WIPE[1], d);
      if (scorch <= 0 && keep >= 1) continue;
      const t = Math.floor(j / WEAR_TILE) * L.tilesX + Math.floor(i / WEAR_TILE);
      const tile = tileOf(grid, t);
      const o = ((j % WEAR_TILE) * WEAR_TILE + (i % WEAR_TILE)) * 4;
      if (scorch > tile[o + 1]) tile[o + 1] = scorch;
      tile[o] = Math.round(tile[o] * keep);
      tile[o + 3] = Math.round(tile[o + 3] * keep);
    }
  }
  markDirty(grid, rect.i0, rect.j0, rect.i1, rect.j1);
  return rect;
}

/** Keeps `code` (KIND_CODE) for stamp `k`, growing the store as needed. */
export function setStampKind(grid, k, code) {
  if (k >= grid.kinds.length) {
    let n = grid.kinds.length;
    while (n <= k) n *= 2;
    const grown = new Uint8Array(n);
    grown.set(grid.kinds);
    grid.kinds = grown;
  }
  grid.kinds[k] = code;
}

/** KIND_CODE of the live tank (hp > 0) nearest to (x, z) within ATTRIBUTE_REACH metres; unknown without one. */
export function kindNear(tanks, x, z) {
  let best = null, bestD = ATTRIBUTE_REACH * ATTRIBUTE_REACH;
  if (tanks) {
    for (const t of tanks) {
      if (!(t.hp > 0)) continue;
      const d = (t.x - x) ** 2 + (t.z - z) ** 2;
      if (d <= bestD) { bestD = d; best = t; }
    }
  }
  return best ? (KIND_CODE[best.kind] ?? 0) : 0;
}

/**
 * Draws the stamps added to `tracks` since the last call (`tracks.count` since then), with
 * each one's tank kind from `tanks` (optional, see kindNear). Returns how many were drawn.
 */
export function stampNewTracks(grid, tracks, tanks = null) {
  const from = grid.stamped;
  for (let k = from; k < tracks.count; k++) {
    const o = k * STAMP_FLOATS;
    setStampKind(grid, k, kindNear(tanks, tracks.data[o], tracks.data[o + 1]));
    drawStamp(grid, tracks.data, k);
  }
  grid.stamped = Math.max(from, tracks.count);
  return grid.stamped - from;
}

/** A crater now, kept for restamping. */
export function stampCraterNow(grid, x, z, r) {
  grid.craters.push({ x, z, r, at: grid.stamped });
  return drawCrater(grid, x, z, r);
}

/**
 * Clears the map and draws the whole log again, with the craters at their places in the
 * order, and marks every allocated tile as changed. The same bytes as drawing it as it came.
 */
export function restampAllTracks(grid, tracks) {
  for (const t of grid.tiles) if (t) t.fill(0);
  let c = 0;
  const craters = grid.craters;
  for (let k = 0; k < tracks.count; k++) {
    while (c < craters.length && craters[c].at <= k) { drawCrater(grid, craters[c].x, craters[c].z, craters[c].r); c++; }
    drawStamp(grid, tracks.data, k);
  }
  for (; c < craters.length; c++) drawCrater(grid, craters[c].x, craters[c].z, craters[c].r);
  grid.stamped = tracks.count;
  const L = grid.layout;
  grid.tiles.forEach((t, n) => {
    if (!t) return;
    const tx = n % L.tilesX, tz = Math.floor(n / L.tilesX);
    markDirty(grid, tx * WEAR_TILE, tz * WEAR_TILE, tx * WEAR_TILE + WEAR_TILE - 1, tz * WEAR_TILE + WEAR_TILE - 1);
  });
}
