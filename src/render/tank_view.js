// The tanks on the island, their wrecks, and the marks the player's orders leave on the
// ground: selection rings, route lines, destination rings and the ring at a tapped point.
//
// Models (tools/blender/kit/tanks.py): both sides drive tank_<kind> (tank_light, tank_heavy, tank_salvage),
// each a near and a _far GLB with the nodes hull > turret > gun (the muzzle empty is not kept by
// loadKitModel; shells will need it). The gun does not move on its own yet, so it is merged into
// the turret's geometry: two meshes (two draw calls, and two in the shadow pass) per tank. A
// three.js LOD per tank shows the near model within LOD_DISTANCE (300 m, the props' distance) of
// the camera and the far model beyond; their boxes match (tanks_kit.test.js), so the switch does
// not jump. The switch can be set (setLodDistance, #117: main.js sets props_layout.js tankLodDistanceFor, 300 m
// unless ?tanklod=screen); the hidden-unit outline (story 13) is on both levels. A model that cannot be loaded warns once and its tanks are drawn as boxes (hull,
// tracks, turret, gun) in the same neutral paint and parts, so they take the side colours too.
//
// Paint (src/ui/sides.js paintOf, issue #111): a unit's paint belongs to its kind, not its side. The models carry
// a neutral paint, marked by _part (tanks.py: 0 hull, 2 turret, 3 gun), which the shader multiplies by the kind's
// paint (the CAMO_KINDS: the side's camo scheme; the Mule olive, the Hare galvanised steel; the buildings a neutral
// olive concrete); _part 4 (stowage, racks) by FITTINGS (canvas khaki, every side), _part 6 (the Hare's pennant, the
// base's flag) by the side's logo colour (SIDES accent).
// Tracks, tyres and metal (_part 1 and 5) keep their own colours. The base (base_view.js) and the structures use
// this material too (kind null: the building paint).
// Mask (tools/blender/kit/paint_mask.py, assets/models/tank_<kind>_mask.png, TEXCOORD_0): on the
// painted parts R picks the tone (0 the paint, 128 the second, 255 the third tone), G darkens or
// lightens the markings (seams, grilles, chevrons; below HAZARD_G nearly black: the Mule crane's hazard
// stripes), B wears the paint towards bare steel; all under the mud, soot, char and memory looks. The
// CAMO_KINDS have camo bands in R, the Mule its load bed (128) and crane (255); the Hare and the buildings keep R 0.
// A model without a mask (uHasMask 0) the plain paint. The camo kinds' three tones are the level's
// (Task 12b, camo_tones.js: the side's scheme leaning a little towards the level's ground, with a contrast
// floor), set by createTankView through setCamoTones into one uniform set per side that every camo material
// shares; SIDES camo is the fallback (no level, no land). The buildings (structure_view.js, base_view.js; Task 12)
// have masks too (<model>_mask.png, loaded with loadTankMasks), and _part 7: metal in its own colour (a yellow
// crane) that takes the mask's G and B (a lattice, chips) but no camo and no paint.
// Plates (TEXCOORD_1, three's `uv1`, only on the kinds with a mask; (-1, -1) off the plates):
//   u 0..2, v 0..1  a tactical number plate (issue #111: on the roof and the sides): the unit's two-digit number
//                   (plateNumber: 10..99) as a large off-white stencil (STENCIL) over the plain paint, from the digit
//                   atlas (assets/models/tank_digits.png, paint_mask.py bake_digits; loadTankDigits, once, shared);
//                   slot 0 the tens, slot 1 the ones. uNumber -1 (wrecks, no serial, no atlas): none
//   u 4..5, v 0..1  a logo plate (issue #111: on the roof and the turret's or hull's sides, a painted part): the
//                   side's logo (src/ui/logos.js), its emblem from the emblem atlas (assets/models/tank_emblems.png,
//                   6 x 4 cells: R the ink, G the keyline area; tools/images/emblem_atlas.py; loadTankEmblems) in
//                   the logo colour, a keyline round it, and the plate discarded round the keyline: a decal over
//                   the face's own camo (the mask under a logo plate is the camo of its place). The logo is one
//                   uniform set per side (setSideLogo; #124 sets a player's own). The shape tells the sides
//                   apart for colour-blind players. Wrecks, and no atlas: the plate is discarded
//
// Pose (tank_pose.js): between the previous and the current sim step by `alpha`, standing on
// and tilted with the ground under the hull's footprint. The turret is a world angle in the
// sim; here it turns about the turret node's origin relative to the hull.
//
// Light: the props' light model (props_view.js) with the tank's own family below:
//   albedo * (sun * wrap(N.L) * min(lit, liveShadow) + mix(coolShadow, sky, N.y * 0.5 + 0.5) * sky)
// where lit and sky come from the bake under the tank (bakeAt), per vertex by its height above
// the ground as for a prop, so a tank in a hill's shade is in shade. albedo is the vertex colour
// times the paint of its part (the kind's camo or steel, above) times the family's lift. Mud darkens the lower hull:
// a band MUD_BAND metres high darkens towards the ground by up to MUD_DARK times min(mud, 1),
// and the tracks (_part 1) darken as a whole. Every tank has its own material (one program), so
// its bake and mud are uniforms.
//
// Shadows: tanks cast into the stage's movers' map (stage.addMover), never into the cached
// sun map. The movers' map is fitted around every mover, so only the tanks in view (within the
// view radius plus MOVER_MARGIN of the focus, update's `view`) are movers; the others cast
// nothing. One tank stays a mover even when none is in view, so the map is never switched off
// and on again while panning (which would recompile every lit material).
//
// Ground marks: one draped mesh, rebuilt each update, with every ring and line; its vertex
// shader lays it on the drawn terrain (terrain_view.js terrainSurface), so it follows the
// ground at every zoom. Widths are in screen pixels and rings have a smallest size in pixels,
// so a selection still shows at overview. An accepted attack order gets a short amber ring on
// the target tank (showTarget), a refused one the red ring (showOrder). While a selected tank
// has an attack target, the target wears an amber ring: solid while the tank sees it, dashed
// (ATTACK_RING.dashes arcs) while it does not (`sight` false: it turns its turret but holds
// fire; line of sight, polish task 18). A soft dark contact
// blob under every tank and wreck (as under the props) keeps it on the ground when the live
// shadows fade at wide zoom.
//
// Wrecks (setWrecks, from match.wrecks or a snapshot): a tank that is destroyed leaves the
// units (update drops it) and its wreck appears in the same place: the same model with the
// char on (uChar: cool soot black, ash grey on top, small rust spots, a little old paint), sunk WRECK.sink
// into the ground, tilted a few degrees and with the turret at its last angle knocked askew.
// Neutral scrap (side null, kind heap | car | bars; wreck records like any other, assets/models/scrap_<kind>.glb) is drawn the
// same way with the same burnt look: one mesh as the hull, no turret, sunk SCRAP_SINK into the ground; lifted and towed like a wreck.
// A wreck being picked up (tow.lift 0..1, salvage.js: the sim moves it from where it lay to the tow point) is the same
// mesh: the jib lowers over the first LIFT_LAG of the lift, the cable runs from the hook at once, the wreck rises up to
// LIFT_RISE m (a sine over the lift) and turns from its lying tilt to the tow tilt, so nothing jumps. A tank wholly
// inside a base door (unit.exit.hid bit 1) is not drawn, nor its load (bit 2).
// A wreck in tow (a salvage tank's unit.tow {id, side, kind, x, z, heading, turret, lift}) is drawn the same way
// at the sim's trailer pose (towedPose; it lags the tank in turns), its front lifted TOW_LIFT, reposed
// every frame, and removed when the tank loses the tow or dies (the sim then lists the dropped wreck
// in setWrecks). While a salvage tank tows, its jib (the gun node, a mesh of its own on that kind only)
// pitches down TOW_JIB and one thin dark cable (a shared unit cylinder, scaled and turned each frame
// with reused vectors) runs from the hook (the muzzle, HOOK in the jib's frame) to the wreck's front.
// It is posed once and stays for the whole match; it casts into the movers' map like a tank
// when in view. Its smoke is combat_view.js's.
//
// The Scorpion (story 01, tank_artillery): its `gun` node is the launcher pod, a mesh of its own pitching about its rear end, and
// its four leg_* nodes are meshes on the hull turning about the length axis at their hinges; both follow the unit's `unfold`
// (artillery_pose.js: legs out first, then the pod up). A missing `unfold` (an older page, a wreck) is packed.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyHaze, LIVE_SHADOW_GLSL } from './stage.js';
import { lightUniforms } from './props_view.js';
import { bakeAt, CLEAR_SOFT, LOD_DISTANCE } from './props_layout.js';
import { GROUND_COLORS, TERRAIN_GLSL } from './terrain_view.js';
import { tankPose, towedPose } from './tank_pose.js';
import { LEG_SWING, artilleryPose, unfoldOf } from './artillery_pose.js';
import { baseDistance, baseGroundRange, sampleHeight, SCRAP_KINDS } from '../world/level.js';
import { RULES, bodyRadiusOf } from '../sim/rules.js';
import { UNIT_KINDS } from '../sim/kinds.js';
import { spreadAt } from '../sim/artillery.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { rectGrid, rectLoop, smoothRoute } from './mark_shapes.js';
import { SIDES, SELECT_COLOR, TARGET_COLOR, paintOf, STENCIL } from '../ui/sides.js';
import { EMBLEM_GRID, EMBLEM_CELL, EMBLEM_MARGIN, resolveLogo } from '../ui/logos.js';
import { levelCamoTones } from './camo_tones.js';
import { progress, track } from '../level/loading.js';

export { towedPose };
export const KINDS = UNIT_KINDS;
const NEUTRAL = '#ececec'; // the placeholder boxes' paint (tinted by the side, as the models')
const TRACK_COLOR = '#3b3631';
const LOD_HYSTERESIS = 0.05; // the far model stays until 5 % nearer than LOD_DISTANCE
const MOVER_MARGIN = 12; // metres beyond the view radius: a 3 m tank's shadow at the island's low sun
const MUD_BAND = 1.8; // metres above the ground that mud darkens
const MUD_DARK = 0.7; // darkening at the ground at mud 1
const SKY_FADE_HEIGHT = 6; // as props_view.js
// Painted steel: a little wrap (the hull's soft rounding), the vertex colours lifted as the
// props' are for the calibrated sun, the sky's blue mostly kept on the shade side.
const TANK_FAMILY = { wrap: 0.15, albedo: [1.15, 1.15, 1.12], sat: 0.5, gain: 0.75 };
// Wrecks: soot and burnt-off rust colours (linear albedo, over the vertex colours), how far the
// hull sinks into the ground (m), its tilt (rad, roll and pitch, either way by the wreck's
// id), the turret knocked askew (rad), the contact blob's darkness.
// Board r6-B: cool soot black, ash grey on the top faces, only small rust spots.
const SCRAP_CHAR = 0.55; // how much of the burnt-out look scrap gets: sooty, but the rust still shows
const SCRAP_SINK = 0.1; // metres a scrap item sinks into the ground (a wreck's hull: WRECK.sink)
const TOW_LIFT = 0.105; // rad (6 degrees): a towed wreck's front end is lifted by the hook
const LIFT_RISE = 1.1; // metres a wreck rises while the crane swings it
const LIFT_LAG = 0.15; // the share of the lift the hook takes to come down (as salvage.js)
const TOW_JIB = 0.35; // rad: the jib pitches down this much while towing
const POD_KINDS = new Set(['salvage', 'artillery']); // kinds whose `gun` node is a mesh of its own (the salvage jib, the Scorpion's pod)
const HOOK = { fwd: 2.95, up: 1.35 }; // the hook (muzzle) from the jib's pivot, tanks.py SPECS tank_salvage barrel and rise
const CABLE = { radius: 0.08, colour: 0x1c1b1a }; // metres, sRGB
const WRECK = { soot: ['0.055', '0.055', '0.06'], rust: ['0.17', '0.095', '0.055'], rustShare: '0.25', ash: ['0.16', '0.155', '0.15'], ashShare: '0.35', sink: 0.28, roll: 0.06, pitch: 0.035, turretTilt: 0.07, blob: 0.62 };

