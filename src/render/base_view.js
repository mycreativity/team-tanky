// The base buildings (polish task 16): one base_hq (tools/blender/kit/power_buildings.py, #241) per entry of
// level.baseSites (levels/<name>/base_sites.json), the same model for both sides, in the same neutral
// paint (issue #111: realistic walls; the side shows by its flag). A level without base sites draws nothing.
//
// Material: the tank material (tank_view.js createTankMaterial), which is the props' light model
// with the paint by _part (sides.js paintOf with no kind): the walls in BUILDING_PAINT (an olive concrete), crates
// in FITTINGS, the flag in the side's accent, concrete, earth and metal as built; with the HQ's paint mask
// (assets/models/buildings/base_hq/base_hq_lod1_mask.png, baseMaskNames; loaded with the model, a missing one is the plain
// paint): camo, markings and wear (Task 12). Its bake is the bake at the building's centre, its mud none.
//
// Placement: the floor on the highest ground under the footprint (level.js baseGroundRange; the
// model's plinth reaches 1.2 m below it, tools/base_sites.mjs allows 1 m of height difference),
// turned by the site's heading as a tank (the model's front +X, rotation.y = -heading).
//
// A destroyed HQ is a ruin (update(hqHp), setRuin(side, on)): the material's uChar is 1 (burnt, as a
// wreck), the building sinks RUIN_SINK metres and tilts RUIN_TILT rad. Only a change of state
// touches anything (and redraws the cached sun map); the scorch on the ground is the soot map's.
//
// The rocket launcher (RULES.hq.defence, sim/hq_defence.js): the model's own nodes, masked like the rest:
// `launcher` (the turntable and yoke; its node translation the pivot) yaws, its child `launcher_head`
// (the housing and tubes; at the trunnion) tips and kicks back, in each LOD level. aim(side, angle) sets
// the world angle (as the sim's atan2(dz, dx)) it turns to at LAUNCHER_RATE rad/s (update's dt); the
// HQ's shot events call it. It is not part of the cached sun map (it moves), but casts a normal shadow.
//
// The garage doors (t33 build, t34 salvage, t40 repair on the yard's outer side wall; src/sim/doors.js DOORS lists them): the near model's own nodes
// door_build (in the yard's gate), door_salvage and door_repair (#241), drawn from that one model at every distance, outside the LOD. Behind the last two the
// model has the dark opening: the salvage door's in the base, the repair door's in the node opening_repair on a whole wall, drawn only while DOORS has a
// repair door (#242 takes it away: no hole is left). A model without door nodes (the tests) gets plain boxes with dark panels. update's
// third argument `doors` (index side * DOOR_COUNT + door, doors.js doorWanted) says whether a door is wanted open (1)
// or shut (0) (a unit is passing it); a door rolls up (its height shrinks into the lintel) or down
// at 1 / RULES.doorTime a second. Only the door's own change touches anything; `animating` is true while a door
// moves, so the page asks for frames only then (it draws every frame during a match anyway).
//
// What else moves (hq_look.js): the gantry crane over the open yard rolls while the HQ builds (update's `builds`, only the own side's is known) and a
// bare Mule stands under it while one is built; the radar turns; the flag (the player's colour, the sticker from the emblem atlas) sways. Each of them in every level.
//
// A three.js LOD swaps the near and the far model at LOD_DISTANCE (300 m), as the props and the
// tanks do; with an lod3 (model_files.js LOD3, #238) it has a medium level, switching at setLod3Distances. The buildings never move, so they cast into the cached sun map (stage.staticCaster)
// and the stage redraws that map once they are in place.

import * as THREE from 'three';
import { lightUniforms } from './props_view.js';
import { bakeAt, LOD_DISTANCE, LOD3_PHONE_MID, LOD3_PHONE_FAR } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { BUILDINGS, EMBLEMS_NAME, LOD3, matchModelNames, maskName } from './model_files.js';
import { gantryAt, hqLook, RADAR_RATE } from './hq_look.js';
import { flagSwing } from './power_look.js';

