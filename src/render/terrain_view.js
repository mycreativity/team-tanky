// The ground: one grid mesh that follows the camera, raised in the vertex shader from the
// level's height texture and lit per pixel with the baked visibility (research sections 2
// and 3). Nothing about the ground is in the mesh itself, so later changes to the ground
// (craters) are texture updates only.
//
// The grid (terrain_grid.js): concentric square rings around the camera focus, quads and
// ring count per `detail` level (TERRAIN_DETAIL; high: 0.5 m out to 128 m from the focus,
// then 1 m to 256 m). Ring 0 has the finest spacing, every ring outwards
// twice the spacing of the one inside, and the rings are stitched so there are no cracks.
// Every frame update(camera) measures how far the camera's view of the ground reaches from
// the focus (the four corner rays met with the lowest and the highest ground of the level,
// so hills and the sea floor at the top of the screen are covered too) and picks the
// finest spacing: the height cell (0.5 m) at the default view, doubled whenever the rings
// would not reach (zoomed out). The grid moves in steps of its coarsest spacing, so every
// vertex always sits on a height node of its own ring and nothing swims while panning.
// Outside the level the ground lies at the level's lowest height (as sampleHeight). On a level
// with a `field` (closed in by slopes, #226) it goes on at the height of the level's edge and
// fades to the haze colour within FIELD_FADE metres (FIELD_PARS).
// On a level with `camera` the view is turned (view_yaw.js): setViewYaw() turns the painted
// ground's projection with it (turnedGround() below).
//
// Shading (research section 2), in linear colour:
//   albedo * (sun * max(dot(N, L), 0) * min(bakedSun, liveShadow)
//             + mix(coolShadow, sky, N.y * 0.5 + 0.5) * bakedSky)
// N from the height texture in the fragment shader, by central differences NORMAL_REACH
// metres either side (wide enough to hide the 0.01 m steps of height.u16); bakedSun and
// bakedSky from bake.png; liveShadow from the shadow maps (the props' in the sun's cached map,
// the tanks' in the movers' map: stage.js LIVE_SHADOW_GLSL; with groundShadow:mask the props' from the
// ground shadow mask, ground_shadow.js). The terrain does
// not cast into the shadow map: its own shadows are in the bake. The colours of the light
// are GROUND_LIGHT in stage.js.
//
// Albedo: with textures:high or medium the painted ground (ALBEDO_PAINTED below, research
// section 1; medium has half the texture size); with textures:low a flat colour per channel
// (GROUND_COLORS), mixed by the paint weights.
// The painted layers are scaled so each one's mean is its channel's flat colour, so both
// paths share the light calibration of Task 5.
// Standing water in mud (painted ground, G4): water_field.js marks the low spots of muddy
// ground (and the level's puddle decals); the shader adds a large-scale noise and draws flat
// sky-reflecting water there (WATER), a darker wet rim around it, and dull moss for grass in
// and around the mud.
//
// Textures are made from the Level's arrays and remade from them by rebuildTextures(),
// which runs on webglcontextrestored: the Level is the authority, the GPU only a copy.

import * as THREE from 'three';
import { applyHaze, fogOfWar, GROUND_LIGHT, LIVE_SHADOW_GLSL, GROUND_SHADOW_GLSL, GROUND_SHADOW_PARS } from './stage.js';
import { buildTerrainGrid, placeTerrainGrid, halfFloatBits, TERRAIN_DETAIL, TERRAIN_DETAIL_FIELD } from './terrain_grid.js';
import { GROUND } from '../world/level.js';
import { rimStripData, stripRects, featurePatches, RIM_OUT, RIM_IN, PATCH_RAMP, MAX_PATCHES } from './rim_strips.js';
import { viewAxes } from './view_yaw.js';
import { buildWaterField } from './water_field.js';
import { PATH_BINS } from '../world/path_dir.js';
import { GRID_PARS, GRID_MAIN, createGridOverlay } from './grid_overlay.js';
import { TEXTURE_METRES, TEXTURE_CONTRAST, TEXTURE_SATURATION, makeGroundTexture, makeGroundFarTexture, balance } from './textures.js';
import { FAR_SWITCH, createFarSwitch } from './ground_far.js';
import { RIB_PERIOD, TREAD_Q } from './wear_map.js';
import { ACROSS_LEVELS, ACROSS_RANGE, CRATER_PROFILE, CRATER_COVER, CRATER_COVER_JITTER, PRESS_HALF } from './wear_stamp.js';

const REACH_MARGIN = 8; // metres beyond the measured view of the ground
const SKY_SHADE = 0.8; // share of the sky light the ground gets (contrast of shade against sun)
const SKY_FLOOR = 0.45; // sky light kept at the bake's sky visibility 0
const NORMAL_REACH = 1.0; // metres either side for the normal

// Flat albedo per ground channel (sRGB), from the visual targets; GROUND order. Also the ground's colours
// the camo tones lean towards (camo_tones.js, via tank_view.js).
export const GROUND_COLORS = {
  grass: '#737338', // board lit grass (G1: #8a8f45 to #9a9548 lit, measured darker and warmer in the crops)
  grass_dry: '#a89a55',
  earth: '#98794f', // G2 #a98a5c to #8b6d47 (a little lighter under the calibrated light, board L* about 38)
  path: '#b89a6c',
  mud: '#7a6550', // G4 #5a4a3a: dark wet brown (Task 14 fix 2: the greyer #857567 read as a grey-blue slab with the water)
  sand: '#c2a77a',
  sand_wet: '#7a6750', // S1's wet edge #6b5a45, a little lighter: a thin damp line, not a dark outline
  rock: '#85827c', // K2's lit #9a9690 is reached on sun-facing faces; flat it was near white there
};

/** The level's flat colours: GROUND_COLORS with the channels its level.json "groundColors" names in their own colour. */
export const groundColorsOf = (level) => (level?.groundColors ? { ...GROUND_COLORS, ...level.groundColors } : GROUND_COLORS);
/** The same for TEXTURE_CONTRAST and level.json "groundContrast". */
export const groundContrastOf = (level) => (level?.groundContrast ? { ...TEXTURE_CONTRAST, ...level.groundContrast } : TEXTURE_CONTRAST);

const TAN_40 = Math.tan((40 * Math.PI) / 180);

// G1: grass between yellow-olive and deeper green around the flat grass colour.
const GRASS_DRY_TINT = '#9a9548', GRASS_LUSH_TINT = '#727638'; // G1's deeper green #6f7d38, warmed towards the board's olive
const MOSS_COLOR = '#5f6a35'; // grass in and around mud (G4)
// Standing water (G4): a muted sky reflection over the mud. Review (a): the water read too
// light and blue-white; on the board it is a grey-brown film (lit L* 35 to 40, a little warm),
// darker and bluish in shadow, #8f9aa3 only its brightest glancing part.
const WATER_ZENITH = '#716b65', WATER_GRAZING = '#7d8186';
const WATER_UNDER = 0.75; // the mud under the film, lit, times this
const WATER_FRESNEL = [0.5, 0.75]; // share of the reflection looking down and at grazing angles
// Water standing in a track's ruts (wear map, fix round 2): a thin dark film, so a watery rut
// stays darker than the mud (the board's wet ruts are 0.53-0.73x the ground beside them).
const RUT_WATER_UNDER = 0.5, RUT_WATER_FRESNEL = [0.12, 0.3];

const MAX_STRIP_RECTS = 4 + MAX_PATCHES;
const VERTEX_PARS = /* glsl */ `
uniform sampler2D uHeight;
uniform float uHeightOffset;
uniform vec4 uGrid;      // minX, minZ, cell, lowest height (used outside the level)
uniform vec2 uGridSize;  // nodes along x and z
uniform vec3 uPlace;     // world x and z of the grid's (0, 0), spacing of ring 0
uniform vec2 uRings;     // half-size of ring 0 in quads, number of rings
uniform vec4 uStripRect[${MAX_STRIP_RECTS}]; // the strips' rects (rim_strips.js stripRects): minX, minZ, maxX, maxZ
uniform vec2 uStripStep[${MAX_STRIP_RECTS}];  // their lattice steps (quad size along x and z)
uniform float uStripN;                        // how many there are (0: no strips, the clipmap is all)
varying vec3 vTerrain;

float terrainNode(vec2 node) {
  if (all(greaterThanEqual(node, vec2(0.0))) && all(lessThanEqual(node, uGridSize - 1.0))) {
    return texelFetch(uHeight, ivec2(node), 0).r + uHeightOffset;
  }
#ifdef TERRAIN_FIELD
  // The edge row drawn on and on would be straight ridges and trenches; they spread with the distance, as taps along the
  // edge that widen (the clamped corner taps), so the ground outside is smooth and goes on from the edge's height
  vec2 hi = uGridSize - 1.0;
  float s = 0.7 * length(max(max(-node, node - hi), 0.0)) + 0.5;
  float sum = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 o = vec2(k < 2 ? -s : s, (k & 1) == 0 ? -s : s);
    sum += texelFetch(uHeight, ivec2(clamp(floor(node + o + 0.5), vec2(0.0), hi)), 0).r;
  }
  return 0.25 * sum + uHeightOffset;
#endif
  return uGrid.w;
}
float terrainNodeAt(vec2 wxz) { return terrainNode(floor((wxz - uGrid.xy) / uGrid.z + 0.5)); }

// The height the terrain grid draws at any world (x, z), for meshes that must lie exactly
// on it (decals): the ring that covers the point, its cell, and the triangle of that cell
// (cells are split along the (1, 0)-(0, 1) diagonal, as buildTerrainGrid does).
float terrainSurface(vec2 wxz) {
  // Inside a strip (rim, patch) the ground drawn is the strip's: its lattice, split along the same diagonal
  for (int i = 0; i < ${MAX_STRIP_RECTS}; i++) {
    if (float(i) >= uStripN) break;
    vec4 r = uStripRect[i];
    if (wxz.x < r.x || wxz.x > r.z || wxz.y < r.y || wxz.y > r.w) continue;
    vec2 st = uStripStep[i], c = (wxz - r.xy) / st, c0 = min(floor(c), floor((r.zw - r.xy) / st + 0.5) - 1.0), f = c - c0;
    vec2 p = r.xy + c0 * st;
    float h10 = terrainNodeAt(p + vec2(st.x, 0.0)), h01 = terrainNodeAt(p + vec2(0.0, st.y));
    if (f.x + f.y <= 1.0) {
      float h00 = terrainNodeAt(p);
      return h00 + (h10 - h00) * f.x + (h01 - h00) * f.y;
    }
    float h11 = terrainNodeAt(p + st);
    return h11 + (h01 - h11) * (1.0 - f.x) + (h10 - h11) * (1.0 - f.y);
  }
  vec2 u = (wxz - uPlace.xy) / uPlace.z;
  float r = max(abs(u.x), abs(u.y)), step = 1.0;
  for (int l = 1; l < 8; l++) {
    if (r <= uRings.x * step || float(l) >= uRings.y) break;
    step *= 2.0;
  }
  float s = step * uPlace.z;
  vec2 c = (wxz - uPlace.xy) / s, c0 = floor(c), f = c - c0;
  vec2 p = uPlace.xy + c0 * s;
  float h10 = terrainNodeAt(p + vec2(s, 0.0)), h01 = terrainNodeAt(p + vec2(0.0, s));
  if (f.x + f.y <= 1.0) {
    float h00 = terrainNodeAt(p);
    return h00 + (h10 - h00) * f.x + (h01 - h00) * f.y;
  }
  float h11 = terrainNodeAt(p + vec2(s));
  return h11 + (h01 - h11) * (1.0 - f.x) + (h10 - h11) * (1.0 - f.y);
}
`;

const VERTEX_MAIN = /* glsl */ `
  vec2 wxz = uPlace.xy + position.xz * uPlace.z;
  vec3 transformed = vec3(wxz.x, terrainNodeAt(wxz), wxz.y);
  vTerrain = transformed;
`;

const FRAGMENT_PARS = /* glsl */ `
uniform sampler2D uHeight, uGroundA, uGroundB, uBake;
uniform vec4 uGrid;
uniform vec2 uGridSize;
uniform vec3 uSunDir, uSunColor, uSky, uCoolShadow;
varying vec3 vTerrain;

vec2 terrainUv(vec2 xz) { return ((xz - uGrid.xy) / uGrid.z + 0.5) / uGridSize; }
float terrainHeight(vec2 xz) { return texture2D(uHeight, terrainUv(xz)).r; }
vec3 terrainNormal(vec2 xz) {
  const float e = ${NORMAL_REACH.toFixed(2)};
  float l = terrainHeight(xz - vec2(e, 0.0)), r = terrainHeight(xz + vec2(e, 0.0));
  float d = terrainHeight(xz - vec2(0.0, e)), u = terrainHeight(xz + vec2(0.0, e));
  return normalize(vec3(l - r, 2.0 * e, d - u));
}
float tHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float tNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p), w = f * f * (3.0 - 2.0 * f);
  return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), w.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + 1.0), w.x), w.y);
}

`;

