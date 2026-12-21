// The hangar's light and materials (#272). The painted hangar is lit by the bright overcast day through the big door at the back
// and by the hall's daylight from above (the render script's day rig, tools/blender/render/render_unit.py and
// art/brand-v2/render/render_unit-park.patch: the door 10 x 7 m, 34000 W; the hall 6 x 10 m at 11.5 m, 450 W x 1.8; a fill from
// the open hall behind the camera, 90 W x 1.8 squared; the walls and the floor's bounce). Here those area lights are worked out per
// pixel (the Lambert irradiance of a rectangle, a GGX highlight from its nearest point), in linear light, as Cycles saw them; so a
// unit has the painting's cool daylight from the door at the back, its dark running gear and the sheen on its top faces.
//
// The units use the game's own material (render/tank_view.js createTankMaterial: mask, camo zones, numbers, emblem plates) with
// the light block swapped for the hangar's, and with uniform objects of their own: nothing the battle shares (camo tones, the side
// logos, the haze, the fog of war) is read or written here.

import * as THREE from 'three';
import { createTankMaterial } from '../../render/tank_view.js';
import { lidTone } from '../../render/camo_tones.js';
import { KEYLINE_DARK, STICKER_GRID, STICKER_INK } from '../../ui/logos.js';
import { STICKERS, stickerCells } from '../data/looks.js';
import { DOOR, TABLE } from './frames.js';

const lin = (hex) => new THREE.Color(hex); // three converts sRGB hex to linear
const DAYLIGHT = [0.93, 0.97, 1.0], COOL = [0.85, 0.9, 1.0];
/** Area lights: radiance W/(m2 sr) = power / (pi * area), from the render script; four corners each. */
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const radiance = (watts, area, c) => new THREE.Vector3(...c).multiplyScalar(watts / (Math.PI * area));
const HALL = { x: TABLE.x + 3, z: TABLE.z - 6, y: 11.5, w: 6, d: 10 };
export const LIGHTS = {
  door: { L: radiance(34000, 70, DAYLIGHT), q: [v3(DOOR.x0, DOOR.y0, DOOR.z), v3(DOOR.x1, DOOR.y0, DOOR.z), v3(DOOR.x1, DOOR.y1, DOOR.z), v3(DOOR.x0, DOOR.y1, DOOR.z)] },
  hall: { L: radiance(450 * 1.8, 60, COOL), q: [v3(HALL.x - 3, HALL.y, HALL.z - 5), v3(HALL.x + 3, HALL.y, HALL.z - 5), v3(HALL.x + 3, HALL.y, HALL.z + 5), v3(HALL.x - 3, HALL.y, HALL.z + 5)] },
  fill: { L: radiance(90 * 3.24, 40, COOL), q: [v3(-4, 1.8, 4.6), v3(4, 1.8, 4.6), v3(4, 4.2, 3.4), v3(-4, 4.2, 3.4)] },
};
/** The floor's shadow: the share of its light the door and the hall give, as the catcher showed it (0.7 of the shadow, the rest filled). */
export const SHADE = { value: new THREE.Vector3(0.45, 0.15, 0.55) };
/** The same on the turntable's top: the design's top is a shadow catcher close under the unit, so it darkens more (fitted to J03a, J04e). */
export const SHADE_TOP = { value: new THREE.Vector3(0.6, 0.15, 0.6) };
/** The floor's bounce (its radiance under the hall's light) and the walls' and roof's grey light round the unit. */
const BOUNCE = 0.21, ENV = [0.05, 0.058, 0.068];
/** The hall's air over the units (the render script's day haze) and the share of it. */
export const HAZE = { colour: [0.62, 0.66, 0.70], k: 0.04 };
/** The running gear sits in the hull's shade (#207, the owner): darker and not metallic. */
const TRACK_K = 0.38;
/** The units a little brighter than the lights alone give: measured against the design's pictures (J03a, hull and parked units). */
const UNIT_GAIN = 1.25;

/** The light uniforms every hangar material shares (one set for the stage). */
export function createLightUniforms() {
  const u = {};
  for (const [name, l] of Object.entries(LIGHTS)) {
    u[`uL_${name}`] = { value: l.L.clone() };
    u[`uQ_${name}`] = { value: l.q.map((p) => p.clone()) };
  }
  u.uBounce = { value: BOUNCE };
  u.uEnv = { value: new THREE.Vector3(...ENV) };
  u.uHaze = { value: new THREE.Vector4(...HAZE.colour, HAZE.k) };
  u.uGlow = { value: 0 }; // the amber of a missing model, 0..1
  return u;
}

