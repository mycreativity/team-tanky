// The ground: one grid mesh that follows the camera, raised in the vertex shader from the
// level's height texture and lit per pixel with the baked visibility (research sections 2
// and 3). Nothing about the ground is in the mesh itself, so later changes to the ground
// (craters) are texture updates only.
//
// The grid (terrain_grid.js): concentric square rings around the camera focus, 128 quads
// across each (DETAIL), LEVELS rings. Ring 0 has the finest spacing, every ring outwards
// twice the spacing of the one inside, and the rings are stitched so there are no cracks.
// Every frame update(camera) measures how far the camera's view of the ground reaches from
// the focus (the four corner rays met with the lowest and the highest ground of the level,
// so hills and the sea floor at the top of the screen are covered too) and picks the
// finest spacing: the height cell (0.5 m) at the default view, doubled whenever the rings
// would not reach (zoomed out). The grid moves in steps of its coarsest spacing, so every
// vertex always sits on a height node of its own ring and nothing swims while panning.
// Outside the level the ground lies at the level's lowest height (as sampleHeight).
//
// Shading (research section 2), in linear colour:
//   albedo * (sun * max(dot(N, L), 0) * min(bakedSun, liveShadow)
//             + mix(coolShadow, sky, N.y * 0.5 + 0.5) * bakedSky)
// N from the height texture in the fragment shader, by central differences NORMAL_REACH
// metres either side (wide enough to hide the 0.01 m steps of height.u16); bakedSun and
// bakedSky from bake.png; liveShadow from the shadow map (props, later). The terrain does
// not cast into the shadow map: its own shadows are in the bake. Albedo is a flat colour
// per ground channel for now (textures come in Task 11). The colours of the light are
// GROUND_LIGHT in stage.js.
//
// Textures are made from the Level's arrays and remade from them by rebuildTextures(),
// which runs on webglcontextrestored: the Level is the authority, the GPU only a copy.

import * as THREE from 'three';
import { applyHaze, GROUND_LIGHT, SEA_COLOR } from './stage.js';
import { buildTerrainGrid, placeTerrainGrid } from './terrain_grid.js';
import { GROUND } from '../world/level.js';

const LEVELS = 4; // rings: 0.5, 1, 2 and 4 m at the default view, reaching 256 m from the focus
// Per `detail` quality level: half-size of ring 0 in quads (64: 32 m at 0.5 m) and the
// smallest spacing in height cells. Fewer quads at twice the spacing reach as far.
const DETAIL = { high: { quads: 64, cells: 1 }, low: { quads: 32, cells: 2 }, off: { quads: 16, cells: 4 } };
const REACH_MARGIN = 8; // metres beyond the measured view of the ground
const NORMAL_REACH = 1.0; // metres either side for the normal

// Flat albedo per ground channel (sRGB), from the visual targets; GROUND order.
const GROUND_COLORS = {
  grass: '#8a8f45',
  grass_dry: '#a89a55',
  earth: '#a98a5c',
  path: '#b89a6c',
  mud: '#5a4a3a',
  sand: '#c2a77a',
  sand_wet: '#6b5a45',
  rock: '#9a9690',
};

const SEA_SIZE = 40000; // metres; reaches far beyond any view into the haze

const VERTEX_PARS = /* glsl */ `
uniform sampler2D uHeight;
uniform float uHeightOffset;
uniform vec4 uGrid;      // minX, minZ, cell, lowest height (used outside the level)
uniform vec2 uGridSize;  // nodes along x and z
uniform vec3 uPlace;     // world x and z of the grid's (0, 0), spacing of ring 0
varying vec3 vTerrain;
`;

const VERTEX_MAIN = /* glsl */ `
  vec2 wxz = uPlace.xy + position.xz * uPlace.z;
  vec2 node = floor((wxz - uGrid.xy) / uGrid.z + 0.5);
  float h = uGrid.w;
  if (all(greaterThanEqual(node, vec2(0.0))) && all(lessThanEqual(node, uGridSize - 1.0))) {
    h = texelFetch(uHeight, ivec2(node), 0).r + uHeightOffset;
  }
  vec3 transformed = vec3(wxz.x, h, wxz.y);
  vTerrain = transformed;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uHeight, uGroundA, uGroundB, uBake;
uniform vec4 uGrid;
uniform vec2 uGridSize;
uniform vec3 uSunDir, uSunColor, uSky, uCoolShadow;
uniform vec3 uGroundColors[8];
varying vec3 vTerrain;

vec2 terrainUv(vec2 xz) { return ((xz - uGrid.xy) / uGrid.z + 0.5) / uGridSize; }
float terrainHeight(vec2 xz) { return texture2D(uHeight, terrainUv(xz)).r; }
vec3 terrainNormal(vec2 xz) {
  const float e = ${NORMAL_REACH.toFixed(2)};
  float l = terrainHeight(xz - vec2(e, 0.0)), r = terrainHeight(xz + vec2(e, 0.0));
  float d = terrainHeight(xz - vec2(0.0, e)), u = terrainHeight(xz + vec2(0.0, e));
  return normalize(vec3(l - r, 2.0 * e, d - u));
}
`;

