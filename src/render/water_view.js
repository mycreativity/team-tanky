// The sea and the coast (Task 13; targets S1 to S5, K5, L4; research section 6).
//
// water:high, a flat surface at y = 0 that follows the camera, in two passes of the same
// shader: where the water is opaque (deeper than about 3.7 m) it is drawn first, before the
// ground, so the ground under it fails the depth test and is never shaded; the rest is blended
// after the ground, the decals and the contact blobs. Per pixel, from the level's own maps (no
// depth pass):
//  - depth = -height (the level's height grid, 0.5 m); outside the level the sea is deep (on a
//    level with a `field`, closed in by slopes, there is none there: SEA_FIELD);
//  - colour: shallow #5f9a9a to deep #3f6f8f by depth, the boundary between them wobbled
//    by a large noise so it is not a contour line (S3);
//  - translucency: the water is see-through at the waterline and opaque from about 3 m deep,
//    so the painted seabed (sand_wet in the level paint) shows through in the first metres
//    and there is no hard edge between land and sea: the water's alpha is 0 exactly where
//    the ground leaves it (S1, S3);
//  - waves: a tiling normal map made at load (sea_maps.js makeWaveNormals: long, nearly
//    horizontal crests), two scales drifting slowly; the normals shade the colour a little
//    and the crests catch light streaks, more towards the top of the screen (S4);
//  - foam (procedural, not the atlas strips: those would need geometry laid along the coast
//    and redone for every coast; the shore distance map gives the bands for free): broken
//    bands parallel to the shore from shore.png (smoothed at load, sea_maps.js smoothShore),
//    BAND_SPACING apart out to BAND_REACH metres, moving towards the shore at BAND_SPEED,
//    thinner and more broken further out; their distance is warped by a noise so they are
//    not contour lines, and the breakup noise is keyed to each band, so the gaps travel with
//    their crest. A wash hugs the waterline itself, from the exact depth (S2). Only on the
//    open sea: the shore map counts inland water (streams, a gorge's stream) as land, and
//    water on the land side of the map is drawn calm, without foam or wave streaks;
//  - sparkle: thresholded glints on the wave crests, in a broad envelope towards the sun
//    (upper right) that grows with distance into the haze, where applyHaze washes it out
//    (S5, L4). The sun's mirror highlight lies outside the default view, so a plain
//    specular would never show.
// The surface takes the stage's haze (applyHaze) like everything else.
//
// Foam around coast rocks belongs to the rocks (K5): createRockFoam builds one soft,
// broken, slowly breathing foam ring per coast rock around the union of its collider
// circles, at the water surface; props_view.js hides it with the rock.
//
// water:low, the flat placeholder: one colour (SEA_COLOR) with haze, opaque, and the coast
// rocks keep the foam rings of their models.
//
// Animation: update(time) moves the bands, waves and glints. The page draws on demand;
// wantsFrames(camera) tells it whether sea is on screen (sea_maps.js rectHasSea), and the
// page then keeps drawing at most ANIM_FPS frames a second while idle (main.js).
//
// Textures are made from the Level's arrays and remade by rebuildTextures() after a lost
// WebGL context.

import * as THREE from 'three';
import { applyHaze, SEA_COLOR } from './stage.js';
import { halfFloatBits } from './terrain_grid.js';
import { buildSeaBlocks, inlandWaterRects, makeWaveNormals, rectHasSea, smoothShore, WAVE_SIZE } from './sea_maps.js';
import { propColliders } from '../world/level.js';
import { SEA_SURFACE_Y } from './effects_maps.js';

export const ANIM_FPS = 30; // frames a second while the sea is on screen and nothing else moves
// The shader's time wraps every TIME_WRAP seconds (float precision after hours). Over one wrap
// the bands advance a whole number of bands (BAND_SPEED * TIME_WRAP = 120, the band keys are
// taken mod 120), the wave tiles drift whole tiles and the swash makes whole cycles, so the
// wrap is invisible; only the glint twinkle and the breakup of the waterline wash and the rock
// collars change their pattern once per wrap.
export const TIME_WRAP = 1000;

const SEA_SIZE = 40000; // metres; reaches far beyond any view into the haze
const SEA_SEGMENTS = 64; // the surface is split so world positions interpolate precisely

