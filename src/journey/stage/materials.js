// The hangar's light on its units (#272, #407). The hall itself has its light baked in (hall.js); the units move in it, so theirs is worked
// out per pixel from the same lamps as four big ones: the day through the roller door (as far as it is open), the lamps over the lift,
// the floods and windows on the left wall (the key: it lights the side the first view shows) and the floods on the right. Each is the
// Lambert irradiance of a rectangle and a GGX highlight from its nearest point, in linear light; the walls and the floor give the rest.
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
export const HALL = { x: TABLE.x, z: TABLE.z + 0.5, y: 8.2, w: 4.6, d: 9 };
const wall = (x, y0, y1, z0, z1) => [v3(x, y0, z0), v3(x, y0, z1), v3(x, y1, z1), v3(x, y1, z0)];
export const LIGHTS = {
  door: { L: radiance(30000, 70, DAYLIGHT), q: [v3(DOOR.x0, DOOR.y0, DOOR.z), v3(DOOR.x1, DOOR.y0, DOOR.z), v3(DOOR.x1, DOOR.y1, DOOR.z), v3(DOOR.x0, DOOR.y1, DOOR.z)] },
  hall: { L: new THREE.Vector3(4.2, 4.4, 4.6), q: [v3(HALL.x - HALL.w / 2, HALL.y, HALL.z - HALL.d / 2), v3(HALL.x + HALL.w / 2, HALL.y, HALL.z - HALL.d / 2), v3(HALL.x + HALL.w / 2, HALL.y, HALL.z + HALL.d / 2), v3(HALL.x - HALL.w / 2, HALL.y, HALL.z + HALL.d / 2)] },
  fill: { L: new THREE.Vector3(6.9, 6.3, 5.4), q: wall(-6.2, 3.6, 7.4, 4, -15) },
  side: { L: new THREE.Vector3(3.7, 3.2, 2.6), q: wall(21, 3.6, 7.4, 4, -15) },
};
/** The floor's bounce (its radiance under the lamps) and the walls' and roof's grey light round the unit. */
const BOUNCE = 0.2, ENV = [0.13, 0.142, 0.156];
/** The day comes in as far as the roller door is open (0..1): on the units, and a little on the walls' light round them. */
export function setDoor(light, open) {
  light.uL_door.value.copy(LIGHTS.door.L).multiplyScalar(open);
  for (const [name, more] of [['fill', 0.4], ['hall', 0.25], ['side', 0.3]]) light[`uL_${name}`].value.copy(LIGHTS[name].L).multiplyScalar(1 + more * (1 - open)); // shut, the eye opens up to the lamps: no unit in the dark
  light.uEnv.value.set(...ENV).multiplyScalar(1.15 + 0.2 * open);
}
/** The hall's air over the units (the render script's day haze) and the share of it. */
export const HAZE = { colour: [0.62, 0.66, 0.70], k: 0.02 };
/** The running gear sits in the hull's shade (#207, the owner): darker and not metallic. */
const TRACK_K = 0.38;
/** The units against the lights alone: how much brighter, and their share of the daylight (all of it made what faces the door pale, #439). */
const UNIT_GAIN = 1.7, UNIT_DAY = 0.4;
/**
 * The units' gloss and picture curve (#439): `sheen` the share of the lamps' highlight, `env` of the hall's reflection (both shaded by the baked
 * occlusion: the same grey everywhere made the paint pale), `knee` where bright sides start to roll off (they clipped to white by the
 * door), `rich` how much further a colour goes from its grey.
 */
