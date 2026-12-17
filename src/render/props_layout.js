// Layout helpers for the props and detail views: which view draws a prop, its family, the
// bake under it, the sectors (128 m; 512 m with geometry:screen), the LOD switch distance,
// the detail cells and the deterministic detail subset.
// No Three.js here, so Node tests can import it.
//
// The light a prop gets from the bake (research section 2): the bake's B channel is the
// height above the ground at which the sun ray clears the terrain (H, 0.1 m steps). A vertex
// at height h above the prop's foot sees the sun with
//   lit = max(smoothstep(H - CLEAR_SOFT, H + CLEAR_SOFT, h), R)
// R being the bake's sun visibility at the foot. The max keeps the foot as lit as the ground
// under it: with H = 0 (open sun) the plain smoothstep would give 0.5 at h = 0, and the soft
// penumbra of R is never darker than the column above it (visibility only grows with height).
// So a pine at a hill's shadow edge has its trunk in shade and its crown in sun.

export const SECTOR_SIZE = 128; // metres; one InstancedMesh per kind and part per sector
// Sector size per `geometry` quality level: screen (phones) groups the props in larger
// squares, so fewer meshes and draw calls; the per-instance culling (props_cull.js) still
// draws only the instances in view. full keeps 128 m, so the high preset is unchanged (its
// shadow casters switch to far models per sector, props_cull.js casterFar).
export const SECTOR_SIZES = Object.freeze({ screen: 512, full: SECTOR_SIZE });
export const LOD_DISTANCE = 300; // metres from the camera to a prop: near model inside, far model beyond
export const LOD_BAND = 20; // metres of dithered cross-fade beyond LOD_DISTANCE (props_view.js)

// The screen distance (geometry:screen): where a prop on this canvas is as small as on the
// MacBook at LOD_DISTANCE. The camera's vertical field of view is fixed (30 degrees), so a prop
// at distance d covers heightPx / (2 d tan 15 deg) pixels per metre: the pixels a prop has on
// the MacBook (a drawing buffer about LOD_REFERENCE_HEIGHT pixels high, DPR 2) at 300 m it has
// on a smaller drawing buffer at 300 m * heightPx / LOD_REFERENCE_HEIGHT; about 130 m on an
// iPhone in landscape at medium. heightPx is the canvas's CSS height times the preset's
// pixel-ratio cap (the most it draws; the adaptive resolution only ever draws fewer pixels).
// The far models do NOT switch there: at a phone's pixels the far pines read darker and
// blobbier and the far rocks lose their forms (mobile-geometry report), so the near-to-far
// switch stays at LOD_DISTANCE on every preset. The screen distance is where the trees switch
// from their near to their mid models (which read the same at a phone's pixels there) and the
// small contact blobs get their coarse grid (props_view.js).
export const LOD_REFERENCE_HEIGHT = 1800; // drawing-buffer pixels
export const LOD_MIN_DISTANCE = 60; // metres; a floor for very small canvases

/**
 * The screen distance (m) for `geometry` (see above): 'full' Infinity (nothing switches),
 * 'screen' by the drawing height `heightPx`, never beyond LOD_DISTANCE.
 */
export function screenDistanceFor(geometry, heightPx) {
  if (geometry !== 'screen') return Infinity;
  if (!(heightPx > 0)) return LOD_DISTANCE;
  return Math.min(LOD_DISTANCE, Math.max(LOD_MIN_DISTANCE, LOD_DISTANCE * heightPx / LOD_REFERENCE_HEIGHT));
}
// farProps:screen (#210, phones): the props' near-to-far switch by size on screen, where a prop has the
// pixels it has on the laptop (a drawing buffer LOD_REFERENCE_HEIGHT high) at FAR_REFERENCE_DISTANCE:
// about 200 m on an iPhone in landscape at medium. Further out than the mid switch (screenDistanceFor,
// the laptop's 300 m), so the trees keep their mid models in between; never beyond LOD_DISTANCE and
// never under FAR_MIN_DISTANCE. 'fixed' (high): LOD_DISTANCE, the look as designed.
export const FAR_REFERENCE_DISTANCE = 450; // metres on the laptop
export const FAR_MIN_DISTANCE = 120; // metres; a floor for very small canvases

