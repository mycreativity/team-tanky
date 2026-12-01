// The stage: renderer, sun and sky light, the sky dome, the view-dependent haze and the
// one shadow map. Everything else is added to `scene` by the other views.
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
// The colours are sRGB; `sunScale` multiplies the (linear) sun colour. Tuned so open, flat
// grass in the sun shows about the board's #8a8f45 and grass in a hill's shadow about
// #3d4a2a (target L2): warm light from the sun term, cool shadow from the sky term.
export const GROUND_LIGHT = {
  sun: SUN_COLOR,
  sunScale: 1.92,
  sky: '#85a9ca',
  coolShadow: '#55678a',
};

const SHADOW_MAP_SIZE = 2048;
// Axes of the shadow camera, which three.js points from the light at its target with
// Object3D.DEFAULT_UP: its z axis is SUN_DIR. Set by setSunDirection.
const LIGHT_X = new THREE.Vector3();
const LIGHT_Y = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _centre = new THREE.Vector3();
const SHADOW_MAX_RADIUS = 500; // metres; with more in view, shadows are off
const SHADOW_RADIUS_STEP = 16; // radius rounded up to this, so texels keep their size while panning
const MAX_PIXEL_RATIO = 2;

/** sRGB hex to a vec3 of its plain 0..1 components. The haze is mixed after colour conversion. */
function srgbVec(hex) {
  const n = parseInt(hex.slice(1), 16);
  return new THREE.Vector3(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

const hazed = new WeakSet(); // materials applyHaze has already set up

/** Shared by every hazed material; the stage updates them. */
export const hazeUniforms = {
  uHazeSunDir: { value: new THREE.Vector2() }, // set by setSunDirection
  uHazeSun: { value: srgbVec(HAZE_SUN) },
  uHazeAway: { value: srgbVec(HAZE_AWAY) },
  uHazeNear: { value: new THREE.Vector2(200, 150) }, // start away from and towards the sun
  uHazeFar: { value: 600 },
  uHazeMax: { value: new THREE.Vector2(HAZE_MAX_AWAY, HAZE_MAX_SUN) },
};

const HAZE_PARS = /* glsl */ `
uniform vec2 uHazeSunDir;
uniform vec3 uHazeSun;
uniform vec3 uHazeAway;
uniform vec2 uHazeNear;
uniform float uHazeFar;
uniform vec2 uHazeMax;
varying vec3 vHazeWorld;
`;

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
    shader.fragmentShader = HAZE_PARS + shader.fragmentShader.replace('#include <fog_fragment>', HAZE_GLSL);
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

/** @param {{sun?: number[]}} [opts] `sun`: direction towards the sun, from the level. */
export function createStage(canvas, opts = {}) {
  if (opts.sun) setSunDirection(opts.sun);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.max(1, Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO)));
  renderer.shadowMap.enabled = true;
  // PCF with a radius rather than the brief's PCFSoftShadowMap: PCFSoft ignores the
  // radius and gives edges only about two texels (0.2 m) wide in the default view;
  // radius 3 gives about 0.6 m, closer to the soft edges of target L3. Same 2048 map.
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(new THREE.Color(HAZE_AWAY));

  const scene = new THREE.Scene();
  scene.add(createSky());

  const hemi = new THREE.HemisphereLight(SKY_COLOR, GROUND_COLOR, HEMI_INTENSITY);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(SUN_COLOR, SUN_INTENSITY);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 3;
  scene.add(sun, sun.target);

  function setShadowFocus(center, radius) {
    if (radius > SHADOW_MAX_RADIUS) {
      if (sun.castShadow) sun.castShadow = false; // recompiles the lit materials once
    } else if (!sun.castShadow) {
      sun.castShadow = true;
    }
    const r = Math.min(SHADOW_MAX_RADIUS, Math.ceil(radius / SHADOW_RADIUS_STEP) * SHADOW_RADIUS_STEP);
    // Snap the centre to whole shadow texels along the shadow camera's own x and y axes
    // (it looks along -SUN_DIR, so they are rotated against the world), which keeps the
    // texel grid fixed in the world and edges from crawling while panning.
    const texel = (2 * r) / SHADOW_MAP_SIZE;
    const c = _centre.set(center.x, 0, center.z);
    const u = Math.round(c.dot(LIGHT_X) / texel) * texel, v = Math.round(c.dot(LIGHT_Y) / texel) * texel;
    const w = c.dot(SUN_DIR);
    c.copy(LIGHT_X).multiplyScalar(u).addScaledVector(LIGHT_Y, v).addScaledVector(SUN_DIR, w);
    const reach = r + 150; // depth room for hills in front of and behind the centre
    sun.target.position.copy(c);
    sun.position.copy(c).addScaledVector(SUN_DIR, reach);
    sun.target.updateMatrixWorld();
    sun.updateMatrixWorld();
    const cam = sun.shadow.camera;
    if (cam.right !== r || cam.far !== 2 * reach) {
      cam.left = -r; cam.right = r; cam.top = r; cam.bottom = -r;
      cam.near = 1; cam.far = 2 * reach;
      cam.updateProjectionMatrix();
    }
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

  return { renderer, scene, sun, hemi, setShadowFocus, setHazeDistance, resize };
}
