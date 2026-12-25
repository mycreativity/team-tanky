// Combat on screen: shells in flight, muzzle flashes, explosions, splashes, the smoke where
// a unit burnt out, craters and scorch marks in the ground. Driven by plain data only (shells,
// events), so the sandbox and the online game (Task 9, the server's snapshots) draw
// the same way; nothing here reads the match object.
//
// The look (wiki Art-Look-And-Feel, boards r4-A and r6-B; anti-goals: no cartoon effects, no
// comic flashes, no bouncing debris):
//   - A shell is a small dark slug with a short faint trail behind it, flying in a straight
//     line from its muzzle to its end over its flight time (combat_fx.js tracerAt). Widths
//     are in screen pixels, so it reads at every zoom.
//   - A shot: a brief warm flash just ahead of the muzzle, along the gun, and a puff of light
//     grey smoke (the shot event's x, y, z is the muzzle: RULES muzzleForward along the
//     turret, muzzleHeight above the ground).
//     A Scorpion's launch (story 01) also throws a few brown dust puffs on the ground behind its pod (combat_fx.js
//     emitBackblast, counts by the preset like a blast's); its rockets fly an arc with a smoke trail like the Hornet's.
//     A Bison, a Jackal or a Lynx (issue #146) also leaves a small grey wisp at the muzzle that drifts up and lingers
//     (combat_fx.js emitShotSmoke, SHOT_SMOKE.kinds), the same for all three.
//     A Beetle's (issue #143; its shells and shot events carry `lob`) is a small flame up along its tube and a grey puff
//     that hangs (combat_fx.js emitMortarShot); its round is a dark slug with the faintest thread behind it (TRACER.lob),
//     no smoke trail. The truck dips from the recoil (tank_view.js, tank_pose.js recoilDip).
//   - A Heron's (#179) and a Rhino's (#180) shells are told by their shooter's kind (kinds.js shot 'howitzer', 'breaker'; hit and miss events carry
//     none, so the view remembers it by shell id): the Heron's a dark shell on its low arc (TRACER.howitzer), the Rhino's a fat slow one (TRACER.breaker).
//   - A hit, a miss on land and whatever is destroyed: an explosion from a film (#359: blast_film.js), as large as what it stands for (blast_sizes.js),
//     that throws out metal bits or clods (combat_fx.js BLASTS hit, burst, wreck, soil, rubble) and, from a heavy unit up, large pieces (blast_debris.js); they
//     arc back down and are gone where they land. A miss on land throws up earth and hardly any fire, sized by its crater (the 'crater' event that
//     follows it: a heavy gun's miss throws more); a miss in the water a white column of spray. A shell that strikes where one as large just burst strikes sparks
//     only, so that a gun that fires fast does not pile up clouds. Where a unit or a building stood, small flames and dark smoke go on
//     (blast_fires.js), and then it only smokes (PLUME; #294: no wreck is left).
//   - Until the film has loaded (setFilm, soon after the first frame) all of these are particles: a fireball of soft discs with a hot core, a glare on the
//     ground and a column of dark smoke or dust (BLASTS tank, glance, ground, lob, howitzer, breach, destroyed; COLUMN).
//   - A crater event stamps the crater into the wear map (wear_map.js stampCrater; the
//     terrain draws the burnt bowl and the raised rim). syncCraters(craters) stamps the
//     craters of a list that are not in the ground yet (a snapshot after joining late).
//     Both go through one ledger by position (combat_fx.js createCraterLedger), so events
//     and snapshots may come in any order and each crater is stamped once.
//   - A soot event stamps a soot mark (wear_map.js stampSoot) the same way: syncSoot(list) after
//     every full state, its own ledger by position, reset() forgets it.
//   - An HQ goes up in several blasts (#355, hq_climax.js): base_view.js hands them over one by one (blast), small ones along the building and then the
//     one that takes it.
//   - A destroyed unit (#294) leaves no wreck, only a scorch mark: the 'exploded' event stamps it (radius
//     RULES.soot.factor x its kind's body radius, as the sim's match.scorch) through the soot ledger, and
//     syncScorch(list) stamps a snapshot's `scorch` list ({x, z, r}), so a page that joins late draws the same marks.
//     The explosion itself, its fire and its smoke come with the 'destroyed' event that comes with it.
//   - The same event throws 3 to 5 pieces of the unit's model (wreckage_view.js; client only, they block nothing) that sink into the
//     ground over RULES.wreckage.sinkTime and go; the scorch mark stays the whole match (it is in the wear map, no cost per mark).
//
// Cost: everything is pooled. Two point clouds (combat_fx.js: matte smoke, dust, earth,
// debris, water and the unlit fireball; additive muzzle flash, hot core and glare) of fixed
// size (FX_PRESET per preset: pool size and counts, a cap on a point's size on screen with
// the bigger puffs faded, fewer and smaller puffs the closer a phone zooms in), one tracer mesh
// of TRACER_MAX shells and one of every film picture: at most four draw calls, each hidden while empty. No allocation per frame or
// per shot after the first frame. Particle colours are unlit, dimmed where the bake says the
// ground is in a hill's shadow, and the matte ones are hazed like the rest of the scene.
// A particle is depth-tested at the front of its ball (its point moved towards the camera by
// half its size), so a big puff is not cut straight by the ground or a hull it overlaps.

import { STRUCTURE_ID, isBuildingId } from '../sim/structures.js';
import * as THREE from 'three';
import { applyHaze, SUN_DIR } from './stage.js';
import { hushFilms, justBlown, playBlast, playFilm, playWave } from './blast_film.js';
import { createFires } from './blast_fires.js';
import { hqFactorAt } from '../sim/final_phase.js';
import { BLAST_SIZES, CRATER_REF, GROUND_SIZE, burstScale, groundScale, hitSize, sizeOf, unseenSize } from './blast_sizes.js';
import { createBlastFilmView } from './blast_film_view.js';
import { HALO, beamLook } from './beam_look.js';
import { createWreckageView } from './wreckage_view.js';
import { DEBRIS, createDebris } from './blast_debris.js';
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import {
  KINDS, K, SOLID_FROM, BREACH_SCALE, createFx, spawn, emitShotEvent, emitRocketTrail, tubeTrailShare, emitBlast, emitChimney, emitCollapse, PLUME, startPlume, stepFx, fxAlpha, fxActive, clearFx, tracerAt, barrelTip, burstOffsets, trackBursts,
  createCraterLedger, craterAfter, FX_PRESET, pointCaps, viewThin, setThin, smokeLevel, emitDamageSmoke, DAMAGE,
  emitDebrisTrail,
} from './combat_fx.js';
import { RULES } from '../sim/rules.js';
import { createBomberFx } from './bomber_fx.js';
import { createDigFx } from './dig_fx.js';
import { armourOf, hasTubes, isAmbush, roofOf, shotOf, weaponOf } from '../sim/kinds.js';
import { createTubes, tubeTip } from './raider_pose.js';

