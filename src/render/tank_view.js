// The tanks on the island, their wrecks, and the marks the player's orders leave on the
// ground: selection rings, route lines, destination rings and the ring at a tapped point.
//
// Models (tools/blender/kit/tanks.py): both sides drive units/<id>/<id>_lod1 (light, heavy, salvage),
// each a near and a _far GLB with the nodes hull > turret > gun (the muzzle empty is not kept by
// loadKitModel; shells will need it). The gun does not move on its own yet, so it is merged into
// the turret's geometry. Tanks are drawn instanced (issue #131, "Pools" in createTankView): one InstancedMesh per kind,
// side, look (live or wreck), LOD level and part, so the draw calls do not grow with the number of tanks. Each tank
// shows the near model within LOD_DISTANCE (300 m, the props' distance) of the camera and the far model beyond (three's
// LOD rule, tank_instances.js lodLevel); their boxes match (tanks_kit.test.js), so the switch does
// not jump. The switch can be set (setLodDistance, #117: main.js sets props_layout.js tankLodDistanceFor, 300 m
// unless ?tanklod=screen); the hidden-unit outline (story 13) is on every level. A kind with an lod3 (model_files.js LOD3, #238)
// has three: lod1 near, lod2 medium, lod3 far, switching at setLod3Distances (props_layout.js lod3DistancesFor, by size on screen), each
// switch with its own 5 % band (tank_instances.js lodLevels); kinds without one are as before. A model that cannot be loaded warns once and its tanks are drawn as boxes (hull,
// tracks, turret, gun) in the same neutral paint and parts, so they take the side colours too.
//
// Paint (src/ui/sides.js paintOf, issue #111): a unit's paint belongs to its kind, not its side. The models carry
// a neutral paint, marked by _part (tanks.py: 0 hull, 2 turret, 3 gun), which the shader multiplies by the kind's
// paint (the CAMO_KINDS: the side's camo scheme; the Mule olive, the Hare galvanised steel; the buildings a neutral
// olive concrete); _part 4 (stowage, racks) by FITTINGS (canvas khaki, every side), _part 6 (the Hare's pennant, the
// base's flag) by the side's logo colour (SIDES accent).
// Tracks, tyres and metal (_part 1 and 5) keep their own colours. The base (base_view.js) and the structures use
// this material too (kind null: the building paint).
// Mask (tools/blender/kit/paint_mask.py, assets/models/units/<id>/<id>_lod1_mask.png, TEXCOORD_0): on the
// painted parts R picks the tone (0 the paint, 128 the second, 255 the third tone), G darkens or
// lightens the markings (seams, grilles, chevrons; below HAZARD_G nearly black: the Mule crane's hazard
// stripes), B wears the paint towards bare steel; all under the mud, soot, char and memory looks. The
// CAMO_KINDS have camo bands in R, the Mule its load bed (128) and crane (255); the Hare and the buildings keep R 0.
// A model without a mask (uHasMask 0) the plain paint. The camo kinds' three tones are the level's
// (Task 12b, camo_tones.js: the side's scheme leaning a little towards the level's ground, with a contrast
// floor), set by createTankView through setCamoTones into one uniform set per side that every camo material
// shares; SIDES camo is the fallback (no level, no land). The buildings (structure_view.js, base_view.js; Task 12)
// have masks too (<id>_lod1_mask.png, loaded with loadTankMasks), and _part 7: metal in its own colour (a yellow
// crane) that takes the mask's G and B (a lattice, chips) but no camo and no paint.
// Plates (TEXCOORD_1, three's `uv1`, only on the kinds with a mask; (-1, -1) off the plates):
//   u 0..2, v 0..1  a tactical number plate (issue #111: on the roof and the sides): the unit's two-digit number
//                   (plateNumber: 10..99) as a large off-white stencil (STENCIL) over the plain paint, from the digit
//                   atlas (assets/models/units/_shared/digits_lod1.png, paint_mask.py bake_digits; loadTankDigits, once, shared);
//                   slot 0 the tens, slot 1 the ones. uNumber -1 (wrecks, no serial, no atlas): none
//   u 4..5, v 0..1  a logo plate (issue #111: on the roof and the turret's or hull's sides, a painted part): the
//                   side's logo (src/ui/logos.js), its emblem from the emblem atlas (assets/models/units/_shared/emblems.png,
//                   6 x 4 cells: R the ink, G the keyline area; tools/images/emblem_atlas.py; loadTankEmblems) in
//                   the logo colour, a keyline round it, and the plate discarded round the keyline: a decal over
//                   the face's own camo (the mask under a logo plate is the camo of its place). The logo is one
//                   uniform set per side (setSideLogo; #124 sets a player's own). The shape tells the sides
//                   apart for colour-blind players. Wrecks, and no atlas: the plate is discarded. A plate whose UVs show
//                   mirrored on screen (the sign of their screen-space derivatives) is read mirrored back, so an emblem never
//                   reads the wrong way round, on either side of a unit or a flag
// Looks (#275, setSideLooks; a journey battle's `full.looks`, src/render/battle_looks.js): a side that wears a player's look takes
//   - its camo's three tones in place of the side's scheme, leaned and floored on the level as the scheme is (camo_tones.js), on the
//     CAMO_KINDS by their mask; the other kinds and the buildings (whose masks have no camo bands) wear the same tones in a soft
//     three-tone pattern in their own frame (lookPattern, LOOK_SPLIT: the same 45 / 35 / 20 shares) on their base zone (mask R 0) and on
//     the grey roof sheets of the buildings (marked metal facing up, LOOK_ROOF_*):
//     the Mule's load bed and crane, the Hare's number board keep their colours;
//   - its sticker from the stickers' atlas (logos.js STICKER_GRID): in full colour on the logo plates that face up (the roof, the deck)
//     and on the flags (uStickerAll), and as a one-colour mark in STICKER_INK on the plates on the sides.
//   Uniforms only, in the one 'tank' program: no draw call and no program more. A side without a look is drawn exactly as before.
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
// and the tracks (_part 1) darken as a whole. A tank's bake, mud, char, fade, memory, plate number and soot row are
// instance attributes of its pool (a single mesh, the bases and structures: its material's own uniforms).
//
// Shadows: tanks cast into the stage's movers' map (stage.addMover), never into the cached
// sun map. The movers' map is fitted around every mover, so only the tanks in view (within the
// view radius plus MOVER_MARGIN of the focus, update's `view`) are movers; the others cast
// nothing (each pool's caster holds the movers and draws only into the movers' map; the pool itself, on screen). One tank stays a mover even when none is in view, so the map is never switched off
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
//
// The Mule (#241, kind salvage): its two robot arms and its cable reel move while it builds or lays cable (mule_pose.js says when and how, mule_view.js
// draws them); at rest they are part of the hull's geometry, so it costs three draws as before. Its jib comes down for a tow only once the crane has swung past
// the cab and the arms (jibRoom). `welds` lists the torches that burn, for combat_view.js's sparks.
//
// The Heron and the Rhino (#179 howitzer, #180 breaker): their turret, gun, barrel and the hull's moving pieces (the Heron's travel lock and spade,
// the Rhino's ram and its cylinders) are meshes of their own, posed by unit_rigs.js from what the page sees of the unit (its movement, its shots,
// pushed wrecks and felled pines near it). A Heron's shot does not dip it as a Beetle's does: its barrel recoils and the hull rocks on the spade.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyHaze, LIVE_SHADOW_GLSL } from './stage.js';
import { lightUniforms } from './props_view.js';
import { bakeAt, CLEAR_SOFT, LOD_DISTANCE, LOD3_PHONE_MID, LOD3_PHONE_FAR } from './props_layout.js';
import { groundColorsOf, TERRAIN_GLSL } from './terrain_view.js';
import { tankPose, towedPose, recoilDip, RECOIL_DIP } from './tank_pose.js';
import { LEG_SWING, artilleryPose, unfoldOf } from './artillery_pose.js';
import { WRECK_UNFOLD, atgmPose, emptyPose as emptyAtgmPose } from './atgm_pose.js';
import { isUpgraded, jibRoom } from './mule_pose.js';
import { buildMule, muleGeometries, muleParts, poseMule, showUpgrade } from './mule_view.js';
import { RIG_KINDS, buildRig, createRigState, poseRigs, rigFelled, rigGeometries, rigParts, rigShot, rigWreckMoved, stepRig } from './unit_rigs.js';
import { AA_KICK_TIME, airDefenceGeometries, airDefenceParts, buildAirDefence, poseAirDefence } from './airdefence_view.js';
import { buildUav, poseUav, uavGeometries, uavParts } from './uav_view.js';
import { buildJammer, jammerGeometries, jammerParts, poseJammer, poseJammerWreck } from './jammer_view.js';
import { COIL_COLOUR, createSignalLamps } from './signal_lamps.js';
import { WRECK_ABOARD, WRECK_UNFOLD as UAV_WRECK_UNFOLD } from './uav_pose.js';
import { baseDistance, baseGroundRange, isTreeKind, sampleHeight, SCRAP_KINDS } from '../world/level.js';
import { RULES, bodyRadiusOf } from '../sim/rules.js';
import { rangeRings } from './range_rings.js';
import { UNIT_KINDS } from '../sim/kinds.js';
import { shownNumber } from '../sim/unit_numbers.js';
import { rectGrid, rectLoop, roundedRectLoop, smoothRoute } from './mark_shapes.js';
import { SIDES, SELECT_COLOR, TARGET_COLOR, paintOf, STENCIL } from '../ui/sides.js';
import { DEFAULT_LOGOS, EMBLEM_GRID, EMBLEM_CELL, EMBLEM_MARGIN, KEYLINE_DARK, STICKER_GRID, STICKER_INK, resolveLogo } from '../ui/logos.js';
import { UNITS, modelName, maskName, matchModelNames, LOD3, DIGITS_NAME, EMBLEMS_NAME } from './model_files.js';
import { camoTones, groundTones } from './camo_tones.js';
import { progress, track } from '../level/loading.js';
import { createSlots, createPack, lodLevel, lodLevels, createCasterSelect } from './tank_instances.js';
import { TANK_SHADOW_CAP } from './quality.js';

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
const _rr = { max: 0, min: 0, foot: false }; // #172: scratch for rangeRings (no allocation per redraw)
const TARGET = TARGET_COLOR; // an attack tap's ring on the enemy (orange: apart from the yellow selection and the refused red)
export const SELECT_FILL = 0.1; // #122: a selection's fill, a flat tint of the yellow at this opacity (no hatch)
const SELECT_RING = { margin: 0.5, minPx: 11, halfPx: 1.4, alpha: 0.95, fill: SELECT_FILL }; // radius = body radius + margin
const DEST_RING = { radius: 1.6, minPx: 6, halfPx: 1.1, alpha: 0.85 };
const ROUTE = { halfPx: 1.1, alpha: 0.75, step: 1.5, cut: 3 }; // resampled every `step` metres to follow the ground; corners rounded up to `cut` metres (#123)
const ORDER_RING = { seconds: 0.5, from: 1.2, to: 3.2, minPx: [6, 16], halfPx: 1.6 };
const REFUSED_RING = { seconds: 0.8, radius: 2.8, minPx: 13, halfPx: 2.0 };
const TARGET_RING = { seconds: 0.7, margin: 0.9, minPx: 13, halfPx: 1.8 }; // on the target tank: body radius + margin
const ATTACK_RING = { margin: 0.9, minPx: 13, halfPx: 1.3, alpha: 0.85, dashes: 12, gap: 0.45 }; // a selected tank's target; gap: share of each dash's arc left open
const RANGE_RING = { minPx: 0, halfPx: 1.1, alpha: 0.6, minHalfPx: 1.2, minAlpha: 0.85, dashes: 36, gap: 0.45, seg: 20, maxSeg: 160, dashPts: 3, gapPts: 2 }; // #172: a selected shooter's max ring (yellow, solid) and min ring (red, dashed); `seg`: metres per ring segment on a big ring, at most `maxSeg` round a circle
const RING_SEGMENTS = 40;
/** Whether (x, z) lies in a dark circle of `list` (the Bats' rings, issue #264). */
const darkAt = (list, x, z) => { if (!list?.length) return false; for (const b of list) if (b.state === 'dark' && (x - b.x) ** 2 + (z - b.z) ** 2 <= b.r * b.r) return true; return false; };
const FILL_STEP = 1.5; // metres between a rectangle fill's vertices, so it lies on the ground
const RING_DROP = 1.5; // metres below the ground at its centre where a ring is cut off
const MAX_MARK_VERTS = 32768;
const BLOB = { strength: 0.45, scale: 1.25 }; // darkness, size against the hull's footprint
const BLOB_NO_CAST = 0.5; // a live tank without a real shadow (#133) has a blob this much darker (a share of BLOB.strength), eased in and out over BLOB_FADE_S
const BLOB_FADE_S = 0.6;