const UNIT_LOOK = { sheen: 0.55, env: 1.0, knee: 0.35, rich: 1.2 };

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
  u.uUnit = { value: new THREE.Vector2(UNIT_GAIN, UNIT_DAY) };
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
uniform vec3 uL_door, uL_hall, uL_fill, uL_side;
uniform vec3 uQ_door[4], uQ_hall[4], uQ_fill[4], uQ_side[4];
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
vec3 hangarDiffuse(vec3 P, vec3 N, vec3 albedo, float metal, float doorVis, float hallVis) {
  vec3 E = 3.14159265 * (uL_door * hangarClip(hangarQuad(P, uQ_door), N) * doorVis
    + uL_hall * hangarClip(hangarQuad(P, uQ_hall), N) * hallVis
    + uL_fill * hangarClip(hangarQuad(P, uQ_fill), N)
    + uL_side * hangarClip(hangarQuad(P, uQ_side), N));
  float below = 0.5 - 0.5 * N.y;
  float lift = smoothstep(0.0, 1.6, P.y + 0.1); // under a hull the floor is in its shade and gives back little
  E += 3.14159265 * (uBounce * below * mix(0.35, 1.0, lift) + uEnv * (1.0 - below) * hallVis);
  return albedo * (1.0 - metal) / 3.14159265 * E;
}
vec3 hangarLight(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float metal, float doorVis, float hallVis) {
  vec3 diffuse = hangarDiffuse(P, N, albedo, metal, doorVis, hallVis);
  float a = rough * rough;
  vec3 F0 = mix(vec3(0.028), albedo, metal);
  vec3 sheen = hangarSheen(P, N, V, uQ_door, uL_door, a, F0) * doorVis + hangarSheen(P, N, V, uQ_hall, uL_hall, a, F0) * hallVis
    + hangarSheen(P, N, V, uQ_fill, uL_fill, a, F0) * 0.7;
  float nv = max(dot(N, V), 0.0);
  vec3 env = (F0 + (1.0 - F0) * pow(1.0 - nv, 5.0) * (1.0 - rough * 0.7)) * uEnv * 1.3;
  return diffuse + sheen + env;
}
${SRGB_PARS}// The hall's air over a colour: the render script lays it over the finished (sRGB) picture, so here too.
vec3 hangarAir(vec3 c) { return hangarLinear(mix(hangarSrgb(c), uHaze.rgb, uHaze.a)); }
`;

// The tank shader's light block, from the sun term to the sky term (render/tank_view.js TANK_LIGHT), replaced by the hangar's.
const TANK_TAIL = /float sunAmount = [\s\S]*?reflectedLight\.indirectDiffuse = diffuseColor\.rgb \* skyTerm;/;
const UNIT_PARS = /* glsl */ `
uniform vec2 uUnit; // brighter by, the share of the daylight
// The gloss of a unit: the lamps' highlights and the hall mirrored in the paint, light from above and dark from the floor; open 0..1: how free the point lies.
vec3 hangarGloss(vec3 P, vec3 N, vec3 V, vec3 albedo, float rough, float metal, float doorVis, float hallVis, float open) {
  float a = rough * rough;
  vec3 F0 = mix(vec3(0.028), albedo, metal);
  vec3 sheen = hangarSheen(P, N, V, uQ_door, uL_door, a, F0) * doorVis + hangarSheen(P, N, V, uQ_hall, uL_hall, a, F0) * hallVis
    + hangarSheen(P, N, V, uQ_fill, uL_fill, a, F0) * 0.7;
  float up = smoothstep(-0.5, 0.7, reflect(-V, N).y);
  vec3 F = F0 + max(vec3(1.0 - rough) - F0, vec3(0.0)) * pow(1.0 - max(dot(N, V), 0.0), 5.0); // rough paint mirrors little at a flat angle
  return (sheen * ${UNIT_LOOK.sheen.toFixed(2)} + F * uEnv * (${(1.3 * UNIT_LOOK.env).toFixed(2)} * mix(0.15, 1.0, up) * mix(0.4, 1.0, hallVis))) * open;
}
// Bright sides roll off by their strongest channel, so they keep their colour; then a little further from grey.
vec3 hangarCurve(vec3 c) {
  c = max(mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, ${UNIT_LOOK.rich.toFixed(2)}), vec3(0.0));
  float m = max(c.r, max(c.g, c.b)), k = ${UNIT_LOOK.knee.toFixed(2)};
  return m > k ? c * (k + (1.0 - k) * (1.0 - exp((k - m) / (1.0 - k)))) / m : c;
}
`;
/**
 * How much of each lamp's light lies on a point (hangarClip of hangarQuad), worked out per corner of a triangle and not per pixel (#495): four
 * lamps of four sides per pixel were a third of the whole frame on an Adreno 642L. The lamps are big and far, so between two corners it hardly differs.
 */
const CORNER_PARS = /* glsl */ `varying vec4 vHangarE; // door, hall, fill, side
`;
const CORNER_MAIN = /* glsl */ `
  { vec3 cornerN = faceforward(vTankN, vTankP - cameraPosition, vTankN);
    vHangarE = vec4(hangarClip(hangarQuad(vTankP, uQ_door), cornerN), hangarClip(hangarQuad(vTankP, uQ_hall), cornerN), hangarClip(hangarQuad(vTankP, uQ_fill), cornerN), hangarClip(hangarQuad(vTankP, uQ_side), cornerN)); }