/** GLSL: sRGB to linear and back. */
const SRGB_PARS = /* glsl */ `
vec3 hangarSrgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 hangarLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
`;

/** GLSL: the hangar's light at a point. `hangarLight(P, N, V, albedo, rough, metal, doorVis, hallVis)` -> linear radiance. */
export const LIGHT_PARS = /* glsl */ `
uniform vec3 uL_door, uL_hall, uL_fill;
uniform vec3 uQ_door[4], uQ_hall[4], uQ_fill[4];
uniform float uBounce;
uniform vec3 uEnv;
uniform vec4 uHaze;
// The form factor vector of a quad seen from P (Lambert: irradiance = pi * L * dot(N, F) with the quad above the horizon).
vec3 hangarQuad(vec3 P, vec3 q[4]) {
  vec3 F = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec3 a = normalize(q[i] - P), b = normalize(q[(i + 1) % 4] - P);
    float x = clamp(dot(a, b), -0.9999, 0.9999), th = acos(x);
    F += cross(a, b) * (th / sin(th));
  }
  F *= 0.5 / 3.14159265;
  vec3 c = 0.25 * (q[0] + q[1] + q[2] + q[3]) - P;
  return dot(F, c) < 0.0 ? -F : F;
}
// Irradiance with a soft horizon: a quad half below the surface gives about half (the sphere approximation of the clipped polygon).
float hangarClip(vec3 F, vec3 N) {
  float f = length(F);
  if (f < 1e-6) return 0.0;
  float c = dot(F / f, N), s = sqrt(clamp(f, 1e-4, 1.0));
  if (c >= s) return f * c;
  if (c <= -s) return 0.0;
  return f * (c + s) * (c + s) / (4.0 * s);
}
// A GGX highlight from the quad's point nearest the mirror ray (Karis' representative point, the roughness widened by its size).
vec3 hangarSheen(vec3 P, vec3 N, vec3 V, vec3 q[4], vec3 L, float a, vec3 F0) {
  vec3 R = reflect(-V, N);
  vec3 c = 0.25 * (q[0] + q[1] + q[2] + q[3]);
  vec3 eu = q[1] - q[0], ev = q[3] - q[0];
  vec3 n = normalize(cross(eu, ev));
  float t = dot(c - P, n) / (abs(dot(R, n)) < 1e-4 ? 1e-4 : dot(R, n));
  vec3 hit = t > 0.0 ? P + R * t : c;
  vec3 d = hit - q[0];
  float su = clamp(dot(d, eu) / dot(eu, eu), 0.0, 1.0), sv = clamp(dot(d, ev) / dot(ev, ev), 0.0, 1.0);
  vec3 toL = q[0] + eu * su + ev * sv - P;
  float dist = length(toL);
  vec3 l = toL / dist;
  float nl = max(dot(N, l), 0.0), nv = max(dot(N, V), 1e-3);
  if (nl <= 0.0) return vec3(0.0);
  float area = length(cross(eu, ev));
  float a2 = clamp(a + 0.5 * sqrt(area) / dist * 0.5, 0.0, 1.0);
  vec3 h = normalize(l + V);
  float nh = max(dot(N, h), 0.0), k = a2 * a2;
  float D = k / (3.14159265 * pow(nh * nh * (k - 1.0) + 1.0, 2.0)) * (a * a) / k; // energy kept: the wider lobe is lower
  float vis = 0.5 / (nl * (nv * (1.0 - a) + a) + nv * (nl * (1.0 - a) + a));
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - max(dot(V, h), 0.0), 5.0);
  float omega = area * max(abs(dot(n, l)), 0.05) / (dist * dist);
  return D * vis * F * L * nl * omega;
}
vec3 hangarLight(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float metal, float doorVis, float hallVis) {
  vec3 E = 3.14159265 * (uL_door * hangarClip(hangarQuad(P, uQ_door), N) * doorVis
    + uL_hall * hangarClip(hangarQuad(P, uQ_hall), N) * hallVis
    + uL_fill * hangarClip(hangarQuad(P, uQ_fill), N));
  float below = 0.5 - 0.5 * N.y;
  float lift = smoothstep(0.0, 1.6, P.y + 0.1); // under a hull the floor is in its shade and gives back little
  E += 3.14159265 * (uBounce * below * mix(0.35, 1.0, lift) + uEnv * (1.0 - below) * hallVis);
  vec3 diffuse = albedo * (1.0 - metal) / 3.14159265 * E;
  float a = rough * rough;
  vec3 F0 = mix(vec3(0.028), albedo, metal);
  vec3 sheen = hangarSheen(P, N, V, uQ_door, uL_door, a, F0) * doorVis + hangarSheen(P, N, V, uQ_hall, uL_hall, a, F0) * hallVis;
  float nv = max(dot(N, V), 0.0);
  vec3 env = (F0 + (1.0 - F0) * pow(1.0 - nv, 5.0) * (1.0 - rough * 0.7)) * uEnv * 1.3;
  return diffuse + sheen + env;
}
${SRGB_PARS}// The hall's air over a colour: the render script lays it over the finished (sRGB) picture, so here too.
vec3 hangarAir(vec3 c) { return hangarLinear(mix(hangarSrgb(c), uHaze.rgb, uHaze.a)); }
`;

