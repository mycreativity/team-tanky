// The stage: renderer, sun and sky light, the sky dome, the view-dependent haze and the
// one shadow map. Everything else is added to `scene` by the other views.
//
// Shadows (research section 9): the sun's shadow map is cached. It covers a window around the
// focus (shadow_window.js) and is drawn again only when the focus has moved more than a
// quarter of the window, the zoom has changed by more than 20 %, or a prop changed
// (invalidateShadow). Moving things (the tanks, tank_view.js) get their own small shadow map
// from a second, lightless DirectionalLight fitted around them every frame (addMover): static
// casters (staticCaster) skip that map and movers skip the cached one. Receivers take the
// minimum of both maps (LIVE_SHADOW_GLSL: the ground, the decals, the props and the tanks).
// With groundShadow:mask (#214) the ground and the decals read the sun's map from one filtered
// texture instead (ground_shadow.js, GROUND_SHADOW_GLSL); the movers' map as before.
// The `shadows` quality layer: off (no shadow maps), low
// (2048, only trees and rock piles cast), high (4096, every prop but the detail casts).
// The window stays inside the level's box as the sun sees it (#116, shadow_window.js shadowLimit):
// zoomed out it is the whole level and is not drawn again for a pan or a pinch.
// Zooming out, the live shadows fade to nothing between 70 % and 100 % of a view radius of
// 1000 m (shadow_window.js liveShadowFade, uniform uLiveShadowFade), and only then is the map
// switched off, so they never pop; the baked ground shadows stay at every zoom.
// The props cast with their far models where the camera is well beyond their near range
// (props_view.js, props_cull.js casterFar), which keeps a zoomed-out redraw cheap.
//
// Haze (target L4) is not three.js Fog. Every material that should fade into the
// distance calls applyHaze(material): its fragment shader then mixes towards a haze
// colour that depends on the horizontal view direction relative to the sun, pale warm
// and dense towards the sun, clear and thin away from it. It starts at 1.2 times the
// camera distance (1.0 straight towards the sun) and is full at 4 times
// (setHazeDistance). With the 50 degree tilt the top of the screen is only about 1.35 to
// 1.5 camera distances away, so towards the sun the haze also rises faster than linear,
// or it would never show in the default view (target L4).

import * as THREE from 'three';
import { nextShadowWindow, liveShadowFade, shadowLimit, shadowMapSizeFor, shadowTapsFor, createMaskTracker, FEW_TAPS_SPREAD, GROUND_MASK_SHARE } from './shadow_window.js';
import { createGroundShadow } from './ground_shadow.js';

// Towards the sun (target L1). The level's level.json defines the sun; createStage copies
// it in here, so this default only matters before a level is loaded.
export const SUN_DIR = new THREE.Vector3(0.62, 0.40, -0.67).normalize();
export const SUN_COLOR = '#ffe0b0';
const SUN_INTENSITY = 5.0; // brief: 2.6, see the Task 8 report
const SKY_COLOR = '#bcd4e6';
const GROUND_COLOR = '#6b5a3c';
const HEMI_INTENSITY = 1.25; // brief: 0.9, see the Task 8 report

const SKY_TOP = '#8fb6d6';
const HAZE_SUN = '#d9d2bc'; // pale and warm, towards the sun
const HAZE_AWAY = '#a9c2d2'; // clear, away from the sun
const HAZE_START = 1.2; // times the camera distance
const HAZE_START_SUN = 1.0; // straight towards the sun the haze starts closer (brief: 1.2 everywhere)
const HAZE_FULL = 4.0;
// Haze reaches at most this much towards the sun and away from it. Towards the sun it
// also starts closer and rises faster, see HAZE_GLSL.
const HAZE_MAX_SUN = 0.85;
const HAZE_MAX_AWAY = 0.3;

export const SEA_COLOR = '#3f6f8f'; // deep water (target S3), used by the placeholder sea