/** The props' near-to-far switch (m) for the `farProps` quality level and a drawing height `heightPx`. */
export function farDistanceFor(farProps, heightPx) {
  if (farProps !== 'screen' || !(heightPx > 0)) return LOD_DISTANCE;
  return Math.min(LOD_DISTANCE, Math.max(FAR_MIN_DISTANCE, FAR_REFERENCE_DISTANCE * heightPx / LOD_REFERENCE_HEIGHT));
}

/**
 * The tanks' near-to-far switch in metres (#117, tank_view.js setLodDistance). 'fixed' (the default): LOD_DISTANCE, as
 * before. 'screen' (?tanklod=screen): by size on screen as the trees' mid switch, where a tank has the pixels it has
 * on the MacBook at LOD_DISTANCE (about 130 m on an iPhone in landscape at a pixel ratio of 2). Off by default: the
 * far kit lacks geometry that shows at every size a camera reaches (the Bison's roof hatches, the Hare's crew
 * and roll cage; #117 comment), and the owner's rule is no visible difference.
 */
export function tankLodDistanceFor(mode, heightPx) {
  if (mode !== 'screen' || !(heightPx > 0)) return LOD_DISTANCE;
  return Math.min(LOD_DISTANCE, Math.max(LOD_MIN_DISTANCE, LOD_DISTANCE * heightPx / LOD_REFERENCE_HEIGHT));
}
// Units and buildings with a third level (#238, model_files.js LOD3): near below UNIT_MID, medium to the far switch
// (tankLodDistanceFor, 300 m), far beyond. The medium model has to read as the near one at that size, as the rocks' and
// trees' mid models do, so it switches where they do (screenDistanceFor: about 130 m on an iPhone in landscape at medium).
// The laptop's rocks have no mid model; a unit there switches at UNIT_MID_FULL (a tank of 6 m is about 25 px long on
// the MacBook at 200 m). Always under the far switch (by MID_BEFORE_FAR), whatever the far switch is set to.
export const UNIT_MID_FULL = 200; // metres; geometry:full
export const MID_BEFORE_FAR = 0.8; // the medium switch is at most this share of the far switch

/** A medium switch `mid` kept under the far switch `far`: at most MID_BEFORE_FAR of it; Infinity stays Infinity (debug: near models only). */
export function midBelowFar(mid, far) {
  return far < Infinity ? Math.min(mid, far * MID_BEFORE_FAR) : far;
}

/** The near-to-medium switch (m) of a unit or building with an lod3, for `geometry`, the drawing height `heightPx` and the far switch `far` (the tanks'). */
export function unitMidDistanceFor(geometry, heightPx, far = LOD_DISTANCE) {
  return midBelowFar(geometry === 'screen' ? screenDistanceFor(geometry, heightPx) : UNIT_MID_FULL, far);
}

/**
 * The level of detail at camera distance `d` (m), for the frame-rate readout (#211): {trees: 'near'|'mid'|'far'|'imp',
 * rocks: 'near'|'mid'|'far', units: 'near'|'mid'|'far'}, against the switches main.js sets: `mid` (screenDistanceFor; since #217
 * the big rocks and the buildings in MID_KINDS switch there with the trees; what has no mid model, such as the small stones,
 * stays near), `far` (farDistanceFor), `imp` (impostorDistanceFor; Infinity without impostors), `tank` (tankLodDistanceFor)
 * and `unitMid` (unitMidDistanceFor, #238: where a unit with an lod3 goes to its medium model; Infinity while no model has an
 * lod3, so units read near then far as before). It says what a prop or unit at that distance shows (a unit without an lod3
 * has no medium level); further ones can already be one level on.
 */
export function lodLevelsAt(d, { mid = Infinity, far = LOD_DISTANCE, imp = Infinity, tank = LOD_DISTANCE, unitMid = Infinity } = {}) {
  const rocks = d >= far ? 'far' : d >= mid ? 'mid' : 'near';
  return { trees: d >= imp ? 'imp' : rocks, rocks, units: d >= tank ? 'far' : d >= unitMid ? 'mid' : 'near' };
}
export const CLEAR_SOFT = 0.75; // metres either side of the sun-clear height
export const DETAIL_CELL = 32; // metres; detail props are gathered in cells of this size
export const PART_MASK_ALL = 65535; // _part 0..15 all visible