// Painted ground (textures:high and medium, research section 1). Per pixel:
//  - the eight paint weights, plus slope: moderate slopes turn grass to earth, steep ones to
//    rock (G5; the look only, navigation reads the paint map);
//  - the two strongest channels, each less the third strongest so nothing jumps where the
//    second and third swap;
//  - each channel's texture: projected along the camera's 40 degree view (u = x,
//    v = z - tan(40) y), so the camera-facing slopes are not stretched; the path texture
//    (streaks top to bottom, ruts) is turned so its streaks run along the path, from the
//    level's path-direction map (src/world/path_dir.js: the two nearest of PATH_BINS fixed
//    turns, blended, since a turn that changes per pixel would smear); two fetches at
//    different offsets blended by a noise in world space (offsets only, no rotation, so the
//    strokes keep their direction), the blend following the painted height; the `_2`
//    variant mixed in by a slower noise; rock takes a side projection on faces turned east
//    or west (biplanar), faster offsets and large-scale strata and patches (review (a),
//    round 2: the massif's face read as one repeating tile); each layer scaled to the flat colour of its
//    channel (the light was calibrated on those);
//  - the two channels blended by height: w' = max(h + w - max(ha + wa, hb + wb) + d, 0), so
//    grass grows over earth at its high strokes first and mud fills the low points;
//  - a macro colour over the island: grass between yellow-olive and deeper green (G1), and
//    a slight overall brightness change.
const TEXTURE_PARS = /* glsl */ `
uniform highp sampler2DArray uLayers;
uniform float uTexScale[8];
uniform float uContrast[8];
uniform float uSaturation[8];
uniform float uVariant[8];
uniform vec3 uBalance[16];
uniform vec3 uGrassDry, uGrassLush, uMoss;
uniform sampler2D uWater;
uniform vec3 uSkyZenith, uSkyGrazing;
uniform sampler2D uPathDir;
uniform vec4 uPathGrid; // minX, minZ, cell of the path-direction map
uniform vec2 uPathSize; // its texels along x and z
vec4 gSide; // rock's side projection (z, -y) and the weight of it (faces turned east or west), .w unused
vec4 gSideGrad; // dFdx and dFdy of the side projection
vec3 gRockVar; // large-scale colour of rock: strata in height, patches, warm and cool (zero mean)
vec3 gPath; // the path texture's two turns (radians) and the blend between them (pathBins)

// The path-direction map at a world point: the two fixed turns and their blend, as
// decodePathDir and pathBins in src/world/path_dir.js.
vec3 pathTurns(vec2 wxz) {
  vec3 pd = texture2D(uPathDir, ((wxz - uPathGrid.xy) / uPathGrid.z + 0.5) / uPathSize).rgb;
  vec2 d = (pd.rg * 255.0 - 128.0) / 127.0;
  vec2 e = mix(vec2(-1.0, 0.0), d, clamp(pd.b, 0.0, 1.0));
  if (dot(e, e) < 1e-8) e = vec2(-1.0, 0.0);
  const float PI = 3.14159265;
  const float BINS = ${PATH_BINS.toFixed(1)};
  float a = 0.5 * atan(e.y, e.x);
  if (a < 0.0) a += PI;
  float f = min(a / (PI / BINS), BINS - 1e-4);
  float k0 = floor(f);
  return vec3(k0 * PI / BINS, mod(k0 + 1.0, BINS) * PI / BINS, f - k0);
}
// (px, pz) with the texture turned so its v axis runs along the direction at angle phi (pathUv).
vec2 pathTurn(vec2 p, float phi) {
  float c = cos(phi), s = sin(phi);
  return vec2(p.x * s - p.y * c, p.x * c + p.y * s);
}

vec4 tileFetch(float layer, vec2 uv, vec2 gx, vec2 gy, float k) {
  float idx = k * 8.0, fi = floor(idx), f = fract(idx);
  vec2 o1 = vec2(tHash(vec2(fi, layer)), tHash(vec2(layer + 0.5, fi)));
  vec2 o2 = vec2(tHash(vec2(fi + 1.0, layer)), tHash(vec2(layer + 0.5, fi + 1.0)));
  vec4 a = textureGrad(uLayers, vec3(uv + o1, layer), gx, gy);
#ifdef GROUND_LITE
  return a; // textures:lite: one fetch, no offset blend (half the array samples; the variants still break the repeat)
#endif
  vec4 b = textureGrad(uLayers, vec3(uv + o2, layer), gx, gy);
  // The height bias is clamped to the smoothstep's margin, so at f = 0 and f = 1 (where the
  // offset pair changes) the blend is exactly 0 or 1: no line along the noise contours.
  return mix(a, b, smoothstep(0.25, 0.75, f + clamp((b.a - a.a) * 0.6, -0.25, 0.25)));
}

// A channel's texture and its _2 variant (mixed by vm), at uv with gradients gx, gy.
vec4 layerFetch(int i, vec2 uv, vec2 gx, vec2 gy, float k, float vm) {
  float fl = float(i);
#ifdef GROUND_LIGHT
  // ground:light: the channel's own texture, one fetch (GROUND_LITE), no _2 variant
  vec4 m1 = tileFetch(fl, uv, gx, gy, k);
  return vec4(m1.rgb * uBalance[i], m1.a);
#endif
  int v = int(uVariant[i] + 0.5);
  vec4 c = vec4(0.0);
  if (vm < 0.999) {
    vec4 m = tileFetch(fl, uv, gx, gy, k);
    c += (1.0 - vm) * vec4(m.rgb * uBalance[i], m.a);
  }
  if (vm > 0.001) {
    vec4 m = tileFetch(float(v), uv + (v == i ? vec2(0.37, 0.61) : vec2(0.0)), gx, gy, 1.0 - k);
    c += vm * vec4(m.rgb * uBalance[v], m.a);
  }
  return c;
}

vec4 layerColour(int i, vec2 pw, vec2 gx, vec2 gy, vec2 wxz, vec3 grassTint) {
  float s = uTexScale[i];
  float fl = float(i);
  float k = tNoise(wxz / 23.0 + fl * 7.13);
  float vm = smoothstep(0.4, 0.6, tNoise(wxz / 37.0 + vec2(fl * 13.7, 5.3)));
  vec4 c;
#ifdef GROUND_LIGHT
  if (i == 3) c = layerFetch(i, pathTurn(pw, gPath.z < 0.5 ? gPath.x : gPath.y) * s, pathTurn(gx, gPath.z < 0.5 ? gPath.x : gPath.y) * s,
                             pathTurn(gy, gPath.z < 0.5 ? gPath.x : gPath.y) * s, k, vm); // the nearer of the two turns
  else c = layerFetch(i, pw * s, gx * s, gy * s, k, vm); // rock without its side projection
#else
  if (i == 3) {
    // Path: the streaks along the path. Each fixed turn is a rigid rotation of the texture
    // (gradients turned with it); the blend leans on the painted height like tileFetch, and
    // is exactly 0 or 1 at the ends of a bin, so nothing jumps where the pair of turns changes.
    vec4 c0 = gPath.z < 0.999 ? layerFetch(i, pathTurn(pw, gPath.x) * s, pathTurn(gx, gPath.x) * s, pathTurn(gy, gPath.x) * s, k, vm) : vec4(0.0);
    vec4 c1 = gPath.z > 0.001 ? layerFetch(i, pathTurn(pw, gPath.y) * s, pathTurn(gx, gPath.y) * s, pathTurn(gy, gPath.y) * s, k, vm) : vec4(0.0);
    float b = gPath.z < 0.001 ? 0.0 : gPath.z > 0.999 ? 1.0 : smoothstep(0.2, 0.8, gPath.z + clamp((c1.a - c0.a) * 0.6, -0.2, 0.2));
    c = mix(c0, c1, b);
  } else if (i == 7) {
    // Rock: on faces turned east or west the view projection squeezes the texture into
    // streaks, so those take a side projection (z, -y) instead (biplanar, blended by the
    // normal). Its offsets and variant change faster than the ground's, in projected
    // coordinates that climb the face, so a 40 m face does not repeat one 9 m tile.
    float sw = gSide.z;
    vec4 a = vec4(0.0), b = vec4(0.0);
    if (sw < 0.999) {
      a = layerFetch(i, pw * s, gx * s, gy * s, tNoise(pw / 11.0 + 61.0),
                     smoothstep(0.35, 0.65, tNoise(pw / 17.0 + vec2(23.0, 5.0))));
    }
    if (sw > 0.001) {
      vec2 ps = gSide.xy;
      b = layerFetch(i, ps * s, gSideGrad.xy * s, gSideGrad.zw * s, tNoise(ps / 11.0 + 61.0),
                     smoothstep(0.35, 0.65, tNoise(ps / 17.0 + vec2(23.0, 5.0))));
    }
    c = mix(a, b, sw);
  } else {
    c = layerFetch(i, pw * s, gx * s, gy * s, k, vm);
  }
#endif
  gx *= s; gy *= s;
  // Less of the texture's own contrast where a pixel covers more ground (zoomed out), so the
  // tiles do not form a fine lattice in the overview.
  float mpp = max(length(gx), length(gy)) / s; // metres per pixel
  c.rgb = uGroundColors[i] + (c.rgb - uGroundColors[i]) * uContrast[i] * mix(1.0, 0.45, smoothstep(0.12, 0.45, mpp));
  // The board's palette is less saturated than the painted textures (G1: olive-ochre).
  c.rgb = mix(vec3(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722))), c.rgb, uSaturation[i]);
  if (i == 0) c.rgb *= grassTint;
  else if (i == 1) c.rgb *= mix(vec3(1.0), grassTint, 0.4);
  else if (i == 7) c.rgb *= gRockVar;
  // Grass in and around mud is dull moss (G4), keeping the strokes' light and dark.
  if (i <= 1) c.rgb = mix(c.rgb, uMoss * (c.rgb / max(uGroundColors[0], vec3(1e-3))) * 0.6 + uMoss * 0.4, smoothstep(0.15, 0.6, gWet));
  return c;
}
`;

const ALBEDO_BEGIN = /* glsl */ `
  vec2 tuv = terrainUv(vTerrain.xz);
  vec3 terrainN = terrainNormal(vTerrain.xz);
  vec4 ga = texture2D(uGroundA, tuv), gb = texture2D(uGroundB, tuv);
  float waterMask = 0.0;
`;

const FLAT_PARS = /* glsl */ `
uniform vec3 uGroundColors[8];
// Shared with the wear code, so declared for the flat ground too (textures:low).
float gWet = 0.0; // wetness of this pixel (water_field.js), read by layerColour
float gRutShare = 0.0; // share of this pixel's standing water that is rut water (wear map; WATER darkens it)
float gMpp = 0.0; // metres per pixel of the projected ground (set in the painted albedo)
`;

const ALBEDO_FLAT = /* glsl */ `
  vec3 albedo = ga.r * uGroundColors[0] + ga.g * uGroundColors[1] + ga.b * uGroundColors[2] + ga.a * uGroundColors[3]
              + gb.r * uGroundColors[4] + gb.g * uGroundColors[5] + gb.b * uGroundColors[6] + gb.a * uGroundColors[7];
  diffuseColor.rgb = albedo / max(dot(ga, vec4(1.0)) + dot(gb, vec4(1.0)), 1e-3);
`;

// Standing water and wetness (water_field.js): depth below the muddy ground around, plus a
// large-scale noise, so the water forms irregular sheets in the low spots. Needs wxz, tuv and
// slope; sets gWet and waterMask, leaves wf and waterLevel (the wet rim). Shared by the painted
// albedo and the far bake's material (ALBEDO_FAR), which computes it live.
const WATER_MASK = /* glsl */ `
    vec2 wf = texture2D(uWater, tuv).rg;
    gWet = wf.g;
    float sheet = 0.6 * tNoise(wxz / 11.0 + 21.0) + 0.4 * tNoise(wxz / 4.5 + 5.0);
    float waterLevel = (wf.r * 255.0 - 128.0) * 0.001 + (sheet - 0.5) * 0.09 - 0.02; // puddles, not a sheet over the whole low
    waterMask = smoothstep(0.0, 0.004, waterLevel) * (1.0 - smoothstep(0.1, 0.22, slope));
`;

const ALBEDO_PAINTED = /* glsl */ `
  {
    float w[8] = float[8](ga.r, ga.g, ga.b, ga.a, gb.r, gb.g, gb.b, gb.a);
    vec2 wxz = vTerrain.xz;
    float macro = 0.65 * tNoise(wxz / 53.0) + 0.35 * tNoise(wxz / 19.0 + 4.2);
    // G5: slope (tangent) turns grass to earth, then everything to rock.
    float slope = length(terrainN.xz) / max(terrainN.y, 1e-3);
    float grassy = w[0] + w[1];
    float toEarth = grassy * 0.75 * smoothstep(0.3, 0.75, slope + (tNoise(wxz / 7.0) - 0.5) * 0.3);
    // G1: in places the grass thins and the earth shows between its strokes (the height
    // blend puts the earth in the grass's low strokes). The bare patches themselves are in
    // the level's paint (landforms.earth_patches, so the rule-filled tufts and pebbles follow
    // them); this mask only thins the grass, never to bare earth: about 21, 9 and 4 m noise
    // under a domain warp (no blobs of one size), with an edge width that varies itself.
    vec2 bw = wxz + 12.0 * vec2(tNoise(wxz / 31.0 + 40.0) - 0.5, tNoise(wxz / 31.0 + 71.0) - 0.5);
    float bare = 0.5 * tNoise(bw / 21.0 + 11.0) + 0.32 * tNoise(bw / 9.0 + 3.0) + 0.18 * tNoise(wxz / 4.0 + 8.0);
    float bareSoft = mix(0.03, 0.16, tNoise(wxz / 43.0 + 2.7));
    toEarth = max(toEarth, grassy * 0.3 * smoothstep(0.58 - bareSoft, 0.58 + bareSoft, bare));
    if (grassy > 1e-4) { w[0] -= toEarth * w[0] / grassy; w[1] -= toEarth * w[1] / grassy; }
    w[2] += toEarth;
${WATER_MASK}    // Mossy grass islands in a muddy low are smaller: wet ground gives grass to the mud.
    float grassLeft = w[0] + w[1];
    float toMud = 0.5 * smoothstep(0.3, 0.8, gWet) * grassLeft;
    if (grassLeft > 1e-4) { w[0] -= toMud * w[0] / grassLeft; w[1] -= toMud * w[1] / grassLeft; }
    w[4] += toMud;
    float toRock = smoothstep(1.3, 2.0, slope + (tNoise(wxz / 6.0 + 2.0) - 0.5) * 0.4);
    for (int i = 0; i < 8; i++) w[i] *= 1.0 - toRock;
    w[7] += toRock;
    // The two strongest channels, less the third.
    int ia = 0;
    for (int i = 1; i < 8; i++) if (w[i] > w[ia]) ia = i;
    int ib = ia == 0 ? 1 : 0;
    for (int i = 0; i < 8; i++) if (i != ia && w[i] > w[ib]) ib = i;
    float wc = 0.0;
    for (int i = 0; i < 8; i++) if (i != ia && i != ib) wc = max(wc, w[i]);
    float wa = w[ia] - wc, wb = w[ib] - wc, ws = wa + wb;
    wa = ws > 1e-5 ? wa / ws : 1.0; wb = ws > 1e-5 ? wb / ws : 0.0;
    // Textures, projected along the view.
    vec2 pw = vec2(vTerrain.x, vTerrain.z - ${TAN_40.toFixed(4)} * vTerrain.y);
    // Rock's side projection and its large-scale variation (layerColour, i == 7).
    vec2 ps = vec2(vTerrain.z, -vTerrain.y);
#ifdef GROUND_BAKE
    // The far bake (#213): the footprint of a game-camera pixel of uBakeStep metres, not this render's own.
    vec2 gx, gy;
    bakeGradients(terrainN, gx, gy, gSideGrad);
#else
    vec2 gx = dFdx(pw), gy = dFdy(pw);
    gSideGrad = vec4(dFdx(ps), dFdy(ps));
#endif
    gMpp = max(length(gx), length(gy));
    gSide = vec4(ps, smoothstep(0.45, 0.8, abs(terrainN.x)), 0.0);
    gRockVar = vec3(1.0);
    if (ia == 7 || ib == 7) {
      vec2 q = vec2(vTerrain.x + 0.7 * vTerrain.y, vTerrain.z - 0.7 * vTerrain.y);
      float strata = sin((vTerrain.y + 2.5 * tNoise(wxz / 19.0 + 3.3)) * 1.8);
      float patches = tNoise(q / 13.0 + 8.0) + 0.5 * tNoise(q / 5.0 + 2.0) - 0.75;
      gRockVar = (1.0 + 0.07 * strata + 0.2 * patches)
               * mix(vec3(0.96, 1.0, 1.05), vec3(1.05, 1.0, 0.95), tNoise(wxz / 29.0 + 1.7));
    }
    vec3 grassTint = mix(uGrassLush, uGrassDry, smoothstep(0.25, 0.55, macro));
    gPath = (ia == 3 || ib == 3) ? pathTurns(wxz) : vec3(1.5707963, 1.5707963, 0.0);
    vec4 ca = layerColour(ia, pw, gx, gy, wxz, grassTint);
#ifdef GROUND_LIGHT
    // ground:light: only the strongest channel is painted; the second blends in as its flat
    // colour (tinted like its texture), so channel edges stay soft at a third of the cost (#89).
    vec3 flatB = uGroundColors[ib] * (ib == 0 ? grassTint : ib == 1 ? mix(vec3(1.0), grassTint, 0.4) : vec3(1.0));
    vec4 cb = vec4(flatB, 0.5);
#else
    vec4 cb = wb > 0.0 ? layerColour(ib, pw, gx, gy, wxz, grassTint) : vec4(0.0);
#endif
    // Height blend.
    // The height term fades in with the weight, so a channel that is just entering the top
    // two (or swapping with the third) starts from nothing instead of popping in.
    float ba = ca.a * smoothstep(0.0, 0.15, wa) + wa, bb = cb.a * smoothstep(0.0, 0.15, wb) + wb;
    float top = max(ba, bb) - 0.28;
    float fa = max(ba - top, 0.0), fb = wb > 0.0 ? max(bb - top, 0.0) : 0.0;
    vec3 albedo = (ca.rgb * fa + cb.rgb * fb) / max(fa + fb, 1e-5);
    albedo *= 0.93 + 0.14 * tNoise(wxz / 41.0 + 9.1);
    albedo *= mix(1.0, 0.72, smoothstep(-0.03, 0.0, waterLevel) * step(0.002, wf.r)); // wet, dark rim
    diffuseColor.rgb = albedo;
  }
`;