// The tank shader's light block, from the sun term to the sky term (render/tank_view.js TANK_LIGHT), replaced by the hangar's.
const TANK_TAIL = /float sunAmount = [\s\S]*?reflectedLight\.indirectDiffuse = diffuseColor\.rgb \* skyTerm;/;
const UNIT_LIGHT = /* glsl */ `
  float hangarDoor = 1.0, hangarHall = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
    hangarDoor = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
    hangarHall = getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
  #endif
  float hangarPart = floor(vHangarPart + 0.5);
  vec4 hangarMask = uHasMask > 0.5 ? texture2D(uMask, vTankUv) : vec4(0.0, 0.5, 0.0, 1.0);
  float hangarChip = smoothstep(0.55, 0.8, hangarMask.b) * vTankPaint.x;
  float hangarPlate = vTankPlate.x >= 0.0 && vTankPlate.x < 3.0 || vTankPlate.x >= 4.0 ? 1.0 : 0.0;
  float hangarRough = mix(0.86 - 0.12 * hangarMask.g, 0.38, hangarChip);
  float hangarMetal = hangarChip * 0.8;
  if (hangarPart == 1.0) { hangarRough = 0.88; hangarMetal = 0.0; diffuseColor.rgb *= ${TRACK_K.toFixed(2)}; }
  if (hangarPart == 5.0) { hangarRough = 0.42; hangarMetal = 0.75; }
  if (hangarPart == 4.0) hangarRough = 0.9;
  hangarRough = mix(hangarRough, 0.5, hangarPlate * vTankPaint.x);
  // The design softens the baked occlusion of the paint a little (vertex colour ^ 0.75): Cycles adds its own.
  diffuseColor.rgb *= mix(vec3(1.0), pow(max(vColor.rgb, vec3(0.04)), vec3(-0.25)), vTankPaint.x);
  vec3 hangarV = normalize(cameraPosition - vTankP);
  vec3 hangarN = faceforward(tankN, -hangarV, tankN);
  reflectedLight.directDiffuse = hangarLight(vTankP, hangarN, hangarV, diffuseColor.rgb, hangarRough, hangarMetal, hangarDoor, hangarHall) * ${UNIT_GAIN.toFixed(2)} + uHangarGlow;
  reflectedLight.indirectDiffuse = vec3(0.0);
`;

/** The per-stage look of the units: camo tones, the sticker, the emblem texture. Shared by every hangar unit material, never by the battle's. */
export function createLookUniforms() {
  return {
    uPaint: { value: lin('#4a5a3e') }, uCamo1: { value: lin('#3f4c51') }, uCamo2: { value: lin('#21282a') },
    uLid: { value: lin(lidTone(['#4a5a3e', '#3f4c51', '#21282a'])) }, // the Viper's launcher box (#326)
    uEmblem: { value: stickerCells(STICKERS[0].id).mono }, uLogo: { value: lin(STICKER_INK) }, uKeyline: { value: lin(KEYLINE_DARK) }, uFlag: { value: lin(STICKER_INK) },
    uEmblems: { value: null }, uEmblemGrid: { value: new THREE.Vector2(...STICKER_GRID) }, uLogoOn: { value: 0 }, // the stickers' atlas, once loaded (hangar.js)
    uSticker: { value: stickerCells(STICKERS[0].id).colour }, uLookOn: { value: 1 }, uLookShape: { value: 0 }, // #275: the sticker in full colour on the plates that face up; the look's pattern on what has no camo bands
  };
}