// Ground light (terrain_view.js, research section 2):
//   albedo * (sun * max(dot(N, L), 0) * min(bakedSun, liveShadow) + mix(coolShadow, sky, N.y * 0.5 + 0.5) * bakedSky)
// The colours are sRGB; `sunScale` multiplies the (linear) sun colour. Calibrated against
// matched regions of the board (tools/light_stats.py, tools/crops/light_regions.json; the
// look-pass report of review (a)): open grass in the sun at about L* 36, grass in a tree's
// shadow at about L* 16 (the board's lit to shaded ratio of about 4 in luminance, target L2),
// warm light from the sun term, a dim, cool and only slightly blue shadow from the sky term.
// (The visual targets' #8a8f45 / #3d4a2a were read by eye and are brighter than the board.)
// Review (a): the owner wants it a little lighter than the board. LIGHT_LIFT multiplies all
// three terms alike (in linear light), so the board's value structure stays: the lit to
// shaded ratio, the warm sun and the cool shadow are unchanged, everything is brighter.
const BOARD_LIGHT = { sunScale: 0.74, sky: '#46596a', coolShadow: '#2c354a' }; // matched to the board
const LIGHT_LIFT = 1.3; // about +4 L* in the midtones (fixes-a report: 1.45; Task 14 fix 2 grade check: lower)
const lift = (hex) => `#${new THREE.Color(hex).multiplyScalar(LIGHT_LIFT).getHexString()}`;
export const GROUND_LIGHT = {
  sun: SUN_COLOR,
  sunScale: BOARD_LIGHT.sunScale * LIGHT_LIFT,
  sky: lift(BOARD_LIGHT.sky),
  coolShadow: lift(BOARD_LIGHT.coolShadow),
};

const SHADOW_MAP_SIZE = { low: 2048, high: 4096 }; // per `shadows` quality level
const MOVER_MAP_SIZE = 1024;
const MOVER_MARGIN = 4; // metres around the movers' bounding spheres
const SHADOW_RADIUS = 1.5; // PCF taps this many texels apart: edges about 0.4 m wide at the default view (L3)
const CASTER_HEIGHT = 30; // metres above the level's highest ground that a caster (a pine, the ruin tower) can reach
// Axes of the shadow camera, which three.js points from the light at its target with
// Object3D.DEFAULT_UP: its z axis is SUN_DIR. Set by setSunDirection.
const LIGHT_X = new THREE.Vector3();
const LIGHT_Y = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _centre = new THREE.Vector3();
const MAX_PIXEL_RATIO = 2;

/**
 * GLSL for a material's fragment shader (after the shadow map includes): `liveShadow`, the
 * minimum over every directional shadow map (the sun's cached map and the movers' map).
 * Expects a `float liveShadow` declared before it.
 */
export const LIVE_SHADOW_GLSL = /* glsl */ `
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    DirectionalLightShadow liveShadowLight;
    vec4 liveShadowCoord;
    #pragma unroll_loop_start
    for ( int i = 0; i < NUM_DIR_LIGHT_SHADOWS; i ++ ) {
      liveShadowLight = directionalLightShadows[ i ];
      liveShadowCoord = vDirectionalShadowCoord[ i ];
      #ifndef LIVE_SHADOW_FEW_TAPS
        liveShadow = min( liveShadow, receiveShadow ? getShadow( directionalShadowMap[ i ], liveShadowLight.shadowMapSize, liveShadowLight.shadowBias, liveShadowLight.shadowRadius, liveShadowCoord ) : 1.0 );
      #else
        // shadowTaps:screen (#116): three.js's getShadow with 9 of its 17 taps, a 3 x 3 at
        // FEW_TAPS_SPREAD of the radius (as wide an edge). The same frustum test.
        liveShadowCoord.xyz /= liveShadowCoord.w;
        liveShadowCoord.z += liveShadowLight.shadowBias;
        if ( receiveShadow && liveShadowCoord.x >= 0.0 && liveShadowCoord.x <= 1.0 && liveShadowCoord.y >= 0.0 && liveShadowCoord.y <= 1.0 && liveShadowCoord.z <= 1.0 ) {
          vec2 lso = liveShadowLight.shadowRadius * ${FEW_TAPS_SPREAD.toFixed(2)} / liveShadowLight.shadowMapSize;
          liveShadow = min( liveShadow, (
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( - lso.x, - lso.y ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( 0.0, - lso.y ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( lso.x, - lso.y ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( - lso.x, 0.0 ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy, liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( lso.x, 0.0 ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( - lso.x, lso.y ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( 0.0, lso.y ), liveShadowCoord.z ) +
            texture2DCompare( directionalShadowMap[ i ], liveShadowCoord.xy + vec2( lso.x, lso.y ), liveShadowCoord.z )
          ) * ( 1.0 / 9.0 ) );
        }
      #endif
    }
    #pragma unroll_loop_end
    liveShadow = mix( 1.0, liveShadow, uLiveShadowFade );
  #endif
`;