// Marks: colours (sRGB, written to the screen as they are), sizes in metres and screen pixels.
const MARK = SELECT_COLOR; // story 19: one yellow for every selection and route mark
const REFUSED = '#d9483b';
const TARGET = TARGET_COLOR; // an attack tap's ring on the enemy (orange: apart from the yellow selection and the refused red)
export const SELECT_FILL = 0.1; // #122: a selection's fill, a flat tint of the yellow at this opacity (no hatch)
const SELECT_RING = { margin: 0.5, minPx: 11, halfPx: 1.4, alpha: 0.95, fill: SELECT_FILL }; // radius = body radius + margin
const DEST_RING = { radius: 1.6, minPx: 6, halfPx: 1.1, alpha: 0.85 };
const ROUTE = { halfPx: 1.1, alpha: 0.75, step: 1.5, cut: 3 }; // resampled every `step` metres to follow the ground; corners rounded up to `cut` metres (#123)
const ORDER_RING = { seconds: 0.5, from: 1.2, to: 3.2, minPx: [6, 16], halfPx: 1.6 };
const REFUSED_RING = { seconds: 0.8, radius: 2.8, minPx: 13, halfPx: 2.0 };
const TARGET_RING = { seconds: 0.7, margin: 0.9, minPx: 13, halfPx: 1.8 }; // on the target tank: body radius + margin
const ATTACK_RING = { margin: 0.9, minPx: 13, halfPx: 1.3, alpha: 0.85, dashes: 12, gap: 0.45 }; // a selected tank's target; gap: share of each dash's arc left open
const AIM_RING = { minPx: 20, halfPx: 1.6, alpha: 0.8, dashes: 48, gap: 0.4 }; // story 01: the min-range ring round a Scorpion being aimed (minRange: 100 m)
const RING_SEGMENTS = 40;
const FILL_STEP = 1.5; // metres between a rectangle fill's vertices, so it lies on the ground
const RING_DROP = 1.5; // metres below the ground at its centre where a ring is cut off
const MAX_MARK_VERTS = 32768;
const BLOB = { strength: 0.45, scale: 1.25 }; // darkness, size against the hull's footprint

// ---------------------------------------------------------------------------
// Models

// metres: stand-in boxes (hull length, width and height, gun or jib length) and the size fallback
const HULL_DIMS = { light: { L: 5.6, W: 3.0, H: 1.2, gun: 3 }, heavy: { L: 7.2, W: 3.7, H: 1.5, gun: 4.5 }, salvage: { L: 6.2, W: 3.2, H: 1.2, gun: 3.4 }, buggy: { L: 3.6, W: 2.0, H: 0.9, gun: 1.2 }, mortar: { L: 5.5, W: 2.6, H: 1.4, gun: 1.6 }, artillery: { L: 7.0, W: 3.0, H: 1.2, gun: 2.7 } };

/** The model names a tank view needs: near and far for every kind, and the neutral scrap's (scrap_heap, scrap_car, scrap_bars: one model each, tools/blender/kit/scrap.py). */
export function tankModelNames() {
  return [...KINDS.flatMap((k) => [`tank_${k}`, `tank_${k}_far`]), ...SCRAP_KINDS.map((k) => `scrap_${k}`)];
}

/** The masks there are (tools/blender/kit/paint_mask.py, assets/models/<name>.png): `tank_<kind>_mask` for the kinds with one. */
const MASKED_KINDS = ['light', 'heavy', 'salvage', 'buggy', 'artillery'];
export function tankMaskNames() {
  return MASKED_KINDS.filter((k) => KINDS.includes(k)).map((k) => `tank_${k}_mask`);
}

const maskLoader = new THREE.TextureLoader();

/** The site paths of the PNGs loadTankMasks(`names`) fetches (the loading bar counts them, main.js progress.only). */
export function maskFiles(names) {
  return names.map((n) => `assets/models/${n}.png`);
}
export const DIGITS_FILE = 'assets/models/tank_digits.png';
export const EMBLEMS_FILE = 'assets/models/tank_emblems.png';

/**
 * The default texture load: fetched through the loading bar's counter (loading.js track), so the bar
 * sees the masks' and the atlas's bytes, then decoded from the blob as an image (flipY and the other
 * upload settings work as with TextureLoader on the URL). A file that fails leaves the bar (it does
 * not wait for it) and rejects, as loadAsync did.
 */
async function trackedLoad(url) {
  const path = url.replace(/^\.\//, '');
  try {
    const res = track(await fetch(url), path);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blobUrl = URL.createObjectURL(await res.blob());
    try { return await maskLoader.loadAsync(blobUrl); } finally { URL.revokeObjectURL(blobUrl); }
  } catch (err) {
    progress.drop(path);
    throw err;
  }
}

/**
 * Loads the digit atlas of the unit numbers (assets/models/tank_digits.png, Task 9): one texture for
 * every tank. Upright as an image and flipped on upload (flipY), so the plate's v = 0 (its bottom
 * edge) reads the image's bottom row; linear data, mipmapped. null (warned) when it cannot be
 * loaded: no numbers. `load(url)` is for the tests.
 */
export async function loadTankDigits(load = trackedLoad) {
  try {
    const t = await load('./assets/models/tank_digits.png');
    t.flipY = true;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  } catch (err) {
    console.warn(`tanks: tank_digits.png could not be loaded (${err?.message || err}); drawn without unit numbers`);
    return null;
  }
}

/**
 * Loads the logos' emblem atlas (assets/models/tank_emblems.png, issue #111): one texture for every tank, the 24
 * emblems in 6 x 4 cells (logos.js EMBLEMS), upright and flipped on upload as the digit atlas; null (warned) when it
 * cannot be loaded: no logos. `load(url)` is for the tests.
 */
export async function loadTankEmblems(load = trackedLoad) {
  try {
    const t = await load(`./${EMBLEMS_FILE}`);
    t.flipY = true;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  } catch (err) {
    console.warn(`tanks: tank_emblems.png could not be loaded (${err?.message || err}); drawn without logos`);
    return null;
  }
}

/** The number on a unit's plates: its serial (already the shown number, src/sim/unit_numbers.js: 10..99, offset per match) kept to 10..99; -1 for none (no serial, a wreck). */
export function plateNumber(unit, burnt = false) {
  const n = shownNumber(unit?.serial);
  return burnt || !n ? -1 : n;
}
/**
 * Loads the masks `names` (tankMaskNames): Map(name -> THREE.Texture|null). Data, not colour:
 * linear (NoColorSpace), not flipped (glTF's UVs: v = 0 is the top row), alpha not
 * premultiplied (the mask is opaque RGB; this only keeps a stray alpha from touching RGB), mipmapped. A mask that cannot be loaded warns and is
 * null: its kind is drawn in the plain paint. `load(url)` is for the tests.
 */
export async function loadTankMasks(names = tankMaskNames(), load = trackedLoad) {
  const textures = await Promise.all(names.map((n) => load(`./assets/models/${n}.png`).then((t) => {
    t.flipY = false;
    t.premultiplyAlpha = false;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  }).catch((err) => {
    console.warn(`tanks: mask ${n}.png could not be loaded (${err?.message || err}); drawn without camo`);
    return null;
  })));
  return new Map(names.map((n, i) => [n, textures[i]]));
}

/** A scrap model's drawing parts: its one mesh `scrap` as the hull, no turret (`top` null); a box of the kind's size when the model is missing. */
function scrapParts(model, kind) {
  let g = model?.parts.find((p) => p.name === 'scrap')?.geometry;
  if (!g) {
    console.warn(`tanks: model scrap_${kind} is not available; scrap ${kind} is drawn as a box`);
    const r = bodyRadiusOf(kind);
    g = new THREE.BoxGeometry(r * 1.6, r * 0.7, r * 1.2).toNonIndexed().translate(0, r * 0.35, 0);
    const n = g.getAttribute('position').count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.45), 3));
    g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n).fill(5), 1));
  }
  return { hull: g, top: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), jib: null };
}

/** Box stand-in in the model format of loadKitModel: hull (with tracks), turret, gun. */
function placeholderModel(kind) {
  const { L, W } = HULL_DIMS[kind] ?? HULL_DIMS.light;
  const colour = new THREE.Color(NEUTRAL), track = new THREE.Color(TRACK_COLOR);
  const box = (w, h, d, x, y, z, c, part) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y, z);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    return g;
  };
  const trackW = W * 0.22, hullH = HULL_DIMS[kind].H;
  const hull = mergeGeometries([
    box(L * 0.9, hullH, W - 2 * trackW, 0, 0.5 + hullH / 2, 0, colour, 0),
    box(L, 1.0, trackW, 0, 0.5, (W - trackW) / 2, track, 1),
    box(L, 1.0, trackW, 0, 0.5, -(W - trackW) / 2, track, 1),
  ]);
  const ty = 0.5 + hullH, tr = W * 0.32;
  const turret = box(tr * 2.2, 0.9, tr * 2, 0, 0.45, 0, colour, 2);
  const gunL = HULL_DIMS[kind].gun; // the salvage tank's jib
  const gun = box(gunL, 0.3, 0.3, gunL / 2, 0, 0, colour, 3);
  for (const g of [hull, turret, gun]) g.computeBoundingSphere();
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  return {
    name: `placeholder_${kind}`,
    parts: [
      { name: 'hull', geometry: hull, matrix: at(0, 0, 0) },
      { name: 'turret', geometry: turret, matrix: at(-L * 0.08, ty, 0) },
      { name: 'gun', geometry: gun, matrix: at(-L * 0.08 + tr, ty + 0.45, 0) },
    ],
  };
}

/**
 * What a tank draws of a model ({parts: [{name, geometry, matrix}]}): the hull geometry, and
 * the turret with the gun merged into one geometry in the turret node's frame (they turn
 * together; one draw call less per tank), with the turret node's position on the hull and the
 * gun node's position in the turret's frame (the muzzle hangs off it). Null when a node is missing.
 */
function tankParts(model, jib = false) {
  if (!model) return null;
  const legs = model.parts.filter((p) => p.name.startsWith('leg_')).map((p) => ({ geometry: p.geometry, at: new THREE.Vector3().setFromMatrixPosition(p.matrix) })); // the Scorpion's (story 01)
  const find = (n) => model.parts.find((p) => p.name === n);
  const hull = find('hull'), turret = find('turret'), gun = find('gun');
  if (!hull || !turret || !gun) return null;
  const turretAt = new THREE.Vector3().setFromMatrixPosition(turret.matrix);
  const gunAt = new THREE.Vector3().setFromMatrixPosition(gun.matrix).sub(turretAt);
  const gunGeometry = gun.geometry.clone().translate(gunAt.x, gunAt.y, gunAt.z);
  const top = jib ? turret.geometry : mergeGeometries([turret.geometry, gunGeometry]); // the salvage kind's jib pitches: its own mesh
  gunGeometry.dispose();
  if (!top) return null;
  top.computeBoundingSphere();
  return { hull: hull.geometry, top, turretAt, gunAt, jib: jib ? gun.geometry : null, legs };
}

/** Hull length and width (x and z extent of the hull mesh, tracks included). */
function hullSize(parts, kind) {
  const g = parts.hull;
  if (!g.boundingBox) g.computeBoundingBox();
  const b = g.boundingBox;
  const length = b.max.x - b.min.x, width = b.max.z - b.min.z;
  const d = HULL_DIMS[kind] ?? HULL_DIMS.light;
  return length > 1 && width > 1 ? { length, width } : { length: d.L, width: d.W };
}

// ---------------------------------------------------------------------------
// Material

// Soot marks of shell hits (t36): up to SOOT_MAX per tank, each a vec4 (x, y, z in the hull's
// or, with a negative w, the turret's own frame; w = radius in metres), so they turn with the
// parts. Scorch/clear below. Picture only.
const SOOT_MAX = 6;
const SOOT_RADIUS = [1.0, 1.7]; // metres
const SOOT_DARK = 0.012; // the char's colour: near black
const SOOT_FRINGE = '0.09, 0.055, 0.03'; // the brown scorch round it

