// The base buildings (polish task 16): one base_hq (tools/blender/kit/base_hq.py) per entry of
// level.baseSites (levels/<name>/base_sites.json), the same model for both sides, in its side's
// paint. A level without base sites draws nothing.
//
// Material: the tank material (tank_view.js createTankMaterial), which is the props' light model
// with the side paint by _part: the walls in the side's paint, crates in its fittings colour, the
// flag in its mark colour (SIDE_COLOR), concrete, earth and metal as built. Its bake is the bake
// at the building's centre, its mud none.
//
// Placement: the floor on the highest ground under the footprint (level.js baseGroundRange; the
// model's plinth reaches 1.2 m below it, tools/base_sites.mjs allows 1 m of height difference),
// turned by the site's heading as a tank (the model's front +X, rotation.y = -heading).
//
// A destroyed HQ is a ruin (update(hqHp), setRuin(side, on)): the material's uChar is 1 (burnt, as a
// wreck), the building sinks RUIN_SINK metres and tilts RUIN_TILT rad. Only a change of state
// touches anything (and redraws the cached sun map); the scorch on the ground is the soot map's.
//
// The rocket launcher (RULES.hq.defence, sim/hq_defence.js): the model's own node `launcher`, with its
// pivot as the node translation, a child of each LOD level. aim(side, angle) sets the world angle (as the
// sim's atan2(dz, dx)) it turns to at LAUNCHER_RATE rad/s (update's dt); the HQ's shot events call it.
// It is not part of the cached sun map (it moves), but casts a normal shadow.
//
// The garage doors (t33 build, t34 salvage, t40 repair on the vehicle bay's outer side wall; src/sim/doors.js DOORS lists them): the model's vehicle bay is open to the
// front, so each base gets separate simple roller doors (boxes in the side's paint colour, not in the exported model):
// the build door in the bay's opening (measured on tools/blender/kit/base_hq.py's bay), the salvage door on the command
// block's outer side wall (the repair door likewise on the bay's), in front of a dark panel that reads as the opening. update's
// third argument `doors` (index side * DOOR_COUNT + door, doors.js doorWanted) says whether a door is wanted open (1)
// or shut (0) (a unit is passing it); a door rolls up (its height shrinks into the lintel) or down
// at 1 / RULES.doorTime a second. Only the door's own change touches anything; `animating` is true while a door
// moves, so the page asks for frames only then (it draws every frame during a match anyway).
//
// A three.js LOD swaps the near and the far model at LOD_DISTANCE (300 m), as the props and the
// tanks do. The buildings never move, so they cast into the cached sun map (stage.staticCaster)
// and the stage redraws that map once they are in place.

import * as THREE from 'three';
import { lightUniforms } from './props_view.js';
import { bakeAt, LOD_DISTANCE } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { baseGroundRange } from '../world/level.js';
import { DOORS, DOOR_COUNT, doorPlane } from '../sim/doors.js';
import { RULES } from '../sim/rules.js';
import { SIDES } from '../ui/sides.js';

const LOD_HYSTERESIS = 0.05; // as tank_view.js
const RUIN_SINK = 0.6; // metres a destroyed HQ sinks
const RUIN_TILT = 0.04; // radians it leans
const LAUNCHER_RATE = 4; // radians a second the launcher turns
const DOOR_H = 2.6, DOOR_THICK = 0.25, DOOR_FLOOR = 0.13; // metres: the bay's clear opening (4.7 wide, roof edge 2.66 above the floor); the widths are in doors.js
const PANEL_THICK = 0.06, PANEL_COLOUR = 0x1b1d1f; // the dark opening behind a door on a wall
const DOOR_OPEN_SCALE = 0.04; // the rolled-up door's share of its height
const doorGeometry = (width) => new THREE.BoxGeometry(DOOR_THICK, DOOR_H, width).translate(0, -DOOR_H / 2, 0); // top edge at the origin

/** The models the level's base buildings need: base_hq near and far, or none without base sites. */
export function baseModelNames(level) {
  return level.baseSites?.length ? ['base_hq', 'base_hq_far'] : [];
}

/**
 * @param {object} stage createStage's stage (staticCaster, invalidateShadow)
 * @param {object} level the Level (baseSites, heights, bake)
 * @param {Map<string, object|null>} models loadKitModel results by name (baseModelNames())
 * @returns {{group: THREE.Group, setRuin(side, on): void, aim(side, angle): void, update(hqHp, dt?, doors?): void, animating: boolean, dispose(): void}}
 */
