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
// A three.js LOD swaps the near and the far model at LOD_DISTANCE (300 m), as the props and the
// tanks do. The buildings never move, so they cast into the cached sun map (stage.staticCaster)
// and the stage redraws that map once they are in place.

import * as THREE from 'three';
import { lightUniforms } from './props_view.js';
import { bakeAt, LOD_DISTANCE } from './props_layout.js';
import { createTankMaterial } from './tank_view.js';
import { baseGroundRange } from '../world/level.js';

const LOD_HYSTERESIS = 0.05; // as tank_view.js

/** The models the level's base buildings need: base_hq near and far, or none without base sites. */
export function baseModelNames(level) {
  return level.baseSites?.length ? ['base_hq', 'base_hq_far'] : [];
}

/**
 * @param {object} stage createStage's stage (staticCaster, invalidateShadow)
 * @param {object} level the Level (baseSites, heights, bake)
 * @param {Map<string, object|null>} models loadKitModel results by name (baseModelNames())
 * @returns {{group: THREE.Group, dispose(): void}}
 */
export function createBaseView(stage, level, models) {
  const group = new THREE.Group();
  group.name = 'bases';
  const materials = [];
  const near = models.get('base_hq')?.parts[0]?.geometry, far = models.get('base_hq_far')?.parts[0]?.geometry;
  if (level.baseSites?.length && (!near || !far)) console.warn('bases: model base_hq is not available; the base buildings are not drawn');
  if (!near || !far) return { group, dispose() {} };
  const shared = lightUniforms(level);
  for (const b of level.baseSites) {
    const y = baseGroundRange(level, b)[1];
    const material = createTankMaterial(shared, b.side);
    const bake = bakeAt(level, b.x, b.z);
    material.userData.own.uBake.value.set(y, bake.clear, bake.sun, bake.sky);
    materials.push(material);
    const lod = new THREE.LOD();
    lod.name = `base ${b.side}`;
    for (const [geometry, distance] of [[near, 0], [far, LOD_DISTANCE]]) {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = stage.shadows !== 'off';
      mesh.receiveShadow = true;
      stage.staticCaster(mesh);
      lod.addLevel(mesh, distance, distance > 0 ? LOD_HYSTERESIS : 0);
    }
    lod.position.set(b.x, y, b.z);
    lod.rotation.y = -b.heading;
    lod.updateMatrixWorld(true);
    group.add(lod);
  }
  stage.invalidateShadow();
  return {
    group,
    dispose() {
      for (const m of materials) m.dispose();
      group.clear();
    },
  };
}
