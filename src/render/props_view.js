// The kit props (assets/models, Task 6) on the level: trees, bushes, rock piles, coast rocks,
// boulders and rubble, instanced, with the live sun and the baked hill shade.
//
// Instancing (research sections 4 and 9): one InstancedMesh per kind, model part (`stump`,
// `upper`, `foam`, or the kind's single mesh) and level of detail per 128 m sector
// (props_layout.js). Instance matrix = the prop's place, rot about Y (three.js rotation.y = rot,
// the collider convention of level.js) and scale, times the part's node transform from the GLB
// (the break point of `upper`). Per instance: the prop's tint (instance colour), aPartMask
// (one bit per `_part` value 0..15; 65535 = everything visible, 0 = hidden) and the bake
// under the prop. The `_part` attribute (GLTFLoader lower-cases `_PART`) stays on the
// geometry for the destruction steps.
//
// Light: the ground's light model (research section 2, terrain_view.js), per pixel with the
// models' own normals (crown normals for foliage, soft facets for rock):
//   albedo * (sun * wrap(N.L) * min(lit, liveShadow) + mix(coolShadow, sky, N.y * 0.5 + 0.5) * sky)
// albedo = vertex colour (direction-free shading only) * tint. lit per vertex from the bake's
// sun-clear height at the prop (props_layout.js propLit), so a tree at a hill's shadow edge
// has its trunk in shade and its crown in sun. sky fades from the bake's sky visibility at
// the foot to 1 at 6 m up. Foliage wraps the sun term a little (soft volumes), rock barely.
// liveShadow is the minimum of the cached sun map and the movers' map (LIVE_SHADOW_GLSL).
//
// Level of detail: the near model within LOD_DISTANCE (300 m) of the camera, the far model
// beyond, decided per instance (the instance's foot to the camera). Task 6 fitted the far
// models to the near ones' boxes and shares the break point; over the LOD_BAND (20 m) beyond
// 300 m the two cross-fade with a screen-door dither (complementary per pixel, so no holes),
// so even where a far silhouette differs (the dense pines) nothing pops. A sector draws its near meshes only while some of it lies within
// 300 m, its far meshes only while some lies beyond. Shadows always come from the near
// models (the cached shadow map is not redrawn as the camera moves), drawn at full count in
// the shadow pass (stage.staticCaster). The `shadows` layer decides who casts: low only
// trees and rock piles, high every prop here.
//
// Contact darkening (L5): a soft dark blob on the ground under every prop (one per collider
// circle for rock piles), draped on the terrain grid exactly as the decals are and
// multiplied onto the ground, so it disappears with the prop (setHidden). It is ambient
// occlusion, so it stays in cast and hill shade (only a low bake sky visibility eases it).
//
// Grounding (L5, grounding.js): trees, bushes, boulders, stones and rubble are sunk into the
// drawn surface (trees by a fixed depth so trunk feet never end above a slope; rocks by a share
// of their height, tilted to follow the slope), and their models get a darker foot band just
// above the ground (aGround: band height, darkness), higher and darker in wet mud and
// standing water, so stones there read as set into the water film.
//
// Coast rocks: with water:high their foam is a soft, broken, moving ring at the water surface
// around the rock's collider circles (water_view.js createRockFoam), hidden with the rock, and
// the model's `foam` part is not drawn. With water:low the `foam` part (local y = 0) is lifted
// to the water level (FOAM_Y, just above the flat sea at y = 0) whatever the rock's own height.
//
// A model that cannot be loaded logs one console.warn; its props are not drawn, the rest of
// the world is.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyHaze, GROUND_LIGHT, hazeUniforms, LIVE_SHADOW_GLSL } from './stage.js';
import { TERRAIN_GLSL } from './terrain_view.js';
import { createRockFoam } from './water_view.js';
import { propColliders } from '../world/level.js';
import { groundingOf } from './grounding.js';
import {
  bakeAt, CLEAR_SOFT, groupBySector, hasFarModel, isDetail, LOD_DISTANCE, PART_MASK_ALL, propFamily,
} from './props_layout.js';