// ---------------------------------------------------------------------------
// Models

// metres: stand-in boxes (hull length, width and height, gun or jib length) and the size fallback
export const HULL_DIMS = { light: { L: 5.6, W: 3.0, H: 1.2, gun: 3 }, heavy: { L: 7.2, W: 3.7, H: 1.5, gun: 4.5 }, salvage: { L: 6.2, W: 3.2, H: 1.2, gun: 3.4 }, buggy: { L: 3.6, W: 2.0, H: 0.9, gun: 1.2 }, lynx: { L: 5.0, W: 2.64, H: 0.82, gun: 2.75 }, mortar: { L: 5.5, W: 2.6, H: 0.9, gun: 1.9 }, artillery: { L: 7.0, W: 3.0, H: 1.2, gun: 2.7 }, howitzer: { L: 7.94, W: 3.44, H: 1.5, gun: 7.0 }, breaker: { L: 7.7, W: 4.38, H: 1.9, gun: 2.3 }, airdefence: { L: 11.2, W: 3.4, H: 1.6, gun: 2.4 }, atgm: { L: 4.75, W: 2.0, H: 1.0, gun: 1.8 }, uav: { L: 7.5, W: 2.5, H: 2.4, gun: 1.0 } , jammer: { L: 7.4, W: 2.6, H: 3.5, gun: 0.5 } }; // the Heron: hull -3.99..3.95 m, barrel tip 6.8 m ahead; the Rhino: hull -4.64..3.06 m, 4.72 m wide over the ram (to 4.6 m ahead) The Kestrel (#263): its truck, bumper to hitch

/** The model names a tank view needs: near and far for every kind (and the medium one of a kind with an lod3, model_files.js LOD3), and the neutral scrap's (scrap_heap, scrap_car, scrap_bars: one model each, tools/blender/kit/scrap.py). */
export function tankModelNames(lod3 = LOD3) {
  return [...KINDS.flatMap((k) => matchModelNames(UNITS, k, lod3)), ...SCRAP_KINDS.map((k) => `scrap_${k}`)];
}

/** The masks there are (tools/blender/kit/paint_mask.py, assets/models/<name>.png): `units/<id>/<id>_lod1_mask` for the kinds with one. */
const MASKED_KINDS = ['light', 'heavy', 'salvage', 'buggy', 'mortar', 'lynx', 'artillery', 'howitzer', 'breaker', 'airdefence', 'atgm', 'jammer',
  'uav', // the Kestrel (#263)
];
export function tankMaskNames() {
  return MASKED_KINDS.filter((k) => KINDS.includes(k)).map((k) => maskName(UNITS, k, 1));
}

const maskLoader = new THREE.TextureLoader();

/** The site paths of the PNGs loadTankMasks(`names`) fetches (the loading bar counts them, main.js progress.only). */
export function maskFiles(names) {
  return names.map((n) => `assets/models/${n}.png`);
}
export const DIGITS_FILE = `assets/models/${DIGITS_NAME}.png`;
export const EMBLEMS_FILE = `assets/models/${EMBLEMS_NAME}.png`;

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
 * Loads the digit atlas of the unit numbers (assets/models/units/_shared/digits_lod1.png, Task 9): one texture for
 * every tank. Upright as an image and flipped on upload (flipY), so the plate's v = 0 (its bottom
 * edge) reads the image's bottom row; linear data, mipmapped. null (warned) when it cannot be
 * loaded: no numbers. `load(url)` is for the tests.
 */
export async function loadTankDigits(load = trackedLoad) {
  try {
    const t = await load(`./${DIGITS_FILE}`);
    t.flipY = true;
    t.colorSpace = THREE.NoColorSpace;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.needsUpdate = true;
    return t;
  } catch (err) {
    console.warn(`tanks: ${DIGITS_FILE} could not be loaded (${err?.message || err}); drawn without unit numbers`);
    return null;
  }
}

/**
 * Loads the logos' emblem atlas (assets/models/units/_shared/emblems.png, issue #111): one texture for every tank, the 24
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
    console.warn(`tanks: ${EMBLEMS_FILE} could not be loaded (${err?.message || err}); drawn without logos`);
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
function tankParts(model, jib = false, kind = null) {
  if (!model) return null;
  const aa = airDefenceParts(model); // the Mantis (#246): its trailer, launcher, radar and legs are its own pieces, posed by airdefence_view.js
  if (aa) {
    const hull = model.parts.find((p) => p.name === 'hull');
    return { hull: hull.geometry, top: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), jib: null, legs: [], mule: null, aa };
  }
  const uav = uavParts(model); // the Kestrel (#263): its two launch banks and the four drones in them, posed by uav_view.js
  if (uav) {
    const hull = model.parts.find((p) => p.name === 'hull');
    return { hull: hull.geometry, top: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), jib: null, legs: [], mule: null, uav };
  }
  const jammer = jammerParts(model); // the Bat (#264): its two masts with their lean hinges and coils, posed by jammer_view.js; vent and aerial are in its hull
  if (jammer) return { hull: jammer.hull, top: null, turretAt: new THREE.Vector3(), gunAt: new THREE.Vector3(), jib: null, legs: [], mule: null, jammer };
  const rig = RIG_KINDS.has(kind) ? rigParts(model, kind) : null; // the Heron's and the Rhino's gun, barrel and hull pieces on their own (unit_rigs.js)
  const legs = model.parts.filter((p) => p.name.startsWith('leg_')).map((p) => ({ geometry: p.geometry, at: new THREE.Vector3().setFromMatrixPosition(p.matrix) })); // the Scorpion's (story 01)
  const find = (n) => model.parts.find((p) => p.name === n);
  const hull = find('hull'), turret = find('turret'), gun = find('gun');
  if (!hull || !turret || !gun) return null;
  const turretAt = new THREE.Vector3().setFromMatrixPosition(turret.matrix);
  const gunAt = new THREE.Vector3().setFromMatrixPosition(gun.matrix).sub(turretAt);
  const gunGeometry = gun.geometry.clone().translate(gunAt.x, gunAt.y, gunAt.z);
  const top = jib || rig ? turret.geometry : mergeGeometries([turret.geometry, gunGeometry]); // the salvage kind's jib pitches: its own mesh
  gunGeometry.dispose();
  if (!top) return null;
  top.computeBoundingSphere();
  const mule = jib ? muleParts(model, turretAt) : null; // the Mule's arms and reel (#241): merged into the hull while they rest
  const armPart = find('arm'), arm = armPart ? { geometry: armPart.geometry, at: new THREE.Vector3().setFromMatrixPosition(armPart.matrix) } : null; // the Viper's (#262)
  return { hull: mule ? mule.rest.geometry : hull.geometry, top, turretAt, gunAt, jib: jib ? gun.geometry : null, legs, mule, rig, arm };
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

// Per tank (issue #131): an instanced tank (tank_view.js's pools, USE_INSTANCING) takes its bake, mud, char, fade,
// memory, plate number, logo switch and soot row from instance attributes; a single mesh (the bases, the structures)
// from the uniforms of its own material. Either way the vertex shader hands them to the fragment shader as varyings.
const TANK_VERTEX_PARS = /* glsl */ `
attribute float _part;
varying vec3 vTankL; // the position in the mesh's own frame (hull or turret), for the soot
varying float vTankTop; // 1 on the turret and gun
uniform vec2 uMud;  // band height (m), darkness at the ground (a single mesh; an instance has its own darkness)
#ifdef USE_INSTANCING
attribute vec4 aTankBake;  // ground y under the tank, sun-clear height (m), bake sun, bake sky
attribute vec4 aTankLook;  // mud darkness, char, fade, memory
attribute vec4 aTankPlate; // plate number, logo on, soot row (-1 none), unused
#else
uniform vec4 uBake; // ground y under the tank, sun-clear height (m), bake sun, bake sky
uniform float uChar, uFade, uMemory, uNumber;
#endif
varying vec4 vTankLook;  // char, fade, memory, plate number
varying vec2 vTankPlateOn; // logo on (0 or 1), soot row (-1: no soot)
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
    #ifdef USE_INSTANCING
      vec4 tankBake = aTankBake;
      float tankMud = aTankLook.x;
      vTankLook = vec4(aTankLook.yzw, aTankPlate.x);
      vTankPlateOn = aTankPlate.yz;
      vec4 tankWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    #else
      vec4 tankBake = uBake;
      float tankMud = uMud.y;
      vTankLook = vec4(uChar, uFade, uMemory, uNumber);
      vTankPlateOn = vec2(1.0, -1.0);
      vec4 tankWorld = modelMatrix * vec4(transformed, 1.0);
    #endif
    vTankP = tankWorld.xyz;
    float above = tankWorld.y - tankBake.x;
    vTankLit = max(smoothstep(tankBake.y - ${CLEAR_SOFT.toFixed(2)}, tankBake.y + ${CLEAR_SOFT.toFixed(2)}, above), tankBake.z);
    vTankSky = mix(tankBake.w, 1.0, smoothstep(0.0, ${SKY_FADE_HEIGHT.toFixed(1)}, above));
    float track = 1.0 - step(0.5, abs(_part - 1.0));
    vTankMud = tankMud * max(1.0 - smoothstep(0.0, uMud.x, above), track * 0.8);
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
const LOOK_SCALE = '0.5'; // the look pattern's patches: about 2 m across
const LOOK_SPLIT = ['0.483', '0.618']; // where the pattern's noise turns to the second and third tone: 45 / 35 / 20 % of the area (measured)
const LOOK_ROOF_HIGH = '3.0', LOOK_ROOF_CHROMA = '0.06', LOOK_ROOF_GREY = '0.40'; // a building's roof under a look: metres up in its own frame, how grey (linear), the sheets' own grey (#a9a99a)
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
uniform sampler2D uDigits; // the unit numbers' digit atlas (digits_lod1.png: 0-9 left to right)
varying vec4 vTankLook;    // char (0 a live tank, 1 a burnt-out wreck), fade (fog of war: 1 shown, below 1 an enemy fading in,
                           // a dither, no blending), memory (story 14: 1 a remembered enemy under the fog), plate number (-1 none)
varying vec2 vTankPlateOn; // logo on (0: a wreck), soot row (-1: none)
uniform sampler2D uEmblems; // the emblem atlas (emblems.png: R ink, G keyline area; cells row by row from the top)
uniform float uEmblem;      // the side's emblem cell (logos.js EMBLEMS; resolveLogo always gives one)
uniform float uLogoOn;      // 0: no logo atlas: the logo plates are discarded (a wreck: vTankPlateOn.x 0)
uniform vec2 uEmblemGrid;   // the atlas's columns and rows
uniform float uSticker;     // a look's full-colour cell in the stickers' atlas (then uEmblem is its one-colour mark there); -1: none
uniform float uStickerAll;  // 1: every plate of this material in full colour (a flag), else only those that face up
uniform float uLookOn;      // 1: the side wears a look
uniform float uCamoPattern; // 1: a kind without camo bands in its mask (and the buildings): the look's pattern on its base zone
uniform vec3 uLook0, uLook1, uLook2; // the look's three tones (the side's camo uniforms, linear)
uniform vec3 uStencil, uLogo, uKeyline; // the numbers' off-white, the side's logo colour and its keyline (linear)
varying vec2 vTankPlate;
uniform highp sampler2D uSootMap; // the soot marks (t36): SOOT_MAX texels per row, one row per live tank (tank_view.js)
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
// A look's camo on what has no camo bands (#275): two octaves of noise in the object's own frame (so it moves with it), cut into the three
// tones at LOOK_SPLIT, with edges one screen pixel wide.
vec3 lookPattern(vec3 p) {
  vec3 q = p * ${LOOK_SCALE};
  float n = wNoise(q) * 0.62 + wNoise(q * 2.13 + 17.0) * 0.38;
  float w = max(fwidth(n), 1e-4) * 0.75;
  vec3 c = mix(uLook0, uLook1, smoothstep(${LOOK_SPLIT[0]} - w, ${LOOK_SPLIT[0]} + w, n));
  return mix(c, uLook2, smoothstep(${LOOK_SPLIT[1]} - w, ${LOOK_SPLIT[1]} + w, n));
}
`;