const TANK_VERTEX_PARS = /* glsl */ `
attribute float _part;
varying vec3 vTankL; // the position in the mesh's own frame (hull or turret), for the soot
varying float vTankTop; // 1 on the turret and gun
uniform vec4 uBake; // ground y under the tank, sun-clear height (m), bake sun, bake sky
uniform vec2 uMud;  // band height (m), darkness at the ground
varying float vTankLit;
varying vec3 vTankP;
varying float vTankSky;
varying float vTankMud;
varying vec3 vTankN;
varying vec3 vTankPaint; // painted, fittings, flag (0 or 1 each; tanks.py _PART)
varying float vTankMarked; // 1 on marked metal (_part 7, the buildings): the mask's G and B on its own colour
varying vec2 vTankUv; // into the mask (TEXCOORD_0; (0, 0) on a model without one, unused there)
varying vec2 vTankPlate; // the plates (TEXCOORD_1, three's uv1: u 0..2 a number's two digit slots, u 4..5 a logo plate, v 0..1 up; (-1, -1) elsewhere and without one)
`;

const TANK_VERTEX_MAIN = /* glsl */ `
  {
    vec4 tankWorld = modelMatrix * vec4(transformed, 1.0);
    vTankP = tankWorld.xyz;
    float above = tankWorld.y - uBake.x;
    vTankLit = max(smoothstep(uBake.y - ${CLEAR_SOFT.toFixed(2)}, uBake.y + ${CLEAR_SOFT.toFixed(2)}, above), uBake.z);
    vTankSky = mix(uBake.w, 1.0, smoothstep(0.0, ${SKY_FADE_HEIGHT.toFixed(1)}, above));
    float track = 1.0 - step(0.5, abs(_part - 1.0));
    vTankMud = uMud.y * max(1.0 - smoothstep(0.0, uMud.x, above), track * 0.8);
    float part = floor(_part + 0.5);
    vTankL = transformed;
    vTankTop = part == 2.0 || part == 3.0 ? 1.0 : 0.0;
    vTankPaint = vec3(part == 0.0 || part == 2.0 || part == 3.0 ? 1.0 : 0.0, part == 4.0 ? 1.0 : 0.0, part == 6.0 ? 1.0 : 0.0);
    vTankMarked = part == 7.0 ? 1.0 : 0.0;
    vTankUv = uv;
    #ifdef USE_UV1
      vTankPlate = uv1;
    #else
      vTankPlate = vec2(-1.0);
    #endif
  }
`;

// The mask (Task 8): R's two smoothsteps (around 0.25 and 0.75: zone values 0, 0.5, 1), G's
// darkest and lightest factor (0.5 = none), the bare steel B wears towards (linear, a multiplier
// of the neutral vertex paint as the kind's paint is: tanks.py's check #b4b2aa) and how far.
// HAZARD_G: below the first value G goes to the near black of the second (the Mule's hazard stripes, #111;
// every other marking is above it: paint_mask.py SLAT_G 52 is the darkest).
const CAMO_EDGE = ['0.15', '0.35', '0.65', '0.85'];
const MARK_RANGE = ['0.8', '1.15'];
const HAZARD_G = ['0.08', '0.17', '0.08'];
const STENCIL_SHARE = '0.92'; // the numbers' ink over the paint
const LOGO_EDGE = ['0.35', '0.65']; // the logo's ink over its keyline (R); the plate is kept where G >= 0.5
const BARE_STEEL = '0.456, 0.445, 0.402';
const WEAR_SHARE = '0.5';
export const MEMORY_LOOK = '0.65'; // view constant: how far a remembered enemy (story 14) goes to a darker grey
const TANK_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uSky, uCoolShadow;
uniform vec3 uAlbedo;
uniform vec3 uFamily; // wrap, sky saturation, sky gain
uniform vec3 uPaint, uFit, uFlag; // the kind's paint, the fittings and the side's logo colour (pennant, flag) (linear)
uniform sampler2D uMask; // the kind's mask (paint_mask.py, opaque RGB): R camo zone, G markings, B wear
uniform float uHasMask;  // 0: no mask (bases, structures, kinds without one): the plain paint
uniform vec3 uCamo1, uCamo2; // the second and third tone by the mask's R (a camo kind: its side's scheme) (linear)
varying vec2 vTankUv;
uniform sampler2D uDigits; // the unit numbers' digit atlas (tank_digits.png: 0-9 left to right)
uniform float uNumber;     // the number on the plates (plateNumber), -1: none
uniform sampler2D uEmblems; // the emblem atlas (tank_emblems.png: R ink, G keyline area; cells row by row from the top)
uniform float uEmblem;      // the side's emblem cell (logos.js EMBLEMS; resolveLogo always gives one)
uniform float uLogoOn;      // 0: no logo (a wreck, no atlas): the logo plates are discarded
uniform vec2 uEmblemGrid;   // the atlas's columns and rows
uniform vec3 uStencil, uLogo, uKeyline; // the numbers' off-white, the side's logo colour and its keyline (linear)
varying vec2 vTankPlate;
uniform float uChar;  // 0 a live tank, 1 a burnt-out wreck
uniform float uFade;  // fog of war: 1 shown, below 1 an enemy fading in (a dither, no blending)
uniform float uMemory; // fog memory (story 14): 1 a remembered enemy under the fog, drawn desaturated and darker
uniform vec4 uSoot[${SOOT_MAX}];
varying vec3 vTankL;
varying float vTankTop;
varying float vTankLit;
varying vec3 vTankP;
varying float vTankSky;
varying float vTankMud;
varying vec3 vTankN;
varying vec3 vTankPaint;
varying float vTankMarked;
float wHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
// Smooth value noise in world space (the char's patches: soft, never camouflage blocks).
float wNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(wHash(i), wHash(i + vec3(1.0, 0.0, 0.0)), f.x), mix(wHash(i + vec3(0.0, 1.0, 0.0)), wHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(wHash(i + vec3(0.0, 0.0, 1.0)), wHash(i + vec3(1.0, 0.0, 1.0)), f.x), mix(wHash(i + vec3(0.0, 1.0, 1.0)), wHash(i + 1.0), f.x), f.y), f.z);
}
`;

const TANK_LIGHT = /* glsl */ `
  if (uFade < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > uFade) discard;
  vec3 tankN = normalize(vTankN);
  vec3 tankPaint = uPaint;
  vec3 tankFlag = uFlag; // the pennant and the base's flag: the side's logo colour
  // The plates' atlas coordinate: x = (digit + fract(u)) / 10 jumps between slots, so the mip level
  // comes from the continuous u (derivatives here, outside every branch).
  vec2 plateDx = dFdx(vTankPlate) * vec2(0.1, 1.0), plateDy = dFdy(vTankPlate) * vec2(0.1, 1.0);
  // The emblem's: its footprint held to 2 texels (mip level 1 at most) so that, with the sample kept inside the cell's
  // margin, a far logo never reaches a neighbouring cell's ink (it aliases a little instead of bleeding).
  vec2 emblemDx = dFdx(vTankPlate), emblemDy = dFdy(vTankPlate);
  float emblemSqueeze = min(1.0, 2.0 / max(max(length(emblemDx), length(emblemDy)) * ${EMBLEM_CELL.toFixed(1)}, 1e-6));
  emblemDx *= emblemSqueeze / uEmblemGrid;
  emblemDy *= emblemSqueeze / uEmblemGrid;
  float markedG = 1.0, markedWear = 0.0; // marked metal (_part 7): G's factor (1 at G 128) and B's share
  if (uHasMask > 0.5) {
    // The mask (before mud, soot, char and memory, which go on top): the camo tone by R (linear
    // filtering: the zones' borders ramp over a texel; the third tone always lies inside the
    // second, so base to third passes the second), G's markings darker or lighter, B's wear
    // towards bare steel.
    vec4 mask = texture2D(uMask, vTankUv);
    tankPaint = mix(tankPaint, uCamo1, smoothstep(${CAMO_EDGE[0]}, ${CAMO_EDGE[1]}, mask.r));
    tankPaint = mix(tankPaint, uCamo2, smoothstep(${CAMO_EDGE[2]}, ${CAMO_EDGE[3]}, mask.r));
    float hazard = mix(${HAZARD_G[2]}, 1.0, smoothstep(${HAZARD_G[0]}, ${HAZARD_G[1]}, mask.g)); // the hazard stripes' black
    tankPaint *= mix(${MARK_RANGE[0]}, ${MARK_RANGE[1]}, mask.g) * hazard;
    tankPaint = mix(tankPaint, vec3(${BARE_STEEL}), mask.b * ${WEAR_SHARE});
    markedG = mix(${MARK_RANGE[0]}, ${MARK_RANGE[1]}, mask.g) * hazard / mix(${MARK_RANGE[0]}, ${MARK_RANGE[1]}, 128.0 / 255.0);
    markedWear = mask.b * ${WEAR_SHARE};
    if (uNumber >= 0.0 && vTankPlate.x >= 0.0 && vTankPlate.x < 3.0) {
      // The tactical number: slot 0 the tens (left as seen from in front), 1 the ones; the off-white
      // stencil over the paint. The plate is where TEXCOORD_1 is (u >= 0); the mask is
      // opaque RGB and its alpha means nothing (a premultiplying decoder, WebKit, would otherwise
      // wipe the colour under alpha 0).
      float slot = min(floor(vTankPlate.x), 1.0);
      float digit = mod(floor((uNumber + 0.5) / (slot < 0.5 ? 10.0 : 1.0)), 10.0);
      float ink = textureGrad(uDigits, vec2((digit + clamp(vTankPlate.x - slot, 0.0, 1.0)) / 10.0, vTankPlate.y), plateDx, plateDy).r;
      tankPaint = mix(tankPaint, uStencil, ${STENCIL_SHARE} * ink);
    }
    if (vTankPlate.x >= 4.0) {
      // The side's logo, a decal: the emblem's cell (row 0 at the image's top; the texture is flipped on upload), the
      // keyline where G is, the logo colour by R over it, and nothing round it (the face's camo shows).
      if (uLogoOn < 0.5) discard;
      vec2 cell = vec2(mod(uEmblem, uEmblemGrid.x), uEmblemGrid.y - 1.0 - floor(uEmblem / uEmblemGrid.x));
      float inset = ${(EMBLEM_MARGIN / EMBLEM_CELL).toFixed(6)}; // the cell's empty margin
      vec2 logoUv = (cell + clamp(vTankPlate - vec2(4.0, 0.0), inset, 1.0 - inset)) / uEmblemGrid;
      vec3 logo = textureGrad(uEmblems, logoUv, emblemDx, emblemDy).rgb;
      if (logo.g < 0.5) discard;
      tankPaint = mix(uKeyline, uLogo, smoothstep(${LOGO_EDGE[0]}, ${LOGO_EDGE[1]}, logo.r));
    }
  }
  diffuseColor.rgb *= vec3(1.0) + vTankPaint.x * (tankPaint - 1.0) + vTankPaint.y * (uFit - 1.0) + vTankPaint.z * (tankFlag - 1.0);
  if (vTankMarked > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb * markedG, vec3(${BARE_STEEL}), markedWear);
  diffuseColor.rgb *= uAlbedo * mix(vec3(1.0), vec3(0.62, 0.52, 0.42), vTankMud) * (1.0 - 0.5 * vTankMud);
  {
    float soot = 0.0;
    for (int i = 0; i < ${SOOT_MAX}; i++) {
      vec4 sp = uSoot[i];
      float r = abs(sp.w);
      if (r > 0.0 && (sp.w < 0.0) == (vTankTop > 0.5)) {
        r *= 0.65 + 0.7 * wNoise(vTankL * 3.0 + float(i) * 5.0); // ragged edge
        float dd = distance(vTankL, sp.xyz) / r;
        soot = max(soot, max(1.0 - smoothstep(0.35, 0.85, dd), 0.4 * (1.0 - smoothstep(0.7, 1.6, dd)))); // black core, faint halo
      }
    }
    // brown scorch at the fringe, glossy-black char in the core (a little lift on the char stands in for gloss)
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${SOOT_FRINGE}), smoothstep(0.0, 0.5, soot) * 0.9);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${SOOT_DARK}) + 0.02 * wNoise(vTankL * 9.0), smoothstep(0.45, 0.85, soot) * 0.98);
  }
  if (uChar > 0.0) {
    // Burnt out (board r6-B): cool soot black over the paint, ash grey streaks on the faces
    // turned up, small rusty spots where the paint burnt off, a little of the old colour left
    // in places; smooth noise in world space (about 2.5 per metre).
    float n1 = wNoise(vTankP * 2.5);
    float n2 = wNoise(vTankP * 0.9 + 7.0);
    float grey = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    vec3 soot = vec3(${WRECK.soot.join(', ')}) * (0.75 + 0.5 * n1);
    vec3 rust = vec3(${WRECK.rust.join(', ')}) * (0.8 + 0.4 * n1);
    vec3 burnt = mix(soot, rust, smoothstep(0.62, 0.8, n2) * ${WRECK.rustShare});
    burnt = mix(burnt, vec3(${WRECK.ash.join(', ')}) * (0.8 + 0.4 * n2), smoothstep(0.5, 0.9, tankN.y) * ${WRECK.ashShare} * (0.5 + n1));
    burnt = mix(burnt, diffuseColor.rgb * 0.3, smoothstep(0.72, 0.86, n1) * 0.4) + grey * 0.03;
    diffuseColor.rgb = mix(diffuseColor.rgb, burnt, uChar);
  }
  if (uMemory > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * 0.8, ${MEMORY_LOOK} * uMemory);
  float sunAmount = max((dot(tankN, uSunDir) + uFamily.x) / (1.0 + uFamily.x), 0.0);
  float liveShadow = 1.0;
  if (sunAmount > 0.0 && vTankLit > 0.0) { // else the sun term is 0 whatever the shadow maps say (#116)
  ${LIVE_SHADOW_GLSL}
  }
  float sunVis = min(vTankLit, liveShadow);
  vec3 sunTerm = uSunColor * sunAmount * sunVis;
  vec3 skyTerm = mix(uCoolShadow, uSky, tankN.y * 0.5 + 0.5) * vTankSky;
  skyTerm = mix(vec3(dot(skyTerm, vec3(0.2126, 0.7152, 0.0722))), skyTerm, uFamily.y) * uFamily.z;
  reflectedLight.directDiffuse = diffuseColor.rgb * sunTerm;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * skyTerm;