const MODEL_DIR = './assets/models/';
const LOD_BAND = 20; // metres of dithered cross-fade beyond LOD_DISTANCE
const FOAM_Y = 0.04; // metres; the foam ring floats just above the sea plane at y = 0
// Per shading family, measured against the board crops under the game's light (see the
// Task 8 report): wrap of the sun term ((N.L + w) / (1 + w)), albedo multiplier, and how
// much of the sky's blue (sat) and light (gain) reaches the shade side. The board's foliage
// shade is olive-black, not blue-green; its rock shade a dark blue-grey, darker than the
// ground's sky term gives a pale albedo. `grass` dulls the grass skin on rock tops towards the
// ground's olive (it read lime in the sun). Recalibrated with the dimmer ground light of the
// review (a) look pass (tools/light_stats.py): lit crown clumps about L* 27-29 and near-black
// undersides, lit rock tops about L* 46, rock shade a blue-grey about L* 21, as on the board.
// The albedo multipliers above 1 make up for the lower sunScale; foliage keeps little sky.
const FAMILY = {
  foliage: { wrap: 0.35, albedo: [3.4, 2.58, 3.05], sat: 0.3, gain: 0.32, grass: 0 },
  rock: { wrap: 0.08, albedo: [1.3, 1.3, 1.3], sat: 1.0, gain: 0.85, grass: 1 },
  grass: { wrap: 0.5, albedo: [1.55, 1.7, 1.35], sat: 0.5, gain: 0.6, grass: 0 }, // tufts: yellow-green, not orange
  foam: { wrap: 0.5, albedo: [2.2, 2.2, 2.2], sat: 1, gain: 1.0, grass: 0 },
  // weathered planks (the fisherman's hut): grey-brown that stays warm and readable in the
  // shade, as on the owner's hut sheet; no grass dulling
  wood: { wrap: 0.15, albedo: [1.8, 1.75, 1.65], sat: 0.5, gain: 1.0, grass: 0 },
};
const SKY_FADE_HEIGHT = 6; // metres above the foot where the bake's sky visibility stops mattering

// Who casts into the cached shadow map, per `shadows` level.
const CASTERS = {
  off: [],
  low: ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_', 'hut_', 'ruin_', 'bridge_'],
  high: ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_', 'hut_', 'ruin_', 'bridge_', 'bush_', 'boulder_', 'rubble_', 'stone_'],
};

// Contact blobs (L5) per kind prefix: radius at scale 1 in metres and darkness 0..1. Rock
// piles use their collider circles times `circle`.
const BLOBS = [
  ['pine_dense_', { radius: 2.8, strength: 0.45 }],
  ['pine_tall_', { radius: 2.0, strength: 0.4 }],
  ['rubble_', { radius: 1.4, strength: 0.4 }],
  ['rock_tor_', { circle: 1.25, strength: 0.5 }],
  ['rock_coast_', { circle: 1.15, strength: 0.45 }],
  ['cliff_', { circle: 1.1, strength: 0.45 }],
  ['massif_', { circle: 1.1, strength: 0.5 }],
  ['hut_', { circle: 1.15, strength: 0.45 }],
];
const BLOB_GRID = 8; // quads along each side of a blob
const BLOB_FADE_START = 300; // metres from the camera

// ---------------------------------------------------------------------------
// Models

const loader = new GLTFLoader();
const modelCache = new Map(); // name -> Promise<model|null>
// Fetching, as the level and the ground art do (load_level.js, textures.js): a busy dev server
// drops connections when 45 files load at once, so at most IN_FLIGHT at a time, and a network
// error (not an HTTP error) is tried again a little later each time.
const IN_FLIGHT = 6;
const FETCH_ATTEMPTS = 4;
const FETCH_TIMEOUT_MS = 120000; // generous: jarvis serves over WiFi at a few hundred KB/s
let active = 0;
const waiting = [];

async function fetchModel(url) {
  if (active >= IN_FLIGHT) await new Promise((r) => waiting.push(r));
  else active++;
  try {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
        if (!response.ok) throw Object.assign(new Error(`HTTP ${response.status}`), { final: true });
        return await response.arrayBuffer();
      } catch (err) {
        if (err.final || attempt >= FETCH_ATTEMPTS) throw err;
        await new Promise((r) => setTimeout(r, 250 * attempt));
      }
    }
  } finally {
    const next = waiting.shift();
    if (next) next(); else active--;
  }
}

/**
 * Loads assets/models/<name>.glb once: {parts: [{name, geometry, matrix}]} (meshes in file
 * order, each with its node transform), or null with one console.warn if it cannot be loaded.
 */