const TANK_LIGHT = /* glsl */ `
  float tankChar = vTankLook.x, tankFade = vTankLook.y, tankMemory = vTankLook.z, tankNumber = vTankLook.w;
  float tankLogoOn = uLogoOn * vTankPlateOn.x;
  if (tankFade < 1.0 && fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) > tankFade) discard;
  vec3 tankN = normalize(vTankN);
  vec3 tankPaint = uPaint;
  if (uLookOn * uCamoPattern > 0.5) tankPaint = lookPattern(vTankL); // the look's camo where the mask has no bands (#275)
  vec3 tankFlag = uFlag; // the pennant and the base's flag: the side's logo colour
  // The plates' atlas coordinate: x = (digit + fract(u)) / 10 jumps between slots, so the mip level
  // comes from the continuous u (derivatives here, outside every branch).
  vec2 plateDx = dFdx(vTankPlate) * vec2(0.1, 1.0), plateDy = dFdy(vTankPlate) * vec2(0.1, 1.0);
  // The emblem's: its footprint held to 2 texels (mip level 1 at most) so that, with the sample kept inside the cell's
  // margin, a far logo never reaches a neighbouring cell's ink (it aliases a little instead of bleeding).
  vec2 emblemDx = dFdx(vTankPlate), emblemDy = dFdy(vTankPlate);
  float emblemSqueeze = min(1.0, 2.0 / max(max(length(emblemDx), length(emblemDy)) * ${EMBLEM_CELL.toFixed(1)}, 1e-6));
  emblemDx *= emblemSqueeze * ${(1 - 2 * EMBLEM_MARGIN / EMBLEM_CELL).toFixed(6)} / uEmblemGrid; // the plate spans the cell inside its margin
  emblemDy *= emblemSqueeze * ${(1 - 2 * EMBLEM_MARGIN / EMBLEM_CELL).toFixed(6)} / uEmblemGrid;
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
    if (tankNumber >= 0.0 && vTankPlate.x >= 0.0 && vTankPlate.x < 3.0) {
      // The tactical number: slot 0 the tens (left as seen from in front), 1 the ones; the off-white
      // stencil over the paint. The plate is where TEXCOORD_1 is (u >= 0); the mask is
      // opaque RGB and its alpha means nothing (a premultiplying decoder, WebKit, would otherwise
      // wipe the colour under alpha 0).
      float slot = min(floor(vTankPlate.x), 1.0);
      float digit = mod(floor((tankNumber + 0.5) / (slot < 0.5 ? 10.0 : 1.0)), 10.0);
      float ink = textureGrad(uDigits, vec2((digit + clamp(vTankPlate.x - slot, 0.0, 1.0)) / 10.0, vTankPlate.y), plateDx, plateDy).r;
      tankPaint = mix(tankPaint, uStencil, ${STENCIL_SHARE} * ink);
    }
    if (vTankPlate.x >= 4.0) {
      // The side's logo, a decal: the emblem's cell (row 0 at the image's top; the texture is flipped on upload), the
      // keyline where G is, the logo colour by R over it, and nothing round it (the face's camo shows).
      if (tankLogoOn < 0.5) discard;
      bool colour = uSticker >= 0.0 && (vTankN.y > 0.5 || uStickerAll > 0.5); // a look's sticker in full colour on a plate that faces up (roof, deck)
      float which = colour ? uSticker : uEmblem;
      vec2 cell = vec2(mod(which, uEmblemGrid.x), uEmblemGrid.y - 1.0 - floor(which / uEmblemGrid.x));
      // #174: the plate shows the cell inside its empty margin, so the keyline's outer edge meets the plate's edge (the
      // logo as large as the plate allows)
      float inset = ${(EMBLEM_MARGIN / EMBLEM_CELL).toFixed(6)}; // the cell's empty margin
      vec2 local = clamp(vTankPlate - vec2(4.0, 0.0), 0.0, 1.0);
      // mirrored on screen: the plate's u runs to the left of its v (the sign of emblemDx x emblemDy, scaled by positive factors only);
      // the emblem is read the other way round, so it never shows mirrored (#275)
      if (emblemDx.x * emblemDy.y - emblemDy.x * emblemDx.y < 0.0) local.x = 1.0 - local.x;
      vec2 logoUv = (cell + inset + local * (1.0 - 2.0 * inset)) / uEmblemGrid;
      vec4 logo = textureGrad(uEmblems, logoUv, emblemDx, emblemDy);
      if (colour) {
        // a look's sticker in full colour (straight alpha, sRGB in a texture read as data): cut at half alpha
        if (logo.a < 0.5) discard;
        tankPaint = mix(logo.rgb / 12.92, pow((logo.rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, logo.rgb));
      } else {
        if (logo.g < 0.5) discard;
        tankPaint = mix(uKeyline, uLogo, smoothstep(${LOGO_EDGE[0]}, ${LOGO_EDGE[1]}, logo.r));
      }
    }
  }
  diffuseColor.rgb *= vec3(1.0) + vTankPaint.x * (tankPaint - 1.0) + vTankPaint.y * (uFit - 1.0) + vTankPaint.z * (tankFlag - 1.0);
  // a look on the buildings' roofs (#275): marked metal that faces up, high up and in plain grey (the roof sheets; not a yellow crane,
  // not the concrete foot) takes the look's pattern, its own shading kept by its brightness against LOOK_ROOF_GREY
  if (uLookOn * uCamoPattern > 0.5 && vTankMarked > 0.5 && tankN.y > 0.25 && vTankL.y > ${LOOK_ROOF_HIGH}) {
    vec3 own = diffuseColor.rgb;
    if (max(own.r, max(own.g, own.b)) - min(own.r, min(own.g, own.b)) < ${LOOK_ROOF_CHROMA}) diffuseColor.rgb = tankPaint * min(dot(own, vec3(0.2126, 0.7152, 0.0722)) / ${LOOK_ROOF_GREY}, 1.25);
  }
  if (vTankMarked > 0.5) diffuseColor.rgb = mix(diffuseColor.rgb * markedG, vec3(${BARE_STEEL}), markedWear);
  diffuseColor.rgb *= uAlbedo * mix(vec3(1.0), vec3(0.62, 0.52, 0.42), vTankMud) * (1.0 - 0.5 * vTankMud);
  if (vTankPlateOn.y >= 0.0) {
    float soot = 0.0;
    int sootRow = int(vTankPlateOn.y + 0.5);
    for (int i = 0; i < ${SOOT_MAX}; i++) {
      vec4 sp = texelFetch(uSootMap, ivec2(i, sootRow), 0);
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
  if (tankChar > 0.0) {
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
    diffuseColor.rgb = mix(diffuseColor.rgb, burnt, tankChar);
  }
  if (tankMemory > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * 0.8, ${MEMORY_LOOK} * tankMemory);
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
// Also the atlas the side's plates read (the emblems, or the stickers' while the side wears a look) and a look's full-colour cell.
const LOGO_UNIFORMS = SIDES.map((s) => ({
  uEmblem: { value: s.logo.emblem },
  uLogo: { value: new THREE.Color(s.logo.colour.hex) },
  uKeyline: { value: new THREE.Color(s.logo.colour.keyline) },
  uFlag: { value: new THREE.Color(s.logo.colour.hex) },
  uEmblems: { value: null },
  uEmblemGrid: { value: new THREE.Vector2(...EMBLEM_GRID) },
  uSticker: { value: -1 },
}));
/** 1 while the side wears a look (#275): the pattern of the kinds without camo bands and of the buildings. */
const LOOK_ON = SIDES.map(() => ({ value: 0 }));
const NO_LOOK = { value: 0 }; // a side that is neither 0 nor 1

/** Side `side`'s logo colour as it is now (setSideLogo), a THREE.Color not to be changed: the drones' mark (drone_view.js, #263). */
export function sideAccent(side) { return (LOGO_UNIFORMS[side] ?? LOGO_UNIFORMS[0]).uFlag.value; }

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

// The looks (#275): module state, as the camo tones and the logos are. `ground`: the level's (camo_tones.js groundTones, from the last
// createTankView's claim); `atlas`: the emblems' (the first material given one) and the stickers' (setSideLooks).
const looks = { sides: [null, null], ground: null, emblems: null, stickers: null, wore: [false, false] };

/** The emblem atlas (loadTankEmblems) for the sides without a look; the first one given counts (createTankMaterial, structure_view.js). */
export function setBaseEmblems(texture) {
  if (!texture || looks.emblems) return;
  looks.emblems = texture;
  applyLogos();
}

/**
 * The sides' looks, by side: [{tones: [base, second, third] (sRGB hex), colour, mono} | null, ...] (`colour` and `mono` the sticker's
 * cells in the stickers' atlas, src/journey/data/looks.js stickerCells), and that atlas (`stickers`, a texture read as data; undefined
 * keeps the one given before, null: not loaded yet, the plates keep the side's emblem meanwhile). null: no looks, every side as before.
 */
export function setSideLooks(list, stickers) {
  looks.sides = [0, 1].map((side) => list?.[side] ?? null);
  if (stickers !== undefined) looks.stickers = stickers;
  applyLooks();
}

/** What the sides wear now: {on: [bool, bool], sticker: [cell, cell]} (tests, the debug hooks). */
export const sideLooks = () => ({ on: LOOK_ON.map((u) => u.value === 1), sticker: LOGO_UNIFORMS.map((u) => u.uSticker.value) });

function applyLooks() {
  setCamoTones(camoTones(looks.ground, SIDES.map((s, side) => (looks.sides[side] ? { camo: looks.sides[side].tones } : s))));
  applyLogos();
}
function applyLogos() {
  LOGO_UNIFORMS.forEach((u, side) => {
    const look = looks.sides[side];
    LOOK_ON[side].value = look ? 1 : 0;
    if (look && looks.stickers) {
      u.uEmblems.value = looks.stickers;
      u.uEmblemGrid.value.set(...STICKER_GRID);
      u.uEmblem.value = look.mono;
      u.uSticker.value = look.colour;
      u.uLogo.value.set(STICKER_INK);
      u.uKeyline.value.set(KEYLINE_DARK);
      looks.wore[side] = true;
    } else {
      if (looks.wore[side]) setSideLogo(side, DEFAULT_LOGOS[side]); // back to the side's own (a logo set by setSideLogo stays otherwise)
      looks.wore[side] = false;
      u.uEmblems.value = looks.emblems;
      u.uEmblemGrid.value.set(...EMBLEM_GRID);
      u.uSticker.value = -1;
    }
  });
}

/**
 * One tank's (or a building's) material: vertex colours, the props' light, the paint of unit kind `kind` for side
 * `side` (sides.js paintOf; kind null: a building; THREE.Color converts the sRGB hex to linear), its own bake and mud
 * uniforms, haze. `mask`: the kind's mask texture (loadTankMasks), which paints the tones by R (a camo kind: its side's
 * scheme, shared and set by setCamoTones), markings and wear on the painted parts; null (a model without a mask): the
 * plain paint. `digits`: the unit numbers' atlas (loadTankDigits); the number itself is `userData.own.uNumber`
 * (plateNumber; -1 none). `emblems`: the emblem atlas (loadTankEmblems); the side's logo comes from its shared
 * uniforms (setSideLogo); `userData.own.uLogoOn` 0 hides it (no atlas). On an InstancedMesh (tank_view.js's pools,
 * #131) bake, mud darkness, char, fade, memory, the number, the logo switch and the soot row come from instance
 * attributes instead (TANK_VERTEX_PARS); `sootMap`: the view's shared soot texture uniform ({value: DataTexture}).
 */
export function createTankMaterial(shared, side = 0, mask = null, digits = null, { kind = null, emblems = null, sootMap = null } = {}) {
  const colours = paintOf(kind, side);
  const logo = LOGO_UNIFORMS[side] ?? LOGO_UNIFORMS[0];
  setBaseEmblems(emblems);
  const camoOfSide = CAMO_UNIFORMS[side] ?? CAMO_UNIFORMS[0];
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
    uEmblems: logo.uEmblems, // the side's: the emblems, or the stickers' while it wears a look
    uLogoOn: { value: emblems ? 1 : 0 }, // buildTank: 0 on a wreck
    uEmblemGrid: logo.uEmblemGrid,
    uEmblem: logo.uEmblem,
    uSticker: logo.uSticker,
    uStickerAll: { value: 0 }, // a flag's material: 1 (structure_view.js)
    uLookOn: LOOK_ON[side] ?? NO_LOOK,
    uCamoPattern: { value: colours.camo ? 0 : 1 },
    uLook0: camoOfSide.uPaint,
    uLook1: camoOfSide.uCamo1,
    uLook2: camoOfSide.uCamo2,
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
    uSootMap: sootMap ?? { value: null }, // tank_view.js's soot texture, shared by every tank material of a view; none for a single mesh (no soot)
    uAlbedo: { value: new THREE.Vector3(...TANK_FAMILY.albedo) },
    uFamily: { value: new THREE.Vector3(TANK_FAMILY.wrap, TANK_FAMILY.sat, TANK_FAMILY.gain) },
  };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = TANK_VERTEX_PARS + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TANK_VERTEX_MAIN}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        #ifdef USE_INSTANCING
          vTankN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vTankN = normalize(mat3(modelMatrix) * objectNormal);
        #endif`);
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
      uPlace: u.uPlace, uRings: u.uRings, uStripRect: u.uStripRect, uStripStep: u.uStripStep, uStripN: u.uStripN, uPxWorld: { value: 0.001 },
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
      const frac = Math.abs(a1 - a0) / (Math.PI * 2);
      const n = Math.max(1, Math.ceil(RING_SEGMENTS * frac), Math.min(Math.ceil((radius * Math.abs(a1 - a0)) / RANGE_RING.seg), Math.ceil(RANGE_RING.maxSeg * frac))); // a big ring (a Hornet's 60 m) needs more segments to follow the ground, up to maxSeg a circle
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
    /** #172: a selected shooter's range rings round (x, z): `max` metres solid in the selection yellow, `min` metres (when > 0) dashed red. No allocation. */
    rangeRings(x, z, max, min) {
      if (max > 0) builder.ring(x, z, max, RANGE_RING.minPx, RANGE_RING.halfPx, MARK, RANGE_RING.alpha);
      if (min > 0) {
        const step = (Math.PI * 2) / RANGE_RING.dashes;
        for (let k = 0; k < RANGE_RING.dashes; k++) builder.arc(x, z, min, RANGE_RING.minPx, RANGE_RING.minHalfPx, REFUSED, RANGE_RING.minAlpha, k * step, (k + 1 - RANGE_RING.gap) * step);
      }
    },
    /** #172: the same rings for a turret or the HQ (footprint `f`): the footprint's outline offset by `max` / `min` metres, as the sim measures (baseDistance). Allocates; call on a selection change only. */
    footprintRings(f, max, min) {
      if (max > 0) { const pts = roundedRectLoop(f, max); builder.line(pts[0].x, pts[0].z, pts.slice(1), RANGE_RING.halfPx, MARK, RANGE_RING.alpha); }
      if (min > 0) {
        const pts = roundedRectLoop(f, min), run = RANGE_RING.dashPts;
        for (let i = 0; i + run < pts.length; i += run + RANGE_RING.gapPts) builder.line(pts[i].x, pts[i].z, pts.slice(i + 1, i + 1 + run), RANGE_RING.minHalfPx, REFUSED, RANGE_RING.minAlpha);
      }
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

const BLOB_MAX = 128; // blobs drawn (a 100-tank fight, wrecks too); more are left out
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
    uniforms: { uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize, uPlace: u.uPlace, uRings: u.uRings, uStripRect: u.uStripRect, uStripStep: u.uStripStep, uStripN: u.uStripN },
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
 * @param {{terrain?: object, preset?: string, shadowCap?: {threshold, nearest}}} [opts] preset / shadowCap: the cap on real tank shadows (quality.js TANK_SHADOW_CAP; none by default); terrain: the terrain view, whose grid uniforms drape the
 *   marks and blobs on the drawn ground (without it there are no marks or blobs)
 * @returns {{group, update(units, alpha, view?), setWrecks(wrecks), setSelection(ids), showOrder({x, z, ok}),
 *   showTarget(id), showRoutes(units), scorch(id, x, y, z, dx, dz), onHits(events), clearSoot(id), centreOf(id), lengthOf(id), animating: boolean, dispose()}}
 */

// Story 13: a unit hidden behind trees, rocks or a building shows its outline through them (a second draw of the near parts
// that passes only where something nearer already is: GreaterDepth, no depth write), tinted roughly like the occluder.
const OUTLINE_GREEN = new THREE.Color('#a8d476'), OUTLINE_STONE = new THREE.Color('#d9d3c4');
const TINTS = [null, OUTLINE_GREEN, OUTLINE_STONE]; // by occluder: nothing (no outline), trees and bushes, buildings and rocks
const OUTLINE_ALPHA = 0.55; // the rim's strength; the unit's own colour is not drawn, so a hidden unit is a light ring on a faint fill, not a ghost
// Drawn on the outline pools (#131): an InstancedMesh per part, the tint per instance (aTint: TINTS by the occluder).
function createOutlineMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: OUTLINE_ALPHA } },
    vertexShader: `attribute vec3 aTint; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
      void main() {
        vec4 p = vec4(position, 1.0); vec3 n = normal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vec4 mv = modelViewMatrix * p; vN = normalize(normalMatrix * n); vV = -mv.xyz; vTint = aTint; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float uAlpha; varying vec3 vTint; varying vec3 vN; varying vec3 vV;
      void main() { float rim = 1.0 - abs(dot(normalize(vN), normalize(vV))); gl_FragColor = vec4(vTint, uAlpha * (0.22 + 0.78 * smoothstep(0.3, 0.8, rim))); }`,
    transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth,
    stencilWrite: true, stencilFunc: THREE.NotEqualStencilFunc, stencilRef: 1, // the unit's own visible pixels hold stencil 1 (markUnit): the ring never draws on the unit itself
  });
}