export const TRACER_MAX = 96; // shells drawn at once (#138: 20 tanks a side; #429: fifteen Foxes that fire together have 72 rockets in the air)
// The particle pools and every blast's particle counts per quality preset (combat_fx.js
// FX_PRESET, with the point cap and the view thinning): laptops get the full effect; phones
// keep as much as their fill allows.
export const FX_SCALE = Object.fromEntries(Object.entries(FX_PRESET).map(([k, p]) => [k, p.scale]));
const TRACER = {
  head: { length: 1.2, halfPx: 1.3, color: '#241f1b', alpha: 0.95 }, // the slug
  trail: { length: 7, halfPx: 0.85, color: '#ebe3cf', alpha: 0.55 }, // fading to nothing behind it
  lob: { length: 0.25, headPx: 2.5, trailPx: 0.5, trailAlpha: 0.3 }, // a Beetle's mortar round (#143): a short round dark slug, only a faint thread behind it
  howitzer: { length: 0.8, headPx: 3, trailPx: 0.6, trailAlpha: 0.3 }, // a Heron's shell (#179): a long dark shell, a faint thread behind it
  roof: { length: 0.7, headPx: 1.6, trailPx: 0.6, trailAlpha: 0.35 }, // the small gun on a Bear's roof (#433): thinner than any shell
  breaker: { length: 1.1, headPx: 4, trailPx: 1.1, trailAlpha: 0.4 }, // a Rhino's (#180): fat and slow enough to see
  minPx: 3, // the slug is at least this long on screen
};
// Particle colours (sRGB) at birth and at death, per kind (combat_fx.js KINDS order).
const COLORS = {
  flash: ['#ffdca0', '#e8893a'],
  fire: ['#ff9630', '#4e1e0b'], // unlit: orange cooling to a dark red-brown, darkening into the smoke
  core: ['#fff0c8', '#ffb050'],
  glare: ['#ffd08c', '#ff9a45'],
  smoke: ['#221e1b', '#5c5752'], // near black at first, greying as it thins
  haze: ['#4a3c30', '#857866'], // a miss on land: brown dust and smoke
  muzzle: ['#c8bfaf', '#d6d0c4'],
  trail: ['#c8bfaf', '#d6d0c4'],
  dust: ['#9c8566', '#b9ab91'],
  plume: ['#2c2825', '#66605a'],
  earth: ['#2f2318', '#6a5642'], // dark thrown earth, dusty as it falls
  mist: ['#e6eded', '#f4f7f7'],
  spout: ['#f2f6f6', '#ffffff'],
  dirt: ['#3a2c20', '#3a2c20'],
  metal: ['#262321', '#262321'],
  drop: ['#dbe5e7', '#eef2f2'],
  flame: ['#ff9a2e', '#5a210c'], // unlit like the fire: orange cooling to dark red
  wisp: ['#b4b0aa', '#d2cfca'], // light grey
  dsmoke: ['#1d1a18', '#55504b'], // thick, near black
  puff: ['#9a958d', '#c4c0b9'], // the grey smoke hanging after a Beetle's shot (#143) or a cannon tank's (#146)
  steam: ['#ffffff', '#f3f6f7'], // a Plant's cooling tower (#240)
  stack: ['#7d7a75', '#a5a29c'], // a Tank Works' chimney
  spark: ['#ffd890', '#ff7a28'],
};
const BUILDING_BLAST = 2.5; // without the film, a destroyed building's explosion: the tank's, this much bigger
const HEART = 0.085; // how high the heart of an explosion stands above its foot, for each metre across its film
const AGAIN = { reach: 1.6, seconds: 0.35 }; // a shell that strikes this near a burst this young, and no smaller than its own, strikes sparks only: a gun that fires fast does not pile up clouds
const HQ = BLAST_SIZES.hq;
// An HQ that goes up (hq_climax.js), from the film (blast_film.js). `small`, `big`: how each blast is played; the big one runs slowly, that is what makes it big.
const CLIMAX = {
  small: { rate: 1.05, life: 2.1, rise: 0.6 },
  big: { rate: HQ.rate, life: HQ.seconds, fade: HQ.thin, grow: 1.2, rise: 0.9, over: true }, // gone in time for the burning ruin to be seen before the picture of the result
  hush: 0.25, // seconds in which the big one takes in the small ones that still burn there (not the other HQ's, when both fall)
  waveLife: 1.5, // seconds its ring of dust runs
  old: 3.7, // without the film: how much larger than a tank's blast of old
};
/** The scorch mark's radius of a destroyed unit of `kind` (#294): as the sim's (combat.js explode: RULES.soot.factor x the kind's body radius). */
export const scorchRadius = (kind) => RULES.soot.factor * (RULES[kind]?.bodyRadius ?? 3);
const blastScale = (splash) => 1 + (splash ?? 0) / 4; // a splash shell's landing blast grows with its radius (1 for a plain shell)
const SHADE_DIM = 0.55; // colour in full baked shade (as the spray)
const POINT_VERTEX = /* glsl */ `
attribute vec4 aParams; // size (m), opacity, kind, age share (0 born, 1 dying)
attribute vec2 aExtra;  // light (baked shade), seed
uniform float uScale;   // pixels per metre at distance 1
uniform float uMaxPx;   // the widest a point is drawn (the preset's cap or the GPU's limit)
uniform float uFadePx;  // wider than this a point is faded by (uFadePx / width)^2 (combat_fx.js pointDraw)
varying vec4 vParams;
varying vec2 vExtra;
void main() {
  vec3 transformed = position;
  #include <project_vertex>
  float dist = -mvPosition.z;
  float px = aParams.x * uScale / max(dist, 1e-3);
  float fade = px > uFadePx ? (uFadePx / px) * (uFadePx / px) : 1.0;
  gl_PointSize = aParams.x > 0.0 && aParams.y > 0.0 ? clamp(px, 1.5, uMaxPx) : 0.0;
  // Depth-tested at the front of its ball: moved along the ray to the camera (same place on
  // screen) by half its size, so the ground or a hull does not cut a big puff in a straight line.
  mvPosition.xyz *= max(0.5, 1.0 - 0.5 * aParams.x / max(dist, 1e-3));
  gl_Position = projectionMatrix * mvPosition;
  vParams = vec4(aParams.x, aParams.y * fade, aParams.zw);
  vExtra = aExtra;
}
`;

// Gas (smoke, dust, mist, fire, flash) is a soft lumpy disc lit a little from above; falling
// bits (dirt, metal, drops) are small firm lumps.
const SHAPE_GLSL = /* glsl */ `
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  int kind = int(vParams.z + 0.5);
  bool solid = kind >= ${SOLID_FROM};
  float ang = atan(q.y, q.x);
  float seed = vExtra.y * 6.2832;
  // Clods and bits are irregular lumps (two strong lobes each, turned by the seed), not beads.
  float lobes = solid ? 0.45 * sin(ang * 2.0 + seed) + 0.25 * sin(ang * 3.0 - seed * 2.3)
                      : 0.13 * sin(ang * 3.0 + seed) + 0.08 * sin(ang * 5.0 - seed * 1.7);
  float r = dot(q, q) * (1.0 + lobes);
  float edge = solid ? 1.0 - smoothstep(0.45, 0.8, r) : pow(max(1.0 - r, 0.0), 1.6);
  float a = vParams.y * clamp(edge, 0.0, 1.0);
  if (a < 0.01) discard;
  vec3 c = mix(uColA[kind], uColB[kind], vParams.w);
`;

const MATTE_FRAGMENT = /* glsl */ `
uniform vec3 uColA[${KINDS.length}];
uniform vec3 uColB[${KINDS.length}];
varying vec4 vParams;
varying vec2 vExtra;
void main() {
  ${SHAPE_GLSL}
  bool fire = kind == ${K.fire} || kind == ${K.flame};
  if (fire) {
    // Each puff a little ahead or behind in cooling (its seed), a hot yellow heart while
    // young and a darker, lumpy red-brown edge: a fireball of several puffs, not a flat disc.
    c = mix(uColA[kind], uColB[kind], clamp(vParams.w * 1.2 + (vExtra.y - 0.4) * 0.6, 0.0, 1.0));
    c = mix(c, uColB[kind] * 0.8, smoothstep(0.2, 0.95, r) * 0.6);
    c += vec3(1.0, 0.82, 0.5) * 0.4 * (1.0 - smoothstep(0.0, 0.35, r)) * (1.0 - vParams.w);
  }
  else c *= vExtra.x * (0.82 + 0.3 * (1.0 - (q.y + 1.0) * 0.5)) * (solid ? 0.75 + 0.5 * vExtra.y : 1.0); // a lit top; lumps of their own shade
  gl_FragColor = vec4(c, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Fire is its own light: not hazed (the haze replaces the fog chunk, stage.js applyHaze).
  if (!fire) {
    #include <fog_fragment>
  }
}
`;