export function loadKitModel(name) {
  if (!modelCache.has(name)) {
    modelCache.set(name, fetchModel(`${MODEL_DIR}${name}.glb`).then((data) => loader.parseAsync(data, MODEL_DIR)).then((gltf) => {
      gltf.scene.updateMatrixWorld(true);
      const parts = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry;
        if (!g.getAttribute('_part')) {
          const n = g.getAttribute('position').count;
          g.setAttribute('_part', new THREE.BufferAttribute(new Float32Array(n), 1));
        }
        if (!g.getAttribute('color')) {
          const n = g.getAttribute('position').count;
          g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
        }
        g.computeBoundingSphere();
        parts.push({ name: o.name, geometry: g, matrix: o.matrixWorld.clone() });
      });
      return { name, parts };
    }).catch((err) => {
      console.warn(`props: model ${MODEL_DIR}${name}.glb could not be loaded (${err.message || err}); its props are not drawn`);
      return null;
    }));
  }
  return modelCache.get(name);
}

/** The model files a level needs: every prop kind, plus `<kind>_far` where the kit has one. */
export function kitModelNames(level) {
  const names = new Set();
  for (const p of level.props) {
    names.add(p.kind);
    if (!isDetail(p) && hasFarModel(p.kind)) names.add(`${p.kind}_far`);
  }
  return [...names].sort();
}

/** Loads every model the level needs: Map(name -> model|null). */
export async function loadKitModels(level) {
  const names = kitModelNames(level);
  const models = await Promise.all(names.map(loadKitModel));
  return new Map(names.map((n, i) => [n, models[i]]));
}

// ---------------------------------------------------------------------------
// Materials

/** Light uniforms shared by every prop material (the ground's GROUND_LIGHT); uViewPos is the camera. */
export function lightUniforms(level) {
  return {
    uSunDir: { value: new THREE.Vector3(...level.sun).normalize() },
    uSunColor: { value: new THREE.Color(GROUND_LIGHT.sun).multiplyScalar(GROUND_LIGHT.sunScale) },
    uSky: { value: new THREE.Color(GROUND_LIGHT.sky) },
    uCoolShadow: { value: new THREE.Color(GROUND_LIGHT.coolShadow) },
    uViewPos: { value: new THREE.Vector3() },
  };
}

const PROP_VERTEX_PARS = /* glsl */ `
attribute float _part;
attribute float aPartMask;
attribute vec2 aBase;   // x, z of the prop's foot
attribute vec4 aProp;   // ground y, sun-clear height (m), bake sun visibility, bake sky visibility
attribute vec2 aGround; // darker foot (grounding.js): band height above the ground (m), darkness 0..1
uniform vec3 uViewPos;
uniform vec3 uLod;      // distance, side (1 near, -1 far, 0 always), band (near and far) or fade end (always; 0 none)
varying float vPropLit;
varying float vPropSky;
varying vec3 vPropN;
varying float vLodT;    // 0 before the LOD band, 1 beyond it
varying float vFootDark;
`;

// After begin_vertex: hidden parts, the level of detail and the detail fade collapse the
// vertex onto the prop's foot; then the bake's light for this vertex.
const PROP_VERTEX_MAIN = /* glsl */ `
  {
    float keep = float((int(aPartMask + 0.5) >> int(_part + 0.5)) & 1); // bit _part of the mask
    float propDist = distance(vec3(aBase.x, aProp.x, aBase.y), uViewPos);
    vLodT = clamp((propDist - uLod.x) / max(uLod.z, 1e-3), 0.0, 1.0);
    if (uLod.y > 0.5) keep *= step(propDist, uLod.x + uLod.z);
    else if (uLod.y < -0.5) keep *= step(uLod.x, propDist);
    else if (uLod.z > 0.0) keep *= 1.0 - smoothstep(uLod.x, uLod.z, propDist);
    transformed *= keep;
    vec4 propWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
    float above = propWorld.y - aProp.x;
    vPropLit = max(smoothstep(aProp.y - ${CLEAR_SOFT.toFixed(2)}, aProp.y + ${CLEAR_SOFT.toFixed(2)}, above), aProp.z);
    vPropSky = mix(aProp.w, 1.0, smoothstep(0.0, ${SKY_FADE_HEIGHT.toFixed(1)}, above));
    vFootDark = aGround.y * (1.0 - smoothstep(0.0, max(aGround.x, 0.001), above));
  }
`;

