// The debug grid overlay (?grid, or the "grid" toggle of the debug panel): the 2 m squares of the driving grid draped
// on the ground and the places a vehicle cannot go. A design and checking aid, never part of the look. It lives in the
// terrain's fragment shader (terrain_view.js), so the lines follow every slope and cliff by construction: the square
// is found from the world x and z of each pixel.
//
//  - lines: the edges of the nav cells (NAV_CELL, the squares a building is placed on), a constant LINE_PX wide on
//    screen (fwidth). They fade out when a square is under FADE_PX pixels across, so the overview does not turn into moire.
//  - red tint: every 2 m nav cell a tank cannot enter (buildNavGrid + applyObstacles: deep water,
//    slopes over MAX_SLOPE_TAN, rock, trees and rock formations), from a texture of the nav
//    grid, sampled without smoothing so the cells show as they are. Mud is a faint orange.
//  - water: the sea is drawn over the ground (water_view.js) and is no-go by definition.
//    Shallows are translucent, so the red of the ground below shows through there; the deep
//    sea hides the ground and with it the overlay. Water_view is not touched.
//
// Placing a building does not use this (render/placement_view.js draws its own squares).
//
// Costs nothing when off: the GLSL is behind a define (TERRAIN_GRID), so the ground shader is
// the same one as without this file. Turning it on recompiles the ground shader once and builds
// the nav grid and its texture on first use.

import * as THREE from 'three';
import { NAV_CELL, buildNavGrid, navMask } from '../world/navgrid.js';

const LINE_PX = 1.2; // line width on screen
const FADE_PX = [5, 12]; // a square narrower than the first on screen has no lines; fully drawn from the second

export const GRID_PARS = /* glsl */ `
#ifdef TERRAIN_GRID
uniform sampler2D uNavMask;
uniform vec4 uNavGrid;   // minX, minZ, cell, 0
uniform vec2 uNavSize;   // cells along x and z
#endif
`;

// Runs just before the colour is written (lit colour in outgoingLight, linear).
export const GRID_MAIN = /* glsl */ `
#ifdef TERRAIN_GRID
{
  vec2 gxz = vTerrain.xz;
  vec3 gcol = outgoingLight;
  // the exact 2 m cells
  vec2 nuv = ((gxz - uNavGrid.xy) / uNavGrid.z + 0.5) / uNavSize;
  if (all(greaterThanEqual(nuv, vec2(0.0))) && all(lessThanEqual(nuv, vec2(1.0)))) {
    vec4 nm = texture2D(uNavMask, nuv);
    gcol = mix(gcol, vec3(0.85, 0.4, 0.08), 0.28 * nm.g);
    gcol = mix(gcol, vec3(1.0, 0.1, 0.06), 0.4 * nm.r);
  }
  // the cell edges (cells are centred on the nodes, so the edges lie half a cell off them)
  vec2 cell = (gxz - uNavGrid.xy) / uNavGrid.z + 0.5;
  vec2 f = abs(fract(cell) - 0.5); // 0.5 at an edge
  vec2 fw = max(fwidth(cell), vec2(1e-5));
  vec2 px = (0.5 - f) / fw; // pixels to the nearest edge on each axis
  float line = clamp(${(LINE_PX * 0.5).toFixed(2)} - min(px.x, px.y) + 0.5, 0.0, 1.0);
  float fade = smoothstep(${FADE_PX[0].toFixed(1)}, ${FADE_PX[1].toFixed(1)}, 1.0 / max(max(fw.x, fw.y), 1e-5));
  gcol = mix(gcol, vec3(0.9, 0.95, 0.9), 0.6 * line * fade);
  outgoingLight = gcol;
}
#endif
`;

function texture(data, w, h, filter) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = t.minFilter = filter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

/**
 * The uniforms the overlay's GLSL reads, with 1 x 1 stand-ins until prepare() is called.
 * prepare() builds the nav grid of the level and the textures (once); dispose() frees them.
 */
export function createGridOverlay(level) {
  const blank = texture(new Uint8Array(4), 1, 1, THREE.NearestFilter);
  const uniforms = {
    uNavMask: { value: blank },
    uNavGrid: { value: new THREE.Vector4(0, 0, NAV_CELL, 0) },
    uNavSize: { value: new THREE.Vector2(1, 1) },
  };
  let mask = null;

  function build() {
    const nav = buildNavGrid(level);
    mask = texture(navMask(nav), nav.nx, nav.nz, THREE.NearestFilter);
    uniforms.uNavMask.value = mask;
    uniforms.uNavGrid.value.set(nav.minX, nav.minZ, nav.cell, 0);
    uniforms.uNavSize.value.set(nav.nx, nav.nz);
  }

  return {
    uniforms,
    prepare() { if (!mask) build(); },
    /** After a lost WebGL context: the texture is made again from the nav data. */
    rebuild() { if (mask) { mask.dispose(); mask = null; build(); } },
  };
}