const OCC_CELL = 16, OCC_REACH = 60; // metres: the grid's cell, and how far towards the camera a unit looks for what hides it
const VEG = /^(pine_|palm_|bush_)/, ROCK = /^(boulder_|rock_|cliff_|massif_)/;
// The palms: a crown on a bare trunk, beside the foot where the trunk leans (palm_a) or is double (palm_c). [x, z, radius, bottom, top]
// per crown, in the model's own axes and metres, read from the near model (#217). Every other tree: the one circle over its foot.
const PALM_CROWNS = {
  palm_a: [[2.7, -0.35, 2.8, 5.3, 9.5]],
  palm_b: [[0.1, 0.1, 2.8, 5.6, 11]],
  palm_c: [[-1.35, -0.3, 2.2, 3.4, 7], [1.75, 0.5, 1.9, 2, 5.2]],
};
/**
 * What hides a unit from the camera: the props of the level (trees and bushes, by canopy circle and height; boulders, rocks and
 * cliffs) in a grid, and the buildings (`buildings()` = the structures, ruins low) as oriented boxes.
 * between(...) walks the line from the unit to the camera and returns 1 for the first tree or bush, 2 for a building or rock, 0 for nothing.
 */
export function createOccluders(level, buildings) {
  const grid = new Map();
  const add = (e) => {
    const key = Math.floor(e.x / OCC_CELL) * 100003 + Math.floor(e.z / OCC_CELL);
    (grid.get(key) ?? grid.set(key, []).get(key)).push(e);
  };
  for (const p of level.props ?? []) {
    const crowns = PALM_CROWNS[p.kind];
    if (crowns) {
      const c = Math.cos(p.rot ?? 0), s = Math.sin(p.rot ?? 0), k = p.scale ?? 1;
      for (const [x, z, r, y0, y1] of crowns) add({ x: p.x + (x * c + z * s) * k, z: p.z + (z * c - x * s) * k, r: r * k, y0: p.y + y0 * k, y1: p.y + y1 * k, type: 1 });
      continue;
    }
    const veg = VEG.test(p.kind), rock = !veg && ROCK.test(p.kind);
    if (!veg && !rock) continue;
    const pine = isTreeKind(p.kind), sc = p.scale ?? 1;
    add({ x: p.x, z: p.z, r: veg ? (pine ? 2.2 : 1.1) * sc : Math.max(1.2, 2 * (p.radius ?? 0.6)) * sc, y0: p.y + (pine ? 2.5 * sc : 0), y1: p.y + (veg ? (pine ? 11 : 1.8) * sc : 2.5 * sc), type: veg ? 1 : 2 });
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
  const claim = () => { looks.ground = groundTones(level, groundColorsOf(level)); applyLooks(); }; // Task 12b: this level's camo tones, for every material (and the sides' looks, #275)
  claim();
  const shadows = stage.shadows !== 'off';
  const outline = opts.outline ?? shadows;
  const buildings = opts.buildings ?? (() => []);
  let frameNo = 0;
  const camPos = new THREE.Vector3();
  const occluders = outline ? createOccluders(level, buildings) : null;
  /** 1 trees / bushes, 2 buildings / rocks: what stands between the camera and the point (x, y, z), 0 for nothing. */
  const occluderOf = (x, y, z) => occluders.between(x, y, z, camPos.x, camPos.y, camPos.z); // the outline of a hidden unit costs one more draw per part: off with the shadows (the low-end switch)
  // A unit driving out of an HQ's bay stands on the building's floor (the highest ground under it, as base_view.js places it).
  const floors = new Map(); // HQ id -> {x, z, y}
  const floorOf = (b) => {
    let f = floors.get(b.id);
    if (!f || f.x !== b.x || f.z !== b.z) floors.set(b.id, f = { x: b.x, z: b.z, y: baseGroundRange(level, b)[1] });
    return f.y;
  };
  /** The HQ (or its ruin) over (x, z), or undefined. */
  const hqAt = (x, z) => buildings().find((b) => b.kind === 'hq' && baseDistance(b, x, z) === 0);
  const heightAt = (x, z) => {
    const hq = hqAt(x, z);
    return hq ? floorOf(hq) : sampleHeight(level, x, z);
  };

  // Per kind: its levels' parts (models or boxes, near first: near and far, or near, medium and far for a kind with an lod3) and the hull size.
  const kits = new Map();
  for (const kind of KINDS) {
    const own = POD_KINDS.has(kind); // the gun pitches on its own: the crane jib, the Scorpion's pod
    const names = matchModelNames(UNITS, kind, opts.lod3 ?? LOD3);
    let levels = names.map((n) => tankParts(models?.get(n), own, kind));
    let mask = models?.get(maskName(UNITS, kind, 1)) ?? null; // loadTankMasks, in the same map
    const missing = levels.findIndex((p) => !p);
    if (missing >= 0) {
      console.warn(`tanks: model ${names[missing]} is not available; ${kind} tanks are drawn as boxes`);
      levels = levels.map(() => tankParts(placeholderModel(kind), own));
      mask = null; // the boxes have no UVs
    }
    kits.set(kind, { levels, size: hullSize(levels[0], kind), mask });
  }
  const digits = models?.get(DIGITS_NAME) ?? null; // loadTankDigits, in the same map (one for all)
  const emblems = models?.get(EMBLEMS_NAME) ?? null; // loadTankEmblems, likewise
  for (const kind of SCRAP_KINDS) {
    const parts = scrapParts(models?.get(`scrap_${kind}`), kind);
    kits.set(kind, { levels: [parts, parts], size: hullSize(parts, kind), scrap: true });
  }

  const marks = opts.terrain ? createGroundMarks(opts.terrain.uniforms) : null;
  if (marks) group.add(marks.mesh);
  const blobs = opts.terrain ? createBlobs(opts.terrain.uniforms, BLOB_MAX) : null;
  if (blobs) group.add(blobs.mesh);

  let warmRoot = null; // prewarmRoot
  let lodDistance = LOD_DISTANCE; // the (medium-)to-far switch (setLodDistance; props_layout.js tankLodDistanceFor)
  let lod3Mid = LOD3_PHONE_MID, lod3Far = LOD3_PHONE_FAR; // the switches of a kind with an lod3 (setLod3Distances; props_layout.js lod3DistancesFor); no model has one yet
  const tanks = new Map(); // id -> tank object (below)
  const wrecks = new Map(); // id -> the same kind of object, burnt, posed once (setWrecks)
  const towed = new Map(); // wreck id -> a burnt wreck mesh hanging behind a salvage tank (update), reposed every frame
  const both = [tanks, wrecks, towed];
  const towSeen = new Set(), _seen = new Set();
  let selection = new Set();
  let blackouts = null, blackoutT = 0; // the Bats' rings and their match time (issue #264, setBlackouts)
  const coils = stage?.renderer ? createSignalLamps(stage, COIL_COLOUR) : null, coilList = [], coilPool = []; // the Bats' glowing coils, one draw call
  if (coils) group.add(coils.group);
  const routes = []; // {id, path, dest}, reused from frame to frame (showRoutes)
  let routeCount = 0;
  const attacks = []; // {id, target, sight} of the selected tanks with an attack order (showRoutes)
  let attackCount = 0;
  const orders = []; // {x, z, ok, t0} at a point, or {target: id, t0} on a tank

  // ---- Pools (issue #131): the tanks are drawn instanced
  // Every kind, side (null: scrap), look (live or wreck) and LOD level has one InstancedMesh per part (the hull, the
  // turret with its gun, the jib or pod, each leg), sharing the material of its kind, side and look, so a frame draws
  // a few dozen tank draw calls however many tanks there are. The pools are made up front, all of them in `group`
  // (prewarm.js compiles them with the scene) and hidden while empty, and packed again every frame (pack): each drawn
  // tank writes each part's world matrix and its per-tank values (aTankBake, aTankLook, aTankPlate: the material's
  // instance attributes) into the pool of that part. A tank keeps its pose as before in an Object3D hierarchy of its
  // own, `lod` (meshes with the model's geometry, never drawn and never in the scene: the movers' map is fitted round
  // them, stage.addMover, and scorch, the hook and the cable read their frames). The live pools also have an outline
  // pool per part (story 13) holding only the tanks with something in front of them.
  // Culling and LOD: the pools are packed at the start of every render (stage.onRender) with that render's camera, so
  // the LOD level is the one for this frame and a pool holds only the tanks whose bounding sphere is in the camera's
  // frustum (as three.js culled every tank mesh before #131). Without the hook (tests) they are packed in update.
  // Shadows: each part geometry has a caster (shared by the sides and looks), holding the movers (the tanks in view of the focus, on screen or not:
  // a tank just off screen still casts into view, as before); it draws only into the movers' map, never in the main
  // pass, and onBeforeShadow keeps the sun's cached map empty of tanks (a tank that casts without being a mover must
  // never end up there). Soot (t36) lives in one float texture, a row of SOOT_MAX marks per live tank
  // (createSlots: the row stays the tank's while the instances move every frame).
  const SOOT_ROWS = 64; // the soot texture's first height; doubled when more live tanks need a row
  const POOL_START = 8; // a pool's first capacity; doubled when a frame needs more
  const sootSlots = createSlots();
  const sootMap = { value: null };
  let sootData = null;
  function sootTexture(rows) {
    const data = new Float32Array(SOOT_MAX * 4 * rows);
    if (sootData) data.set(sootData);
    sootData = data;
    const tex = new THREE.DataTexture(data, SOOT_MAX, rows, THREE.RGBAFormat, THREE.FloatType);
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    sootMap.value?.dispose();
    sootMap.value = tex;
  }
  sootTexture(SOOT_ROWS);
  function sootRow() {
    const row = sootSlots.alloc();
    if (sootSlots.capacity > sootMap.value.image.height) sootTexture(sootMap.value.image.height * 2);
    return row;
  }
  function freeSootRow(row) {
    if (row < 0) return;
    sootData.fill(0, row * SOOT_MAX * 4, (row + 1) * SOOT_MAX * 4);
    sootMap.value.needsUpdate = true;
    sootSlots.free(row);
  }

  const silhouette = outline ? createOutlineMaterial() : null;
  const hiddenMaterial = new THREE.MeshBasicMaterial(); // the pose meshes' (never drawn)
  let camRef = null; // the camera of the current (or last) render: LOD, culling, what hides a unit (outline)
  const moverCamera = () => stage.mover?.shadow?.camera ?? null;
  const pack = createPack();
  const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sphere = new THREE.Sphere();
  let cull = false; // a camera of this render is known: pack only what is in its frustum
  const pools = []; // every pool, live and wreck, the casters and the outline pools
  const casters = new Map(); // model geometry -> its caster pool
  const lookOf = new Map(); // `${kit}|${side}|${burnt}` -> {material, levels: [[pool per part], [...]]}

  /** A geometry of its own over the model's attributes (shared, uploaded once), with this pool's instance attributes. */
  function poolGeometry(base, names) {
    const g = new THREE.BufferGeometry();
    g.setIndex(base.getIndex());
    for (const [name, a] of Object.entries(base.attributes)) g.setAttribute(name, a);
    for (const [name, size] of names) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(POOL_START * size), size).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    return g;
  }
  const TANK_ATTRS = [['aTankBake', 4], ['aTankLook', 4], ['aTankPlate', 4]], OUTLINE_ATTRS = [['aTint', 3]];
  function makePool(base, material, name, outlined) {
    const attrs = outlined === 'outline' ? OUTLINE_ATTRS : outlined === 'caster' ? [] : TANK_ATTRS; // a caster: the depth pass reads the matrices alone
    const geometry = poolGeometry(base, attrs);
    const mesh = new THREE.InstancedMesh(geometry, material, POOL_START);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.frustumCulled = false; // the instances move every frame
    mesh.matrixAutoUpdate = false;
    const pool = { mesh, geometry, attrs, cap: POOL_START, n: 0, outline: null, caster: null };
    if (outlined === 'outline') {
      mesh.renderOrder = 8;
      mesh.castShadow = false;
    } else if (outlined === 'caster') { // the movers, into the movers' map only
      mesh.castShadow = shadows;
      let range = -1;
      const off = (r, o, camera, shadowCamera, g) => { range = geometry.drawRange.count; geometry.drawRange.count = 0; }; // renderBufferDirect draws nothing
      const on = () => { if (range !== -1) geometry.drawRange.count = range; range = -1; };
      mesh.onBeforeRender = off; // never in the main pass
      mesh.onAfterRender = on;
      mesh.onBeforeShadow = (r, o, camera, shadowCamera) => { if (shadowCamera !== moverCamera()) off(); }; // never into the sun's cached map
      mesh.onAfterShadow = on;
    } else {
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      if (shadows) { // one caster per geometry: the depth pass does not care for side or look, so the sides and the wrecks of a kind share it
        let c = casters.get(base);
        if (!c) { c = makePool(base, material, `${name.replace(/^\S+ (\S+) \S+/, 'tank $1')} caster`, 'caster'); casters.set(base, c); }
        pool.caster = c;
      }
      if (outlined) pool.outline = makePool(base, silhouette, `${name} outline`, 'outline');
    }
    group.add(mesh);
    pools.push(pool);
    return pool;
  }
  /** Doubles a pool's room (its instance buffers are new; the old ones are left to the garbage collector). */
  function growPool(pool) {
    pool.cap *= 2;
    for (const [name, size] of pool.attrs) pool.geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(pool.cap * size), size).setUsage(THREE.DynamicDrawUsage));
    pool.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(pool.cap * 16), 16).setUsage(THREE.DynamicDrawUsage);
  }
  /** The geometries of a level's parts, in the order buildTank lists their nodes: hull, top, jib or pod, legs, the Mule's pieces. */
  function partGeometries(parts) {
    const list = [parts.hull];
    if (parts.top) list.push(parts.top);
    if (parts.jib) list.push(parts.jib);
    for (const l of parts.legs ?? []) list.push(l.geometry);
    if (parts.arm) list.push(parts.arm.geometry);
    if (parts.mule) list.push(...muleGeometries(parts.mule));
    if (parts.rig) list.push(...rigGeometries(parts.rig));
    if (parts.aa) list.push(...airDefenceGeometries(parts.aa));
    if (parts.uav) list.push(...uavGeometries(parts.uav));
    if (parts.jammer) list.push(...jammerGeometries(parts.jammer));
    return list;
  }
  /** The material and pools of a kit's kind, side and look (made once). */
  function lookFor(kitName, kit, side, burnt) {
    const key = `${kitName}|${side}|${burnt ? 1 : 0}`;
    let look = lookOf.get(key);
    if (look) return look;
    const material = createTankMaterial(shared, side, kit.mask ?? null, digits, { kind: kit.scrap ? null : kitName, emblems, sootMap });
    if (outline && !burnt) Object.assign(material, { stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }); // markUnit: a visible pixel of a live unit
    const levels = kit.levels.map((parts, level) => partGeometries(parts).map((g, i) =>
      makePool(g, material, `${burnt ? 'wrecks' : 'tanks'} ${kitName} ${side} ${level === 0 ? 'near' : level === kit.levels.length - 1 ? 'far' : 'mid'} ${i}`, outline && !burnt)));
    look = { material, levels };
    lookOf.set(key, look);
    return look;
  }
  for (const kind of KINDS) for (const side of [0, 1]) for (const burnt of [false, true]) lookFor(kind, kits.get(kind), side, burnt);
  // Pack at every render with its camera; update and setWrecks only pack themselves without the hook (repack).
  const renderHook = stage.onRender?.((camera) => packAll(camera)) ?? null;
  const repack = () => { if (!renderHook) packAll(); };
  for (const kind of SCRAP_KINDS) lookFor(kind, kits.get(kind), null, true);

  const _cam = new THREE.Vector3(), _at = new THREE.Vector3(), _edges = [0, 0]; // _edges: a three-level model's switches
  /** Puts tank `t`'s parts at its LOD level into their pools when it is on screen (and its outline), and into the casters when it is a mover. */
  function packTank(t) {
    if (camRef) {
      _at.setFromMatrixPosition(t.lod.matrixWorld);
      const d = _cam.distanceTo(_at) / camRef.zoom;
      if (t.levels.length === 3) { // an lod3: near, medium, far (#238), each switch with its own band
        const debug = lodDistance === 0 || lodDistance === Infinity; // setLodDistance(0 | Infinity): far only, near only, for every kind
        _edges[0] = debug ? lodDistance : lod3Mid; _edges[1] = debug ? lodDistance : lod3Far;
        t.level = lodLevels(d, t.level, _edges, LOD_HYSTERESIS);
      } else t.level = lodLevel(d, t.level, lodDistance, LOD_HYSTERESIS);
    }
    const nodes = t.levels[t.level], pls = t.look.levels[t.level];
    const shown = !cull || _frustum.intersectsSphere(_sphere.copy(t.bounds).applyMatrix4(t.lod.matrixWorld));
    if (t.removeMover && t.casts) {
      for (let k = 0; k < nodes.length; k++) {
        const c = pls[k].caster;
        if (!c || nodes[k].userData.off) continue;
        const i = pack.put(c, c.cap);
        if (i >= 0) c.mesh.instanceMatrix.array.set(nodes[k].matrixWorld.elements, i * 16);
      }
    }
    if (!shown) return;
    const occ = t.occ > 0 ? TINTS[t.occ] : null;
    for (let k = 0; k < nodes.length; k++) {
      if (nodes[k].userData.off) continue; // a Mule's piece that is not drawn now (mule_view.js)
      const pool = pls[k], i = pack.put(pool, pool.cap);
      if (i < 0) continue;
      const a = pool.geometry.attributes;
      pool.mesh.instanceMatrix.array.set(nodes[k].matrixWorld.elements, i * 16);
      a.aTankBake.array.set(t.bakeV, i * 4);
      const look = a.aTankLook.array, plate = a.aTankPlate.array, o = i * 4;
      look[o] = t.mud; look[o + 1] = t.char; look[o + 2] = t.fade; look[o + 3] = t.memory;
      plate[o] = t.number; plate[o + 1] = t.logoOn; plate[o + 2] = t.sootN ? t.sootRow : -1; plate[o + 3] = 0; // no soot yet: the shader skips the lookups
      if (occ && pool.outline) {
        const op = pool.outline, j = pack.put(op, op.cap);
        if (j < 0) continue;
        op.mesh.instanceMatrix.array.set(nodes[k].matrixWorld.elements, j * 16);
        occ.toArray(op.geometry.attributes.aTint.array, j * 3);
      }
    }
  }
  /** Packs every drawn tank, wreck and towed wreck into the pools and casters (header), for `camera` (null: no culling, the last LOD). */
  function packAll(camera = null) {
    cull = !!camera;
    if (camera) {
      camRef = camera;
      _cam.setFromMatrixPosition(camera.matrixWorld); // three.js has updated it for this render
      _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    }
    for (let attempt = 0; attempt < 8; attempt++) {
      pack.begin();
      for (const map of both) for (const t of map.values()) if (t.lod.visible) packTank(t);
      if (pack.end()) break;
      for (const p of pack.overflow) growPool(p);
    }
    for (let k = 0; k < pools.length; k++) {
      const p = pools[k], m = p.mesh;
      m.count = p.n;
      m.visible = p.n > 0;
      if (p.n === 0) continue;
      m.instanceMatrix.needsUpdate = true;
      for (let q = 0; q < p.attrs.length; q++) p.geometry.attributes[p.attrs[q][0]].needsUpdate = true;
    }
  }

  /** A tank's pose hierarchy (an LOD of the near and the far parts, never drawn) and its per-tank values; `burnt` a wreck's. */
  function buildTank(unit, burnt = false) {
    const kitName = kits.has(unit.kind) ? unit.kind : 'light';
    const kit = kits.get(kitName);
    const look = lookFor(kitName, kit, kit.scrap ? null : unit.side, burnt);
    const lod = new THREE.Object3D();
    lod.name = `${burnt ? 'wreck' : 'tank'} ${unit.id}`;
    const pivots = [];
    const meshes = [];
    const levels = [];
    const jibs = [], hooks = [], pods = [], legs = [], mules = [], rigs = [], aa = [], arms = [], uavs = [], jammers = [];
    for (const parts of kit.levels) {
      const hull = new THREE.Mesh(parts.hull, hiddenMaterial);
      const nodes = [hull]; // in partGeometries' order
      let top = null; // scrap has no turret
      if (parts.top) {
        top = new THREE.Mesh(parts.top, hiddenMaterial); // turret and gun, turning about the turret node
        top.position.copy(parts.turretAt);
        hull.add(top);
        nodes.push(top);
      }
      if (parts.jib && unit.kind === 'artillery') { // the Scorpion's launcher pod, pitching about its rear end (story 01)
        const pod = new THREE.Mesh(parts.jib, hiddenMaterial);
        pod.position.copy(parts.gunAt);
        top.add(pod);
        pods.push(pod); nodes.push(pod);
      } else if (parts.jib) {
        const jib = new THREE.Mesh(parts.jib, hiddenMaterial); // the crane jib, pitching about the mantlet
        jib.position.copy(parts.gunAt);
        top.add(jib);
        const hook = new THREE.Object3D();
        hook.position.set(HOOK.fwd, HOOK.up, 0);
        jib.add(hook);
        jibs.push(jib); hooks.push(hook); nodes.push(jib);
      }
      for (const l of parts.legs ?? []) { // its stabiliser legs, turning about the hull's length axis at their hinges
        const leg = new THREE.Mesh(l.geometry, hiddenMaterial);
        leg.position.copy(l.at);
        leg.userData.out = l.at.z < 0 ? -1 : 1; // the foot swings away from the hull (glTF z is minus Blender's y)
        hull.add(leg);
        legs.push(leg); nodes.push(leg);
      }
      if (parts.arm) { // the Viper's arm (#262), turning about its hinge on the hull; the launcher (top) rides on its tip (atgm_pose.js)
        const arm = new THREE.Mesh(parts.arm.geometry, hiddenMaterial);
        arm.position.copy(parts.arm.at);
        arm.userData.top = top; arm.userData.topAt = parts.turretAt;
        hull.add(arm);
        arms.push(arm); nodes.push(arm);
      }
      if (parts.mule) mules.push(buildMule(parts.mule, hull, top, nodes, hiddenMaterial));
      if (parts.rig) rigs.push(buildRig(parts.rig, hull, top, nodes, hiddenMaterial));
      if (parts.aa) aa.push(buildAirDefence(parts.aa, hull, nodes, hiddenMaterial));
      if (parts.uav) uavs.push(buildUav(parts.uav, hull, nodes, hiddenMaterial));
      if (parts.jammer) jammers.push(buildJammer(parts.jammer, hull, nodes, hiddenMaterial));
      meshes.push(...nodes);
      if (top) pivots.push(top);
      lod.add(hull);
      levels.push(nodes);
    }
    if (mules.length) showUpgrade(mules, isUpgraded(unit));
    lod.updateMatrixWorld(true);
    if (!kit.bounds) { // the kind's bounding sphere in the hull's frame, wide enough for the turret, jib, pod and legs to turn
      if (jammers.length) { poseJammer({ jammers: [jammers[0]] }, 1); lod.updateMatrixWorld(true); } // the Bat: wide enough for the raised masts (10.6 m high, 8.75 m across)
      const box = new THREE.Box3().setFromObject(lod.children[0]);
      if (jammers.length) { poseJammer({ jammers: [jammers[0]] }, 0); lod.updateMatrixWorld(true); box.union(new THREE.Box3().setFromObject(lod.children[0])); }
      kit.bounds = box.getBoundingSphere(new THREE.Sphere());
      kit.bounds.radius += 1.5; // (the Mule's arms reach 2 m out over the side: within it, its crane makes the sphere)
      const rig = kit.levels[0].rig;
      if (rig) { // the Heron's long barrel turned aft, or the Rhino's gun raised: round the turret's pivot as far as its gun reaches
        const b = rig.rest.boundingBox, reach = Math.max(b.max.length(), b.min.length()) + 0.5;
        kit.bounds.radius = Math.max(kit.bounds.radius, kit.bounds.center.distanceTo(kit.levels[0].turretAt) + reach);
      }
    }
    return {
      id: unit.id, side: unit.side, kind: unit.kind, lod, levels, look, level: levels.length - 1, bounds: kit.bounds, pivots, jibs, pods, legs, mules, rigs, rig: rigs.length && !burnt ? createRigState() : null, aa, arms, launchAt: -Infinity, uavs, jammers, hook: hooks[0] ?? null, cable: null, meshes, size: kit.size,
      radius: kit.scrap || RULES[unit.kind] ? bodyRadiusOf(unit.kind) : 3, scrap: !!kit.scrap, drawn: new THREE.Vector3(), heading: 0, sootN: 0,
      removeMover: null, occ: 0, shotAt: 0, // shotAt: wall time (s) of a Beetle's last shot, for its recoil dip (#143)
      casts: true, castK: 1, // #133: casts a real shadow now (casterCap); castK eases 1 -> 0 as it drops it, and the blob darkens by it
      // the per-tank values of the instance attributes (the material's own uniforms before #131)
      bakeV: [0, 0, 1, 1], mud: 0, char: burnt ? (kit.scrap ? SCRAP_CHAR : 1) : 0, fade: 1, memory: 0,
      number: kit.mask && digits ? plateNumber(unit, burnt) : -1, // Task 9: wrecks none
      logoOn: burnt ? 0 : 1, // #111: a wreck shows no logo
      sootRow: burnt ? -1 : sootRow(),
    };
  }

  function disposeTank(t) {
    setMover(t, false);
    if (t.cable) group.remove(t.cable); // the geometry and material are shared
    freeSootRow(t.sootRow);
    t.sootRow = -1;
  }

  function setMover(t, on) {
    if (on === !!t.removeMover) return;
    if (on) {
      t.removeMover = stage.addMover(t.lod); // the movers' map is fitted round its pose meshes; the pools draw it into the map
    } else {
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
    const wall = performance.now() / 1000; // a Beetle's recoil dip and a Mule's arms run on the wall clock (view only)
    const dt = Math.min(0.1, Math.max(0, wall - lastWall));
    lastWall = wall;
    welds.length = 0; working = false; rigging = false; coilList.length = 0;
    const seen = _seen; // reused
    seen.clear();
    for (const u of units) {
      if (!(u.hp > 0)) continue;
      seen.add(u.id);
      let t = tanks.get(u.id);
      if (t && (t.side !== u.side || t.kind !== u.kind)) { disposeTank(t); t = null; }
      if (!t) { t = buildTank(u); tanks.set(u.id, t); }
      const pose = tankPose(u, alpha, heightAt, t.size, _pose);
      t.lod.position.set(pose.x, pose.y - (t.shotAt ? recoilDip(wall - t.shotAt) : 0), pose.z); // the pools take the dip from the lod's matrix
      _q.setFromUnitVectors(_up, _n.set(pose.normal.x, pose.normal.y, pose.normal.z));
      _qy.setFromAxisAngle(_up, -pose.heading); // the sim's heading is atan2(dz, dx), the model's front +X
      t.lod.quaternion.copy(_q).multiply(_qy);
      for (const p of t.pivots) p.rotation.y = -(pose.turret - pose.heading);
      const tp = towedPose(u, alpha, _tp);
      // How far the crane has swung round to its load (1: pointing at it). Just after a pick-up it
      // is still turning (turretRate), so the jib lowers and the cable shows only as it comes round.
      const lifting = tp !== null && tp.lift < 1;
      const align = tp ? (lifting ? Math.min(1, tp.lift / LIFT_LAG) : Math.max(0, Math.cos(pose.turret - Math.atan2(tp.z - pose.z, tp.x - pose.x)))) : 0;
      t.lod.visible = !(u.exit && (u.exit.hid & 1));
      if (t.pods.length || t.legs.length) poseArtillery(t, unfoldOf(u)); // the Scorpion unfolds (story 01)
      if (t.arms.length) poseAtgm(t, unfoldOf(u), -(pose.turret - pose.heading), wall - t.launchAt); // the Viper's arm and launcher (#262)
      if (t.jibs.length) { const droop = -TOW_JIB * align * (align ? jibRoom(pose.turret - pose.heading) : 0); for (const j of t.jibs) j.rotation.z = droop; } // the crane: the jib hangs down over the load while towing (not while it still swings over the cab and the arms)
      if (t.mules.length) poseMule(t, u, pose.x, pose.z, pose.heading, dt); // its arms and reel (#241)
      if (t.rig) { // the Heron's and the Rhino's moving parts (unit_rigs.js); before t.drawn moves on: its speed is from the drawn positions
        const step = Math.hypot(pose.x - t.drawn.x, pose.z - t.drawn.z), speed = dt > 0 && step < 5 ? step / dt : 0; // (a jump of 5 m is a new place, not a drive)
        if (stepRig(t.rig, t.kind, u, speed, -(pose.turret - pose.heading), dt, wall)) rigging = true;
        poseRigs(t.rigs, t.kind, t.rig);
      }
      if (t.aa.length) t.dark = darkAt(blackouts, t.drawn.x, t.drawn.z); // issue #264: a Mantis in a Bat's dark circle: its radar stops
      if (t.aa.length && poseAirDefence(t, unfoldOf(u), pose.heading, pose.turret, dt, wall)) working = true; // the Mantis (#246): legs, radar, launcher, trailer
      if (t.uavs.length && poseUav(t, unfoldOf(u), u.aboard)) working = true; // the Kestrel (#263): its banks and the drones still in them
      if (t.jammers.length && poseJammer(t, unfoldOf(u))) working = true; // the Bat (#264): its masts rise and lean
      t.lod.updateMatrixWorld(true);
      if (t.jammers.length && blackouts?.length && t.lod.visible) coilGlow(t); // the pose meshes are not in the scene: their frames (the pools' matrices) are kept here
      if (t.mules.length && !t.mulePose.rest) {
        working = true;
        if (t.mulePose.spark > 0 && t.lod.visible) welds.push(weldOf(t));
      }
      t.drawn.set(pose.x, pose.y, pose.z);
      t.heading = pose.heading;
      if (outline && camRef && ((frameNo + t.id) & 3) === 0) { // what is in front of it, a few times a second: the outline is drawn only behind a tree, bush, rock or building
        const inBay = !!u.exit || !!hqAt(pose.x, pose.z);
        camPos.setFromMatrixPosition(camRef.matrixWorld);
        t.occ = inBay ? 0 : occluderOf(pose.x, pose.y + 1.5, pose.z);
      }
      if (t.sootN && u.hp >= (RULES[u.kind]?.hp ?? Infinity)) clearSoot(t.id); // repaired (src/sim/repair.js): hp back at max clears the soot
      const b = bakeAt(level, pose.x, pose.z, _bk);
      t.bakeV[0] = pose.y; t.bakeV[1] = b.clear; t.bakeV[2] = b.sun; t.bakeV[3] = b.sky;
      t.mud = MUD_DARK * Math.min(1, Math.max(0, u.mud ?? 0));
      t.fade = fadeOf ? fadeOf(u.id) : 1;
      t.memory = u.memory ? 1 : 0;
      t.sky = b.sky;
      if (tp) {
        const w = _tw; // reused; buildTank and poseWreck keep nothing of it
        w.id = u.tow.id; w.side = u.tow.side; w.kind = u.tow.kind; w.x = tp.x; w.z = tp.z; w.heading = tp.heading; w.turret = tp.turret;
        if (t.hook) { // the load hangs from the hook: it follows the crane's slew (the sim's pose is for a crane straight behind), eased in as the lift starts
          t.lod.updateMatrixWorld(true);
          t.hook.getWorldPosition(_hook);
          t.lod.worldToLocal(_hl.copy(_hook));
          const top = (t.pivots[0] ?? t.meshes[0]).position, reach = Math.hypot(_hl.x - top.x, _hl.z - top.z);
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
    selectCasters(view);
    repack();
    coils?.update(coilList);
    drawGround();
  }

  const welds = []; // the torches that burn now (welds below)
  let working = false, lastWall = 0; // a Mule's arms or reel moved in the last update
  let rigging = false; // a Heron's or Rhino's parts moved in the last update (unit_rigs.js stepRig)
  /** A burning torch's record {x, y, z, k, floor}: its tip in the world, how hard it burns, the ground under it. One per tank, reused. */
  /** The glow of Bat `t`'s coils (issue #264): rising through its charge, full at the pulse, out within a second (the spec's "Second by second"). */
  function coilGlow(t) {
    let level = 0;
    for (const b of blackouts) {
      if (b.bat !== t.id) continue;
      if (blackoutT < b.pulse) level = 0.25 + 0.75 * Math.min(1, Math.max(0, (blackoutT - b.start) / Math.max(1e-3, b.pulse - b.start)));
      else level = Math.max(0, 1 - (blackoutT - b.pulse));
    }
    if (!(level > 0)) return;
    const rig = t.jammers[0];
    for (const name of ['coil_l', 'coil_r']) {
      const c = coilPool[coilList.length] ?? (coilPool[coilList.length] = { x: 0, y: 0, z: 0, level: 0 });
      rig[name].getWorldPosition(_at);
      c.x = _at.x; c.y = _at.y; c.z = _at.z; c.level = level * (0.85 + 0.15 * Math.sin(blackoutT * 30 + c.x)); // a little crackle
      coilList.push(c);
    }
    working = true;
  }

  function weldOf(t) {
    const w = t.weld ?? (t.weld = { x: 0, y: 0, z: 0, k: 0, floor: 0 });
    t.mules[0].tip.getWorldPosition(_at);
    w.x = _at.x; w.y = _at.y; w.z = _at.z; w.k = t.mulePose.spark; w.floor = t.lod.position.y;
    return w;
  }

  const _atgm = emptyAtgmPose(), _atgmIn = { unfold: 0, launcher: 0, sinceLaunch: undefined };
  /** The Viper's arm and launcher for `unfold` 0..1, the launcher's aim against the hull and the seconds since its last missile (atgm_pose.js). */
  function poseAtgm(t, unfold, launcher, sinceLaunch) {
    _atgmIn.unfold = unfold; _atgmIn.launcher = launcher; _atgmIn.sinceLaunch = sinceLaunch;
    const p = atgmPose(_atgmIn, _atgm);
    for (const a of t.arms) {
      a.rotation.z = p.arm.z;
      const top = a.userData.top;
      top.position.set(a.userData.topAt.x + p.turret.dx, a.userData.topAt.y + p.turret.dy, a.userData.topAt.z);
      top.rotation.y = p.turret.y; top.rotation.z = p.turret.z; // (the caller updates the frames)
    }
  }

  const _art = {};
  /** The Scorpion's legs and pod for `unfold` 0..1 (artillery_pose.js); a wreck keeps 0: pod down, legs folded. */
  function poseArtillery(t, unfold) {
    const p = artilleryPose(unfold, _art);
    for (const pod of t.pods) pod.rotation.z = p.pitch;
    for (const leg of t.legs) leg.rotation.x = leg.userData.out * LEG_SWING * p.legs; // (the caller updates the frames)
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
    if (!t) return;
    if (!(dx || dz)) { const a = rand() * 2 * Math.PI; dx = Math.cos(a); dz = Math.sin(a); } // a hidden shooter's hit carries no way (vision.js maskEvent, #167): any side
    t.lod.updateMatrixWorld(true);
    const hull = t.meshes[0], top = t.pivots[0] ?? hull; // the Mantis has no turret pivot (airdefence_view.js)
    const onTop = rand() < 0.4;
    const part = onTop ? top : hull;
    // Direction of travel and the centre in the part's frame (the shell is aimed at the hull's centre).
    const d = part.worldToLocal(_sv.set(x + dx, y, z + dz)).sub(part.worldToLocal(_sd.set(x, y, z)));
    const dl = Math.hypot(d.x, d.z) || 1;
    d.x /= dl; d.z /= dl;
    // Out to the surface against the travel: the hull a box of the model's size, the turret a round.
    const k = onTop ? t.size.width * 0.32 : Math.min(t.size.length / 2 / (Math.abs(d.x) || 1e-3), t.size.width / 2 / (Math.abs(d.z) || 1e-3));
    const c = part.worldToLocal(_sc.set(x, y, z));
    if (t.sootRow < 0) return;
    const o = (t.sootRow * SOOT_MAX + (t.sootN % SOOT_MAX)) * 4; // the mark's texel in the tank's row of the soot texture
    const r = SOOT_RADIUS[0] + (SOOT_RADIUS[1] - SOOT_RADIUS[0]) * rand();
    // 0.8 of the way out: the mark spreads over the roof edge and the side
    sootData[o] = c.x - d.x * k * 0.8;
    sootData[o + 1] = onTop ? 0.6 + 0.3 * rand() : c.y + 0.1 + 0.5 * rand();
    sootData[o + 2] = c.z - d.z * k * 0.8;
    sootData[o + 3] = onTop ? -r : r;
    sootMap.value.needsUpdate = true;
    t.sootN++;
  }
  let recoilUntil = 0; // wall time (s) until which a Beetle's recoil dip runs (animating)
  /**
   * The 'hit' events of `events` that struck a live tank leave their soot marks; a Beetle's shot (lob, #143) dips the truck. A Heron's or Rhino's
   * shot, a wreck pushed and a pine felled near a Rhino move their rigs (unit_rigs.js).
   */
  function onHits(events) {
    const now = performance.now() / 1000;
    for (let k = 0; k < events.length; k++) {
      const e = events[k];
      if (e.type === 'hit' && e.damage > 0 && e.id > 0) scorch(e.id, e.x, e.y, e.z, e.dx, e.dz);
      else if (e.type === 'shot') {
        const t = tanks.get(e.id);
        if (e.aa) { if (t) { t.aaShotAt = now; recoilUntil = Math.max(recoilUntil, t.aaShotAt + AA_KICK_TIME); } } // a Mantis launch (#246): the launcher kicks (airdefence_pose.js KICK)
        else if (t?.rig) { rigShot(t.rig, e, now); recoilUntil = Math.max(recoilUntil, now + 0.1); } // its own recoil (stepRig keeps the view busy)
        else if (t && e.lob) { t.shotAt = now; recoilUntil = t.shotAt + RECOIL_DIP.time; }
        else if (t?.kind === 'atgm') { t.launchAt = now; recoilUntil = Math.max(recoilUntil, t.launchAt + 0.5); } // a Viper's launch (#262): the launcher nods (by the shooter's kind: no event field needed online)
      } else if ((e.type === 'wreckMoved' || e.type === 'felled')) {
        for (const t of tanks.values()) {
          if (t.kind !== 'breaker' || !t.rig) continue;
          if (e.type === 'wreckMoved') rigWreckMoved(t.rig, t.drawn.x, t.drawn.z, e.x, e.z, now);
          else rigFelled(t.rig, t.drawn.x, t.drawn.z, t.heading, e.x, e.z, now);
        }
      }
    }
  }
  /** Cleans tank `id` of soot (it was repaired). */
  function clearSoot(id) {
    const t = tanks.get(id);
    if (!t) return;
    if (t.sootRow >= 0) {
      for (let i = 0; i < SOOT_MAX; i++) sootData[(t.sootRow * SOOT_MAX + i) * 4 + 3] = 0;
      sootMap.value.needsUpdate = true;
    }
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

  // #133: on the phone presets (opts.shadowCap, else TANK_SHADOW_CAP[opts.preset]) only the live tanks nearest the camera focus keep a real shadow
  // when many are in view (tank_instances.js createCasterSelect); a tank without one keeps its blob, eased darker (castK).
  const casterCap = opts.shadowCap ?? TANK_SHADOW_CAP[opts.preset] ?? null;
  const casterSelect = createCasterSelect(casterCap);
  const _cands = [];
  let castAt = 0;
  function selectCasters(view) {
    if (!casterCap) return;
    const now = performance.now(), dt = castAt ? Math.min(0.1, (now - castAt) / 1000) : 0;
    castAt = now;
    _cands.length = 0;
    for (const t of tanks.values()) {
      if (!t.removeMover || !view) { t.casts = true; t.castK = 1; continue; } // not in view, or no focus: every tank casts, as before
      if (!t.lod.visible || t.memory) { t.casts = true; continue; } // hidden in a bay, or a fog ghost: no slot taken from a visible tank
      const c = t.cand ??= { id: t.id, d: 0, cast: true, t }; // one record per tank: no garbage per frame
      c.d = Math.hypot(t.drawn.x - view.x, t.drawn.z - view.z);
      _cands.push(c);
    }
    casterSelect.select(_cands);
    const step = dt / BLOB_FADE_S;
    for (let i = 0; i < _cands.length; i++) {
      const c = _cands[i], t = c.t;
      t.casts = c.cast;
      t.castK = t.casts ? Math.min(1, t.castK + step) : Math.max(0, t.castK - step);
    }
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
    _wu.x = w.sx ?? w.x; _wu.z = w.sz ?? w.z; _wu.heading = w.heading ?? 0; _wu.turret = w.turret ?? w.heading ?? 0; // sx, sz: sliding after a push (online_view.js); the turret was behind this comment before #179 (every wreck took the last one's turret)
    const pose = tankPose(_wu, 1, heightAt, t.size, _wp);
    const sink = t.scrap ? SCRAP_SINK : WRECK.sink;
    t.lod.position.set(pose.x, pose.y - sink + rise, pose.z);
    _q.setFromUnitVectors(_up, _n.set(pose.normal.x, pose.normal.y, pose.normal.z));
    _qy.setFromAxisAngle(_up, -pose.heading);
    const lr = wreckSign(w.id, 3) * WRECK.roll, lp = wreckSign(w.id, 7) * WRECK.pitch; // lying tilt; in tow: front up, blended in while it is lifted
    _qt.setFromEuler(lift ? _e.set(lr * (1 - blend), 0, lp + (lift - lp) * blend) : _e.set(lr, 0, lp));
    t.lod.quaternion.copy(_q).multiply(_qy).multiply(_qt);
    for (const p of t.pivots) { p.rotation.set(wreckSign(w.id, 11) * WRECK.turretTilt, -(pose.turret - pose.heading), -0.03); }
    if (t.arms.length) { poseAtgm(t, WRECK_UNFOLD, 0); for (const p of t.pivots) p.rotation.x = wreckSign(w.id, 11) * WRECK.turretTilt; } // a Viper's wreck: the arm half up (#262)
    if (t.uavs.length) poseUav(t, UAV_WRECK_UNFOLD, WRECK_ABOARD); // a Kestrel's wreck: the banks half open, two burnt drones left (#263)
    if (t.jammers.length) poseJammerWreck(t); // a Bat's wreck: one mast up and leaning, the other folded (#264)
    t.lod.updateMatrixWorld(true);
    t.drawn.set(pose.x, pose.y, pose.z);
    t.heading = pose.heading;
    const b = bakeAt(level, pose.x, pose.z, _bw);
    t.bakeV[0] = pose.y - sink; t.bakeV[1] = b.clear; t.bakeV[2] = b.sun; t.bakeV[3] = b.sky;
    t.mud = MUD_DARK * 0.4;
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
        const x = list[i].sx ?? list[i].x, z = list[i].sz ?? list[i].z;
        if (t && (t.wx !== x || t.wz !== z)) { poseWreck(t, list[i]); t.wx = x; t.wz = z; shoved = true; }
      }
      if (same) { if (shoved) { updateMovers(); repack(); drawGround(); } return; }
    }
    let changed = false;
    const seen = new Set();
    for (const w of list) {
      seen.add(w.id);
      if (!wrecks.has(w.id)) { wrecks.set(w.id, buildWreck(w)); changed = true; }
    }
    for (const [id, t] of wrecks) if (!seen.has(id)) { disposeTank(t); wrecks.delete(id); changed = true; }
    if (changed) { updateMovers(); repack(); drawGround(); }
  }

  function drawGround() {
    if (blobs) {
      let i = 0;
      for (const map of both) for (const t of map.values()) {
        if (i >= BLOB_MAX) break;
        blobs.blob.setXYZW(i, t.drawn.x, t.drawn.z, t.heading, (t.wreck ? WRECK.blob : BLOB.strength * (1 + BLOB_NO_CAST * (1 - t.castK))) * (0.7 + 0.3 * (t.sky ?? 1)));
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
    for (const id of selection) { // #172: last, so a full vertex budget drops range rings and never the marks above
      const t = tanks.get(id);
      if (!t) continue;
      rangeRings(t.kind, _rr); // how far it fires, and how near it can not
      m.rangeRings(t.drawn.x, t.drawn.z, _rr.max, _rr.min);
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
    /** The camo tones are shared by every tank material of the page: this view's again after the journey's hangar set its own (#267). */
    claim,
    /** The fog's fade source: fn(id) -> alpha 0..1, or null (every tank fully shown). */
    setFade(fn) { fadeOf = fn; },
    /**
     * The near-to-far switch in metres (#117: by size on screen, props_layout.js tankLodDistanceFor; main.js sets it at
     * every resize), for every tank and wreck now and later. Debug: 0 far models only, Infinity near models only.
     */
    setLodDistance(d) {
      lodDistance = d;
      repack();
    },
    get lodDistance() { return lodDistance; },
    /**
     * The switches in metres of a kind with an lod3 (#238; main.js sets them, props_layout.js lod3DistancesFor, by size on
     * screen): near to medium at `mid`, medium to far at `far`, `mid` < `far`. Kinds with two levels ignore them (setLodDistance).
     */
    setLod3Distances(mid, far) {
      lod3Mid = mid; lod3Far = far;
      repack();
    },
    /**
     * For prewarm.js (#117): nothing to add since #131. Every pool (each kind, side, look and LOD level, and the
     * outline pools) is made with the view and stays in `group`, hidden while empty, so compiling the scene compiles
     * their programs (and their depth programs: the pools cast) before the first tank appears. An empty group.
     */
    prewarmRoot() {
      warmRoot ??= new THREE.Group();
      return warmRoot;
    },
    /** The Bats' rings (issue #264; protocol.js decodeBlackout or blackoutsShown) at match time `t`: a Mantis in a dark one stops its radar, a Bat's coils glow while it charges. */
    setBlackouts(list, t = 0) { blackouts = list; blackoutT = t; },
    /** The selected tank ids (selection rings; their routes show). */
    setSelection(ids) {
      selection = new Set(ids);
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
     * the attack ring on that tank, dashed while its `sight` is false.
     */
    showRoutes(units) {
      routeCount = 0; attackCount = 0;
      for (const u of units) {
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
    /** The Mules' torches that burn in this frame (#241): [{x, y, z, k: 0..1, floor}], for combat_view.js setWelds. The list is the view's own: read it, do not keep it. */
    welds,
    /** True while a mark animates, a Beetle dips from its recoil or a Mule's arms or reel move (the page keeps drawing). */
    get animating() { return working || rigging || orders.length > 0 || performance.now() / 1000 < recoilUntil; },
    scorch, onHits, clearSoot,
    dispose() {
      for (const t of tanks.values()) disposeTank(t);
      tanks.clear();
      for (const t of wrecks.values()) disposeTank(t);
      wrecks.clear();
      for (const t of towed.values()) disposeTank(t);
      towed.clear();
      renderHook?.();
      cableGeo?.dispose(); cableMat?.dispose();
      for (const p of pools) { group.remove(p.mesh); p.mesh.dispose(); p.geometry.dispose(); }
      for (const look of lookOf.values()) look.material.dispose();
      silhouette?.dispose(); hiddenMaterial.dispose(); sootMap.value?.dispose();
      for (const o of [marks?.mesh, blobs?.mesh]) if (o) { o.geometry.dispose(); o.material.dispose(); group.remove(o); }
    },
  };
}