`;

// The side's logo (uEmblem, uLogo, uKeyline, and uFlag: the pennant and the base's flag in the logo colour): one uniform
// set per side, shared by every material of that side, so setSideLogo reaches the materials already made.
const LOGO_UNIFORMS = SIDES.map((s) => ({
  uEmblem: { value: s.logo.emblem },
  uLogo: { value: new THREE.Color(s.logo.colour.hex) },
  uKeyline: { value: new THREE.Color(s.logo.colour.keyline) },
  uFlag: { value: new THREE.Color(s.logo.colour.hex) },
}));

/**
 * Sets side `side`'s logo, {emblem, colour} as logos.js ids (a player's profile, issue #124; an unknown id falls back to
 * the side's default), on every tank, wreck and building of that side.
 */
export function setSideLogo(side, logo) {
  const u = LOGO_UNIFORMS[side];
  if (!u) return;
  const l = resolveLogo(logo, side);
  u.uEmblem.value = l.emblem;
  u.uLogo.value.set(l.colour.hex);
  u.uKeyline.value.set(l.colour.keyline);
  u.uFlag.value.set(l.colour.hex);
}

// The camo kinds' three tones per side (uPaint, uCamo1, uCamo2): one uniform set per side, shared by every
// camo material of that side, so setCamoTones reaches the materials already made as well as later ones.
const CAMO_UNIFORMS = SIDES.map((s) => ({
  uPaint: { value: new THREE.Color(s.camo[0]) },
  uCamo1: { value: new THREE.Color(s.camo[1]) },
  uCamo2: { value: new THREE.Color(s.camo[2]) },
}));

/**
 * Sets the sides' camo scheme, [[base, second, third], [base, second, third]] as sRGB hex (camo_tones.js
 * levelCamoTones), in place; null: back to the fallback, SIDES[side].camo.
 */
export function setCamoTones(tones) {
  CAMO_UNIFORMS.forEach((u, side) => {
    const t = tones?.[side] ?? SIDES[side].camo;
    u.uPaint.value.set(t[0]);
    u.uCamo1.value.set(t[1]);
    u.uCamo2.value.set(t[2]);
  });
}

/**
 * One tank's (or a building's) material: vertex colours, the props' light, the paint of unit kind `kind` for side
 * `side` (sides.js paintOf; kind null: a building; THREE.Color converts the sRGB hex to linear), its own bake and mud
 * uniforms, haze. `mask`: the kind's mask texture (loadTankMasks), which paints the tones by R (a camo kind: its side's
 * scheme, shared and set by setCamoTones), markings and wear on the painted parts; null (a model without a mask): the
 * plain paint. `digits`: the unit numbers' atlas (loadTankDigits); the number itself is `userData.own.uNumber`
 * (plateNumber; -1 none). `emblems`: the emblem atlas (loadTankEmblems); the side's logo comes from its shared
 * uniforms (setSideLogo); `userData.own.uLogoOn` 0 hides it (no atlas; buildTank sets 0 on a wreck).
 */
export function createTankMaterial(shared, side = 0, mask = null, digits = null, { kind = null, emblems = null } = {}) {
  const colours = paintOf(kind, side);
  const logo = LOGO_UNIFORMS[side] ?? LOGO_UNIFORMS[0];
  const tones = colours.camo ? CAMO_UNIFORMS[side] ?? CAMO_UNIFORMS[0] : {
    uPaint: { value: new THREE.Color(colours.paint) },
    uCamo1: { value: new THREE.Color(colours.tones[0]) },
    uCamo2: { value: new THREE.Color(colours.tones[1]) },
  };
  const own = {
    uPaint: tones.uPaint,
    uMask: { value: mask },
    uHasMask: { value: mask ? 1 : 0 },
    uDigits: { value: digits },
    uNumber: { value: -1 }, // buildTank: plateNumber(unit)
    uEmblems: { value: emblems },
    uLogoOn: { value: emblems ? 1 : 0 }, // buildTank: 0 on a wreck
    uEmblemGrid: { value: new THREE.Vector2(...EMBLEM_GRID) },
    uEmblem: logo.uEmblem,
    uLogo: logo.uLogo,
    uKeyline: logo.uKeyline,
    uStencil: { value: new THREE.Color(STENCIL) },
    uCamo1: tones.uCamo1,
    uCamo2: tones.uCamo2,
    uFit: { value: new THREE.Color(colours.fittings) },
    uFlag: logo.uFlag,
    uBake: { value: new THREE.Vector4(0, 0, 1, 1) },
    uMud: { value: new THREE.Vector2(MUD_BAND, 0) },
    uChar: { value: 0 },
    uFade: { value: 1 },
    uMemory: { value: 0 },
    uSoot: { value: Array.from({ length: SOOT_MAX }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uAlbedo: { value: new THREE.Vector3(...TANK_FAMILY.albedo) },
    uFamily: { value: new THREE.Vector3(TANK_FAMILY.wrap, TANK_FAMILY.sat, TANK_FAMILY.gain) },
  };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = TANK_VERTEX_PARS + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TANK_VERTEX_MAIN}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        vTankN = normalize(mat3(modelMatrix) * objectNormal);`);
    shader.fragmentShader = TANK_FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <lights_fragment_begin>', TANK_LIGHT)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  material.customProgramCacheKey = () => 'tank';
  material.userData.own = own;
  applyHaze(material);
  return material;
}

// ---------------------------------------------------------------------------
// Ground marks

// Every vertex: centre (x, z) on the ground, unit direction (x, z) to push it along, and
// params: radius (m), smallest radius (px), half width (px), side (-1 inner edge, +1 outer).
const MARK_VERTEX = /* glsl */ `
attribute vec4 aCentreDir;
attribute vec4 aParams;
attribute vec4 aColor;
uniform float uPxWorld; // metres per CSS pixel at 1 m from the camera
varying vec4 vColor;
varying float vEdge;
varying vec2 vWorld;
void main() {
  vec2 c = aCentreDir.xy;
  float cy = terrainSurface(c);
  float d = distance(vec3(c.x, cy, c.y), cameraPosition);
  float px = d * uPxWorld;
  float r = max(aParams.x, aParams.y * px);
  vec2 wxz = c + aCentreDir.zw * (r + aParams.w * aParams.z * px);
  // A ring around a tank on the bridge deck must not drop into the gorge beside it: the part
  // over ground more than RING_DROP below its centre stays at that depth and fades out (a
  // slope keeps its shape, a cliff edge is cut off). Over the sea (a refused tap there) it
  // lies on the water, not on the seabed.
  float ground = terrainSurface(wxz);
  float y = max(max(ground, cy - ${RING_DROP.toFixed(2)}), 0.0) + 0.12 + d * 0.002;
  vColor = aColor;
  vColor.a *= 1.0 - smoothstep(${(RING_DROP * 0.5).toFixed(2)}, ${RING_DROP.toFixed(2)}, cy - ground);
  vEdge = aParams.w;
  vWorld = wxz;
  gl_Position = projectionMatrix * viewMatrix * vec4(wxz.x, y, wxz.y, 1.0);
}
`;

const MARK_FRAGMENT = /* glsl */ `
varying vec4 vColor;
varying float vEdge;
varying vec2 vWorld;
void main() {
  if (vEdge > 1.5) { // a fill (side 2): a flat tint (#122: no hatch)
    gl_FragColor = vColor;
    return;
  }
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - smoothstep(0.4, 1.0, abs(vEdge))));
}
`;

/**
 * The dynamic mark mesh, draped on the drawn terrain: a list of quads filled by the builder
 * below (begin, ring, arc, line, end), with room for `capacity` vertices (what does not fit
 * is left out). Also used for the capture ring (combat_view.js), with a small capacity.
 */