const PROP_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uSky, uCoolShadow;
uniform vec3 uAlbedo;
uniform vec4 uFamily; // wrap, sky saturation, sky gain, grass dulling
uniform vec3 uLod;
varying float vPropLit;
varying float vPropSky;
varying vec3 vPropN;
varying float vLodT;
varying float vFootDark;
`;

// Near and far models only: the dithered cross-fade over the LOD band.
const LOD_DITHER = /* glsl */ `
  #ifdef LOD_DITHER
  {
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (uLod.y > 0.5 ? dither < vLodT : dither >= vLodT) discard;
  }
  #endif
`;

const PROP_LIGHT = /* glsl */ `
  vec3 propN = normalize(vPropN);
  {
    const vec3 lw = vec3(0.2126, 0.7152, 0.0722);
    vec3 c = diffuseColor.rgb;
    // Grass skin on rock (green vertex colours): duller and darker, towards the ground's olive.
    float grassy = uFamily.w * smoothstep(0.02, 0.08, c.g - max(c.r, c.b));
    c = mix(c, mix(vec3(dot(c, lw)), c, 0.55) * vec3(1.0, 0.9, 0.7) * 0.8, grassy);
    diffuseColor.rgb = c * uAlbedo * (1.0 - vFootDark);
  }
  float liveShadow = 1.0;
  ${LIVE_SHADOW_GLSL}
  float sunVis = min(vPropLit, liveShadow);
  float sunAmount = max((dot(propN, uSunDir) + uFamily.x) / (1.0 + uFamily.x), 0.0);
  vec3 sunTerm = uSunColor * sunAmount * sunVis;
  vec3 skyTerm = mix(uCoolShadow, uSky, propN.y * 0.5 + 0.5) * vPropSky;
  skyTerm = mix(vec3(dot(skyTerm, vec3(0.2126, 0.7152, 0.0722))), skyTerm, uFamily.y) * uFamily.z;
  reflectedLight.directDiffuse = diffuseColor.rgb * sunTerm;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * skyTerm;
