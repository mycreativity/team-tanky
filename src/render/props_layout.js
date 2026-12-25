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
// The near-to-mid switch by kind (#357, phones: fast wins from more detail): the houses and huts, the pines and the big rocks
// take their mid model at this share of the screen distance already (on an iPhone in landscape about 58 m from the camera at
// medium, a view 68 m wide, and 44 m at low, the closest zoom). Compared there side by side: the pines and rocks are the same,
// the houses lose the planks of a door, two stripes of an awning and two steps of a stair. The palms keep the screen distance:
// their mid crown has fewer, wider leaves, and that shows.
export const MID_EARLY = 0.45;
const MID_AT_SCREEN = ['palm_'];

/** The share of the screen distance at which a kind with a mid model leaves its near one (see above). */
export function midShareOf(kind) {
  return MID_AT_SCREEN.some((p) => kind.startsWith(p)) ? 1 : MID_EARLY;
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
// Units and buildings with a third level (#238, model_files.js LOD3): near, medium, far. The valley zooms from 50 to
// 200 m of view width (#229), so on a phone (852 x 393) the camera is 43 to 172 m from the focus and the old 300 m
// switch would never show a far model. The switches are therefore set by size on screen, as screenDistanceFor does:
// the pixels per metre a model has on the phone (a drawing buffer PHONE_DRAW_HEIGHT high) at LOD3_PHONE_MID and
// LOD3_PHONE_FAR, on any other canvas at the distance that gives the same pixels per metre. So a laptop keeps the
// near and medium models longer. On medium and low the far switch is never later than the distance of the widest
// view (LOD3_CAP_VIEW_WIDTH, 200 m), so the far model is used; on high it may lie beyond it, out of use.
// Models without an lod3 keep the 300 m switch (tankLodDistanceFor) and are not touched by any of this.
export const PHONE_DRAW_HEIGHT = 786; // drawing-buffer pixels of a phone in landscape: 393 CSS px at the medium preset's pixel ratio of 2
export const LOD3_PHONE_MID = 80, LOD3_PHONE_FAR = 140; // metres from the camera on that phone: near to medium, medium to far
export const LOD3_CAP_VIEW_WIDTH = 200; // metres of view width: the widest view of the valley (zoomLimits, #229)
export const MID_BEFORE_FAR = 0.8; // the medium switch is at most this share of the far switch
const TAN_HALF_VFOV = Math.tan(15 * Math.PI / 180); // camera_rig.js: the vertical field of view is 30 degrees

/** The camera's distance (m) for a view `width` metres wide on a canvas of `aspect` (camera_rig.js viewDistance). */
export function viewDistanceFor(width, aspect) {
  return width / (2 * aspect * TAN_HALF_VFOV);
}

/**
 * The near-to-medium and medium-to-far switches {mid, far} (m from the camera) of a model with an lod3, for `geometry`
 * ('screen': medium and low, 'full': high), the drawing height `heightPx` (the canvas's CSS height times the preset's
 * pixel-ratio cap) and the canvas's `aspect` (width / height). See above.
 */
export function lod3DistancesFor(geometry, heightPx, aspect) {
  const k = heightPx > 0 ? heightPx / PHONE_DRAW_HEIGHT : 1;
  let far = LOD3_PHONE_FAR * k;
  if (geometry === 'screen' && aspect > 0) far = Math.min(far, viewDistanceFor(LOD3_CAP_VIEW_WIDTH, aspect));
  return { mid: Math.min(LOD3_PHONE_MID * k, far * MID_BEFORE_FAR), far };
}

/**
 * The level of detail at camera distance `d` (m), for the frame-rate readout (#211): {trees: 'near'|'mid'|'far'|'imp',
 * rocks: 'near'|'mid'|'far', units: 'near'|'far'}, against the switches main.js sets: `mid` (MID_EARLY of screenDistanceFor,
 * #357: the pines, the big rocks and the buildings in MID_KINDS; the palms go on to the screen distance itself; what has no mid model, such as the small stones,
 * stays near), `far` (farDistanceFor), `imp` (impostorDistanceFor; Infinity without impostors) and `tank` (tankLodDistanceFor).
 * It says what a prop or unit at that distance shows; further ones can already be one level on. `units` is what a unit
 * with two levels shows. With `lod3` ({mid, far}, lod3DistancesFor; only while some model has an lod3) the result also has
 * `units3`: 'near'|'mid'|'far', what a unit or building with three levels shows.
 */
export function lodLevelsAt(d, { mid = Infinity, far = LOD_DISTANCE, imp = Infinity, tank = LOD_DISTANCE, lod3 = null } = {}) {
  const rocks = d >= far ? 'far' : d >= mid ? 'mid' : 'near';
  const out = { trees: d >= imp ? 'imp' : rocks, rocks, units: d >= tank ? 'far' : 'near' };
  if (lod3) out.units3 = d >= lod3.far ? 'far' : d >= lod3.mid ? 'mid' : 'near';
  return out;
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
  ['scrap_', 'wood'], // the old salvage game's wrecks, now loose props (#357)
];
// Kinds with a `<kind>_far.glb` (Task 6): everything except tufts, pebbles, rubble and wrecks.
const NO_FAR = ['tuft_', 'pebbles_', 'rubble_', 'scrap_'];

/** 'foliage', 'grass', 'rock' or 'wood' for a kit kind; 'rock' for an unknown kind. */
export function propFamily(kind) {
  const f = FAMILIES.find(([p]) => kind.startsWith(p));
  return f ? f[1] : 'rock';
}

/** The trees without the palms: pine_tall_* is a broadleaf tree, pine_dense_* a spruce (= tools/blender/kit/trees.py SPEC, #526). */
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