export function createGroundMarks(terrainUniforms, capacity = MAX_MARK_VERTS) {
  const geometry = new THREE.BufferGeometry();
  const centreDir = new Float32Array(capacity * 4);
  const params = new Float32Array(capacity * 4);
  const color = new Float32Array(capacity * 4);
  const attrs = [
    ['aCentreDir', centreDir], ['aParams', params], ['aColor', color],
  ].map(([name, array]) => {
    const a = new THREE.BufferAttribute(array, 4).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute(name, a);
    return a;
  });
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3)); // unused, three.js wants one
  const index = new Uint32Array(capacity * 3);
  const indexAttr = new THREE.BufferAttribute(index, 1).setUsage(THREE.DynamicDrawUsage);
  geometry.setIndex(indexAttr);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const u = terrainUniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize,
      uPlace: u.uPlace, uRings: u.uRings, uPxWorld: { value: 0.001 },
    },
    vertexShader: TERRAIN_GLSL.vertexPars + MARK_VERTEX,
    fragmentShader: MARK_FRAGMENT,
    side: THREE.DoubleSide, // rings and lines wind either way
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'tank marks';
  mesh.frustumCulled = false; // placed in the shader
  mesh.renderOrder = 7; // after the decals, the contact blobs, the sea (5) and its foam (6)
  mesh.matrixAutoUpdate = false;
  const size = new THREE.Vector2();
  mesh.onBeforeRender = (renderer, scene, camera) => {
    renderer.getSize(size); // CSS pixels
    material.uniforms.uPxWorld.value = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, size.y);
  };

  let verts = 0, tris = 0;
  const _c = new THREE.Color();
  function vertex(cx, cz, dx, dz, radius, minPx, halfPx, side, rgb, alpha) {
    const i = verts++, o = i * 4;
    centreDir[o] = cx; centreDir[o + 1] = cz; centreDir[o + 2] = dx; centreDir[o + 3] = dz;
    params[o] = radius; params[o + 1] = minPx; params[o + 2] = halfPx; params[o + 3] = side;
    color[o] = rgb.r; color[o + 1] = rgb.g; color[o + 2] = rgb.b; color[o + 3] = alpha;
    return i;
  }
  function quad(a, b, c, d) { // a-b inner/outer at one end, c-d at the other
    const o = tris * 3;
    if (o + 6 > index.length) return; // the index buffer is full (a fill has more triangles than vertices)
    index[o] = a; index[o + 1] = b; index[o + 2] = d; index[o + 3] = a; index[o + 4] = d; index[o + 5] = c;
    tris += 2;
  }
  const builder = {
    begin() { verts = 0; tris = 0; },
    ring(x, z, radius, minPx, halfPx, hex, alpha) {
      builder.arc(x, z, radius, minPx, halfPx, hex, alpha, 0, Math.PI * 2);
    },
    /**
     * Part of a ring, from angle a0 to a1 (radians, a = atan2(dz, dx); increasing a runs
     * clockwise on screen, the camera looking along -z), with as many segments as its share
     * of RING_SEGMENTS (at least one).
     */
    arc(x, z, radius, minPx, halfPx, hex, alpha, a0, a1) {
      const n = Math.max(1, Math.ceil((RING_SEGMENTS * Math.abs(a1 - a0)) / (Math.PI * 2)));
      if (verts + 2 * (n + 1) > capacity) return;
      const rgb = _c.setStyle(hex, THREE.LinearSRGBColorSpace); // the hex's own components: written as they are
      let prev = -1;
      for (let k = 0; k <= n; k++) {
        const a = a0 + (k / n) * (a1 - a0), dx = Math.cos(a), dz = Math.sin(a);
        const inner = vertex(x, z, dx, dz, radius, minPx, halfPx, -1, rgb, alpha);
        vertex(x, z, dx, dz, radius, minPx, halfPx, 1, rgb, alpha);
        if (prev >= 0) quad(prev, prev + 1, inner, inner + 1);
        prev = inner;
      }
    },
    /**
     * A line from (x0, z0) through `path` ({x, z} points), with a vertex pair at least every
     * ROUTE.step metres so it follows the ground; written straight into the buffers. Each
     * pair is pushed out across its segment, at a corner across the mean of the two.
     */
    line(x0, z0, path, halfPx, hex, alpha) {
      const rgb = _c.setStyle(hex, THREE.LinearSRGBColorSpace);
      const n = path.length;
      const px = (k) => (k < 0 ? x0 : path[k].x), pz = (k) => (k < 0 ? z0 : path[k].z); // k = -1: the start
      let prev = -1;
      let ax = x0, az = z0; // start of the current segment
      for (let k = 0; k < n; k++) {
        const bx = px(k), bz = pz(k), len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-6) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        // Direction of the next segment that has a length (for the corner at b), else this one.
        let nx = dx, nz = dz;
        for (let j = k + 1; j < n; j++) {
          const l = Math.hypot(px(j) - bx, pz(j) - bz);
          if (l >= 1e-6) { nx = (px(j) - bx) / l; nz = (pz(j) - bz) / l; break; }
        }
        const steps = Math.max(1, Math.ceil(len / ROUTE.step));
        for (let i = prev < 0 ? 0 : 1; i <= steps; i++) {
          if (verts + 2 > capacity) return;
          const t = i / steps;
          let ux = dx, uz = dz;
          if (i === steps) { ux = dx + nx; uz = dz + nz; const l = Math.hypot(ux, uz) || 1; ux /= l; uz /= l; }
          const inner = vertex(ax + (bx - ax) * t, az + (bz - az) * t, -uz, ux, 0, 0, halfPx, -1, rgb, alpha);
          vertex(ax + (bx - ax) * t, az + (bz - az) * t, -uz, ux, 0, 0, halfPx, 1, rgb, alpha);
          if (prev >= 0) quad(prev, prev + 1, inner, inner + 1);
          prev = inner;
        }
        ax = bx; az = bz;
      }
    },
    /**
     * A filled disc (a flat tint): `rings` concentric rings of RING_SEGMENTS/2 points from the centre out, each
     * its share of the radius (and of minPx), so the fill follows the ground between centre and edge.
     */
    fillDisc(x, z, radius, minPx, hex, alpha, rings = 3) {
      const seg = RING_SEGMENTS / 2, per = seg + 1;
      if (verts + (rings + 1) * per > capacity) return;
      const rgb = _c.setStyle(hex, THREE.LinearSRGBColorSpace), base = verts;
      for (let k = 0; k <= rings; k++) {
        for (let j = 0; j <= seg; j++) {
          const a = (j / seg) * Math.PI * 2;
          vertex(x, z, Math.cos(a), Math.sin(a), (radius * k) / rings, (minPx * k) / rings, 0, 2, rgb, alpha);
        }
      }
      for (let k = 0; k < rings; k++) for (let j = 0; j < seg; j++) { const a = base + k * per + j; quad(a, a + 1, a + per, a + per + 1); }
    },
    /** A circle as a line of `radius` metres, with a point about every 3 m (the line resamples to 1.5 m, so it follows the ground at any radius). */
    circleLine(x, z, radius, halfPx, hex, alpha) {
      const n = Math.max(24, Math.ceil((Math.PI * 2 * radius) / 3)), path = [];
      for (let k = 1; k <= n; k++) path.push({ x: x + Math.cos((k / n) * Math.PI * 2) * radius, z: z + Math.sin((k / n) * Math.PI * 2) * radius });
      builder.line(x + radius, z, path, halfPx, hex, alpha);
    },
    /** A filled rectangle (a flat tint): footprint `f` grown by `grow` metres, as a grid of vertices FILL_STEP apart (mark_shapes.js). */
    fillRect(f, grow, hex, alpha) {
      const { nu, nv, points } = rectGrid(f, grow, FILL_STEP), per = nv + 1;
      if (verts + points.length > capacity) return;
      const rgb = _c.setStyle(hex, THREE.LinearSRGBColorSpace), base = verts;
      for (const p of points) vertex(p.x, p.z, 0, 0, 0, 0, 0, 2, rgb, alpha);
      for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = base + i * per + j; quad(a, a + 1, a + per, a + per + 1); }
    },
    /** The closed outline of footprint `f` grown by `grow` metres, a line along its edges (resampled like any line, so it follows the ground). */
    outlineRect(f, grow, halfPx, hex, alpha) {
      const { start, path } = rectLoop(f, grow);
      builder.line(start.x, start.z, path, halfPx, hex, alpha);
    },
    end() {
      // Upload only what was written (the buffers hold `capacity` vertices), nothing without marks.
      if (verts > 0) {
        for (const a of attrs) { a.clearUpdateRanges(); a.addUpdateRange(0, verts * 4); a.needsUpdate = true; }
        indexAttr.clearUpdateRanges();
        indexAttr.addUpdateRange(0, tris * 3);
        indexAttr.needsUpdate = true;
      }
      geometry.setDrawRange(0, tris * 3);
      mesh.visible = tris > 0;
    },
  };
  return { mesh, builder };
}

// Contact blobs: a soft dark ellipse under each tank, multiplied onto the ground.
const BLOB_VERTEX = /* glsl */ `
attribute vec4 aBlob;  // x, z, heading, darkness
attribute vec2 aSize;  // half length, half width (m)
varying vec2 vBlobQ;
varying float vBlobStrength;
void main() {
  vec2 q = position.xz;
  float c = cos(aBlob.z), s = sin(aBlob.z);
  vec2 local = q * aSize;
  vec2 wxz = aBlob.xy + vec2(local.x * c - local.y * s, local.x * s + local.y * c);
  vec3 p = vec3(wxz.x, terrainSurface(wxz), wxz.y);
  vBlobQ = q;
  vBlobStrength = aBlob.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const BLOB_FRAGMENT = /* glsl */ `
varying vec2 vBlobQ;
varying float vBlobStrength;
void main() {
  float r = length(vBlobQ);
  float a = 1.0 - smoothstep(0.35, 1.0, r);
  gl_FragColor = vec4(vec3(1.0 - vBlobStrength * a), 1.0);
}
`;

function createBlobs(terrainUniforms, capacity) {
  const plane = new THREE.PlaneGeometry(2, 2, 6, 6);
  plane.rotateX(-Math.PI / 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.getIndex());
  const blob = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
  const size = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('aBlob', blob);
  geometry.setAttribute('aSize', size);
  geometry.instanceCount = 0;
  const u = terrainUniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: { uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize, uPlace: u.uPlace, uRings: u.uRings },
    vertexShader: TERRAIN_GLSL.vertexPars + BLOB_VERTEX,
    fragmentShader: BLOB_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor, // ground * blob
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'tank contact blobs';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.matrixAutoUpdate = false;
  return { mesh, blob, size, geometry };
}

// ---------------------------------------------------------------------------
// The view

/**
 * @param {object} stage createStage's stage (addMover, shadows)
 * @param {object} level the Level (heights and bake under the tanks)
 * @param {Map<string, object|null>} models loadKitModel results by name (tankModelNames());
 *   a missing or null model is drawn as boxes; and the masks by name (loadTankMasks; missing or
 *   null: the plain paint)
 * @param {{terrain?: object}} [opts] terrain: the terrain view, whose grid uniforms drape the
 *   marks and blobs on the drawn ground (without it there are no marks or blobs)
 * @returns {{group, update(units, alpha, view?), setWrecks(wrecks), setSelection(ids), showOrder({x, z, ok}),
 *   showTarget(id), showRoutes(units), scorch(id, x, y, z, dx, dz), onHits(events), clearSoot(id), centreOf(id), lengthOf(id), animating: boolean, dispose()}}
 */

// Story 13: a unit hidden behind trees, rocks or a building shows its outline through them (a second draw of the near parts
// that passes only where something nearer already is: GreaterDepth, no depth write), tinted roughly like the occluder.
const OUTLINE_GREEN = new THREE.Color('#a8d476'), OUTLINE_STONE = new THREE.Color('#d9d3c4');
const TINTS = [null, OUTLINE_GREEN, OUTLINE_STONE]; // by occluder: nothing (no outline), trees and bushes, buildings and rocks
const OUTLINE_ALPHA = 0.55; // the rim's strength; the unit's own colour is not drawn, so a hidden unit is a light ring on a faint fill, not a ghost
function createOutlineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTint: { value: OUTLINE_GREEN.clone() }, uAlpha: { value: OUTLINE_ALPHA } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uTint; uniform float uAlpha; varying vec3 vN; varying vec3 vV;
      void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(uTint, uAlpha * (0.22 + 0.78 * smoothstep(0.3, 0.8, rim))); }`,
    transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
    stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1, // the unit's own visible pixels hold stencil 1 (markUnit): the ring never draws on the unit itself
  });
}

const OCC_CELL = 16, OCC_REACH = 60; // metres: the grid's cell, and how far towards the camera a unit looks for what hides it
const VEG = /^(pine_|bush_)/, ROCK = /^(boulder_|rock_|cliff_|massif_)/;
/**
 * What hides a unit from the camera: the props of the level (trees and bushes, by canopy circle and height; boulders, rocks and
 * cliffs) in a grid, and the buildings (the bases, `buildings()` = the structures, ruins low) as oriented boxes.
 * between(...) walks the line from the unit to the camera and returns 1 for the first tree or bush, 2 for a building or rock, 0 for nothing.
 */
