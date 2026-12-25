// The kit props (assets/models, Task 6) on the level: trees, bushes, rock piles, coast rocks,
// boulders and rubble, instanced, with the live sun and the baked hill shade.
//
// Instancing (research sections 4 and 9): one InstancedMesh per kind, model part (`stump`,
// `upper`, `foam`, or the kind's single mesh) and level of detail per 128 m sector
// (props_layout.js; 512 m with geometry:screen, the phone presets, for fewer draw calls).
// Instance matrix = the prop's place, rot about Y (three.js rotation.y = rot, the collider
// convention of level.js) and scale, times the part's node transform from the GLB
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
// so even where a far silhouette differs (the dense pines) nothing pops. The switch is the
// same on every preset: on a phone the far models read differently too (props_layout.js,
// screenDistanceFor). With geometry:screen (the phone presets) the trees have a third model in
// between, `<kind>_mid` (props_layout.js MID_KINDS; a pine's is the near tree without its clumps'
// undersides, about 70 % of the triangles): near up to the screen distance (where a tree is as
// small on the phone as on the laptop at 300 m) or, for the pines, the big rocks and the
// buildings, up to 0.45 of it (midShareOf, #357), mid from there to 300 m, far beyond, with a
// short dithered band into the mid model (MID_BAND) and the usual one out of it. The mid model
// draws no shadow: the near casters stand in for it until the sector casts far (geometry:full).
// With geometry:screen the shadows come from shadow-only copies instead (fix round 2): per batch
// one with the tree's mid model (the near model for kinds without one) and one with the far
// model, whose instances are ordered so that those of the 128 m cells casting at that level
// come first; a cell casts far by the same rule as a 128 m sector on the laptop (casterFar), so
// the cached map never holds more near-model triangles than with 128 m sectors, and the trees
// cast from their mid models, which differ from the near ones only in the clumps' undersides.
// Each sector mesh
// draws only its instances in its LOD range and in the view (props_cull.js: the instances are
// reordered so those come first, whenever the camera has moved a few metres). Shadows come
// from every instance in the shadow pass (stage.staticCaster): from the near models while a
// sector is within reach of the near range, from the far models well beyond it (props_cull.js
// casterFar; switching back to near asks the stage for a redraw). The `shadows` layer decides
// who casts (low only trees and rock piles, high every prop here) and how soon a sector casts
// from its far models (CASTER_MARGINS: low sooner).
//
// Contact darkening (L5): a soft dark blob on the ground under every prop (one per collider
// circle for rock piles), draped on the terrain grid exactly as the decals are and
// multiplied onto the ground, so it disappears with the prop (setHidden). It is ambient
// occlusion, so it stays in cast and hill shade (only a low bake sky visibility eases it).
// Only the blobs in the view frustum are drawn (createBlobs update, refilled with the props'
// lists); with geometry:screen those beyond the LOD switch have 4 x 4 quads instead of 8 x 8.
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
import { progress, track } from '../level/loading.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { applyHaze, GROUND_LIGHT, hazeUniforms, LIVE_SHADOW_GLSL } from './stage.js';
import { TERRAIN_GLSL } from './terrain_view.js';
import { createRockFoam } from './water_view.js';
import { isTreeKind, propColliders, sampleHeight } from '../world/level.js';
import { groundingOf } from './grounding.js';
import { CROWN_AT, fallAngle, fallSettled, restAngle } from './tree_fall.js';
import { RULES } from '../sim/rules.js';
import { radialProfile } from './camera_ground.js';
import {
  bakeAt, CLEAR_SOFT, groupBySector, hasFarModel, hasMidModel, isDetail, isSmallFarKind, isSmallVanishKind, kitModelNames, LOD_BAND, LOD_DISTANCE, MID_EARLY, midShareOf, PART_MASK_ALL, propFamily,
  SECTOR_SIZE, SECTOR_SIZES,
} from './props_layout.js';
export { kitModelNames }; // moved to props_layout.js (Node can read it); kept here for callers
import {
  BLOB_NOT_DRAWN, buildCells, CASTER_MARGINS, casterFar, lodKeepRange, lodRangeOut, lodSolid, partition, refillMargin, refillStep,
  reorderInPlace, selectBlobs, sphereInFrustum,
} from './props_cull.js';
import { ATLASES, atlasNamesFor, IMPOSTOR_AZIMUTHS, IMPOSTOR_BAND, IMPOSTOR_ELEVATIONS } from './impostor_layout.js';

const MODEL_DIR = './assets/models/';
// Metres of cross-fade from a tree's near to its mid model (geometry:screen). Short: the two
// share every visible vertex (only the clumps' undersides differ), and in a 20 m band both are
// drawn, which at the opening view (most trees 100-200 m away) cost more than the mid saved.
const MID_BAND = 2;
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
const CASTERS_DESERT = ['palm_', 'house_', 'lighthouse', 'watchtower_', 'shipwreck', 'pier_']; // island_04's (#217)
const CASTERS = {
  off: [],
  low: ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_', 'hut_', 'ruin_', 'bridge_', ...CASTERS_DESERT],
  high: ['pine_', 'rock_tor_', 'rock_coast_', 'cliff_', 'massif_', 'hut_', 'ruin_', 'bridge_', 'bush_', 'boulder_', 'rubble_', 'stone_', ...CASTERS_DESERT],
};

// Contact blobs (L5) per kind prefix: radius at scale 1 in metres and darkness 0..1. Rock
// piles use their collider circles times `circle`. `flat`: the kind stands on levelled ground,
// so a blob of any size may be drawn with the coarse grid (BLOB_COARSE_MAX_RADIUS).
const BLOBS = [
  ['pine_dense_', { radius: 2.8, strength: 0.45 }],
  ['pine_tall_', { radius: 2.0, strength: 0.4 }],
  ['rubble_', { radius: 1.4, strength: 0.4 }],
  ['rock_tor_', { circle: 1.25, strength: 0.5 }],
  ['rock_coast_', { circle: 1.15, strength: 0.45 }],
  ['cliff_', { circle: 1.1, strength: 0.45 }],
  ['massif_', { circle: 1.1, strength: 0.5 }],
  ['hut_', { circle: 1.15, strength: 0.45 }],
  ['palm_', { radius: 1.6, strength: 0.35 }],
  ['house_', { circle: 1.15, strength: 0.45, flat: true }],
  ['lighthouse', { circle: 1.25, strength: 0.5 }],
  ['watchtower_', { circle: 1.2, strength: 0.5 }],
  ['shipwreck', { circle: 1.15, strength: 0.45 }],
];
const BLOB_GRID = 8; // quads along each side of a blob
const BLOB_GRID_FAR = 4; // ... beyond MID_EARLY of the screen distance with geometry:screen (createBlobs opts.split)
// Only blobs up to this radius (m) get the coarse grid, and those of a `flat` kind: the big ones under rock piles and
// cliffs lie on steep ground, where 4 x 4 quads showed (a few pixels at the gorge's rocks, w350 crops).
const BLOB_COARSE_MAX_RADIUS = 3.5;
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
        return await track(response, url).arrayBuffer();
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
 * order, each with its node transform), or null with a console.warn if it cannot be loaded (not kept: a later ask tries again).
 */
export function loadKitModel(name) {
  if (!modelCache.has(name)) {
    const p = fetchModel(`${MODEL_DIR}${name}.glb`).then((data) => loader.parseAsync(data, MODEL_DIR)).then((gltf) => {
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
        const above = []; // the names of the nodes it hangs under: what rides on a turret turns with it in the hangar (#440)
        for (let n = o.parent; n; n = n.parent) above.push(n.name);
        parts.push({ name: o.name, geometry: g, matrix: o.matrixWorld.clone(), above });
      });
      return { name, parts };
    }).catch((err) => {
      progress.done(`assets/models/${name}.glb`); // the loading bar does not wait for it
      console.warn(`props: model ${MODEL_DIR}${name}.glb could not be loaded (${err.message || err}); its props are not drawn`);
      if (modelCache.get(name) === p) modelCache.delete(name); // not kept: a later ask tries again
      return null;
    });
    modelCache.set(name, p);
  }
  return modelCache.get(name);
}

/** Forgets a model loaded by loadKitModel and frees its geometry (the hub's lod0 models, #272: at most three are kept). */
export function dropKitModel(name) {
  const p = modelCache.get(name);
  modelCache.delete(name);
  p?.then((m) => m?.parts.forEach((part) => part.geometry.dispose()));
}