`;
const perCorner = (glsl) => ['door', 'hall', 'fill', 'side'].reduce((all, name, i) => all.replace(`hangarClip(hangarQuad(P, uQ_${name}), N)`, `vHangarE.${'xyzw'[i]}`), glsl);
/** Silent plates (#450) fold into one point, so that a unit without a `discard` can be drawn: see unitMaterial's `solid`. */
const NO_PLATES = 'if (vTankPlate.x > -0.5) gl_Position = vec4(0.0, 0.0, 0.0, 1.0);';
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
  float hangarRough = mix(0.7 - 0.12 * hangarMask.g, 0.36, hangarChip);
  float hangarMetal = hangarChip * 0.8;
  if (hangarPart == 1.0) { hangarRough = 0.88; hangarMetal = 0.0; diffuseColor.rgb *= ${TRACK_K.toFixed(2)}; }
  if (hangarPart == 5.0) { hangarRough = 0.42; hangarMetal = 0.75; }
  if (hangarPart == 4.0) hangarRough = 0.9;
  hangarRough = mix(hangarRough, 0.5, hangarPlate * vTankPaint.x);
  // The design softens the baked occlusion of the paint a little (vertex colour ^ 0.75): Cycles adds its own.
  diffuseColor.rgb *= mix(vec3(1.0), pow(max(vColor.rgb, vec3(0.04)), vec3(-0.25)), vTankPaint.x);
  vec3 hangarV = normalize(cameraPosition - vTankP);
  vec3 hangarN = faceforward(tankN, -hangarV, tankN);
  // how free the point lies: the paint's baked occlusion, the running gear in the hull's shade, and under the hull
  float hangarOpen = (hangarPart == 1.0 ? 0.35 : mix(0.8, dot(vColor.rgb, vec3(0.3333)), vTankPaint.x)) * mix(0.35, 1.0, smoothstep(0.0, 1.6, vTankP.y + 0.1));
  hangarDoor *= uUnit.y;
  vec3 hangarLit = hangarDiffuse(vTankP, hangarN, diffuseColor.rgb, hangarMetal, hangarDoor, hangarHall)
    + hangarGloss(vTankP, hangarN, hangarV, diffuseColor.rgb, hangarRough, hangarMetal, hangarDoor, hangarHall, hangarOpen);
  reflectedLight.directDiffuse = hangarCurve(hangarLit * uUnit.x) + uHangarGlow;
  reflectedLight.indirectDiffuse = vec3(0.0);
`;

/** The per-stage look of the units: camo tones, the sticker, the emblem texture. Shared by every hangar unit material, never by the battle's. */
export function createLookUniforms() {
  return {
    uPaint: { value: lin('#4a5a3e') }, uCamo1: { value: lin('#3f4c51') }, uCamo2: { value: lin('#21282a') },
    uLid: { value: lin(lidTone(['#4a5a3e', '#3f4c51', '#21282a'])) }, // the Viper's launcher box (#326)
    uEmblem: { value: stickerCells(STICKERS[0].id).mono }, uLogo: { value: lin(STICKER_INK) }, uKeyline: { value: lin(KEYLINE_DARK) }, uFlag: { value: lin(STICKER_INK) },
    uEmblems: { value: null }, uEmblemGrid: { value: new THREE.Vector2(...STICKER_GRID) }, uLogoOn: { value: 0 }, // the stickers' atlas, once loaded (hangar.js)
    uSticker: { value: stickerCells(STICKERS[0].id).colour }, uLookOn: { value: 1 }, uLookShape: { value: 0 }, // #275: the sticker in full colour where STICKERS_AT puts it (tank_view.js, #450); the look's pattern on what has no camo bands
  };
}

/**
 * A unit's material for the hangar: render/tank_view.js createTankMaterial with the hangar's light, its look `look`
 * (createLookUniforms), the stage's `light` (createLightUniforms), and no battle state. `fade` {value}: 1 drawn, below 1 dithered away.
 * `fine`: the lamps' light per pixel (the laptop), else per corner. `solid`: for a unit that is all there (fade 1) and whose plates are silent.
 * It looks the same but has no `discard`, and only without one can a graphics chip leave out what lies behind (#495: twice the frame rate).
 */
export function unitMaterial({ kind, mask, digits, look, light, fade, glow, fine = true, solid = false }) {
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
    let pars = LIGHT_PARS;
    if (!fine) {
      pars = CORNER_PARS + perCorner(LIGHT_PARS);
      shader.vertexShader = CORNER_PARS + LIGHT_PARS + shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>\n${CORNER_MAIN}`);
    }
    if (solid) shader.vertexShader = shader.vertexShader.replace(/\}\s*$/, `  ${NO_PLATES}\n}`);
    if (!TANK_TAIL.test(shader.fragmentShader)) throw new Error('hangar: the tank shader has no light block to replace');
    shader.fragmentShader = `varying float vHangarPart;\nuniform vec3 uHangarGlow;\n${pars}${UNIT_PARS}` + shader.fragmentShader
      .replace(TANK_TAIL, UNIT_LIGHT)
      .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = hangarAir(gl_FragColor.rgb);\n#include <colorspace_fragment>');
    if (solid) shader.fragmentShader = shader.fragmentShader.replace(/\bdiscard;/g, '{}');
  };
  const key = m.customProgramCacheKey;
  m.customProgramCacheKey = () => `hangar|${fine ? 'pixel' : 'corner'}|${solid ? 'solid|' : ''}${key()}`;
  return m;
}
