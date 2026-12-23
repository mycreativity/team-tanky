// The HQs (polish task 16): one base_hq (tools/blender/kit/power_buildings.py, #241) per HQ among the structures the page knows
// (update), the same model for both sides, in the same neutral paint (issue #111: realistic walls; the side shows by its flag).
//
// Material: the tank material (tank_view.js createTankMaterial), which is the props' light model
// with the paint by _part (sides.js paintOf with no kind): the walls in BUILDING_PAINT (an olive concrete), crates
// in FITTINGS, the flag in the side's accent, concrete, earth and metal as built; with the HQ's paint mask
// (assets/models/buildings/base_hq/base_hq_lod1_mask.png, baseMaskNames; loaded with the model, a missing one is the plain
// paint): camo, markings and wear (Task 12). Its bake is the bake at the building's centre, its mud none.
//
// Placement: the floor on the highest ground under the footprint (level.js baseGroundRange; the model's plinth reaches 1.2 m
// below it, structure_view.js fills a deeper slope), turned by the structure's heading as a tank (the model's front +X,
// rotation.y = -heading). While it is built a clip plane rises from the floor to the roof with `built`; the scaffold and the
// dust round it are structure_view.js's.
//
// A destroyed HQ is a ruin with a model of its own (#255: base_hq_ruin_lod1, _lod3 and their mask, loaded with the rest). When it falls (ruin_fall.js: its
// 'destroyed' event and the list together) small blasts run along it while it stands dark, and in the big one (hq_climax.js, #355) the ruin appears and the standing
// HQ, leaning over the yard as its tower does, comes down into it. `beats` holds the blasts of the frame; dress() gives them to the combat view. Without
// the ruin's model: the material's uChar is 1 (burnt), the building sinks RUIN_SINK metres and tilts
// RUIN_TILT rad. Only a change of state touches anything (and redraws the cached sun map); the scorch on the ground is the soot map's.
//
// The rocket launcher (RULES.hq.defence, sim/hq_defence.js): the model's own nodes, masked like the rest:
// `launcher` (the turntable and yoke; its node translation the pivot) yaws, its child `launcher_head`
// (the housing and tubes; at the trunnion) tips and kicks back, in each LOD level. An HQ's
// shot event (onEvents) snaps it onto its target; between shots it turns at LAUNCHER_RATE rad/s (update's dt) to the nearest enemy
// in range. It is not part of the cached sun map (it moves), but casts a normal shadow.
//
// The yard (#241, hq_look.js): the gantry over the open yard rolls while the HQ builds (update's fifth argument `yard`); the model's
// `new_mule` (a bare Mule on the stocks) is never drawn since the Mule is gone (#294); the radar turns; the flag (the player's colour, the sticker from the emblem atlas) sways; the node `lights` (the lit
// windows and lamps, unlit as the Plant's: an HQ makes its own power) shows on a finished HQ. Each of them in every level. A rising HQ has no
// flag or light, a ruin neither. The gantry is a mover (it casts into the movers' shadow map).
//
// The garage door (t33 build; src/sim/doors.js DOORS lists it): the near model's own node door_build (in the yard's gate), drawn from that
// one model at every distance, outside the LOD. The model's door_salvage (t34; the Mule is gone, #294) stands outside the LOD too, shut for good
// over the dark opening in the base (SHUT_DOORS); its door_repair and opening_repair are not drawn (#242: no hole is left). A model without
// door nodes (the tests) gets plain boxes with dark panels. update's
// third argument `doors` (Map id -> flags, doors.js doorWanted) says whether a door is wanted open (1)
// or shut (0) (a unit is passing it); a door rolls up (its height shrinks into the lintel) or down
// at 1 / RULES.doorTime a second. Only the door's own change touches anything; `animating` is true while a door
// moves, so the page asks for frames only then (it draws every frame during a match anyway).
//
// A three.js LOD swaps the near and the far model at LOD_DISTANCE (300 m), as the props and the
// tanks do; with an lod3 (model_files.js LOD3, #238) it has a medium level, switching at setLod3Distances. A finished HQ never moves,
// so it casts into the cached sun map (stage.staticCaster), which the stage redraws once at the finish and once at the fall; while it
// rises it is a mover (stage.addMover).