// The far bake (#213, groundFar:baked): the painted albedo above, composited once per level by
// tools/textures/bake_ground_far.mjs into one texture (levels/<name>/ground_far.tktx), so the
// zoomed-out ground reads its albedo in one fetch instead of blending two channels over the
// 15-layer array. The bake runs ALBEDO_PAINTED itself (GROUND_BAKE) on a flat quad over the
// level: vTerrain from the height texture, and the gradients (texture LOD, the contrast fade by
// gMpp, rock's side projection) not from the bake's own top-down pixels but from a game-camera
// pixel of uBakeStep metres (bakeGradients): the camera's tilt is fixed and the view projection
// pw does not change along its view axis, so on any slope a pixel of size s gives
// dFdx(pw) = (s, 0), dFdy(pw) = (0, s / sin(tilt)), and the side projection the steps along
// screen right and up carried onto the tangent plane along the view axis. Every mip level of the
// bake is rendered so, at its own texel size (tools/textures/bake_ground_far.mjs), so the
// contrast fade and the layers' mip choice match the full shader at each zoom.
const VIEW_TILT = Math.PI / 2 - Math.atan(TAN_40); // 50 degrees, camera_rig.js TILT: the view the projection pw is made for
const SIN_TILT = Math.sin(VIEW_TILT).toFixed(6), COS_TILT = Math.cos(VIEW_TILT).toFixed(6);
const BAKE_PARS = /* glsl */ `
uniform float uBakeStep; // metres: the narrow side of the game-camera pixel the bake stands for
uniform float uHeightOffset;
void bakeGradients(vec3 N, out vec2 gx, out vec2 gy, out vec4 psg) {
  const vec3 D = vec3(0.0, -${SIN_TILT}, -${COS_TILT}); // the camera's view axis
  const vec3 R = vec3(1.0, 0.0, 0.0), U = vec3(0.0, ${COS_TILT}, -${SIN_TILT}); // screen right and up
  float nd = min(dot(N, D), -0.05); // a face seen edge-on: a long but finite footprint
  vec3 dR = uBakeStep * (R - D * (dot(N, R) / nd));
  vec3 dU = uBakeStep * (U - D * (dot(N, U) / nd));
  gx = vec2(dR.x, dR.z - ${TAN_40.toFixed(4)} * dR.y);
  gy = vec2(dU.x, dU.z - ${TAN_40.toFixed(4)} * dU.y);
  psg = vec4(dR.z, -dR.y, dU.z, -dU.y);
}
`;
const BAKE_VERTEX = /* glsl */ `
uniform vec4 uBakeRect; // world minX, minZ, maxX, maxZ of the tile
varying vec2 vBakeXZ;
void main() {
  vBakeXZ = mix(uBakeRect.xy, uBakeRect.zw, uv); // uv (0, 0) at the bottom row: the tile's first row is its minZ
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;
const BAKE_FRAGMENT = /* glsl */ `
${FRAGMENT_PARS.replace('varying vec3 vTerrain;', 'varying vec2 vBakeXZ;\nvec3 vTerrain;')}
${FLAT_PARS}
${TEXTURE_PARS}
${BAKE_PARS}
void main() {
  vTerrain = vec3(vBakeXZ.x, terrainHeight(vBakeXZ) + uHeightOffset, vBakeXZ.y);
  vec4 diffuseColor = vec4(1.0);
${ALBEDO_BEGIN}
${ALBEDO_PAINTED}
  gl_FragColor = vec4(diffuseColor.rgb, 1.0); // linear albedo, before light and wear
}
`;

// A turned view (#226). Everything above that is laid out for the screen (the view projection pw, rock's side projection
// and its patches, the bake's gradients) is written for a camera along -Z. On a level whose camera has a yaw (level.json
// "camera") the same sources run with their ground coordinates turned first: x the distance along screen right, z along the
// ground towards the camera. They are made from the sources above by replacement, not by a branch in them: the levels
// without a yaw keep their exact program, and their far bakes their hash (GROUND_ALBEDO_SOURCE). The path texture's turns
// are world directions, so they get the yaw added. turnedGround() makes them when the first level with `camera` asks, so a
// line that no longer matches stops such a level only (and tests/terrain_surface.test.js, which builds them).
const TURN_PARS = /* glsl */ `
uniform vec2 uViewTurn; // cos and sin of the view's yaw (view_yaw.js)
vec2 viewTurn(vec2 v) { return vec2(v.x * uViewTurn.x - v.y * uViewTurn.y, v.x * uViewTurn.y + v.y * uViewTurn.x); }
`;
/** `source` with every [from, to] replaced; each must be there exactly once, so an edit above cannot leave a part unturned. */
function swapped(source, pairs) {
  for (const [from, to] of pairs) {
    if (source.split(from).length !== 2) throw new Error(`terrain_view: not once in the source: ${from}`);
    source = source.replace(from, () => to);
  }
  return source;
}
const PROJECTION = `vec2 pw = vec2(vTerrain.x, vTerrain.z - ${TAN_40.toFixed(4)} * vTerrain.y);`;
const TURNED_PROJECTION = `vec2 vt = viewTurn(vTerrain.xz);\n    vec2 pw = vec2(vt.x, vt.y - ${TAN_40.toFixed(4)} * vTerrain.y);`;

/**
 * Everything the far bake's albedo depends on in code: the GLSL the bake runs and the constants that become
 * its uniforms. Hashed without comments (tools/textures/ground_far_inputs.mjs) into levels/<name>/ground_far.json
 * (inputs.albedoShader), so tests/ground_far.test.js fails when the albedo changes without a new bake. `turnedFragment` is
 * hashed in place of `fragment` for a level with a turned camera.
 */
export const GROUND_ALBEDO_SOURCE = Object.freeze({
  vertex: BAKE_VERTEX, fragment: BAKE_FRAGMENT, get turnedFragment() { return turnedGround().bake; },
  constants: { colours: GROUND_COLORS, channels: GROUND, tints: [GRASS_DRY_TINT, GRASS_LUSH_TINT, MOSS_COLOR], metres: TEXTURE_METRES, contrast: TEXTURE_CONTRAST, saturation: TEXTURE_SATURATION },
});

/**
 * The bake's material (tools/textures/bake_ground_far.html): draws the painted albedo of the rectangle uBakeRect
 * over a full-screen quad (a 2 x 2 PlaneGeometry), linear, for a game-camera pixel of uBakeStep metres.
 * `uniforms`: a painted terrain view's (createTerrainView with ground layers), on a level with a turned camera after its
 * setViewYaw: the bake then stands for that one yaw.
 */
export function createAlbedoBakeMaterial(uniforms) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uBakeStep: { value: 0.125 }, uBakeRect: { value: new THREE.Vector4() } },
    defines: { GROUND_BAKE: '' },
    vertexShader: BAKE_VERTEX,
    fragmentShader: uniforms.uViewTurn ? turnedGround().bake : BAKE_FRAGMENT,
    depthTest: false,
    depthWrite: false,
  });
}

// The far material's albedo: one fetch from the bake (FAR_BIAS levels sharper), and what else the
// painted albedo leaves for the light, wear and water: the standing-water mask and wetness
// (WATER_MASK, live: they are not albedo) and the metres per pixel (gMpp, for the water's glints).
const FAR_BIAS = -0.25; // mip levels: the smallest difference from the full shader (#213: it gives back the sharpness the bake's 2 x 2 average and bilinear fetch take)
const FAR_PARS = /* glsl */ `
uniform sampler2D uGroundFar;
uniform vec4 uFarGrid; // minX, minZ, 1 / width, 1 / depth of the bake (rows from minZ)
uniform sampler2D uWater;
uniform vec3 uSkyZenith, uSkyGrazing;
`;
const ALBEDO_FAR = /* glsl */ `
  {
    vec2 wxz = vTerrain.xz;
    diffuseColor.rgb = texture(uGroundFar, (wxz - uFarGrid.xy) * uFarGrid.zw, ${FAR_BIAS.toFixed(2)}).rgb;
    float slope = length(terrainN.xz) / max(terrainN.y, 1e-3);
${WATER_MASK}
    vec2 pw = vec2(vTerrain.x, vTerrain.z - ${TAN_40.toFixed(4)} * vTerrain.y);
    gMpp = max(length(dFdx(pw)), length(dFdy(pw)));
  }
`;

// Lighting (research section 2) from diffuseColor, terrainN and the bake at tuv. Shared with
// the decals, so they are lit exactly like the ground under them.
const LIGHT = /* glsl */ `
  // The sun's cached map and the movers' map (the tanks), faded out with the zoom (stage.js).
  // No skip here where the bake is already dark (#116 tried one): it would save 3.7 % of island_03's texels and
  // add a dynamic branch to the shader the Adreno compiler is fragile on (#89).
  float liveShadow = 1.0;
  ${LIVE_SHADOW_GLSL}
  vec4 baked = texture2D(uBake, tuv);
  float sunVis = min(baked.r, liveShadow);
  vec3 sunTerm = uSunColor * max(dot(terrainN, uSunDir), 0.0) * sunVis;
  // The sky term: SKY_SHADE of the sky light (Task 14 fix 2: shadows on the ground read
  // close to the board's, not washed out), occluded by the bake's sky visibility from
  // SKY_FLOOR up (deep hollows and bank faces stay readable, not black discs).
  vec3 skyTerm = mix(uCoolShadow, uSky, terrainN.y * 0.5 + 0.5) * ${SKY_SHADE.toFixed(2)} * mix(${SKY_FLOOR.toFixed(2)}, 1.0, baked.g);
  reflectedLight.directDiffuse = diffuseColor.rgb * sunTerm;
  reflectedLight.indirectDiffuse = diffuseColor.rgb * skyTerm;
