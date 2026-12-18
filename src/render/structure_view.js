// Placed buildings on the page (story 09): the structures this side knows of, the placement ghost and the selection
// outline (the placement squares: placement_view.js).
// Driven by plain data each frame (online_game.js). A kind with a model (STRUCTURE_MODEL: the Workshop, #241, power_buildings.py, and the turrets,
// story 05, buildings.py, both in tools/blender/kit) is drawn with it in the tank material (the neutral building paint, issue #111; uChar for the ruin); any other kind,
// and a model kind until its model has arrived, is a box of its footprint and height in the building paint (the item is
// made again when the model arrives).
//   - Workshop (workshopLook): node `lvl2` (the annex, rocket rack, crane mast) shows at level 2 and while upgrading,
//     cut by its own clip plane rising with `upgrade`; `crane_arm` shows, in every level, once lvl2 stands, and swings (peak ARM_RATE rad/s) while
//     the Rocket rack is bought; a second scaffold stands over the yard strip with dust at its foot while upgrading; the cached sun map
//     is drawn again once at level 2 (lvl2 then casts). The roller doors `door_build` and `door_repair` roll up
//     (scale along y from their top edge) in RULES.doorTime from update's `doors` (Map id -> [build, repair] flags, as
//     doors.js doorWanted). `lights` (the lit glass) shows while it has power (power_look.js powerLook), with its green lamp, `lights_lvl2` too once level 2
//     stands; `flag` as the Tank Works'. `opening_repair` is the repair door's dark opening on a whole wall: a model without it and without
//     door_repair shows no hole (#242). Doors and the upgrade scaffold cast no shadow; arm and flag are movers (a live shadow).
//     Story 01, the Rocket rack (Workshop level 3, bought from level 2 with the same `upgrade` 0..1): a code-made frame with three
//     launcher pods on the annex roof (rackGeometry), rising out of it (scale in y) with the crane swinging and the yard scaffold up;
//     on both models (the far one gets rackGeometry(true): the frame and the pods, no posts or tube faces), so it shows at every LOD.
//   - Tank Works, level 2 (issue #249; workshopLook, as the Workshop's lvl2): node `lvl2` (the heavy bay over the back of the crane yard and its flue) shows
//     at level 2 and while upgrading, cut by its own clip plane rising with `upgrade` to BAY.top; a scaffold stands round the bay with dust at its foot while
//     upgrading; once level 2 stands it casts (a static caster, the cached sun map drawn again once).
//   - Tank Works and Plant (power_look.js, issue #234): nodes `lights` (the lit glass, unlit, only while it works), `flag` (the side's colour and logo, a mover
//     that swings), on the Tank Works the roller doors as the Workshop's and the crane (`crane_bridge`, `crane_trolley`, movers), which rolls while it has
//     power and stops where it is without. dress(combat, camera) hands what stands apart from the model on: the steam or smoke of every one at work, its
//     green lamp (signal_lamps.js) and the burst of one that falls. Remembered under the fog: the lights as last seen, nothing that moves.
//     Their height in the sim's table is the models', so the rising cut reaches the top.
//   - Turrets (STRUCTURES gun; models turret_gun / turret_rocket, nodes `base` and `head`): the head yaws about its node origin to the sim's
//     `turret` angle (a world angle, as a tank's), eased at TURN_VIEW rad/s so the snapshots' steps do not show; a 'shot' event of the turret
//     (onEvents) kicks the head back (RECOIL metres, easing out in RECOIL_TIME) and a rocket head tips to the launch pitch (launchPitch) and
//     settles at IDLE_PITCH. A ruin's head droops (RUIN_DROOP). Selected, a ring on the ground (draped) at its range.
//   - Construction: a clip plane rises from the floor to the roof with `built` (the box is cut off above it, its
//     shadow too), a scaffold of thin poles (generated here) stands round the footprint and a little dust rises at
//     its foot until it is done. While it is built it is a mover (stage.addMover: the cached sun map is not redrawn
//     every frame); at `finished` it becomes a static caster and the cached map is drawn again, once, and again once
//     at `destroyed`.
//   - Ruin, a kind with a ruin model (model_files.js RUINS: the Plant, the Tank Works, the turrets): the standing model sinks into it inside the burst
//     (ruin_fall.js), its shadow with it. Until that model has loaded, and for every other kind, the ruin is:
//     the paint darkened (x RUIN_DARK), sunk RUIN_SINK and tilted RUIN_TILT, with a few rubble props
//     (assets/models/rubble_a, rubble_b) round it; the soot mark is the soot map's.
//   - LOD at LOD_DISTANCE (300 m), as the props and the bases: beyond it only the box (no scaffold, dust or rubble). A model with an
//     lod3 (model_files.js LOD3, #238) has a medium level from setLod3Distances' mid to its far (by size on screen), each switch with a 5 % band, at setLod3Distances.
//   - HQ: its model, doors and launcher are drawn by base_view.js; here only what stands round it (scaffold, dust, rubble, the pad and
//     the cleared props), its ghost and its selection.
//   - Ghost: the same box in the side colour, see-through (GHOST_OPACITY), unlit; its squares are placement_view.js's
//     (pale squares, rust where in the way).
//   - Selected: the footprint outline in white.
//   - Repair bay (issue #242, repair_arms.js): `lights` and `flag` as the Plant's; the four welding arms (arm_*, arm_*_upper, arm_*_fore) come to the
//     hull of the unit on the bay (update's `units`: one with repair phase 'fix' at it) over about a second and work along it (armPose) while the bay
//     has power, their torches sparking (combat_view.js setBayWelds); without power they hang still where they are and nothing burns; empty, they go back.
// Damage smoke comes from the combat view (health_bars.js smokePoints: 2 or 3 roof points per damaged building).

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { baseGroundRange, sampleHeight } from '../world/level.js';
import { propsUnder } from '../sim/structures.js';
import { createHiddenProps } from './hidden_props.js';
import { LOD_DISTANCE, LOD3_PHONE_MID, LOD3_PHONE_FAR } from './props_layout.js';
import { loadKitModel } from './props_view.js';
import { lightUniforms } from './props_view.js';
import { bakeAt } from './props_layout.js';
import { HULL_DIMS, createTankMaterial, createGroundMarks, loadTankEmblems, loadTankMasks, setBaseEmblems } from './tank_view.js';
import { armPose } from './repair_arms.js';
import { applyHaze } from './stage.js';
import { BUILDINGS, STRUCTURE_MODEL, LOD3, hasRuin, matchModelNames, maskName, ruinMaskName, ruinName } from './model_files.js';
import { POWER_MODELS, WORKSHOP_LAMP, craneAt, flagSwing, lampPulse, powerLook, worldOf } from './power_look.js';
import { createFalls } from './ruin_fall.js';
import { createSignalLamps } from './signal_lamps.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURES } from '../sim/structures.js';
import { launchPitch } from '../sim/hq_defence.js';
import { workshopLook } from './workshop_look.js';
import { rangeRings } from './range_rings.js';
import { createPlacementView } from './placement_view.js';
import { SIDES, SELECT_COLOR, BUILDING_PAINT } from '../ui/sides.js';