import * as THREE from 'three';
import { lightUniforms } from './props_view.js';
import { bakeAt, LOD_DISTANCE, LOD3_PHONE_MID, LOD3_PHONE_FAR } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { applyHaze } from './stage.js';
import { BUILDINGS, EMBLEMS_NAME, LOD3, hasRuin, matchModelNames, maskName, ruinMaskName, ruinName } from './model_files.js';
import { FALL, createFalls } from './ruin_fall.js';
import { BIG_AT, beatsDue } from './hq_climax.js';
import { gantryAt, hqLook, RADAR_RATE } from './hq_look.js';
import { flagSwing } from './power_look.js';

const HQ = 'base_hq';
const HQ_MASK = maskName(BUILDINGS, HQ, 1);
const RUIN_NAMES = hasRuin(HQ) ? [ruinName(HQ, 1), ruinName(HQ, 3)] : []; // near (and medium), far
import { baseGroundRange, baseDistance } from '../world/level.js';
import { DOORS, doorPlane } from '../sim/doors.js';
import { launchPitch } from '../sim/hq_defence.js';
import { STRUCTURES } from '../sim/structures.js';
import { RULES } from '../sim/rules.js';
import { BUILDING_PAINT } from '../ui/sides.js';

const LOD_HYSTERESIS = 0.05; // as tank_view.js
const ROOF = 14.5; // metres from the floor to the top of the radar's mast: what the rising cut travels
const RUIN_SINK = 0.6; // metres a destroyed HQ sinks
const RUIN_TILT = 0.04; // radians it leans
/** ruin_fall.js FALL for an HQ: it stands while the small blasts run, and is a ruin before the fire of the big one clears (hq_climax.js). */
export const HQ_FALL = Object.freeze({ ...FALL, hold: BIG_AT, show: 0.12, drop: 0.9, patient: true });
const FALL_LEAN = 0.5; // radians a falling HQ leans over its yard at the end
const LAUNCHER_RATE = 6; // radians a second the turret turns
const LAUNCHER_PITCH_RATE = 2.5; // and tips
const IDLE_PITCH = 0.3; // rad the head rests at
const RECOIL = 0.2, RECOIL_TIME = 0.7; // metres the head kicks back on a launch (inside its yoke), and seconds it takes to settle

const DOOR_H = 4.4, DOOR_THICK = 0.25, DOOR_FLOOR = 0.13; // metres: the bay's clear opening (4.7 wide, bay roof 4.7 above the floor, story 13); the widths are in doors.js
const PANEL_THICK = 0.06, PANEL_COLOUR = 0x1b1d1f; // the dark opening behind a door on a wall
const DOOR_OPEN_SCALE = 0.04; // the rolled-up door's share of its height
const SHUT_DOORS = ['door_salvage']; // the model's doors no unit passes any more (#294): drawn shut, so the opening behind stays closed
const doorGeometry = (width) => new THREE.BoxGeometry(DOOR_THICK, DOOR_H, width).translate(0, -DOOR_H / 2, 0); // top edge at the origin

/** The models of an HQ: base_hq near and far (and medium with an lod3), and its ruin. */
export const baseModelNames = (lod3 = LOD3) => [...matchModelNames(BUILDINGS, HQ, lod3), ...RUIN_NAMES];

/** Their paint masks, the HQ's and its ruin's (tools/blender/kit/power_buildings.py, load with tank_view.js loadTankMasks). */
export const baseMaskNames = () => [HQ_MASK, ...(hasRuin(HQ) ? [ruinMaskName(HQ)] : [])];

/**
 * @param {object} stage createStage's stage (staticCaster, dropCaster, addMover, invalidateShadow)
 * @param {object} level the Level (heights, bake)
 * @param {Map<string, object|null>} models loadKitModel results by name (baseModelNames()), the mask textures (baseMaskNames(); null: plain paint) and the emblem atlas (EMBLEMS_NAME; none: a plain flag)
 * @param {object} [opts] `lod3`: model_files.js LOD3's shape, whether base_hq has a third level (only the tests give another)
 * @returns {{group: THREE.Group, beats: object[], setLod3Distances(mid, far): void, update(structures, dt?, doors?, tanks?, yard?): void, onEvents(events): void, dress(combat): void, reset(): void, animating: boolean, dispose(): void}}
 */