function createOccluders(level, buildings) {
  const grid = new Map();
  for (const p of level.props ?? []) {
    const veg = VEG.test(p.kind), rock = !veg && ROCK.test(p.kind);
    if (!veg && !rock) continue;
    const pine = p.kind.startsWith('pine_'), sc = p.scale ?? 1;
    const e = { x: p.x, z: p.z, r: veg ? (pine ? 2.2 : 1.1) * sc : Math.max(1.2, 2 * (p.radius ?? 0.6)) * sc, y0: p.y + (pine ? 2.5 * sc : 0), y1: p.y + (veg ? (pine ? 11 : 1.8) * sc : 2.5 * sc), type: veg ? 1 : 2 };
    const key = Math.floor(p.x / OCC_CELL) * 100003 + Math.floor(p.z / OCC_CELL);
    (grid.get(key) ?? grid.set(key, []).get(key)).push(e);
  }
  const inBox = (b, x, z) => baseDistance(b, x, z) === 0;
  return {
    between(x, y, z, cx, cy, cz) {
      let dx = cx - x, dy = cy - y, dz = cz - z;
      const len = Math.hypot(dx, dy, dz) || 1, reach = Math.min(len, OCC_REACH), k = reach / len;
      dx *= k; dy *= k; dz *= k;
      const steps = Math.ceil(reach / 1.5), list = buildings();
      for (let i = 1; i <= steps; i++) {
        const f = i / steps, px = x + dx * f, py = y + dy * f, pz = z + dz * f;
        for (const b of level.baseSites ?? []) if (inBox(b, px, pz) && py < baseGroundRange(level, b)[1] + 5.2) return 2;
        for (const b of list) if (inBox(b, px, pz) && py < baseGroundRange(level, b)[1] + (b.ruin ? 1.5 : b.height ?? 3)) return 2;
        const cx0 = Math.floor(px / OCC_CELL), cz0 = Math.floor(pz / OCC_CELL);
        for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) {
          const cell = grid.get((cx0 + a) * 100003 + cz0 + c);
          if (cell) for (const e of cell) if ((e.x - px) ** 2 + (e.z - pz) ** 2 < e.r * e.r && py > e.y0 && py < e.y1) return e.type;
        }
      }
      return 0;
    },
  };
}

/** +1 or -1 from bit `k` of a hash of the wreck's id: which way its lying tilt leans. */
function wreckSign(id, k) { return (Math.imul(id | 0, 2654435761 | 0) >>> k) & 1 ? 1 : -1; }