`;

/**
 * A prop material: vertex colours, the props' light, haze. `lod` [distance, side, z]: side 1
 * near, -1 far (z: the cross-fade band), 0 always (z > 0: instances shrink between distance and
 * z). Near and far materials share one program, all others another; only uniforms differ.
 */
export function createPropMaterial(shared, family, lod = [LOD_DISTANCE, 0, 0]) {
  const f = FAMILY[family] ?? FAMILY.rock;
  const own = {
    uAlbedo: { value: new THREE.Vector3(...f.albedo) },
    uFamily: { value: new THREE.Vector4(f.wrap, f.sat, f.gain, f.grass) },
    uLod: { value: new THREE.Vector3(...lod) },
  };
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = PROP_VERTEX_PARS + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${PROP_VERTEX_MAIN}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        vPropN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);`);
    shader.fragmentShader = PROP_FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${LOD_DITHER}`)
      .replace('#include <lights_fragment_begin>', PROP_LIGHT)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  const dither = lod[1] !== 0;
  if (dither) material.defines = { LOD_DITHER: '' };
  material.customProgramCacheKey = () => (dither ? 'kit prop lod' : 'kit prop');
  material.userData.lod = own.uLod.value;
  applyHaze(material);
  return material;
}

/** Depth material for the shadow pass: hidden parts (aPartMask) cast nothing. */
function createPropDepthMaterial() {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float _part;\nattribute float aPartMask;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  transformed *= float((int(aPartMask + 0.5) >> int(_part + 0.5)) & 1);',
    );
  };
  material.customProgramCacheKey = () => 'kit prop depth';
  return material;
}

// ---------------------------------------------------------------------------
// Instances

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const _y = new THREE.Vector3(0, 1, 0), _c = new THREE.Color();
const _box = new THREE.Box3(), _v = new THREE.Vector3();

/** The prop's own matrix (foot, rot about Y, scale); y overrides the foot's height. */
const _q2 = new THREE.Quaternion(), _n = new THREE.Vector3();

/** The prop's place: at height y, turned by rot about Y, its up tilted to `normal` (if any). */
export function propMatrix(p, y = p.y, target = new THREE.Matrix4(), normal = null) {
  _q.setFromAxisAngle(_y, p.rot);
  if (normal) _q.premultiply(_q2.setFromUnitVectors(_y, _n.set(normal.x, normal.y, normal.z)));
  return target.compose(_p.set(p.x, y, p.z), _q, _s.setScalar(p.scale));
}

/** A model's height and half-width at scale 1 (all parts, their node transforms included). */
export function modelSize(model) {
  const box = new THREE.Box3(), b = new THREE.Box3();
  for (const part of model?.parts ?? []) {
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    box.union(b.copy(part.geometry.boundingBox).applyMatrix4(part.matrix));
  }
  if (box.isEmpty()) return { height: 1, halfWidth: 0.5 };
  return { height: Math.max(0.01, box.max.y), halfWidth: Math.max(0.05, (box.max.x - box.min.x + box.max.z - box.min.z) / 4) };
}

/** Per-prop instance data that every part and level of detail shares (grounding.js decides the place). */
export function instanceData(level, p, model) {
  const b = bakeAt(level, p.x, p.z);
  const g = groundingOf(level, p, modelSize(model));
  return { base: [p.x, p.z], prop: [g.surface, b.clear, b.sun, b.sky], ground: [g.band, g.dark], y: g.y, normal: g.normal, blob: g.blob };
}

/**
 * One InstancedMesh of a model part for `props`: matrices, tint, aBase, aProp, aPartMask,
 * and a bounding sphere around all instances. Its geometry shares the model's attributes.
 */
export function buildInstances(part, props, data, material, { foam = false } = {}) {
  const src = part.geometry;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) geometry.setAttribute(name, attr);
  if (src.index) geometry.setIndex(src.index);
  geometry.boundingSphere = src.boundingSphere;
  const n = props.length;
  const base = new Float32Array(n * 2), prop = new Float32Array(n * 4), mask = new Float32Array(n).fill(PART_MASK_ALL);
  const ground = new Float32Array(n * 2);
  const mesh = new THREE.InstancedMesh(geometry, material, n);
  _box.makeEmpty();
  const r = src.boundingSphere.radius;
  props.forEach((p, i) => {
    const d = data.get(p.id);
    propMatrix(p, foam ? FOAM_Y : d.y ?? p.y, _m, foam ? null : d.normal).multiply(part.matrix);
    mesh.setMatrixAt(i, _m);
    mesh.setColorAt(i, _c.setRGB(p.tint[0], p.tint[1], p.tint[2]));
    base.set(d.base, i * 2);
    prop.set(d.prop, i * 4);
    if (d.ground && !foam) ground.set(d.ground, i * 2);
    _v.copy(src.boundingSphere.center).applyMatrix4(_m);
    const rr = r * p.scale;
    _box.expandByPoint(_p.copy(_v).addScalar(rr)).expandByPoint(_p.copy(_v).addScalar(-rr));
  });
  geometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(base, 2));
  geometry.setAttribute('aProp', new THREE.InstancedBufferAttribute(prop, 4));
  geometry.setAttribute('aPartMask', new THREE.InstancedBufferAttribute(mask, 1));
  geometry.setAttribute('aGround', new THREE.InstancedBufferAttribute(ground, 2));
  mesh.boundingSphere = _box.getBoundingSphere(new THREE.Sphere());
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.userData.shadowCount = n;
  mesh.userData.props = props;
  return mesh;
}

// ---------------------------------------------------------------------------
// Contact blobs

const BLOB_VERTEX = /* glsl */ `
attribute vec4 aBlob; // x, z, radius, darkness
uniform vec2 uBlobFade;
varying vec2 vBlobQ;
varying float vBlobStrength;
void main() {
  vec2 wxz = aBlob.xy + position.xz * aBlob.z;
  vec3 p = vec3(wxz.x, terrainSurface(wxz), wxz.y);
  vBlobQ = position.xz;
  // Fade out where the haze takes over, so the blob does not darken the haze.
  vBlobStrength = aBlob.w * (1.0 - smoothstep(uBlobFade.x, uBlobFade.y, distance(p, cameraPosition)));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

const BLOB_FRAGMENT = /* glsl */ `
varying vec2 vBlobQ;
varying float vBlobStrength;
void main() {
  float r = length(vBlobQ);
  float a = 1.0 - smoothstep(0.1, 1.0, r);
  gl_FragColor = vec4(vec3(1.0 - vBlobStrength * a * sqrt(a)), 1.0);
}
`;

const BLOB_SKY = 0.7; // share of a blob's darkness kept at bake sky visibility 0 (ambient occlusion: it stays in shade)

/** The contact blobs [x, z, radius, darkness] of prop `p` (`d`: its instance data, if any). */
function blobsFor(level, p, d) {
  if (d?.blob) return [d.blob];
  const spec = BLOBS.find(([prefix]) => p.kind.startsWith(prefix))?.[1];
  if (!spec) return [];
  const shade = BLOB_SKY + (1 - BLOB_SKY) * bakeAt(level, p.x, p.z).sky;
  if (spec.circle) {
    return propColliders(p).map((c) => [c.x, c.z, c.r * spec.circle, spec.strength * shade]);
  }
  return [[p.x, p.z, spec.radius * p.scale, spec.strength * shade]];
}

/**
 * The soft contact blobs of `props` as one instanced mesh draped on the terrain. `opts.grid`
 * quads per side (default BLOB_GRID); `opts.fade` [start, end] metres from the camera, or
 * null for the haze's distance.
 */
export function createBlobs(level, props, terrain, propData = null, opts = {}) {
  const list = [], owner = [];
  for (const p of props) {
    for (const b of blobsFor(level, p, propData?.get(p.id))) {
      if (b[3] <= 0) continue;
      list.push(b);
      owner.push(p.id);
    }
  }
  if (!terrain || list.length === 0) return { mesh: null, hide() {} };
  const grid = opts.grid ?? BLOB_GRID;
  const plane = new THREE.PlaneGeometry(2, 2, grid, grid);
  plane.rotateX(-Math.PI / 2);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', plane.getAttribute('position'));
  geometry.setIndex(plane.getIndex());
  const data = new Float32Array(list.length * 4);
  list.forEach((b, i) => data.set(b, i * 4));
  const attr = new THREE.InstancedBufferAttribute(data, 4);
  geometry.setAttribute('aBlob', attr);
  geometry.instanceCount = list.length;
  const u = terrain.uniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize,
      uPlace: u.uPlace, uRings: u.uRings,
      uBlobFade: { value: new THREE.Vector2() },
    },
    vertexShader: TERRAIN_GLSL.vertexPars + BLOB_VERTEX,
    fragmentShader: BLOB_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor, // ground * blob
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'contact blobs';
  mesh.frustumCulled = false; // raised in the shader
  mesh.renderOrder = 2; // after the decals
  mesh.matrixAutoUpdate = false;
  mesh.onBeforeRender = () => {
    if (opts.fade) { material.uniforms.uBlobFade.value.set(opts.fade[0], opts.fade[1]); return; }
    // Out by the time the haze is full (stage.js), not before BLOB_FADE_START.
    const far = Math.max(hazeUniforms.uHazeFar.value, BLOB_FADE_START * 2);
    material.uniforms.uBlobFade.value.set(Math.max(far * 0.5, BLOB_FADE_START), far);
  };
  const strength = list.map((b) => b[3]);
  function hide(id, hidden) {
    let changed = false;
    owner.forEach((o, i) => {
      if (o !== id) return;
      data[i * 4 + 3] = hidden ? 0 : strength[i];
      changed = true;
    });
    if (changed) attr.needsUpdate = true;
  }
  return { mesh, hide, count: list.length };
}