const DEEP = '#3f6f8f'; // S3
const SHALLOW = '#4f7d88'; // S3's #5f9a9a, bluer as measured on the board's crops (beach_wet_edge, foam_lines: #426476 to #577687 near the shore)
const SHORE_TINT = '#73898c'; // the turbid water over the first metre or so: the seabed shows only softly
const FOAM = '#f2f1ea';
const SKY = '#b8cdd8'; // light streaks on the wave crests
const GLINT = '#fff3d6';
const SHALLOW_TO_DEEP = [1.4, 6.0]; // metres of depth
const CLEAR_DEPTH = 1.9; // 1/m: alpha = 1 - exp(-CLEAR_DEPTH * depth); opaque from about 2.2 m
const OUTSIDE_DEPTH = 12; // metres, outside the level
const EDGE_FADE = 20; // metres inside the level's edge over which it turns to OUTSIDE_DEPTH

const WAVE_TILE = [21, 8.3]; // metres per tile of the two wave scales
const BAND_SPACING = 3.8; // metres between foam bands
const BAND_SPEED = 0.12; // bands a second towards the shore (about 0.45 m/s)
const BAND_REACH = 17; // metres from the waterline to the furthest band
const BAND_CORE = [0.7, 0.25]; // metres of solid foam behind a band's front, near the shore and furthest out
const BAND_TRAIL = [2.6, 0.9]; // metres of lacy foam trailing a band seawards, near and far

const ROCK_FOAM_REACH = 4.5; // metres beyond the rock's circles the foam quad reaches
const ROCK_FOAM_CIRCLES = 5;

const NOISE_GLSL = /* glsl */ `
float sHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), w = f * f * (3.0 - 2.0 * f);
  return mix(mix(sHash(i), sHash(i + vec2(1.0, 0.0)), w.x), mix(sHash(i + vec2(0.0, 1.0)), sHash(i + 1.0), w.x), w.y);
}
// Cell noise: distances to the nearest and second-nearest of one random point per unit cell.
// Foam lace is where the two are nearly equal (the edges between cells).
vec2 sCells(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float f1 = 8.0, f2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 o = vec2(sHash(i + g), sHash(i + g + 17.31));
      float d = length(g + o - f);
      if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) { f2 = d; }
    }
  }
  return vec2(f1, f2);
}
// Foam from a mask (1 = solid foam, 0 = none): the mask less a fine noise, cut, so the foam
// has ragged, torn edges and fraying spray where the mask is weak (the board's surf).
// pm: metres per pixel; the fine noise fades out where it would only flicker.
float foamCut(float mask, vec2 p, vec2 seed, float pm) {
  float fn = 0.5 * sNoise(p * 1.9 + seed) + 0.3 * sNoise(p * 4.3 + seed.yx) + 0.2 * sNoise(p * 9.1 - seed);
  fn = mix(fn, 0.5, smoothstep(0.08, 0.3, pm));
  return smoothstep(0.1, 0.17 + pm * 0.6, mask - fn * 0.8);
}
`;

const SEA_PARS = /* glsl */ `
uniform sampler2D uSeaHeight, uSeaShore, uWaves;
uniform vec4 uHGrid;  // minX, minZ, cell of the height grid
uniform vec2 uHSize;  // its nodes along x and z
uniform vec4 uSGrid;  // minX, minZ, cell of the shore grid
uniform vec2 uSSize;
uniform vec4 uBounds; // minX, minZ, maxX, maxZ of the level
uniform float uTime;
uniform vec3 uSeaSun, uDeep, uShallow, uShoreTint, uFoam, uSkyStreak, uGlint;
varying vec3 vSeaWorld;
${NOISE_GLSL}
`;