/**
 * A unit's material for the hangar: render/tank_view.js createTankMaterial with the hangar's light, its look `look`
 * (createLookUniforms), the stage's `light` (createLightUniforms), and no battle state. `fade` {value}: 1 drawn, below 1 dithered away.
 */
export function unitMaterial({ kind, mask, digits, look, light, fade, glow }) {
  const m = createTankMaterial({}, 0, mask, digits, { kind }); // no atlas here: the look's comes with `look` (never the battle's emblems)
  const own = m.userData.own;
  for (const k of ['uEmblem', 'uLogo', 'uKeyline', 'uFlag', 'uEmblems', 'uEmblemGrid', 'uLogoOn', 'uSticker', 'uLookOn', 'uLookShape']) own[k] = look[k];
  // the look's tones (#275, as tank_view.js does in a battle): by the mask on a kind with camo bands, as the pattern on the others' base zone
  [own.uLook0, own.uLook1, own.uLook2] = [look.uPaint, look.uCamo1, look.uCamo2];
  if (own.uCamoPattern.value === 0) [own.uPaint, own.uCamo1, own.uCamo2] = [look.uPaint, look.uCamo1, look.uCamo2];
  if (kind === 'atgm') own.uLid = look.uLid;
  own.uAlbedo = { value: new THREE.Vector3(1, 1, 1) };
  // both faces: the lod1 models' front wheels are wound the wrong way round (light_lod1: only thin arcs of them showed); the light
  // uses faceforward, so a back face is lit as a front one
  m.side = THREE.DoubleSide;
  own.uFade = fade;
  const before = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    Object.assign(shader.uniforms, light, {
      uHazeMax: { value: new THREE.Vector2(0, 0) }, uFogAmt: { value: 0 }, uLiveShadowFade: { value: 1 }, uHangarGlow: glow,
    });
    shader.vertexShader = 'varying float vHangarPart;\n' + shader.vertexShader.replace('vTankUv = uv;', 'vTankUv = uv;\n    vHangarPart = _part;');
    if (!TANK_TAIL.test(shader.fragmentShader)) throw new Error('hangar: the tank shader has no light block to replace');
    shader.fragmentShader = `varying float vHangarPart;\nuniform vec3 uHangarGlow;\n${LIGHT_PARS}` + shader.fragmentShader
      .replace(TANK_TAIL, UNIT_LIGHT)
      .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = hangarAir(gl_FragColor.rgb);\n#include <colorspace_fragment>');
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => `hangar|${key()}`;
  return m;
}

// ---------------------------------------------------------------------------
// The turntable's steel, the shaft, the pit and the painted floor (ShaderMaterials, the same light)

const NOISE = /* glsl */ `
float hHash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float hNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hHash(i), hHash(i + vec3(1, 0, 0)), f.x), mix(hHash(i + vec3(0, 1, 0)), hHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hHash(i + vec3(0, 0, 1)), hHash(i + vec3(1, 0, 1)), f.x), mix(hHash(i + vec3(0, 1, 1)), hHash(i + 1.0), f.x), f.y), f.z);
}
float hFbm(vec3 p, int n) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { if (i >= n) break; s += a * hNoise(p); p *= 2.03; a *= 0.5; } return s / (1.0 - pow(0.5, float(n))); }
`;