export function createTankView(stage, level, models, opts = {}) {
  const group = new THREE.Group();
  group.name = 'tanks';
  const shared = lightUniforms(level);
  setCamoTones(levelCamoTones(level, GROUND_COLORS)); // Task 12b: this level's camo tones, for every material
  const shadows = stage.shadows !== 'off';
  const outline = opts.outline ?? shadows;
  let hasCam = false, frameNo = 0;
  const camPos = new THREE.Vector3();
  const occluders = outline ? createOccluders(level, opts.buildings ?? (() => [])) : null;
  /** 1 trees / bushes, 2 buildings / rocks: what stands between the camera and the point (x, y, z), 0 for nothing. */
  const occluderOf = (x, y, z) => occluders.between(x, y, z, camPos.x, camPos.y, camPos.z); // the outline of a hidden unit costs one more draw per part: off with the shadows (the low-end switch)
  // A unit driving out of its base's bay stands on the building's floor (the highest ground under it, as base_view.js places it).
  const floors = (level.baseSites ?? []).map((b) => ({ b, y: baseGroundRange(level, b)[1] }));
  const heightAt = (x, z) => {
    for (const f of floors) if (baseDistance(f.b, x, z) === 0) return f.y;
    return sampleHeight(level, x, z);
  };

  // Per kind: near and far parts (models or boxes) and the hull size.
  const kits = new Map();
  for (const kind of KINDS) {
    const name = `tank_${kind}`;
    const own = POD_KINDS.has(kind); // the gun pitches on its own: the crane jib, the Scorpion's pod
    let near = tankParts(models?.get(name), own), far = tankParts(models?.get(`${name}_far`), own);
    let mask = models?.get(`${name}_mask`) ?? null; // loadTankMasks, in the same map
    if (!near || !far) {
      console.warn(`tanks: model ${!near ? name : `${name}_far`} is not available; ${name} tanks are drawn as boxes`);
      near = far = tankParts(placeholderModel(kind), own);
      mask = null; // the boxes have no UVs
    }
    kits.set(kind, { near, far, size: hullSize(near, kind), mask });
  }
  const digits = models?.get('tank_digits') ?? null; // loadTankDigits, in the same map (one for all)
  const emblems = models?.get('tank_emblems') ?? null; // loadTankEmblems, likewise
  for (const kind of SCRAP_KINDS) {
    const parts = scrapParts(models?.get(`scrap_${kind}`), kind);
    kits.set(kind, { near: parts, far: parts, size: hullSize(parts, kind), scrap: true });
  }

  const marks = opts.terrain ? createGroundMarks(opts.terrain.uniforms) : null;
  if (marks) group.add(marks.mesh);
  const blobs = opts.terrain ? createBlobs(opts.terrain.uniforms, 64) : null;
  if (blobs) group.add(blobs.mesh);

  let warmRoot = null; // prewarmRoot
  let lodDistance = LOD_DISTANCE; // the near-to-far switch (setLodDistance; props_layout.js tankLodDistanceFor)
  const tanks = new Map(); // id -> tank object (below)
  const wrecks = new Map(); // id -> the same kind of object, burnt, posed once (setWrecks)
  const towed = new Map(); // wreck id -> a burnt wreck mesh hanging behind a salvage tank (update), reposed every frame
  const both = [tanks, wrecks, towed];
  const towSeen = new Set(), _seen = new Set();
  let selection = new Set();
  const routes = []; // {id, path, dest}, reused from frame to frame (showRoutes)
  let routeCount = 0;
  const attacks = []; // {id, target, sight} of the selected tanks with an attack order (showRoutes)
  let attackCount = 0;
  const fires = []; // {id, x, z, r} of the selected Scorpions with a pending fire order (story 01: the point and its scatter disc)
  let aimRings = []; // story 01: [{x, z, r}] the min-range rings of the Scorpions being aimed (ui/aim.js aimRings)
  let fireCount = 0;
  const orders = []; // {x, z, ok, t0} at a point, or {target: id, t0} on a tank

  /** A tank's meshes: an LOD with the near and the far hierarchy, sharing one material; `burnt` a wreck's. */
  function buildTank(unit, burnt = false) {
    const kit = kits.get(unit.kind) ?? kits.get('light');
    const material = createTankMaterial(shared, unit.side, kit.mask ?? null, digits, { kind: kit.scrap ? null : unit.kind, emblems });
    if (kit.mask && digits) material.userData.own.uNumber.value = plateNumber(unit, burnt); // Task 9: wrecks none
    if (burnt) material.userData.own.uLogoOn.value = 0; // #111: a wreck shows no logo
    if (outline && !burnt) Object.assign(material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }); // markUnit: a visible pixel of a live unit
    if (burnt) material.userData.own.uChar.value = kit.scrap ? SCRAP_CHAR : 1;
    const lod = new THREE.LOD();
    lod.name = `${burnt ? 'wreck' : 'tank'} ${unit.id}`;
    const pivots = [];
    const meshes = [];
    const jibs = [], hooks = [], pods = [], legs = [];
    let silhouette = null;
    const sils = [];
    for (const [parts, distance] of [[kit.near, 0], [kit.far, lodDistance]]) {
      const hull = new THREE.Mesh(parts.hull, material);
      const parts3 = [hull];
      let top = null; // scrap has no turret
      if (parts.top) {
        top = new THREE.Mesh(parts.top, material); // turret and gun, turning about the turret node
        top.position.copy(parts.turretAt);
        hull.add(top);
        parts3.push(top);
      }
      if (parts.jib && unit.kind === 'artillery') { // the Scorpion's launcher pod, pitching about its rear end (story 01)
        const pod = new THREE.Mesh(parts.jib, material);
        pod.position.copy(parts.gunAt);
        top.add(pod);
        pods.push(pod); parts3.push(pod);
      } else if (parts.jib) {
        const jib = new THREE.Mesh(parts.jib, material); // the crane jib, pitching about the mantlet
        jib.position.copy(parts.gunAt);
        top.add(jib);
        const hook = new THREE.Object3D();
        hook.position.set(HOOK.fwd, HOOK.up, 0);
        jib.add(hook);
        jibs.push(jib); hooks.push(hook); parts3.push(jib);
      }
      for (const l of parts.legs ?? []) { // its stabiliser legs, turning about the hull's length axis at their hinges
        const leg = new THREE.Mesh(l.geometry, material);
        leg.position.copy(l.at);
        leg.userData.out = l.at.z < 0 ? -1 : 1; // the foot swings away from the hull (glTF z is minus Blender's y)
        hull.add(leg);
        legs.push(leg); parts3.push(leg);
      }
      for (const m of parts3) { m.castShadow = false; m.receiveShadow = true; meshes.push(m); }
      if (outline && !burnt) { // on both levels: a far tank behind trees keeps its outline (#117: the far switch is near on a phone)
        hull.onBeforeRender = (r, sc, camera) => { camPos.copy(camera.position); hasCam = true; }; // the camera for occluderOf (the outline meshes themselves are hidden until needed)
        silhouette ??= createOutlineMaterial();
        for (const m of parts3) { // the unit's own parts again, drawn only where something nearer is in front (and not over its own visible pixels)
          const o = new THREE.Mesh(m.geometry, silhouette);
          o.renderOrder = 8;
          o.visible = false; // until something is found in front of the unit (update)
          sils.push(o);
          m.add(o);
        }
      }
      if (top) pivots.push(top);
      lod.addLevel(hull, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    group.add(lod);
    return {
      id: unit.id, side: unit.side, kind: unit.kind, silhouette, sils: sils.length ? sils : null, lod, pivots, jibs, pods, legs, hook: hooks[0] ?? null, cable: null, meshes, material, size: kit.size,
      radius: kit.scrap || RULES[unit.kind] ? bodyRadiusOf(unit.kind) : 3, scrap: !!kit.scrap, drawn: new THREE.Vector3(), heading: 0, sootN: 0,
      removeMover: null,
    };
  }

  function disposeTank(t) {
    setMover(t, false);
    if (t.cable) group.remove(t.cable); // the geometry and material are shared
    group.remove(t.lod);
    t.material.dispose();
    t.silhouette?.dispose();
  }

  function setMover(t, on) {
    if (on === !!t.removeMover) return;
    if (on) {
      for (const m of t.meshes) m.castShadow = shadows;
      t.removeMover = stage.addMover(t.lod);
    } else {
      // Off before the removal: a mesh that casts without being a mover would be drawn into
      // the cached sun map.
      for (const m of t.meshes) m.castShadow = false;
      t.removeMover();
      t.removeMover = null;
    }
  }

  const _hook = new THREE.Vector3(), _hitch = new THREE.Vector3(), _hl = new THREE.Vector3(), _hr = new THREE.Vector3();
  // Scratch for the frame loop (update, poseWreck): the tank's pose, the tow's pose, the wreck record handed to poseWreck, the wreck's input and pose. No objects are allocated per frame; only V8's boxing of doubles remains.
  const _pose = {}, _bk = {}, _bw = {}, _tp = {}, _tw = { id: 0, side: 0, kind: '', x: 0, z: 0, heading: 0, turret: 0 }, _wu = { x: 0, z: 0, heading: 0, turret: 0 }, _wp = {};
  const _q = new THREE.Quaternion(), _qy = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _n = new THREE.Vector3();

  /**
   * Draws `units` ({id, side, kind, x, z, heading, turret, hp, mud, prev*}) at `alpha`
   * between their previous and current step. Units with hp <= 0 are not drawn. `view`
   * {x, z, radius}: the camera focus and view radius; only tanks within it cast shadows
   * (all of them without it).
   */
  function update(units, alpha, view = null) {
    frameNo++;
    const seen = _seen; // reused
    seen.clear();
    for (const u of units) {
      if (!(u.hp > 0)) continue;
      seen.add(u.id);
      let t = tanks.get(u.id);
      if (t && (t.side !== u.side || t.kind !== u.kind)) { disposeTank(t); t = null; }
      if (!t) { t = buildTank(u); tanks.set(u.id, t); }
      const pose = tankPose(u, alpha, heightAt, t.size, _pose);
      t.lod.position.set(pose.x, pose.y, pose.z);
      _q.setFromUnitVectors(_up, _n.set(pose.normal.x, pose.normal.y, pose.normal.z));
      _qy.setFromAxisAngle(_up, -pose.heading); // the sim's heading is atan2(dz, dx), the model's front +X
      t.lod.quaternion.copy(_q).multiply(_qy);
      t.lod.updateMatrixWorld(true);
      for (const p of t.pivots) p.rotation.y = -(pose.turret - pose.heading);
      const tp = towedPose(u, alpha, _tp);
      // How far the crane has swung round to its load (1: pointing at it). Just after a pick-up it
      // is still turning (turretRate), so the jib lowers and the cable shows only as it comes round.
      const lifting = tp !== null && tp.lift < 1;
      const align = tp ? (lifting ? Math.min(1, tp.lift / LIFT_LAG) : Math.max(0, Math.cos(pose.turret - Math.atan2(tp.z - pose.z, tp.x - pose.x)))) : 0;
      t.lod.visible = !(u.exit && (u.exit.hid & 1));
      if (t.pods.length || t.legs.length) poseArtillery(t, unfoldOf(u)); // the Scorpion unfolds (story 01)
      if (t.jibs.length) { // the crane: the jib hangs down over the load while towing
        for (const j of t.jibs) j.rotation.z = -TOW_JIB * align;
        if (tp) t.lod.updateMatrixWorld(true);
      }
      t.drawn.set(pose.x, pose.y, pose.z);
      t.heading = pose.heading;
      if (t.sils && hasCam && ((frameNo + t.id) & 3) === 0) { // what is in front of it, a few times a second: the outline is drawn only behind a tree, bush, rock or building
        const inBay = !!u.exit || floors.some((f) => baseDistance(f.b, pose.x, pose.z) === 0);
        const occ = inBay ? 0 : occluderOf(pose.x, pose.y + 1.5, pose.z);
        if (occ) t.silhouette.uniforms.uTint.value.copy(TINTS[occ]);
        for (const o of t.sils) o.visible = occ > 0;
      }
      if (t.sootN && u.hp >= (RULES[u.kind]?.hp ?? Infinity)) clearSoot(t.id); // repaired (src/sim/repair.js): hp back at max clears the soot
      const b = bakeAt(level, pose.x, pose.z, _bk);
      t.material.userData.own.uBake.value.set(pose.y, b.clear, b.sun, b.sky);
      t.material.userData.own.uMud.value.y = MUD_DARK * Math.min(1, Math.max(0, u.mud ?? 0));
      t.material.userData.own.uFade.value = fadeOf ? fadeOf(u.id) : 1;
      t.material.userData.own.uMemory.value = u.memory ? 1 : 0;
      t.sky = b.sky;
      if (tp) {
        const w = _tw; // reused; buildTank and poseWreck keep nothing of it
        w.id = u.tow.id; w.side = u.tow.side; w.kind = u.tow.kind; w.x = tp.x; w.z = tp.z; w.heading = tp.heading; w.turret = tp.turret;
        if (t.hook) { // the load hangs from the hook: it follows the crane's slew (the sim's pose is for a crane straight behind), eased in as the lift starts
          t.lod.updateMatrixWorld(true);
          t.hook.getWorldPosition(_hook);
          t.lod.worldToLocal(_hl.copy(_hook));
          const top = t.pivots[0].position, reach = Math.hypot(_hl.x - top.x, _hl.z - top.z);
          t.lod.localToWorld(_hr.set(top.x - reach, _hl.y, top.z));
          const k = lifting ? tp.lift : 1;
          w.x += (_hook.x - _hr.x) * k; w.z += (_hook.z - _hr.z) * k;
        }
        const blend = lifting ? Math.min(1, tp.lift / (1 - LIFT_LAG)) : 1, rise = lifting ? LIFT_RISE * Math.sin(Math.PI * tp.lift) : 0;
        towSeen.add(w.id);
        let tw = towed.get(w.id);
        if (tw && (tw.side !== w.side || tw.kind !== w.kind)) { disposeTank(tw); towed.delete(w.id); tw = null; }
        if (tw) poseWreck(tw, w, TOW_LIFT, blend, rise); else { tw = buildWreck(w, TOW_LIFT, blend, rise); towed.set(w.id, tw); }
        tw.lod.visible = !(u.exit && (u.exit.hid & 2));
        if (t.hook && tw.lod.visible && !(u.exit && (u.exit.hid & 1)) && (lifting ? tp.lift > 0 : align > CABLE_ALIGN)) drawCable(t, tw);
        else if (tw.cable) tw.cable.visible = false;
      }
    }
    if (towed.size !== towSeen.size) for (const [id, t] of towed) if (!towSeen.has(id)) { disposeTank(t); towed.delete(id); } // (every seen id is in towed: equal sizes, nothing to drop; no iterator per frame)
    towSeen.clear();
    if (tanks.size !== seen.size) for (const [id, t] of tanks) if (!seen.has(id)) { disposeTank(t); tanks.delete(id); }
    for (const id of selection) if (!tanks.has(id)) selection.delete(id);
    lastView = view;
    updateMovers();
    drawGround();
  }

  const _art = {};
  /** The Scorpion's legs and pod for `unfold` 0..1 (artillery_pose.js); a wreck keeps 0: pod down, legs folded. */
  function poseArtillery(t, unfold) {
    const p = artilleryPose(unfold, _art);
    for (const pod of t.pods) pod.rotation.z = p.pitch;
    for (const leg of t.legs) leg.rotation.x = leg.userData.out * LEG_SWING * p.legs;
  }

  // ---- Soot marks (t36)
  const _sv = new THREE.Vector3(), _sd = new THREE.Vector3(), _sc = new THREE.Vector3();
  /**
   * A shell hit tank `id` at world (x, y, z) travelling along (dx, dz) (the 'hit' event): a soot
   * mark where it struck the hull's side facing the shooter, or the turret's (two in five), in
   * the part's own frame. The seventh mark replaces the oldest.
   */
  function scorch(id, x, y, z, dx, dz, rand = Math.random) {
    const t = tanks.get(id);
    if (!t || !(dx || dz)) return;
    t.lod.updateMatrixWorld(true);
    const hull = t.meshes[0], top = t.pivots[0];
    const onTop = rand() < 0.4;
    const part = onTop ? top : hull;
    // Direction of travel and the centre in the part's frame (the shell is aimed at the hull's centre).
    const d = part.worldToLocal(_sv.set(x + dx, y, z + dz)).sub(part.worldToLocal(_sd.set(x, y, z)));
    const dl = Math.hypot(d.x, d.z) || 1;
    d.x /= dl; d.z /= dl;
    // Out to the surface against the travel: the hull a box of the model's size, the turret a round.
    const k = onTop ? t.size.width * 0.32 : Math.min(t.size.length / 2 / (Math.abs(d.x) || 1e-3), t.size.width / 2 / (Math.abs(d.z) || 1e-3));
    const c = part.worldToLocal(_sc.set(x, y, z));
    const slot = t.material.userData.own.uSoot.value[t.sootN % SOOT_MAX];
    const r = SOOT_RADIUS[0] + (SOOT_RADIUS[1] - SOOT_RADIUS[0]) * rand();
    // 0.8 of the way out: the mark spreads over the roof edge and the side
    slot.set(c.x - d.x * k * 0.8, onTop ? 0.6 + 0.3 * rand() : c.y + 0.1 + 0.5 * rand(), c.z - d.z * k * 0.8, onTop ? -r : r);
    t.sootN++;
  }
  /** The 'hit' events of `events` that struck a live tank leave their soot marks. */
  function onHits(events) {
    for (let k = 0; k < events.length; k++) {
      const e = events[k];
      if (e.type === 'hit' && e.damage > 0 && e.id > 0) scorch(e.id, e.x, e.y, e.z, e.dx, e.dz);
    }
  }
  /** Cleans tank `id` of soot (it was repaired). */
  function clearSoot(id) {
    const t = tanks.get(id);
    if (!t) return;
    for (const v of t.material.userData.own.uSoot.value) v.w = 0;
    t.sootN = 0;
  }

  let lastView = null;
  let fadeOf = null; // id -> alpha 0..1 of an enemy fading in or out of vision (fog of war; unit_fade.js)
  /**
   * Movers: the tanks and wrecks in view, else the one nearest to it (the map stays on: at
   * least one mover always, so the lit materials are never recompiled by the map switching).
   */
  function updateMovers() {
    const view = lastView;
    if (!shadows || (!tanks.size && !wrecks.size)) return;
    let nearest = null, nearestD = Infinity, any = false;
    for (const map of both) for (const t of map.values()) {
      const d = view ? Math.hypot(t.drawn.x - view.x, t.drawn.z - view.z) : 0;
      const inView = !view || !Number.isFinite(view.radius) || d <= view.radius + t.radius + MOVER_MARGIN;
      if (inView) any = true;
      if (d < nearestD) { nearest = t; nearestD = d; }
      t.inView = inView;
    }
    for (const map of both) for (const t of map.values()) setMover(t, t.inView || (!any && t === nearest));
  }

  const _qt = new THREE.Quaternion(), _e = new THREE.Euler();
  /**
   * A wreck {id, side, kind, x, z, heading, turret}: the tank's model burnt out, sunk a little
   * into the ground and tilted (either way by its id), the turret at its last angle and
   * knocked askew. Posed again only when a salvage tank shoves it (setWrecks).
   */
  function buildWreck(w, lift, blend, rise) {
    const t = buildTank(w, true);
    t.wreck = true;
    poseWreck(t, w, lift, blend, rise);
    t.wx = w.x; t.wz = w.z;
    return t;
  }

  const CABLE_ALIGN = 0.9; // the cable shows once the crane points within about 25 degrees of its load
  let cableGeo = null, cableMat = null;
  /** The cable from the tank's hook to the front of the wreck `tw` in its tow (one shared mesh pair, reused vectors). */
  function drawCable(t, tw) {
    if (!tw.cable) {
      cableGeo ??= new THREE.CylinderGeometry(CABLE.radius, CABLE.radius, 1, 4).translate(0, 0.5, 0);
      cableMat ??= new THREE.MeshBasicMaterial({ color: CABLE.colour });
      tw.cable = new THREE.Mesh(cableGeo, cableMat);
      tw.cable.frustumCulled = false; // its bounds are the unit cylinder at the origin
      group.add(tw.cable);
    }
    t.hook.getWorldPosition(_hook);
    tw.lod.localToWorld(_hitch.set(tw.size.length / 2, 0.9, 0)); // the wreck's front, on its hull
    _n.subVectors(_hitch, _hook);
    const len = _n.length() || 1e-6;
    tw.cable.position.copy(_hook);
    tw.cable.quaternion.setFromUnitVectors(_up, _n.divideScalar(len));
    tw.cable.scale.set(1, len, 1);
    tw.cable.visible = true;
    tw.cable.updateMatrixWorld();
  }

  /** (Re)poses a wreck mesh at `w` (once for a wreck on the ground, every frame for one in tow). */
  function poseWreck(t, w, lift, blend = 1, rise = 0) {
    _wu.x = w.x; _wu.z = w.z; _wu.heading = w.heading ?? 0; _wu.turret = w.turret ?? w.heading ?? 0;
    const pose = tankPose(_wu, 1, heightAt, t.size, _wp);
    const sink = t.scrap ? SCRAP_SINK : WRECK.sink;
    t.lod.position.set(pose.x, pose.y - sink + rise, pose.z);
    _q.setFromUnitVectors(_up, _n.set(pose.normal.x, pose.normal.y, pose.normal.z));
    _qy.setFromAxisAngle(_up, -pose.heading);
    const lr = wreckSign(w.id, 3) * WRECK.roll, lp = wreckSign(w.id, 7) * WRECK.pitch; // lying tilt; in tow: front up, blended in while it is lifted
    _qt.setFromEuler(lift ? _e.set(lr * (1 - blend), 0, lp + (lift - lp) * blend) : _e.set(lr, 0, lp));
    t.lod.quaternion.copy(_q).multiply(_qy).multiply(_qt);
    for (const p of t.pivots) { p.rotation.set(wreckSign(w.id, 11) * WRECK.turretTilt, -(pose.turret - pose.heading), -0.03); }
    t.lod.updateMatrixWorld(true);
    t.drawn.set(pose.x, pose.y, pose.z);
    t.heading = pose.heading;
    const b = bakeAt(level, pose.x, pose.z, _bw);
    t.material.userData.own.uBake.value.set(pose.y - sink, b.clear, b.sun, b.sky);
    t.material.userData.own.uMud.value.y = MUD_DARK * 0.4;
    t.sky = b.sky;
  }

  /**
   * The wrecks to draw (match.wrecks or a snapshot's: {id, side, kind, x, z, heading,
   * turret}): a new id gets its wreck, an id no longer listed loses it (a new match).
   */
  function setWrecks(list) {
    // The usual frame: the same wrecks as before (checked without allocating).
    if (list.length === wrecks.size) {
      let same = true, shoved = false;
      for (let i = 0; i < list.length && same; i++) {
        const t = wrecks.get(list[i].id);
        same = !!t;
        if (t && (t.wx !== list[i].x || t.wz !== list[i].z)) { poseWreck(t, list[i]); t.wx = list[i].x; t.wz = list[i].z; shoved = true; }
      }
      if (same) { if (shoved) { updateMovers(); drawGround(); } return; }
    }
    let changed = false;
    const seen = new Set();
    for (const w of list) {
      seen.add(w.id);
      if (!wrecks.has(w.id)) { wrecks.set(w.id, buildWreck(w)); changed = true; }
    }
    for (const [id, t] of wrecks) if (!seen.has(id)) { disposeTank(t); wrecks.delete(id); changed = true; }
    if (changed) { updateMovers(); drawGround(); }
  }

  function drawGround() {
    if (blobs) {
      let i = 0;
      for (const map of both) for (const t of map.values()) {
        if (i >= 64) break;
        blobs.blob.setXYZW(i, t.drawn.x, t.drawn.z, t.heading, (t.wreck ? WRECK.blob : BLOB.strength) * (0.7 + 0.3 * (t.sky ?? 1)));
        blobs.size.setXY(i, (t.size.length / 2) * BLOB.scale, (t.size.width / 2) * BLOB.scale);
        i++;
      }
      blobs.geometry.instanceCount = i;
      blobs.blob.needsUpdate = true;
      blobs.size.needsUpdate = true;
      blobs.mesh.visible = i > 0;
    }
    // Expire the order rings first, with or without marks, so `animating` always ends.
    const now = performance.now() / 1000;
    for (let i = orders.length - 1; i >= 0; i--) {
      const o = orders[i];
      if ((now - o.t0) / orderSpec(o).seconds >= 1 || (o.target !== undefined && !tanks.has(o.target))) orders.splice(i, 1);
    }
    if (!marks) return;
    const m = marks.builder;
    m.begin();
    for (let i = 0; i < routeCount; i++) {
      const r = routes[i], t = tanks.get(r.id);
      if (!t || !selection.has(r.id)) continue;
      m.line(t.drawn.x, t.drawn.z, smoothRoute(t.drawn.x, t.drawn.z, r.path, ROUTE.cut), ROUTE.halfPx, MARK, ROUTE.alpha); // #123: bends drawn as curves
      if (r.dest) m.ring(r.dest.x, r.dest.z, DEST_RING.radius, DEST_RING.minPx, DEST_RING.halfPx, MARK, DEST_RING.alpha);
    }
    for (const id of selection) {
      const t = tanks.get(id);
      if (!t) continue;
      m.fillDisc(t.drawn.x, t.drawn.z, t.radius + SELECT_RING.margin, SELECT_RING.minPx, MARK, SELECT_RING.fill);
      m.ring(t.drawn.x, t.drawn.z, t.radius + SELECT_RING.margin, SELECT_RING.minPx, SELECT_RING.halfPx, MARK, SELECT_RING.alpha);
    }
    for (let i = 0; i < attackCount; i++) {
      const a = attacks[i], t = tanks.get(a.target);
      if (!t || !selection.has(a.id)) continue;
      const r = t.radius + ATTACK_RING.margin;
      if (a.sight !== false) m.ring(t.drawn.x, t.drawn.z, r, ATTACK_RING.minPx, ATTACK_RING.halfPx, TARGET, ATTACK_RING.alpha);
      else {
        const step = (Math.PI * 2) / ATTACK_RING.dashes;
        for (let k = 0; k < ATTACK_RING.dashes; k++) m.arc(t.drawn.x, t.drawn.z, r, ATTACK_RING.minPx, ATTACK_RING.halfPx, TARGET, ATTACK_RING.alpha, k * step, (k + 1 - ATTACK_RING.gap) * step);
      }
    }
    for (const a of aimRings) { // story 01: no fire point inside: a dashed red ring at minRange round each Scorpion being aimed
      const step = (Math.PI * 2) / AIM_RING.dashes;
      for (let k = 0; k < AIM_RING.dashes; k++) m.arc(a.x, a.z, a.r, AIM_RING.minPx, AIM_RING.halfPx, REFUSED, AIM_RING.alpha, k * step, (k + 1 - AIM_RING.gap) * step);
    }
    for (let i = 0; i < fireCount; i++) {
      const f = fires[i];
      if (!selection.has(f.id)) continue;
      const step = (Math.PI * 2) / ATTACK_RING.dashes;
      for (let k = 0; k < ATTACK_RING.dashes; k++) m.arc(f.x, f.z, f.r, ATTACK_RING.minPx, ATTACK_RING.halfPx, TARGET, ATTACK_RING.alpha, k * step, (k + 1 - ATTACK_RING.gap) * step);
    }
    for (const o of orders) {
      const spec = orderSpec(o);
      const k = (now - o.t0) / spec.seconds;
      if (o.target !== undefined) {
        // On the enemy tank, following it: one pulse, then gone.
        const t = tanks.get(o.target);
        m.ring(t.drawn.x, t.drawn.z, t.radius + spec.margin, spec.minPx, spec.halfPx, TARGET, (1 - k) * (0.6 + 0.4 * Math.cos(k * Math.PI * 2)));
      } else if (o.ok) {
        const e = 1 - (1 - k) * (1 - k); // eases out
        m.ring(o.x, o.z, spec.from + (spec.to - spec.from) * e, spec.minPx[0] + (spec.minPx[1] - spec.minPx[0]) * e, spec.halfPx, MARK, 0.9 * (1 - k));
      } else {
        // Two short pulses, then gone.
        const pulse = 0.55 + 0.45 * Math.cos(k * Math.PI * 4);
        m.ring(o.x, o.z, spec.radius, spec.minPx, spec.halfPx, REFUSED, (1 - k * k) * pulse);
      }
    }
    m.end();
  }

  /** The look of an order ring: a target ring on a tank, a confirmed or a refused order. */
  function orderSpec(o) {
    return o.target !== undefined ? TARGET_RING : o.ok ? ORDER_RING : REFUSED_RING;
  }

  return {
    group,
    update,
    setWrecks,
    /** The fog's fade source: fn(id) -> alpha 0..1, or null (every tank fully shown). */
    setFade(fn) { fadeOf = fn; },
    /**
     * The near-to-far switch in metres (#117: by size on screen, props_layout.js tankLodDistanceFor; main.js sets it at
     * every resize), for every tank and wreck now and later. Debug: 0 far models only, Infinity near models only.
     */
    setLodDistance(d) {
      lodDistance = d;
      for (const map of both) for (const t of map.values()) if (t.lod.levels[1]) t.lod.levels[1].distance = d;
    },
    get lodDistance() { return lodDistance; },
    /**
     * Stand-ins for prewarm.js (#117): a live tank of every kind for both sides and a wreck, with the outline, made
     * once and kept out of the scene (and never disposed, so their programs stay), so a page that starts without
     * tanks (the sandbox, the online start screen) has their programs compiled before the first one appears.
     */
    prewarmRoot() {
      if (warmRoot) return warmRoot;
      warmRoot = new THREE.Group();
      let id = -1;
      for (const kind of KINDS) {
        for (const [side, burnt] of [[0, false], [1, false], [0, true]]) {
          const t = buildTank({ id: id--, side, kind, serial: 1 }, burnt);
          group.remove(t.lod);
          warmRoot.add(t.lod);
          for (const o of t.sils ?? []) o.visible = true;
        }
      }
      return warmRoot;
    },
    /** The selected tank ids (selection rings; their routes show). */
    setSelection(ids) {
      selection = new Set(ids);
      drawGround();
    },
    /** Story 01: the min-range rings while aiming ([{x, z, r}], ui/aim.js aimRings; [] none). Redraws only when they change. */
    setAimRings(rings) {
      const same = rings.length === aimRings.length && rings.every((a, i) => a.x === aimRings[i].x && a.z === aimRings[i].z && a.r === aimRings[i].r);
      if (same) return;
      aimRings = rings.map((a) => ({ ...a }));
      drawGround();
    },
    /** Feedback at a tapped point: a quick pale ring (ok) or a short red one (refused). */
    showOrder({ x, z, ok }) {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return;
      orders.push({ x, z, ok: !!ok, t0: performance.now() / 1000 });
      drawGround();
    },
    /**
     * The routes to draw for the next update: units with `path` ([{x, z}], the points still to
     * drive) and `dest`; one with no path (arrived, or gave up: 'halted') shows none. Only
     * selected tanks show their route and destination ring. A unit with a `target` also puts
     * the attack ring on that tank, dashed while its `sight` is false. A Scorpion with a pending `fire` ({x, z}, story 01)
     * puts a dashed amber ring on that point, as wide as its scatter there (artillery.js spreadAt).
     */
    showRoutes(units) {
      routeCount = 0; attackCount = 0; fireCount = 0;
      for (const u of units) {
        if (u.fire) { // a Scorpion's pending fire order: a dashed amber ring as wide as its scatter there
          const f = fires[fireCount] ?? (fires[fireCount] = { id: 0, x: 0, z: 0, r: 0 });
          f.id = u.id; f.x = u.fire.x; f.z = u.fire.z; f.r = spreadAt(Math.hypot(u.fire.x - u.x, u.fire.z - u.z));
          fireCount++;
        }
        if (u.target !== null && u.target !== undefined) {
          const a = attacks[attackCount] ?? (attacks[attackCount] = { id: 0, target: 0, sight: null });
          a.id = u.id; a.target = u.target; a.sight = u.sight ?? null;
          attackCount++;
        }
        if (!u.path || !u.path.length) continue;
        const r = routes[routeCount] ?? (routes[routeCount] = { id: 0, path: null, dest: null });
        r.id = u.id; r.path = u.path; r.dest = u.dest ?? u.path[u.path.length - 1];
        routeCount++;
      }
    },
    /** Feedback for an accepted attack order: a short amber ring on tank `id`, following it. */
    showTarget(id) {
      if (!tanks.has(id)) return;
      orders.push({ target: id, t0: performance.now() / 1000 });
      drawGround();
    },
    /** Tank `id`'s hull length in metres (its size on screen for the hit test), or 0. */
    lengthOf(id) {
      return tanks.get(id)?.size.length ?? 0;
    },
    /** Where tank `id` is drawn (its hull's foot), or null. */
    centreOf(id) {
      const t = tanks.get(id);
      return t ? t.drawn : null;
    },
    /** True while a mark animates (the page keeps drawing). */
    get animating() { return orders.length > 0; },
    scorch, onHits, clearSoot,
    dispose() {
      for (const t of tanks.values()) disposeTank(t);
      tanks.clear();
      for (const t of wrecks.values()) disposeTank(t);
      wrecks.clear();
      for (const t of towed.values()) disposeTank(t);
      towed.clear();
      cableGeo?.dispose(); cableMat?.dispose();
      for (const o of [marks?.mesh, blobs?.mesh]) if (o) { o.geometry.dispose(); o.material.dispose(); group.remove(o); }
    },
  };
}