export function createBaseView(stage, level, models) {
  const group = new THREE.Group();
  group.name = 'bases';
  const materials = [];
  const near = models.get('base_hq')?.parts[0]?.geometry, far = models.get('base_hq_far')?.parts[0]?.geometry;
  if (level.baseSites?.length && (!near || !far)) console.warn('bases: model base_hq is not available; the base buildings are not drawn');
  if (!near || !far) return { group, setRuin() {}, aim() {}, update() {}, animating: false, dispose() {} };
  const nearL = models.get('base_hq')?.parts.find((p) => p.name === 'launcher'), farL = models.get('base_hq_far')?.parts.find((p) => p.name === 'launcher');
  const bySide = [null, null]; // {lod, material, y, ruin, pivots, want, turn, doors: [{mesh, open, wantOpen}]} per side
  const shared = lightUniforms(level);
  const geometries = DOORS.map((d) => doorGeometry(d.width)), panelGeometries = DOORS.map((d) => new THREE.BoxGeometry(PANEL_THICK, DOOR_H, d.width).translate(0, DOOR_FLOOR + DOOR_H / 2, 0));
  for (const b of level.baseSites) {
    const y = baseGroundRange(level, b)[1];
    const material = createTankMaterial(shared, b.side);
    const bake = bakeAt(level, b.x, b.z);
    material.userData.own.uBake.value.set(y, bake.clear, bake.sun, bake.sky);
    materials.push(material);
    const lod = new THREE.LOD();
    lod.name = `base ${b.side}`;
    const pivots = [];
    for (const [geometry, launcher, distance] of [[near, nearL, 0], [far, farL, LOD_DISTANCE]]) {
      const node = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = stage.shadows !== 'off';
      mesh.receiveShadow = true;
      stage.staticCaster(mesh);
      node.add(mesh);
      if (launcher) {
        const pivot = new THREE.Group();
        pivot.position.setFromMatrixPosition(launcher.matrix);
        const lm = new THREE.Mesh(launcher.geometry, material);
        lm.castShadow = stage.shadows !== 'off';
        lm.receiveShadow = true;
        pivot.add(lm);
        node.add(pivot);
        pivots.push(pivot);
      }
      lod.addLevel(node, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    lod.position.set(b.x, y, b.z);
    lod.rotation.y = -b.heading;
    lod.updateMatrixWorld(true);
    group.add(lod);
    const doorMaterial = new THREE.MeshLambertMaterial({ color: SIDES[b.side].paint });
    materials.push(doorMaterial);
    const doors = DOORS.map((d, i) => {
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
    bySide[b.side] = { lod, material, y, ruin: false, pivots, heading: b.heading, want: null, turn: 0, doors };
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
    for (const d of b.doors) { d.mesh.visible = !on; if (d.mesh.userData.panel) d.mesh.userData.panel.visible = !on; }
    stage.invalidateShadow();
  }
  let moving = false;
  function turnDoor(d, dt) {
    if (d.open === d.wantOpen) return;
    const step = Math.min(dt, 0.1) / Math.max(0.05, RULES.doorTime); // a stalled frame does not jump the door
    d.open = Math.abs(d.wantOpen - d.open) <= step ? d.wantOpen : d.open + Math.sign(d.wantOpen - d.open) * step;
    d.mesh.scale.y = 1 - (1 - DOOR_OPEN_SCALE) * d.open;
  }
  function aim(side, angle) {
    const b = bySide[side];
    if (b && !b.ruin) b.want = angle - b.heading; // relative to the building (the LOD turns with it)
  }
  return {
    group,
    setRuin,
    aim,
    /** True while a garage door is still moving: the page must draw frames. */
    get animating() { return moving; },
    /**
     * `hqHp` [side 0, side 1]: a side at 0 or less is a ruin; a full one is whole again (a rematch).
     * `doors` (index side * DOOR_COUNT + door, doors.js doorWanted): 1 wants that garage door open, 0 shut; absent leaves them.
     */
    update(hqHp, dt = 0, doors = null) {
      moving = false;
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
        if (!b || b.want === null) continue;
        const d = Math.atan2(Math.sin(b.want - b.turn), Math.cos(b.want - b.turn)), step = LAUNCHER_RATE * dt;
        b.turn += Math.abs(d) <= step ? d : Math.sign(d) * step;
        if (b.ruin) b.want = null;
        for (const p of b.pivots) p.rotation.y = -b.turn; // model yaw: the front +x turns by -angle about y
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