/** Loads every model the level needs (opts as kitModelNames): Map(name -> model|null). */
export async function loadKitModels(level, opts = {}) {
  const names = kitModelNames(level, opts);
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

// The mid model (geometry:screen): kept from uLod.x (the screen distance) to uLodOut.x (the far
// switch) plus its band uLodOut.y; it fades in over the band uLod.z as a far model does (the
// near model's complement) and out over the second band as a near model does (the far model's
// complement). Its own shader text, so the near, far and other materials keep theirs exactly.
const MID_VERTEX_PARS = 'uniform vec2 uLodOut;\nvarying float vLodOut;\n';
const MID_FRAGMENT_PARS = 'varying float vLodOut;\n';
const LOD_KEEP = `    if (uLod.y > 0.5) keep *= step(propDist, uLod.x + uLod.z);
    else if (uLod.y < -0.5) keep *= step(uLod.x, propDist);
    else if (uLod.z > 0.0) keep *= 1.0 - smoothstep(uLod.x, uLod.z, propDist);`;
const MID_KEEP = `    vLodOut = clamp((propDist - uLodOut.x) / max(uLodOut.y, 1e-3), 0.0, 1.0);
    keep *= step(uLod.x, propDist) * step(propDist, uLodOut.x + uLodOut.y);`;
// A far pine with impostors (trees:impostors): kept from the far switch to the impostor switch
// (uLodOut.x) plus its band, as the mid model, except a tree with some parts hidden (broken, #81),
// which the impostor cannot show: it stays this model at any distance, without the fade out.
const FAR_IMPOSTOR_KEEP = `    float whole = step(${PART_MASK_ALL - 0.5}, aPartMask);
    vLodOut = clamp((propDist - uLodOut.x) / max(uLodOut.y, 1e-3), 0.0, 1.0) * whole;
    keep *= step(uLod.x, propDist) * max(step(propDist, uLodOut.x + uLodOut.y), 1.0 - whole);`;
const LOD_DISCARD = 'if (uLod.y > 0.5 ? dither < vLodT : dither >= vLodT) discard;';
const MID_DISCARD = 'if (dither >= vLodT || dither < vLodOut) discard;';
// The mid material is the near/far shader with these two pieces replaced: a change to either
// must not leave the mid model on the near/far logic unnoticed.
if (!PROP_VERTEX_MAIN.includes(LOD_KEEP) || !LOD_DITHER.includes(LOD_DISCARD)) {
  throw new Error('props_view.js: the mid model\'s shader patch no longer matches PROP_VERTEX_MAIN / LOD_DITHER');
}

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
  // The shadow maps are not looked up where the sun term is 0 anyway (#116): a face turned
  // away from the sun (beyond the wrap) or a vertex the bake has fully dark.
  float sunAmount = max((dot(propN, uSunDir) + uFamily.x) / (1.0 + uFamily.x), 0.0);
  float liveShadow = 1.0;
  if (sunAmount > 0.0 && vPropLit > 0.0) {
  ${LIVE_SHADOW_GLSL}
  }
  float sunVis = min(vPropLit, liveShadow);
  vec3 sunTerm = uSunColor * sunAmount * sunVis;
  vec3 skyTerm = mix(uCoolShadow, uSky, propN.y * 0.5 + 0.5) * vPropSky;
  skyTerm = mix(vec3(dot(skyTerm, vec3(0.2126, 0.7152, 0.0722))), skyTerm, uFamily.y) * uFamily.z;
  reflectedLight.directDiffuse = diffuseColor.rgb * sunTerm;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * skyTerm;
`;

// A felled pine's normal (createPropMaterial felled): uUntilt is the inverse of the fall's turn R. The share of the
// normal that pointed up while the tree stood (its crown normals lean up) is moved from the tree's own up (R up, now
// along the ground) back to the world's up; the rest turns with the tree. Upright (R = I) nothing changes.
const FELLED_NORMAL = `
        {
          vec3 tiltUp = vec3(uUntilt[0][1], uUntilt[1][1], uUntilt[2][1]); // R up
          float upShare = (uUntilt * vPropN).y;
          vPropN = normalize(vPropN + upShare * (vec3(0.0, 1.0, 0.0) - tiltUp));
        }`;

/**
 * A prop material: vertex colours, the props' light, haze. `lod` [distance, side, z]: side 1
 * near, -1 far (z: the cross-fade band), 0 always (z > 0: instances shrink between distance and
 * z), 2 mid (from distance, z the band there, to `lodOut` [distance, band]). Near and far
 * materials share one program, mid ones another, all others a third; only uniforms differ.
 * `solid` (propDiscard:band, #212): the same material for the instances fully inside their level of
 * detail, without the dithering `discard` (no LOD_DITHER define, no dither text in the fragment shader:
 * an early-depth / hidden-surface-removal friendly program); `twin` is the dithering material it
 * draws beside, whose uLod and uLodOut it shares, so setting the switch distances sets both.
 */
export function createPropMaterial(shared, family, lod = [LOD_DISTANCE, 0, 0], lodOut = [LOD_DISTANCE, LOD_BAND], { felled = false, impostorOut = false, solid = false, twin = null } = {}) {
  const f = FAMILY[family] ?? FAMILY.rock;
  const mid = lod[1] === 2;
  const own = {
    uAlbedo: { value: new THREE.Vector3(...f.albedo) },
    uFamily: { value: new THREE.Vector4(f.wrap, f.sat, f.gain, f.grass) },
    uLod: { value: twin ? twin.userData.lod : new THREE.Vector3(...lod) },
  };
  if (mid) own.uLodOut = { value: twin ? twin.userData.lodOut : new THREE.Vector2(...lodOut) };
  // A felled pine (setFalls): the up part of its normals stays up (FELLED_NORMAL), or the foliage, whose crown normals
  // lean up and out of an upright crown, would lie on its side in its own shade.
  if (felled) own.uUntilt = { value: new THREE.Matrix3() };
  const vertexMain = mid ? PROP_VERTEX_MAIN.replace(LOD_KEEP, impostorOut ? FAR_IMPOSTOR_KEEP : MID_KEEP) : PROP_VERTEX_MAIN;
  const dithering = solid ? '' : mid ? LOD_DITHER.replace(LOD_DISCARD, MID_DISCARD) : LOD_DITHER;
  // Foliage is drawn from both sides: its blades are single triangles (#526), lit by the file's normal (vPropN) on either side.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: family === 'foliage' ? THREE.DoubleSide : THREE.FrontSide });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = (mid ? MID_VERTEX_PARS : '') + PROP_VERTEX_PARS + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${vertexMain}`)
      .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
        vPropN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);${felled ? FELLED_NORMAL : ''}`);
    if (felled) shader.vertexShader = 'uniform mat3 uUntilt;\n' + shader.vertexShader;
    shader.fragmentShader = (mid ? MID_FRAGMENT_PARS : '') + PROP_FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${dithering}`)
      .replace('#include <lights_fragment_begin>', PROP_LIGHT)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  const dither = lod[1] !== 0;
  if (dither && !solid) material.defines = { LOD_DITHER: '' };
  const key = impostorOut ? 'kit prop lod far impostor' : mid ? 'kit prop lod mid' : dither ? 'kit prop lod' : felled ? 'kit prop felled' : 'kit prop';
  material.customProgramCacheKey = () => (solid ? `${key} solid` : key);
  material.userData.solid = solid;
  material.userData.lod = own.uLod.value;
  if (felled) material.userData.untilt = own.uUntilt.value;
  if (mid) material.userData.lodOut = own.uLodOut.value;
  applyHaze(material);
  return material;
}

const FOLIAGE_SHADOW_BACK = 0.4; // metres
/**
 * Depth material for the shadow pass: hidden parts (aPartMask) cast nothing. `foliage`: drawn from both sides, so its lit
 * faces are in the shadow map themselves; moved FOLIAGE_SHADOW_BACK from the sun, or they would shade themselves in stripes (#526).
 */
function createPropDepthMaterial(foliage = false) {
  const material = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute float _part;\nattribute float aPartMask;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  transformed *= float((int(aPartMask + 0.5) >> int(_part + 0.5)) & 1);',
    );
    if (foliage) shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n  gl_Position = projectionMatrix * (mvPosition - vec4(0.0, 0.0, ${FOLIAGE_SHADOW_BACK.toFixed(2)}, 0.0));`);
  };
  material.customProgramCacheKey = () => (foliage ? 'kit prop depth foliage' : 'kit prop depth');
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

/** A model's height profile around its axis at scale 1 (camera_ground.js radialProfile), or null. */
export function modelProfile(model) {
  const parts = [];
  for (const part of model?.parts ?? []) {
    const pos = part.geometry.getAttribute('position');
    const positions = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      _v.fromBufferAttribute(pos, i).applyMatrix4(part.matrix);
      positions[i * 3] = _v.x; positions[i * 3 + 1] = _v.y; positions[i * 3 + 2] = _v.z;
    }
    parts.push({ positions, index: part.geometry.index ? part.geometry.index.array : null });
  }
  return radialProfile(parts);
}

/** A model's bounding sphere at scale 1 (all parts, their node transforms included): {center, radius}. */
function modelSphere(model) {
  const box = new THREE.Box3(), b = new THREE.Box3();
  for (const part of model?.parts ?? []) {
    if (!part.geometry.boundingBox) part.geometry.computeBoundingBox();
    box.union(b.copy(part.geometry.boundingBox).applyMatrix4(part.matrix));
  }
  if (box.isEmpty()) return new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1);
  return box.getBoundingSphere(new THREE.Sphere());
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
  // The instance arrays in prop order: props_view reorders the drawn arrays from these (culling).
  mesh.userData.arrays = [mesh.instanceMatrix, mesh.instanceColor, ...['aBase', 'aProp', 'aPartMask', 'aGround'].map((a) => geometry.getAttribute(a))]
    .map((attr) => [attr, attr.array.slice()]);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.userData.shadowCount = n;
  mesh.userData.props = props;
  return mesh;
}

const INSTANCE_ATTRIBUTES = ['aBase', 'aProp', 'aPartMask', 'aGround'];

/**
 * The dithering twin of `solid` (propDiscard:band, #212), an InstancedMesh of buildInstances with the
 * material for the instances inside a cross-fade band: it shares the model's vertex attributes and
 * the master (prop order) instance arrays, has instance arrays of its own (the capacity of every
 * instance, drawn from slot 0 on: three.js has no instance offset), and draws none until props_view's
 * refill fills it (count 0). It never casts: the shadow pass draws `solid`, which holds every instance.
 */
export function buildDitherMesh(solid, material) {
  const src = solid.geometry, n = solid.instanceMatrix.count;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(src.attributes)) if (!INSTANCE_ATTRIBUTES.includes(name)) geometry.setAttribute(name, attr);
  if (src.index) geometry.setIndex(src.index);
  geometry.boundingSphere = src.boundingSphere;
  for (const name of INSTANCE_ATTRIBUTES) {
    const a = src.getAttribute(name);
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(n * a.itemSize), a.itemSize));
  }
  const mesh = new THREE.InstancedMesh(geometry, material, n);
  mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  mesh.count = 0;
  mesh.boundingSphere = solid.boundingSphere;
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  const mine = [mesh.instanceMatrix, mesh.instanceColor, ...INSTANCE_ATTRIBUTES.map((a) => geometry.getAttribute(a))];
  mesh.userData.arrays = solid.userData.arrays.map(([, master], k) => [mine[k], master]);
  mesh.userData.props = solid.userData.props;
  return mesh;
}

// ---------------------------------------------------------------------------
// Far-tree impostors (issue #87; layout and switch distance: impostor_layout.js)
//
// Beyond the impostor distance a pine is one quad facing the camera, drawn from the atlas of its
// near model (tools/impostor_atlas.mjs), one InstancedBufferGeometry per 512 m sector for every
// pine kind. Per pixel it blends the four views round the actual direction (frameBlend), takes the
// albedo, the normal (turned by the tree's rotation) and the depth towards the camera, and from
// the depth the surface point: its height above the foot gives the bake's shade, the sky and the
// foot band as on the model (PROP_VERTEX_MAIN), and its live shadow is looked up there (not on
// the quad). Then the props' light (PROP_LIGHT), tinted per tree, scaled per tree, hazed. The
// far model fades out over IMPOSTOR_BAND as the impostor fades in, with the complementary dither.
// A tree with any part hidden (aPartMask not all: felled, cleared, broken) never shows an
// impostor; one with some parts left (broken, #81) stays its far model at any distance.

/** Loads atlas `name` (impostor_layout.js ATLASES): {name, meta, color, normal} (THREE textures), or null with one console.warn. */
export async function loadImpostorAtlas(name = 'pines') {
  const { files } = ATLASES[name];
  const url = (f) => `${MODEL_DIR}${f}`;
  try {
    const bitmap = async (f) => {
      const blob = await new Response(await fetchModel(url(f))).blob();
      return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    };
    const [metaBytes, color, normal] = await Promise.all([fetchModel(url(files.meta)), bitmap(files.color), bitmap(files.normal)]);
    const meta = JSON.parse(new TextDecoder().decode(metaBytes));
    const texture = (image, srgb) => {
      const t = new THREE.Texture(image);
      t.flipY = false; // the image's top row at v = 0, as the atlas layout counts
      t.premultiplyAlpha = false;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.needsUpdate = true;
      return t;
    };
    return { name, meta, color: texture(color, true), normal: texture(normal, false) };
  } catch (err) {
    for (const f of Object.values(files)) progress.done(`assets/models/${f}`);
    console.warn(`props: the impostor atlas of the ${name} could not be loaded (${err.message || err}); they stay models when far`);
    return null;
  }
}

const IMPOSTOR_LOD_BIAS = -0.6; // mipmap bias of the atlas fetches

const IMPOSTOR_VERTEX_PARS = /* glsl */ `
attribute vec4 aImpPos;   // where the model's origin goes (x, y, z), scale
attribute vec3 aImpRot;   // cos rot, sin rot, kind (atlas index)
attribute vec3 aImpTint;
attribute float aPartMask;
attribute vec2 aBase;
attribute vec4 aProp;
attribute vec2 aGround;
uniform vec3 uViewPos;
uniform vec3 uLod;        // impostor distance, -1, band
uniform vec4 uImpC[IMP_KINDS]; // the kind's centre in its frame, radius
uniform vec4 uImpF[IMP_KINDS]; // half width, half height (m), first atlas row, 0
uniform vec2 uImpCell;    // a cell's size in texture coordinates
varying vec2 vImpUv;
varying vec4 vImpCellA, vImpCellB; // atlas origins of the views (a0, e0), (a1, e0) and (a0, e1), (a1, e1)
varying vec4 vImpW;
varying vec3 vImpWorld, vImpView, vImpTint;
varying vec3 vImpRot;     // cos, sin, radius x scale
varying vec4 vImpProp;
varying vec2 vImpGround;
varying float vLodT;
`;

const IMPOSTOR_VERTEX_MAIN = /* glsl */ `
  {
    int k = int(aImpRot.z + 0.5);
    float c = aImpRot.x, s = aImpRot.y, sc = aImpPos.w;
    vec3 cl = uImpC[k].xyz;
    vec3 centre = aImpPos.xyz + sc * vec3(c * cl.x + s * cl.z, cl.y, -s * cl.x + c * cl.z);
    vec3 v = normalize(uViewPos - centre);
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), v));
    vec3 up = cross(v, right);
    float propDist = distance(vec3(aBase.x, aProp.x, aBase.y), uViewPos);
    vLodT = clamp((propDist - uLod.x) / max(uLod.z, 1e-3), 0.0, 1.0);
    float keep = step(uLod.x, propDist) * step(${PART_MASK_ALL - 0.5}, aPartMask);
    vec3 world = centre + (right * position.x * uImpF[k].x + up * position.y * uImpF[k].y) * sc;
    transformed = mix(aImpPos.xyz, world, keep);
    // the four views round the direction to the camera in the tree's own frame (impostor_layout.js frameBlend)
    vec3 vl = vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
    float az = mod(atan(vl.x, vl.z) * ${(IMPOSTOR_AZIMUTHS / (2 * Math.PI)).toFixed(8)}, ${IMPOSTOR_AZIMUTHS.toFixed(1)});
    float a0 = floor(az), fa = az - a0, a1 = mod(a0 + 1.0, ${IMPOSTOR_AZIMUTHS.toFixed(1)});
    float el = degrees(asin(clamp(vl.y, -1.0, 1.0)));
    float ef = clamp((el - ${IMPOSTOR_ELEVATIONS[0].toFixed(1)}) / ${(IMPOSTOR_ELEVATIONS[1] - IMPOSTOR_ELEVATIONS[0]).toFixed(1)}, 0.0, ${(IMPOSTOR_ELEVATIONS.length - 1).toFixed(1)});
    float e0 = min(${(IMPOSTOR_ELEVATIONS.length - 2).toFixed(1)}, floor(ef)), fe = ef - e0;
    float row = uImpF[k].z + e0;
    vImpCellA = vec4(a0, row, a1, row) * uImpCell.xyxy;
    vImpCellB = vec4(a0, row + 1.0, a1, row + 1.0) * uImpCell.xyxy;
    vImpW = vec4((1.0 - fa) * (1.0 - fe), fa * (1.0 - fe), (1.0 - fa) * fe, fa * fe);
    vImpUv = vec2(position.x * 0.5 + 0.5, 0.5 - position.y * 0.5); // the image's top row at v = 0
    vImpWorld = world;
    vImpView = v;
    vImpRot = vec3(c, s, uImpC[k].w * sc);
    vImpTint = aImpTint;
    vImpProp = aProp;
    vImpGround = aGround;
  }
