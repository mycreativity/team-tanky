// The wear map's contents, without Three.js (so Node tests can check them): where the map
// lies, how a track stamp or a crater is written into it, and which parts changed since the
// last upload. src/render/wear_map.js puts it on the GPU; the terrain shader reads it.
//
// The map: RGBA bytes, one texel per `cell` metres (WEAR_CELL per `tracks` quality level:
// 0.25 m, or 0.5 m on low; when the GPU's largest texture is too small for that, the next
// coarser cell of WEAR_CELL_FALLBACK, e.g. 0.3 m, and the layout says so), over the level's
// land (height above WATER_LEVEL) plus WEAR_MARGIN metres, rounded up to whole tiles of
// WEAR_TILE x WEAR_TILE texels. Texel (i, j) has its centre at (minX + (i + 0.5) cell,
// minZ + (j + 0.5) cell). Channels:
//   R  track: how much of the texel a track band covers up to half covered (128), where the
//      shader cuts the band's edge, so the edge is sharper than a texel; above it the kind's
//      depth too (trackByte): fully covered is 128 + 127 PRESS[kind], so the maximum keeps a
//      heavy unit's rut deep when a light one crosses it (#352)
//   G  crater (stampCrater): falls linearly with the distance from the nearest crater's
//      centre, 255 inside CRATER_PROFILE.core radii and 0 from CRATER_PROFILE.outer (the end
//      of the thrown earth), so the shader reads back the distance d (in radii) and draws
//      the scorched bowl, the raised rim, the apron of thrown earth and their relief from it
//      (terrain_view.js)
//   B  the track's heading and where across its band the texel lies (trackCode):
//      HEADING_BINS fixed turns over 180 degrees in the high four bits; in the low four the
//      texel centre's true offset from the band's middle across the heading, signed along the
//      bin's own cross direction (so either driving direction means the same), in band
//      half-widths from -ACROSS_RANGE to +ACROSS_RANGE in ACROSS_LEVELS steps (codes 1
//      to 15). The shader rebuilds the exact offset per pixel from it (plus the pixel's own
//      offset from the texel centre), so the whole tread painting shows across the band:
//      rims, lit rib tops, lug holes. 0: no track; CHURN_CODE: ground torn up by turning.
//   A  wet: cover of the stamps made in mud (the stamp's `wet` flag), reaching WET_REACH
//      metres past the stamp's ends and fading there, so a track leaving mud dries over
//      about a metre instead of in a step
// Stamps write R and A by the maximum, so tracks over tracks saturate instead of getting
// darker without end, and nothing ever lowers them except a crater (the destruction design:
// tracks inside a crater are wiped out). B is written where a stamp covers at least half
// a texel, unless a deeper track lies there: of equal ones the newest lies on top.
//
// The CPU copy is kept in tiles that are allocated when first written (a match drives over a
// part of the island only), each with its own dirty rectangle, so a frame uploads only the
// texels that changed, tile by tile; ten tanks far apart touch a few small rectangles, never
// one rectangle across the island.
//
// A track stamp (src/sim/drive.js: x, z, heading, wet, flags = kind code (bits 0-3 and 64: drive.js stampCode) + STAMP_PIVOT (16), and in the sim STAMP_SIDE1 (32, ignored here); one
// every TRACK_SPACING metres driven, or one per TURN_STAMP rad turned on the spot) is two
// bands, one under each track, at +-GAUGE[kind] metres from the stamp across the heading,
// BAND[kind] metres wide and TRACK_SPACING + 2 STAMP_OVERLAP long, so stamps in a row join
// into one band. Coverage is a box filter of the rectangle over the texel (it falls from 1
// to 0 over one texel at the edge, 0.5 on the edge itself).
// Turning on the spot (the stamp's STAMP_PIVOT flag, the first stamp of a turn included):
// the whole track scrubs the ground, so each band is the track's full LENGTH[kind],
// PIVOT_WIDEN times as wide, with ends that fade over PIVOT_END_SOFT metres and messier
// (coverage times a smooth noise), and a smear fills the ground between the tracks; all of
// it marked CHURN_CODE, so turning tears up a wide, broken patch.
//
// A crater (stampCrater) writes G from the centre outwards (the maximum with what is there,
// so of two overlapping craters the nearer centre wins: the younger bowl cuts into the older
// rim and their aprons run into one) and wipes R and A wherever the shader draws it
// (CRATER_WIPE, past CRATER_COVER), fading back over a short band. No two craters look alike
// (craterShape, every number hashed from the crater's position, so an event, a snapshot and a
// restamp give the same shape: the same bytes within one JS engine; across browsers' engines
// Math.sin / atan2 / exp may differ in the last bit, which can move a texel by 1, invisibly;
// the position is snapped to 1/1000 m, the wire's rounding, before it is hashed, so a raw
// sim value and its rounded copy never fall on two sides of a hash cell): the radius varies around the sim's
// (CRATER_SIZE_JITTER), the bowl is a little longer one way (CRATER_STRETCH), the outline
// wobbles (CRATER_WOBBLE: smooth lobes, so the profile stays smooth enough for the shader's
// relief), the thrown earth reaches out in a few tongues (CRATER_RAYS: past the rim the
// distance is squeezed along each tongue, so the apron runs further out there), and a
// shallow crater's centre stops short of the deepest, most scorched part (CRATER_FLOOR: G is
// capped, more often for the small ones).
// Craters are kept with the number of stamps drawn before them, so restampAll replays stamps
// and craters in their original order and gives the same bytes.