const LOCAL_VERTEX = /* glsl */ `
varying vec3 vP, vN, vL;
void main() {
  vec4 l = vec4(position, 1.0);
  vec3 n = normal;
  #ifdef USE_INSTANCING
    l = instanceMatrix * l; n = mat3(instanceMatrix) * n; // the bolts
  #endif
  vec4 w = modelMatrix * l;
  vP = w.xyz; vN = normalize(mat3(modelMatrix) * n); vL = l.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * Old, hard-used steel for the rim, the ring and the bolts (#208, the owner: "not the first tank to drive on it"): dark grimy steel, rust
 * blooms, the hangar's concrete dust over most of it, circular scratches worn bright in a few bands (render_unit.py steel_material).
 * `kind`: 'steel', 'pit' (the gap's dark floor), 'shaft' (the lift's wall under the ring, with a hazard edge below the lip).
 */
export function steelMaterial(light, kind = 'steel', occ = null) {
  return new THREE.ShaderMaterial({
    uniforms: { ...light, ...(occ && { uOcc: occ.texture, uOccRect: occ.rect, uOcc2: occ.parked, uOccRect2: occ.parkedRect, uParkedK: occ.parkedK, uShade: SHADE }) },
    defines: { KIND: { steel: 0, pit: 1, shaft: 2 }[kind], OCC: occ ? 1 : 0 },
    vertexShader: LOCAL_VERTEX,
    fragmentShader: /* glsl */ `
      ${LIGHT_PARS}
      ${NOISE}
      uniform float uGlow;
      #if OCC
        uniform sampler2D uOcc, uOcc2;
        uniform vec4 uOccRect, uOccRect2;
        uniform vec3 uShade;
        uniform float uParkedK;
      #endif
      varying vec3 vP, vN, vL;
      void main() {
        vec3 o = vL; // the part's own space: its origin is the turntable's middle, y up
        float r = length(o.xz);
        vec3 col; float rough = 0.82, metal = 0.0;
        #if KIND == 1
          col = vec3(0.012, 0.012, 0.011) * (0.8 + 0.4 * hNoise(o * 3.0)); rough = 0.9;
        #elif KIND == 2
          // dark steel plates with rows of bolt heads and rust runs (J04h's picture); the hazard edge of the spec a hand's width under the ring
          float turn = atan(o.z, o.x);
          float stripe = step(0.5, fract(turn * 48.0 / 6.2831853 + o.y * 1.6));
          float band = step(-0.62, o.y) * (1.0 - step(-0.48, o.y));
          vec3 wall = vec3(0.016, 0.016, 0.017) * (0.7 + 0.6 * hFbm(o * vec3(2.0, 0.6, 2.0), 3));
          wall = mix(wall, vec3(0.05, 0.02, 0.008), 0.7 * smoothstep(0.55, 0.72, hFbm(o * vec3(3.0, 0.35, 3.0), 3))); // rust runs down
          float seam = 1.0 - smoothstep(0.0, 0.012, abs(fract((o.y + 0.7) / 1.4) - 0.5) * 1.4 - 0.69); // the plates' joins, 1.4 m apart
          wall *= 1.0 - 0.5 * seam;
          vec2 cell = vec2((fract(turn * 64.0 / 6.2831853) - 0.5) * 0.46, (fract((o.y + 0.78) / 0.7 + 0.5) - 0.5) * 0.7); // metres: 64 round, a row each 0.7 m from 0.78 m down
          float bolt = 1.0 - smoothstep(0.034, 0.05, length(cell));
          wall = mix(wall, vec3(0.3, 0.29, 0.27), bolt * step(o.y, -0.62));
          col = mix(wall, mix(vec3(0.02), vec3(0.45, 0.3, 0.02), stripe), band);
          rough = mix(0.85, 0.5, bolt);
        #else
          float scratch = smoothstep(0.75, 0.95, 0.5 + 0.5 * sin(r * 377.0 + 6.0 * hNoise(o * 4.0)));
          float bright = scratch * smoothstep(0.55, 0.7, hFbm(o * 0.6, 2));
          col = mix(vec3(0.011, 0.0105, 0.01), vec3(0.05, 0.048, 0.045), smoothstep(0.3, 0.7, hFbm(o * 1.2, 4)));
          col = mix(col, vec3(0.2, 0.2, 0.195), bright);
          float rust = smoothstep(0.42, 0.56, hFbm(o * 1.6, 3)) * smoothstep(0.3, 0.55, hFbm(o * 9.0, 5));
          col = mix(col, vec3(0.13, 0.042, 0.01), rust);
          col = mix(col, vec3(0.006), smoothstep(0.52, 0.62, hFbm(o * 0.9, 3)));
          float dust = smoothstep(0.46, 0.6, hFbm(o * 1.1, 6));
          col = mix(col, vec3(0.09, 0.085, 0.075), dust);
          rough = mix(mix(0.9, 0.55, bright), 0.95, dust);
          metal = mix(mix(mix(0.1, 0.4, bright), 0.0, rust), 0.0, dust);
        #endif
        vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
        N = faceforward(N, -V, N);
        float deep = smoothstep(-3.0, -0.2, vP.y); // down the shaft the daylight fades
        vec3 c = hangarLight(vP, N, V, col, rough, metal, deep, deep) * mix(0.15, 1.0, deep);
        #if OCC
          // the ring lies in the floor: the units' soft shadows on the floor darken it as they darken the concrete
          vec3 oc = min(texture2D(uOcc, (vP.xz - uOccRect.xy) * uOccRect.z).rgb + texture2D(uOcc2, (vP.xz - uOccRect2.xy) * uOccRect2.z).rgb * uParkedK, vec3(1.0));
          c *= 1.0 - clamp(dot(uShade, oc), 0.0, 0.95);
        #endif
        #if KIND != 0
          c += vec3(1.0, 0.55, 0.12) * uGlow * 0.35 * (1.0 - smoothstep(0.0, 1.6, abs(vP.y + 0.3))); // the amber glow in the gap, dying out down the shaft
        #endif
        gl_FragColor = vec4(hangarAir(c), 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

/**
 * The painted floor, and the turntable's top. The floor draws the picture at its own place on the screen, darkened where a unit takes
 * the light (`occ`: the soft shadows, R the door's share, G the hall's), so spin 0 is the picture itself. The top (`top`) takes the
 * picture's detail from where the point stood before the disc turned and sank, under the picture's broad light where it is now
 * (render_unit.py turn_floor), and fades into the shaft as it sinks.
 */
export function floorMaterial({ plate, blur, occ, top = false, spin, lift, plateMatrix }) {
  return new THREE.ShaderMaterial({
    uniforms: { uPlate: { value: plate }, uBlur: { value: blur }, uOcc: occ.texture, uOccRect: occ.rect, uOcc2: occ.parked, uOccRect2: occ.parkedRect, uParkedK: occ.parkedK, uSpin: spin, uLift: lift, uShade: top ? SHADE_TOP : SHADE, uPlateVP: { value: plateMatrix } },
    defines: { TOP: top ? 1 : 0 },
    vertexShader: LOCAL_VERTEX,
    fragmentShader: /* glsl */ `
      ${SRGB_PARS}
      uniform sampler2D uPlate, uBlur, uOcc, uOcc2;
      uniform vec4 uOccRect, uOccRect2; // minX, minZ, 1/size
      uniform float uParkedK; // the parked units shown (1) or faded out (0)
      uniform float uSpin, uLift;
      uniform vec3 uShade; // how dark the door's, the hall's and the air's shadow make the floor
      uniform mat4 uPlateVP;
      varying vec3 vP, vN, vL;
      vec2 onPlate(vec3 p) { vec4 c = uPlateVP * vec4(p, 1.0); return c.xy / c.w * 0.5 + 0.5; }
      void main() {
        vec3 p = vec3(vP.x, 0.0, vP.z);
        vec3 c;
        #if TOP == 1
          vec2 d = p.xz - vec2(${TABLE.x.toFixed(2)}, ${TABLE.z.toFixed(2)});
          float cs = cos(uSpin), sn = sin(uSpin);
          vec3 rest = vec3(${TABLE.x.toFixed(2)} + d.x * cs - d.y * sn, 0.0, ${TABLE.z.toFixed(2)} + d.x * sn + d.y * cs);
          vec3 at = texture2D(uPlate, onPlate(p)).rgb;
          vec3 broad = texture2D(uBlur, onPlate(p)).rgb, broadRest = texture2D(uBlur, onPlate(rest)).rgb;
          c = texture2D(uPlate, onPlate(rest)).rgb / max(broadRest, vec3(0.004)) * broad;
          c = mix(c, at, step(abs(uSpin), 1e-5)); // at rest exactly the picture
          c *= mix(1.0, 0.12, smoothstep(0.0, 3.5, uLift));
        #else
          c = texture2D(uPlate, onPlate(p)).rgb;
        #endif
        vec3 o1 = texture2D(uOcc, (p.xz - uOccRect.xy) * uOccRect.z).rgb;
        vec3 o2 = texture2D(uOcc2, (p.xz - uOccRect2.xy) * uOccRect2.z).rgb;
        vec3 o = min(o1 + o2 * uParkedK, vec3(1.0));
        // the catcher's shadow (render_unit.py: the light the unit takes from the floor, 0.7 of it), laid over the sRGB picture as there
        c = hangarLinear(hangarSrgb(c) * (1.0 - clamp(dot(uShade, o), 0.0, 0.7) * (1.0 - smoothstep(0.3, 2.5, uLift * float(TOP)))));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
