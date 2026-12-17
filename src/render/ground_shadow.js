// The ground shadow mask (#214, quality layer groundShadow:mask): the sun's cached shadow map, filtered once for
// the ground instead of in every ground pixel of every frame. The sun does not move and the ground is a height
// field, so what the map says about the ground is a picture seen from above: one R8 texture over world x and z.
// Per texel one full-screen pass takes the ground's height (the terrain's height texture), the place that point has
// in the sun's map (the same matrix and normal offset the ground's vertex shader uses) and three.js's own getShadow
// (17 taps at the sun's radius, already widened where the window is limited). The ground and the decals then read
// it with one bilinear fetch (stage.js GROUND_SHADOW_GLSL).
//
// World x, z and not the sun's own plane: a ground point has one place there whatever its height, texels are square
// on the ground (the low sun stretches the sun's plane 2.5 times along its direction), and zoomed out the texture
// holds the level and nothing else (shadow_window.js groundMaskRect).
//
// When: after a redraw of the sun's map, and when the filter's width or the mask's rectangle changes without one
// (a pinch while the window is the whole level). Never per frame. The pass runs in the same frame, from the first
// object the scene draws (the sky): three.js has drawn the shadow maps by then and the ground has not been drawn.
// A nested render of a scene of its own, as three's Reflector does it: no lights in it, so its one program does not
// depend on which shadow maps are on. The outer render target, its viewport and scissor are set back after it.

import * as THREE from 'three';

const VERTEX = /* glsl */ `
uniform vec4 uGroundShadowRect;
varying vec2 vXZ;
void main() {
  vXZ = uGroundShadowRect.xy + uv / uGroundShadowRect.zw; // the bottom row is the lowest z
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
#include <packing>
#include <shadowmap_pars_fragment>
uniform sampler2D uHeight, uSunMap;
uniform float uClampOutside, uHeightOffset, uSize, uBias, uNormalBias, uRadius;
uniform vec4 uGrid;      // minX, minZ, cell, lowest height (terrain_view.js)
uniform vec2 uGridSize, uSunMapSize;
uniform mat4 uSunMatrix;
varying vec2 vXZ;
void main() {
  // The outermost texels are always lit, so clamp-to-edge gives "no shadow" everywhere outside the mask.
  vec2 p = gl_FragCoord.xy;
  if (min(p.x, p.y) < 1.0 || max(p.x, p.y) > uSize - 1.0) { gl_FragColor = vec4(1.0); return; }
  vec2 node = (vXZ - uGrid.xy) / uGrid.z;
  bool inLevel = all(greaterThanEqual(node, vec2(0.0))) && all(lessThanEqual(node, uGridSize - 1.0));
  // On a level with a field the ground outside goes on at the height of the level's edge (terrain_view.js TERRAIN_FIELD)
  float y = inLevel || uClampOutside > 0.5
    ? textureLod(uHeight, (clamp(node, vec2(0.0), uGridSize - 1.0) + 0.5) / uGridSize, 0.0).r + uHeightOffset : uGrid.w;
  // The terrain's normal is straight up in its vertex shader, so three.js's normal offset is a lift.
  vec4 coord = uSunMatrix * vec4(vXZ.x, y + uNormalBias, vXZ.y, 1.0);
  gl_FragColor = vec4(vec3(getShadow(uSunMap, uSunMapSize, uBias, uRadius, coord)), 1.0);
}`;

/**
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.DirectionalLight} sun its shadow's map, matrix, radius and biases are read at every pass
 * @param {THREE.DirectionalLight} mover the movers' light, whose map the ground reads through uMoverShadowMap
 * @param {number} size the mask's width and height in texels
 * @returns the mask: `uniforms` for the ground and the decals, setGround(terrain uniforms), rect (written by the
 *   stage), request() (draw it in the coming frame), draw() (called by the sky each frame), passes, size, bytes
 */
export function createGroundShadow(renderer, sun, mover, size) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    generateMipmaps: false, depthBuffer: false, stencilBuffer: false,
  });
  target.texture.name = 'ground shadow mask';
  const uniforms = {
    uGroundShadow: { value: target.texture },
    uGroundShadowRect: { value: new THREE.Vector4(0, 0, 1, 1) }, // minX, minZ, 1 / width, 1 / depth
    // The movers' map under a name of its own: the ground then reads nothing of three.js's directionalShadowMap
    // array, whose unused sun entry would still take one of the 16 texture units.
    uMoverShadowMap: { value: null },
  };
  const own = {
    uSunMap: { value: null }, uSunMapSize: { value: sun.shadow.mapSize }, uSunMatrix: { value: sun.shadow.matrix },
    uSize: { value: size }, uBias: { value: 0 }, uNormalBias: { value: 0 }, uRadius: { value: 1 },
    uGroundShadowRect: uniforms.uGroundShadowRect,
  };
  const material = new THREE.ShaderMaterial({
    name: 'ground shadow mask',
    uniforms: own,
    defines: { USE_SHADOWMAP: '', SHADOWMAP_TYPE_PCF: '' }, // three.js's getShadow, as renderer.shadowMap.type gives it
    vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const camera = new THREE.Camera();
  const rect = { x0: 0, z0: 0, width: 1, depth: 1 };
  let wanted = false, ready = false, passes = 0;

  return {
    uniforms, rect, size, bytes: size * size, target,
    get passes() { return passes; },
    /** The terrain's uniforms (terrain_view.js): the same objects, so textures remade after a lost context follow. */
    setGround({ uHeight, uHeightOffset, uGrid, uGridSize }, field = false) {
      Object.assign(own, { uHeight, uHeightOffset, uGrid, uGridSize, uClampOutside: { value: field ? 1 : 0 } });
      ready = true;
    },
    request() { wanted = true; },
    draw() {
      uniforms.uMoverShadowMap.value = mover.shadow.map ? mover.shadow.map.texture : null;
      if (!wanted || !ready || !sun.shadow.map || sun.shadow.needsUpdate) return;
      wanted = false;
      passes++;
      uniforms.uGroundShadowRect.value.set(rect.x0, rect.z0, 1 / rect.width, 1 / rect.depth);
      own.uSunMap.value = sun.shadow.map.texture;
      own.uBias.value = sun.shadow.bias;
      own.uNormalBias.value = sun.shadow.normalBias;
      own.uRadius.value = sun.shadow.radius;
      const previous = renderer.getRenderTarget(), face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(previous, face, level);
    },
  };
}