const GLOW_FRAGMENT = /* glsl */ `
uniform vec3 uColA[${KINDS.length}];
uniform vec3 uColB[${KINDS.length}];
varying vec4 vParams;
varying vec2 vExtra;
void main() {
  ${SHAPE_GLSL}
  // Additive: a hot centre, cooler towards the edge.
  c = mix(c, uColB[kind], smoothstep(0.0, 0.8, r) * 0.6);
  gl_FragColor = vec4(c * a, 1.0);
  #include <colorspace_fragment>
}
`;

// Tracers: each vertex knows both ends of its segment and pushes itself sideways on screen.
const TRACER_VERTEX = /* glsl */ `
attribute vec3 aOther;  // the segment's other end
attribute vec4 aEnd;    // side (-1 / +1), half width (px), 1 at the head end, 0 at the tail
attribute vec4 aColor;
uniform vec2 uViewport; // drawing-buffer pixels
uniform float uPxRatio; // drawing-buffer pixels per CSS pixel
varying vec4 vColor;
varying float vSide;
void main() {
  vec4 a = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aOther, 1.0);
  vec2 sa = a.xy / a.w * uViewport, sb = b.xy / b.w * uViewport;
  vec2 d = sb - sa;
  float len = length(d);
  vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 n = vec2(-dir.y, dir.x);
  // In pixels: half width sideways (widths are in CSS px).
  a.xy += n * aEnd.x * aEnd.y * uPxRatio / uViewport * a.w;
  gl_Position = a;
  vColor = aColor;
  vSide = aEnd.z > 0.5 ? aEnd.x : -aEnd.x; // the geometric side (the far end's side is flipped above)
}
`;

const TRACER_FRAGMENT = /* glsl */ `
varying vec4 vColor;
varying float vSide;
void main() {
  gl_FragColor = vec4(vColor.rgb, vColor.a * (1.0 - smoothstep(0.35, 1.0, abs(vSide))));
  #include <colorspace_fragment>
}
`;

/**
 * @param {object} stage createStage's stage (renderer)
 * @param {object} level the Level (heights, bake)
 * @param {{terrain?: object, wear?: object, kindOf?: (id: number) => string, preset?: string, fxScale?: number}} [opts]
 *   wear: the wear map craters go into;
 *   partsOf: (kind) => {hull, top, turretAt} the unit model's geometries (tank_view.js wreckParts) for the wreckage of a destroyed unit (#296; none: no pieces);
 *   kindOf: a shooter's kind, for its flash and for what its shell does where it lands; undefined for one the page does not know (out of sight): then the flash
 *   is a 'light' one's, and its shell strikes by what it did (blast_sizes.js unseenSize); preset: the quality preset's name (FX_PRESET; none: high's full look); fxScale: the particle pools
 *   and counts outright
 * @returns {{group, update(shells, now, dt?, camera?, units?, beams?: beam_look.js beamsInto, drones?: [{id}] in the air), onEvents(events), syncCraters(craters), syncSoot(soot), syncScorch(scorch),
 *   blast(beat), setFilm(sheet), reset(), readonly active: boolean, readonly filming: boolean}}
 */