import { TRACK_SPACING, STAMP_FLOATS, STAMP_PIVOT, stampCode } from '../sim/drive.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { KINDS } from '../sim/kinds.js';

export const WEAR_TILE = 64; // texels along a tile's side
export const WEAR_MARGIN = 8; // metres around the land
export const WEAR_CELL = { low: 0.5, high: 0.25 }; // metres per texel per `tracks` level
export const WEAR_CELL_FALLBACK = [0.3, 0.4, 0.5, 0.75, 1]; // when the GPU's largest texture is too small
export const HEADING_BINS = 16; // fixed turns over 180 degrees (11.25 degrees apart)
export const ACROSS_LEVELS = 15; // steps of the offset across a band (codes 1 to 15)
export const ACROSS_RANGE = 1.4; // band half-widths each side of the middle the offset covers
export const CHURN_CODE = 16; // B of ground churned by turning on the spot (bin 1, offset code 0)
export const STAMP_OVERLAP = 0.1; // metres each stamp reaches past its spacing, both ends
export const WET_REACH = 1.0; // metres a wet stamp's wetness reaches past its ends, fading
export const PIVOT_WIDEN = 1.5;
export const PIVOT_END_SOFT = 0.8; // metres over which a turning band's ends fade
const MESSY_CELL = 3; // texels between the lattice points of a turning stamp's noise