`;

// Standing water (G4), after the light: a thin film over the mud, so the lit mud shows
// through (darker, wet) under a muted grey sky reflection that grows towards grazing angles,
// darker in shadow (painterly, as on the board); a faint sheen and sparse sun glints from a
// gently rippled normal, which only line up with the sun in the part of the water looking
// towards it.
const WATER = /* glsl */ `
  if (waterMask > 0.0) {
    vec3 V = normalize(cameraPosition - vTerrain);
    float grazing = smoothstep(0.2, 0.7, 1.0 - V.y);
    vec3 under = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * mix(${WATER_UNDER.toFixed(2)}, ${RUT_WATER_UNDER.toFixed(2)}, gRutShare);
    vec3 sky = mix(uSkyZenith, uSkyGrazing, grazing) * mix(0.5, 1.0, sunVis) * mix(0.75, 1.0, baked.g);
    vec3 water = mix(under, sky, mix(mix(${WATER_FRESNEL[0].toFixed(2)}, ${RUT_WATER_FRESNEL[0].toFixed(2)}, gRutShare),
                                     mix(${WATER_FRESNEL[1].toFixed(2)}, ${RUT_WATER_FRESNEL[1].toFixed(2)}, gRutShare), grazing));
    water *= 0.94 + 0.12 * tNoise(vTerrain.xz * vec2(0.35, 1.4));
    vec2 rp = vTerrain.xz * 7.0;
    vec3 rn = normalize(vec3((tNoise(rp) - 0.5) * 0.35, 1.0, (tNoise(rp + 7.3) - 0.5) * 0.35));
    // In rut water (thin lines, where twinkle shows most) the 7/m ripple's glint fades out
    // before it would alias; open puddles keep the look they had.
    float glint = pow(max(dot(reflect(-V, rn), uSunDir), 0.0), 160.0) * 1.2 * smoothstep(0.7, 0.9, tNoise(rp * 0.37 + 3.1))
                * mix(1.0, 1.0 - smoothstep(0.25, 0.45, 7.0 * gMpp), gRutShare)
                + pow(max(dot(reflect(-V, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 12.0) * 0.06;
    water += uSunColor * glint * sunVis;
    reflectedLight.directDiffuse *= 1.0 - waterMask;
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, water, waterMask);
  }
`;

let turnedSources = null;
/** The sources above for a turned view: {painted, bake, far, water}, made at the first call. */
export function turnedGround() {
  if (turnedSources) return turnedSources;
  const painted = swapped(ALBEDO_PAINTED, [
    [PROJECTION, TURNED_PROJECTION],
    ['vec2 ps = vec2(vTerrain.z, -vTerrain.y);', 'vec2 ps = vec2(vt.y, -vTerrain.y);'],
    ['bakeGradients(terrainN,', 'bakeGradients(vec3(viewTurn(terrainN.xz), terrainN.y).xzy,'],
    ['abs(terrainN.x)', 'abs(viewTurn(terrainN.xz).x)'],
    ['vec2 q = vec2(vTerrain.x + 0.7 * vTerrain.y, vTerrain.z - 0.7 * vTerrain.y);', 'vec2 q = vec2(vt.x + 0.7 * vTerrain.y, vt.y - 0.7 * vTerrain.y);'],
    ['pathTurns(wxz) :', 'pathTurns(wxz) + vec3(vec2(atan(uViewTurn.y, uViewTurn.x)), 0.0) :'],
  ]);
  turnedSources = {
    painted,
    bake: swapped(BAKE_FRAGMENT, [[ALBEDO_PAINTED, painted], ['void main() {', `${TURN_PARS}void main() {`]]),
    far: swapped(ALBEDO_FAR, [[PROJECTION, TURNED_PROJECTION]]),
    water: swapped(WATER, [['tNoise(vTerrain.xz * vec2(0.35, 1.4))', 'tNoise(viewTurn(vTerrain.xz) * vec2(0.35, 1.4))']]),
  };
  return turnedSources;
}

// The ground outside a level with a `field` (#226): it goes on at the height of the level's edge (VERTEX_PARS, TERRAIN_FIELD;
// mirrored slopes would fall away and show a ridge against the haze), painted and shaded as the level mirrored there
// (mirrorOutside; the edge's own texels drawn on and on would be stripes). It fades within FIELD_FADE metres to the colour of
// the horizon (the haze's, stage.js createSky), after the fog of war, which knows nothing out there: while there is fog, the
// haze is fogged as unseen ground is. Where the fade is full nothing is read (FIELD_SKIP, at the start of main).
const FIELD_FADE = 22, FIELD_FOG_DIM = 0.6; // metres; how dark the haze is before the fog of war's treatment
const FIELD_PARS = /* glsl */ `
uniform vec4 uLevelRect; // minX, minZ, maxX, maxZ
uniform vec3 uEdgeColorW, uEdgeColorE; // the level's own edge ground (its west and east ends) as flat colours (edgeColours)
float fieldOutside() { // 0 on the level, 1 from FIELD_FADE metres outside it
  return min(length(max(max(uLevelRect.xy - vTerrain.xz, vTerrain.xz - uLevelRect.zw), 0.0)) / ${FIELD_FADE.toFixed(1)}, 1.0);
}
vec3 fieldHaze() {
  float s = max(dot(normalize(vTerrain.xz - cameraPosition.xz + 1e-4), uHazeSunDir), 0.0);
  vec3 haze = mix(uHazeAway, uHazeSun, s * s * s);
  if (uFogAmt > 0.0) { // from a haze as dark as hazy ground, or the fogged haze would still be the brightest thing in view
    haze *= ${FIELD_FOG_DIM.toFixed(1)};
    ${fogOfWar('haze')}
    haze = mix(haze, fogged, uFogAmt);
  }
  return haze;
}
`;
// Beside the level the ground is a calm continuation, a plateau in the haze: flat (no slope shading), and one flat colour,
// the mean of the level's own edge's top (edgeColours: its west end's and its east end's, mixed along x), not the level's maps mirrored (mirrored rock faces, mirrored shading).
// The weight goes 0 to 1 within FIELD_FLAT metres of the edge. After ALBEDO_BEGIN and the albedo, before the wear albedo.
const FIELD_FLAT = 0.5;
// The rim of a level with a field, at the coarse clipmap (TERRAIN_DETAIL_FIELD), is drawn by a strip of its own (RIM_STEP
// metres a quad, exact heights) from RIM_OUT metres outside the level's edge to RIM_IN inside it; the clipmap there is
// sunk RIM_DROP metres (more than its error against the true ground) so the strip is always nearer, and ramps back to
// the true ground at the strip's borders, so no seam shows. Rocks and trees on the rim then stand on what they were placed on.
const RIM_DROP = 4;
const RIM_DROP_GLSL = /* glsl */ `
  { // the clipmap under the rim strips and the patches (RIM_DROP)
    float rimIn = min(min(wxz.x - uLevelRectV.x, uLevelRectV.z - wxz.x), min(wxz.y - uLevelRectV.y, uLevelRectV.w - wxz.y));
    float sink = smoothstep(${(-RIM_OUT).toFixed(1)}, ${(-RIM_OUT / 2).toFixed(1)}, rimIn) * (1.0 - smoothstep(${(RIM_IN - 4).toFixed(1)}, ${RIM_IN.toFixed(1)}, rimIn));
    for (int i = 4; i < ${MAX_STRIP_RECTS}; i++) {
      vec4 r = uStripRect[i];
      sink = max(sink, smoothstep(0.0, ${PATCH_RAMP.toFixed(1)}, min(min(wxz.x - r.x, r.z - wxz.x), min(wxz.y - r.y, r.w - wxz.y))));
    }
    transformed.y -= ${RIM_DROP.toFixed(1)} * sink;
    vTerrain = transformed;
  }
`;
const RIM_STRIP_MAIN = /* glsl */ `
  vec3 transformed = position;
  vTerrain = transformed;
`;
const FIELD_NORMAL = /* glsl */ `
  float flatness = smoothstep(0.0, ${FIELD_FLAT.toFixed(1)} / ${FIELD_FADE.toFixed(1)}, fieldOutside());
  terrainN = normalize(mix(terrainN, vec3(0.0, 1.0, 0.0), flatness));
`;
const FIELD_ALBEDO = /* glsl */ `
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(uEdgeColorW, uEdgeColorE, smoothstep(uLevelRect.x, uLevelRect.z, vTerrain.x)), flatness);
  waterMask *= 1.0 - flatness;
  gWet *= 1.0 - flatness;
`;
// The plateau is in plain sun and open sky: the level's baked shade (bake.png) and the sun's shadow map beyond its edge
// are the rim's mirrored, in coarse steps (a dark stair at the edge).
const FIELD_LIGHT = (light) => light
  .replace('vec4 baked = texture2D(uBake, tuv);', 'vec4 baked = mix(texture2D(uBake, tuv), vec4(1.0), flatness);')
  .replace('float sunVis = min(baked.r, liveShadow);', 'float sunVis = min(baked.r, mix(liveShadow, 1.0, flatness));');
const FIELD_SKIP = /* glsl */ `
  float outside = fieldOutside();
  if (outside >= 1.0) { gl_FragColor = vec4(fieldHaze(), 1.0); return; }
`;
const FIELD_END = /* glsl */ `
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fieldHaze(), smoothstep(0.0, 0.8, outside)); // full a little before FIELD_SKIP's, so no ground detail shows through at the end
`;

/**
 * GLSL the decals share with the ground: vertex pars (terrainSurface), fragment pars, lighting. With the ground shadow
 * mask (#214) `lightMask` in place of `light`, and `maskPars` before main() (not in FRAGMENT_PARS: that is part of the
 * far bake's hashed source, GROUND_ALBEDO_SOURCE).
 */
export const TERRAIN_GLSL = {
  vertexPars: VERTEX_PARS, fragmentPars: FRAGMENT_PARS, light: LIGHT,
  lightMask: LIGHT.replace(LIVE_SHADOW_GLSL, GROUND_SHADOW_GLSL), maskPars: GROUND_SHADOW_PARS,
};

// Tracks and scorch from the wear map (wear_map.js, wear_stamp.js; ?sandbox only), after the
// albedo and before the light. The owner's brief: real caterpillar tracks, two bands of short
// cross-bars across the driving direction, readable at the normal zoom on every ground,
// sometimes deep (sunk into mud, with water standing in them), sometimes very light, never
// uniform.
//  - Craters (G, the distance from the nearest crater's centre, in radii; the crater's own
//    shape, size and tongues are in G already, wear_stamp.js craterShape). Board r4-A: the
//    dark of a crater is mostly shade, not soot. So:
//      bowl   the ground's own colour turned to churned earth (towards CHURN_EARTH), darker
//             towards the middle, with a scorched centre (SCORCH_EDGE to SCORCH_CORE, a sooty
//             brown, never tar), its strength varied by a slow noise (CRATER_VARY metres)
//             so neighbouring craters differ, its edge broken by lumps and streaks
//      rim    thrown-out subsoil (towards CRATER_EARTH, lighter than the ground), raised
//      apron  the same earth thinning out past the rim, in radial streaks (a noise sampled
//             on a circle around the crater, so it has no seam) and patches, fading into the
//             ground over CRATER_COVER; dark clods on the rim and the apron (two octaves on a
//             turned lattice, so they never read as square specks)
//    and their relief in light: the normal bends by the slope of craterHeight along the
//    direction away from the centre (G's gradient over CRATER_SLOPE_REACH metres, from four
//    more fetches on crater pixels only), and the bowl's wall on the sun's side throws a
//    shadow into it (the low sun of the island: the rim seen from the pixel along the sun's
//    direction stands above the sun's elevation; gCraterShadow, applied to the sun's light).
//    Overlapping craters share G by the nearest centre, so a younger bowl cuts the older rim
//    and the aprons run into one.
//  - The band is R cut at half cover (a slightly ragged cut, broken by a 1 m noise where the
//    ground was churned), the cut as wide as about a pixel, so its edge is sharp at any zoom
//    although a texel is 0.25 m.
//  - The four texels around the pixel give the heading bins and, per texel, the offset across
//    the band (B, wear_stamp.js trackCode), which is carried to the pixel by its own offset
//    from the texel centre (in band half-widths, PRESS_HALF) and averaged per bin. So the pixel knows
//    where across the band it lies: the tread's row (wear_map.js TREAD_Q) and the rut's
//    profile come from it, and the full painting shows (rims, lit rib tops, lug holes).
//  - The cross-bars are the tread painting laid along the bin's direction (the rib phase is
//    the distance along it from the world's origin), dry or wet by A / R, sampled sharper than
//    its footprint (RIB_SHARPEN) when a rib has the pixels for it (RIB_PX).
//  - Press (#352): R above half cover is how heavy the unit was (wear_stamp.js trackByte), scaling the three below.
//  - Depth (0 a faint print, 1 a deep rut) is the ground's softness under the pixel
//    (TRACK_SOFTNESS per paint channel: mud, wet sand deepest; earth medium; grass, paths
//    barely a dent), at least 0.9 where the stamp was wet, varied along the track by an 8 m
//    noise. On firm ground a long noise (TRACK_LIGHT_NOISE metres) also fades whole stretches
//    of track down to TRACK_LIGHTEST and back: fully on paths, half on dry grass, hardly on grass
//    (softness 0.5, down to about 0.9), not at all from softness 0.55 (earth, mud), on wet
//    tracks or on turning churn.
//  - Colour: a print is the ground's own colour flattened (0.8 at the lightest, 0.58 deep)
//    with the ribs only darkening it (rib exponent 0.35 light to 0.8 deep); a rut is the tread
//    painting with its rib tops lifted in brightness only (RIB_TOP_GAIN, warm light grey) and
//    a dark contact line inside each edge (faded where another pass covers the pixel).
//    Where grass dominates and the ground is dry the band stays a print (crushed grass).
//  - Depth in light: the rut has a profile across the band (rutProfile: a flat bottom, walls
//    near the edges, a raised rim just outside), as deep as RUT_DEPTH times depth; the normal
//    bends by its slope along the bin's cross direction, so the wall facing the sun is lit,
//    the far wall shaded and the rims catch the light, all by the real sun. In mud that is a
//    clear trench; on grass a shallow one.
//  - Turning churn is the ground pulled towards CHURN_EARTH (lighter than the ruts), dark only
//    in small clods, lumpy in light.
//  - Water: in watery mud (the level's standing water, its wet ground, or a wet stamp in a
//    stretch picked by a 7 m noise) water stands in the gaps between the ribs (RIB_GAP of the
//    rib phase along the heading bin, so regular strips between straight bars), inside the
//    band. The ground's own water shader (WATER) draws it, darker and with less sky for the
//    rut share (RUT_WATER_UNDER, RUT_WATER_FRESNEL), so a watery rut stays darker than the mud.
//    A puddle a track crosses keeps half its water in the ruts.
//  - Zoomed out (metres per pixel from TRACK_FADE[0] to [1]) a dry track fades to TRACK_FAR
//    of its strength and a wet one stays (spec "Sporen": in mud they stay a line).
// After the light, wet ruts get a faint sky film, a broad sheen in their bottom and warm thin
// glints (GLINT) on the rib edges and band edges, from a coarse ripple and a fine one, both
// fading out before they would alias (so nothing twinkles while panning).
const SCORCH_CORE = '#4a3b30', SCORCH_EDGE = '#6b5341'; // sooty and burnt brown earth, never tar
// Craters (board r4-A): a churned bowl with a scorched centre, a lighter raised rim and an
// apron of thrown-out earth with clods.
const CRATER_EARTH = '#9d8766'; // thrown-out subsoil, lighter than the island's ground
const CRATER_CLOD_DARK = 0.6; // a clod's colour, times what lies under it
const CRATER_SLOPE_REACH = 0.4; // metres either side over which the relief reads G's gradient
const CRATER_DEPTH = 0.32; // radii: the bowl's depth for the light (the ground itself stays flat)
const CRATER_RIM = 0.1; // radii: the rim's height
const CRATER_RELIEF = 1.0; // the relief's strength in the light
const CRATER_SHADE = 0.65; // how much of the sun the bowl's own shadow takes
const CRATER_VARY = 12; // metres: the noise that makes one crater more scorched than its neighbour
const CHURN_EARTH = '#8a6a48'; // turned-over earth, lighter than a rut
const TREAD_GAIN = 0.8;
const RUT_DEPTH = 0.24; // metres, the deepest rut (softness 1, mud)
// What a kind's depth does (#352; wear_stamp.js PRESS, 0.3 the Hare to 1 the Rhino): from the lightest to the heaviest, the
// ground's softness, the rut's depth and how strongly the print shows are times this.
const PRESS_SOFT = [0.35, 1.35], PRESS_RELIEF = [0.4, 1.7], PRESS_SHOW = [0.6, 1.0];
const glMix = (p) => `mix(${p[0].toFixed(2)}, ${p[1].toFixed(2)}, press)`;
const RIB_TOP_GAIN = 1.5; // a rut's rib tops lifted this much above the tread's mean (in brightness only)
const RIB_TOP_TINT = [1.0, 0.94, 0.85]; // the lift's colour: warm light grey, not the painting's orange
const RIB_GAP = [0.5, 0.85]; // the gap between two ribs, as a part of the rib period (where rut water stands)
const GLINT = { gain: 1.3, power: 40, tint: [1.0, 0.93, 0.8] };
const RUT_MAX_SHARE = 0.68; // a rut's mean at most this share of the ground's brightness
const TRACK_FADE = [0.25, 0.8], TRACK_FAR = 0.65;
const TRACK_LIGHT_NOISE = 11; // metres; firm-ground stretches fade by a noise this long
const TRACK_LIGHTEST = 0.6; // the faintest a firm-ground stretch gets
const RUT_SKY = '#8f9aa3'; // the sky in the ruts' water (the board's brightest water)
const RIM_LIFT = [0.16, 0.3]; // the rim of pushed-up earth beside a deep band, dry and wet, this much lighter
const RIB_SHARPEN = 0.6; // the tread's mip footprint times this (a sharper mip, about -0.7 levels)
const RIB_PX = [2.4, 3.6]; // pixels per rib from which sharpening and contrast boost fade in
// How soft each ground channel is (GROUND order): how deep a track presses into it, 0 a faint
// print (hard path, dry grass), 1 a deep rut (mud). The owner: "sometimes deep, sometimes very light".
const TRACK_SOFTNESS = [0.5, 0.4, 0.7, 0.25, 1.0, 0.85, 0.95, 0.0];

const WEAR_PARS = /* glsl */ `
uniform sampler2D uWear, uTread;
uniform vec4 uWearGrid; // minX, minZ, cell
uniform sampler2D uSoot; // soot marks, one byte a texel (wear_stamp.js SOOT_CELL)
uniform vec4 uSootGrid; // minX, minZ, cell
uniform vec2 uSootSize;
uniform vec2 uWearSize; // texels along x and z
uniform vec2 uTreadLen; // metres of ground per repeat of the dry and the wet tread
uniform vec3 uScorchCore, uScorchEdge, uRutSky, uChurnEarth, uCraterEarth;
float gCraterShadow; // the bowl's own shadow at this pixel (0 to 1, times the crater's cover)
float gTrackWater; // wet rut at this pixel, outside the standing water (film, 0 to 1)
float gTrackGlint; // wet rib tops and band edges (glints)
float gTrackSheen; // a wet rut's bottom (broad sheen)
float gWearMpp; // metres per pixel
float gRibSharp; // the tread's mip footprint times this (RIB_SHARPEN with room, 1 when a rib is too few pixels)

vec4 wearAt(vec2 xz) { return texture2D(uWear, (xz - uWearGrid.xy) / (uWearGrid.z * uWearSize)); }

// One tread (k 0 dry, 1 wet) at world point p along heading bin bin, at row v of the band
// (0 one edge, 0.5 the middle, 1 the other), with p's screen derivatives dpx, dpy.
vec3 treadOf(float bin, float k, vec2 p, vec2 dpx, vec2 dpy, float v) {
  float a = bin * (3.14159265 / 16.0);
  vec2 d = vec2(cos(a), sin(a));
  float len = k < 0.5 ? uTreadLen.x : uTreadLen.y;
  vec2 uv = vec2(dot(p, d) / len, (k + clamp(v, 0.03, 0.97)) * 0.5);
  float g = gRibSharp / len;
  return textureGrad(uTread, uv, vec2(dot(dpx, d) * g, 0.0), vec2(dot(dpy, d) * g, 0.0)).rgb;
}
vec3 treadMix(float bin, float wet, vec2 p, vec2 dpx, vec2 dpy, float v) {
  vec3 dry = wet < 0.99 ? treadOf(bin, 0.0, p, dpx, dpy, v) : vec3(0.0);
  vec3 wt = wet > 0.01 ? treadOf(bin, 1.0, p, dpx, dpy, v) : vec3(0.0);
  return dry * ${TREAD_GAIN.toFixed(2)} * (1.0 - wet) + wt * wet;
}
// A crater's height (in radii) at distance d from its centre (in radii): a bowl, deepest at
// the centre, and a raised rim around the hole.
float craterHeight(float d) {
  return -${CRATER_DEPTH.toFixed(2)} * (1.0 - smoothstep(0.0, 0.92, d)) + ${CRATER_RIM.toFixed(2)} * exp(-pow((d - 1.0) / 0.24, 2.0));
}
// The rut's height across the band at offset q (band half-widths), in units of its depth:
// -1 on the flat bottom, walls from 0.7 to 1.0, a raised rim (RIM 0.35) just outside.
float rutProfile(float q) {
  float a = abs(q);
  return -(1.0 - smoothstep(0.7, 1.0, a)) + 0.35 * smoothstep(0.95, 1.15, a) * (1.0 - smoothstep(1.2, 1.6, a));
}
`;

/** The wear albedo GLSL; `painted`: the painted ground's water and wetness are there (TEXTURE_PARS). */
function wearAlbedo(painted) {
  return /* glsl */ `
  gTrackWater = 0.0; gTrackGlint = 0.0; gTrackSheen = 0.0;
  {
    vec2 wp = vTerrain.xz;
    vec2 dpx = dFdx(wp), dpy = dFdy(wp); // outside the branches: derivatives need every pixel
    float mpp = max(length(dpx), length(dpy)); // metres per pixel
    gWearMpp = mpp;
    float ribRoom = smoothstep(${RIB_PX[0].toFixed(1)}, ${RIB_PX[1].toFixed(1)}, ${RIB_PERIOD.toFixed(2)} / max(mpp, 1e-4));
    gRibSharp = mix(1.0, ${RIB_SHARPEN.toFixed(2)}, ribRoom);
    vec2 wt = (wp - uWearGrid.xy) / uWearGrid.z;
    vec4 w = texture2D(uWear, wt / uWearSize);
    // Soot: burnt ground, near black, no relief; under the craters and tracks that follow.
    float soot = texture2D(uSoot, (wp - uSootGrid.xy) / (uSootGrid.z * uSootSize)).r;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.06, soot * 0.65);
    gWet *= 1.0 - soot; // burnt ground holds no puddles or glint
    gCraterShadow = 0.0;
    if (w.g > 0.004) {
      // A crater: G gives the distance from its centre in radii (wear_stamp.js CRATER_PROFILE).
      float cd = ${CRATER_PROFILE.outer.toFixed(2)} - w.g * ${(CRATER_PROFILE.outer - CRATER_PROFILE.core).toFixed(2)};
      // Lumps: two smooth octaves, one on a turned lattice (an axis-aligned value noise cut at
      // a threshold reads as square specks).
      vec2 cp = mat2(0.8, -0.6, 0.6, 0.8) * wp;
      float lump = tNoise(wp * 1.7 + 17.0) * 0.65 + tNoise(cp * 4.3 - 5.0) * 0.35;
      float vary = tNoise(wp / ${CRATER_VARY.toFixed(1)} + 23.0); // about one value per crater
      // The direction away from the centre: G falls along it (G's gradient over
      // CRATER_SLOPE_REACH metres, at least 1.5 texels, so it does not step from texel to texel).
      vec2 e = vec2(max(${CRATER_SLOPE_REACH.toFixed(2)}, 1.5 * uWearGrid.z), 0.0);
      vec2 out2 = -vec2(wearAt(wp + e.xy).g - wearAt(wp - e.xy).g, wearAt(wp + e.yx).g - wearAt(wp - e.yx).g);
      float ol = length(out2);
      vec2 dir = ol > 1e-4 ? out2 / ol : vec2(0.0);
      // The floor of a wide crater (a Condor's, #375) is flat in G: there is no direction there, so what goes by it fades out instead of stopping at a texel's edge.
      float leans = smoothstep(0.004, 0.05, ol);
      // Radial streaks: a noise on a circle around the crater (by direction only, no seam),
      // shifted per crater by the slow noise.
      float streak = tNoise(dir * 2.3 + vec2(vary * 9.0, 3.0)) * 0.6 + tNoise(dir * 5.2 + vec2(11.0, vary * 5.0)) * 0.4;
      streak = mix(0.5, streak, leans);
      vec3 ground = diffuseColor.rgb;
      // Thrown clods (about 0.3 m) on the rim and the apron, sparser outwards; faded out
      // before they would shrink to specks.
      float clodFade = 1.0 - smoothstep(0.09, 0.17, mpp);
      float cn = tNoise(cp * 3.1 + 3.0) * 0.6 + tNoise(cp * 7.3 - 11.0) * 0.4;
      float thr = 0.6 + 0.16 * smoothstep(1.0, 1.6, cd) - 0.08 * streak;
      float clod = smoothstep(thr, thr + 0.1, cn) * clodFade * smoothstep(0.78, 0.95, cd) * (1.0 - smoothstep(1.45, 1.62, cd));
      // Rim and apron: subsoil thrown out of the hole, lighter than the ground, most on the rim,
      // in streaks and patches outwards.
      float near = 1.0 - smoothstep(1.0, 1.5, cd + (lump - 0.5) * 0.25);
      float earth = mix(0.3, 0.9, smoothstep(0.3, 0.75, streak * 0.65 + lump * 0.35)) * mix(0.5, 1.0, near);
      vec3 thrown = mix(ground, uCraterEarth * (0.86 + 0.28 * lump), earth);
      // The bowl: churned earth, darker towards the middle, and a scorched centre.
      vec3 churned = mix(ground, uChurnEarth, 0.5) * mix(0.9, 0.62, 1.0 - smoothstep(0.2, 0.9, cd)) * (0.88 + 0.24 * lump);
      float scorch = (1.0 - smoothstep(0.15, 0.8, cd + (lump - 0.5) * 0.35 + (streak - 0.5) * 0.25)) * mix(0.55, 1.0, vary);
      vec3 burnt = mix(uScorchEdge, uScorchCore, 1.0 - smoothstep(0.15, 0.6, cd)) * (0.88 + 0.24 * lump);
      vec3 col = mix(mix(churned, burnt, scorch), thrown, smoothstep(0.76, 0.98, cd + (lump - 0.5) * 0.22));
      float cover = 1.0 - smoothstep(${CRATER_COVER[0].toFixed(2)}, ${CRATER_COVER[1].toFixed(2)}, cd + (lump - 0.5) * ${(2 * CRATER_COVER_JITTER).toFixed(2)});
      cover *= mix(1.0, smoothstep(0.2, 0.55, streak * 0.6 + lump * 0.4), smoothstep(1.0, 1.35, cd)); // the apron in patches, never a ring
      diffuseColor.rgb = mix(ground, col, cover) * mix(1.0, ${CRATER_CLOD_DARK.toFixed(2)}, clod);
      // Relief by the real sun: the profile's slope along the direction away from the centre,
      // so the bowl's far wall is lit, its near wall shaded and the rim catches the light.
      float zoomed = 1.0 - smoothstep(0.25, 0.6, mpp);
      if (ol > 1e-4) {
        float dh = (craterHeight(cd + 0.03) - craterHeight(cd - 0.03)) / 0.06;
        dh *= mix(1.0, (0.35 + 1.1 * lump) * (0.35 + 0.9 * streak), smoothstep(0.8, 0.95, cd)); // a lumpy, broken rim, not an even bead
        vec2 grad = dir * dh * leans * ${CRATER_RELIEF.toFixed(2)} * zoomed;
        terrainN = normalize(terrainN - vec3(grad.x, 0.0, grad.y));
      }
      // The bowl's own shadow: p the pixel (in radii from the centre), the line from it
      // towards the sun meets the rim at t (|p + t s| = 1); shaded where the rim stands
      // higher above the pixel than the sun at that distance.
      if (cd < 1.0) {
        float sl = max(length(uSunDir.xz), 1e-3);
        vec2 sd = uSunDir.xz / sl;
        vec2 p = dir * cd * leans;
        float ps = dot(p, sd);
        float t = -ps + sqrt(max(ps * ps - dot(p, p) + 1.0, 0.0));
        float rise = craterHeight(1.0) - craterHeight(cd);
        gCraterShadow = smoothstep(-0.03, 0.03, rise - t * uSunDir.y / sl) * cover * zoomed * (1.0 - smoothstep(0.85, 1.0, cd));
      }
    }
    if (w.r > 0.02) {
      const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
      // The four texels around the pixel: heading bin, offset across the band carried to this
      // pixel, churn, and their bilinear weights times cover.
      vec2 b = wt - 0.5;
      vec2 f = fract(b);
      ivec2 i0 = ivec2(floor(b)), mx = ivec2(uWearSize) - 1;
      // The deepest texel's R is the band's core: the unit's press, so the walls keep their depth to the edge.
      vec4 r4 = vec4(texelFetch(uWear, clamp(i0, ivec2(0), mx), 0).r, texelFetch(uWear, clamp(i0 + ivec2(1, 0), ivec2(0), mx), 0).r,
                     texelFetch(uWear, clamp(i0 + ivec2(0, 1), ivec2(0), mx), 0).r, texelFetch(uWear, clamp(i0 + 1, ivec2(0), mx), 0).r);
      float core = clamp(2.0 * max(max(r4.x, r4.y), max(r4.z, r4.w)) - 1.0, 0.0, 1.0);
      float press = clamp((core - 0.3) / 0.7, 0.0, 1.0);
      float bandHalf = mix(${PRESS_HALF[0].toFixed(2)}, ${PRESS_HALF[1].toFixed(2)}, press);
      float cover = w.r <= 0.5 ? w.r : 0.5 + (w.r - 0.5) / max(core, 0.3);
      float wet = clamp(w.a / max(cover, 1e-3), 0.0, 1.0) * (1.0 - soot);
      vec2 offs[4] = vec2[4](vec2(0.0), vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(1.0));
      float bins[4], qs[4], ws[4];
      float churn = 0.0, wAll = 0.0;
      for (int k = 0; k < 4; k++) {
        vec4 t = texelFetch(uWear, clamp(i0 + ivec2(offs[k]), ivec2(0), mx), 0);
        vec2 bw = mix(1.0 - f, f, offs[k]);
        ws[k] = bw.x * bw.y * t.r;
        wAll += ws[k];
        float code = floor(t.b * 255.0 + 0.5);
        float a = mod(code, 16.0);
        bins[k] = -1.0; qs[k] = 0.0;
        if (a > 0.5) {
          bins[k] = floor(code / 16.0);
          float ang = bins[k] * (PI / 16.0);
          vec2 centre = uWearGrid.xy + (floor(b) + offs[k] + 0.5) * uWearGrid.z;
          qs[k] = (a - 1.0) / ${(ACROSS_LEVELS - 1).toFixed(1)} * ${(2 * ACROSS_RANGE).toFixed(2)} - ${ACROSS_RANGE.toFixed(2)}
                + dot(wp - centre, vec2(-sin(ang), cos(ang))) / bandHalf;
        } else if (code > 0.5) {
          churn += ws[k];
        }
      }
      float churnShare = churn / max(wAll, 1e-4);
      // The tread per heading bin, at the bin's averaged offset across the band.
      vec3 tread = vec3(0.0);
      float wsum = 0.0, wMain = 0.0, qMain = 0.0, binMain = 0.0;
      for (int k = 0; k < 4; k++) {
        if (bins[k] < 0.0 || ws[k] <= 0.0) continue;
        bool seen = false;
        for (int m = 0; m < k; m++) if (bins[m] == bins[k] && ws[m] > 0.0) seen = true;
        if (seen) continue;
        // The bin's offset: the heaviest texel's, averaged only with texels that agree with
        // it (two parallel bands in one bin hold unrelated offsets; no phantom row between).
        float qRef = qs[k], wRef = ws[k];
        for (int m = k + 1; m < 4; m++) if (bins[m] == bins[k] && ws[m] > wRef) { wRef = ws[m]; qRef = qs[m]; }
        float wk = 0.0, qk = 0.0;
        for (int m = k; m < 4; m++) if (bins[m] == bins[k] && abs(qs[m] - qRef) < 0.6) { wk += ws[m]; qk += ws[m] * qs[m]; }
        qk /= max(wk, 1e-5);
        tread += wk * treadMix(bins[k], wet, wp, dpx, dpy, 0.5 + ${TREAD_Q.toFixed(2)} * qk);
        wsum += wk;
        if (wk > wMain) { wMain = wk; qMain = qk; binMain = bins[k]; }
      }
      vec3 mean = textureLod(uTread, vec2(0.5, 0.25), 6.0).rgb * ${TREAD_GAIN.toFixed(2)} * (1.0 - wet) + textureLod(uTread, vec2(0.5, 0.75), 6.0).rgb * wet;
      tread = wsum > 1e-4 ? tread / wsum : mean;
      float aq = abs(qMain);
      // How much one pass owns this pixel: where passes overlap, one pass's edge line and wall
      // must not run as a hairline across the other's floor.
      float own = wsum > 1e-4 ? pow(wMain / wsum, 2.0) : 0.0;
      // The rib phase along the main bin (regular, straight bars, as the board's): the gap
      // between two ribs holds the water and its edges the glints, antialiased by the pixel.
      float ribE = clamp(mpp / ${RIB_PERIOD.toFixed(2)}, 0.02, 0.25);
      float ribPh = fract(dot(wp, vec2(cos(binMain * PI / 16.0), sin(binMain * PI / 16.0))) / ${RIB_PERIOD.toFixed(2)});
      float ribGap = smoothstep(${RIB_GAP[0].toFixed(2)} - ribE, ${RIB_GAP[0].toFixed(2)} + ribE, ribPh) * (1.0 - smoothstep(${RIB_GAP[1].toFixed(2)} - ribE, ${RIB_GAP[1].toFixed(2)} + ribE, ribPh));
      float ribEdge = (1.0 - smoothstep(0.0, 2.0 * ribE, abs(ribPh - ${RIB_GAP[0].toFixed(2)}))) + (1.0 - smoothstep(0.0, 2.0 * ribE, abs(ribPh - ${RIB_GAP[1].toFixed(2)})));
      ribGap *= ribRoom; ribEdge *= ribRoom; // no stripes finer than a few pixels
      // Softness, depth and how strong the track is here.
      const vec4 SOFT_A = vec4(${TRACK_SOFTNESS.slice(0, 4).map((x) => x.toFixed(2)).join(', ')});
      const vec4 SOFT_B = vec4(${TRACK_SOFTNESS.slice(4).map((x) => x.toFixed(2)).join(', ')});
      float wsumG = max(dot(ga, vec4(1.0)) + dot(gb, vec4(1.0)), 1e-3);
      float soft = min(1.0, (dot(ga, SOFT_A) + dot(gb, SOFT_B)) / wsumG * ${glMix(PRESS_SOFT)});
      float grassShare = (ga.r + ga.g) / wsumG;
      float depth = clamp(max(soft * (0.7 + 0.6 * tNoise(wp / 8.0 + 31.0)), 0.9 * wet * ${glMix(PRESS_SHOW)}), 0.0, 1.0);
      float firm = 1.0 - max(smoothstep(0.25, 0.55, soft), wet);
      firm *= 1.0 - smoothstep(0.2, 0.7, churnShare); // churn is never faded to a whisper
      float light = mix(1.0, mix(${TRACK_LIGHTEST.toFixed(2)}, 1.0, smoothstep(0.2, 0.8, tNoise(wp / ${TRACK_LIGHT_NOISE.toFixed(1)} + 53.0))), firm);
      float softEdge = clamp(0.5 * mpp / uWearGrid.z, 0.04, 0.45);
      float cut = 0.5 + (tNoise(wp * 2.3) - 0.5) * 0.16 + (tNoise(wp * 1.1 + 13.0) - 0.5) * 0.5 * churnShare;
      float band = smoothstep(cut - softEdge, cut + softEdge, w.r);
      float strength = ${glMix(PRESS_SHOW)} * band * light * mix(1.0, mix(${TRACK_FAR.toFixed(2)}, 1.0, wet), smoothstep(${TRACK_FADE[0].toFixed(2)}, ${TRACK_FADE[1].toFixed(2)}, mpp));
      // Colour: a print in the ground's own colour, or the rut's painting.
      vec3 ground = diffuseColor.rgb;
      float ratio = dot(tread, LW) / max(dot(mean, LW), 1e-4);
      float boost = mix(1.0, mix(1.0, 2.0, smoothstep(0.02, 0.12, mpp)), ribRoom);
      float deepish = smoothstep(0.1, 0.7, depth);
      vec3 pressed = ground * mix(0.8, 0.58, deepish) * pow(clamp(ratio, 1e-3, 1.0), mix(0.35, 0.8, deepish) * boost);
      vec3 dev = tread - mean;
      vec3 rut = mean + min(dev, vec3(0.0)) * boost
               + max(dot(dev, LW), 0.0) * ${RIB_TOP_GAIN.toFixed(2)} * mix(1.0, boost, 0.5) * vec3(${RIB_TOP_TINT.map((x) => x.toFixed(2)).join(', ')});
      rut *= 1.0 - 0.45 * own * smoothstep(0.76, 0.9, aq) * (1.0 - smoothstep(0.97, 1.05, aq)); // the contact line inside each edge
      // A rut is never lighter than RUT_MAX_SHARE of the ground beside it (the board's ruts are
      // 0.53-0.73x): on light sand the tread painting alone would come out as bright as the sand.
      rut *= min(1.0, ${RUT_MAX_SHARE.toFixed(2)} * dot(ground, LW) / max(dot(mean, LW), 1e-4));
      float rutMix = smoothstep(0.45, 0.85, max(soft, 0.9 * wet)) * (1.0 - (1.0 - wet) * smoothstep(0.4, 0.7, grassShare));
      vec3 track = mix(pressed, max(rut, vec3(0.0)), rutMix);
      // Turning churn: turned-over earth from the ground, dark only in small clods.
      vec3 churnCol = mix(ground, uChurnEarth, 0.6) * 0.85 * (0.8 + 0.4 * tNoise(wp * 2.7 + 5.0));
      float clodFade = 1.0 - smoothstep(0.25, 0.45, 9.1 * mpp); // the 9/m clods would alias zoomed out
      churnCol *= mix(1.0, 0.5, smoothstep(0.66, 0.85, tNoise(wp * 9.1 + 3.0)) * clodFade) * mix(1.0, 0.7, wet);
      float churnMix = smoothstep(0.2, 0.7, churnShare);
      track = mix(track, churnCol, churnMix);
      // The rim of pushed-up earth beside a deep band is a little lighter.
      float rim = smoothstep(0.06, 0.3, w.r) * (1.0 - band) * mix(${RIM_LIFT[0].toFixed(2)}, ${RIM_LIFT[1].toFixed(2)}, wet) * (0.3 + depth) * light;
      diffuseColor.rgb = mix(ground * (1.0 + rim), track, strength);
      // Depth in light: the rut's profile across the band bends the normal along the bin's
      // cross direction (walls lit or shaded by the real sun, rims catching it); churn is lumpy.
      float relief = mix(0.03, 1.0, depth * depth * depth) * ${RUT_DEPTH.toFixed(3)} * ${glMix(PRESS_RELIEF)} * light * max(band, smoothstep(0.06, 0.3, w.r));
      if (wMain > 0.0) {
        float ang = binMain * (PI / 16.0);
        vec2 perp = vec2(-sin(ang), cos(ang));
        float dhdq = (rutProfile(qMain + 0.05) - rutProfile(qMain - 0.05)) / 0.1;
        vec2 grad = dhdq * perp / bandHalf * relief * (1.0 - churnMix) * mix(0.35, 1.0, own);
        terrainN = normalize(terrainN - vec3(grad.x, 0.0, grad.y));
      }
      if (churnMix > 0.0) {
        vec2 lump = vec2(tNoise(wp * 3.0) - tNoise(wp * 3.0 + vec2(0.33, 0.0)), tNoise(wp * 3.0) - tNoise(wp * 3.0 + vec2(0.0, 0.33)));
        terrainN = normalize(terrainN + vec3(lump.x, 0.0, lump.y) * 0.5 * churnMix * strength * mix(0.3, 1.0, depth));
      }
      // Wet ruts: the low parts (the tread's gaps, inside the band) hold water.
      // Water stands in the gaps between the ribs (the rib phase, not the painting's shapes),
      // inside the band, and only in its deepest parts: thin, dark strips between straight bars.
      float low = ribGap * (1.0 - smoothstep(0.7, 0.85, aq)) * (1.0 - churnMix);
      float wetRut = wet * strength * rutMix * (1.0 - churnMix); // churn holds no water and does not glint
      ${painted ? `
      float puddle = waterMask;
      float watery = clamp(puddle * 2.0 + smoothstep(0.35, 0.6, tNoise(wp / 7.0 + 91.0)) * smoothstep(0.25, 0.6, gWet + 0.4 * wet), 0.0, 1.0);
      float rutWater = wetRut * low * watery;
      // The track cuts a puddle it crosses as deep as it is pressed (a print on wet earth too),
      // and leaves only the thin dark rut water in its gaps.
      float kept = puddle * (1.0 - 0.85 * strength * smoothstep(0.3, 0.7, depth)) * (1.0 - strength * churnMix);
      float inRut = max(puddle * 0.5 * low * strength, rutWater) * (1.0 - churnMix);
      waterMask = max(kept, inRut);
      gRutShare = waterMask > 0.0 ? clamp(inRut / waterMask, 0.0, 1.0) * strength : 0.0;
      gTrackWater = wetRut * mix(0.35, 1.0, low) * (1.0 - rutWater);` : `
      gTrackWater = wetRut * mix(0.35, 1.0, low);`}
      gTrackGlint = wetRut * max(min(ribEdge, 1.0) * (1.0 - smoothstep(0.75, 0.95, aq)), smoothstep(0.65, 0.9, aq) * (1.0 - smoothstep(1.0, 1.3, aq)) * own);
      gTrackSheen = wetRut * (1.0 - smoothstep(0.6, 0.9, aq));
    }
  }