const ALBEDO = /* glsl */ `
  vec2 tuv = terrainUv(vTerrain.xz);
  vec4 ga = texture2D(uGroundA, tuv), gb = texture2D(uGroundB, tuv);
  vec3 albedo = ga.r * uGroundColors[0] + ga.g * uGroundColors[1] + ga.b * uGroundColors[2] + ga.a * uGroundColors[3]
              + gb.r * uGroundColors[4] + gb.g * uGroundColors[5] + gb.b * uGroundColors[6] + gb.a * uGroundColors[7];
  diffuseColor.rgb = albedo / max(dot(ga, vec4(1.0)) + dot(gb, vec4(1.0)), 1e-3);
`;

const LIGHT = /* glsl */ `
  float liveShadow = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow terrainShadow = directionalLightShadows[ 0 ];
    liveShadow = receiveShadow ? getShadow( directionalShadowMap[ 0 ], terrainShadow.shadowMapSize,
      terrainShadow.shadowBias, terrainShadow.shadowRadius, vDirectionalShadowCoord[ 0 ] ) : 1.0;
  #endif
  vec3 terrainN = terrainNormal(vTerrain.xz);
  vec4 baked = texture2D(uBake, tuv);
  vec3 sunTerm = uSunColor * max(dot(terrainN, uSunDir), 0.0) * min(baked.r, liveShadow);
  vec3 skyTerm = mix(uCoolShadow, uSky, terrainN.y * 0.5 + 0.5) * baked.g;
  reflectedLight.directDiffuse = diffuseColor.rgb * sunTerm;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * skyTerm;
`;

/** Highest and lowest height of the level. */
function heightRange(level) {
  let min = Infinity, max = -Infinity;
  for (const v of level.height.data) { if (v < min) min = v; if (v > max) max = v; }
  return { min, max };
}

function dataTexture(data, width, height, format, type) {
  const t = new THREE.DataTexture(data, width, height, format, type);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.unpackAlignment = 1; // rows of 601 texels are not a multiple of 4 bytes
  t.needsUpdate = true;
  return t;
}

/** The GPU copies of the level's grids, made from the Level arrays. */
function makeTextures(level, heightOffset) {
  const h = level.height;
  const half = new Uint16Array(h.data.length);
  for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(h.data[i] - heightOffset);
  const g = level.ground, n = g.nx * g.nz;
  const a = new Uint8Array(n * 4), b = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 4; k++) {
      a[i * 4 + k] = g.data[i * 8 + k];
      b[i * 4 + k] = g.data[i * 8 + 4 + k];
    }
  }
  return {
    height: dataTexture(half, h.nx, h.nz, THREE.RedFormat, THREE.HalfFloatType),
    groundA: dataTexture(a, g.nx, g.nz, THREE.RGBAFormat, THREE.UnsignedByteType),
    groundB: dataTexture(b, g.nx, g.nz, THREE.RGBAFormat, THREE.UnsignedByteType),
    bake: dataTexture(level.bake.data, level.bake.nx, level.bake.nz, THREE.RGBAFormat, THREE.UnsignedByteType),
  };
}

/**
 * @param {object} level the Level (src/world/level.js)
 * @param {THREE.WebGLRenderer} renderer
 * @param {{detail?: string}} quality quality layers (quality.js); `detail` sets the grid's size and finest spacing
 * @returns {{group: THREE.Group, uniforms: object, update(camera, focus?): void,
 *   rebuildTextures(): void, heightRange: {min, max}}}
 */