const HQ = 'base_hq';
const HQ_MASK = maskName(BUILDINGS, HQ, 1);
import { baseGroundRange, baseDistance } from '../world/level.js';
import { DOORS, DOOR_COUNT, doorPlane } from '../sim/doors.js';
import { RULES } from '../sim/rules.js';
import { BUILDING_PAINT } from '../ui/sides.js';

const LOD_HYSTERESIS = 0.05; // as tank_view.js
const RUIN_SINK = 0.6; // metres a destroyed HQ sinks
const RUIN_TILT = 0.04; // radians it leans
const LAUNCHER_RATE = 6; // radians a second the turret turns
const LAUNCHER_PITCH_RATE = 2.5; // and tips
const IDLE_PITCH = 0.3; // rad the head rests at
const RECOIL = 0.2, RECOIL_TIME = 0.7; // metres the head kicks back on a launch (inside its yoke), and seconds it takes to settle

const DOOR_H = 4.4, DOOR_THICK = 0.25, DOOR_FLOOR = 0.13; // metres: the bay's clear opening (4.7 wide, bay roof 4.7 above the floor, story 13); the widths are in doors.js
const PANEL_THICK = 0.06, PANEL_COLOUR = 0x1b1d1f; // the dark opening behind a door on a wall
const DOOR_OPEN_SCALE = 0.04; // the rolled-up door's share of its height
const doorGeometry = (width) => new THREE.BoxGeometry(DOOR_THICK, DOOR_H, width).translate(0, -DOOR_H / 2, 0); // top edge at the origin

/** The models the level's base buildings need: base_hq near and far (and medium with an lod3), or none without base sites. */
export function baseModelNames(level, lod3 = LOD3) {
  return level.baseSites?.length ? matchModelNames(BUILDINGS, HQ, lod3) : [];
}

/** Their paint mask (tools/blender/kit/power_buildings.py, load with tank_view.js loadTankMasks): base_hq_mask, or none without base sites. */
export function baseMaskNames(level) {
  return level.baseSites?.length ? [HQ_MASK] : [];
}

/**
 * @param {object} stage createStage's stage (staticCaster, invalidateShadow)
 * @param {object} level the Level (baseSites, heights, bake)
 * @param {Map<string, object|null>} models loadKitModel results by name (baseModelNames()), and the mask textures (baseMaskNames(); null: plain paint)
 * @param {object} [opts] `lod3`: model_files.js LOD3's shape, whether base_hq has a third level (only the tests give another)
 * @returns {{group: THREE.Group, setRuin(side, on): void, aim(side, angle): void, setLod3Distances(mid, far): void, update(hqHp, dt?, doors?): void, animating: boolean, dispose(): void}}
 */
