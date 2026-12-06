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
// A three.js LOD swaps the near and the far model at LOD_DISTANCE (300 m), as the props and the
// tanks do. The buildings never move, so they cast into the cached sun map (stage.staticCaster)
// and the stage redraws that map once they are in place.

import * as THREE from 'three';
import { lightUniforms } from './props_view.js';
import { bakeAt, LOD_DISTANCE } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { baseGroundRange } from '../world/level.js';

const LOD_HYSTERESIS = 0.05; // as tank_view.js
const RUIN_SINK = 0.6; // metres a destroyed HQ sinks
const RUIN_TILT = 0.04; // radians it leans
const LAUNCHER_RATE = 4; // radians a second the launcher turns

/** The models the level's base buildings need: base_hq near and far, or none without base sites. */
export function baseModelNames(level) {
  return level.baseSites?.length ? ['base_hq', 'base_hq_far'] : [];
}

/**
 * @param {object} stage createStage's stage (staticCaster, invalidateShadow)
 * @param {object} level the Level (baseSites, heights, bake)
 * @param {Map<string, object|null>} models loadKitModel results by name (baseModelNames())
 * @returns {{group: THREE.Group, setRuin(side, on): void, aim(side, angle): void, update(hqHp, dt?): void, dispose(): void}}
 */
export function createBaseView(stage, level, models) {
  const group = new THREE.Group();
  group.name = 'bases';
  const materials = [];
  const near = models.get('base_hq')?.parts[0]?.geometry, far = models.get('base_hq_far')?.parts[0]?.geometry;
  if (level.baseSites?.length && (!near || !far)) console.warn('bases: model base_hq is not available; the base buildings are not drawn');
  if (!near || !far) return { group, setRuin() {}, aim() {}, update() {}, dispose() {} };
  const nearL = models.get('base_hq')?.parts.find((p) => p.name === 'launcher'), farL = models.get('base_hq_far')?.parts.find((p) => p.name === 'launcher');
  const bySide = [null, null]; // {lod, material, y, ruin, pivots, want, turn} per side
  const shared = lightUniforms(level);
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
      const level = new THREE.Group();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = stage.shadows !== 'off';
      mesh.receiveShadow = true;
      stage.staticCaster(mesh);
      level.add(mesh);
      if (launcher) {
        const pivot = new THREE.Group();
        pivot.position.setFromMatrixPosition(launcher.matrix);
        const lm = new THREE.Mesh(launcher.geometry, material);
        lm.castShadow = stage.shadows !== 'off';
        lm.receiveShadow = true;
        pivot.add(lm);
        level.add(pivot);
        pivots.push(pivot);
      }
      lod.addLevel(level, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    lod.position.set(b.x, y, b.z);
    lod.rotation.y = -b.heading;
    lod.updateMatrixWorld(true);
    group.add(lod);
    bySide[b.side] = { lod, material, y, ruin: false, pivots, heading: b.heading, want: null, turn: 0 };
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
    stage.invalidateShadow();
  }
  function aim(side, angle) {
    const b = bySide[side];
    if (b && !b.ruin) b.want = angle - b.heading; // relative to the building (the LOD turns with it)
  }
  return {
    group,
    setRuin,
    aim,
    /** `hqHp` [side 0, side 1]: a side at 0 or less is a ruin; a full one is whole again (a rematch). */
    update(hqHp, dt = 0) {
      for (let s = 0; s < 2; s++) {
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
      group.clear();
    },
  };
}