/**
 * The same for the ground and the decals with groundShadow:mask (#214): the sun's map comes from the ground shadow
 * mask (ground_shadow.js), one fetch; the loop starts at 1, the movers' map. three.js sorts the lights that cast a
 * shadow first and keeps their order, so the sun is shadow 0 whenever it casts; when it does not (zoomed out past
 * SHADOW_MAX_RADIUS) uLiveShadowFade is 0 and nothing of this counts.
 * Expects the world position `vTerrain`, and GROUND_SHADOW_PARS before main().
 */
export const GROUND_SHADOW_GLSL = LIVE_SHADOW_GLSL
  .replace('#pragma unroll_loop_start', `liveShadow = texture2D(uGroundShadow, (vTerrain.xz - uGroundShadowRect.xy) * uGroundShadowRect.zw).r;
    #pragma unroll_loop_start`)
  .replace('int i = 0;', 'int i = 1;')
  .replaceAll('directionalShadowMap[ i ]', 'uMoverShadowMap');
export const GROUND_SHADOW_PARS = /* glsl */ `
uniform sampler2D uGroundShadow, uMoverShadowMap;
uniform vec4 uGroundShadowRect; // minX, minZ, 1 / width, 1 / depth
`;

/** sRGB hex to a vec3 of its plain 0..1 components. The haze is mixed after colour conversion. */
function srgbVec(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const hazed = new WeakSet(); // materials applyHaze has already set up
// shadowTaps:screen (#116): set by createStage before any material is compiled; one value for the page.
let fewShadowTaps = false;

/** Shared by every hazed material; the stage updates them. */
export const hazeUniforms = {
  // Not haze, but every lit material is hazed, so this is how the live shadows' zoom fade
  // reaches the ground, the decals and the props (LIVE_SHADOW_GLSL, terrain_view.js LIGHT).
  uLiveShadowFade: { value: 1 },
  uHazeSunDir: { value: new THREE.Vector2() }, // set by setSunDirection
  uHazeSun: { value: srgbVec(HAZE_SUN) },
  uHazeAway: { value: srgbVec(HAZE_AWAY) },
  uHazeNear: { value: new THREE.Vector2(200, 150) }, // start away from and towards the sun
  uHazeFar: { value: 600 },
  uHazeMax: { value: new THREE.Vector2(HAZE_MAX_AWAY, HAZE_MAX_SUN) },
  // Fog of war (t37; fog_view.js owns these): a 2-channel texture of the side's vision (r: the
  // previous state, g: the next, mixed by uFogT), over the level from uFogRect (minX, minZ, 1/width,
  // 1/depth); uFogAmt 0 is off (no match, spectators, after the result).
  uFogTex: { value: null },
  uFogRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  uFogT: { value: 1 },
  uFogAmt: { value: 0 },
};

const HAZE_PARS = /* glsl */ `
uniform float uLiveShadowFade; // live shadow strength, 1 up close, 0 zoomed out (setShadowFocus)
uniform vec2 uHazeSunDir;
uniform vec3 uHazeSun;
uniform vec3 uHazeAway;
uniform vec2 uHazeNear;
uniform float uHazeFar;
uniform vec2 uHazeMax;
uniform sampler2D uFogTex;
uniform vec4 uFogRect;
uniform float uFogT, uFogAmt;
varying vec3 vHazeWorld;
`;

/** GLSL: turns the colour `c` (a vec3 variable) into what the fog of war makes of it where nothing is seen. */
export const fogOfWar = (c) => /* glsl */ `float lum = dot(${c}, vec3(0.299, 0.587, 0.114));
    vec3 fogged = mix(vec3(lum), ${c}, 0.45) * 0.62;
    fogged = mix(fogged, uHazeAway * 0.6, 0.3);`;

// Applied to gl_FragColor after the colour space conversion, so the haze colours are
// plain sRGB and land on screen exactly as written.
const HAZE_GLSL = /* glsl */ `
{
  vec3 hv = vHazeWorld - cameraPosition;
  float hd = length(hv);
  vec2 hh = hv.xz / max(length(hv.xz), 1e-4);
  float sunward = max(dot(hh, uHazeSunDir), 0.0);
  float s = sunward * sunward * sunward;
  float near = mix(uHazeNear.x, uHazeNear.y, s);
  float t = clamp((hd - near) / (uHazeFar - near), 0.0, 1.0);
  // 1 - (1 - t)^k rises faster towards the sun but, unlike a power of t below 1, starts
  // with a finite slope, so the start of the haze leaves no visible edge.
  float amount = (1.0 - pow(1.0 - t, mix(1.0, 3.0, s))) * mix(uHazeMax.x, uHazeMax.y, s);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHazeAway, uHazeSun, s), amount);
  // Fog of war: outside the side's vision the island is darker, greyer and hazier (the sea and
  // the sky of the horizon are not in the texture and stay as they are).
  if (uFogAmt > 0.0) {
    vec2 fg = texture2D(uFogTex, (vHazeWorld.xz - uFogRect.xy) * uFogRect.zw).rg;
    float seen = mix(fg.r, fg.g, uFogT);
    ${fogOfWar('gl_FragColor.rgb')}
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogged, (1.0 - seen) * uFogAmt);
  }
}
`;

/**
 * Adds the haze to a built-in material (Lambert, Standard, Basic...). Keeps any
 * onBeforeCompile the material already has, and runs it first. Safe to call more than
 * once on the same material.
 */
export function applyHaze(material) {
  // Meshes often share a material (a glTF model's parts do); hazing it twice would
  // declare the haze uniforms twice and break the shader.
  // A WeakSet rather than a flag in userData: Material.clone() copies userData but not
  // onBeforeCompile, so a cloned material must be hazed again.
  if (hazed.has(material)) return material;
  hazed.add(material);
  const previous = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    if (previous) previous(shader, renderer);
    Object.assign(shader.uniforms, hazeUniforms);
    shader.vertexShader = 'varying vec3 vHazeWorld;\n' + shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      {
        vec4 hazeWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          hazeWorld = instanceMatrix * hazeWorld;
        #endif
        vHazeWorld = (modelMatrix * hazeWorld).xyz;
      }`,
    );
    shader.fragmentShader = (fewShadowTaps ? '#define LIVE_SHADOW_FEW_TAPS\n' : '') + HAZE_PARS + shader.fragmentShader.replace('#include <fog_fragment>', HAZE_GLSL);
  };
  // The default cache key is onBeforeCompile's source, which is now the same wrapper for
  // every hazed material, so the wrapped function and any own key must be part of it.
  const previousSource = previous ? previous.toString() : '';
  const ownKey = Object.prototype.hasOwnProperty.call(material, 'customProgramCacheKey')
    ? material.customProgramCacheKey.bind(material) : () => '';
  material.customProgramCacheKey = () => 'haze|' + previousSource + '|' + ownKey();
  return material;
}

function createSky() {
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: SUN_DIR },
      uTop: { value: srgbVec(SKY_TOP) },
      uSun: hazeUniforms.uHazeSun,
      uAway: hazeUniforms.uHazeAway,
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir, uTop, uSun, uAway;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        vec2 h = normalize(d.xz + 1e-5);
        float s = pow(max(dot(h, normalize(uSunDir.xz)), 0.0), 3.0);
        vec3 horizon = mix(uAway, uSun, s);
        gl_FragColor = vec4(mix(horizon, uTop, smoothstep(0.0, 0.45, d.y)), 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  sky.onBeforeRender = (renderer, scene, camera) => {
    sky.position.copy(camera.position);
    sky.scale.setScalar(camera.far * 0.9);
    sky.updateMatrixWorld();
  };
  return sky;
}

/** Points the sun (SUN_DIR), the shadow camera's axes and the haze at `dir` [x, y, z]. */
function setSunDirection(dir) {
  SUN_DIR.set(dir[0], dir[1], dir[2]).normalize();
  _basis.lookAt(SUN_DIR, new THREE.Vector3(), THREE.Object3D.DEFAULT_UP);
  LIGHT_X.setFromMatrixColumn(_basis, 0);
  LIGHT_Y.setFromMatrixColumn(_basis, 1);
  hazeUniforms.uHazeSunDir.value.set(SUN_DIR.x, SUN_DIR.z).normalize();
}
setSunDirection(SUN_DIR.toArray());

/** The page's one WebGL renderer. The player journey makes it before there is a level and hands it to createStage (`opts.renderer`, #267). */
export function createRenderer(canvas, { antialias = true } = {}) {
  return new THREE.WebGLRenderer({ canvas, antialias, stencil: true, powerPreference: 'high-performance' });
}

/**
 * @param {{sun?: number[], shadows?: 'off'|'low'|'high', shadowLevel?: object, shadowMap?: 'screen'|'fixed', shadowTaps?: 'screen'|'full', groundShadow?: 'mask'|'taps', maxPixelRatio?: number, antialias?: boolean}} [opts]
 *   `sun`: direction towards the sun, from the level; `shadows`: the quality layer (default
 *   high); `shadowLevel`: the level (world/level.js), whose box limits the shadow window
 *   (shadow_window.js shadowLimit; without it the window follows the view alone); `shadowMap`
 *   and `shadowTaps`: the quality layers of those names (#116; default fixed and full: the look
 *   as designed). `screen` goes by the drawing buffer's longer side as it is here, at the
 *   start: a later resize or a lower pixel ratio does not change the map or the shaders; `groundShadow`:
 *   `mask` (#214, needs `shadowLevel`) makes the ground shadow mask (default taps); `maxPixelRatio`: the largest device pixel ratio drawn (the `resolution` layer;
 *   default 2; main.js lowers it at runtime with setPixelRatio); `antialias`: MSAA on the
 *   canvas (default true). With effects:on the scene is drawn into the effects' own target and
 *   the canvas only gets one full-screen quad, which MSAA cannot change, so main.js turns it
 *   off there: that saves the canvas's multisampled buffers (about 32 bytes a pixel, 48 MB on
 *   a phone at pixel ratio 2) and their resolve.
 */
export function createStage(canvas, opts = {}) {
  if (opts.sun) setSunDirection(opts.sun); // before anything below reads it (claim sets it again)
  const shadows = SHADOW_MAP_SIZE[opts.shadows] ? opts.shadows : opts.shadows === 'off' ? 'off' : 'high';
  const fixedSize = SHADOW_MAP_SIZE[shadows] ?? SHADOW_MAP_SIZE.low;
  const renderer = opts.renderer ?? createRenderer(canvas, opts);
  const maxRatio = opts.maxPixelRatio > 0 ? opts.maxPixelRatio : MAX_PIXEL_RATIO;
  renderer.setPixelRatio(Math.max(1, Math.min(window.devicePixelRatio || 1, maxRatio)));
  // The drawing buffer's longer side (a phone held upright at load counts as in landscape).
  const bufferWidth = Math.max(canvas.clientWidth, canvas.clientHeight) * renderer.getPixelRatio();
  const mapSize = opts.shadowMap === 'screen' ? shadowMapSizeFor(fixedSize, bufferWidth) : fixedSize;
  // A smaller map has larger texels: the filter is narrowed by as much, so an edge keeps its width in metres.
  const baseRadius = SHADOW_RADIUS * mapSize / fixedSize;
  const taps = opts.shadowTaps === 'screen' && shadows !== 'off' ? shadowTapsFor(bufferWidth, mapSize) : 17;
  fewShadowTaps = taps === 9;
  /** The renderer's and the module's shared state as this stage needs it: at the start, and again after another scene used them. */
  function claim() {
    if (opts.sun) setSunDirection(opts.sun);
    renderer.shadowMap.enabled = shadows !== 'off';
    // PCF with a radius rather than PCFSoftShadowMap, which ignores the radius. With the
    // cached window (2.4 view radii, 4096 texels at shadows:high) a texel is about 0.125 m
    // in the default view; radius 1.5 keeps edges soft (L3) and still shows the gaps between
    // crown clumps.
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(null);
    renderer.setClearColor(new THREE.Color(HAZE_AWAY));
  }
  claim();

  const scene = new THREE.Scene();
  const sky = createSky();
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(SKY_COLOR, GROUND_COLOR, HEMI_INTENSITY);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.castShadow = shadows !== 'off';
  sun.shadow.mapSize.set(mapSize, mapSize);
  // No depth bias and a small normal offset. Root causes of the "floating" props (review, measured
  // at 25-40 m with debug renders): a negative depth bias (-0.0004 was 0.15 to 0.25 m in shadow-
  // camera depth, far = 2 * (r + 150) m) moves every cast shadow away from its caster, which left
  // a lit crescent at trunk feet; a large normalBias (0.15 m, tried against that crescent) did the
  // same for small stones, whose short shadows then started a hand's width from their base (a
  // light rim). With bias 0 and normalBias 0.03 shadows touch their casters; no acne was seen on
  // the ground, the tors or the crowns at 25 m, 40 m and 130 m.
  sun.shadow.bias = 0;
  sun.shadow.normalBias = 0.03;
  sun.shadow.radius = baseRadius;
  sun.shadow.autoUpdate = false; // cached: drawn again only when setShadowFocus says so
  scene.add(sun, sun.target);

  // Movers' shadow map: no light of its own (intensity 0), only a shadow. Added after the
  // sun so the sun stays directional shadow 0. It casts from the start, also while nothing moves yet:
  // the number of shadows is part of every lit program, and switching it on with the first mover made
  // each of them a second time (#415).
  const mover = new THREE.DirectionalLight(0xffffff, 0);
  mover.castShadow = shadows !== 'off';
  mover.shadow.mapSize.set(MOVER_MAP_SIZE, MOVER_MAP_SIZE);
  mover.shadow.bias = sun.shadow.bias;
  mover.shadow.normalBias = sun.shadow.normalBias;
  mover.shadow.radius = SHADOW_RADIUS;
  scene.add(mover, mover.target);
  const movers = new Set();

  // groundShadow:mask (#214): drawn by the sky, the scene's first object, after the shadow maps and before the ground.
  const groundShadow = opts.groundShadow === 'mask' && shadows !== 'off' && opts.shadowLevel
    ? createGroundShadow(renderer, sun, mover, Math.round(mapSize * GROUND_MASK_SHARE)) : null;
  if (groundShadow) {
    const place = sky.onBeforeRender;
    sky.onBeforeRender = (r, s, camera) => { groundShadow.draw(); place(r, s, camera); };
  }

  let window_ = null; // the cached shadow window (shadow_window.js)
  // The level's box seen from the sun (#116): the window stays inside it.
  let limit = null;
  if (opts.shadowLevel) {
    const { minX, minZ, width, depth, height } = opts.shadowLevel;
    let minY = Infinity, maxY = -Infinity;
    for (const y of height.data) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
    limit = shadowLimit({ minX, maxX: minX + width, minY, maxY: maxY + CASTER_HEIGHT, minZ, maxZ: minZ + depth }, LIGHT_X, LIGHT_Y);
  }
  let dirty = true;
  let shadowRedraws = 0;
  const maskStale = groundShadow && createMaskTracker(opts.shadowLevel, groundShadow.size, groundShadow.rect);

  /** Points a shadow-casting directional light at a square window of half-size r around (x, z). */
  function aimLight(light, x, y, z, r, size) {
    // Snap the centre to whole shadow texels along the shadow camera's own x and y axes
    // (it looks along -SUN_DIR, so they are rotated against the world), which keeps the
    // texel grid fixed in the world and edges from crawling between redraws.
    const texel = (2 * r) / size;
    const c = _centre.set(x, y, z);
    const u = Math.round(c.dot(LIGHT_X) / texel) * texel, v = Math.round(c.dot(LIGHT_Y) / texel) * texel;
    const w = c.dot(SUN_DIR);
    c.copy(LIGHT_X).multiplyScalar(u).addScaledVector(LIGHT_Y, v).addScaledVector(SUN_DIR, w);
    const reach = r + 150; // depth room for hills in front of and behind the centre
    light.target.position.copy(c);
    light.position.copy(c).addScaledVector(SUN_DIR, reach);
    light.target.updateMatrixWorld();
    light.updateMatrixWorld();
    const cam = light.shadow.camera;
    if (cam.right !== r || cam.far !== 2 * reach) {
      cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
      cam.near = 1; cam.far = 2 * reach;
      cam.updateProjectionMatrix();
    }
  }
  aimLight(mover, 0, 0, 0, 4, MOVER_MAP_SIZE); // along the sun, until the first mover

  /**
   * Keeps the cached shadow window over the view: `radius` is the view radius (the furthest
   * screen point on the ground from the focus). The sun's shadow map is drawn again only when
   * nextShadowWindow says so. The live shadows fade out towards SHADOW_MAX_RADIUS
   * (liveShadowFade); from there on the map is off.
   */
  function setShadowFocus(center, radius) {
    if (shadows === 'off') return;
    const fade = liveShadowFade(radius);
    hazeUniforms.uLiveShadowFade.value = fade;
    if (fade <= 0) { // at or past SHADOW_MAX_RADIUS: the shadows have faded out
      if (sun.castShadow) sun.castShadow = false; // recompiles the lit materials once
      return;
    }
    if (!sun.castShadow) {
      sun.castShadow = true;
      dirty = true;
    }
    const next = nextShadowWindow(window_, center, radius, dirty, limit);
    window_ = next;
    dirty = false;
    // A window held smaller by the limit has smaller texels: the filter is widened by as
    // much, so a shadow's edge is as wide in metres as without the limit.
    sun.shadow.radius = baseRadius * (next.wide ?? next.radius) / next.radius;
    if (groundShadow && maskStale(next, sun.shadow.radius)) groundShadow.request();
    if (!next.redraw) return;
    aimLight(sun, next.x, 0, next.z, next.radius, mapSize);
    sun.shadow.needsUpdate = true;
    shadowRedraws++;
  }

  /** Something in the shadow window changed (a prop was hidden, moved, added): draw it again. */
  function invalidateShadow() {
    dirty = true;
  }

  /**
   * A static caster: drawn into the sun's cached map with `shadowCount` instances (an
   * InstancedMesh may draw fewer in the main pass, e.g. culled props, or none: shadow-only
   * copies), never into the movers' map. On frames that do not redraw the sun's map, a caster
   * that draws no instances in the main pass is hidden (scene.onBeforeRender), so three.js
   * does not set up hundreds of empty draws. A caster drawn into the sun's map with instances
   * gets userData.shadowPass = the number of that drawing (stage.shadowPass), so its owner can
   * tell what the cached map holds (props_view.js: a sector's far-model shadows).
   */
  const staticCasters = new Set();
  const renderHooks = new Set(); // onRender
  let shadowPass = 0;
  scene.onBeforeRender = (r, s, camera) => {
    for (const fn of renderHooks) fn(camera);
    const redraw = renderer.shadowMap.enabled && sun.castShadow && sun.shadow.needsUpdate;
    if (redraw) shadowPass++;
    for (const m of staticCasters) m.visible = redraw || !m.isInstancedMesh || m.count > 0;
  };
  /**
   * `fn(camera)` runs at the start of every render of the scene, with the camera of that render, before three.js culls,
   * uploads buffers or draws the shadow maps (tank_view.js packs its instanced tanks there: their LOD and frustum
   * culling follow the camera of this very frame). Returns a function that removes it again.
   */
  function onRender(fn) {
    renderHooks.add(fn);
    return () => renderHooks.delete(fn);
  }
  /** A static caster taken out of the scene (structure_view.js on a new match): forgotten, and the cached map drawn again. */
  function dropCaster(mesh) {
    if (staticCasters.delete(mesh)) dirty = true;
  }

  function staticCaster(mesh) {
    staticCasters.add(mesh);
    let mainCount = 0;
    mesh.onBeforeShadow = (r, object, camera, shadowCamera) => {
      if (!object.isInstancedMesh) return;
      mainCount = object.count;
      object.count = shadowCamera === mover.shadow.camera ? 0 : (object.userData.shadowCount ?? object.count);
      if (shadowCamera === sun.shadow.camera && object.count > 0) object.userData.shadowPass = shadowPass;
    };
    mesh.onAfterShadow = (r, object) => {
      if (object.isInstancedMesh) object.count = mainCount;
    };
    return mesh;
  }

  /**
   * A moving object (a tank, later falling trees): it casts into the movers' small shadow
   * map, which follows the movers every frame (updateMovers), and not into the sun's cached
   * map. Its meshes need castShadow themselves. Returns a function that removes it again.
   */
  function addMover(object) {
    if (shadows === 'off') return () => {};
    movers.add(object);
    object.traverse((m) => {
      if (!m.isMesh) return;
      let range = null;
      m.onBeforeShadow = (r, o, camera, shadowCamera, geometry) => {
        if (shadowCamera !== sun.shadow.camera) return;
        range = geometry.drawRange.count;
        geometry.drawRange.count = 0; // renderBufferDirect draws nothing
      };
      m.onAfterShadow = (r, o, camera, shadowCamera, geometry) => {
        if (range !== null) geometry.drawRange.count = range;
        range = null;
      };
    });
    return () => { movers.delete(object); };
  }

  const _sphere = new THREE.Sphere(), _box = new THREE.Box3();
  /** Fits the movers' shadow map around every mover; call once per frame before rendering. */
  function updateMovers() {
    if (movers.size === 0 || !sun.castShadow) return;
    _box.makeEmpty();
    for (const o of movers) _box.expandByObject(o);
    _box.getBoundingSphere(_sphere);
    const r = Math.max(4, Math.ceil(_sphere.radius + MOVER_MARGIN));
    aimLight(mover, _sphere.center.x, _sphere.center.y, _sphere.center.z, r, MOVER_MAP_SIZE);
  }

  function setHazeDistance(d) {
    hazeUniforms.uHazeNear.value.set(HAZE_START * d, HAZE_START_SUN * d);
    hazeUniforms.uHazeFar.value = HAZE_FULL * d;
  }

  /** Sizes the drawing buffer to the canvas as laid out by CSS. Returns {width, height}. */
  function resize() {
    const width = Math.max(1, canvas.clientWidth), height = Math.max(1, canvas.clientHeight);
    renderer.setSize(width, height, false);
    return { width, height };
  }

  return {
    renderer, scene, sun, hemi, mover, shadows, setShadowFocus, invalidateShadow, staticCaster, dropCaster, addMover, updateMovers, onRender,
    setHazeDistance, resize, claim,
    /** Whether the cached sun map waits to be drawn again (invalidateShadow since the last setShadowFocus). */
    get shadowDirty() { return dirty; },
    /** How often the sun's shadow map has been drawn (for ?debug and the cost log). */
    get shadowRedraws() { return shadowRedraws; },
    /** Number of the latest drawing of the sun's map (staticCaster: userData.shadowPass). */
    get shadowPass() { return shadowPass; },
    get shadowWindow() { return window_; },
    /** The sun's shadow map size and the taps read per map (the shadowMap and shadowTaps layers), for ?debug. */
    shadowInfo: { mapSize, taps, bufferWidth },
    /** The ground shadow mask (ground_shadow.js: uniforms, setGround, passes, size, bytes), or null with groundShadow:taps. */
    groundShadow,
  };
}