// Per tank kind (tools/blender/kit/tanks.py running_gear: the band centre is the track's
// middle, a wheeled kind's its tyres' centre line); 'unknown' (a stamp without a kind) between the two.
export const KIND_NAMES = []; // by the stamp's stampCode (drive.js KIND_CODE): names[code] = kind, 0 stays unknown
KIND_NAMES[0] = 'unknown';
for (const [k, v] of Object.entries(KINDS)) KIND_NAMES[v.code] = k;
// The Condor's (#375) rows are its model's (#469: 5.9 x 2.5 m, six wheels).
export const GAUGE = { unknown: 1.25, light: 1.11, heavy: 1.39, buggy: 0.9, mortar: 1.02, lynx: 1.07, artillery: 1.25, howitzer: 1.38, breaker: 1.52, superheavy: 1.6, airdefence: 1.22, atgm: 1.07, uav: 1.04, laser: 0.88, bomber: 1.02, radar: 0.95, raider: 0.98, picket: 1.07 }; // metres, stamp to band centre (the Beetle: its tyres' centre line, tanks.py MORT_WHEEL_Y; the Lynx: LYNX_TRACK_Y; the Heron and the Rhino: measured on their lod1 tracks, #179/#180)
export const BAND = { unknown: 0.64, light: 0.5, heavy: 1.02, buggy: 0.36, mortar: 0.45, lynx: 0.62, artillery: 0.5, howitzer: 1.06, breaker: 1.16, superheavy: 1.18, airdefence: 0.5, atgm: 0.56, uav: 0.44, laser: 0.52, bomber: 0.45, radar: 0.4, raider: 0.4, picket: 0.62 }; // metres, band width (#352: about 1.45 times a tracked kind's belt, the Heron's twice; a wheeled kind its tyres, the Jackal's eight included)
// How deep a kind presses into the ground (#352: its weight, and tyres less than tracks), 0.3 the faintest that still draws to 1.
// PRESS_HALF: the band's half width at press 0.3 and at 1, near enough for every kind: the shader reads the width back from the depth.
export const PRESS = { unknown: 0.6, light: 0.45, heavy: 0.9, buggy: 0.3, mortar: 0.4, lynx: 0.6, artillery: 0.5, howitzer: 0.95, breaker: 1, superheavy: 1, airdefence: 0.5, atgm: 0.55, uav: 0.42, laser: 0.52, bomber: 0.5, radar: 0.38, raider: 0.35, picket: 0.55 };
export const PRESS_HALF = [0.17, 0.57];
export const WEAR_AMOUNT = { buggy: 0.6, artillery: 0.8, airdefence: 0.8, uav: 0.8, bomber: 0.8, raider: 0.7 }; // a light car presses mud less: its wet share (default 1)
export const LENGTH = { unknown: 6.2, light: 5.5, heavy: 7.0, buggy: 3.36, mortar: 4.6, lynx: 4.7, artillery: 5.6, howitzer: 7.3, breaker: 7.2, superheavy: 8.2, airdefence: 6.2, atgm: 4.7, uav: 6.2, laser: 3.9, bomber: 4.1, radar: 3.8, raider: 3.49, picket: 4.05 }; // metres, a track's length on the ground (the wheeled kinds: wheelbase plus a tyre's diameter; the Lynx: its belt, sprocket to idler)

// G = 255 inside `core` radii, falling linearly to 0 at `outer` (past the rim the apron of
// thrown earth and its clods, which the shader fades out before `outer`).
export const CRATER_PROFILE = { core: 0.2, outer: 1.8 };
// The shader's cover: the crater's colour (bowl, rim, apron) fades into the ground from
// CRATER_COVER[0] to [1] radii, shifted by up to CRATER_COVER_JITTER either way by a lumpy
// noise (terrain_view.js).
export const CRATER_COVER = [1.12, 1.55];
export const CRATER_COVER_JITTER = 0.1;
// Tracks are wiped wherever the crater still covers the ground (keep 0 inside [0], back in
// full at [1]): [0] lies just past the cover's far edge, where the cover is at most about
// 0.1 even with the jitter at its worst, so no half-wiped band (which the shader's
// half-cover cut breaks into texel-sized specks) lies under the drawn rim.
export const CRATER_WIPE = [1.62, 1.74];
// Per crater (craterShape): the radius within this share of the sim's either way; the bowl up
// to this much longer along one axis (the area kept); the wobble's [lobes, share of the
// distance]; the tongues of thrown earth: how many, their angular half-width (rad) and how
// far each reaches past the plain profile (radii); the floor: G capped at most this share
// below 255 (a shallow crater).
export const CRATER_SIZE_JITTER = 0.2;
export const CRATER_STRETCH = 0.3;
export const CRATER_WOBBLE = [[3, 0.06], [5, 0.035], [9, 0.018]];
export const CRATER_RAYS = { count: [4, 7], width: [0.12, 0.3], reach: [0.3, 1.0] };
export const CRATER_FLOOR = 0.2;