export function createCombatView(stage, level, opts = {}) {
  const group = new THREE.Group();
  group.name = 'combat';
  const look = FX_PRESET[opts.preset] ?? FX_PRESET.high;
  const fx = createFx({ scale: opts.fxScale ?? look.scale });
  // The GPU's widest point (ALIASED_POINT_SIZE_RANGE; some phones allow less than 511 px).
  const gl = stage.renderer.getContext?.();
  const gpuMaxPx = (gl && gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1]) || 64;
  const knownKind = opts.kindOf ?? (() => undefined), kindOf = (id) => knownKind(id) ?? 'light';
  const wear = opts.wear ?? null;
  const wreckage = createWreckageView({ // the pieces of the destroyed (#296), with embers and smoke on them for their first seconds
    partsOf: opts.partsOf ?? (() => null), groundAt: (x, z) => sampleHeight(level, x, z),
    emit: {
      smoke: (x, y, z, dt) => emitDamageSmoke(fx, 1, x + DAMAGE.back, y - DAMAGE.height, z, 0, dt, Math.random),
      ember: (x, y, z, k) => emitBlast(fx, 'sparks', x, y, z, y - 0.3, Math.random, 0.25 + 0.25 * k),
    },
  });
  group.add(wreckage.group);
  const films = createBlastFilmView(SUN_DIR); // the explosions played from the film (#355); setFilm brings the sheet
  group.add(films.mesh);
  const debris = createDebris({ // and the big pieces they throw, on a trail of dark smoke, with dust where they come down
    groundAt: (x, z) => sampleHeight(level, x, z),
    emit: {
      trail: (x, y, z, size) => emitDebrisTrail(fx, x, y, z, size, Math.random),
      land: (x, y, z, size) => {
        if (size >= 2.4 && wear) wear.stampCrater(x, z, 0.45 * size); // it lies in the earth it threw up
        for (let k = size < 2 ? 1 : 3; k > 0; k--) spawn(fx, 'dust', x, y + 0.4, z, (Math.random() - 0.5) * 5, 0.6, (Math.random() - 0.5) * 5, y, Math.random, 0.45 * size * fx.thinSize);
      },
    },
  });
  group.add(debris.mesh);
  const fires = createFires(films.pool, (f) => { fx.plumes.age[startPlume(fx, f.x, f.y, f.z, 0, f.size)] = PLUME.burn + (f.spot ? PLUME.fade * 0.6 : 0); }); // burnt out: it smoulders, a spot with less smoke than a ruin
  /** Sets a ruin on fire, or the ground where something stood (blast_fires.js light); until the film is here with the flames of a plume. */
  const setFire = (x, y, z, size, how) => { if (films.ready) fires.light(x, y, z, size, how); else startPlume(fx, x, y, z, 0, size); };

  /** A Vulture that was shot down reaches the ground (#437): it burns out there, without damage and without a mark. */
  function crash(x, z) {
    const y = sampleHeight(level, x, z);
    if (y < WATER_LEVEL) { emitBlast(fx, 'water', x, WATER_LEVEL, z, WATER_LEVEL, Math.random, 2.6); return; }
    if (films.ready) explode(BLAST_SIZES.building, x, y, z, y); else emitBlast(fx, 'destroyed', x, y + 1.6, z, y, Math.random, BUILDING_BLAST);
    setFire(x, y, z, 1.6, { spot: true, wait: 1.5 });
  }
  const digging = createDigFx({ fx, groundAt: (x, z) => sampleHeight(level, x, z) }); // an Armadillo in the ground (#431)
  const bombers = createBomberFx({ fx, films, debris, groundAt: (x, z) => sampleHeight(level, x, z), crash }); // the Condor (#375) and the Vulture (#437)

  // ---- Particles
  const colorsA = KINDS.map((k) => new THREE.Color(COLORS[k][0]));
  const colorsB = KINDS.map((k) => new THREE.Color(COLORS[k][1]));
  function points(pool, name, glow) {
    const n = pool.max;
    const positions = new Float32Array(n * 3), params = new Float32Array(n * 4), extra = new Float32Array(n * 2);
    const light = new Float32Array(n).fill(1);
    const geometry = new THREE.BufferGeometry();
    const pos = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
    const par = new THREE.BufferAttribute(params, 4).setUsage(THREE.DynamicDrawUsage);
    const ext = new THREE.BufferAttribute(extra, 2).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', pos);
    geometry.setAttribute('aParams', par);
    geometry.setAttribute('aExtra', ext);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 500 }, uMaxPx: { value: gpuMaxPx }, uFadePx: { value: 1e9 },
        uColA: { value: colorsA }, uColB: { value: colorsB },
      },
      vertexShader: POINT_VERTEX,
      fragmentShader: glow ? GLOW_FRAGMENT : MATTE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      ...(glow ? { blending: THREE.AdditiveBlending } : {}),
    });
    if (!glow) applyHaze(material);
    const obj = new THREE.Points(geometry, material);
    obj.name = name;
    obj.frustumCulled = false;
    obj.visible = false;
    // After the sea (5), its foam (6) and the ground marks (7): drawn without depth writes, an
    // effect over the water would otherwise be painted over by the sea.
    obj.renderOrder = glow ? 9 : 8;
    group.add(obj);
    const lanes = Object.values(pool.lanes); // fixed: walked without for-in
    return { pool, obj, positions, params, extra, light, pos, par, ext, material, lanes, marks: new Int32Array(lanes.length) };
  }
  const matte = points(fx.matte, 'combat smoke', false);
  const glow = points(fx.glow, 'combat glow', true);
  const clouds = [matte, glow];

  // Baked sun visibility (0 to 1) at the nearest bake texel, as the spray.
  const bake = level.bake;
  const sunAt = (x, z) => {
    if (!bake) return 1;
    const i = Math.min(bake.nx - 1, Math.max(0, Math.round((x - level.minX) / bake.cell)));
    const j = Math.min(bake.nz - 1, Math.max(0, Math.round((z - level.minZ) / bake.cell)));
    return bake.data[(j * bake.nx + i) * 4] / 255;
  };
  const groundAt = (x, z) => sampleHeight(level, x, z);

  /** Remembers where each lane's ring stands, so lightNew can find what was born since. */
  function markLanes() {
    for (let j = 0; j < clouds.length; j++) {
      const c = clouds[j];
      for (let k = 0; k < c.lanes.length; k++) c.marks[k] = c.lanes[k].next;
    }
  }
  /** The baked light for every particle born since markLanes. */
  function lightNew() {
    for (let j = 0; j < clouds.length; j++) {
      const c = clouds[j];
      for (let k = 0; k < c.lanes.length; k++) {
        const lane = c.lanes[k];
        for (let n = c.marks[k]; n !== lane.next; n = (n + 1) % lane.size) {
          const i = lane.start + n;
          c.light[i] = SHADE_DIM + (1 - SHADE_DIM) * sunAt(c.pool.x[i], c.pool.z[i]);
        }
      }
    }
  }

  // ---- Tracers: per shell two segments (slug, trail), four vertices each.
  const TV = TRACER_MAX * 8;
  const tPos = new Float32Array(TV * 3), tOther = new Float32Array(TV * 3), tEnd = new Float32Array(TV * 4), tCol = new Float32Array(TV * 4);
  const tIndex = new Uint16Array(TRACER_MAX * 2 * 6);
  for (let q = 0; q < TRACER_MAX * 2; q++) {
    const v = q * 4, o = q * 6;
    tIndex.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], o);
  }
  const tGeometry = new THREE.BufferGeometry();
  const tAttrs = [['position', tPos, 3], ['aOther', tOther, 3], ['aEnd', tEnd, 4], ['aColor', tCol, 4]].map(([name, arr, size]) => {
    const a = new THREE.BufferAttribute(arr, size).setUsage(THREE.DynamicDrawUsage);
    tGeometry.setAttribute(name, a);
    return a;
  });
  tGeometry.setIndex(new THREE.BufferAttribute(tIndex, 1));
  tGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Infinity);
  const tMaterial = new THREE.ShaderMaterial({
    uniforms: { uViewport: { value: new THREE.Vector2(1, 1) }, uPxRatio: { value: 1 } },
    vertexShader: TRACER_VERTEX,
    fragmentShader: TRACER_FRAGMENT,
    side: THREE.DoubleSide, // a quad winds either way, by which way the shell flies on screen
    transparent: true,
    depthWrite: false,
  });
  const tracers = new THREE.Mesh(tGeometry, tMaterial);
  tracers.name = 'shells';
  tracers.frustumCulled = false;
  tracers.visible = false;
  tracers.renderOrder = 9;
  group.add(tracers);
  const headRgb = new THREE.Color(TRACER.head.color), trailRgb = new THREE.Color(TRACER.trail.color);

  /** One segment quad q from (ax, ay, az) (the head end) to (bx, by, bz), alpha at each end. */
  function segment(q, ax, ay, az, bx, by, bz, halfPx, rgb, alphaA, alphaB) {
    for (let c = 0; c < 4; c++) {
      const v = q * 4 + c, atA = c < 2, side = c % 2 ? 1 : -1;
      tPos[v * 3] = atA ? ax : bx; tPos[v * 3 + 1] = atA ? ay : by; tPos[v * 3 + 2] = atA ? az : bz;
      tOther[v * 3] = atA ? bx : ax; tOther[v * 3 + 1] = atA ? by : ay; tOther[v * 3 + 2] = atA ? bz : az;
      // The far end's side flips: its "other" points back, so its normal is reversed.
      tEnd[v * 4] = atA ? side : -side; tEnd[v * 4 + 1] = halfPx; tEnd[v * 4 + 2] = atA ? 1 : 0; tEnd[v * 4 + 3] = 0;
      tCol[v * 4] = rgb.r; tCol[v * 4 + 1] = rgb.g; tCol[v * 4 + 2] = rgb.b; tCol[v * 4 + 3] = atA ? alphaA : alphaB;
    }
  }

  let eventsAt = 0; // the match time of the events being drawn (onEvents)
  let lastNow = 0; // the drawn time of the last frame: a shot event's t0 when no shell has been seen
  const splashOf = new Map(); // shell id -> splash radius, seen in flight: sizes the landing blast whatever the event carries
  const lobbed = new Set(); // ids of Beetle mortar rounds (#143), from shells in flight and shot events: their hit and miss events carry no lob
  const markLob = (id) => { lobbed.add(id); if (lobbed.size > 256) lobbed.delete(lobbed.values().next().value); };
  const bigShells = new Map(); // shell id -> 'howitzer' | 'breaker' | 'roof' | false (#179, #180, #433): from shells in flight and shot events; their hits and misses carry no kind
  const firedBy = new Map(); // shell id -> the kind that fired it (#359: how big its burst is)
  const markBig = (id, shooter, weapon) => {
    const kind = knownKind(shooter), shot = shotOf(kind);
    if (kind === undefined) return; // a shooter out of sight: what its shell does will say how big it is (shellSize)
    const roof = weapon && roofOf(kind); // the Bear's small gun (#433), by its shell's weapon or its shot event
    if (roof && weapon === weaponOf(roof)) { bigShells.set(id, 'roof'); firedBy.set(id, roof); }
    else { bigShells.set(id, shot === 'howitzer' || shot === 'breaker' ? shot : isAmbush(kind) ? 'missile' : hasTubes(kind) ? 'tube' : false); // 'missile': a Viper's (#341: a rocket trail even at arc 0); 'tube': a Fox's little rocket (#429), straight too; false: an ordinary shell, asked once
    firedBy.set(id, kind); }
    for (const m of [bigShells, firedBy]) if (m.size > 256) m.delete(m.keys().next().value);
  };
  const droneIds = new Set(); // every drone seen in the air in this match (#263): one that strikes lands as a shell with its own id (uav.js), and is gone from the list by then; no event says that it was one
  const burstTail = new Map(); // id -> mg shell kept after landing (trackBursts)
  // A building's shell: where it is drawn from (barrelTip), by shell id; null for a tank (its sim muzzle is the barrel tip).
  const tips = new Map();
  const shooterOf = (id) => (isBuildingId(id) ? kindOf(id) : null); // the building kind that fired
  const keepTip = (id, t) => { tips.set(id, t); if (tips.size > 256) tips.delete(tips.keys().next().value); };
  const tubes = createTubes(); // the Foxes' rockets, each from its own tube (#429)
  const foxTip = (shooter, shell, time, from, to) => tubeTip(tubes.rocketOf(shooter, shell, time), to.x - from.x, to.z - from.z, RULES.raider);
  const tipOf = (sh) => {
    let t = tips.get(sh.id); // online a shell carries no shooter: the Fox's shot event has set its tube
    if (t !== undefined) return t;
    const fox = hasTubes(kindOf(sh.shooter));
    if (!fox && !isBuildingId(sh.shooter)) return null;
    t = fox ? foxTip(sh.shooter, sh.id, sh.t0, sh.from, sh.to) : barrelTip(sh, shooterOf(sh.shooter));
    keepTip(sh.id, t);
    return t;
  };
  const seg = { hx: 0, hy: 0, hz: 0, tx: 0, ty: 0, tz: 0, dx: 0, dy: 0, dz: 0 };
  function drawShells(shells, now, camera, beams) {
    for (const sh of shells ?? []) { if (sh.splash > 0) splashOf.set(sh.id, sh.splash); if (sh.lob && !lobbed.has(sh.id)) markLob(sh.id); if (sh.shooter !== undefined && !bigShells.has(sh.id)) markBig(sh.id, sh.shooter, sh.weapon); }
    if (splashOf.size > 256) splashOf.delete(splashOf.keys().next().value);
    let n = 0;
    const isMg = (sh) => shotOf(kindOf(sh.shooter)) === 'mg';
    trackBursts(burstTail, shells, now, isMg);
    // Live cannon shells, then every machine-gun shell still in its burst (landed ones too).
    const list = (shells ?? []).filter((sh) => !isMg(sh)).concat([...burstTail.values()]);
    for (let k = 0; k < list.length && n < TRACER_MAX; k++) {
      const sh = list[k];
      const mg = isMg(sh);
      const offs = burstOffsets(mg);
      for (let b = 0; b < offs.length && n < TRACER_MAX; b++) {
      if (b > 0 && now - offs[b] < sh.t0) continue; // this tracer is not fired yet
      if (!tracerAt(sh, now - offs[b], TRACER.trail.length, seg, tipOf(sh))) continue;
      // The slug: a short dark piece at the head along the flight line, at least
      // TRACER.minPx long on screen (it may reach back into the barrel at launch).
      let ux = seg.dx, uy = seg.dy, uz = seg.dz;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const look = TRACER[bigShells.get(sh.id)] ?? (sh.lob ? TRACER.lob : null); // a Heron's, a Rhino's, a Beetle's
      let headLen = look ? look.length : TRACER.head.length;
      if (camera) {
        const dist = Math.hypot(seg.hx - camera.position.x, seg.hy - camera.position.y, seg.hz - camera.position.z);
        headLen = Math.max(headLen, TRACER.minPx * dist * pxWorld);
      }
      segment(n * 2, seg.hx, seg.hy, seg.hz, seg.hx - ux * headLen, seg.hy - uy * headLen, seg.hz - uz * headLen, look ? look.headPx : TRACER.head.halfPx * (mg ? 0.7 : 1), headRgb, TRACER.head.alpha, TRACER.head.alpha);
      segment(n * 2 + 1, seg.hx, seg.hy, seg.hz, seg.tx, seg.ty, seg.tz, look ? look.trailPx : TRACER.trail.halfPx * (mg ? 0.7 : 1), trailRgb, look ? look.trailAlpha : TRACER.trail.alpha, 0);
      n++;
      }
    }
    for (let k = 0; beams && k < beams.length && n < TRACER_MAX; k++) { // the Geckos' beams (#349): a soft line and a bright one in it
      const b = beams[k];
      if (b.power < 0) continue;
      beamLook(b.power, _beam);
      beamRgb.setRGB(_beam.r, _beam.g, _beam.b, THREE.SRGBColorSpace);
      segment(n * 2, b.x, b.y, b.z, b.tx, b.ty, b.tz, _beam.halfPx * HALO.px, beamRgb, _beam.alpha * HALO.alpha, _beam.alpha * HALO.alpha);
      segment(n * 2 + 1, b.x, b.y, b.z, b.tx, b.ty, b.tz, _beam.halfPx, beamRgb, _beam.alpha, _beam.alpha);
      n++;
    }
    tracers.visible = n > 0;
    if (!n) return;
    for (let k = 0; k < tAttrs.length; k++) tAttrs[k].needsUpdate = true; // small buffers: sent whole (no update-range objects)
    tGeometry.setDrawRange(0, n * 12);
  }

  const _beam = {}, beamRgb = new THREE.Color();
  const GLOW = 25, SPARKS = 9, STEAM = 5; // a second: glows per beam, sparks per beam at full strength, steam per overheated Gecko
  /** The beams' glow at the lens and the target, their sparks, and the steam of the overheated (#349), for `dt` seconds. */
  function beamFx(beams, dt) {
    for (let k = 0; k < beams.length; k++) {
      const b = beams[k];
      if (b.power >= 0 && Math.random() < dt * GLOW) {
        spawn(fx, 'flash', b.x, b.y, b.z, 0, 0, 0, b.y - 1, Math.random, 0.25 + 0.35 * b.power, 0.3 + 0.4 * b.power); // the lens
        spawn(fx, 'core', b.tx, b.ty, b.tz, 0, 0, 0, b.ty - 1, Math.random, 0.2 + 0.4 * b.power, 0.25 + 0.6 * b.power); // the spot it burns
      }
      if (b.power >= 0) {
        if (Math.random() < dt * SPARKS * (0.3 + 0.7 * b.power)) emitBlast(fx, 'sparks', b.tx, b.ty, b.tz, groundAt(b.tx, b.tz), Math.random, 0.2 + 0.25 * b.power);
      }
      if (b.hot && Math.random() < dt * STEAM) spawn(fx, 'steam', b.wx, b.y + 0.5, b.wz, 0, 1.2, 0, b.y - 1, Math.random, 0.45, 0.6);
    }
  }

  // Rockets (a shell with an arc: the base's Hornet) shed a smoke trail and a small exhaust flame at their head (combat_fx.js
  // emitRocketTrail); a Beetle's mortar round (sh.lob, #143) has an arc too but is no rocket: nothing.
  const TRAIL_RATE = 80; // smoke puffs a second per rocket
  const TUBE_TRAIL_SIZE = 0.75; // a Fox's (#429)
  let trailDebt = 0;
  const prev = { hx: 0, hy: 0, hz: 0, tx: 0, ty: 0, tz: 0, dx: 0, dy: 0, dz: 0 };
  function rocketTrail(shells, now, dt, camera) {
    if (!(dt > 0) || !shells) return;
    trailDebt += dt * TRAIL_RATE * fx.thin;
    const n = Math.floor(trailDebt);
    trailDebt -= n;
    if (camera) _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let little = 0; // the Foxes' rockets in the air (#429): together they share the smoke of a few big ones
    for (let k = 0; k < shells.length; k++) if (bigShells.get(shells[k].id) === 'tube') little++;
    const share = tubeTrailShare(little);
    for (let k = 0; k < shells.length; k++) {
      const sh = shells[k];
      const tube = bigShells.get(sh.id) === 'tube', missile = tube || bigShells.get(sh.id) === 'missile'; // a Viper's missile near minRange flies straight (arc 0) and still has its trail (#341)
      if (!(sh.arc > 0 || missile) || sh.lob || !tracerAt(sh, now, 1, seg, tipOf(sh))) continue;
      const puffs = tube ? Math.floor(n * share + Math.random()) : n;
      if (tube && !puffs) continue; // and no flame this frame: it flickers
      if (camera && !_frustum.intersectsSphere(_ball.set(_ball.center.set(seg.hx, seg.hy, seg.hz), 6))) continue; // off screen: no smoke
      tracerAt(sh, now - dt, 1, prev, tipOf(sh)); // where the head was last frame: the puffs fill the path between
      emitRocketTrail(fx, sh, seg, prev, puffs, groundAt(seg.hx, seg.hz), Math.random, missile, tube ? TUBE_TRAIL_SIZE : 1);
    }
  }

  // ---- Events
  const stamped = createCraterLedger();
  const stampCrater = (x, z, r) => { if (stamped.add(x, z) && wear) wear.stampCrater(x, z, r); };
  const sooted = createCraterLedger(); // soot marks, by position: an event and a full state stamp each once
  const stampSoot = (x, z, r) => { if (sooted.add(x, z) && wear) wear.stampSoot(x, z, r); };
  let droneBurst = 0; // ids of the bursts at drones (negative: never a shell's)

  // ---- Explosions from the film (#359), in proportion to what blows up (blast_sizes.js)
  /** An explosion of `size` with its foot at (x, y, z), over the ground at height `ground`, and what flies out of it. `part`, and what it returns: a slot (playBlast). */
  function explode(size, x, y, z, ground, scale = 1, part = -1) {
    const slot = playBlast(films.pool, films.sheet, size, x, y, z, { scale, part });
    if (slot < 0) return slot;
    const [bits, big] = size.throws;
    emitBlast(fx, bits, x, y + HEART * size.fire * scale, z, ground, Math.random, big * scale);
    if (size.pieces) debris.burst(x, y, z, DEBRIS.small, size.pieces * scale);
    return slot;
  }
  /** The same with its heart at (x, y, z): a shell on a hull, a rocket in the air. */
  const explodeAt = (size, x, y, z, ground, scale = 1) => explode(size, x, Math.max(ground, y - 2 * HEART * size.fire * scale), z, ground, scale);
  const reachOf = (e) => e.blast ?? splashOf.get(e.shell) ?? 0; // metres the splash of a shell goes that lands (event `e`)
  /** How the shell of event `e` bursts, a hit or a miss with a crater of `crater` metres (0: not told): 'hit', 'burst' or null, by who fired it; out of sight by what it did. */
  function shellSize(e, crater = 0) {
    const size = hitSize(droneIds.has(e.shell) ? 'uav' : firedBy.get(e.shell), isBuildingId(e.id));
    if (size !== undefined) return size;
    const struck = knownKind(e.id);
    return unseenSize({ damage: e.damage, blast: reachOf(e), crater, factor: struck === 'hq' && !e.after ? hqFactorAt(eventsAt) : 1 }, struck && armourOf(struck));
  }
  /** A shell (event `e`) strikes armour or a wall: a short burst as large as the shell is heavy; only sparks for a bullet, for the edge of a blast that burst elsewhere and for a spot where one as large burns already. */
  function strike(e, ground) {
    const name = e.splash ? null : shellSize(e), size = BLAST_SIZES[name], scale = name === 'burst' ? burstScale(reachOf(e)) : 1;
    if (!size || justBlown(films.pool, films.sheet, e.x, e.z, AGAIN.reach, AGAIN.seconds, size.fire * scale)) emitBlast(fx, 'sparks', e.x, e.y, e.z, ground, Math.random, e.splash || name ? 1 : 0.6);
    else explodeAt(size, e.x, e.y, e.z, ground, scale);
    if (name === 'burst' && bigShells.get(e.shell) === 'breaker') emitBlast(fx, 'rubble', e.x, e.y, e.z, ground, Math.random, BREACH_SCALE); // it breaks chunks and dust out of a wall
  }
  /** A shell in the ground throws up earth, by its crater of `r` metres (0: not told); one that bursts on armour bursts here too, in the middle of it (a Scorpion's rocket always lands so: it is never aimed at a unit). */
  function plough(e, r) {
    const burst = shellSize(e, r) === 'burst' ? burstScale(reachOf(e)) : 0, scale = groundScale(r || CRATER_REF, burst);
    if (scale < 0.5) { emitBlast(fx, 'soil', e.x, e.y, e.z, e.y, Math.random, scale); return; } // a bullet
    explode(GROUND_SIZE, e.x, e.y, e.z, e.y, scale, burst ? explode(BLAST_SIZES.burst, e.x, e.y, e.z, e.y, burst) : -1);
  }

  /** `events` at match time `time` on the clock (default: the last frame's). */
  function onEvents(events, time = lastNow) {
    eventsAt = time;
    markLanes();
    for (let k = 0; k < events.length; k++) {
      const e = events[k];
      switch (e.type) {
        case 'shot': {
          if (e.lob && e.shell !== undefined) markLob(e.shell);
          if (e.shell !== undefined && e.id !== undefined && !bigShells.get(e.shell)) markBig(e.shell, e.id, e.roof ? 'auto' : undefined);
          if (e.x === undefined && e.id === undefined) break; // a hidden shooter's shot (vision.js maskEvent, #167): no muzzle, no flash; only its impact shows
          if (shotOf(kindOf(e.id)) === 'mg' && e.shell !== undefined && e.to && !burstTail.has(e.shell)) {
            // A shell no snapshot showed still gets its burst; a snapshot's real shell replaces this one.
            burstTail.set(e.shell, { id: e.shell, synth: true, shooter: e.id, from: { x: e.x, y: e.y, z: e.z }, to: e.to, t0: lastNow, flight: e.flight, arc: e.arc ?? 0 });
          }
          const fox = !!e.to && e.x !== undefined && hasTubes(kindOf(e.id));
          const tip = !e.to ? null : fox ? foxTip(e.id, e.shell, lastNow, e, e.to) : barrelTip(e, shooterOf(e.id)); // the flash and smoke at the barrel tip, along the shot from there
          if (fox) keepTip(e.shell, tip); // its rocket flies from the same tube
          emitShotEvent(fx, e, kindOf(e.id), tip, groundAt, Math.random); // a Beetle's: the mortar flame and puff (#143); a Scorpion's: its backblast too
          break;
        }
        case 'hit': {
          if (e.beam) break; // a Gecko's beam (#349): beamFx draws its spot and sparks
          if (films.ready) { strike(e, groundAt(e.x, e.z)); break; }
          const big = e.splash ? null : bigShells.get(e.shell);
          if (big === 'howitzer') { emitBlast(fx, 'howitzer', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random, blastScale(e.blast ?? splashOf.get(e.shell))); break; } // its column of earth, on a unit too (as the Beetle's)
          if (big === 'breaker' && isBuildingId(e.id)) { emitBlast(fx, 'breach', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random, BREACH_SCALE); break; } // dust and chunks out of the wall
          emitBlast(fx, e.splash ? 'sparks' : lobbed.has(e.shell) ? 'lob' : e.damage > 0 ? 'tank' : 'glance', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random, e.splash ? 1 : blastScale(e.blast ?? splashOf.get(e.shell)));
          break;
        }
        case 'miss':
          if (e.water) emitBlast(fx, 'water', e.x, Math.max(0, e.y), e.z, Math.max(0, e.y ?? 0), Math.random, blastScale(e.blast ?? splashOf.get(e.shell)));
          else if (films.ready) plough(e, craterAfter(events, k, 0));
          else emitBlast(fx, bigShells.get(e.shell) === 'howitzer' ? 'howitzer' : lobbed.has(e.shell) ? 'lob' : 'ground', e.x, e.y, e.z, e.y, Math.random, craterAfter(events, k, CRATER_REF) / CRATER_REF * blastScale(e.blast ?? splashOf.get(e.shell)));
          break;
        case 'intercept': // a Mantis rocket arrives (issue #246): the burst in the air (the shell it downed is gone from the next snapshot)
          if (films.ready && e.hit) explodeAt(BLAST_SIZES.hit, e.x, e.y, e.z, groundAt(e.x, e.z), 1.3);
          else emitBlast(fx, e.hit ? 'air' : 'airMiss', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random);
          break;
        case 'droneShot': { // issue #263: a Hare's burst at a drone, a tracer from its gun up to the drone (none from a hidden Hare: no muzzle)
          if (e.x === undefined || !e.to) break;
          const id = --droneBurst, d = Math.hypot(e.to.x - e.x, e.to.y - e.y, e.to.z - e.z);
          burstTail.set(id, { id, synth: true, shooter: e.id, from: { x: e.x, y: e.y, z: e.z }, to: e.to, t0: lastNow, flight: d / (RULES.buggy.shellSpeed || 140), arc: 0 });
          break;
        }
        case 'bombBlast': bombers.blast(e); break; // the Condor's explosion and its drone (#375)
        case 'droneHit': case 'strikeHit': bombers.hit(e); break;
        case 'strikeBomb': bombers.blast(e); break; // the Vulture's (#437): its bombs, its hits and its fall
        case 'strikeDown': bombers.down(e); break;
        case 'droneDown': // issue #263: a drone shot down: a small burst in the air
          if (e.kind === 'bomber') { bombers.down(e); break; }
          if (films.ready) explodeAt(BLAST_SIZES.hit, e.x, e.y, e.z, groundAt(e.x, e.z), 0.9);
          else emitBlast(fx, 'air', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random, 0.6);
          break;
        case 'crater':
          stampCrater(e.x, e.z, e.r);
          break;
        case 'soot':
          stampSoot(e.x, e.z, e.r);
          break;
        case 'exploded': // a unit is gone (#294): its scorch mark; its blast and plume come with its 'destroyed'
          stampSoot(e.x, e.z, scorchRadius(e.kind));
          wreckage.spawn(e); // 3 to 5 pieces of its model that sink away (#296)
          break;
        case 'destroyed': {
          if (e.kind === 'hq') break; // its blasts come one by one from base_view.js (blast below)
          const y = groundAt(e.x, e.z), size = BLAST_SIZES[sizeOf(e.kind)];
          if (e.id < STRUCTURE_ID && bombers.takesIn(e)) { emitBlast(fx, 'breakup', e.x, y + 1.6, e.z, y, Math.random, 0.8); break; } // in the middle of a Condor's explosion: no fireball and no fire of its own
          if (films.ready) explode(size, e.x, y, e.z, y);
          else emitBlast(fx, 'destroyed', e.x, y + 1.6, e.z, y, Math.random, e.id >= STRUCTURE_ID ? BUILDING_BLAST : 1);
          setFire(e.x, y, e.z, size.smoulder, { spot: true, wait: size.seconds - 0.7 * size.thin }); // its flames show when the smoke of the explosion thins
          break;
        }
        default:
      }
    }
    lightNew();
  }

  // ---- Per frame
  /** Hurt tanks (below RULES.damageSmoke of their hit points) shed smoke. */
  let smoking = 0; // hurt tanks shedding smoke at the last update: the page keeps drawing for them
  const _frustum = new THREE.Frustum(), _pv = new THREE.Matrix4(), _ball = new THREE.Sphere();
  function smokeHurt(units, dt, camera) {
    smoking = 0;
    if (camera) _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (let k = 0; k < units.length; k++) {
      const u = units[k];
      if (camera && !_frustum.intersectsSphere(_ball.set(_ball.center.set(u.x, groundAt(u.x, u.z) + 2 + (u.lift ?? 0), u.z), 8))) continue; // off screen: no smoke, no frames
      const max = u.maxHp ?? RULES[u.kind]?.hp; // buildings' smoke points carry theirs (ui/health_bars.js smokePoints)
      if (!(u.hp > 0) || !(max > 0)) continue;
      const level = smokeLevel(u.hp, max, RULES.damageSmoke);
      if (level) smoking++;
      if (level) emitDamageSmoke(fx, level, u.x, groundAt(u.x, u.z) + (u.lift ?? 0), u.z, u.heading ?? 0, dt, Math.random);
    }
  }

  const onScreen = (x, y, z) => _frustum.intersectsSphere(_ball.set(_ball.center.set(x, y, z), 6));
  let chimneys = []; // #240: the mouths that give steam or smoke now
  const _size = new THREE.Vector2();
  let pxWorld = 0.001; // metres per CSS pixel at 1 m from the camera
  const _dir = new THREE.Vector3();
  const caps = { maxPx: gpuMaxPx, fadePx: Infinity };
  /** Metres of ground across the view at the screen's centre (as camera_rig.js viewWidth), 0 when the camera looks up. */
  function viewWidthOf(camera) {
    camera.getWorldDirection(_dir);
    if (_dir.y > -0.05) return 0;
    const p = camera.position;
    let t = (p.y - groundAt(p.x, p.z)) / -_dir.y;
    t = (p.y - groundAt(p.x + _dir.x * t, p.z + _dir.z * t)) / -_dir.y; // once more, at the ground found
    return 2 * Math.max(t, 0) * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect;
  }
  let wallLast = 0;
  /**
   * One drawn frame: the shells at match time `now` (drawn time), the particles moved on by
   * `dt` seconds (default: the wall time since the last call). Pass no shells once the match
   * has a result (its frozen shells are never drawn). `drones`: those in the air the side is shown (#375: a Condor's smokes and burns); `aircraft`: the Vultures in the air (#437).
   */
  function update(shells, now, dt, camera = null, units = null, beams = null, drones = null, aircraft = null) {
    if (dt === undefined) {
      const t = performance.now() / 1000;
      dt = wallLast ? t - wallLast : 0;
      wallLast = t;
    }
    dt = Math.min(Math.max(dt, 0), 0.1);
    const renderer = stage.renderer;
    renderer.getDrawingBufferSize(_size);
    const pxRatio = renderer.getPixelRatio();
    if (camera) {
      pxWorld = (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) / Math.max(1, _size.y / pxRatio);
      setThin(fx, viewThin(viewWidthOf(camera), look.thinFloor)); // what is born from now on
    }
    pointCaps(look, _size.y, gpuMaxPx, caps);
    tMaterial.uniforms.uViewport.value.set(_size.x / 2, _size.y / 2);
    tMaterial.uniforms.uPxRatio.value = pxRatio;
    lastNow = now;
    wreckage.update(dt);
    drawShells(shells, now, camera, beams);
    for (let k = 0; drones && k < drones.length; k++) droneIds.add(drones[k].id);
    rocketTrail(shells, now, dt, camera);

    fires.step(dt);
    films.update(dt, camera);
    if (dt > 0) {
      markLanes();
      debris.update(dt);
      if (units) smokeHurt(units, dt, camera); else smoking = 0;
      if (beams) beamFx(beams, dt);
      if (camera && (drones?.length || aircraft?.length || digging.busy(units))) _frustum.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      bombers.update(units, drones, dt, camera ? onScreen : undefined, aircraft);
      digging.update(units, dt, camera ? onScreen : undefined);
      for (let k = 0; k < chimneys.length; k++) emitChimney(fx, chimneys[k], groundAt(chimneys[k].x, chimneys[k].z), dt, Math.random);
      stepFx(fx, dt, Math.random);
      lightNew();
    }
    for (let j = 0; j < clouds.length; j++) {
      const c = clouds[j], pool = c.pool;
      let alive = 0;
      for (let i = 0; i < pool.max; i++) {
        const k = pool.kind[i];
        if (k < 0) { c.params[i * 4] = 0; c.params[i * 4 + 1] = 0; continue; }
        alive++;
        c.positions[i * 3] = pool.x[i]; c.positions[i * 3 + 1] = pool.y[i]; c.positions[i * 3 + 2] = pool.z[i];
        c.params[i * 4] = pool.size[i];
        c.params[i * 4 + 1] = fxAlpha(pool, i);
        c.params[i * 4 + 2] = k;
        c.params[i * 4 + 3] = Math.min(1, pool.age[i] / pool.life[i]);
        c.extra[i * 2] = c.light[i];
        c.extra[i * 2 + 1] = pool.seed[i];
      }
      const wasVisible = c.obj.visible;
      c.obj.visible = alive > 0;
      if (!alive && !wasVisible) continue;
      c.pos.needsUpdate = true; c.par.needsUpdate = true; c.ext.needsUpdate = true;
      const u = c.material.uniforms;
      if (camera) u.uScale.value = (_size.y * camera.projectionMatrix.elements[5]) / 2;
      u.uMaxPx.value = caps.maxPx;
      u.uFadePx.value = Math.min(caps.fadePx, 1e9);
    }
  }

  return {
    group,
    update,
    onEvents,
    /** Stamps the craters of `craters` ({x, z, r}) not in the ground yet (any order with the events). */
    syncCraters(craters) {
      for (let k = 0; k < craters.length; k++) stampCrater(craters[k].x, craters[k].z, craters[k].r);
    },
    /** Stamps the soot marks of `list` ({x, z, r}) not in the ground yet (after every full state). */
    syncSoot(list) {
      for (let k = 0; k < list.length; k++) stampSoot(list[k].x, list[k].z, list[k].r);
    },
    /** Stamps the scorch marks of destroyed units (#294; match.scorch or a snapshot's `scorch`, {x, z, r}) not in the ground yet; the 'exploded' events' marks count as stamped. */
    syncScorch(list) {
      for (let k = 0; k < list.length; k++) stampSoot(list[k].x, list[k].z, list[k].r);
    },
    /** The wear map was cleared and refilled by its owner (a side switch): forgets what was stamped and stamps `craters`, `soot` and `scorch` ({x, z, r} each) again. */
    restamp(craters, soot, scorch) {
      stamped.clear(); sooted.clear();
      for (const c of craters) stampCrater(c.x, c.z, c.r);
      for (const c of soot) stampSoot(c.x, c.z, c.r);
      for (const c of scorch) stampSoot(c.x, c.z, c.r);
    },
    /** A building falls now (#255, ruin_fall.js `burst`): `s` a structure with its length, width and height; with `blast` (a size, 1 a tank's) it also explodes, `lift` metres up. */
    collapse(s) {
      const y = groundAt(s.x, s.z);
      markLanes();
      emitCollapse(fx, s, y, Math.random);
      if (s.blast) emitBlast(fx, 'destroyed', s.x, y + (s.lift ?? 1.6), s.z, y, Math.random, s.blast);
      lightNew();
    },
    /** One blast of an HQ that goes up (hq_climax.js beatsDue): from the film, with large pieces, clods and sparks; until the film is here with the particles of a tank's blast. The big one sets its ruin on fire. */
    blast(b) {
      const ground = groundAt(b.x, b.z), y = ground + b.up;
      markLanes();
      if (films.ready) {
        const across = b.size * HQ.fire / films.sheet.films.hq.fire; // metres, of its whole picture
        if (b.big) { hushFilms(films.pool, CLIMAX.hush, b.x, b.z, across * 0.6); playWave(films.pool, b.x, ground, b.z, b.size * HQ.wave, CLIMAX.waveLife); }
        if (b.fire) playFilm(films.pool, b.x, y, b.z, across, { ...CLIMAX[b.big ? 'big' : 'small'], turn: b.turn, flip: b.flip });
        emitBlast(fx, b.big ? 'havoc' : 'breakup', b.x, y + across * 0.08, b.z, ground, Math.random, b.size * (b.big ? 2 : 4));
        debris.burst(b.x, y, b.z, b.big ? DEBRIS.big : DEBRIS.small, b.size * (b.big ? 1 : 4));
      } else emitBlast(fx, 'destroyed', b.x, y + 1.6, b.z, ground, Math.random, b.size * CLIMAX.old);
      for (const f of b.fires ?? []) setFire(f.x, groundAt(f.x, f.z) + f.up, f.z, f.size); // on top of its ruin
      lightNew();
    },
    /** Behind the result (#454): what burns goes on burning (`on`), or burns out from now on. `spots` [{x, z, size}]: burnt-out places that catch fire again. */
    embers(on, spots = []) {
      fires.keep = on;
      if (films.ready) for (const s of spots) setFire(s.x, groundAt(s.x, s.z), s.z, s.size, { spot: true });
    },
    /** The film of the explosions has loaded: {texture, meta} (textures.js loadBlastFilm, makeBlastFilmTexture). */
    setFilm(sheet) { films.setSheet(sheet); },
    /** The wreckage of every kind of unit, cut now (#415; wreckage_view.js prewarm): what prewarm.js draws once. */
    prewarmPieces(kinds) { return wreckage.prewarm(kinds); },
    /** What the first explosion needs on the graphics card (prewarm.js). */
    get prewarmTextures() { return films.textures; },
    /** True while an explosion plays from the film or its pieces fly: the page draws every frame for it. */
    get filming() { return films.busy || debris.flying; },
    /** The chimneys at work from now on (#240; power_look.js POWER_MODELS.chimney at worldOf, of every building whose powerLook says works): [{x, y, z, r, tone}]. An empty list: the plumes that are out drift away. */
    setChimneys(list) { chimneys = list; },
    /** A new match: no particles, no smoke, no shells (the wear map is cleared by its owner). */
    reset() {
      clearFx(fx);
      films.reset();
      debris.reset();
      fires.clear();
      fires.keep = false;
      bombers.reset();
      wreckage.reset();
      chimneys = [];
      smoking = 0;
      stamped.clear();
      sooted.clear();
      tracers.visible = false;
      burstTail.clear();
      splashOf.clear();
      lobbed.clear();
      bigShells.clear();
      firedBy.clear();
      droneIds.clear();
      tips.clear(); tubes.clear();
      for (const c of clouds) c.obj.visible = false;
    },
    /** True while a particle lives, a burnt-out spot smokes or a hurt tank smokes (the page keeps drawing). */
    get active() { return smoking > 0 || wreckage.active || chimneys.length > 0 || films.active || debris.flying || fxActive(fx); },
  };
}