export const GHOST_OPACITY = 0.22; // #235: a quiet shape in the side colour; the squares on the ground say whether it fits
const RUIN_DARK = 0.25, RUIN_SINK = 0.3, RUIN_TILT = (3 * Math.PI) / 180;
const SEL_GROW = 0.4; // metres the selection outline stands off the footprint
const POLE = 0.12, POLE_GAP = 3; // metres: scaffold pole thickness, and the most between two poles along a side
const DUST = 14, DUST_RISE = 2.5, DUST_TIME = 1.6; // dust particles per site, metres they rise, seconds they live
const RUBBLE = 5; // rubble props round a ruin
const TURN_VIEW = 5, RECOIL = 0.35, RECOIL_TIME = 0.5, IDLE_PITCH = 0.2, PITCH_RATE = 1.5, PITCH_HOLD = 4, RUIN_DROOP = 0.35; // turrets: head easing (rad/s), kick (m, s), a rocket head's idle and pitch speed, seconds it holds a launch pitch, ruin droop (rad)
const DOOR_PARTS = ['door_build', 'door_repair'], DOOR_OPEN_SCALE = 0.1; // doors.js WORKSHOP_DOORS order; what is left of a door rolled up
const ARM_SWING = 0.6, ARM_RATE = 0.5; // radians the crane arm swings either way while upgrading, and its peak rate
const YARD = { v: 4, length: 14, width: 4, height: 6 }; // the Workshop's bay: the strip (v +2..+6) the annex rises on; its scaffold
const BAY = { u: -4.95, v: 4.05, length: 4.8, width: 4.4, height: 9, top: 11.4 }; // issue #249: the Tank Works' level 2 heavy bay (tools/sculta/buildings/tank_works/lod1/tank_works_lvl2.sculta): its scaffold, dust and rising cut
const RACK = { u: 1.5, y: 4.05, tilt: 0.45, pods: 3, gap: 1.75 }; // story 01, Workshop level 3: the Rocket rack on the annex roof (z 4 m in tools/sculta/buildings/workshop/lod1/workshop_lvl2.sculta) at (u, v = YARD.v); its pods tip up `tilt` rad away from the hangar
const LOD_HYSTERESIS = 0.05; // as tank_view.js: the band of a model with three levels
const DRAWN_TOP = { workshop: 8.9 }, LVL2_TOP = 9.6; // metres over the floor a model reaches where the sim's height is the walls' only (the Workshop's flag pole; its rockets): the rising cuts go that far
// #255: a kind's fall told by more than the one burst of dust: its dust over the drawn building (`top` m, not the sim's walls), then what follows it when it is
// `at` (0..1) down: where (u, v in the footprint's frame, v +4 the Workshop's bay), over what, and an explosion's size and height (combat_view.js collapse).
const FALL_BURSTS = {
  workshop: { top: 7.4, more: [
    { at: 0.02, u: 0.7, v: -1.95, length: 8, width: 6, height: 7, blast: 0.8, lift: 5 }, // the roof
    { at: 0.25, u: -1, v: 4, length: 5, width: 4, height: 3, blast: 0.6, lift: 1.4 }, // the bay, with the lift
    { at: 0.5, u: 0.7, v: -1.95, length: 11, width: 7, height: 4 }, // where the roof comes down
  ] },
};
const CASTS = new Set(['base', 'lvl2', 'head', 'flag', 'crane_bridge', 'crane_trolley', 'crane_arm']); // the nodes with a shadow
const ARMS = ['lf', 'lr', 'rf', 'rr'], ARM_EASE = 1.1; // the repair bay's welding arms (repair_arms.js), and seconds they take to come to a hull or go back

const MODEL_FILES = Object.entries(STRUCTURE_MODEL).filter(([kind]) => kind !== 'hq'); // [kind, building id] of the models loaded here

/** The paint masks the structures load (tools/blender/kit, paint_mask.py): `<model>_mask` per model kind (camo, markings, wear), and those of the ruins that are models of their own. */
export function structureMaskNames() {
  return [...new Set(MODEL_FILES.flatMap(([, id]) => [maskName(BUILDINGS, id, 1), ...(hasRuin(id) ? [ruinMaskName(id)] : [])]))]; // two kinds may share a model
}

/** The four corners {x, z} of footprint `f` ({x, z, heading, length, width}), grown by `grow` metres. */
function corners(f, grow = 0) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading), hu = f.length / 2 + grow, hv = f.width / 2 + grow;
  return [[hu, hv], [hu, -hv], [-hu, -hv], [-hu, hv]].map(([u, v]) => ({ x: f.x + u * c - v * s, z: f.z + u * s + v * c }));
}

/** The centre {x, z} of point (u, v) of footprint `f` in the world. */
function at(f, u, v) {
  const c = Math.cos(f.heading), s = Math.sin(f.heading);
  return { x: f.x + u * c - v * s, z: f.z + u * s + v * c };
}

/**
 * The Rocket rack (story 01, Workshop level 3), made here in the tank material's format (colour and _part per vertex): a steel frame on the
 * annex roof with three launcher pods (the building paint, _part 3) tipped up towards the yard, their six-tube faces dark (_part 5). Origin at the
 * frame's foot, so scaling it in y raises it out of the roof while it is bought. `far`: the far model's (the frame and the pods only).
 */
function rackGeometry(far = false) {
  const parts = [];
  const box = (w, h, d, m, rgb, part) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed().applyMatrix4(m);
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    parts.push(g);
  };
  const at = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const steel = [0.26, 0.27, 0.28], paint = [0.9, 0.9, 0.9], dark = [0.12, 0.13, 0.13];
  box(RACK.pods * RACK.gap + 0.4, 0.2, 2.4, at(0, 0.1, 0), steel, 5); // the frame
  for (let k = 0; k < RACK.pods; k++) {
    const x = (k - (RACK.pods - 1) / 2) * RACK.gap;
    if (!far) for (const dz of [-0.8, 0.8]) box(0.15, 0.7, 0.15, at(x, 0.45, dz * 0.9), steel, 5); // the cradle's posts
    const tip = new THREE.Matrix4().makeRotationX(-RACK.tilt), pod = at(x, 1.0, 0).multiply(tip);
    box(1.3, 0.85, 2.0, pod.clone().multiply(at(0, 0, 0)), paint, 3);
    if (!far) box(1.1, 0.65, 0.06, pod.clone().multiply(at(0, 0, 1.02)), dark, 5); // the tube face
  }
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  g.computeBoundingSphere();
  return g;
}