// Soot (a permanent black mark per explosion, the sim's match.soot): its own byte map over the
// same bounds, SOOT_CELL metres a texel (low resolution: a mark is soft and rare). A texel holds
// round(255 * profile): 1 inside 0.6 r, falling smoothly to 0 at 1.3 r, the outline wobbled by
// hashes of the position (to 1/1000 m, as craterShape) so no two marks are alike and an event,
// a snapshot and a full state draw the same bytes. The wobble only pulls the outline in, so
// nothing is dark beyond 1.3 r. A new mark never lightens one under it (the maximum). Tracks
// and craters never touch it: restampAllTracks leaves it, only clearWear empties it.
export const SOOT_CELL = 1;
export const SOOT_WOBBLE = [[3, 0.12], [5, 0.07], [9, 0.04]]; // [lobes, share of r pulled in at most]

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
 * GPU's largest texture), the first coarser cell of WEAR_CELL_FALLBACK that fits is used;
 * `wanted` keeps the cell asked for, so the page can say so.
 */
export function wearLayout(bounds, cell, maxSize = Infinity) {
  const minX = bounds.minX - WEAR_MARGIN, minZ = bounds.minZ - WEAR_MARGIN;
  const w = bounds.maxX - bounds.minX + 2 * WEAR_MARGIN, d = bounds.maxZ - bounds.minZ + 2 * WEAR_MARGIN;
  const tilesFor = (metres, c) => Math.max(1, Math.ceil(metres / c / WEAR_TILE));
  const fitting = Math.floor(maxSize / WEAR_TILE) * WEAR_TILE;
  const fits = (c) => tilesFor(w, c) * WEAR_TILE <= fitting && tilesFor(d, c) * WEAR_TILE <= fitting;
  const wanted = cell;
  if (!fits(cell)) {
    cell = WEAR_CELL_FALLBACK.find((c) => c > wanted && fits(c));
    if (cell === undefined) {
      cell = WEAR_CELL_FALLBACK[WEAR_CELL_FALLBACK.length - 1];
      while (!fits(cell)) cell *= 2;
    }
  }
  const tilesX = tilesFor(w, cell), tilesZ = tilesFor(d, cell);
  return { minX, minZ, cell, wanted, tilesX, tilesZ, nx: tilesX * WEAR_TILE, nz: tilesZ * WEAR_TILE };
}