export function createTerrainView(level, renderer, quality = {}) {
  if (!renderer.capabilities.isWebGL2) throw new Error('This browser has no WebGL 2, which the game needs.');
  const range = heightRange(level);
  // Half floats keep about 3 significant digits: store the height around the middle of the
  // range, so the largest stored value (and its step) is as small as it can be.
  const heightOffset = Math.round((range.min + range.max) / 2);
  const h = level.height;
  const textures = makeTextures(level, heightOffset);

  const uniforms = {
    uHeight: { value: textures.height },
    uGroundA: { value: textures.groundA },
    uGroundB: { value: textures.groundB },
    uBake: { value: textures.bake },
    uHeightOffset: { value: heightOffset },
    uGrid: { value: new THREE.Vector4(level.minX, level.minZ, h.cell, range.min) },
    uGridSize: { value: new THREE.Vector2(h.nx, h.nz) },
    uPlace: { value: new THREE.Vector3(level.minX, level.minZ, h.cell) },
    uSunDir: { value: new THREE.Vector3(...level.sun).normalize() },
    uSunColor: { value: new THREE.Color(GROUND_LIGHT.sun).multiplyScalar(GROUND_LIGHT.sunScale) },
    uSky: { value: new THREE.Color(GROUND_LIGHT.sky) },
    uCoolShadow: { value: new THREE.Color(GROUND_LIGHT.coolShadow) },
    uGroundColors: { value: GROUND.map((name) => new THREE.Color(GROUND_COLORS[name])) },
  };

  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = VERTEX_PARS + shader.vertexShader
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
      .replace('#include <begin_vertex>', VERTEX_MAIN);
    shader.fragmentShader = FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <color_fragment>', ALBEDO)
      .replace('#include <lights_fragment_begin>', LIGHT)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  material.customProgramCacheKey = () => 'terrain grid';
  applyHaze(material);

  const detail = DETAIL[quality.detail] ?? DETAIL.high;
  const grid = buildTerrainGrid(detail.quads, LEVELS);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(grid.positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(grid.indices, 1));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain';
  mesh.frustumCulled = false; // raised in the shader; the bounding sphere means nothing
  mesh.castShadow = false; // the bake carries the terrain's own shadows
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;

  const group = new THREE.Group();
  group.name = 'terrain';
  group.add(mesh, createSea());

  const minSpacing = h.cell * detail.cells;
  const ray = new THREE.Vector3();
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];

  /** Where the ray through NDC (x, y) meets the plane at height y0, or null. */
  function hit(camera, x, y, y0) {
    ray.set(x, y, 0.5).unproject(camera).sub(camera.position);
    if (ray.y >= -1e-6) return null;
    const t = (y0 - camera.position.y) / ray.y;
    return { x: camera.position.x + ray.x * t, z: camera.position.z + ray.z * t };
  }

  function update(camera, focus) {
    camera.updateMatrixWorld();
    const centre = focus ?? hit(camera, 0, 0, (range.min + range.max) / 2) ?? { x: camera.position.x, z: camera.position.z };
    let reach = 0;
    for (const y0 of [range.min, range.max]) {
      for (const [x, y] of corners) {
        const p = hit(camera, x, y, y0);
        if (!p) { reach = Infinity; continue; }
        reach = Math.max(reach, Math.abs(p.x - centre.x), Math.abs(p.z - centre.z));
      }
    }
    const place = placeTerrainGrid(centre, Math.min(reach, 1e6) + REACH_MARGIN, {
      n: detail.quads, levels: LEVELS, baseSpacing: h.cell, minSpacing, originX: level.minX, originZ: level.minZ,
    });
    uniforms.uPlace.value.set(place.x, place.z, place.spacing);
  }

  /** Remakes every texture from the Level arrays (after a lost WebGL context). */
  function rebuildTextures() {
    const fresh = makeTextures(level, heightOffset);
    for (const [key, name] of [['height', 'uHeight'], ['groundA', 'uGroundA'], ['groundB', 'uGroundB'], ['bake', 'uBake']]) {
      uniforms[name].value.dispose();
      uniforms[name].value = fresh[key];
    }
  }

  return { group, mesh, material, uniforms, update, rebuildTextures, heightRange: range };
}

/**
 * Placeholder sea until Task 13: a flat plane at y = 0 in SEA_COLOR, with haze, reaching far
 * beyond the level. Opaque, so it hides the ground below the waterline.
 */
function createSea() {
  const geometry = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE);
  geometry.rotateX(-Math.PI / 2);
  const material = applyHaze(new THREE.MeshBasicMaterial({ color: SEA_COLOR }));
  const sea = new THREE.Mesh(geometry, material);
  sea.name = 'placeholder sea';
  sea.frustumCulled = false;
  // Centred on the camera's x and z each frame, so it never ends in view.
  sea.onBeforeRender = (renderer, scene, camera) => {
    sea.position.set(camera.position.x, 0, camera.position.z);
    sea.updateMatrixWorld();
  };
  return sea;
}