/** A scaffold for a footprint `length` x `width`, `height` high, in the building's frame (x along the heading): poles and two rails. */
function scaffoldGeometry(length, width, height) {
  const parts = [], hu = length / 2 + 0.5, hv = width / 2 + 0.5;
  const pole = (x, z) => parts.push(new THREE.BoxGeometry(POLE, height, POLE).translate(x, height / 2, z));
  const rail = (y, along, x, z, len) => parts.push((along ? new THREE.BoxGeometry(len, POLE, POLE) : new THREE.BoxGeometry(POLE, POLE, len)).translate(x, y, z));
  const nu = Math.max(1, Math.ceil((2 * hu) / POLE_GAP)), nv = Math.max(1, Math.ceil((2 * hv) / POLE_GAP));
  for (let i = 0; i <= nu; i++) { const x = -hu + (2 * hu * i) / nu; pole(x, -hv); pole(x, hv); }
  for (let j = 1; j < nv; j++) { const z = -hv + (2 * hv * j) / nv; pole(-hu, z); pole(hu, z); }
  for (const y of [height * 0.45, height * 0.95]) {
    rail(y, true, 0, -hv, 2 * hu); rail(y, true, 0, hv, 2 * hu);
    rail(y, false, -hu, 0, 2 * hv); rail(y, false, hu, 0, 2 * hv);
  }
  return mergeAll(parts);
}

/** Merges plain BufferGeometries (position, normal, index) into one. */
function mergeAll(list) {
  let nv = 0, ni = 0;
  for (const g of list) { nv += g.getAttribute('position').count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of list) {
    pos.set(g.getAttribute('position').array, ov * 3); nor.set(g.getAttribute('normal').array, ov * 3);
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k++) idx[oi + k] = ix[k] + ov;
    ov += g.getAttribute('position').count; oi += ix.length;
    g.dispose();
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('normal', new THREE.BufferAttribute(nor, 3)).setIndex(new THREE.BufferAttribute(idx, 1));
}

/**
 * @param {object} [opts] `lod3`: model_files.js LOD3's shape, which models have a third level, and `loadModel`: props_view.js loadKitModel's
 *   shape (only the tests give others)
 */