`;

const IMPOSTOR_FRAGMENT_PARS = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uSky, uCoolShadow;
uniform vec3 uAlbedo;
uniform vec4 uFamily;
uniform vec3 uLod;
uniform vec2 uImpCell;
uniform vec2 uImpTexels; // the atlas size in pixels
uniform sampler2D uImpColor, uImpNormal;
varying vec2 vImpUv;
varying vec4 vImpCellA, vImpCellB;
varying vec4 vImpW;
varying vec3 vImpWorld, vImpView, vImpTint;
varying vec3 vImpRot;
varying vec4 vImpProp;
varying vec2 vImpGround;
varying float vLodT;
// what the props' light reads (PROP_LIGHT), here per pixel
vec3 vPropN;
float vPropLit, vPropSky, vFootDark;
vec3 impSurface;
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];
#endif
// a little sharper than trilinear: four views are blended, which softens on its own
vec4 impTex(sampler2D t, vec2 uv) { return texture2D(t, uv, ${IMPOSTOR_LOD_BIAS.toFixed(2)}); }
vec3 impOct(vec2 e) {
  vec2 u = e * 2.0 - 1.0;
  vec3 n = vec3(u.x, 1.0 - abs(u.x) - abs(u.y), u.y);
  if (n.y < 0.0) n.xz = (1.0 - abs(n.zx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.z >= 0.0 ? 1.0 : -1.0);
  return normalize(n);
}
`;

const IMPOSTOR_SAMPLE = /* glsl */ `
  {
    vec2 uv = vImpUv * uImpCell;
    vec4 c0 = impTex(uImpColor, vImpCellA.xy + uv), c1 = impTex(uImpColor, vImpCellA.zw + uv);
    vec4 c2 = impTex(uImpColor, vImpCellB.xy + uv), c3 = impTex(uImpColor, vImpCellB.zw + uv);
    vec4 wa = vImpW * vec4(c0.a, c1.a, c2.a, c3.a);
    float alpha = wa.x + wa.y + wa.z + wa.w;
    // coverage kept in the smaller mipmaps (the alpha test would thin the crowns out with distance)
    vec2 px = uv * uImpTexels;
    float mip = max(0.0, 0.5 * log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px)))));
    if (alpha * (1.0 + 0.25 * mip) < 0.5) discard;
    wa /= max(alpha, 1e-4);
    vec4 n0 = impTex(uImpNormal, vImpCellA.xy + uv), n1 = impTex(uImpNormal, vImpCellA.zw + uv);
    vec4 n2 = impTex(uImpNormal, vImpCellB.xy + uv), n3 = impTex(uImpNormal, vImpCellB.zw + uv);
    vec3 albedo = c0.rgb * wa.x + c1.rgb * wa.y + c2.rgb * wa.z + c3.rgb * wa.w;
    vec3 nl = normalize(impOct(n0.xy) * wa.x + impOct(n1.xy) * wa.y + impOct(n2.xy) * wa.z + impOct(n3.xy) * wa.w);
    float depth = (n0.z * wa.x + n1.z * wa.y + n2.z * wa.z + n3.z * wa.w) * 2.0 - 1.0;
    float c = vImpRot.x, s = vImpRot.y;
    vPropN = vec3(c * nl.x + s * nl.z, nl.y, -s * nl.x + c * nl.z);
    impSurface = vImpWorld + vImpView * depth * vImpRot.z;
    float above = impSurface.y - vImpProp.x;
    vPropLit = max(smoothstep(vImpProp.y - ${CLEAR_SOFT.toFixed(2)}, vImpProp.y + ${CLEAR_SOFT.toFixed(2)}, above), vImpProp.z);
    vPropSky = mix(vImpProp.w, 1.0, smoothstep(0.0, ${SKY_FADE_HEIGHT.toFixed(1)}, above));
    vFootDark = vImpGround.y * (1.0 - smoothstep(0.0, max(vImpGround.x, 0.001), above));
    diffuseColor.rgb = albedo * vImpTint;
  }
`;

// The live shadow at the surface point, not at the quad (three's normal offset, as shadowmap_vertex).
const IMPOSTOR_LIVE_SHADOW = LIVE_SHADOW_GLSL.replace('vDirectionalShadowCoord[ i ]',
  '(directionalShadowMatrix[ i ] * vec4(impSurface + vPropN * liveShadowLight.shadowNormalBias, 1.0))');
if (IMPOSTOR_LIVE_SHADOW === LIVE_SHADOW_GLSL) throw new Error('props_view.js: the impostor shadow patch no longer matches LIVE_SHADOW_GLSL');

/** The impostor material (one per view): the atlas, its kinds' frames, the props' light of `family`. */
export function createImpostorMaterial(shared, atlas, family = 'foliage') {
  const f = FAMILY[family] ?? FAMILY.foliage;
  const { meta } = atlas;
  const own = {
    uAlbedo: { value: new THREE.Vector3(...f.albedo) },
    uFamily: { value: new THREE.Vector4(f.wrap, f.sat, f.gain, f.grass) },
    uLod: { value: new THREE.Vector3(1e9, -1, IMPOSTOR_BAND) },
    uImpC: { value: meta.kinds.map((k) => new THREE.Vector4(...k.centre, k.radius)) },
    uImpF: { value: meta.kinds.map((k) => new THREE.Vector4(k.halfW, k.halfH, k.row, 0)) },
    uImpCell: { value: new THREE.Vector2(meta.cell[0] / meta.size[0], meta.cell[1] / meta.size[1]) },
    uImpTexels: { value: new THREE.Vector2(...meta.size) },
    uImpColor: { value: atlas.color },
    uImpNormal: { value: atlas.normal },
  };
  const material = new THREE.MeshLambertMaterial();
  material.defines = { IMP_KINDS: meta.kinds.length, LOD_DITHER: '' };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = IMPOSTOR_VERTEX_PARS + shader.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${IMPOSTOR_VERTEX_MAIN}`);
    shader.fragmentShader = IMPOSTOR_FRAGMENT_PARS + shader.fragmentShader
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${LOD_DITHER}`)
      .replace('#include <color_fragment>', IMPOSTOR_SAMPLE)
      .replace('#include <lights_fragment_begin>', PROP_LIGHT.replace(LIVE_SHADOW_GLSL, IMPOSTOR_LIVE_SHADOW))
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', '');
  };
  material.customProgramCacheKey = () => 'kit prop impostor';
  material.userData.lod = own.uLod.value;
  material.userData.role = 'impostor';
  applyHaze(material);
  return material;
}