// Sets diffuseColor (linear colour, alpha) of the sea surface.
const SEA_FRAGMENT = /* glsl */ `
  vec2 p = vSeaWorld.xz;
  vec2 edge = min(p - uBounds.xy, uBounds.zw - p);
  #ifdef SEA_FIELD
    if (min(edge.x, edge.y) < 0.0) discard;
    float inside = 1.0;
  #else
  float inside = smoothstep(0.0, ${EDGE_FADE.toFixed(1)}, min(edge.x, edge.y));
  #endif
  float ground = texture2D(uSeaHeight, ((p - uHGrid.xy) / uHGrid.z + 0.5) / uHSize).r;
  float depth = mix(${OUTSIDE_DEPTH.toFixed(1)}, -ground, inside);
  // Opaque from about 3.7 m deep. The deep part is drawn in a first, opaque pass before the
  // ground (so the ground under it is never shaded), the rest blended after the ground.
  float alpha = clamp((1.0 - exp(-${CLEAR_DEPTH.toFixed(2)} * max(depth, 0.0))) / 0.985, 0.0, 1.0);
  #ifdef SEA_DEEP_PASS
    if (alpha < 1.0) discard;
  #else
    if (alpha >= 1.0) discard;
  #endif
  vec2 suv = ((p - uSGrid.xy) / uSGrid.z + 0.5) / uSSize;
  float shoreHere = texture2D(uSeaShore, suv).r;
  float sea = mix(64.0, -shoreHere, inside); // metres from the waterline
  // Towards the land (the shore distance's gradient), for the foam lace that travels with its band.
  vec2 toLand = vec2(texture2D(uSeaShore, suv + vec2(1.0 / uSSize.x, 0.0)).r, texture2D(uSeaShore, suv + vec2(0.0, 1.0 / uSSize.y)).r) - shoreHere;
  toLand = dot(toLand, toLand) > 1e-6 ? normalize(toLand) : vec2(0.0, 1.0);
  // Inland water (a stream, a gorge's stream): the shore map counts only the open sea as sea,
  // so water lying on its land side is calm: no surf, no wash, no wave streaks.
  float openSea = 1.0 - smoothstep(0.5, 2.0, shoreHere) * inside;

  // Colour by depth; the shallow/deep boundary wobbles (no contour line).
  float nBig = sNoise(p / 29.0), nMid = sNoise(p / 11.0 + 3.7);
  float dz = depth + (nBig - 0.5) * 2.2 * smoothstep(0.6, 3.0, depth) + (nMid - 0.5) * 0.8 * smoothstep(0.4, 2.0, depth);
  vec3 water = mix(uShallow, uDeep, smoothstep(${SHALLOW_TO_DEEP[0].toFixed(2)}, ${SHALLOW_TO_DEEP[1].toFixed(2)}, dz));
  water = mix(water, uShoreTint, (1.0 - smoothstep(0.15, 1.2, depth)) * 0.6);
  water *= 0.93 + 0.14 * sNoise(p / 71.0 + 8.3);
  water = mix(vec3(dot(water, vec3(0.2126, 0.7152, 0.0722))), water, 0.85); // the board's sea is muted

  // Waves (S4): two drifting scales of the generated normal map.
  vec2 uv1 = p / ${WAVE_TILE[0].toFixed(1)} + vec2(0.013, 0.021) * uTime;
  vec2 q = vec2(0.94 * p.x - 0.34 * p.y, 0.34 * p.x + 0.94 * p.y); // turned about 20 degrees
  vec2 uv2 = q / ${WAVE_TILE[1].toFixed(1)} + vec2(-0.017, 0.031) * uTime;
  vec4 w1 = texture2D(uWaves, uv1), w2 = texture2D(uWaves, uv2);
  vec3 n1 = w1.rgb * 2.0 - 1.0, n2 = w2.rgb * 2.0 - 1.0;
  vec3 N = normalize(vec3(n1.r + 0.7 * n2.r, 1.0, n1.g + 0.7 * n2.g));
  vec3 V = normalize(cameraPosition - vSeaWorld);
  float grazing = smoothstep(0.55, 0.95, 1.0 - V.y); // 0 straight down, 1 near the horizon
  vec2 sunH = normalize(uSeaSun.xz);
  // Facets turned towards the sun a little lighter, away a little darker.
  water *= 1.0 + 0.6 * dot(N.xz, sunH);
  // Light streaks on the crests (the sky in the wave faces), stronger at grazing angles.
  float crest = smoothstep(0.58, 0.9, w1.a * 0.6 + w2.a * 0.5);
  water = mix(water, uSkyStreak, crest * mix(0.10, 0.32, grazing) * openSea);

  // Sparkle (S5): glints on the crests, in an envelope towards the sun that grows with
  // distance (the haze then washes it out, L4).
  vec2 viewH = normalize(vSeaWorld.xz - cameraPosition.xz + 1e-4);
  float sunward = max(dot(viewH, sunH), 0.0);
  float farAmt = smoothstep(0.9, 1.7, length(vSeaWorld - cameraPosition) / max(uHazeNear.y, 1.0));
  float envelope = sunward * sunward * sunward * farAmt;
  float tw = sNoise(p * 1.3 + vec2(uTime * 0.9, -uTime * 0.6)) * sNoise(p * 2.3 - vec2(uTime * 0.7, uTime * 0.4));
  float glint = smoothstep(0.5, 0.75, tw) * smoothstep(0.6, 0.9, w2.a) * envelope;
  float sheen = pow(max(dot(reflect(-V, N), uSeaSun), 0.0), 6.0) * 0.3 * sunward;
  water += uGlint * (glint * 1.6 + sheen * farAmt);
  // The sea towards the sun pales and warms with distance before the haze takes over (S5, L4).
  water = mix(water, uGlint * 0.78, sunward * sunward * smoothstep(0.8, 1.7, length(vSeaWorld - cameraPosition) / max(uHazeNear.y, 1.0)) * 0.4);

  // Foam bands (S2), from the shore distance, warped so they are not contour lines.
  float pm = length(fwidth(p)); // metres per pixel
  float warp = (nBig - 0.5) * 2.6 + (sNoise(p / 5.0 + 1.3) - 0.5) * 0.7;
  float sd = sea + warp;
  float phase = sd / ${BAND_SPACING.toFixed(2)} + uTime * ${BAND_SPEED.toFixed(3)} + sNoise(p / 53.0 + 2.1) * 1.6;
  float band = floor(phase);
  float key = mod(band, 120.0); // whole bands per TIME_WRAP
  vec2 bo = vec2(key * 7.13, key * 3.71);
  // Metres behind the band's front (seawards), the front itself ragged.
  float um = fract(phase) * ${BAND_SPACING.toFixed(2)} + (sNoise(p * 1.3 + bo) - 0.5) * 0.45 * (1.0 - smoothstep(0.1, 0.3, pm));
  float near = 1.0 - smoothstep(2.0, ${BAND_REACH.toFixed(1)}, sd);
  float core = mix(${BAND_CORE[1].toFixed(2)}, ${BAND_CORE[0].toFixed(2)}, near);
  float trail = mix(${BAND_TRAIL[1].toFixed(2)}, ${BAND_TRAIL[0].toFixed(2)}, near);
  float front = smoothstep(0.0, 0.06 + pm, um);
  float profile = front * (um < core ? 0.95 : 0.7 * exp(-(um - core) / (0.35 * trail)));
  // The lace behind the front: a net of foam (cell edges) in a frame that moves with the band
  // (the waterline point behind it, plus the distance behind the front), thinning out seawards.
  float lacing = front * smoothstep(core * 0.5, core * 1.2, um) * (1.0 - smoothstep(core + trail * 0.35, core + trail, um));
  // Each band breaks into pieces of its own (the noise is keyed to the band, so the gaps
  // travel with it); further out the pieces are fewer and shorter.
  float brk = 0.7 * sNoise(p / 5.5 + bo) + 0.3 * sNoise(p / 1.9 + bo.yx);
  float threshold = mix(0.56, 0.4, near);
  float keep = smoothstep(threshold - 0.04, threshold + 0.16, brk);
  float mask = profile * keep * mix(0.6, 1.0, near) * (1.0 - smoothstep(${(BAND_REACH - 4).toFixed(1)}, ${BAND_REACH.toFixed(1)}, sd)) * smoothstep(0.3, 1.2, sd);
  float laceMask = lacing * keep * mix(0.5, 1.0, near) * (1.0 - smoothstep(${(BAND_REACH - 4).toFixed(1)}, ${BAND_REACH.toFixed(1)}, sd)) * smoothstep(0.3, 1.2, sd);
  float laceFoam = 0.0;
  if (laceMask > 0.001 && pm < 0.3) { // the cell noise only where there can be lace
    vec2 lp = p + toLand * (sea + um);
    lp += (vec2(sNoise(p * 0.55 + bo), sNoise(p * 0.55 + bo.yx + 5.0)) - 0.5) * 1.6; // no regular net
    vec2 cells = sCells(lp * 1.1 + bo);
    float lace = 1.0 - smoothstep(0.03, 0.08 + pm * 2.0, (cells.y - cells.x) * (0.7 + 0.9 * smoothstep(core, core + trail, um)));
    lace *= smoothstep(0.22, 0.5, sNoise(p * 0.8 + bo.yx)); // torn: the lace only in places
    laceFoam = lace * smoothstep(0.05, 0.45, laceMask - 0.25 * sNoise(p * 1.7 + bo.yx)) * (1.0 - smoothstep(0.12, 0.3, pm));
  }
  float bands = mask > 0.001 ? foamCut(mask, p, bo, pm) : 0.0;
  bands = max(bands, laceFoam * 0.82);
  // Zoomed out, the pieces are smaller than a pixel: a soft brightening instead of flicker.
  bands = mix(bands, near * 0.14 * keep, smoothstep(0.25, 0.6, pm));
  // The wash along the waterline, a metre or so wide whatever the slope, sliding up and down a
  // little, in pieces; it starts at the exact waterline (depth 0).
  float swash = 0.25 * sin(uTime * ${(2 * Math.PI * 127 / 1000).toFixed(6)} + nMid * 6.2832); // 127 cycles per TIME_WRAP
  float washMask = (1.0 - smoothstep(0.2, 1.3, sea + (nMid - 0.5) * 0.8 + swash)) * smoothstep(0.0, 0.04, depth);
  washMask *= 0.7 * smoothstep(0.35, 0.7, sNoise(p / 4.1 + vec2(0.0, uTime * 0.04)));
  float wash = washMask > 0.001 ? foamCut(washMask, p, vec2(3.1, 8.7), pm) : 0.0;
  float foam = clamp(max(bands, wash * 0.92), 0.0, 1.0) * openSea;

  // Foam is not flat white: a little darker and bluer in its thin and shaded parts.
  vec3 foamColour = uFoam * (0.84 + 0.16 * sNoise(p * 2.3 + 4.1)) * mix(vec3(0.86, 0.92, 0.97), vec3(1.0), smoothstep(0.4, 1.0, foam));
  diffuseColor.rgb = mix(water, foamColour, foam);
  diffuseColor.a = max(alpha, foam);
`;