export function createStructureView(level, stage = null, terrain = null, opts = {}) {
  const group = new THREE.Group();
  group.name = 'structures';
  const unit = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  const scaffoldMat = applyHaze(new THREE.MeshLambertMaterial({ color: '#9a8f7a' })); // hazed: the fog darkens it like the ground
  const rubbleMat = applyHaze(new THREE.MeshLambertMaterial({ color: '#3a3633' })); // the ruin's rubble lies under the fog, not over it
  const dustMat = applyHaze(new THREE.PointsMaterial({ color: '#b9a888', size: 0.9, transparent: true, opacity: 0.45, depthWrite: false }));
  const padMat = applyHaze(new THREE.MeshLambertMaterial({ color: '#5e5242' })); // the levelled pad (t69): packed earth under a building on a slope
  const rubble = [null, null];
  ['rubble_a', 'rubble_b'].forEach((n, i) => loadKitModel(n).then((m) => { rubble[i] = m?.parts[0]?.geometry ?? null; }).catch(() => {}));
  let lod3Mid = LOD3_PHONE_MID, lod3Far = LOD3_PHONE_FAR; // near to medium and medium to far of a model with an lod3 (setLod3Distances); a model with two levels switches at LOD_DISTANCE
  const models = {}; // kind -> {levels: [near, far] or [near, medium, far], mask} once all its models have loaded (a mask that cannot be loaded is null: the plain paint)
  for (const [k, file] of MODEL_FILES) {
    Promise.all([...matchModelNames(BUILDINGS, file, opts.lod3 ?? LOD3).map((n) => (opts.loadModel ?? loadKitModel)(n)), loadTankMasks([maskName(BUILDINGS, file, 1)])])
      .then((all) => { const masks = all.pop(); if (all.every(Boolean)) models[k] = { levels: all, mask: masks.get(maskName(BUILDINGS, file, 1)) ?? null }; }).catch(() => {});
  }
  const ruins = {}; // kind -> {near, far, mask}: the ruin that is a model of its own, once it has loaded
  for (const [k, file] of MODEL_FILES) {
    if (!hasRuin(file)) continue;
    Promise.all([...[1, 3].map((lod) => (opts.loadModel ?? loadKitModel)(ruinName(file, lod))), loadTankMasks([ruinMaskName(file)])])
      .then(([near, far, masks]) => { if (near && far) ruins[k] = { near, far, mask: masks.get(ruinMaskName(file)) ?? null }; }).catch(() => {});
  }
  let emblems = null; // the logos' atlas, for the flags
  loadTankEmblems().then((t) => {
    emblems = t;
    setBaseEmblems(t); // the side's atlas (tank_view.js: the stickers' while it wears a look, #275)
    if (t) for (const it of items.values()) if (it.pw || it.ws) (it.pw ?? it.ws).flagMat.userData.own.uLogoOn.value = 1;
  }).catch(() => {});
  const litMat = applyHaze(new THREE.MeshBasicMaterial({ vertexColors: true })); // the lit glass: it reads as light in the shade too
  const falls = createFalls(), bursts = [], chimneys = [], lampList = [], bayWelds = [];
  const lamps = stage?.renderer ? createSignalLamps(stage) : null;
  if (lamps) group.add(lamps.group);
  const shared = lightUniforms(level);
  const hidden = createHiddenProps((id, h) => stage?.setPropHidden?.(id, h)); // every prop id hidden through the stage (the items come and go, a drop keeps them hidden)
  const items = new Map(); // id -> {lod, casters, materials, scaffold, dust, rubble, plane, floor, key, done, ruin, unmove, model, ws}
  let dustTime = 0;
  if (stage?.renderer) stage.renderer.localClippingEnabled = true;
  const shadows = stage && stage.shadows !== 'off';
  const rackShared = [null, null]; // one Rocket rack geometry for every Workshop: near, far
  const rackGeo = (far) => (rackShared[+far] ??= rackGeometry(far));

  function frame(obj, f, floor, sink = 0, tilt = 0) {
    obj.position.set(f.x, floor - sink, f.z);
    obj.rotation.set(0, -f.heading, tilt);
  }

  /** The Workshop's parts from its models (node names as power_buildings.py), in materials `base` and `l2` (lvl2). */
  function modelParts(model, base, l2) {
    const byName = {}, group = new THREE.Group();
    for (const part of model.parts) {
      const m = new THREE.Mesh(part.geometry, part.name === 'lvl2' ? l2 : base);
      part.matrix.decompose(m.position, m.quaternion, m.scale);
      m.userData.q0 = m.quaternion.clone();
      m.castShadow = shadows && CASTS.has(part.name);
      m.receiveShadow = part.name !== 'flag'; // a thin double sheet
      byName[part.name] = m; m.name = part.name;
      group.add(m);
    }
    return { group, byName };
  }

  function make(s) {
    const floor = baseGroundRange(level, s)[1];
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor + s.height); // keeps what lies below the rising cut
    const model = models[s.kind];
    const own = model && POWER_MODELS[STRUCTURE_MODEL[s.kind]];
    let near, farNode, mesh, far, casters, materials, ws = null, tu = null, pw = null, rb = null;
    let mids = []; // the medium level's group of a model with an lod3
    if (s.kind === 'hq') {
      near = new THREE.Group(); farNode = new THREE.Group();
      casters = []; materials = [];
    } else if (model && s.kind === 'repairBay') { // issue #242: lights, flag and the welding arms
      const bake = bakeAt(level, s.x, s.z), flagMat = createTankMaterial(shared, s.side, model.mask, null, { emblems });
      materials = [createTankMaterial(shared, s.side, model.mask), flagMat];
      for (const m of materials) { m.userData.own.uBake.value.set(floor, bake.clear, bake.sun, bake.sky); m.clippingPlanes = [plane]; m.clipShadows = true; }
      const lv = model.levels.map((m) => modelParts(m, materials[0], materials[0])), all = (name) => lv.map((p) => p.byName[name]).filter(Boolean);
      near = lv[0].group; farNode = lv[lv.length - 1].group; mids = lv.slice(1, -1).map((p) => p.group);
      casters = all('base');
      for (const m of all('flag')) m.material = flagMat;
      for (const m of all('lights')) { m.material = litMat; m.visible = false; m.receiveShadow = false; }
      const rest = (m) => m && { m, at: m.position.clone() };
      const arms = lv.flatMap((p) => ARMS.map((n) => ({ name: n, carriage: rest(p.byName[`arm_${n}`]), upper: rest(p.byName[`arm_${n}_upper`]), fore: rest(p.byName[`arm_${n}_fore`]) })).filter((a) => a.carriage));
      rb = { flagMat, flags: all('flag'), lights: all('lights'), arms, work: 0, t: 0, hull: { half: 1.5, top: 2.4, low: 0.6, long: 3 }, tips: ARMS.map(() => ({ x: 0, y: 0, z: 0, k: 0, floor })) };
    } else if (own) {
      const bake = bakeAt(level, s.x, s.z), flagMat = createTankMaterial(shared, s.side, model.mask, null, { emblems });
      flagMat.userData.own.uStickerAll.value = 1; // a look's sticker in full colour on both faces of the flag (#275)
      const plane2 = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor); // the level 2 parts' own rising cut (#249)
      materials = [createTankMaterial(shared, s.side, model.mask), flagMat, createTankMaterial(shared, s.side, model.mask)];
      materials.forEach((m, i) => { m.userData.own.uBake.value.set(floor, bake.clear, bake.sun, bake.sky); m.clippingPlanes = i === 2 ? [plane, plane2] : [plane]; m.clipShadows = true; });
      const lv = model.levels.map((m) => modelParts(m, materials[0], materials[2])), all = (name) => lv.map((p) => p.byName[name]).filter(Boolean);
      near = lv[0].group; farNode = lv[lv.length - 1].group; mids = lv.slice(1, -1).map((p) => p.group);
      casters = all('base');
      for (const m of all('flag')) m.material = flagMat;
      for (const m of all('lights')) { m.material = litMat; m.visible = false; m.receiveShadow = false; }
      const rest = (m) => ({ m, at: m.position.clone() });
      let up = null; // issue #249: the Tank Works' level 2 parts, their scaffold
      if (all('lvl2').length) {
        const yard = new THREE.Mesh(scaffoldGeometry(BAY.length, BAY.width, BAY.height).translate(BAY.u, 0, BAY.v), scaffoldMat);
        yard.visible = false;
        near.add(yard);
        for (const m of all('lvl2')) { m.visible = false; m.castShadow = false; }
        up = { plane2, lvl2: all('lvl2'), yard, look: '' };
      }
      pw = { id: STRUCTURE_MODEL[s.kind], flagMat, lights: all('lights'), flags: all('flag'), bridge: all('crane_bridge').map(rest), trolley: all('crane_trolley').map(rest),
        doors: DOOR_PARTS.map((name) => ({ meshes: all(name), open: 0 })).filter((d) => d.meshes.length), craneT: 0, up };
    } else if (model) {
      const plane2 = new THREE.Plane(new THREE.Vector3(0, -1, 0), floor); // lvl2's own rising cut
      const bake = bakeAt(level, s.x, s.z);
      // the building's and lvl2's (masked), and the code-made Rocket rack's (no texture coordinates: the plain paint), on lvl2's clip planes
      materials = [createTankMaterial(shared, s.side, model.mask), createTankMaterial(shared, s.side, model.mask), createTankMaterial(shared, s.side)];
      materials.forEach((m, i) => { m.userData.own.uBake.value.set(floor, bake.clear, bake.sun, bake.sky); m.clippingPlanes = i ? [plane, plane2] : [plane]; m.clipShadows = true; });
      const lv = model.levels.map((m) => modelParts(m, materials[0], materials[1])), all = (name) => lv.map((p) => p.byName[name]).filter(Boolean);
      near = lv[0].group; farNode = lv[lv.length - 1].group; mids = lv.slice(1, -1).map((p) => p.group);
      casters = all('base');
      if (STRUCTURES[s.kind]?.gun) { // a turret: its head turns (a mover, never in the cached sun map)
        const heads = all('head');
        tu = { heads, base: heads.map((h) => h.position.clone()), yaw: s.turret ?? s.heading, pitch: IDLE_PITCH, wantPitch: IDLE_PITCH, shotAt: -Infinity, recoil: 0, rocket: s.kind === 'rocketTurret' };
      } else {
        const yard = new THREE.Mesh(scaffoldGeometry(YARD.length, YARD.width, YARD.height).translate(0, 0, YARD.v), scaffoldMat);
        yard.visible = false;
        near.add(yard);
        const rack = lv.map((p, i) => { // story 01: the Rocket rack (level 3), on every model (the far one's: the frame and the pods)
          const m = new THREE.Mesh(rackGeo(i > 0), materials[2]); // the plain paint (no mask)
          m.position.set(RACK.u, RACK.y, YARD.v);
          m.visible = false; m.castShadow = false; m.receiveShadow = true;
          p.group.add(m);
          return m;
        });
        const flagMat = createTankMaterial(shared, s.side, model.mask, null, { emblems });
        flagMat.userData.own.uStickerAll.value = 1; // a look's sticker in full colour on both faces of the flag (#275)
        flagMat.userData.own.uBake.value.set(floor, bake.clear, bake.sun, bake.sky); flagMat.clippingPlanes = [plane]; flagMat.clipShadows = true;
        materials.push(flagMat);
        for (const m of all('flag')) m.material = flagMat;
        for (const m of [...all('lights'), ...all('lights_lvl2')]) { m.material = litMat; m.visible = false; m.receiveShadow = false; }
        ws = { plane2, lvl2: all('lvl2'), arms: all('crane_arm'), lights: all('lights'), lights2: all('lights_lvl2'), flags: all('flag'), flagMat, yard, rack, look: '',
          doors: DOOR_PARTS.map((name) => ({ meshes: all(name), open: 0 })), swingT: 0 };
      }
    } else {
      const mat = new THREE.MeshLambertMaterial({ color: BUILDING_PAINT, clippingPlanes: [plane], clipShadows: true });
      mesh = new THREE.Mesh(unit, mat); far = new THREE.Mesh(unit, mat);
      for (const m of [mesh, far]) { m.scale.set(s.length, s.height, s.width); m.castShadow = shadows; m.receiveShadow = true; }
      near = new THREE.Group(); farNode = new THREE.Group();
      near.add(mesh); farNode.add(far);
      casters = [mesh, far]; materials = [mat];
    }
    const scaffold = new THREE.Mesh(scaffoldGeometry(s.length, s.width, s.height), scaffoldMat);
    scaffold.castShadow = shadows;
    const dust = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3)), dustMat);
    dust.frustumCulled = false;
    near.add(scaffold);
    const lod = new THREE.LOD();
    lod.addLevel(near, 0);
    for (const m of mids) lod.addLevel(m, lod3Mid, LOD_HYSTERESIS); // an lod3: near, medium, far, each switch with a band
    lod.addLevel(farNode, mids.length ? lod3Far : LOD_DISTANCE, mids.length ? LOD_HYSTERESIS : 0);
    frame(lod, s, floor);
    group.add(lod, dust);
    // The ground it clears (t69): the felled trees and small props under it are hidden, a pad of earth fills the slope below its floor.
    const gone = propsUnder(level, s), cleared = [...gone.trees, ...gone.small].map((p) => p.id);
    for (const id of cleared) hidden.hide(id);
    const lo = baseGroundRange(level, s)[0];
    let pad = null;
    if (floor - lo > 0.5) { // the plinth reaches about 1.2 m below the floor; deeper than that needs the pad
      pad = new THREE.Mesh(unit, padMat);
      pad.scale.set(s.length + 0.8, floor - lo + 0.45, s.width + 0.8);
      frame(pad, s, lo - 0.5);
      pad.receiveShadow = true;
      group.add(pad);
    }
    const it = { pad, cleared, lod, mid: mids.length > 0, casters, materials, scaffold, dust, rubble: null, plane, floor, key: '', done: false, ruin: false, unmove: null, seed: s.id * 7919, model: !!model, ws, tu, pw, rb, fall: model && hasRuin(STRUCTURE_MODEL[s.kind]) ? { ruin: null, burst: FALL_BURSTS[s.kind]?.more.length ?? 0, falling: false, fell: false } : null, movers: [] };
    if (stage) it.unmove = stage.addMover(lod);
    return it;
  }

  /** The building is done (or a ruin): no longer a mover; a static caster drawn once into the cached sun map. */
  function settle(it) {
    if (!stage) return;
    if (it.unmove) { it.unmove(); it.unmove = null; }
    for (const m of it.casters) { m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
    // What goes on moving keeps its live shadow: a turret's head, a flag, a crane.
    it.movers = (it.tu ? it.tu.heads : it.ws ? [...it.ws.flags, ...it.ws.arms] : it.pw ? [...it.pw.flags, ...[...it.pw.bridge, ...it.pw.trolley].map((k) => k.m)]
      : it.rb ? [...it.rb.flags, ...it.rb.arms.flatMap((a) => [a.carriage, a.upper, a.fore]).filter(Boolean).map((k) => k.m)] : []).map((m) => stage.addMover(m));
    stage.invalidateShadow();
  }

  function addRubble(it, s) {
    const g = new THREE.Group();
    for (let k = 0; k < RUBBLE; k++) {
      const geo = rubble[k % 2];
      if (!geo) continue;
      const h = ((it.seed * (k + 1) * 2654435761) >>> 0) / 4294967296, a = h * Math.PI * 2;
      const r = Math.hypot(s.length, s.width) / 2 * (0.7 + 0.4 * ((h * 7) % 1));
      const x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      const m = new THREE.Mesh(geo, rubbleMat);
      m.position.set(x, sampleHeight(level, x, z), z);
      m.rotation.y = a * 3;
      m.scale.setScalar(1.2 + h);
      g.add(m);
    }
    group.add(g); // on the ground, not tilted with the ruin
    it.rubble = g;
  }

  function drop(it) {
    if (it.unmove) it.unmove();
    for (const u of it.movers) u();
    if (it.fall?.ruin) dropRuin(it);
    if (it.done && stage) for (const m of it.casters) stage.dropCaster(m);
    group.remove(it.lod, it.dust);
    if (it.pad) group.remove(it.pad);
    if (it.rubble) group.remove(it.rubble);
    for (const m of it.materials) m.dispose();
    it.scaffold.geometry.dispose(); it.dust.geometry.dispose();
    if (it.ws) it.ws.yard.geometry.dispose();
    if (it.pw?.up) it.pw.up.yard.geometry.dispose();
  }

  /** The ruin that is a model of its own (#255), standing level on the floor: near serves the medium band too. */
  function addRuin(it, s) {
    const own = ruins[s.kind], material = createTankMaterial(shared, s.side, own.mask), bake = bakeAt(level, s.x, s.z), lod = new THREE.LOD();
    material.userData.own.uBake.value.set(it.floor, bake.clear, bake.sun, bake.sky);
    const parts = [own.near, own.far].map((m) => modelParts(m, material, material));
    lod.addLevel(parts[0].group, 0);
    lod.addLevel(parts[1].group, it.mid ? lod3Far : LOD_DISTANCE, it.mid ? LOD_HYSTERESIS : 0);
    frame(lod, s, it.floor);
    group.add(lod);
    const casters = parts.map((p) => p.byName.base).filter(Boolean);
    if (stage) { for (const m of casters) stage.staticCaster(m); stage.invalidateShadow(); }
    it.fall.ruin = { lod, material, casters };
    it.materials.push(material);
  }
  function dropRuin(it) {
    group.remove(it.fall.ruin.lod);
    if (stage) for (const m of it.fall.ruin.casters) stage.dropCaster(m);
  }
  /** The bursts of `it`'s fall now (FALL_BURSTS): the first one at once; a half-built one bursts no higher than it stood. */
  function fallBursts(it, s, f) {
    const k = FALL_BURSTS[s.kind], up = s.built >= 1 ? 1 : Math.max(0.15, s.built);
    if (f.burst) { bursts.push(k ? { ...s, height: k.top * up } : s); it.fall.burst = 0; }
    if (!k) return;
    const c = Math.cos(s.heading), n = Math.sin(s.heading);
    while (it.fall.burst < k.more.length && (f.sink >= k.more[it.fall.burst].at || !f.standing)) {
      const p = k.more[it.fall.burst++];
      bursts.push({ ...p, height: Math.min(p.height, k.top * up), lift: p.lift && Math.min(p.lift, k.top * up * 0.6), x: s.x + p.u * c - p.v * n, z: s.z + p.u * n + p.v * c, heading: s.heading });
    }
  }
  /** A building that is a ruin with a model of its own: `f` ruin_fall.js's state now. */
  function fallFrame(it, s, f) {
    const p = it.fall;
    if (f.falling && f.sink > 0 && !p.falling) { // it comes down: its shadow with it, so it leaves the cached map
      p.falling = true;
      if (stage) {
        if (it.done) for (const m of it.casters) stage.dropCaster(m);
        for (const u of it.movers) u();
        it.movers = [];
        it.unmove ??= stage.addMover(it.lod);
      }
    }
    it.lod.position.y = it.floor - f.sink * s.height;
    if (f.ruin && !p.ruin) addRuin(it, s);
    if (!f.standing && it.lod.visible) {
      it.lod.visible = false;
      it.ruin = true;
      if (it.unmove) { it.unmove(); it.unmove = null; }
      for (const u of it.movers) u();
      it.movers = [];
      if (stage && it.done) for (const m of it.casters) stage.dropCaster(m);
      p.falling = false;
    }
  }

  /** The Tank Works' level 2 parts (issue #249) for structure `s` (workshopLook: shown at level 2 and while upgrading, the rising cut, the scaffold). */
  function levelParts(it, s) {
    const u = it.pw.up, look = workshopLook(s);
    u.plane2.constant = it.floor + (look.cut >= 1 ? 100 : BAY.top * look.cut);
    const key = `${look.lvl2}|${look.cut >= 1}|${look.scaffold}`;
    if (key === u.look) return;
    const was = u.look;
    u.look = key;
    for (const m of u.lvl2) { m.visible = look.lvl2; m.castShadow = shadows && look.cut >= 1; }
    u.yard.visible = look.scaffold;
    if (look.cut >= 1 && it.done && stage) {
      for (const m of u.lvl2) if (!it.casters.includes(m)) { it.casters.push(m); m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
      if (was) stage.invalidateShadow(); // upgraded: the cached sun map is drawn again, once
    }
  }

  /** What a Plant or a Tank Works shows now (power_look.js): lights, flag, crane, doors; at work also its steam and its lamp (dress). `f` its fall or null. */
  function powerFrame(it, s, dt, want, f) {
    const p = it.pw, look = powerLook(p.id, s), standing = !s.ruin || f?.standing;
    if (p.up) levelParts(it, s);
    for (const m of p.lights) m.visible = look.lights;
    for (const m of p.flags) {
      m.visible = look.flag || !!f?.standing;
      if (!s.memory) m.quaternion.setFromAxisAngle(_up, flagSwing(dustTime, s.id)).multiply(m.userData.q0);
    }
    const works = look.works && !s.memory;
    if (works) p.craneT += dt;
    if (p.bridge.length) {
      const c = craneAt(p.craneT), drop = standing ? 0 : look.drop;
      for (const k of p.bridge) k.m.position.x = k.at.x + c.u;
      for (const k of p.trolley) k.m.position.set(k.at.x + c.u, k.at.y - drop, k.at.z + c.v);
    }
    rollDoors(p.doors, s, dt, want);
    if (!works) return;
    const { chimney, lamp } = POWER_MODELS[p.id];
    chimneys.push({ ...chimney, ...worldOf(chimney, s, it.floor) });
    lampList.push({ ...worldOf(lamp, s, it.floor), level: lampPulse(dustTime, s.id) });
  }

  const _q = new THREE.Quaternion(), _x = new THREE.Vector3(1, 0, 0), _d = new THREE.Vector3();
  /** A repair bay's lights, flag and welding arms (see the header): `unit` the unit on it being mended (or null). */
  function bayFrame(it, s, dt, unit) {
    const b = it.rb, works = !s.ruin && s.built >= 1 && s.powered === true && !s.memory;
    for (const m of b.lights) m.visible = works;
    for (const m of b.flags) {
      m.visible = !s.ruin;
      if (!s.memory) m.quaternion.setFromAxisAngle(_up, flagSwing(dustTime, s.id)).multiply(m.userData.q0);
    }
    const want = unit && works ? 1 : unit && !s.ruin ? b.work : 0; // without power the arms hang where they are
    if (works || !unit) b.work += Math.max(-dt / ARM_EASE, Math.min(dt / ARM_EASE, want - b.work));
    if (works && unit) b.t += dt;
    if (unit) { const d = HULL_DIMS[unit.kind] ?? HULL_DIMS.light; b.hull.half = Math.min(2, d.W / 2); b.hull.top = d.H + 1.0; b.hull.low = 0.5; b.hull.long = d.L / 2; }
    let n = 0;
    for (const a of b.arms) {
      const p = armPose(a.name, b.t, b.work, b.hull, works);
      a.carriage.m.position.set(a.carriage.at.x + p.x, a.carriage.at.y, a.carriage.at.z);
      if (a.upper) {
        a.upper.m.position.set(a.upper.at.x + p.x, a.upper.at.y, a.upper.at.z);
        a.upper.m.quaternion.copy(_q.setFromAxisAngle(_x, p.upper)).multiply(a.upper.m.userData.q0);
      }
      if (a.fore && a.upper) {
        _d.copy(a.fore.at).sub(a.upper.at).applyAxisAngle(_x, p.upper);
        a.fore.m.position.set(a.upper.at.x + p.x + _d.x, a.upper.at.y + _d.y, a.upper.at.z + _d.z);
        a.fore.m.quaternion.copy(_q.setFromAxisAngle(_x, p.upper + p.fore)).multiply(a.fore.m.userData.q0);
      }
      if (p.spark > 0 && n < b.tips.length && it.lod.getCurrentLevel() === 0 && a.carriage.m.parent === it.lod.levels[0].object) { // the near model's torches only, once each
        const w = b.tips[n++], c = Math.cos(s.heading), sn = Math.sin(s.heading);
        w.x = s.x + p.tip[0] * c - p.tip[2] * sn; w.z = s.z + p.tip[0] * sn + p.tip[2] * c; w.y = it.floor + p.tip[1]; w.k = p.spark; w.floor = it.floor;
        bayWelds.push(w);
      }
    }
    b.moving = b.work > 0 && b.work < 1 || (works && !!unit);
  }

  const angleStep = (from, to, max) => {
    const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
    return Math.abs(d) <= max ? to : from + Math.sign(d) * max;
  };
  /** A turret's head for structure `s`: yaw eased to the sim's `turret`, a rocket head's pitch, the kick, the droop of a ruin. */
  function turretHead(it, s, dt) {
    const u = it.tu;
    if (s.ruin) { u.yaw = s.turret ?? u.yaw; u.pitch = -RUIN_DROOP; u.recoil = 0; } else {
      if (s.built >= 1 && s.turret !== undefined) u.yaw = angleStep(u.yaw, s.turret, TURN_VIEW * dt);
      if (u.rocket) {
        u.wantPitch = dustTime - u.shotAt < PITCH_HOLD ? u.launch : IDLE_PITCH;
        u.pitch += Math.max(-PITCH_RATE * dt, Math.min(PITCH_RATE * dt, u.wantPitch - u.pitch));
      } else u.pitch = 0;
      u.recoil = Math.max(0, u.recoil - dt / RECOIL_TIME);
    }
    u.moving = !s.ruin && s.turret !== undefined && u.yaw !== s.turret;
    const k = RECOIL * u.recoil * u.recoil * (3 - 2 * u.recoil), rel = u.yaw - s.heading;
    u.heads.forEach((h, i) => {
      h.rotation.set(0, -rel, u.pitch);
      h.position.set(u.base[i].x - Math.cos(rel) * k, u.base[i].y, u.base[i].z - Math.sin(rel) * k);
    });
  }

  /** A Workshop's level-2 parts, crane arm, yard scaffold and roller doors for structure `s` (workshopLook). */
  function workshop(it, s, dt, want) {
    const w = it.ws, look = workshopLook(s);
    w.plane2.constant = it.floor + (look.cut >= 1 ? 100 : LVL2_TOP * look.cut); // the mast and the rockets reach above the roof
    const key = `${look.lvl2}|${look.cut >= 1}|${look.scaffold}`;
    if (key !== w.look) {
      const was = w.look;
      w.look = key;
      for (const m of w.lvl2) { m.visible = look.lvl2; m.castShadow = shadows && look.cut >= 1; }
      for (const m of w.arms) m.visible = look.arm && look.cut >= 1; // only once the mast stands: it swings while the Rocket rack is bought
      w.yard.visible = look.scaffold;
      if (look.cut >= 1 && it.done && stage) {
        for (const m of w.lvl2) if (!it.casters.includes(m)) { it.casters.push(m); m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
        if (was) stage.invalidateShadow(); // upgraded: the cached sun map is drawn again, once
      }
    }
    for (const r of w.rack) { r.visible = look.rack > 0; r.scale.y = Math.max(0.02, look.rack); } // the Rocket rack rises out of the annex roof while it is bought (story 01), at every LOD
    if (look.swing) w.swingT += dt; else w.swingT = 0;
    const yaw = ARM_SWING * Math.sin((w.swingT * ARM_RATE) / ARM_SWING); // peak rate ARM_RATE
    for (const m of w.arms) m.quaternion.setFromAxisAngle(_up, yaw).multiply(m.userData.q0);
    const lit = powerLook('workshop', s).lights;
    for (const m of w.lights) m.visible = lit;
    if (lit && !s.memory) lampList.push({ ...worldOf(WORKSHOP_LAMP, s, it.floor), level: lampPulse(dustTime, s.id) });
    for (const m of w.lights2) m.visible = lit && look.cut >= 1;
    for (const m of w.flags) {
      m.visible = !s.ruin;
      if (!s.memory) m.quaternion.setFromAxisAngle(_up, flagSwing(dustTime, s.id)).multiply(m.userData.q0);
    }
    rollDoors(w.doors, s, dt, want);
  }
  /** The roller doors `doors` [{meshes, open}] of structure `s` towards `want` (flags per door; none in a ruin). */
  function rollDoors(doors, s, dt, want) {
    doors.forEach((d, i) => {
      if (!d.meshes.length) return;
      d.want = s.ruin ? 0 : (want?.[i] ? 1 : 0);
      if (d.open === d.want) return;
      const step = Math.min(dt, 0.1) / Math.max(0.05, RULES.doorTime);
      d.open = Math.abs(d.want - d.open) <= step ? d.want : d.open + Math.sign(d.want - d.open) * step;
      for (const m of d.meshes) m.scale.y = 1 - (1 - DOOR_OPEN_SCALE) * d.open;
    });
  }
  const _up = new THREE.Vector3(0, 1, 0);

  // The ghost.
  const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: GHOST_OPACITY, depthWrite: false });
  const ghost = new THREE.Mesh(unit, ghostMat);
  ghost.visible = false; ghost.renderOrder = 4;
  group.add(ghost);
  const placing = terrain ? createPlacementView(terrain.uniforms) : null; // #235: the squares under and round the ghost, the squares in the way, the exit arrow
  if (placing) { group.add(placing.mesh); group.add(placing.plannedMesh); }
  // Story 19: the selection (outline, hatched fill, range ring) is drawn as ground marks, draped on the drawn terrain like a tank's ring.
  const marks = terrain ? createGroundMarks(terrain.uniforms, 4096) : null;
  if (marks) group.add(marks.mesh);
  /** The selected turret's range ring and every selection mark of `s` (a footprint {x, z, heading, length, width}, `kind` for the turret ring); null clears them. */
  let selKey = '';
  const _rr = { max: 0, min: 0, foot: false };
  function drawSelection(s) {
    if (!marks) return;
    const key = s ? `${s.id}|${s.x}|${s.z}|${s.heading}|${s.kind}|${s.ruin ? 1 : 0}` : '';
    if (key === selKey) return; // the marks stay in the buffers until the selection or its footprint changes
    selKey = key;
    const m = marks.builder;
    m.begin();
    if (s) {
      m.fillRect(s, SEL_GROW, SELECT_COLOR, 0.1); // #122: the same flat 10 % tint as a tank's ring
      m.outlineRect(s, SEL_GROW, 1.4, SELECT_COLOR, 0.95);
      if (!s.ruin) { // #172: the turret's or HQ's rings, measured to the footprint's edge as the sim does
        rangeRings(s.kind, _rr);
        m.footprintRings(s, _rr.max, _rr.min);
      }
    }
    m.end();
  }

  return {
    group,
    /** True while some building is being built (dust moves): the page keeps drawing. */
    get animating() {
      for (const it of items.values()) {
        if (it.tu && !it.ruin && (it.tu.moving || it.tu.recoil > 0 || (it.tu.rocket && it.tu.pitch !== it.tu.wantPitch))) return true;
        if (!it.done && !it.ruin) return true;
        if (it.fall?.fell) return true;
        if (it.pw?.doors.some((d) => d.open !== d.want && d.want !== undefined)) return true;
        if (it.pw?.up?.yard.visible) return true; // the Tank Works upgrade's dust (#249)
        if (it.ws && (it.ws.yard.visible || it.ws.doors.some((d) => d.open !== d.want && d.want !== undefined))) return true;
        if (it.rb?.moving) return true;
      }
      return false;
    },
    /**
     * The known structures [{id, side, kind, x, z, heading, hp, built, ruin, level, upgrade, length, width, height}]; `selectedId` gets the outline; `dt` seconds for the dust;
     * `doors` Map id -> [build, repair] wanted (a Workshop's roller doors); `units` the units the side sees (a repair bay's arms work on the one mended on it).
     */
    update(list, selectedId = null, dt = 0, doors = null, units = null) {
      dustTime += dt;
      bursts.length = chimneys.length = lampList.length = bayWelds.length = 0;
      const keep = new Set();
      for (const s of list) {
        keep.add(s.id);
        let it = items.get(s.id);
        if (it && ((!it.model && models[s.kind]) || (it.fall && it.ruin && !it.fall.ruin && ruins[s.kind]))) { drop(it); items.delete(s.id); it = null; } // its model has arrived
        if (!it) { it = make(s); items.set(s.id, it); }
        const done = s.built >= 1;
        if (it.model) for (const m of it.materials) m.userData.own.uMemory.value = s.memory ? 1 : 0; // story 14: remembered under the fog (shortcut: a box kind without a model keeps its paint, until it has a model)
        it.plane.constant = it.floor + ((it.ws && DRAWN_TOP[s.kind]) || s.height) * (s.ruin || done ? 1.01 : Math.max(0.02, s.built)) + (s.ruin ? 1 : done ? 1 : 0);
        const f = it.fall ? falls.step(s, dustTime) : null, own = !!f && s.ruin && (!!it.fall.ruin || (!!ruins[s.kind] && !it.ruin)); // a ruin of its own (ruin_fall.js)
        if (f) it.fall.fell = f.falling && own;
        if (own) {
          it.scaffold.visible = false;
          fallBursts(it, s, f);
          fallFrame(it, s, f);
        }
        const key = `${done}|${s.ruin}`;
        if (!own && key !== it.key) {
          it.key = key;
          it.scaffold.visible = !s.ruin && !done;
          if (s.ruin) {
            frame(it.lod, s, it.floor, RUIN_SINK, RUIN_TILT);
            if (it.model) for (const m of it.materials) m.userData.own.uChar.value = 1;
            else for (const m of it.materials) m.color.set(BUILDING_PAINT).multiplyScalar(RUIN_DARK);
            if (s.kind === 'hq' ? !hasRuin(STRUCTURE_MODEL.hq) : !ruins[s.kind]) addRubble(it, s); // a ruin model of its own (the HQ's is base_view.js's) has its rubble in it; the burnt stand-in gets loose rocks
          }
          if ((done || s.ruin) && !it.done) { it.done = true; settle(it); } else if (s.ruin && it.done && !it.ruin && stage) stage.invalidateShadow();
          it.ruin = s.ruin;
        }
        if (it.ws) workshop(it, s, dt, doors?.get(s.id));
        if (it.tu) turretHead(it, s, dt);
        if (it.pw) powerFrame(it, s, dt, doors?.get(s.id), own ? f : null);
        if (it.rb) bayFrame(it, s, dt, units?.find((u) => u.repair?.phase === 'fix' && u.repair.building === s.id && u.hp > 0) ?? null);
        // Dust at the foot while it is built (or round the yard while a Workshop is upgraded).
        const box = it.ws?.yard.visible ? { u: 0, v: YARD.v, length: YARD.length, width: YARD.width } : it.pw?.up?.yard.visible ? BAY : null, yardDust = !!box; // the Workshop's yard, the Tank Works' bay (#249)
        it.dust.visible = (!s.ruin && !done) || yardDust;
        if (it.dust.visible) {
          const yc = yardDust ? at(s, box.u, box.v) : null;
          const p = it.dust.geometry.getAttribute('position'), cs = yardDust ? corners({ x: yc.x, z: yc.z, heading: s.heading, length: box.length, width: box.width }, 0.6) : corners(s, 0.6);
          for (let k = 0; k < DUST; k++) {
            const ph = ((dustTime / DUST_TIME) + k / DUST) % 1, c0 = cs[k % 4], c1 = cs[(k + 1) % 4], u = ((k * 0.618) % 1);
            const x = c0.x + (c1.x - c0.x) * u, z = c0.z + (c1.z - c0.z) * u;
            p.setXYZ(k, x + Math.sin(k + dustTime) * 0.4, sampleHeight(level, x, z) + 0.2 + ph * DUST_RISE, z);
          }
          p.needsUpdate = true;
        }
      }
      for (const [id, it] of items) if (!keep.has(id)) { drop(it); items.delete(id); }
      drawSelection(selectedId === null ? null : list.find((s) => s.id === selectedId) ?? null);
    },
    /** What stands apart from the models this frame, after update(): the steam and the smoke of every building at work and the bursts of those that fall to the
     * combat view, the green lamps for `camera`. */
    dress(combat, camera) {
      combat.setChimneys(chimneys);
      combat.setBayWelds?.(bayWelds); // the repair bays' torches (issue #242)
      for (const s of bursts) combat.collapse(s);
      lamps?.update(lampList, camera);
    },
    /** The events of the frame: a turret's 'shot' (the head kicks back, a rocket head tips to the launch pitch), and a building's 'destroyed' (ruin_fall.js). */
    onEvents(events) {
      falls.onEvents(events, dustTime);
      for (const e of events) {
        const it = e.type === 'shot' ? items.get(e.id) : null;
        if (!it?.tu) continue;
        it.tu.recoil = 1; it.tu.shotAt = dustTime;
        if (it.tu.rocket) it.tu.launch = launchPitch(e);
      }
    },
    /** The ghost at footprint `f` ({x, z, heading, length, width, height}) in `side`'s colour; null hides it. Its squares: setPlacement. */
    setGhost(f, side = 0) {
      ghost.visible = !!f;
      if (!f) return;
      ghost.scale.set(f.length, f.height, f.width);
      frame(ghost, f, baseGroundRange(level, f)[1]);
      ghostMat.color.set(SIDES[side]?.mark ?? '#ffffff');
    },
    /** The switches in metres of a model with an lod3 (#238; main.js sets props_layout.js lod3DistancesFor), for every building now and later. */
    setLod3Distances(mid, far) {
      lod3Mid = mid; lod3Far = far;
      for (const it of items.values()) if (it.mid) { it.lod.levels[1].distance = mid; it.lod.levels[2].distance = far; if (it.fall?.ruin) it.fall.ruin.lod.levels[1].distance = far; }
    },
    /**
     * The placing squares (#235): `model` {fp, kind, cells in the way} from ui/placing.js, redrawn only when `revision` or the
     * lines' state (`squarePx`: one square's size on the screen) changes; null hides them.
     */
    setPlacement(model, revision = 0, squarePx = 99) { placing?.show(model, revision, squarePx); },
    /** The own ordered places no Mule has begun (#235): footprints {x, z, heading, length, width, dir}; an outline each, redrawn only on a change. */
    setPlanned(list) { placing?.showPlanned(list); },
    /** Empties everything (a new match: ids repeat). */
    reset() {
      hidden.reset();
      for (const it of items.values()) drop(it);
      items.clear();
      falls.reset();
      ghost.visible = false; placing?.hide(); placing?.showPlanned([]); selKey = 'x'; drawSelection(null);
    },
  };
}