const IMPOSTOR_QUAD = new THREE.PlaneGeometry(2, 2); // x right, y up, in [-1, 1]

/**
 * The impostors of `props` (pines of the atlas) as one instanced quad mesh, with the instance
 * arrays props_view reorders (userData.arrays, as buildInstances) and `count` as the drawn number.
 */
export function buildImpostors(props, data, atlas, material) {
  const kindIndex = new Map(atlas.meta.kinds.map((k, i) => [k.kind, i]));
  const n = props.length;
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = IMPOSTOR_QUAD.index;
  geometry.setAttribute('position', IMPOSTOR_QUAD.getAttribute('position'));
  geometry.setAttribute('normal', IMPOSTOR_QUAD.getAttribute('normal'));
  const pos = new Float32Array(n * 4), rot = new Float32Array(n * 3), tint = new Float32Array(n * 3);
  const base = new Float32Array(n * 2), prop = new Float32Array(n * 4), ground = new Float32Array(n * 2);
  const mask = new Float32Array(n).fill(PART_MASK_ALL);
  _box.makeEmpty();
  props.forEach((p, i) => {
    const d = data.get(p.id), k = atlas.meta.kinds[kindIndex.get(p.kind)];
    pos.set([p.x, d.y ?? p.y, p.z, p.scale], i * 4);
    rot.set([Math.cos(p.rot), Math.sin(p.rot), kindIndex.get(p.kind)], i * 3);
    tint.set(p.tint, i * 3);
    base.set(d.base, i * 2);
    prop.set(d.prop, i * 4);
    ground.set(d.ground, i * 2);
    const r = k.radius * p.scale;
    _box.expandByPoint(_p.set(p.x - r, (d.y ?? p.y) - r, p.z - r)).expandByPoint(_p.set(p.x + r, (d.y ?? p.y) + k.height * p.scale + r, p.z + r));
  });
  const attrs = { aImpPos: [pos, 4], aImpRot: [rot, 3], aImpTint: [tint, 3], aBase: [base, 2], aProp: [prop, 4], aGround: [ground, 2], aPartMask: [mask, 1] };
  for (const [name, [array, size]] of Object.entries(attrs)) geometry.setAttribute(name, new THREE.InstancedBufferAttribute(array, size));
  geometry.instanceCount = n;
  geometry.boundingSphere = _box.getBoundingSphere(new THREE.Sphere());
  const mesh = new THREE.Mesh(geometry, material);
  // props_view's culling sets `count` as on an InstancedMesh
  Object.defineProperty(mesh, 'count', { get: () => geometry.instanceCount, set: (v) => { geometry.instanceCount = v; } });
  mesh.userData.arrays = Object.keys(attrs).map((a) => geometry.getAttribute(a)).map((attr) => [attr, attr.array.slice()]);
  mesh.matrixAutoUpdate = false;
  mesh.receiveShadow = true;
  mesh.castShadow = false; // the far models cast for it (the cached sun map; props_cull.js casterFar)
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
 * The soft contact blobs of `props` as an instanced mesh draped on the terrain. `opts.grid`
 * quads per side (default BLOB_GRID); `opts.fade` [start, end] metres from the camera, or
 * null for the haze's distance; `opts.split` () => metres: blobs further from the camera (up
 * to BLOB_COARSE_MAX_RADIUS) are drawn by a second mesh with BLOB_GRID_FAR quads per side
 * (geometry:screen: from where the buildings take their mid models, MID_EARLY of the screen
 * distance; no pixel moved by more than a few grey levels there, #357), or null for one mesh.
 *
 * Culling (F1 of the memory plan): update(camera) draws only the blobs in the view frustum
 * (and within the fade end, when `opts.fade` gives one), refilled whenever the camera has moved
 * a few metres, with the props' refill step and margin (props_cull.js). Before the first
 * update every blob is drawn; with `opts.cull` false, always (detail_view.js on the laptop
 * presets: culling its zero-strength blobs left a few pixels one level off). Returns
 * {mesh, meshes, hide(id, hidden), update(camera), count}.
 */
export function createBlobs(level, props, terrain, propData = null, opts = {}) {
  const list = [], owner = [], flat = [];
  for (const p of props) {
    const levelled = BLOBS.find(([prefix]) => p.kind.startsWith(prefix))?.[1].flat === true;
    for (const b of blobsFor(level, p, propData?.get(p.id))) {
      if (b[3] <= 0) continue;
      list.push(b);
      owner.push(p.id);
      flat.push(levelled);
    }
  }
  if (!terrain || list.length === 0) return { mesh: null, meshes: [], hide() {}, update() {} };
  const n = list.length;
  const master = new Float32Array(n * 4); // prop order; the drawn arrays are filled from it
  list.forEach((b, i) => master.set(b, i * 4));
  // Culling spheres: the blob drapes over the ground within its radius, so the sphere is wide
  // enough for a 45 degree slope across it, plus the drawn surface's offset from the height grid.
  const spheres = new Float32Array(n * 4);
  const fineOnly = Uint8Array.from(list, (b, i) => (b[2] > BLOB_COARSE_MAX_RADIUS && !flat[i] ? 1 : 0));
  let minY = Infinity;
  list.forEach((b, i) => {
    const y = sampleHeight(level, b[0], b[1]);
    minY = Math.min(minY, y);
    spheres.set([b[0], y, b[1], b[2] * 1.5 + 2], i * 4);
  });
  const u = terrain.uniforms;
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uHeight: u.uHeight, uHeightOffset: u.uHeightOffset, uGrid: u.uGrid, uGridSize: u.uGridSize,
      uPlace: u.uPlace, uRings: u.uRings, uStripRect: u.uStripRect, uStripStep: u.uStripStep, uStripN: u.uStripN,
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
  const onBeforeRender = () => {
    if (opts.fade) { material.uniforms.uBlobFade.value.set(opts.fade[0], opts.fade[1]); return; }
    // Out by the time the haze is full (stage.js), not before BLOB_FADE_START.
    const far = Math.max(hazeUniforms.uHazeFar.value, BLOB_FADE_START * 2);
    material.uniforms.uBlobFade.value.set(Math.max(far * 0.5, BLOB_FADE_START), far);
  };
  /** One instanced mesh of the blobs with `grid` quads per side; its aBlob holds the drawn blobs. */
  const makeMesh = (grid, name) => {
    const plane = new THREE.PlaneGeometry(2, 2, grid, grid);
    plane.rotateX(-Math.PI / 2);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setIndex(plane.getIndex());
    const data = new Float32Array(n * 4);
    const attr = new THREE.InstancedBufferAttribute(data, 4);
    geometry.setAttribute('aBlob', attr);
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.frustumCulled = false; // raised in the shader; culled per blob in update()
    mesh.renderOrder = 2; // after the decals
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    mesh.onBeforeRender = onBeforeRender;
    return { mesh, geometry, data, attr };
  };
  const fine = makeMesh(opts.grid ?? BLOB_GRID, 'contact blobs');
  const coarse = opts.split ? makeMesh(BLOB_GRID_FAR, 'contact blobs far') : null;
  const nearList = new Int32Array(n), farList = new Int32Array(n);
  const slot = Int32Array.from({ length: n }, (_, i) => i); // see selectBlobs
  /** Draws blobs idx[0..count) (blob numbers) with mesh `m`. */
  const fill = (m, idx, count) => {
    for (let s = 0; s < count; s++) {
      const i = idx[s] * 4, o = s * 4;
      m.data[o] = master[i]; m.data[o + 1] = master[i + 1]; m.data[o + 2] = master[i + 2]; m.data[o + 3] = master[i + 3];
    }
    m.geometry.instanceCount = count;
    m.mesh.visible = count > 0;
    m.attr.clearUpdateRanges();
    m.attr.addUpdateRange(0, count * 4); // only the drawn blobs are uploaded
    m.attr.needsUpdate = true;
  };
  fill(fine, slot, n); // every blob until the first update

  const frustum = new THREE.Frustum(), planes = new Float64Array(24), pm = new THREE.Matrix4();
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastProj = '', lastSplit = NaN;
  /** After a camera move of more than the refill step: draw only the blobs in view (selectBlobs). */
  function update(camera) {
    if (opts.cull === false) return;
    const c = camera.position;
    const height = Math.max(1, c.y - minY);
    const proj = `${camera.projectionMatrix.elements[0]},${camera.projectionMatrix.elements[5]}`;
    const split = coarse ? opts.split() : Infinity;
    if (proj === lastProj && split === lastSplit && last.distanceTo(c) <= refillStep(height)) return;
    lastProj = proj; lastSplit = split; last.copy(c);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    frustum.planes.forEach((pl, i) => { planes[i * 4] = pl.normal.x; planes[i * 4 + 1] = pl.normal.y; planes[i * 4 + 2] = pl.normal.z; planes[i * 4 + 3] = pl.constant; });
    const fadeEnd = opts.fade ? opts.fade[1] : Infinity;
    const [a, b] = selectBlobs(spheres, planes, c.x, c.y, c.z, refillMargin(height), fadeEnd, split, nearList, farList, slot, fineOnly);
    fill(fine, nearList, a);
    if (coarse) fill(coarse, farList, b);
  }

  const strength = list.map((b) => b[3]);
  function hide(id, hidden) {
    owner.forEach((o, i) => {
      if (o !== id) return;
      master[i * 4 + 3] = hidden ? 0 : strength[i];
      const s = slot[i];
      if (s === BLOB_NOT_DRAWN) return;
      const m = s >= 0 ? fine : coarse, k = s >= 0 ? s : -1 - s;
      m.data[k * 4 + 3] = master[i * 4 + 3];
      m.attr.needsUpdate = true;
    });
  }
  return { mesh: fine.mesh, meshes: coarse ? [fine.mesh, coarse.mesh] : [fine.mesh], hide, update, count: n };
}

// ---------------------------------------------------------------------------
// The view

/**
 * @param {object} level the Level (level.props; detail props are left to detail_view.js)
 * @param {{shadows?: string, water?: string, geometry?: string}} quality quality layers (quality.js); geometry
 *   sets the sector size (props_layout.js SECTOR_SIZES) and, with screen, the coarse blobs beyond the switch
 * @param {{terrain?: object, models?: Map, onChange?: () => void, staticCaster?: (mesh) => void, shadowPass?: () => number}} [opts]
 *   terrain: the terrain view (its grid uniforms, for the contact blobs); models: from
 *   loadKitModels (loaded here when left out); onChange: called when a prop's look changed
 *   (setHidden), so the stage draws the cached shadows again; staticCaster: stage.staticCaster;
 *   shadowPass: () => stage.shadowPass (which drawing of the sun's map is cached)
 * @returns {Promise<{group, models, setHidden(id, hidden): void, update(camera): void,
 *   setLodDistance(d): void, setScreenDistance(d): void, stats: object}>}
 */
export async function createPropsView(level, quality = {}, opts = {}) {
  const models = opts.models ?? await loadKitModels(level, { mid: quality.geometry === 'screen' });
  const shared = lightUniforms(level);
  const casters = CASTERS[quality.shadows] ?? CASTERS.high;
  const casterMargins = CASTER_MARGINS[quality.shadows] ?? CASTER_MARGINS.high; // far-model casters (props_cull.js)
  const modelFoam = quality.water === 'low'; // else the foam rings of water_view.js
  const screen = quality.geometry === 'screen';
  const smallKinds = quality.farProps === 'screen'; // #228: the bushes by size on screen, as the trees' mid switch
  const sectorSize = SECTOR_SIZES[quality.geometry] ?? SECTOR_SIZES.full;
  const depthMaterial = createPropDepthMaterial(), foliageDepth = createPropDepthMaterial(true);
  // trees:impostors (issue #87): the far trees hand over to impostors, one atlas per family the level has enough
  // trees of (the pines, the palms; atlasNamesFor); without its atlas a tree stays a model
  const atlases = quality.trees === 'impostors'
    ? (await Promise.all(atlasNamesFor(level.props.map((p) => p.kind)).map((name) => loadImpostorAtlas(name)))).filter(Boolean) : [];
  const impostorKind = (kind) => atlases.some((a) => a.meta.kinds.some((k) => k.kind === kind));
  // Levels of detail by role: near (to the far switch), nearS (a tree's near model with a mid
  // model: to the screen distance), mid, far, farT (a pine's far model up to its impostor),
  // impostor, always (a kind without a far model).
  const ROLE_SIDE = { near: 1, nearS: 1, mid: 2, far: -1, farT: 2, impostor: -1, always: 0, nearK: 1, farK: -1 }; // K: a small kind's own switch (isSmallFarKind)
  const materials = {};
  // `share` (nearS and mid only): the near-to-mid switch as a share of the screen distance (props_layout.js midShareOf)
  const keyOf = (family, role, share) => (share === 1 ? `${family}|${role}` : `${family}|${role}|${share}`);
  const material = (family, role, share = 1) => {
    const key = keyOf(family, role, share);
    const side = ROLE_SIDE[role];
    if (!materials[key]) {
      const band = role === 'nearS' || role === 'mid' ? MID_BAND : side ? LOD_BAND : 0;
      materials[key] = role === 'farT'
        ? createPropMaterial(shared, family, [LOD_DISTANCE, side, LOD_BAND], [1e9, IMPOSTOR_BAND], { impostorOut: true })
        : createPropMaterial(shared, family, [LOD_DISTANCE, side, band]);
      materials[key].userData.role = role;
      materials[key].userData.share = share;
    }
    return materials[key];
  };

  // propDiscard:band (#212): per model part and level of detail one mesh with the solid material (no discard) for the
  // instances fully inside the level, one with the dithering material for those inside a cross-fade band (and the refill
  // margin round it). `always`: one mesh with the dithering material, as before.
  const split = quality.propDiscard === 'band';
  const solidMaterials = {};
  const solidMaterial = (family, role, share = 1) => {
    const key = keyOf(family, role, share);
    if (!solidMaterials[key]) {
      const twin = material(family, role, share);
      const [d, side, z] = twin.userData.lod.toArray();
      solidMaterials[key] = createPropMaterial(shared, family, [d, side, z], role === 'farT' ? [1e9, IMPOSTOR_BAND] : undefined,
        { impostorOut: role === 'farT', solid: true, twin });
      solidMaterials[key].userData.role = role;
    }
    return solidMaterials[key];
  };
  // metres of the fade-in band at the start of a level of detail (its fade-out starts at the end: lodRange)
  const FADE_IN = { mid: MID_BAND, far: LOD_BAND, farT: LOD_BAND, farK: LOD_BAND };

  const group = new THREE.Group();
  group.name = 'props';
  const props = level.props.filter((p) => !isDetail(p));
  const data = new Map(props.map((p) => [p.id, instanceData(level, p, models.get(p.kind))]));
  const where = new Map(); // id -> [{batch, i}]: the prop is instance i of every mesh of batch
  const sectors = [];
  const stats = { meshes: 0, instances: 0, triangles: 0, drawn: 0, refills: 0 };
  const spheres = new Map(); // model -> its bounding sphere at scale 1

  for (const s of groupBySector(level, props, sectorSize)) {
    const sector = { ...s, minY: Infinity, maxY: -Infinity, batches: [], castFar: false, nearCasters: [], farCasters: [],
      cells: [], cellOf: new Map(), castersDirty: true, shadowFar: [] };
    // geometry:screen: the 128 m cells of the sector, each deciding near or far shadow casters
    const cellIndex = (x, z) => {
      const key = `${Math.floor((x - s.minX) / SECTOR_SIZE)},${Math.floor((z - s.minZ) / SECTOR_SIZE)}`;
      if (!sector.cellOf.has(key)) {
        const [cx, cz] = key.split(',').map(Number);
        const x0 = s.minX + cx * SECTOR_SIZE, z0 = s.minZ + cz * SECTOR_SIZE;
        sector.cellOf.set(key, sector.cells.length);
        sector.cells.push({ minX: x0, maxX: x0 + SECTOR_SIZE, minZ: z0, maxZ: z0 + SECTOR_SIZE, castFar: false, nearest: 0 });
      }
      return sector.cellOf.get(key);
    };
    const reach = { center: new THREE.Vector3(), radius: 0, spheres: [] };
    for (const [kind, list] of s.kinds) {
      for (const p of list) { sector.minY = Math.min(sector.minY, p.y); sector.maxY = Math.max(sector.maxY, p.y); }
      const near = models.get(kind);
      if (!near) continue;
      const far = hasFarModel(kind) ? models.get(`${kind}_far`) : null;
      const mid = screen && far && hasMidModel(kind) ? models.get(`${kind}_mid`) ?? null : null;
      const family = propFamily(kind);
      const casts = casters.some((c) => kind.startsWith(c));
      const n = list.length;
      // Per instance: foot (as the shader measures the LOD distance) and bounding sphere.
      const batch = { n, foot: new Float32Array(n * 3), sphere: new Float32Array(n * 4), dist: new Float32Array(n), inView: new Uint8Array(n), lods: [], pinned: new Uint8Array(n), pinnedCount: 0 };
      for (const m of [near, far, mid]) if (m && !spheres.has(m)) spheres.set(m, modelSphere(m));
      const ms = spheres.get(near), fs = far ? spheres.get(far) : ms, ds = mid ? spheres.get(mid) : ms;
      const r0 = Math.max(ms.radius, fs.radius, ds.radius);
      list.forEach((p, i) => {
        const d = data.get(p.id);
        batch.foot.set([d.base[0], d.prop[0], d.base[1]], i * 3);
        _v.copy(ms.center).applyMatrix4(propMatrix(p, d.y ?? p.y, _m, d.normal));
        batch.sphere.set([_v.x, _v.y, _v.z, r0 * p.scale], i * 4);
        reach.spheres.push(_v.x, _v.y, _v.z, r0 * p.scale);
      });
      // 128 m cells inside the sector: a refill skips the instances of a cell out of view.
      batch.cells = buildCells(batch.foot, batch.sphere, n, s.minX, s.minZ, SECTOR_SIZE);
      const small = smallKinds && far && isSmallFarKind(kind); // farProps:screen: the bushes switch where they are as small as on the laptop at 300 m
      const farRole = far && impostorKind(kind) ? 'farT' : small ? 'farK' : 'far';
      const vanish = smallKinds && !mid && isSmallVanishKind(kind); // farProps:screen: a loose stone is gone where it is that small (isSmallVanishKind)
      const lods = vanish ? [[near, 'nearK']] : mid ? [[near, 'nearS'], [mid, 'mid'], [far, farRole]] : far ? [[near, small ? 'nearK' : 'near'], [far, farRole]] : [[near, 'always']];
      for (const [model, role] of lods) {
        const side = ROLE_SIDE[role], share = role === 'nearS' || role === 'mid' ? midShareOf(kind) : 1;
        const lod = { role, side, share, meshes: [], order: Int32Array.from({ length: n }, (_, i) => i), slotOf: Int32Array.from({ length: n }, (_, i) => i), kept: n };
        for (const part of model.parts) {
          const foam = part.name === 'foam';
          if (foam && !modelFoam) continue;
          const mat = foam ? 'foam' : family;
          const dithers = split && side !== 0; // 'always' (a kind without a far model) has no cross-fade
          const mesh = buildInstances(part, list, data, dithers ? solidMaterial(mat, role, share) : material(mat, role, share), { foam });
          const isFar = role === 'far' || role === 'farT' || role === 'farK';
          mesh.name = `${kind}${isFar ? '_far' : role === 'mid' ? '_mid' : ''}/${part.name} ${s.key}`;
          // the near casters stand in for the mid model; geometry:screen casts from shadow-only copies (below)
          mesh.castShadow = casts && !foam && role !== 'mid' && !screen;
          if (mesh.castShadow) {
            mesh.customDepthMaterial = family === 'foliage' ? foliageDepth : depthMaterial;
            opts.staticCaster?.(mesh);
            // Far models cast only once the sector casts far (casterFar), near ones until then.
            if (isFar) { mesh.userData.shadowCount = 0; sector.farCasters.push(mesh); }
            else if (side > 0) sector.nearCasters.push(mesh); // farT (side 2) casts as a far model only
          }
          lod.meshes.push(mesh);
          group.add(mesh);
          stats.meshes++;
          stats.instances += n;
          if (dithers) {
            const dm = buildDitherMesh(mesh, material(mat, role, share));
            dm.name = `${mesh.name} dithered`;
            lod.dither ??= { meshes: [], idx: new Int32Array(n), slotOf: new Int32Array(n).fill(-1), count: 0 };
            lod.dither.meshes.push(dm);
            group.add(dm);
            stats.meshes++;
          }
          if (side === 0 || side === 1) stats.triangles += n * (part.geometry.index ? part.geometry.index.count : part.geometry.getAttribute('position').count) / 3;
        }
        if (lod.meshes.length) batch.lods.push(lod);
      }
      // geometry:screen: shadow-only copies, [mid (or near) model, far model]; their instances
      // reordered whenever a cell switches (castCells), the casting ones first (shadowCount).
      batch.casterSets = [];
      if (screen && casts) {
        batch.cellOfInstance = Int32Array.from(list, (p) => cellIndex(p.x, p.z));
        const sets = far ? [[mid ?? near, false], [far, true]] : [[mid ?? near, false]];
        for (const [model, isFar] of sets) {
          const set = { isFar, meshes: [], order: Int32Array.from({ length: n }, (_, i) => i), slotOf: Int32Array.from({ length: n }, (_, i) => i) };
          for (const part of model.parts) {
            if (part.name === 'foam') continue;
            const mesh = buildInstances(part, list, data, material(family, isFar ? 'far' : 'near'));
            mesh.name = `${kind}${isFar ? '_far' : mid ? '_mid' : ''}/${part.name} ${s.key} shadow`;
            mesh.count = 0; // shadow pass only (stage.staticCaster)
            mesh.userData.shadowCount = isFar ? 0 : n;
            mesh.castShadow = true;
            mesh.receiveShadow = false;
            mesh.customDepthMaterial = family === 'foliage' ? foliageDepth : depthMaterial;
            opts.staticCaster?.(mesh);
            group.add(mesh);
            set.meshes.push(mesh);
            if (isFar) sector.shadowFar.push(mesh);
          }
          if (set.meshes.length) batch.casterSets.push(set);
        }
      }
      list.forEach((p, i) => {
        if (!where.has(p.id)) where.set(p.id, []);
        where.get(p.id).push({ batch, i });
      });
      sector.batches.push(batch);
    }
    // The sector's reach: a sphere around all its instance spheres (quick frustum test).
    const sp = reach.spheres;
    reach.center.set((s.minX + s.maxX) / 2, (sector.minY + sector.maxY) / 2, (s.minZ + s.maxZ) / 2);
    for (let i = 0; i < sp.length; i += 4) {
      reach.radius = Math.max(reach.radius, Math.hypot(sp[i] - reach.center.x, sp[i + 1] - reach.center.y, sp[i + 2] - reach.center.z) + sp[i + 3]);
    }
    sector.reach = [reach.center.x, reach.center.y, reach.center.z, reach.radius];
    sectors.push(sector);
  }

  // Impostors: per atlas and 512 m sector one quad mesh for every kind of that atlas (whatever the
  // geometry level: the instances are culled one by one, the sector only sets the draw calls),
  // as a sector of its own with one batch and one level of detail, so the culling, setHidden and
  // the falls treat them as any other level of detail.
  for (const atlas of atlases) {
    const impMaterial = createImpostorMaterial(shared, atlas);
    materials[`foliage|impostor|${atlas.name}`] = impMaterial;
    const pines = props.filter((p) => atlas.meta.kinds.some((k) => k.kind === p.kind) && models.get(p.kind) && models.get(`${p.kind}_far`));
    const frames = new Map(atlas.meta.kinds.map((k) => [k.kind, k]));
    for (const s of groupBySector(level, pines, SECTOR_SIZES.screen)) {
      const list = [...s.kinds.values()].flat();
      const n = list.length;
      const batch = { n, foot: new Float32Array(n * 3), sphere: new Float32Array(n * 4), dist: new Float32Array(n), inView: new Uint8Array(n), lods: [], pinned: new Uint8Array(n), pinnedCount: 0, casterSets: [] };
      let minY = Infinity, maxY = -Infinity;
      const reachSpheres = [];
      list.forEach((p, i) => {
        const d = data.get(p.id), k = frames.get(p.kind), y = d.y ?? p.y;
        batch.foot.set([d.base[0], d.prop[0], d.base[1]], i * 3);
        _v.set(k.centre[0], k.centre[1], k.centre[2]).applyAxisAngle(_y, p.rot).multiplyScalar(p.scale).add(_p.set(p.x, y, p.z));
        batch.sphere.set([_v.x, _v.y, _v.z, k.radius * p.scale], i * 4);
        reachSpheres.push(_v.x, _v.y, _v.z, k.radius * p.scale);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      });
      batch.cells = buildCells(batch.foot, batch.sphere, n, s.minX, s.minZ, SECTOR_SIZE);
      const mesh = buildImpostors(list, data, atlas, impMaterial);
      mesh.name = `${atlas.name} impostors ${s.key}`;
      group.add(mesh);
      stats.meshes++;
      stats.instances += n;
      batch.lods.push({ role: 'impostor', side: -1, meshes: [mesh], order: Int32Array.from({ length: n }, (_, i) => i), slotOf: Int32Array.from({ length: n }, (_, i) => i), kept: n });
      list.forEach((p, i) => {
        if (!where.has(p.id)) where.set(p.id, []);
        where.get(p.id).push({ batch, i });
      });
      const centre = [(s.minX + s.maxX) / 2, (minY + maxY) / 2, (s.minZ + s.maxZ) / 2];
      let radius = 0;
      for (let i = 0; i < reachSpheres.length; i += 4) {
        radius = Math.max(radius, Math.hypot(reachSpheres[i] - centre[0], reachSpheres[i + 1] - centre[1], reachSpheres[i + 2] - centre[2]) + reachSpheres[i + 3]);
      }
      sectors.push({ ...s, minY, maxY, batches: [batch], castFar: false, nearCasters: [], farCasters: [], cells: [], cellOf: new Map(),
        castersDirty: false, shadowFar: [], reach: [...centre, radius], impostors: true });
    }
  }

  // geometry:screen: the small blobs get the coarse grid from where the buildings take their mid models (createBlobs).
  let screenDistance = Infinity; // props_layout.js screenDistanceFor; main.js sets it
  const blobs = createBlobs(level, props, opts.terrain, data, screen ? { split: () => screenDistance * MID_EARLY } : {});
  for (const m of blobs.meshes) group.add(m);
  const rockFoam = modelFoam ? { mesh: null, hide() {} } : createRockFoam(props);
  if (rockFoam.mesh) group.add(rockFoam.mesh);

  let lodDistance = LOD_DISTANCE;
  let impostorDistance = Infinity; // impostor_layout.js impostorDistanceFor; main.js sets it
  let listsDirty = true;
  const midSwitch = (share) => Math.min(screenDistance * share, lodDistance); // near to mid (geometry:screen), by kind (midShareOf)
  const smallSwitch = () => Math.min(screenDistance, lodDistance); // a small kind's near to far (farProps:screen, #228)
  const impSwitch = () => Math.max(impostorDistance, lodDistance + LOD_BAND); // far to impostor, never before the far models are in
  /** [from, to, band beyond to] metres of a level of detail (props_cull.js lodKeepRange). */
  const lodRange = (role, share) => {
    if (role === 'near') return [-Infinity, lodDistance, LOD_BAND];
    if (role === 'nearS') return [-Infinity, midSwitch(share), MID_BAND];
    if (role === 'mid') return [midSwitch(share), lodDistance, LOD_BAND];
    if (role === 'far') return [lodDistance, Infinity, LOD_BAND];
    if (role === 'nearK') return [-Infinity, smallSwitch(), LOD_BAND];
    if (role === 'farK') return [smallSwitch(), Infinity, LOD_BAND];
    if (role === 'farT') return [lodDistance, impSwitch(), IMPOSTOR_BAND];
    if (role === 'impostor') return [impSwitch(), Infinity, IMPOSTOR_BAND];
    return [-Infinity, Infinity, LOD_BAND];
  };
  /** The switch distances into the materials, and the lists made again. */
  const applyLod = () => {
    for (const m of Object.values(materials)) {
      const role = m.userData.role;
      if (role === 'always') continue;
      const imp = Math.min(1e9, impSwitch()); // a uniform, not Infinity
      m.userData.lod.x = role === 'nearS' || role === 'mid' ? midSwitch(m.userData.share) : role === 'impostor' ? imp : role === 'nearK' || role === 'farK' ? Math.min(1e9, smallSwitch()) : Math.min(1e9, lodDistance);
      if (m.userData.lodOut) m.userData.lodOut.x = role === 'farT' ? imp : lodDistance;
    }
    listsDirty = true;
  };
  const setLod = (d) => { lodDistance = d; applyLod(); };

  /** Hides (or shows again) every part of prop `id`, its shadow, its contact blob and its foam. */
  function setHidden(id, hidden) {
    setPartMask(id, hidden ? 0 : PART_MASK_ALL);
    blobs.hide(id, hidden);
    rockFoam.hide(id, hidden);
    opts.onChange?.();
  }

  /**
   * The parts of prop `id` drawn (bit `_part` of `mask`; PART_MASK_ALL every part, 0 none), in every
   * level of detail and shadow caster. An impostor shows only a whole tree: a tree with some parts
   * left (broken, #81) is drawn as its far model however far away (FAR_IMPOSTOR_KEEP, pinned).
   * The contact blob and the foam are setHidden's.
   */
  function setPartMask(id, mask) {
    const at = where.get(id);
    if (!at) return;
    const v = mask;
    const pin = mask !== 0 && mask !== PART_MASK_ALL ? 1 : 0;
    for (const { batch, i } of at) {
      if (batch.pinned[i] !== pin) { batch.pinnedCount += pin ? 1 : -1; batch.pinned[i] = pin; listsDirty = true; }
      for (const lod of [...batch.lods, ...batch.casterSets]) {
        for (const mesh of lod.meshes) {
          const a = mesh.geometry.getAttribute('aPartMask');
          mesh.userData.arrays.find(([attr]) => attr === a)[1][i] = v; // prop order
          a.array[lod.slotOf[i]] = v; // drawn order
          a.clearUpdateRanges(); // the whole array, not just a range a refill asked for
          a.needsUpdate = true;
        }
      }
      for (const lod of batch.lods) { // the dithered twins hold a copy of some instances (their master arrays are the meshes' above)
        const slot = lod.dither ? lod.dither.slotOf[i] : -1;
        if (slot < 0) continue;
        for (const mesh of lod.dither.meshes) {
          const a = mesh.geometry.getAttribute('aPartMask');
          a.array[slot] = v;
          a.clearUpdateRanges();
          a.needsUpdate = true;
        }
      }
    }
  }

  // Felled pines (issue #33; tree_fall.js): the instance is hidden (setHidden: its parts, shadow, blob) once its fall
  // begins and a mesh of its own near model is drawn instead, turned about its foot along the fall direction. While it
  // falls it is a mover (opts.addMover: the movers' small shadow map follows it); once it has settled it becomes a
  // static caster (the cached sun map is drawn again) and costs nothing per frame. The meshes are kept per prop id
  // (a new match reuses them) and their matrices written in place: no allocation per frame.
  const falls = new Map(); // id -> {p, t, dx, dz, state: 'wait' | 'fall' | 'rest', meshes, pivot, lift, rest, removeMover}
  const moving = new Set(); // the falls not at rest yet: the only ones setFalls looks at every frame
  let settleFrames = 0; // frames still to draw after a fall came to rest (the cached sun map takes it on the next one)
  const fallMeshes = new Map(); // id -> {meshes, base: [Matrix4 per mesh], height, halfWidth}
  let fallList = null, fallCount = 0;
  const _fq = new THREE.Quaternion(), _fa = new THREE.Vector3(), _fm = new THREE.Matrix4(), _ft = new THREE.Matrix4();

  /** The fall meshes of prop `p` (near model, a material of its own that lights it as if it stood, the foot band off), made once. */
  function fallMeshesOf(p) {
    let f = fallMeshes.get(p.id);
    if (f) return f;
    const model = models.get(p.kind);
    if (!model) return null;
    const d = data.get(p.id), family = propFamily(p.kind), size = modelSize(model);
    const mat = createPropMaterial(shared, family, [LOD_DISTANCE, 0, 0], undefined, { felled: true });
    f = { meshes: [], base: [], height: size.height * p.scale, halfWidth: size.halfWidth * p.scale, group: new THREE.Group(), untilt: mat.userData.untilt };
    f.group.name = `felled ${p.id}`;
    for (const part of model.parts) {
      if (part.name === 'foam') continue;
      const mesh = buildInstances(part, [p], data, mat);
      mesh.name = `${p.kind}/${part.name} felled ${p.id}`;
      mesh.geometry.getAttribute('aGround').array.fill(0); // lying, the whole tree is "near the ground": no darker foot band
      mesh.castShadow = casters.some((c) => p.kind.startsWith(c));
      mesh.customDepthMaterial = family === 'foliage' ? foliageDepth : depthMaterial;
      mesh.frustumCulled = false; // a single instance; its upright bounding sphere would not hold the lying tree
      f.base.push(propMatrix(p, d.y ?? p.y, new THREE.Matrix4(), d.normal).multiply(part.matrix));
      f.meshes.push(mesh);
      f.group.add(mesh);
    }
    fallMeshes.set(p.id, f);
    return f;
  }

  /** Writes the pose of fall `f` at angle `a` into its meshes. */
  function poseFall(f, a) {
    const k = f.rest > 0 ? Math.min(1, a / f.rest) : 1;
    _fa.set(f.dz, 0, -f.dx); // up x (dx, 0, dz): turning up about it by +a tips the top along (dx, dz)
    _fq.setFromAxisAngle(_fa, a);
    f.meshes.untilt.setFromMatrix4(_fm.makeRotationFromQuaternion(_fq)).transpose(); // its normals' up share stays up (FELLED_NORMAL)
    // about the foot: T(pivot + lift) R T(-pivot)
    _ft.makeTranslation(f.pivot.x, f.pivot.y + f.lift * k, f.pivot.z).multiply(_fm.makeRotationFromQuaternion(_fq));
    _ft.multiply(_fm.makeTranslation(-f.pivot.x, -f.pivot.y, -f.pivot.z));
    const { base, meshes } = f.meshes;
    for (let i = 0; i < meshes.length; i++) {
      meshes[i].instanceMatrix.array.set(_fm.multiplyMatrices(_ft, base[i]).elements);
      meshes[i].instanceMatrix.needsUpdate = true;
      meshes[i].computeBoundingBox(); // in place (its Box3 is reused): the movers' shadow map fits round it (stage.updateMovers)
    }
  }

  /**
   * The felled pines `list` ([{id, t, dx, dz}]: sim/trees.js match.felled, or online_view's) at match time `now`.
   * A pine leaves the list only with a new match: it stands again. Returns true while one is still falling.
   */
  function setFalls(list, now) {
    list ??= [];
    if (list !== fallList || list.length !== fallCount) { // the sandbox's match.felled grows in place
      fallList = list; fallCount = list.length;
      const ids = new Set(list.map((e) => e.id));
      for (const [id, f] of falls) {
        if (ids.has(id)) continue;
        group.remove(f.meshes.group);
        f.removeMover?.();
        moving.delete(f);
        if (f.state !== 'wait') { setHidden(id, false); for (const m of f.meshes.meshes) opts.dropCaster?.(m); }
        falls.delete(id);
      }
      for (const e of list) {
        if (falls.has(e.id)) continue;
        const p = props.find((q) => q.id === e.id);
        const meshes = p && fallMeshesOf(p);
        if (!meshes) continue;
        const d = data.get(p.id), len = Math.hypot(e.dx, e.dz) || 1;
        const f = { p, t: e.t, dx: e.dx / len, dz: e.dz / len, state: 'wait', meshes, removeMover: null };
        f.pivot = { x: p.x, y: d.y ?? p.y, z: p.z };
        f.lift = Math.max(0, d.prop[0] - f.pivot.y) + (p.radius ?? 0) * 0.5;
        f.rest = restAngle((x, z) => sampleHeight(level, x, z), p.x, p.z, f.pivot.y + f.lift, meshes.height, meshes.halfWidth, f.dx, f.dz);
        // Its light as it lies: the bake where the crown comes to rest (the foot's sun-clear height would leave a lying
        // tree, all of it low, in the foot's shade), measured from the foot's ground as before.
        const reach = meshes.height * CROWN_AT * Math.sin(f.rest), b = bakeAt(level, p.x + f.dx * reach, p.z + f.dz * reach);
        for (const m of meshes.meshes) {
          const a = m.geometry.getAttribute('aProp');
          a.array[1] = b.clear; a.array[2] = b.sun; a.array[3] = b.sky;
          a.needsUpdate = true;
        }
        falls.set(e.id, f);
        moving.add(f);
      }
    }
    if (settleFrames > 0) settleFrames--;
    let falling = false;
    const time = RULES.trees.fallTime;
    for (const f of moving) {
      const u = (now - f.t) / time;
      if (f.state === 'wait') {
        if (u < 0) { falling = true; continue; } // a chain's next pine: still standing
        setHidden(f.p.id, true);
        group.add(f.meshes.group);
        f.removeMover = opts.addMover?.(f.meshes.group) ?? null;
        f.state = 'fall';
      }
      poseFall(f, fallAngle(u, f.rest));
      if (fallSettled(u)) {
        f.state = 'rest';
        moving.delete(f);
        settleFrames = 2; // this frame and the next: the loop stays awake until the sun map has the lying tree
        f.removeMover?.(); f.removeMover = null;
        for (const m of f.meshes.meshes) if (m.castShadow) opts.staticCaster?.(m);
        opts.onChange?.(); // the cached sun map takes the lying tree
      } else falling = true;
    }
    return falling || settleFrames > 0;
  }

  /** Reorders every mesh of `lod` to its new order (slot -> instance) from the prop-order arrays. */
  function applyOrder(lod, order, n) {
    for (const mesh of lod.meshes) {
      for (const [attr, master] of mesh.userData.arrays) {
        const k = attr.itemSize, a = attr.array;
        for (let s = 0; s < n; s++) {
          const src = order[s] * k, dst = s * k;
          for (let j = 0; j < k; j++) a[dst + j] = master[src + j];
        }
        attr.clearUpdateRanges();
        attr.needsUpdate = true;
      }
    }
  }

  /** Writes slots changed[0..c) of every mesh of `lod` from the prop-order arrays; uploads their span. */
  function applySlots(lod, changed, c) {
    let lo = Infinity, hi = -1;
    for (let q = 0; q < c; q++) { lo = Math.min(lo, changed[q]); hi = Math.max(hi, changed[q]); }
    for (const mesh of lod.meshes) {
      for (const [attr, master] of mesh.userData.arrays) {
        const k = attr.itemSize, a = attr.array;
        for (let q = 0; q < c; q++) {
          const s = changed[q], src = lod.order[s] * k, dst = s * k;
          for (let j = 0; j < k; j++) a[dst + j] = master[src + j];
        }
        attr.addUpdateRange(lo * k, (hi - lo + 1) * k);
        attr.needsUpdate = true;
      }
    }
  }

  const frustum = new THREE.Frustum(), planes = new Float64Array(24), _pm = new THREE.Matrix4();
  const last = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastProj = '';
  let scratchOrder = new Int32Array(0), scratchSlot = new Int32Array(0), scratchKeep = new Uint8Array(0);
  // refill's keep predicates, made once; they read the current batch and LOD range from these
  let keepB = null, keepFrom = 0, keepTo = 0, keepBand = 0, keepMargin = 0, keepFadeIn = 0;
  // fully inside the level (lodSolid): drawn without discard; inView is part of it, the rest of kept is the dithered twin's
  const solidInRange = (i) => keepB.inView[i] === 1 && lodSolid(keepB.dist[i], keepFrom, keepFadeIn, keepTo, keepMargin);
  let scratchDither = new Int32Array(0);
  const keptInRange = (i) => keepB.inView[i] === 1 && lodKeepRange(keepB.dist[i], keepFrom, keepTo, keepBand, keepMargin);
  // a broken pine (pinned) stays its far model beyond the impostor switch
  const keptPinned = (i) => keptInRange(i) || (keepB.inView[i] === 1 && keepB.pinned[i] === 1 && keepB.dist[i] >= keepFrom - keepMargin);

  /**
   * The dithered twin of a level of detail: the instances `kept` (in LOD range and in view) that are not solid, in index order,
   * copied from the master arrays into the twin's meshes, whose count is their number. Writes only when the list changed
   * (and then only its slots). n = 0 (the sector is out of range): draws none and keeps the list. Returns the count.
   */
  function fillDither(dith, n, kept) {
    if (n === 0) {
      for (const mesh of dith.meshes) { mesh.count = 0; mesh.visible = false; }
      return 0;
    }
    if (scratchDither.length < n) scratchDither = new Int32Array(n);
    let c = 0;
    for (let i = 0; i < n; i++) if (kept(i) && !solidInRange(i)) scratchDither[c++] = i;
    let same = c === dith.count;
    for (let j = 0; same && j < c; j++) same = scratchDither[j] === dith.idx[j];
    if (!same) {
      for (let j = 0; j < dith.count; j++) dith.slotOf[dith.idx[j]] = -1;
      for (let j = 0; j < c; j++) { dith.idx[j] = scratchDither[j]; dith.slotOf[scratchDither[j]] = j; }
      dith.count = c;
      if (c > 0) {
        for (const mesh of dith.meshes) {
          for (const [attr, master] of mesh.userData.arrays) {
            const k = attr.itemSize, a = attr.array;
            for (let j = 0; j < c; j++) {
              const src = dith.idx[j] * k, dst = j * k;
              for (let q = 0; q < k; q++) a[dst + q] = master[src + q];
            }
            attr.clearUpdateRanges();
            attr.addUpdateRange(0, c * k);
            attr.needsUpdate = true;
          }
        }
      }
    }
    for (const mesh of dith.meshes) { mesh.count = c; mesh.visible = c > 0; }
    return c;
  }

  /** Makes every mesh draw just its instances in LOD range and in view (props_cull.js). */
  function refill(camera, margin) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    frustum.planes.forEach((pl, i) => { planes[i * 4] = pl.normal.x; planes[i * 4 + 1] = pl.normal.y; planes[i * 4 + 2] = pl.normal.z; planes[i * 4 + 3] = pl.constant; });
    const c = camera.position;
    let drawn = 0;
    for (const s of sectors) {
      const r = s.reach;
      const seen = sphereInFrustum(planes, r[0], r[1], r[2], r[3], margin);
      for (const b of s.batches) {
        const n = b.n;
        if (scratchOrder.length < n) { scratchOrder = new Int32Array(n); scratchSlot = new Int32Array(n); scratchKeep = new Uint8Array(n); }
        if (seen) {
          const cl = b.cells, cs = cl.spheres;
          for (let ci = 0; ci < cl.count; ci++) {
            const cellSeen = sphereInFrustum(planes, cs[ci * 4], cs[ci * 4 + 1], cs[ci * 4 + 2], cs[ci * 4 + 3], margin);
            for (let q = cl.start[ci]; q < cl.start[ci + 1]; q++) {
              const i = cl.idx[q];
              if (!cellSeen) { b.inView[i] = 0; continue; } // dist is read only for instances in view
              b.dist[i] = Math.hypot(b.foot[i * 3] - c.x, b.foot[i * 3 + 1] - c.y, b.foot[i * 3 + 2] - c.z);
              b.inView[i] = sphereInFrustum(planes, b.sphere[i * 4], b.sphere[i * 4 + 1], b.sphere[i * 4 + 2], b.sphere[i * 4 + 3], margin) ? 1 : 0;
            }
          }
        }
        for (const lod of b.lods) {
          const [from, to, band] = lodRange(lod.role, lod.share);
          // a broken pine (pinned) stays its far model beyond the impostor switch
          const pins = lod.role === 'farT' && b.pinnedCount > 0;
          const out = !seen || (lodRangeOut(from, to, band, margin, s.nearest, s.furthest) && !(pins && s.furthest >= from - margin));
          keepB = b; keepFrom = from; keepTo = to; keepBand = band; keepMargin = margin; keepFadeIn = FADE_IN[lod.role] ?? 0;
          const dith = lod.dither; // propDiscard:band: the list drawn from `meshes` is the solid part of the kept instances
          const kept = dith ? solidInRange : pins ? keptPinned : keptInRange;
          let count = 0;
          if (!out && (screen || s.impostors)) {
            // geometry:screen and the impostors: swap only what changed (512 m sectors hold many instances)
            for (let i = 0; i < n; i++) scratchKeep[i] = kept(i) ? 1 : 0;
            const [k, changes] = reorderInPlace(n, scratchKeep, lod.order, lod.slotOf, scratchOrder);
            count = lod.kept = k;
            if (changes > 0) applySlots(lod, scratchOrder, changes);
          } else if (!out) {
            count = partition(n, kept, scratchOrder, scratchSlot);
            let same = count === lod.kept;
            for (let j = 0; same && j < count; j++) same = scratchOrder[j] === lod.order[j];
            if (!same) {
              lod.order.set(scratchOrder.subarray(0, n));
              lod.slotOf.set(scratchSlot.subarray(0, n));
              lod.kept = count;
              applyOrder(lod, lod.order, n);
            }
          }
          for (const mesh of lod.meshes) {
            mesh.count = count;
            if (!mesh.castShadow) mesh.visible = count > 0; // casters: stage.staticCaster decides
          }
          if (lod.meshes.length) drawn += count;
          if (dith) drawn += fillDither(dith, out ? 0 : n, pins ? keptPinned : keptInRange);
        }
      }
    }
    stats.drawn = drawn;
    stats.refills++;
  }

  /** Per frame: which sectors cast with which models, and (after a camera move) the drawn instance lists. */
  function update(camera) {
    const c = camera.position;
    shared.uViewPos.value.copy(c);
    for (const s of sectors) {
      const dx = Math.max(s.minX - c.x, 0, c.x - s.maxX), dz = Math.max(s.minZ - c.z, 0, c.z - s.maxZ);
      const dy = Math.max(s.minY - c.y, 0, c.y - s.maxY);
      s.nearest = Math.hypot(dx, dy, dz);
      const fx = Math.max(Math.abs(c.x - s.minX), Math.abs(c.x - s.maxX));
      const fz = Math.max(Math.abs(c.z - s.minZ), Math.abs(c.z - s.maxZ));
      const fy = Math.max(Math.abs(c.y - s.minY), Math.abs(c.y - s.maxY));
      s.furthest = Math.hypot(fx, fy, fz);
    }
    // Shadow casters: a switch back to near models draws the cached map again if it holds
    // the sector's far-model shadows (without opts.shadowPass, to be safe, always); then
    // every sector close to switching back does so in the same redraw (eager).
    const switchCasters = (eager) => {
      let redraw = false;
      for (const s of sectors) {
        if (s.farCasters.length === 0) continue;
        const far = casterFar(s.castFar, s.nearest, lodDistance, LOD_BAND, eager, casterMargins);
        if (far === s.castFar) continue;
        if (!far && (!opts.shadowPass || s.farCasters.some((m) => m.userData.shadowPass === opts.shadowPass()))) redraw = true;
        s.castFar = far;
        for (const m of s.nearCasters) m.userData.shadowCount = far ? 0 : m.userData.props.length;
        for (const m of s.farCasters) m.userData.shadowCount = far ? m.userData.props.length : 0;
      }
      return redraw;
    };
    if (switchCasters(false)) {
      switchCasters(true);
      opts.onChange?.();
    }
    if (screen && castCells(c)) opts.onChange?.();
    const height = Math.max(1, c.y - minPropY);
    const proj = `${camera.projectionMatrix.elements[0]},${camera.projectionMatrix.elements[5]}`;
    if (listsDirty || proj !== lastProj || last.distanceTo(c) > refillStep(height)) {
      listsDirty = false;
      lastProj = proj;
      last.copy(c);
      refill(camera, refillMargin(height));
    }
    blobs.update(camera);
  }
  let minPropY = Infinity;
  for (const s of sectors) minPropY = Math.min(minPropY, s.minY);

  /**
   * geometry:screen: which 128 m cells cast from their far models (casterFar, as a 128 m sector
   * on the laptop), and the shadow-only copies reordered for the sectors whose cells switched.
   * Returns true when the cached map must be drawn again (a cell back to its finer casters
   * while the map holds its sector's far-model shadows); then every cell close to switching
   * back does so in the same redraw (eager), as switchCasters does for the sectors.
   */
  function castCells(c) {
    for (const s of sectors) {
      const dy = Math.max(s.minY - c.y, 0, c.y - s.maxY);
      for (const cell of s.cells) {
        const dx = Math.max(cell.minX - c.x, 0, c.x - cell.maxX), dz = Math.max(cell.minZ - c.z, 0, c.z - cell.maxZ);
        cell.nearest = Math.hypot(dx, dy, dz);
      }
    }
    const pass = (eager) => {
      let redraw = false;
      for (const s of sectors) {
        for (const cell of s.cells) {
          const far = casterFar(cell.castFar, cell.nearest, lodDistance, LOD_BAND, eager, casterMargins);
          if (far === cell.castFar) continue;
          if (!far && (!opts.shadowPass || s.shadowFar.some((m) => m.userData.shadowPass === opts.shadowPass()))) redraw = true;
          cell.castFar = far;
          s.castersDirty = true;
        }
      }
      return redraw;
    };
    const redraw = pass(false);
    if (redraw) pass(true);
    for (const s of sectors) {
      if (!s.castersDirty) continue;
      s.castersDirty = false;
      for (const b of s.batches) {
        for (const set of b.casterSets) {
          const keep = (i) => s.cells[b.cellOfInstance[i]].castFar === set.isFar;
          const k = partition(b.n, keep, set.order, set.slotOf);
          applyOrder(set, set.order, b.n);
          for (const m of set.meshes) m.userData.shadowCount = k;
        }
      }
    }
    return redraw;
  }

  return {
    group, models, setHidden, update, stats, setFalls,
    /** True while a felled pine is still falling (or waiting to: a chain). */
    get falling() { return moving.size > 0 || settleFrames > 0; }, // also a frame or two after a fall settled (setFalls)
    /** Debug: the LOD switch distance (Infinity: near models only, 0: far models only). */
    setLodDistance: setLod,
    get lodDistance() { return lodDistance; },
    /** geometry:screen: where a prop is as small as on the laptop at LOD_DISTANCE (props_layout.js screenDistanceFor; midShareOf: the kinds that take their mid model sooner). */
    setScreenDistance(d) { screenDistance = d; applyLod(); },
    /** Whether the bushes have their own near-to-far switch (farProps:screen), for the tests. */
    get smallKinds() { return smallKinds; },
    /** prewarm.js (#117): a felled pine's meshes (made at the first fall otherwise), out of the scene; null without trees. */
    prewarmRoot() {
      const p = props.find((q) => isTreeKind(q.kind) && models.get(q.kind));
      return p ? fallMeshesOf(p)?.group ?? null : null;
    },
    get screenDistance() { return screenDistance; },
    /** trees:impostors: where far pines become impostors (impostor_layout.js impostorDistanceFor; Infinity: none). */
    setImpostorDistance(d) { impostorDistance = d; applyLod(); },
    get impostorDistance() { return atlases.length ? impSwitch() : Infinity; },
    /** Parts of a prop drawn (bit per `_part`); a pine with some parts left stays a model (see setPartMask). */
    setPartMask(id, mask) { setPartMask(id, mask); opts.onChange?.(); },
    impostors: atlases.length > 0,
    blobCount: blobs.count ?? 0,
  };
}