// ---------------------------------------------------------------------------
// The view

/**
 * @param {object} level the Level (level.props; detail props are left to detail_view.js)
 * @param {{shadows?: string, water?: string}} quality quality layers (quality.js)
 * @param {{terrain?: object, models?: Map, onChange?: () => void, staticCaster?: (mesh) => void}} [opts]
 *   terrain: the terrain view (its grid uniforms, for the contact blobs); models: from
 *   loadKitModels (loaded here when left out); onChange: called when a prop's look changed
 *   (setHidden), so the stage draws the cached shadows again; staticCaster: stage.staticCaster
 * @returns {Promise<{group, models, setHidden(id, hidden): void, update(camera): void,
 *   setLodDistance(d): void, stats: object}>}
 */
export async function createPropsView(level, quality = {}, opts = {}) {
  const models = opts.models ?? await loadKitModels(level);
  const shared = lightUniforms(level);
  const casters = CASTERS[quality.shadows] ?? CASTERS.high;
  const modelFoam = quality.water === 'low'; // else the foam rings of water_view.js
  const depthMaterial = createPropDepthMaterial();
  const materials = {};
  const material = (family, side) => {
    const key = `${family}|${side}`;
    if (!materials[key]) materials[key] = createPropMaterial(shared, family, [LOD_DISTANCE, side, side ? LOD_BAND : 0]);
    return materials[key];
  };

  const group = new THREE.Group();
  group.name = 'props';
  const props = level.props.filter((p) => !isDetail(p));
  const data = new Map(props.map((p) => [p.id, instanceData(level, p, models.get(p.kind))]));
  const where = new Map(); // id -> [{mesh, index}]
  const sectors = [];
  const stats = { meshes: 0, instances: 0, triangles: 0 };

  for (const s of groupBySector(level, props)) {
    const sector = { ...s, minY: Infinity, maxY: -Infinity, near: [], far: [], always: [] };
    for (const [kind, list] of s.kinds) {
      for (const p of list) { sector.minY = Math.min(sector.minY, p.y); sector.maxY = Math.max(sector.maxY, p.y); }
      const near = models.get(kind);
      if (!near) continue;
      const far = hasFarModel(kind) ? models.get(`${kind}_far`) : null;
      const family = propFamily(kind);
      const casts = casters.some((c) => kind.startsWith(c));
      const lods = far ? [[near, 1], [far, -1]] : [[near, 0]];
      for (const [model, side] of lods) {
        for (const part of model.parts) {
          const foam = part.name === 'foam';
          if (foam && !modelFoam) continue;
          const mesh = buildInstances(part, list, data, material(foam ? 'foam' : family, side), { foam });
          mesh.name = `${kind}${side < 0 ? '_far' : ''}/${part.name} ${s.key}`;
          mesh.castShadow = casts && side >= 0 && !foam;
          if (mesh.castShadow) {
            mesh.customDepthMaterial = depthMaterial;
            opts.staticCaster?.(mesh);
          }
          list.forEach((p, i) => {
            if (!where.has(p.id)) where.set(p.id, []);
            where.get(p.id).push({ mesh, index: i });
          });
          (side > 0 ? sector.near : side < 0 ? sector.far : sector.always).push(mesh);
          group.add(mesh);
          stats.meshes++;
          stats.instances += list.length;
          if (side >= 0) stats.triangles += list.length * (part.geometry.index ? part.geometry.index.count : part.geometry.getAttribute('position').count) / 3;
        }
      }
    }
    sectors.push(sector);
  }

  const blobs = createBlobs(level, props, opts.terrain, data);
  if (blobs.mesh) group.add(blobs.mesh);
  const rockFoam = modelFoam ? { mesh: null, hide() {} } : createRockFoam(props);
  if (rockFoam.mesh) group.add(rockFoam.mesh);

  let lodDistance = LOD_DISTANCE;
  const setLod = (d) => {
    lodDistance = d;
    for (const m of Object.values(materials)) m.userData.lod.x = d;
  };

  /** Hides (or shows again) every part of prop `id`, its shadow, its contact blob and its foam. */
  function setHidden(id, hidden) {
    const at = where.get(id);
    if (!at) return;
    for (const { mesh, index } of at) {
      const a = mesh.geometry.getAttribute('aPartMask');
      a.array[index] = hidden ? 0 : PART_MASK_ALL;
      a.needsUpdate = true;
    }
    blobs.hide(id, hidden);
    rockFoam.hide(id, hidden);
    opts.onChange?.();
  }

  /** Per frame: which sectors draw their near and far meshes. */
  function update(camera) {
    const c = camera.position;
    shared.uViewPos.value.copy(c);
    for (const s of sectors) {
      const dx = Math.max(s.minX - c.x, 0, c.x - s.maxX), dz = Math.max(s.minZ - c.z, 0, c.z - s.maxZ);
      const dy = Math.max(s.minY - c.y, 0, c.y - s.maxY);
      const nearest = Math.hypot(dx, dy, dz);
      const fx = Math.max(Math.abs(c.x - s.minX), Math.abs(c.x - s.maxX));
      const fz = Math.max(Math.abs(c.z - s.minZ), Math.abs(c.z - s.maxZ));
      const fy = Math.max(Math.abs(c.y - s.minY), Math.abs(c.y - s.maxY));
      const furthest = Math.hypot(fx, fy, fz);
      for (const m of s.near) m.count = nearest <= lodDistance + LOD_BAND ? m.userData.shadowCount : 0;
      for (const m of s.far) m.count = furthest >= lodDistance ? m.userData.shadowCount : 0;
    }
  }

  return {
    group, models, setHidden, update, stats,
    /** Debug: the LOD switch distance (Infinity: near models only, 0: far models only). */
    setLodDistance: setLod,
    get lodDistance() { return lodDistance; },
    blobCount: blobs.count ?? 0,
  };
}