`;
}

/**
 * ground:light's wear (#89): soot, a crater's colours and a track pressed into the ground's own
 * colour, without the tread painting, relief, crater shadow, wet ruts or glints. The full
 * wearAlbedo made the ground shader too large for Adreno 5xx/6xx GPUs (OnePlus 7: 7 fps).
 */
const WEAR_ALBEDO_LIGHT = /* glsl */ `
  gTrackWater = 0.0; gTrackGlint = 0.0; gTrackSheen = 0.0; gCraterShadow = 0.0;
  {
    vec2 wp = vTerrain.xz;
    float mpp = max(length(dFdx(wp)), length(dFdy(wp))); // outside the branches
    gWearMpp = mpp;
    vec4 w = wearAt(wp);
    float soot = texture2D(uSoot, (wp - uSootGrid.xy) / (uSootGrid.z * uSootSize)).r;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.06, soot * 0.65);
    gWet *= 1.0 - soot;
    if (w.g > 0.004) {
      float cd = ${CRATER_PROFILE.outer.toFixed(2)} - w.g * ${(CRATER_PROFILE.outer - CRATER_PROFILE.core).toFixed(2)};
      float lump = tNoise(wp * 1.7 + 17.0);
      vec3 ground = diffuseColor.rgb;
      vec3 thrown = mix(ground, uCraterEarth * (0.86 + 0.28 * lump), 0.6 * (1.0 - smoothstep(1.0, 1.5, cd)));
      vec3 churned = mix(ground, uChurnEarth, 0.5) * mix(0.9, 0.62, 1.0 - smoothstep(0.2, 0.9, cd)) * (0.88 + 0.24 * lump);
      float scorch = 1.0 - smoothstep(0.15, 0.8, cd + (lump - 0.5) * 0.35);
      vec3 burnt = mix(uScorchEdge, uScorchCore, 1.0 - smoothstep(0.15, 0.6, cd));
      vec3 col = mix(mix(churned, burnt, scorch), thrown, smoothstep(0.76, 0.98, cd));
      float cover = 1.0 - smoothstep(${CRATER_COVER[0].toFixed(2)}, ${CRATER_COVER[1].toFixed(2)}, cd + (lump - 0.5) * ${(2 * CRATER_COVER_JITTER).toFixed(2)});
      diffuseColor.rgb = mix(ground, col, cover) * mix(1.0, 0.82, (1.0 - smoothstep(0.3, 1.0, cd)) * cover); // the bowl a little darker
    }
    if (w.r > 0.02) {
      float press = clamp((2.0 * w.r - 1.3) / 0.7, 0.0, 1.0); // the unit's weight (#352)
      float wet = clamp(w.a / clamp(2.0 * w.r, 1e-3, 1.0), 0.0, 1.0) * (1.0 - soot);
      const vec4 SOFT_A = vec4(${TRACK_SOFTNESS.slice(0, 4).map((x) => x.toFixed(2)).join(', ')});
      const vec4 SOFT_B = vec4(${TRACK_SOFTNESS.slice(4).map((x) => x.toFixed(2)).join(', ')});
      float soft = (dot(ga, SOFT_A) + dot(gb, SOFT_B)) / max(dot(ga, vec4(1.0)) + dot(gb, vec4(1.0)), 1e-3);
      float depth = clamp(max(soft * ${glMix(PRESS_SOFT)}, 0.9 * wet), 0.0, 1.0);
      float softEdge = clamp(0.5 * mpp / uWearGrid.z, 0.04, 0.45);
      float band = smoothstep(0.5 - softEdge, 0.5 + softEdge, w.r);
      float strength = ${glMix(PRESS_SHOW)} * band * mix(1.0, mix(${TRACK_FAR.toFixed(2)}, 1.0, wet), smoothstep(${TRACK_FADE[0].toFixed(2)}, ${TRACK_FADE[1].toFixed(2)}, mpp));
      vec3 ground = diffuseColor.rgb;
      vec3 track = ground * mix(0.85, 0.25, depth) * mix(1.0, 0.8, wet) * mix(1.0, 0.65, press); // no relief here: weight shows as a darker track, on hard ground too
      float rim = smoothstep(0.06, 0.3, w.r) * (1.0 - band) * mix(${RIM_LIFT[0].toFixed(2)}, ${RIM_LIFT[1].toFixed(2)}, wet) * (0.3 + depth);
      diffuseColor.rgb = mix(ground * (1.0 + rim), track, strength);
    }
  }