// Kind prefix -> shading family (props_view.js FAMILY): foliage gets a wrapped sun term, rock
// a plain one, grass tufts their own colour balance.
const FAMILIES = [
  ['pine_', 'foliage'], ['bush_', 'foliage'], ['tuft_', 'grass'],
  ['rock_tor_', 'rock'], ['rock_coast_', 'rock'], ['boulder_', 'rock'], ['rubble_', 'rock'],
  ['stone_', 'rock'], ['pebbles_', 'rock'], ['cliff_', 'rock'], ['massif_', 'rock'], ['hut_', 'wood'],
  // the signal tower ruin and the old bridge: granite (their few timbers take the rock light too)
  ['ruin_', 'rock'], ['bridge_', 'rock'],
  // island_04's props (#217): adobe, whitewash, rust and weathered planks take the planks' light
  ['palm_', 'foliage'], ['house_', 'wood'], ['lighthouse', 'wood'], ['watchtower_', 'wood'], ['shipwreck', 'wood'], ['pier_', 'wood'],
];
// Kinds with a `<kind>_far.glb` (Task 6): everything except tufts, pebbles and rubble.
const NO_FAR = ['tuft_', 'pebbles_', 'rubble_'];

/** 'foliage', 'grass', 'rock' or 'wood' for a kit kind; 'rock' for an unknown kind. */
export function propFamily(kind) {
  const f = FAMILIES.find(([p]) => kind.startsWith(p));
  return f ? f[1] : 'rock';
}

/** The pines (the same list as tools/blender/kit/props.py MID_KINDS, which builds their mid models). */
export const PINE_KINDS = Object.freeze(['pine_tall_a', 'pine_tall_b', 'pine_tall_c', 'pine_dense_a', 'pine_dense_b', 'pine_dense_c']);
/** island_04's kinds (#217; = tools/blender/kit/desert.py KINDS). */
export const DESERT_KINDS = Object.freeze(['palm_a', 'palm_b', 'palm_c', 'house_adobe_a', 'house_adobe_b', 'house_adobe_ruin', 'lighthouse',
  'watchtower_ruin', 'shipwreck', 'pier_old']);
/** Older kinds over ~800 triangles whose mid model is made from the near file (#217; = tools/blender/kit/mids.py KINDS). */
export const DERIVED_MID_KINDS = Object.freeze(['bridge_old', 'ruin_tower', 'hut_fisher', 'hut_woodcutter', 'rock_tor_a', 'rock_tor_b', 'rock_tor_c',
  'rock_coast_a', 'rock_coast_b']);
/**
 * Kinds with a `<kind>_mid.glb` (geometry:screen, phones). tests/kit.test.js checks that exactly these mid files exist
 * and that every tree kind of every level is in it.
 */
export const MID_KINDS = Object.freeze([...PINE_KINDS, ...DESERT_KINDS, ...DERIVED_MID_KINDS]);

export function hasMidModel(kind) {
  return MID_KINDS.includes(kind);
}

export function hasFarModel(kind) {
  return !NO_FAR.some((p) => kind.startsWith(p));
}

/**
 * The small kinds with a far model (#228, farProps:screen: the phones): the bushes. They switch from near to far where they
 * are as small on the canvas as on the laptop at LOD_DISTANCE (screenDistanceFor), not where the trees and rocks do
 * (farDistanceFor, which #210 kept further out because far pines and far rocks read differently): a bush's far model is
 * fitted to its near one's box and reads the same at that size.
 */
export function isSmallFarKind(kind) {
  return kind.startsWith('bush_') && hasFarModel(kind);
}

/**
 * farProps:screen: a loose stone is not drawn beyond that same distance: a stone of a metre is a few
 * pixels there, as it is on the laptop at 300 m, and it leaves with the cross-fade band the bushes have.
 */
export function isSmallVanishKind(kind) {
  return kind.startsWith('stone_'); 
}

/**
 * The model files a level needs: every prop kind, plus `<kind>_far` where the kit has one, and
 * with `mid` (geometry:screen) `<kind>_mid` where the kit has one.
 */
export function kitModelNames(level, { mid = false } = {}) {
  const names = new Set();
  for (const p of level.props) {
    names.add(p.kind);
    if (!isDetail(p) && hasFarModel(p.kind)) names.add(`${p.kind}_far`);
    if (mid && !isDetail(p) && hasMidModel(p.kind)) names.add(`${p.kind}_mid`);
  }
  return [...names].sort();
}

/** True when the detail view (near the camera only) draws the prop: fill_detail's tufts, pebbles, stones. */
export function isDetail(p) {
  return p.detail === true;
}

export function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Sun visibility of a point h metres above a prop's foot (see the header). */
export function propLit(clear, sun, h) {
  return Math.max(smoothstep(clear - CLEAR_SOFT, clear + CLEAR_SOFT, h), sun);
}