/** An empty map over `layout` (wearLayout). */
export function createWearGrid(layout) {
  const n = layout.tilesX * layout.tilesZ;
  const dirty = new Int32Array(n * 4);
  const sootNx = Math.ceil((layout.nx * layout.cell) / SOOT_CELL), sootNz = Math.ceil((layout.nz * layout.cell) / SOOT_CELL);
  for (let t = 0; t < n; t++) dirty[t * 4] = WEAR_TILE; // x0 past x1: clean
  return {
    layout,
    tiles: new Array(n).fill(null), // Uint8Array(WEAR_TILE^2 * 4) per tile, or null (all zero)
    dirty, // per tile x0, z0, x1, z1 (texels in the tile, inclusive); x0 = WEAR_TILE: clean
    dirtyList: [],
    stamped: 0, // stamps of the log drawn so far
    craters: [], // {x, z, r, at}: `at` stamps were drawn before it
    soot: { nx: sootNx, nz: sootNz, data: new Uint8Array(sootNx * sootNz) }, // see SOOT_CELL
    soots: [], // {x, z, r} marks drawn, for the tests and a count
    sootDirty: false, // the soot map changed since the page last uploaded it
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
  for (let k = 0; k < n; k++) {
    const t = grid.dirtyList[k], o = t * 4;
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

/** The heading's fixed turn over 180 degrees: 0 to HEADING_BINS - 1. */
export function headingBin(heading) {
  let a = heading % Math.PI;
  if (a < 0) a += Math.PI;
  return Math.round((a / Math.PI) * HEADING_BINS) % HEADING_BINS;
}

/** B for heading bin `bin` and offset `q` (band half-widths) across the bin's direction. */
export function trackCode(bin, q) {
  const t = (Math.min(ACROSS_RANGE, Math.max(-ACROSS_RANGE, q)) + ACROSS_RANGE) / (2 * ACROSS_RANGE);
  return bin * 16 + 1 + Math.round(t * (ACROSS_LEVELS - 1));
}

/** {bin, q} of a B value (trackCode's inverse, q to its step), or null for no track or churn. */
export function decodeTrack(code) {
  const a = code & 15;
  if (a === 0) return null;
  return { bin: code >> 4, q: ((a - 1) / (ACROSS_LEVELS - 1)) * 2 * ACROSS_RANGE - ACROSS_RANGE };
}

const RECT = { i0: 0, j0: 0, i1: 0, j1: 0 };

/**
 * The texel rectangle a band covers: centre (cx, cz), unit forward (fx, fz), half length
 * `hl` along it and half width `hw` across, plus one texel for the edge's falloff; clipped to
 * the map. {i0, j0, i1, j1} inclusive (one reused object: read it before the next call), or
 * null when it misses the map.
 */
export function bandRect(layout, cx, cz, fx, fz, hl, hw) {
  const ex = Math.abs(fx) * hl + Math.abs(fz) * hw + layout.cell;
  const ez = Math.abs(fz) * hl + Math.abs(fx) * hw + layout.cell;
  const i0 = Math.max(0, Math.floor((cx - ex - layout.minX) / layout.cell));
  const i1 = Math.min(layout.nx - 1, Math.floor((cx + ex - layout.minX) / layout.cell));
  const j0 = Math.max(0, Math.floor((cz - ez - layout.minZ) / layout.cell));
  const j1 = Math.min(layout.nz - 1, Math.floor((cz + ez - layout.minZ) / layout.cell));
  if (i0 > i1 || j0 > j1) return null;
  RECT.i0 = i0; RECT.j0 = j0; RECT.i1 = i1; RECT.j1 = j1;
  return RECT;
}

/** R of a texel covered `cov` (0 to 1) by a track of depth `press`: see the header. */
export function trackByte(cov, press) {
  const c = Math.min(1, cov);
  return Math.round(255 * (c <= 0.5 ? c : 0.5 + (c - 0.5) * press));
}

/**
 * Writes one band (see the header): centre (cx, cz), unit forward (fx, fz), half length `hl`
 * and half width `hw`; `bin` its heading bin, or -1 for churn; `messy` > 0 seeds the turning
 * noise and softens the ends.
 */
function stampBand(grid, cx, cz, fx, fz, hl, hw, wet, bin, messy, amount = 1, press = 1) {
  const endSoft = messy ? PIVOT_END_SOFT : 0;
  const L = grid.layout, c = L.cell, core = trackByte(1, press);
  hw = Math.max(hw, 0.6 * c); // a tyre narrower than a texel still draws an unbroken line
  // The texel's true offset across the band (v), signed along the bin's own cross direction,
  // so it means the same for either driving direction and has no sawtooth between bins.
  const ab = (Math.max(bin, 0) * Math.PI) / HEADING_BINS;
  const side = -fz * -Math.sin(ab) + fx * Math.cos(ab) < 0 ? -1 : 1;
  const reach = wet ? hl + WET_REACH : hl;
  const r = bandRect(L, cx, cz, fx, fz, reach, hw);
  if (!r) return;
  const i0 = r.i0, j0 = r.j0, i1 = r.i1, j1 = r.j1;
  let touched = false;
  for (let j = j0; j <= j1; j++) {
    const wz = L.minZ + (j + 0.5) * c - cz;
    const tz = Math.floor(j / WEAR_TILE), oz = (j % WEAR_TILE) * WEAR_TILE;
    for (let i = i0; i <= i1; i++) {
      const wx = L.minX + (i + 0.5) * c - cx;
      const u = Math.abs(wx * fx + wz * fz), v = -wx * fz + wz * fx;
      const cv = Math.min(1, (hw - Math.abs(v)) / c + 0.5);
      if (cv <= 0) continue;
      const cu = Math.min(1, (hl - u) / (c + endSoft) + 0.5);
      let cov = cu > 0 ? cu * cv : 0;
      if (cov > 0 && messy) cov *= 0.55 + 0.6 * smoothNoise(i, j, messy);
      const val = trackByte(cov, press);
      const wetVal = wet ? Math.round(Math.min(1, (reach - u) / WET_REACH) * cv * 255 * amount) : 0;
      if (val === 0 && wetVal <= 0) continue;
      const tile = tileOf(grid, tz * L.tilesX + Math.floor(i / WEAR_TILE));
      const o = (oz + (i % WEAR_TILE)) * 4;
      const deeper = tile[o] > core;
      if (val > tile[o]) tile[o] = val;
      if (val >= 128 && !deeper) tile[o + 2] = bin < 0 ? CHURN_CODE : trackCode(bin, (side * v) / hw);
      if (wetVal > tile[o + 3]) tile[o + 3] = Math.min(255, wetVal);
      touched = true;
    }
  }
  if (touched) markDirty(grid, i0, j0, i1, j1);
}

/** Draws stamp `k` of the log `data` (see the header). */
export function drawStamp(grid, data, k) {
  const o = k * STAMP_FLOATS;
  const x = data[o], z = data[o + 1], heading = data[o + 2], wet = data[o + 3] > 0.5, flags = data[o + 4] | 0;
  const kind = KIND_NAMES[stampCode(flags)] ?? 'unknown';
  const fx = Math.cos(heading), fz = Math.sin(heading);
  const g = GAUGE[kind], amt = WEAR_AMOUNT[kind] ?? 1, press = PRESS[kind];
  if ((flags & STAMP_PIVOT) === 0) {
    const hl = TRACK_SPACING / 2 + STAMP_OVERLAP, hw = BAND[kind] / 2, bin = headingBin(heading);
    stampBand(grid, x - fz * g, z + fx * g, fx, fz, hl, hw, wet, bin, 0, amt, press);
    stampBand(grid, x + fz * g, z - fx * g, fx, fz, hl, hw, wet, bin, 0, amt, press);
    return;
  }
  const hl = LENGTH[kind] / 2, hw = (BAND[kind] / 2) * PIVOT_WIDEN;
  stampBand(grid, x - fz * g, z + fx * g, fx, fz, hl, hw, wet, -1, 3 * k + 1, amt, press);
  stampBand(grid, x + fz * g, z - fx * g, fx, fz, hl, hw, wet, -1, 3 * k + 2, amt, press);
  // The smear between the tracks, so the patch has no clean hole in its middle.
  stampBand(grid, x, z, fx, fz, hl * 0.45, g - BAND[kind] / 2, wet, -1, 3 * k + 3, amt, press);
}

const RAY_MAX = 7; // CRATER_RAYS.count[1]

/**
 * The look of the crater the sim put at (x, z) with radius r (see the header): every number
 * hashed from the position (to 1/4 m), so the same crater always gets the same shape. Plain
 * data for craterDistance.
 */
export function craterShape(x, z, r) {
  // Hash cells of 1/4 m, from the position snapped to 1/1000 m first (protocol.js r3): a raw
  // 123.1249 and its wire copy 123.125 land in the same cell (whole numbers / 250, exact).
  const qi = Math.round(Math.round(x * 1000) / 250), qj = Math.round(Math.round(z * 1000) / 250);
  const h = (salt) => hash3(qi, qj, salt);
  const size = h(11);
  const axis = h(12) * Math.PI;
  const stretch = 1 + CRATER_STRETCH * h(13);
  const R = CRATER_RAYS;
  const count = Math.min(RAY_MAX, R.count[0] + Math.floor(h(14) * (R.count[1] - R.count[0] + 1)));
  const rays = [];
  const turn = h(15) * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    // Spread around the crater, each pushed off its even place by up to 0.4 of the spacing.
    const angle = turn + ((k + 0.8 * (h(20 + k) - 0.5)) * Math.PI * 2) / count;
    const width = R.width[0] + (R.width[1] - R.width[0]) * h(30 + k);
    const reach = R.reach[0] + (R.reach[1] - R.reach[0]) * h(40 + k);
    rays.push({ angle, width, reach });
  }
  return {
    x, z,
    r: r * (1 + CRATER_SIZE_JITTER * (2 * size - 1)),
    cos: Math.cos(axis), sin: Math.sin(axis),
    long: Math.sqrt(stretch), // the bowl's radius along the axis is r * long, across it r / long
    phases: CRATER_WOBBLE.map((_, k) => h(101 + k) * Math.PI * 2),
    rays,
    // Small craters are shallow more often: G stops at this (255 = the deepest part shows).
    gMax: Math.round(255 * (1 - CRATER_FLOOR * Math.max(0, h(16) * 1.3 - size * 0.6))),
  };
}

/**
 * The distance (in radii, as G stores it) from the crater `shape`'s centre of the point
 * (dx, dz) metres off it: stretched along the bowl's axis, wobbled, and squeezed past the rim
 * along the tongues of thrown earth.
 */
export function craterDistance(shape, dx, dz) {
  const u = (dx * shape.cos + dz * shape.sin) / shape.long;
  const v = (-dx * shape.sin + dz * shape.cos) * shape.long;
  const d = Math.hypot(u, v) / shape.r;
  const a = Math.atan2(v, u);
  let w = 1;
  for (let k = 0; k < CRATER_WOBBLE.length; k++) w += CRATER_WOBBLE[k][1] * Math.sin(CRATER_WOBBLE[k][0] * a + shape.phases[k]);
  const ragged = d * w;
  if (ragged <= 1) return ragged;
  let tongue = 0;
  for (const ray of shape.rays) {
    let da = Math.abs(a - ray.angle) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    tongue = Math.max(tongue, ray.reach * Math.exp(-((da / ray.width) ** 2)));
  }
  const apron = CRATER_PROFILE.outer - 1;
  return 1 + ((ragged - 1) * apron) / (apron + tongue);
}

/** Writes a crater at (x, z) of radius r (see the header) and returns the texel rectangle or null. */
export function drawCrater(grid, x, z, r) {
  const L = grid.layout, c = L.cell;
  const { core, outer } = CRATER_PROFILE;
  if (!(r > 0)) return null;
  const shape = craterShape(x, z, r);
  let wobbleMax = 0;
  for (const [, a] of CRATER_WOBBLE) wobbleMax += a;
  // The farthest a written texel lies: along the longer axis, at the longest tongue.
  const far = (outer + CRATER_RAYS.reach[1]) / (1 - wobbleMax);
  const reach = shape.r * shape.long * far + c;
  const found = bandRect(L, x, z, 1, 0, reach, reach);
  if (!found) return null;
  const rect = { ...found };
  const smooth = (a, b, t) => { const s = Math.min(1, Math.max(0, (t - a) / (b - a))); return s * s * (3 - 2 * s); };
  for (let j = rect.j0; j <= rect.j1; j++) {
    const wz = L.minZ + (j + 0.5) * c - z;
    for (let i = rect.i0; i <= rect.i1; i++) {
      const wx = L.minX + (i + 0.5) * c - x;
      if (Math.hypot(wx, wz) >= reach) continue;
      const dist = craterDistance(shape, wx, wz);
      if (dist >= outer) continue; // nothing written, nothing wiped (CRATER_WIPE ends inside outer)
      const g = Math.min(shape.gMax, Math.round(255 * Math.min(1, Math.max(0, (outer - dist) / (outer - core)))));
      const keep = smooth(CRATER_WIPE[0], CRATER_WIPE[1], dist); // the drawn distance
      if (g <= 0 && keep >= 1) continue;
      const t = Math.floor(j / WEAR_TILE) * L.tilesX + Math.floor(i / WEAR_TILE);
      const tile = tileOf(grid, t);
      const o = ((j % WEAR_TILE) * WEAR_TILE + (i % WEAR_TILE)) * 4;
      if (g > tile[o + 1]) tile[o + 1] = g;
      tile[o] = Math.round(tile[o] * keep);
      tile[o + 3] = Math.round(tile[o + 3] * keep);
    }
  }
  markDirty(grid, rect.i0, rect.j0, rect.i1, rect.j1);
  return rect;
}

/**
 * Empties the map for a new match: every allocated tile zeroed and marked changed (the next
 * upload sends only those tiles, not the whole map), no stamps drawn, no craters kept.
 */
export function clearWear(grid) {
  const L = grid.layout;
  grid.tiles.forEach((tile, t) => {
    if (!tile) return;
    tile.fill(0);
    const tx = t % L.tilesX, tz = Math.floor(t / L.tilesX);
    markDirty(grid, tx * WEAR_TILE, tz * WEAR_TILE, tx * WEAR_TILE + WEAR_TILE - 1, tz * WEAR_TILE + WEAR_TILE - 1);
  });
  grid.stamped = 0;
  grid.craters.length = 0;
  grid.soot.data.fill(0);
  grid.soots.length = 0;
  grid.sootDirty = true;
}

/**
 * Draws the stamps added to `tracks` since the last call (`tracks.count` since then).
 * Returns how many were drawn.
 */
export function stampNewTracks(grid, tracks) {
  const from = grid.stamped;
  for (let k = from; k < tracks.count; k++) drawStamp(grid, tracks.data, k);
  grid.stamped = Math.max(from, tracks.count);
  return grid.stamped - from;
}

/** A crater now, kept for restamping. */
export function stampCraterNow(grid, x, z, r) {
  grid.craters.push({ x, z, r, at: grid.stamped });
  return drawCrater(grid, x, z, r);
}

/** A soot mark at (x, z), radius r metres (see SOOT_CELL); kept in grid.soots and written at once. */
export function stampSootNow(grid, x, z, r) {
  grid.soots.push({ x, z, r });
  const L = grid.layout, S = grid.soot;
  const qi = Math.round(x * 1000), qj = Math.round(z * 1000);
  const phases = SOOT_WOBBLE.map((_, k) => hash3(qi, qj, 201 + k) * Math.PI * 2);
  const i0 = Math.max(0, Math.floor((x - 1.3 * r - L.minX) / SOOT_CELL)), i1 = Math.min(S.nx - 1, Math.ceil((x + 1.3 * r - L.minX) / SOOT_CELL));
  const j0 = Math.max(0, Math.floor((z - 1.3 * r - L.minZ) / SOOT_CELL)), j1 = Math.min(S.nz - 1, Math.ceil((z + 1.3 * r - L.minZ) / SOOT_CELL));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const dx = L.minX + (i + 0.5) * SOOT_CELL - x, dz = L.minZ + (j + 0.5) * SOOT_CELL - z;
      const a = Math.atan2(dz, dx);
      let wob = 1;
      for (let k = 0; k < SOOT_WOBBLE.length; k++) wob -= SOOT_WOBBLE[k][1] * (0.5 + 0.5 * Math.sin(SOOT_WOBBLE[k][0] * a + phases[k]));
      const q = Math.hypot(dx, dz) / (r * wob);
      if (q >= 1.3) continue;
      const t = Math.min(1, Math.max(0, (q - 0.6) / 0.7));
      const v = Math.round(255 * (1 - t * t * (3 - 2 * t)));
      const o = j * S.nx + i;
      if (v > S.data[o]) S.data[o] = v;
    }
  }
  grid.sootDirty = true;
}

/** The soot (0 to 255, bilinear between texel centres) at (x, z); 0 outside the map. */
export function sootAt(grid, x, z) {
  const L = grid.layout, S = grid.soot;
  const fx = (x - L.minX) / SOOT_CELL - 0.5, fz = (z - L.minZ) / SOOT_CELL - 0.5;
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  const at = (a, b) => (a < 0 || b < 0 || a >= S.nx || b >= S.nz ? 0 : S.data[b * S.nx + a]);
  return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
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
  grid.sootDirty = true; // the soot map is untouched; the page uploads it again (a lost context)
  const L = grid.layout;
  grid.tiles.forEach((t, n) => {
    if (!t) return;
    const tx = n % L.tilesX, tz = Math.floor(n / L.tilesX);
    markDirty(grid, tx * WEAR_TILE, tz * WEAR_TILE, tx * WEAR_TILE + WEAR_TILE - 1, tz * WEAR_TILE + WEAR_TILE - 1);
  });
}