/** A DataTexture of half floats over a grid. */
function halfTexture(values, nx, nz) {
  const half = new Uint16Array(values.length);
  for (let i = 0; i < half.length; i++) half[i] = halfFloatBits(values[i]);
  const t = new THREE.DataTexture(half, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.unpackAlignment = 2;
  t.needsUpdate = true;
  return t;
}

let waveCache = null;
function waveTexture() {
  waveCache ??= makeWaveNormals(WAVE_SIZE, 13);
  const t = new THREE.DataTexture(waveCache, WAVE_SIZE, WAVE_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; // far away the waves average out instead of shimmering
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Shared by the sea and the coast-rock foam. */
const timeUniform = { value: 0 };

/**
 * @param {object} level the Level (src/world/level.js)
 * @param {{water?: 'low'|'high'}} quality quality layers (quality.js)
 * @returns {{group: THREE.Group, update(time: number): void, wantsFrames(camera): boolean,
 *   rebuildTextures(): void, high: boolean}}
 */
export function createWaterView(level, quality = {}) {
  const group = new THREE.Group();
  group.name = 'water';
  const high = quality.water !== 'low';
  if (!high) {
    group.add(createFlatSea());
    return { group, high, update() {}, wantsFrames: () => false, rebuildTextures() {} };
  }

  const shore = smoothShore(level.shore);
  const blocks = buildSeaBlocks(level);
  const makeTextures = () => ({
    height: halfTexture(level.height.data, level.height.nx, level.height.nz),
    shore: halfTexture(shore.data, shore.nx, shore.nz),
    waves: waveTexture(),
  });
  let textures = makeTextures();
  const color = (hex) => new THREE.Color(hex);
  const uniforms = {
    uSeaHeight: { value: textures.height },
    uSeaShore: { value: textures.shore },
    uWaves: { value: textures.waves },
    uHGrid: { value: new THREE.Vector4(level.minX, level.minZ, level.height.cell, 0) },
    uHSize: { value: new THREE.Vector2(level.height.nx, level.height.nz) },
    uSGrid: { value: new THREE.Vector4(level.minX, level.minZ, shore.cell, 0) },
    uSSize: { value: new THREE.Vector2(shore.nx, shore.nz) },
    uBounds: { value: new THREE.Vector4(level.minX, level.minZ, level.minX + level.width, level.minZ + level.depth) },
    uTime: timeUniform,
    uSeaSun: { value: new THREE.Vector3(...level.sun).normalize() },
    uDeep: { value: color(DEEP) },
    uShallow: { value: color(SHALLOW) },
    uShoreTint: { value: color(SHORE_TINT) },
    uFoam: { value: color(FOAM) },
    uSkyStreak: { value: color(SKY) },
    uGlint: { value: color(GLINT) },
  };

  /** The sea's material for one pass: deep (opaque, before the ground) or shallow (blended after it). */
  function seaMaterial(deep) {
    const material = new THREE.MeshBasicMaterial({ transparent: !deep, depthWrite: deep });
    if (deep) material.defines = { SEA_DEEP_PASS: 1 };
    if (level.field) material.defines = { ...material.defines, SEA_FIELD: 1 };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = 'varying vec3 vSeaWorld;\n' + shader.vertexShader.replace(
        '#include <project_vertex>',
        '#include <project_vertex>\n  vSeaWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      );
      shader.fragmentShader = SEA_PARS + shader.fragmentShader.replace('#include <color_fragment>', SEA_FRAGMENT);
    };
    material.customProgramCacheKey = () => (deep ? 'sea deep' : 'sea shallow');
    return applyHaze(material);
  }

  // A level with a `field` has no sea (SEA_FIELD): the surface is only the few rectangles round its inland water (#228),
  // a handful of triangles that stay where they are, in place of 8 k triangles a pass that follow the camera over the whole screen.
  const pools = level.field ? inlandWaterRects(level, SEA_SURFACE_Y) : null;
  const geometry = pools ? poolGeometry(pools) : new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, SEA_SEGMENTS, SEA_SEGMENTS);
  if (!pools) geometry.rotateX(-Math.PI / 2);
  const cell = SEA_SIZE / SEA_SEGMENTS;
  const followCamera = (mesh) => (renderer, scene, camera) => {
    // Follows the camera in whole segments, so the vertices do not swim.
    mesh.position.set(Math.round(camera.position.x / cell) * cell, SEA_SURFACE_Y, Math.round(camera.position.z / cell) * cell);
    mesh.updateMatrixWorld();
  };
  const deepSea = new THREE.Mesh(geometry, seaMaterial(true));
  deepSea.name = 'sea (deep)';
  deepSea.renderOrder = -10; // the first opaque draw: the ground under it fails the depth test
  const sea = new THREE.Mesh(geometry, seaMaterial(false));
  sea.name = 'sea (shallow)';
  sea.renderOrder = 5; // after the decals (1) and the contact blobs (2)
  for (const m of [deepSea, sea]) {
    if (pools) { m.position.y = SEA_SURFACE_Y; m.updateMatrix(); m.matrixAutoUpdate = false; } else { m.frustumCulled = false; m.onBeforeRender = followCamera(m); }
    if (!pools || pools.length) group.add(m); // a level with a field and no water has no surface at all
  }

  const ray = new THREE.Vector3();
  const VIEW_MARGIN = 24; // metres around the view where foam may already show
  /** True when some sea lies in the camera's view (the four corner rays met with y = 0). */
  const rect = { minX: 0, minZ: 0, maxX: 0, maxZ: 0 };
  const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  function wantsFrames(camera) {
    camera.updateMatrixWorld();
    rect.minX = rect.minZ = Infinity;
    rect.maxX = rect.maxZ = -Infinity;
    for (const [x, y] of CORNERS) {
      ray.set(x, y, 0.5).unproject(camera).sub(camera.position);
      if (ray.y >= -1e-6) return true; // the horizon is in view, and the sea with it
      const t = (SEA_SURFACE_Y - camera.position.y) / ray.y;
      const px = camera.position.x + ray.x * t, pz = camera.position.z + ray.z * t;
      rect.minX = Math.min(rect.minX, px - VIEW_MARGIN); rect.maxX = Math.max(rect.maxX, px + VIEW_MARGIN);
      rect.minZ = Math.min(rect.minZ, pz - VIEW_MARGIN); rect.maxZ = Math.max(rect.maxZ, pz + VIEW_MARGIN);
    }
    return rectHasSea(blocks, rect);
  }

  /** time: seconds (any start); the shader gets it wrapped to TIME_WRAP. */
  function update(time) {
    timeUniform.value = ((time % TIME_WRAP) + TIME_WRAP) % TIME_WRAP;
  }

  function rebuildTextures() {
    textures.height.dispose(); textures.shore.dispose(); textures.waves.dispose();
    textures = makeTextures();
    uniforms.uSeaHeight.value = textures.height;
    uniforms.uSeaShore.value = textures.shore;
    uniforms.uWaves.value = textures.waves;
  }

  return { group, high, sea, deepSea, uniforms, update, wantsFrames, rebuildTextures };
}

/** Two triangles a rectangle, at y = 0 (the mesh sits at SEA_SURFACE_Y), world x and z as they are. */
function poolGeometry(rects) {
  const p = [], idx = [];
  rects.forEach((r, k) => {
    p.push(r.minX, 0, r.minZ, r.maxX, 0, r.minZ, r.minX, 0, r.maxZ, r.maxX, 0, r.maxZ);
    const a = k * 4;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); // facing up (+Y)
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** water:low: a flat plane at y = 0 in SEA_COLOR, with haze, opaque, reaching far beyond the level. */
function createFlatSea() {
  const geometry = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE);
  geometry.rotateX(-Math.PI / 2);
  const material = applyHaze(new THREE.MeshBasicMaterial({ color: SEA_COLOR }));
  const sea = new THREE.Mesh(geometry, material);
  sea.name = 'flat sea';
  sea.frustumCulled = false;
  // Centred on the camera's x and z each frame, so it never ends in view.
  sea.onBeforeRender = (renderer, scene, camera) => {
    sea.position.set(camera.position.x, SEA_SURFACE_Y, camera.position.z);
    sea.updateMatrixWorld();
  };
  return sea;
}

// ---------------------------------------------------------------------------
// Foam around coast rocks (K5)

const ROCK_FOAM_VERTEX = /* glsl */ `
attribute vec4 aFoamC0, aFoamC1, aFoamC2, aFoamC3; // up to 5 circles (dx, dz, r) about aFoamCentre
attribute vec4 aFoamCentre; // x, z, reach, visible
varying vec2 vFoamP;
varying vec3 vRockWorld;
varying vec4 vC0, vC1, vC2, vC3;
`;

const ROCK_FOAM_FRAGMENT_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uFoam;
varying vec2 vFoamP;
varying vec3 vRockWorld;
varying vec4 vC0, vC1, vC2, vC3;
${NOISE_GLSL}
float circleDist(vec2 p, vec3 c) { return c.z > 0.0 ? length(p - c.xy) - c.z : 1e3; }
`;

const ROCK_FOAM_FRAGMENT = /* glsl */ `
  vec2 p = vFoamP; // metres from the rock's centre
  float d = min(min(circleDist(p, vC0.xyz), circleDist(p, vec3(vC0.w, vC1.xy))),
                min(min(circleDist(p, vec3(vC1.zw, vC2.x)), circleDist(p, vC2.yzw)), circleDist(p, vC3.xyz)));
  vec2 w = vRockWorld.xz;
  float n = sNoise(w / 1.7 + vec2(uTime * 0.07, 0.0)), n2 = sNoise(w / 0.6 - vec2(0.0, uTime * 0.11));
  float dd = d + (n - 0.5) * 0.8;
  float pm = length(fwidth(w));
  // Broken surf where the rock meets the water, fraying out over a metre or two, then thinner
  // rings breathing outwards.
  float collar = (dd < 0.15 ? 1.0 : 0.7 * exp(-(dd - 0.15) / 0.6));
  float ph = fract(dd / 1.7 - uTime * 0.12);
  float ring = smoothstep(0.0, 0.1, ph) * (1.0 - smoothstep(0.15, 0.45, ph)) * (1.0 - smoothstep(0.5, ${(ROCK_FOAM_REACH - 0.8).toFixed(1)}, dd));
  ring *= smoothstep(0.4, 0.65, sNoise(w / 1.6 + mod(floor(dd / 1.7 - uTime * 0.12), 120.0) * 3.1)) * step(0.2, dd);
  float mask = max(collar * mix(0.7, 1.0, n2), ring * 0.65);
  float a = foamCut(mask, w, vec2(5.3, 1.7), pm);
  if (a < 0.01) discard;
  diffuseColor = vec4(uFoam * (0.84 + 0.16 * sNoise(w * 2.3 + 4.1)), a);
`;

/**
 * Soft foam rings around the coast rocks among `props` (kinds rock_coast_*), at the water
 * surface, around the union of each rock's collider circles. Returns {mesh (null without
 * coast rocks), hide(id, hidden)}.
 */
export function createRockFoam(props) {
  const rocks = props.filter((p) => p.kind.startsWith('rock_coast_'));
  if (rocks.length === 0) return { mesh: null, hide() {} };
  const n = rocks.length;
  const centre = new Float32Array(n * 4);
  const circles = [0, 1, 2, 3].map(() => new Float32Array(n * 4));
  const index = new Map();
  rocks.forEach((p, i) => {
    const cs = propColliders(p).sort((a, b) => b.r - a.r).slice(0, ROCK_FOAM_CIRCLES);
    let reach = 0;
    const flat = new Array(16).fill(0);
    cs.forEach((c, k) => {
      const dx = c.x - p.x, dz = c.z - p.z;
      flat[k * 3] = dx; flat[k * 3 + 1] = dz; flat[k * 3 + 2] = c.r;
      reach = Math.max(reach, Math.hypot(dx, dz) + c.r);
    });
    for (let k = 0; k < 16; k++) circles[k >> 2][i * 4 + (k & 3)] = flat[k];
    centre.set([p.x, p.z, reach + ROCK_FOAM_REACH, 1], i * 4);
    index.set(p.id, i);
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  geometry.rotateX(-Math.PI / 2);
  const centreAttr = new THREE.InstancedBufferAttribute(centre, 4);
  geometry.setAttribute('aFoamCentre', centreAttr);
  circles.forEach((c, k) => geometry.setAttribute(`aFoamC${k}`, new THREE.InstancedBufferAttribute(c, 4)));

  const uniforms = { uTime: timeUniform, uFoam: { value: new THREE.Color(FOAM) } };
  const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = ROCK_FOAM_VERTEX + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = vec3(position.x * aFoamCentre.z * aFoamCentre.w, 0.0, position.z * aFoamCentre.z * aFoamCentre.w);
      vFoamP = transformed.xz;
      vC0 = aFoamC0; vC1 = aFoamC1; vC2 = aFoamC2; vC3 = aFoamC3;
      transformed.xz += aFoamCentre.xy;
      vRockWorld = transformed;`,
    );
    shader.fragmentShader = ROCK_FOAM_FRAGMENT_PARS + shader.fragmentShader.replace('#include <color_fragment>', ROCK_FOAM_FRAGMENT);
  };
  material.customProgramCacheKey = () => 'rock foam';
  applyHaze(material);
  const mesh = new THREE.InstancedMesh(geometry, material, n); // identity instance matrices
  mesh.name = 'coast rock foam';
  mesh.position.y = SEA_SURFACE_Y + 0.03; // just above the sea surface
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 6; // after the sea
  return {
    mesh,
    hide(id, hidden) {
      const i = index.get(id);
      if (i === undefined) return;
      centre[i * 4 + 3] = hidden ? 0 : 1;
      centreAttr.needsUpdate = true;
    },
  };
}