`;

const WEAR_LIGHT = /* glsl */ `
  reflectedLight.directDiffuse *= 1.0 - ${CRATER_SHADE.toFixed(2)} * gCraterShadow;
  if (gTrackWater + gTrackGlint + gTrackSheen > 0.01) {
    vec3 V = normalize(cameraPosition - vTerrain);
    float grazing = smoothstep(0.2, 0.7, 1.0 - V.y);
    vec3 film = uRutSky * mix(0.06, 0.18, grazing) * mix(0.5, 1.0, sunVis) * mix(0.75, 1.0, baked.g); // a sheen about as dark as the wet tread
    float cover = gTrackWater * mix(0.25, 0.4, grazing);
    reflectedLight.directDiffuse *= 1.0 - cover;
    reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, film, cover);
    // Glints from a coarse ripple (2.5 per metre, under 0.4 cycles a pixel at the default view)
    // and a fine one (9 per metre) that fades out before it would alias.
    float fine = 1.0 - smoothstep(0.25, 0.45, 9.0 * gWearMpp);
    vec2 rc = vTerrain.xz * 2.5, rf = vTerrain.xz * 9.0;
    vec3 rn = normalize(vec3((tNoise(rc) - 0.5) * 0.5 + (tNoise(rf) - 0.5) * 0.4 * fine, 1.0,
                             (tNoise(rc + 7.3) - 0.5) * 0.5 + (tNoise(rf + 7.3) - 0.5) * 0.4 * fine));
    float mask = smoothstep(0.4, 0.65, tNoise(vTerrain.xz * 1.7 + 3.1));
    // Warm thin highlights; the coarse ripple too fades once it nears 0.4 cycles a pixel.
    float glint = pow(max(dot(reflect(-V, rn), uSunDir), 0.0), ${GLINT.power.toFixed(1)}) * ${GLINT.gain.toFixed(2)} * mask
                * (1.0 - smoothstep(0.2, 0.4, 2.5 * gWearMpp));
    reflectedLight.directDiffuse += uSunColor * vec3(${GLINT.tint.map((x) => x.toFixed(2)).join(', ')}) * glint * sunVis * (gTrackGlint + 0.3 * gTrackWater);
    float sheen = pow(max(dot(reflect(-V, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 10.0) * 0.12;
    reflectedLight.directDiffuse += uSunColor * sheen * sunVis * gTrackSheen;
  }
`;

/** The wear map's GLSL (see above); `decalFade` lets a decal give way where a track or scorch lies. */
export const WEAR_GLSL = {
  pars: WEAR_PARS,
  albedo: wearAlbedo,
  light: WEAR_LIGHT,
  // A decal goes where a deep or wet track lies, and keeps about half under a faint print
  // (A / R stands in for the depth the decal shader does not know).
  decalFade: /* glsl */ `
  { vec4 wd = wearAt(vTerrain.xz); float wdWet = clamp(wd.a / clamp(2.0 * wd.r, 1e-3, 1.0), 0.0, 1.0);
    decal.a *= (1.0 - smoothstep(0.35, 0.65, wd.r) * mix(0.55, 1.0, wdWet)) * (1.0 - smoothstep(0.02, 0.3, wd.g)); }
`,
};

/** Uniforms of the wear GLSL besides the wear map's own (wear_map.js uniforms). */
function wearUniforms(wear) {
  return {
    ...wear.uniforms,
    uScorchCore: { value: new THREE.Color(SCORCH_CORE) },
    uScorchEdge: { value: new THREE.Color(SCORCH_EDGE) },
    uRutSky: { value: new THREE.Color(RUT_SKY) },
    uChurnEarth: { value: new THREE.Color(CHURN_EARTH) },
    uCraterEarth: { value: new THREE.Color(CRATER_EARTH) },
  };
}

/** The standing-water field (water_field.js) as an RG texture over the height grid. */
function waterTexture(field) {
  return dataTexture(field.data, field.nx, field.nz, THREE.RGFormat, THREE.UnsignedByteType);
}

const NO_PATH_DIR = new Uint8Array([128, 128, 0, 255]); // weight 0: the path texture as painted

/** The level's path-direction map (path_dir.js) as an RGBA texture; a neutral texel without one. */
function pathDirTexture(level) {
  const m = level.pathDir;
  return m ? dataTexture(m.data, m.nx, m.nz, THREE.RGBAFormat, THREE.UnsignedByteType)
    : dataTexture(NO_PATH_DIR, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
}

/** Linear multiplier that turns colour `base` into `hex`. */
function tintOf(hex, base) {
  const c = new THREE.Color(hex);
  return new THREE.Vector3(c.r / base.r, c.g / base.g, c.b / base.b);
}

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

/** The meshes of the rim (rim_strips.js): four strips round the level, at its own heights. */
function rimStrips(level, material, patches) {
  return rimStripData(level, patches).map(({ positions, indices }, k) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `terrain rim ${k}`;
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    return mesh;
  });
}

/**
 * The mean paint of the level's outermost EDGE_RING metres at its west end (x low) and its east end (x high), as two flat
 * colours (FIELD_ALBEDO): the ground's flat colours by their weights, times `gain` (the painted ground is a little darker).
 * The ring is the top of the rim, not its face, so it is thin.
 */
const EDGE_RING = 1.5, EDGE_GAIN = 1;
export function edgeColours(level, colours, gain = 1) {
  const g = level.ground, w = Math.max(1, Math.round(EDGE_RING / g.cell));
  const rgb = GROUND.map((n) => new THREE.Color(colours[n]));
  const end = (x0) => {
    const sum = new Float64Array(8);
    for (let z = 0; z < g.nz; z++) for (let x = x0; x < x0 + w; x++) for (let k = 0; k < 8; k++) sum[k] += g.data[(z * g.nx + x) * 8 + k];
    const total = sum.reduce((a, b) => a + b, 0) || 1, out = new THREE.Color(0, 0, 0);
    rgb.forEach((c, k) => { out.r += c.r * sum[k] / total; out.g += c.g * sum[k] / total; out.b += c.b * sum[k] / total; });
    return out.multiplyScalar(gain);
  };
  return [end(0), end(g.nx - w)];
}

/** On a level with a `field`: the ground's maps go on mirrored beside the level (FIELD_PARS). Before their first upload. */
function mirrorOutside(uniforms) {
  for (const k of ['uHeight', 'uGroundA', 'uGroundB', 'uBake', 'uWater', 'uPathDir']) {
    const t = uniforms[k]?.value;
    if (t) t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping;
  }
}

/** The height the texture stores as 0: the middle of the level's range, in whole metres. */
export const heightOffsetOf = ({ min, max }) => Math.round((min + max) / 2);
/** The height texture's half floats: heights less `offset`. Hashed for the far bake by what it returns (tools/textures/ground_far_inputs.mjs). */
export function encodeHeights(data, offset) {
  const half = new Uint16Array(data.length);
  for (let i = 0; i < half.length; i++) half[i] = halfFloatBits(data[i] - offset);
  return half;
}

/** The GPU copies of the level's grids, made from the Level arrays. */
function makeTextures(level, heightOffset) {
  const h = level.height;
  const half = encodeHeights(h.data, heightOffset);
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
 * @param {object|null} ground the painted ground layers (textures.js loadGroundTextures), or
 *   null for flat colours per channel (textures:low)
 * @param {{wear?: object|null, far?: boolean, groundShadow?: object|null}} options `wear`: the wear map (wear_map.js createWearMap) whose
 *   tracks and scorch the ground draws (WEAR_GLSL), or none; `far`: make the second material that draws the level's
 *   far bake when zoomed out (groundFar:baked, #213; painted ground only); it is used once setFar() brought the bake;
 *   `groundShadow`: the stage's ground shadow mask (groundShadow:mask, #214), read by the ground and the decals, or none
 * @returns {{group: THREE.Group, uniforms: object, update(camera, focus?): void,
 *   rebuildTextures(): void, heightRange: {min, max}, wear: object|null}}
 */
export function createTerrainView(level, renderer, quality = {}, ground = null, { wear = null, far = false, groundShadow = null } = {}) {
  if (!renderer.capabilities.isWebGL2) throw new Error('This browser has no WebGL 2, which the game needs.');
  const range = heightRange(level);
  // Half floats keep about 3 significant digits: store the height around the middle of the
  // range, so the largest stored value (and its step) is as small as it can be.
  const heightOffset = heightOffsetOf(range);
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
    uGroundColors: { value: GROUND.map((name) => new THREE.Color(groundColorsOf(level)[name])) },
    uRings: { value: new THREE.Vector2() },
    uStripRect: { value: Array.from({ length: MAX_STRIP_RECTS }, () => new THREE.Vector4(1e9, 1e9, -1e9, -1e9)) },
    uStripStep: { value: Array.from({ length: MAX_STRIP_RECTS }, () => new THREE.Vector2(1, 1)) },
    uStripN: { value: 0 },
  };
  const gridOverlay = createGridOverlay(level); // the debug grid (?grid), built when first switched on
  Object.assign(uniforms, gridOverlay.uniforms);
  const water = ground ? buildWaterField(level) : null;
  if (ground) {
    const flat = uniforms.uGroundColors.value;
    const grass = flat[0];
    Object.assign(uniforms, {
      uLayers: { value: makeGroundTexture(ground) },
      uTexScale: { value: GROUND.map((c) => 1 / TEXTURE_METRES[c]) },
      uContrast: { value: GROUND.map((c) => groundContrastOf(level)[c]) },
      uSaturation: { value: GROUND.map((c) => TEXTURE_SATURATION[c]) },
      uVariant: { value: ground.variant.slice() },
      // Each layer (variants too) scaled so its mean is its channel's flat colour.
      uBalance: { value: Array.from({ length: 16 }, (_, layer) => {
        if (layer >= ground.layers) return new THREE.Vector3(1, 1, 1);
        const channel = layer < GROUND.length ? layer : ground.variant.indexOf(layer);
        return balance(ground.means[layer], flat[channel]);
      }) },
      uGrassDry: { value: tintOf(GRASS_DRY_TINT, grass) },
      uGrassLush: { value: tintOf(GRASS_LUSH_TINT, grass) },
      uMoss: { value: new THREE.Color(MOSS_COLOR) },
      uWater: { value: waterTexture(water) },
      uSkyZenith: { value: new THREE.Color(WATER_ZENITH) },
      uSkyGrazing: { value: new THREE.Color(WATER_GRAZING) },
      uPathDir: { value: pathDirTexture(level) },
      uPathGrid: { value: level.pathDir ? new THREE.Vector4(level.minX, level.minZ, level.pathDir.cell, 0) : new THREE.Vector4(0, 0, 1, 0) },
      uPathSize: { value: level.pathDir ? new THREE.Vector2(level.pathDir.nx, level.pathDir.nz) : new THREE.Vector2(1, 1) },
    });
  }

  if (groundShadow) {
    Object.assign(uniforms, groundShadow.uniforms);
    groundShadow.setGround(uniforms, !!level.field);
  }
  if (wear) Object.assign(uniforms, wearUniforms(wear));
  const farOn = !!(far && ground); // the bake is the painted ground's albedo: nothing to stand in for with flat colours
  let farBake = null; // ground_far.js loadGroundFar's result, once setFar() brought it
  if (farOn) { // one grey texel until then, so the far programs can be compiled behind the loading screen (prewarm)
    uniforms.uGroundFar = { value: dataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType) };
    uniforms.uFarGrid = { value: new THREE.Vector4(0, 0, 1, 1) };
  }

  const turned = !!level.camera, field = !!level.field; // a turned view, and ground beside the level (above)
  if (turned) uniforms.uViewTurn = { value: new THREE.Vector2(1, 0) };
  if (field) {
    const [w, e] = level.ground ? edgeColours(level, groundColorsOf(level), EDGE_GAIN) : [new THREE.Color(0.4, 0.4, 0.3), new THREE.Color(0.4, 0.4, 0.3)];
    uniforms.uEdgeColorW = { value: w }; uniforms.uEdgeColorE = { value: e };
  }
  if (field) uniforms.uLevelRect = { value: new THREE.Vector4(level.minX, level.minZ, level.minX + level.width, level.minZ + level.depth) };
  if (field) mirrorOutside(uniforms);

  const light = quality.ground === 'light';
  /** The ground's material: the full painted (or flat) albedo, or with `farAlbedo` the far bake's (#213). Light, water, wear, grid and haze alike. */
  /** `rim`: null, 'strip' (the rim's own mesh, RIM_STRIP_MAIN) or 'sunk' (the clipmap with the rim sunk, RIM_DROP_GLSL). */
  function makeMaterial(farAlbedo, rim = null) {
    const m = new THREE.MeshLambertMaterial();
    if (rim === 'strip') { m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = (field ? '#define TERRAIN_FIELD\n' : '') + (rim === 'sunk' ? 'uniform vec4 uLevelRectV;\n' : '') + VERTEX_PARS + shader.vertexShader
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);')
        .replace('#include <begin_vertex>', rim === 'strip' ? RIM_STRIP_MAIN : VERTEX_MAIN + (rim === 'sunk' ? RIM_DROP_GLSL : ''));
      const pars = farAlbedo ? FAR_PARS
        : (ground && (quality.textures === 'lite' || light) ? '#define GROUND_LITE\n' : '') + (ground && light ? '#define GROUND_LIGHT\n' : '') + (ground ? TEXTURE_PARS : '');
      const albedo = farAlbedo ? (turned ? turnedGround().far : ALBEDO_FAR) : ground ? (turned ? turnedGround().painted : ALBEDO_PAINTED) : ALBEDO_FLAT;
      shader.fragmentShader = GRID_PARS + FRAGMENT_PARS + (groundShadow ? GROUND_SHADOW_PARS : '') + FLAT_PARS + (turned ? TURN_PARS : '') + pars + (field ? FIELD_PARS : '') + (wear ? WEAR_PARS : '') + shader.fragmentShader
        .replace('#include <color_fragment>', ALBEDO_BEGIN + (field ? FIELD_NORMAL : '') + albedo + (field ? FIELD_ALBEDO : '') + (wear ? (light ? WEAR_ALBEDO_LIGHT : wearAlbedo(!!ground)) : ''))
        .replace('#include <lights_fragment_begin>', (field ? FIELD_LIGHT : (l) => l)(groundShadow ? TERRAIN_GLSL.lightMask : LIGHT) + (ground ? (turned ? turnedGround().water : WATER) : '') + (wear && !light ? WEAR_LIGHT : ''))
        .replace('#include <lights_fragment_maps>', '')
        .replace('#include <lights_fragment_end>', '')
        .replace('#include <opaque_fragment>', GRID_MAIN + '#include <opaque_fragment>');
      if (field) shader.fragmentShader = swapped(shader.fragmentShader, [['#include <clipping_planes_fragment>', FIELD_SKIP], ['#include <fog_fragment>', '#include <fog_fragment>' + FIELD_END]]); // applyHaze fills the fog chunk in after this
    };
    m.customProgramCacheKey = () => (farAlbedo ? 'terrain grid far' : ground ? 'terrain grid painted' : 'terrain grid flat') + (quality.textures === 'lite' && !farAlbedo ? ' lite' : '') + (light ? ' light' : '') + (wear ? ' wear' : '') + (groundShadow ? ' mask' : '') + (turned ? ' turned' : '') + (field ? ' field' : '') + (rim ? ` rim ${rim}` : '');
    applyHaze(m);
    return m;
  }
  const detail = (field && TERRAIN_DETAIL_FIELD[quality.detail]) || TERRAIN_DETAIL[quality.detail] || TERRAIN_DETAIL.high;
  const rimOn = field && detail === TERRAIN_DETAIL_FIELD[quality.detail]; // the coarse clipmap: the rim has a mesh of its own
  const patches = rimOn ? featurePatches(level) : [];
  if (rimOn) {
    uniforms.uLevelRectV = uniforms.uLevelRect;
    stripRects(level, patches).forEach(([ax, az, bx, bz, sx, sz], k) => { // the lattice steps as rimStripData lays them
      uniforms.uStripRect.value[k].set(ax, az, bx, bz);
      uniforms.uStripStep.value[k].set((bx - ax) / Math.max(1, Math.round((bx - ax) / sx)), (bz - az) / Math.max(1, Math.round((bz - az) / sz)));
      uniforms.uStripN.value = k + 1;
    });
  }
  const material = makeMaterial(false, rimOn ? 'sunk' : null);
  const farMaterial = farOn ? makeMaterial(true, rimOn ? 'sunk' : null) : null;
  const rimMaterial = rimOn ? makeMaterial(false, 'strip') : null;
  const rimFarMaterial = rimOn && farOn ? makeMaterial(true, 'strip') : null;
  const grid = buildTerrainGrid(detail.quads, detail.levels);
  uniforms.uRings.value.set(detail.quads, detail.levels);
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
  group.add(mesh); // the sea is water_view.js
  const rimMeshes = rimOn ? rimStrips(level, rimMaterial, patches) : [];
  for (const r of rimMeshes) group.add(r);

  const minSpacing = h.cell * detail.cells;
  const ray = new THREE.Vector3();
  const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
  const farSwitch = createFarSwitch(FAR_SWITCH[field ? 'field' : light ? 'light' : 'full']); // groundFar:baked (#213; #228 a level with a field has a finer bake)
  const forward = new THREE.Vector3();
  const buffer = new THREE.Vector2();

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
      n: detail.quads, levels: detail.levels, baseSpacing: h.cell, minSpacing, originX: level.minX, originZ: level.minZ,
    });
    uniforms.uPlace.value.set(place.x, place.z, place.spacing);
    if (farBake) {
      const far = farSwitch.update(finestPixel(camera) / farBake.meta.texel);
      mesh.material = far ? farMaterial : material;
      for (const r of rimMeshes) r.material = far && rimFarMaterial ? rimFarMaterial : rimMaterial;
    }
  }

  /**
   * The narrow side, in metres, of the finest ground pixel in view (groundFar, #213): the drawing buffer's pixel at
   * the nearest view depth of the ground under the screen's bottom edge (the perspective's closest ground; nine
   * points of it, each met with the level's real height: within 7 % of a scan of the whole screen on island_03, which FAR_SWITCH.full allows for). The camera does not roll, so a pixel's
   * width on the ground is its view depth times the pixel's angle, on any slope; its other side is longer,
   * except on steep faces turned to the camera (over about 30 degrees), where the bake is a little soft (#213: rock faces).
   * No allocations: scalars and the module's vectors.
   */
  function finestPixel(camera) {
    renderer.getDrawingBufferSize(buffer);
    const pxAngle = 2 * Math.tan((camera.fov * Math.PI) / 360) / (camera.zoom * Math.max(1, buffer.y));
    camera.getWorldDirection(forward);
    let depth = Infinity;
    for (let i = -4; i <= 4; i++) {
      ray.set(i / 4, -1, 0.5).unproject(camera).sub(camera.position).normalize();
      const t = groundHit(camera.position, ray);
      if (t < Infinity) depth = Math.min(depth, t * ray.dot(forward));
    }
    return depth < Infinity ? depth * pxAngle : Infinity;
  }

  /** Distance along the unit ray `d` from `o` to the level's ground (bilinear heights, the lowest height outside it), or Infinity. No closures: called every frame. */
  function groundHit(o, d) {
    if (d.y >= -1e-6) return Infinity;
    const t0 = Math.max(0, (range.max - o.y) / d.y), t1 = (range.min - o.y) / d.y;
    let a = t0, b = t1;
    for (let k = 1; k <= 32; k++) { // march to the first point below the ground
      const t = t0 + ((t1 - t0) * k) / 32;
      if (o.y + d.y * t - groundAt(o.x + d.x * t, o.z + d.z * t) <= 0) { b = t; break; }
      a = t;
    }
    for (let k = 0; k < 12; k++) { // and halve in to it
      const m = (a + b) / 2;
      if (o.y + d.y * m - groundAt(o.x + d.x * m, o.z + d.z * m) > 0) a = m; else b = m;
    }
    return b;
  }

  /** The level's height at a world point, bilinear on the height grid (outside it range.min, on a level with a field the edge's). */
  function groundAt(x, z) {
    let u = (x - level.minX) / h.cell, v = (z - level.minZ) / h.cell;
    if (field) { u = Math.min(Math.max(u, 0), h.nx - 1); v = Math.min(Math.max(v, 0), h.nz - 1); }
    if (!(u >= 0 && v >= 0 && u <= h.nx - 1 && v <= h.nz - 1)) return range.min;
    const i = Math.min(Math.floor(u), h.nx - 2), j = Math.min(Math.floor(v), h.nz - 2);
    const fu = u - i, fv = v - j, d = h.data, n = h.nx;
    const a = d[j * n + i] + (d[j * n + i + 1] - d[j * n + i]) * fu;
    const b = d[(j + 1) * n + i] + (d[(j + 1) * n + i + 1] - d[(j + 1) * n + i]) * fu;
    return a + (b - a) * fv;
  }

  /**
   * The far bake arrived (after the first frame, main.js): `bake` is ground_far.js loadGroundFar's result, `texture` its
   * uploaded texture (makeGroundFarTexture). The next update() may draw it, also when already zoomed out.
   */
  function setFar(bake, texture) {
    if (!farOn) return;
    const m = bake.meta;
    uniforms.uGroundFar.value.dispose();
    uniforms.uGroundFar.value = texture;
    uniforms.uFarGrid.value.set(m.minX, m.minZ, 1 / (m.width * m.texel), 1 / (m.height * (m.texelZ ?? m.texel)));
    farBake = bake;
  }

  /** The far bake's state for the debug panel: null until it arrived, else {inUse, ratio (finest pixel in bake texels), bytes, block, width, height}. */
  function farInfo() {
    if (!farBake) return null;
    const c = farBake.compressed;
    return { inUse: farSwitch.inUse, ratio: farSwitch.texels, bytes: c.mipmaps.reduce((n, l) => n + l.data.length, 0), block: `${c.blockX}x${c.blockY}`, width: c.width, height: c.height };
  }

  /** Turns a define (TERRAIN_GRID) on or off on `m`, recompiling only on a change. */
  function setDefineOn(m, name, on) {
    // The define's value is '' (falsy), so test for the key, not the value: reading the value
    // made a grid that was on look off, and switching it off then did nothing.
    if (on === (name in (m.defines ?? {}))) return;
    const d = { ...(m.defines ?? {}) };
    if (on) d[name] = ''; else delete d[name];
    m.defines = d;
    m.needsUpdate = true;
  }
  /** The same define on both materials (the far one too, groundFar:baked), so the switch keeps the overlays. */
  function setDefine(name, on) {
    setDefineOn(material, name, on);
    if (farMaterial) setDefineOn(farMaterial, name, on);
    for (const m of [rimMaterial, rimFarMaterial]) if (m) setDefineOn(m, name, on);
  }

  /** The variants prewarm.js (#117) compiles before they are needed, each {root, on(), off()}: with a far bake, the far material, drawn on the mesh while compiled. */
  const prewarmVariants = [];
  if (farMaterial) { // the far program, compiled before the bake is there: the mesh draws it while compiled
    let drawn = null;
    prewarmVariants.push({ root: mesh, on() { drawn = mesh.material; mesh.material = farMaterial; }, off() { mesh.material = drawn; } });
  }

  for (const m of [rimFarMaterial].filter(Boolean)) { // the strips' far program, compiled behind the loading screen too
    let drawn = null;
    prewarmVariants.push({ root: rimMeshes[0], on() { drawn = rimMeshes[0].material; rimMeshes[0].material = m; }, off() { rimMeshes[0].material = drawn; } });
  }

  /** The way the camera looks (view_yaw.js), for the ground's projection; nothing on a level without `camera`. */
  function setViewYaw(yaw) {
    if (!turned) return;
    const a = viewAxes(yaw);
    uniforms.uViewTurn.value.set(a.rx, -a.rz); // cos and sin
  }

  /** Switches the debug grid overlay (grid_overlay.js) on or off; one shader recompile each way. */
  function setGrid(on) {
    on = !!on;
    if (on) gridOverlay.prepare();
    setDefine('TERRAIN_GRID', on);
  }

  /** Remakes every texture from the Level arrays (after a lost WebGL context). */
  function rebuildTextures() {
    const fresh = makeTextures(level, heightOffset);
    for (const [key, name] of [['height', 'uHeight'], ['groundA', 'uGroundA'], ['groundB', 'uGroundB'], ['bake', 'uBake']]) {
      uniforms[name].value.dispose();
      uniforms[name].value = fresh[key];
    }
    if (ground) {
      uniforms.uLayers.value.dispose();
      uniforms.uLayers.value = makeGroundTexture(ground);
      uniforms.uWater.value.dispose();
      uniforms.uWater.value = waterTexture(water);
      uniforms.uPathDir.value.dispose();
      uniforms.uPathDir.value = pathDirTexture(level);
    }
    if (farBake) {
      uniforms.uGroundFar.value.dispose();
      uniforms.uGroundFar.value = makeGroundFarTexture(farBake, field);
    }
    if (field) mirrorOutside(uniforms);
    gridOverlay.rebuild();
  }

  return { group, mesh, material, farMaterial, uniforms, update, rebuildTextures, setViewYaw, setGrid, heightRange: range, wear, groundShadow, prewarmVariants, setFar, farSwitch, farInfo };
}