export function createBaseView(stage, level, models, opts = {}) {
  const group = new THREE.Group();
  group.name = 'bases';
  const materials = [];
  const part = (name, node) => models.get(name)?.parts.find((p) => p.name === node) ?? null;
  const names = matchModelNames(BUILDINGS, HQ, opts.lod3 ?? LOD3); // near, far; or near, medium, far
  const bases = names.map((n) => part(n, 'base')?.geometry);
  if (level.baseSites?.length && !bases.every(Boolean)) console.warn('bases: model base_hq is not available; the base buildings are not drawn');
  if (!bases.every(Boolean)) return { group, setRuin() {}, aim() {}, setLod3Distances() {}, update() {}, animating: false, dispose() {} };
  let lod3Mid = LOD3_PHONE_MID, lod3Far = LOD3_PHONE_FAR; // the switches with an lod3 (setLod3Distances); with two levels far is LOD_DISTANCE
  const mask = models.get(HQ_MASK) ?? null;
  /** The launcher of one LOD level: the yaw part at its pivot, the head at the trunnion relative to it (model frame); null parts are left out. */
  const launcherOf = (name) => {
    const yaw = part(name, 'launcher'), head = part(name, 'launcher_head');
    const pivot = yaw ? new THREE.Vector3().setFromMatrixPosition(yaw.matrix) : new THREE.Vector3();
    const trunnion = head ? new THREE.Vector3().setFromMatrixPosition(head.matrix).sub(pivot) : new THREE.Vector3();
    return { yaw: yaw?.geometry ?? null, head: head?.geometry ?? null, pivot, trunnion };
  };
  const bySide = [null, null]; // {lod, material, y, ruin, pivots, want, turn, doors: [{mesh, open, wantOpen}]} per side
  const shared = lightUniforms(level);
  const geometries = DOORS.map((d) => doorGeometry(d.width)), panelGeometries = DOORS.map((d) => new THREE.BoxGeometry(PANEL_THICK, DOOR_H, d.width).translate(0, DOOR_FLOOR + DOOR_H / 2, 0));
  for (const b of level.baseSites) {
    const y = baseGroundRange(level, b)[1];
    const material = createTankMaterial(shared, b.side, mask, null, { emblems: models.get(EMBLEMS_NAME) ?? null });
    const bake = bakeAt(level, b.x, b.z);
    material.userData.own.uBake.value.set(y, bake.clear, bake.sun, bake.sky);
    materials.push(material);
    const lod = new THREE.LOD();
    lod.name = `base ${b.side}`;
    const pivots = [];
    const heads = [];
    const movers = { gantry: [], radar: [], new_mule: [], flag: [] }; // hq_look.js: one of each per level
    const levels = names.map((name, i) => [bases[i], i === 0 ? 0 : i === names.length - 1 ? (names.length === 3 ? lod3Far : LOD_DISTANCE) : lod3Mid, name]);
    for (const [geometry, distance, name] of levels) {
      const l = launcherOf(name);
      const node = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = stage.shadows !== 'off';
      mesh.receiveShadow = true;
      stage.staticCaster(mesh);
      node.add(mesh);
      const pivot = new THREE.Group(); // yaw
      pivot.position.copy(l.pivot);
      const head = new THREE.Group(); // pitch and recoil
      head.position.copy(l.trunnion);
      head.userData.trunnion = l.trunnion;
      for (const [g, parent] of [[l.yaw, pivot], [l.head, head]]) {
        if (!g) continue;
        const m = new THREE.Mesh(g, material);
        m.castShadow = stage.shadows !== 'off';
        m.receiveShadow = true;
        parent.add(m);
      }
      pivot.add(head);
      node.add(pivot);
      for (const [key, list] of Object.entries(movers)) {
        const p = part(name, key);
        if (!p) continue;
        const m = new THREE.Mesh(p.geometry, material);
        p.matrix.decompose(m.position, m.quaternion, m.scale);
        m.userData.x = m.position.x;
        m.castShadow = stage.shadows !== 'off' && (key === 'gantry' || key === 'new_mule'); // the radar's and the flag's would stand still in the cached sun map
        m.receiveShadow = key !== 'flag'; // a thin double sheet
        m.visible = key !== 'new_mule';
        node.add(m);
        list.push(m);
      }
      pivots.push(pivot);
      heads.push(head);
      lod.addLevel(node, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    lod.position.set(b.x, y, b.z);
    lod.rotation.y = -b.heading;
    lod.updateMatrixWorld(true);
    group.add(lod);
    let doorMaterial = null;
    const atSite = new THREE.Matrix4().makeRotationY(-b.heading).setPosition(b.x, y, b.z);
    const fixed = (p, name) => { // a near node that stands outside the LOD
      const m = new THREE.Mesh(p.geometry, material);
      atSite.clone().multiply(p.matrix).decompose(m.position, m.quaternion, m.scale);
      m.name = name;
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const doors = DOORS.map((d, i) => {
      const own = part(names[0], `door_${d.name}`);
      if (own) {
        const mesh = fixed(own, `door ${b.side} ${d.name}`), opening = part(names[0], `opening_${d.name}`);
        if (opening) mesh.userData.panel = fixed(opening, `opening ${b.side} ${d.name}`);
        return { mesh, open: 0, wantOpen: 0 };
      }
      if (!doorMaterial) materials.push(doorMaterial = new THREE.MeshLambertMaterial({ color: BUILDING_PAINT }));
      const p = doorPlane(b, i), mesh = new THREE.Mesh(geometries[i], doorMaterial);
      mesh.position.set(p.x - p.nx * d.inset, y + DOOR_FLOOR + DOOR_H, p.z - p.nz * d.inset);
      mesh.rotation.y = -(b.heading + d.face);
      mesh.name = `door ${b.side} ${d.name}`;
      group.add(mesh);
      if (i > 0) { // a door in a wall: the dark opening behind it
        const panelMaterial = new THREE.MeshBasicMaterial({ color: PANEL_COLOUR });
        materials.push(panelMaterial);
        const panel = new THREE.Mesh(panelGeometries[i], panelMaterial);
        panel.position.set(p.x + p.nx * PANEL_THICK / 2, y, p.z + p.nz * PANEL_THICK / 2);
        panel.rotation.y = mesh.rotation.y;
        panel.name = `opening ${b.side} ${d.name}`;
        group.add(panel);
        mesh.userData.panel = panel;
      }
      return { mesh, open: 0, wantOpen: 0 };
    });
    bySide[b.side] = { site: b, lod, material, y, ruin: false, pivots, heads, heading: b.heading, want: null, turn: 0, wantPitch: IDLE_PITCH, pitch: IDLE_PITCH, recoil: 0, doors, movers, workT: 0 };
  }
  stage.invalidateShadow();
  function setRuin(side, on) {
    const b = bySide[side];
    if (!b || b.ruin === on) return;
    b.ruin = on;
    b.material.userData.own.uChar.value = on ? 1 : 0;
    b.lod.position.y = b.y - (on ? RUIN_SINK : 0);
    b.lod.rotation.z = on ? RUIN_TILT : 0;
    b.lod.updateMatrixWorld(true);
    for (const m of b.movers.flag) m.visible = !on;
    for (const d of b.doors) { d.mesh.visible = !on; if (d.mesh.userData.panel) d.mesh.userData.panel.visible = !on; }
    stage.invalidateShadow();
  }
  let moving = false, clock = 0;
  /** The gantry, the Mule on the stocks, the radar and the flag of side `s` (hq_look.js); `record` its build record, null: not known. */
  function moveYard(b, s, dt, record) {
    const look = hqLook(record, b.ruin);
    if (look.works) { b.workT += dt; moving = true; }
    const du = gantryAt(b.workT);
    for (const m of b.movers.gantry) m.position.x = m.userData.x + du;
    for (const m of b.movers.new_mule) m.visible = look.mule;
    if (b.ruin) return;
    for (const m of b.movers.radar) m.rotation.y = -RADAR_RATE * clock - s * 2;
    for (const m of b.movers.flag) m.rotation.y = flagSwing(clock, s * 2.4);
  }
  function turnDoor(d, dt) {
    if (d.open === d.wantOpen) return;
    const step = Math.min(dt, 0.1) / Math.max(0.05, RULES.doorTime); // a stalled frame does not jump the door
    d.open = Math.abs(d.wantOpen - d.open) <= step ? d.wantOpen : d.open + Math.sign(d.wantOpen - d.open) * step;
    d.mesh.scale.y = 1 - (1 - DOOR_OPEN_SCALE) * d.open;
  }
  /** Turn the turret of `side` to world angle `angle` (as the sim's atan2(dz, dx)) and tip it to `pitch`; `fired` kicks the head back. */
  function aim(side, angle, pitch = 0.3, fired = false) {
    const b = bySide[side];
    if (!b || b.ruin) return;
    b.want = angle - b.heading; // relative to the building (the LOD turns with it)
    b.wantPitch = pitch;
    if (fired) { b.recoil = 1; b.turn = b.want; } // a launch snaps the turret onto its target
  }
  /** The turret of side `s` turns to the nearest enemy tank within the Hornet's range (the sim's pick, without the sight test) and tips to the launch pitch; no one near: it rests. */
  function preAim(b, s, tanks) {
    const range = RULES.hq.defence.range;
    let best = null, bestGap = Infinity;
    for (let i = 0; i < tanks.length; i++) {
      const t = tanks[i];
      if (t.side === s || !(t.hp > 0) || (t.exit && !t.exit.arrived)) continue;
      const gap = baseDistance(b.site, t.x, t.z);
      if (gap <= range && gap < bestGap) { best = t; bestGap = gap; }
    }
    if (best) {
      b.want = Math.atan2(best.z - b.site.z, best.x - b.site.x) - b.heading;
      b.wantPitch = Math.atan(4 * (RULES.hq.defence.arc ?? 0));
    } else b.wantPitch = IDLE_PITCH;
  }
  return {
    group,
    setRuin,
    aim,
    /** The switches in metres of an HQ model with an lod3 (#238; main.js sets props_layout.js lod3DistancesFor), for every base now and later. */
    setLod3Distances(mid, far) {
      lod3Mid = mid; lod3Far = far;
      if (names.length === 3) for (const b of bySide) if (b) { b.lod.levels[1].distance = mid; b.lod.levels[2].distance = far; }
    },
    /** True while a garage door is still moving: the page must draw frames. */
    get animating() { return moving; },
    /**
     * `hqHp` [side 0, side 1]: a side at 0 or less is a ruin; a full one is whole again (a rematch).
     * `tanks` (live tanks with side, x, z, hp): each live base turns to the nearest enemy in range before it fires.
     * `builds` ([side 0, side 1], each a build record {queue} or null for one this player does not know): the yard's crane works while one builds.
     * `doors` (index side * DOOR_COUNT + door, doors.js doorWanted): 1 wants that garage door open, 0 shut; absent leaves them.
     */
    update(hqHp, dt = 0, doors = null, tanks = null, builds = null) {
      moving = false;
      clock += dt;
      for (let s = 0; s < 2; s++) {
        const bd = bySide[s];
        if (bd) {
          for (let i = 0; i < DOOR_COUNT; i++) {
            const d = bd.doors[i];
            if (doors) d.wantOpen = doors[s * DOOR_COUNT + i];
            turnDoor(d, dt);
            if (d.open !== d.wantOpen) moving = true;
          }
        }
        if (hqHp[s] !== undefined) setRuin(s, hqHp[s] <= 0);
        const b = bySide[s];
        if (b) moveYard(b, s, dt, builds?.[s] ?? null);
        if (b && tanks && !b.ruin) preAim(b, s, tanks);
        if (!b || b.want === null) continue;
        const d = Math.atan2(Math.sin(b.want - b.turn), Math.cos(b.want - b.turn)), step = LAUNCHER_RATE * dt;
        b.turn += Math.abs(d) <= step ? d : Math.sign(d) * step;
        const dp = b.wantPitch - b.pitch, sp = LAUNCHER_PITCH_RATE * dt;
        b.pitch += Math.abs(dp) <= sp ? dp : Math.sign(dp) * sp;
        b.recoil = Math.max(0, b.recoil - dt / RECOIL_TIME);
        if (b.ruin) b.want = null;
        for (const p of b.pivots) p.rotation.y = -b.turn; // model yaw: the front +x turns by -angle about y
        for (const h of b.heads) { h.rotation.z = b.pitch; h.position.x = h.userData.trunnion.x - RECOIL * b.recoil * b.recoil * (3 - 2 * b.recoil); } // tips up; the kick eases back
      }
    },
    dispose() {
      for (const m of materials) m.dispose();
      for (const g of geometries) g.dispose();
      for (const g of panelGeometries) g.dispose();
      group.clear();
    },
  };
}