export function createBaseView(stage, level, models, opts = {}) {
  const group = new THREE.Group();
  group.name = 'bases';
  const part = (name, node) => models.get(name)?.parts.find((p) => p.name === node) ?? null;
  const names = matchModelNames(BUILDINGS, HQ, opts.lod3 ?? LOD3); // near, far; or near, medium, far
  const bases = names.map((n) => part(n, 'base')?.geometry);
  if (!bases.every(Boolean)) {
    console.warn('bases: model base_hq is not available; the HQs are not drawn');
    return { group, beats: [], prewarmRoot: () => null, prewarmTextures: () => [], prewarmOnce: () => [], setLod3Distances() {}, update() {}, onEvents() {}, dress() {}, reset() {}, animating: false, dispose() {} };
  }
  let lod3Mid = LOD3_PHONE_MID, lod3Far = LOD3_PHONE_FAR; // the switches with an lod3 (setLod3Distances); with two levels far is LOD_DISTANCE
  const mask = models.get(HQ_MASK) ?? null;
  const ruinParts = RUIN_NAMES.map((n) => part(n, 'base')?.geometry), ruinHere = ruinParts.length > 0 && ruinParts.every(Boolean);
  const falls = createFalls(HQ_FALL), beats = [];
  const shadows = stage.shadows !== 'off';
  /** The launcher of one LOD level: the yaw part at its pivot, the head at the trunnion relative to it (model frame); null parts are left out. */
  const launcherOf = (name) => {
    const yaw = part(name, 'launcher'), head = part(name, 'launcher_head');
    const pivot = yaw ? new THREE.Vector3().setFromMatrixPosition(yaw.matrix) : new THREE.Vector3();
    const trunnion = head ? new THREE.Vector3().setFromMatrixPosition(head.matrix).sub(pivot) : new THREE.Vector3();
    return { yaw: yaw?.geometry ?? null, head: head?.geometry ?? null, pivot, trunnion };
  };
  const shared = lightUniforms(level);
  const geometries = DOORS.map((d) => doorGeometry(d.width)), panelGeometries = DOORS.map((d) => new THREE.BoxGeometry(PANEL_THICK, DOOR_H, d.width).translate(0, DOOR_FLOOR + DOOR_H / 2, 0));
  const litMat = applyHaze(new THREE.MeshBasicMaterial({ vertexColors: true })); // the lit glass: it reads as light in the shade too
  const items = new Map(); // structure id -> what make() returns

  function make(s) {
    const own = new THREE.Group(), y = baseGroundRange(level, s)[1];
    own.name = `base ${s.side}`;
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), y); // keeps what lies below the rising cut
    const material = createTankMaterial(shared, s.side, mask, null, { emblems: models.get(EMBLEMS_NAME) ?? null });
    const bake = bakeAt(level, s.x, s.z);
    material.userData.own.uBake.value.set(y, bake.clear, bake.sun, bake.sky);
    material.clippingPlanes = [plane]; material.clipShadows = true;
    const materials = [material];
    const movers = { gantry: [], radar: [], flag: [], lights: [] }; // hq_look.js: one of each per level
    const lod = new THREE.LOD(), pivots = [], heads = [], casters = [];
    const levels = names.map((name, i) => [bases[i], i === 0 ? 0 : i === names.length - 1 ? (names.length === 3 ? lod3Far : LOD_DISTANCE) : lod3Mid, name]);
    for (const [geometry, distance, name] of levels) {
      const l = launcherOf(name);
      const node = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      casters.push(mesh);
      node.add(mesh);
      const pivot = new THREE.Group(); // yaw
      pivot.position.copy(l.pivot);
      const head = new THREE.Group(); // pitch and recoil
      head.position.copy(l.trunnion);
      head.userData.trunnion = l.trunnion;
      for (const [g, parent] of [[l.yaw, pivot], [l.head, head]]) {
        if (!g) continue;
        const m = new THREE.Mesh(g, material);
        m.castShadow = shadows;
        m.receiveShadow = true;
        parent.add(m);
      }
      pivot.add(head);
      node.add(pivot);
      for (const [key, list] of Object.entries(movers)) {
        const p = part(name, key);
        if (!p) continue;
        const m = new THREE.Mesh(p.geometry, key === 'lights' ? litMat : material);
        p.matrix.decompose(m.position, m.quaternion, m.scale);
        m.userData.x = m.position.x;
        m.castShadow = shadows && key === 'gantry';
        m.receiveShadow = key !== 'flag' && key !== 'lights'; // a thin double sheet; light
        m.visible = key === 'gantry' || key === 'radar';
        node.add(m);
        list.push(m);
      }
      pivots.push(pivot);
      heads.push(head);
      lod.addLevel(node, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    lod.position.set(s.x, y, s.z);
    lod.rotation.y = -s.heading;
    lod.updateMatrixWorld(true);
    own.add(lod);
    let doorMaterial = null, panelMaterial = null;
    const atSite = new THREE.Matrix4().makeRotationY(-s.heading).setPosition(s.x, y, s.z);
    const fixed = (p, name) => { // a near node that stands outside the LOD
      const m = new THREE.Mesh(p.geometry, material);
      atSite.clone().multiply(p.matrix).decompose(m.position, m.quaternion, m.scale);
      m.name = name;
      m.receiveShadow = true;
      own.add(m);
      return m;
    };
    const doors = DOORS.map((d, i) => {
      const leaf = part(names[0], `door_${d.name}`);
      if (leaf) {
        const opening = part(names[0], `opening_${d.name}`);
        return { mesh: fixed(leaf, `door ${s.side} ${d.name}`), panel: opening ? fixed(opening, `opening ${s.side} ${d.name}`) : null, open: 0, wantOpen: 0 };
      }
      if (!doorMaterial) materials.push(doorMaterial = new THREE.MeshLambertMaterial({ color: BUILDING_PAINT }));
      const p = doorPlane(s, i), mesh = new THREE.Mesh(geometries[i], doorMaterial);
      mesh.position.set(p.x - p.nx * d.inset, y + DOOR_FLOOR + DOOR_H, p.z - p.nz * d.inset);
      mesh.rotation.y = -(s.heading + d.face);
      mesh.name = `door ${s.side} ${d.name}`;
      own.add(mesh);
      let panel = null;
      if (i > 0) { // a door in a wall: the dark opening behind it
        if (!panelMaterial) materials.push(panelMaterial = new THREE.MeshBasicMaterial({ color: PANEL_COLOUR }));
        panel = new THREE.Mesh(panelGeometries[i], panelMaterial);
        panel.position.set(p.x + p.nx * PANEL_THICK / 2, y, p.z + p.nz * PANEL_THICK / 2);
        panel.rotation.y = mesh.rotation.y;
        panel.name = `opening ${s.side} ${d.name}`;
        own.add(panel);
      }
      return { mesh, panel, open: 0, wantOpen: 0 };
    });
    for (const name of SHUT_DOORS) { const leaf = part(names[0], name); if (leaf) doors.push({ mesh: fixed(leaf, `door ${s.side} ${name}`), panel: null, open: 0, wantOpen: 0, shut: true }); }
    return { site: s, own, lod, material, materials, plane, casters, y, look: '', settled: false, unmove: null, pivots, heads, want: null, turn: 0, wantPitch: IDLE_PITCH, pitch: IDLE_PITCH, recoil: 0, doors, movers, unyard: [], workT: 0, ruin: null, fell: -1 };
  }

  /** `b` (make) stands: in the scene and in the movers' shadow. */
  function place(b) {
    group.add(b.own);
    b.unmove = stage.addMover(b.lod);
    return b;
  }

  function drop(b) {
    b.unmove?.();
    for (const u of b.unyard) u();
    if (b.settled) for (const m of b.casters) stage.dropCaster(m);
    if (b.ruin) for (const m of b.ruin.casters) stage.dropCaster(m);
    group.remove(b.own);
    for (const m of b.materials) m.dispose();
    stage.invalidateShadow();
  }

  /** The ruin's own model (#255) for `side`: {lod, material, casters}. */
  function ruinOf(side) {
    const material = createTankMaterial(shared, side, models.get(ruinMaskName(HQ)) ?? null), lod = new THREE.LOD(), casters = [];
    ruinParts.forEach((geometry, i) => {
      const m = new THREE.Mesh(geometry, material);
      m.castShadow = shadows;
      m.receiveShadow = true;
      casters.push(m);
      lod.addLevel(m, i === 0 ? 0 : names.length === 3 ? lod3Far : LOD_DISTANCE, i === 0 ? 0 : LOD_HYSTERESIS);
    });
    lod.name = `ruin ${side}`;
    return { lod, material, casters };
  }

  /** The ruin stands where the HQ stood, level on the floor. */
  function addRuin(b, s) {
    b.ruin = ruinOf(s.side);
    const { lod, material, casters } = b.ruin, bake = bakeAt(level, s.x, s.z);
    material.userData.own.uBake.value.set(b.y, bake.clear, bake.sun, bake.sky);
    lod.position.set(s.x, b.y, s.z);
    lod.rotation.y = -s.heading;
    lod.updateMatrixWorld(true);
    b.own.add(lod);
    for (const m of casters) stage.staticCaster(m);
    stage.invalidateShadow();
    b.materials.push(material);
  }

  /** The standing HQ no longer casts into the cached sun map, nor its yard into the movers'. */
  function unsettle(b) {
    if (b.settled) for (const m of b.casters) stage.dropCaster(m);
    b.settled = false;
    for (const u of b.unyard) u();
    b.unyard = [];
  }

  /** An HQ that is a ruin with its own model: `f` ruin_fall.js's state now. */
  function fall(b, s, f) {
    if (b.look !== 'fallen') { // once: dark
      b.look = 'fallen';
      b.fell = -1; // seconds of its climax played so far
      b.plane.constant = b.y + (s.built >= 1 ? 100 : ROOF * Math.max(0.02, s.built)); // one that was still rising falls as far as it was
      for (const m of b.movers.lights) m.visible = false;
      if (!f.standing) for (const m of b.movers.flag) m.visible = false;
    }
    if (f.falling) moving = true;
    if (f.age >= 0 || (b.fell >= 0 && b.fell < BIG_AT)) { // the last: a stalled frame jumped over the big one
      const to = f.age >= 0 ? f.age : Infinity;
      beatsDue(s, b.fell, to, s.built, beats);
      b.fell = to;
    }
    if (f.sink > 0 || !f.standing) for (const d of b.doors) { d.mesh.visible = false; if (d.panel) d.panel.visible = false; } // shut until the big one takes them
    if (f.sink > 0 && f.standing && b.settled) { unsettle(b); b.unmove ??= stage.addMover(b.lod); } // it comes down, its shadow with it
    if (f.standing) {
      b.lod.position.y = b.y - ROOF * f.sink;
      b.lod.rotation.z = -FALL_LEAN * f.sink;
    }
    if (f.ruin && !b.ruin) addRuin(b, s);
    if (b.ruin) b.ruin.material.userData.own.uMemory.value = s.memory ? 1 : 0;
    if (!f.standing && b.lod.visible) {
      b.lod.visible = false;
      unsettle(b);
      b.unmove?.(); b.unmove = null;
      stage.invalidateShadow();
    }
  }

  /** The state of structure `s` on its building: rising (cut off at `built`), finished or a ruin. */
  function show(b, s) {
    b.plane.constant = b.y + (s.built >= 1 || s.ruin ? 100 : ROOF * Math.max(0.02, s.built));
    b.material.userData.own.uMemory.value = s.memory ? 1 : 0; // story 14: remembered under the fog
    const done = s.built >= 1, look = s.ruin ? 'ruin' : done ? 'done' : 'rising';
    if (look === b.look) return;
    b.look = look;
    b.material.userData.own.uChar.value = s.ruin ? 1 : 0;
    b.lod.position.y = b.y - (s.ruin ? RUIN_SINK : 0);
    b.lod.rotation.z = s.ruin ? RUIN_TILT : 0;
    b.lod.updateMatrixWorld(true);
    for (const d of b.doors) { d.mesh.visible = look === 'done'; if (d.panel) d.panel.visible = look === 'done'; }
    for (const m of [...b.movers.flag, ...b.movers.lights]) m.visible = look === 'done';
    if (look !== 'rising' && !b.settled) { // no longer a mover: drawn into the cached sun map
      b.settled = true;
      b.unmove(); b.unmove = null;
      for (const m of b.casters) { m.onBeforeShadow = () => {}; m.onAfterShadow = () => {}; stage.staticCaster(m); }
      b.unyard = b.movers.gantry.map((m) => stage.addMover(m));
    }
    if (b.settled) stage.invalidateShadow();
  }

  /** The gantry, the radar and the flag (hq_look.js); `record` the HQ's build record, null: not known. */
  function moveYard(b, s, dt, record) {
    const look = hqLook(record, b.look !== 'done');
    if (b.look !== 'done') return;
    if (look.works) { b.workT += dt; moving = true; }
    const du = gantryAt(b.workT);
    for (const m of b.movers.gantry) m.position.x = m.userData.x + du;
    if (s.memory) return; // remembered under the fog: nothing moves
    for (const m of b.movers.radar) m.rotation.y = -RADAR_RATE * clock - s.side * 2;
    for (const m of b.movers.flag) m.rotation.y = flagSwing(clock, s.side * 2.4);
  }

  function turnDoor(d, dt) {
    if (d.open === d.wantOpen) return;
    const step = Math.min(dt, 0.1) / Math.max(0.05, RULES.doorTime); // a stalled frame does not jump the door
    d.open = Math.abs(d.wantOpen - d.open) <= step ? d.wantOpen : d.open + Math.sign(d.wantOpen - d.open) * step;
    d.mesh.scale.y = 1 - (1 - DOOR_OPEN_SCALE) * d.open;
  }

  /** The launcher turns to the nearest enemy tank within the Hornet's range (the sim's pick, without the sight test) and tips to the launch pitch; no one near: it rests. */
  function preAim(b, tanks) {
    const range = RULES.hq.defence.range, s = b.site;
    let best = null, bestGap = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (t.side === s.side || !(t.hp > 0) || (t.exit && !t.exit.arrived)) continue;
      const gap = baseDistance(s, t.x, t.z);
      if (gap <= range && gap < bestGap) { best = t; bestGap = gap; }
    }
    if (best) {
      b.want = Math.atan2(best.z - s.z, best.x - s.x) - s.heading; // relative to the building (the LOD turns with it)
      b.wantPitch = Math.atan(4 * (RULES.hq.defence.arc ?? 0));
    } else b.wantPitch = IDLE_PITCH;
  }

  function turnLauncher(b, dt) {
    if (b.want === null) return;
    const d = Math.atan2(Math.sin(b.want - b.turn), Math.cos(b.want - b.turn)), step = LAUNCHER_RATE * dt;
    b.turn += Math.abs(d) <= step ? d : Math.sign(d) * step;
    const dp = b.wantPitch - b.pitch, sp = LAUNCHER_PITCH_RATE * dt;
    b.pitch += Math.abs(dp) <= sp ? dp : Math.sign(dp) * sp;
    b.recoil = Math.max(0, b.recoil - dt / RECOIL_TIME);
    for (const p of b.pivots) p.rotation.y = -b.turn; // model yaw: the front +x turns by -angle about y
    for (const h of b.heads) { h.rotation.z = b.pitch; h.position.x = h.userData.trunnion.x - RECOIL * b.recoil * b.recoil * (3 - 2 * b.recoil); } // tips up; the kick eases back
  }

  let moving = false, clock = 0, warm = null, standing = null;
  const view = {
    group,
    /** For prewarm.js (#117): a ruin outside the scene. Its shader is made and its models go up while the page loads, not in the frame in which the first HQ blows up (#355). null without the model. */
    prewarmRoot() { return ruinHere ? (warm ??= ruinOf(0)).lod : null; },
    /** ... and the paint mask of that ruin, to go to the graphics card with it. */
    prewarmTextures() { const mask = ruinHere && models.get(ruinMaskName(HQ)); return mask ? [mask] : []; },
    /** ... and what it draws once (#415): that ruin, and an HQ as it stands (make), outside the scene and the world. */
    prewarmOnce() {
      standing ??= make({ id: 0, side: 0, kind: 'hq', x: level.minX + level.width / 2, z: level.minZ + level.depth / 2, heading: 0, ...STRUCTURES.hq }).own;
      return [this.prewarmRoot(), standing].filter(Boolean);
    },
    /** The switches in metres of an HQ model with an lod3 (#238; main.js sets props_layout.js lod3DistancesFor), for every HQ now and later. */
    setLod3Distances(mid, far) {
      lod3Mid = mid; lod3Far = far;
      if (names.length === 3) for (const b of items.values()) { b.lod.levels[1].distance = mid; b.lod.levels[2].distance = far; if (b.ruin) b.ruin.lod.levels[1].distance = far; }
    },
    /** True while a garage door is still moving: the page must draw frames. */
    get animating() { return moving; },
    /**
     * `structures` the known buildings (the HQs among them are drawn: {id, side, kind, x, z, heading, length, width, built, ruin, memory}),
     * `dt` seconds, `doors` (Map id -> flags per door, doors.js doorWanted): 1 wants that garage door open, 0 shut; absent leaves them.
     * `tanks` (live tanks with side, x, z, hp): each standing HQ turns its launcher to the nearest enemy in range before it fires.
     * `yard` ({side, build}: the side whose HQ's build record {queue} this page knows, its own): the yard's crane works while it builds.
     */
    update(structures, dt = 0, doors = null, tanks = null, yard = null) {
      moving = false;
      beats.length = 0;
      clock += dt;
      for (const s of structures) {
        if (s.kind !== 'hq') continue;
        let b = items.get(s.id);
        if (!b) items.set(s.id, b = place(make(s)));
        const f = ruinHere ? falls.step(s, clock) : null;
        if (f && s.ruin) { b.material.userData.own.uMemory.value = s.memory ? 1 : 0; fall(b, s, f); continue; }
        show(b, s);
        moveYard(b, s, dt, yard?.side === s.side ? yard.build : null);
        if (b.look !== 'done') continue;
        const want = doors?.get(s.id);
        for (let i = 0; i < b.doors.length; i++) {
          const d = b.doors[i];
          if (d.shut) continue;
          if (doors) d.wantOpen = want?.[i] ?? 0;
          turnDoor(d, dt);
          if (d.open !== d.wantOpen) moving = true;
        }
        if (tanks) preAim(b, tanks);
        turnLauncher(b, dt);
      }
      for (const [id, b] of items) if (!structures.some((s) => s.id === id)) { drop(b); items.delete(id); }
    },
    /** An HQ's 'shot' events (events of the frame): the launcher snaps onto its target, tips to the launch pitch and kicks back. */
    onEvents(events) {
      falls.onEvents(events, clock);
      for (const e of events) {
        const b = e.type === 'shot' ? items.get(e.id) : null;
        if (!b) continue;
        b.want = b.turn = Math.atan2(e.to.z - e.z, e.to.x - e.x) - b.site.heading;
        b.wantPitch = launchPitch(e);
        b.recoil = 1;
      }
    },
    /** The blasts of the HQs that go up, this frame's (hq_climax.js beatsDue; main.js: the camera and the sounds). */
    beats,
    /** The same, after update(): to the combat view. */
    dress(combat) { for (const b of beats) combat.blast(b); },
    /** Empties everything (a new match: ids repeat). */
    reset() {
      falls.reset();
      for (const b of items.values()) drop(b);
      items.clear();
    },
    dispose() {
      view.reset();
      warm?.material.dispose();
      for (const g of geometries) g.dispose();
      for (const g of panelGeometries) g.dispose();
      litMat.dispose();
    },
  };
  return view;
}