/**
 * The bake under (x, z), bilinear: {sun: R 0..1, sky: G 0..1, clear: B in metres}. Outside the
 * level the nearest edge texel.
 */
export function bakeAt(level, x, z, out = null) {
  const b = level.bake;
  const u = Math.min(b.nx - 1, Math.max(0, (x - level.minX) / b.cell));
  const v = Math.min(b.nz - 1, Math.max(0, (z - level.minZ) / b.cell));
  const i = Math.min(b.nx - 2, Math.floor(u)), j = Math.min(b.nz - 2, Math.floor(v));
  const fu = u - i, fv = v - j;
  const sun = bakeLerp(b, i, j, fu, fv, 0) / 255, sky = bakeLerp(b, i, j, fu, fv, 1) / 255, clear = bakeLerp(b, i, j, fu, fv, 2) * 0.1;
  if (!out) return { sun, sky, clear };
  out.sun = sun; out.sky = sky; out.clear = clear;
  return out;
}

/** Channel `c` of the bake, bilinear between the four texels at (i, j) by fu, fv. */
function bakeLerp(b, i, j, fu, fv, c) {
  const d = b.data, k = (j * b.nx + i) * 4 + c, k2 = k + b.nx * 4;
  const top = d[k] + (d[k + 4] - d[k]) * fu;
  const bot = d[k2] + (d[k2 + 4] - d[k2]) * fu;
  return top + (bot - top) * fv;
}

/**
 * Props grouped into `size` squares (default SECTOR_SIZE) over the level, then by kind:
 * [{key, minX, minZ, maxX, maxZ, kinds: Map(kind -> [prop])}], sectors in row order.
 */
export function groupBySector(level, props, size = SECTOR_SIZE) {
  const sectors = new Map();
  for (const p of props) {
    const ix = Math.floor((p.x - level.minX) / size), iz = Math.floor((p.z - level.minZ) / size);
    const key = `${ix},${iz}`;
    let s = sectors.get(key);
    if (!s) {
      const minX = level.minX + ix * size, minZ = level.minZ + iz * size;
      s = { key, ix, iz, minX, minZ, maxX: minX + size, maxZ: minZ + size, kinds: new Map() };
      sectors.set(key, s);
    }
    if (!s.kinds.has(p.kind)) s.kinds.set(p.kind, []);
    s.kinds.get(p.kind).push(p);
  }
  return [...sectors.values()].sort((a, b) => a.iz - b.iz || a.ix - b.ix);
}

/**
 * Detail props in DETAIL_CELL squares: {cell, cols, rows, minX, minZ, cells: Map(index -> [prop])},
 * index = row * cols + col.
 */
export function buildDetailIndex(level, props, cell = DETAIL_CELL) {
  const cols = Math.max(1, Math.ceil(level.width / cell)), rows = Math.max(1, Math.ceil(level.depth / cell));
  const cells = new Map();
  for (const p of props) {
    const c = Math.min(cols - 1, Math.max(0, Math.floor((p.x - level.minX) / cell)));
    const r = Math.min(rows - 1, Math.max(0, Math.floor((p.z - level.minZ) / cell)));
    const k = r * cols + c;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(p);
  }
  return { cell, cols, rows, minX: level.minX, minZ: level.minZ, cells };
}

/** Indices of the cells of `index` that overlap rect {minX, minZ, maxX, maxZ}, in row order. */
export function cellsInRect(index, rect) {
  const c0 = Math.max(0, Math.floor((rect.minX - index.minX) / index.cell));
  const c1 = Math.min(index.cols - 1, Math.floor((rect.maxX - index.minX) / index.cell));
  const r0 = Math.max(0, Math.floor((rect.minZ - index.minZ) / index.cell));
  const r1 = Math.min(index.rows - 1, Math.floor((rect.maxZ - index.minZ) / index.cell));
  const out = [];
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) out.push(r * index.cols + c);
  return out;
}

/** A fixed number in [0, 1) per prop id (the same on every run and machine). */
export function idHash(id) {
  let h = typeof id === 'number' ? id >>> 0 : [...String(id)].reduce((a, ch) => (Math.imul(a, 31) + ch.charCodeAt(0)) >>> 0, 7);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** True when a detail prop is drawn at `density` (0..1): a fixed subset per id. */
export function detailKeep(p, density) {
  return idHash(p.id) < density;
}
