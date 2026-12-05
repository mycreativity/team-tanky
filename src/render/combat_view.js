// Combat on screen: shells in flight, muzzle flashes, explosions, splashes, the smoke over
// wrecks, craters in the ground and the capture ring. Driven by plain data only (shells,
// events, capture), so the sandbox and the online game (Task 9, the server's snapshots) draw
// the same way; nothing here reads the match object.
//
// The look (art/LOOK_AND_FEEL.md, boards r4-A and r6-B; anti-goals: no cartoon effects, no
// comic flashes, no bouncing debris):
//   - A shell is a small dark slug with a short faint trail behind it, flying in a straight
//     line from its muzzle to its end over its flight time (combat_fx.js tracerAt). Widths
//     are in screen pixels, so it reads at every zoom.
//   - A shot: a brief warm flash just ahead of the muzzle, along the gun, and a puff of light
//     grey smoke (the shot event's x, y, z is the muzzle: RULES muzzleForward along the
//     turret, muzzleHeight above the ground).
//   - A hit, a miss and a destruction (combat_fx.js BLASTS, COLUMN): a brief fireball of
//     several metres with a hot core and a short glare on the ground, metal bits or clods
//     thrown out that arc back down and are gone where they land, and a column of dark smoke
//     (brown-grey dust for a miss on land) that rises about ten metres, drifts with the wind
//     and lingers some seconds. A miss on land throws more earth than fire, sized by its
//     crater (the 'crater' event that follows it: a heavy gun's miss throws more); a miss in
//     the water throws up a white column of spray. A destroyed tank's explosion is clearly
//     bigger, with a longer column, and its wreck then smokes for about 26 s (PLUME).
//   - A crater event stamps the crater into the wear map (wear_map.js stampCrater; the
//     terrain draws the burnt bowl and the raised rim). syncCraters(craters) stamps the
//     craters of a list that are not in the ground yet (a snapshot after joining late).
//     Both go through one ledger by position (combat_fx.js createCraterLedger), so events
//     and snapshots may come in any order and each crater is stamped once.
//   - The capture rings (setCapture(bars)): one at each capture point (capture.js
//     capturePoints: the big one at the level's 'capture' site, r 12.5, and the two small
//     ones, r 8; setPoints(points) replaces them, the online page with the server's), draped
//     on the ground like the selection rings (tank_view.js createGroundMarks): a thin ring in
//     the holder's colour (a warm grey when nobody holds it, unlike the cream order marks),
//     and an arc from the top of the ring clockwise, as long as that bar's progress, in the
//     colour of the side it leans to, over a dark edge. All rings share one mark mesh.
//
// Cost: everything is pooled. Two point clouds (combat_fx.js: matte smoke, dust, earth,
// debris, water and the unlit fireball; additive muzzle flash, hot core and glare) of fixed
// size (FX_PRESET per preset: pool size and counts, a cap on a point's size on screen with
// the bigger puffs faded, fewer and smaller puffs the closer a phone zooms in), one tracer mesh
// of TRACER_MAX shells, one mark mesh
// for the ring: at most four draw calls, each hidden while empty. No allocation per frame or
// per shot after the first frame. Particle colours are unlit, dimmed where the bake says the
// ground is in a hill's shadow, and the matte ones are hazed like the rest of the scene.
// A particle is depth-tested at the front of its ball (its point moved towards the camera by
// half its size), so a big puff is not cut straight by the ground or a hull it overlaps.

import * as THREE from 'three';
import { applyHaze } from './stage.js';
import { sampleHeight } from '../world/level.js';
import { capturePoints } from '../sim/capture.js';
import { createGroundMarks } from './tank_view.js';
import { SIDE_COLOR } from '../ui/sides.js';
import {
  KINDS, K, SOLID_FROM, createFx, emitShot, emitBlast, startPlume, stepFx, fxAlpha, fxActive, clearFx, tracerAt,
  captureArcInto, createCraterLedger, craterAfter, FX_PRESET, pointCaps, viewThin, setThin,
} from './combat_fx.js';

export const TRACER_MAX = 32; // shells drawn at once
// The particle pools and every blast's particle counts per quality preset (combat_fx.js
// FX_PRESET, with the point cap and the view thinning): laptops get the full effect; phones
// keep as much as their fill allows.
export const FX_SCALE = Object.fromEntries(Object.entries(FX_PRESET).map(([k, p]) => [k, p.scale]));
const TRACER = {
  head: { length: 1.2, halfPx: 1.3, color: '#241f1b', alpha: 0.95 }, // the slug
  trail: { length: 7, halfPx: 0.85, color: '#ebe3cf', alpha: 0.55 }, // fading to nothing behind it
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
  dust: ['#9c8566', '#b9ab91'],
  plume: ['#2c2825', '#66605a'],
  earth: ['#2f2318', '#6a5642'], // dark thrown earth, dusty as it falls
  mist: ['#e6eded', '#f4f7f7'],
  spout: ['#f2f6f6', '#ffffff'],
  dirt: ['#3a2c20', '#3a2c20'],
  metal: ['#262321', '#262321'],
  drop: ['#dbe5e7', '#eef2f2'],
};
const CRATER_REF = 1.6; // metres: the crater radius of a miss drawn at scale 1 (between light and heavy)
const SHADE_DIM = 0.55; // colour in full baked shade (as the spray)
const RING = {
  // Nobody holding it: a warm grey, never the cream of the selection and order marks.
  base: { halfPx: 1.1, alpha: 0.85, neutral: '#b8ad95', neutralAlpha: 0.45, minPx: 18 },
  arc: { halfPx: 2.4, alpha: 0.95, minPx: 18 },
  edge: { halfPx: 3.4, color: '#1e1914', alpha: 0.45 }, // a dark edge under the arc, so its colour stands out on the base ring
  verts: 1024 * 3, // the mark mesh's room: base ring, edge and arc of RING_SEGMENTS each, for three points
  start: -Math.PI / 2, // the top of the ring on screen (the camera looks along -z)
  steps: 240, // the ring is rebuilt when the progress moves by 1/steps
};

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
  bool fire = kind == ${K.fire};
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
 * @param {object} level the Level (heights, bake, the capture site)
 * @param {{terrain?: object, wear?: object, kindOf?: (id: number) => string, preset?: string, fxScale?: number}} [opts]
 *   terrain: drapes the capture ring (none without it); wear: the wear map craters go into;
 *   kindOf: a shooter's kind ('light' / 'heavy') for the size of its flash; preset: the
 *   quality preset's name (FX_PRESET; none: high's full look); fxScale: the particle pools
 *   and counts outright
 * @returns {{group, update(shells, now, dt?), onEvents(events), syncCraters(craters),
 *   setCapture(capture), reset(), readonly active: boolean}}
 */
export function createCombatView(stage, level, opts = {}) {
  const group = new THREE.Group();
  group.name = 'combat';
  const look = FX_PRESET[opts.preset] ?? FX_PRESET.high;
  const fx = createFx({ scale: opts.fxScale ?? look.scale });
  // The GPU's widest point (ALIASED_POINT_SIZE_RANGE; some phones allow less than 511 px).
  const gl = stage.renderer.getContext?.();
  const gpuMaxPx = (gl && gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)?.[1]) || 64;
  const kindOf = opts.kindOf ?? (() => 'light');
  const wear = opts.wear ?? null;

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

  const seg = { hx: 0, hy: 0, hz: 0, tx: 0, ty: 0, tz: 0 };
  function drawShells(shells, now, camera) {
    let n = 0;
    const list = shells ?? [];
    for (let k = 0; k < list.length && n < TRACER_MAX; k++) {
      const sh = list[k];
      if (!tracerAt(sh, now, TRACER.trail.length, seg)) continue;
      // The slug: a short dark piece at the head along the flight line, at least
      // TRACER.minPx long on screen (it may reach back into the barrel at launch).
      let ux = sh.to.x - sh.from.x, uy = sh.to.y - sh.from.y, uz = sh.to.z - sh.from.z;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      let headLen = TRACER.head.length;
      if (camera) {
        const dist = Math.hypot(seg.hx - camera.position.x, seg.hy - camera.position.y, seg.hz - camera.position.z);
        headLen = Math.max(headLen, TRACER.minPx * dist * pxWorld);
      }
      segment(n * 2, seg.hx, seg.hy, seg.hz, seg.hx - ux * headLen, seg.hy - uy * headLen, seg.hz - uz * headLen, TRACER.head.halfPx, headRgb, TRACER.head.alpha, TRACER.head.alpha);
      segment(n * 2 + 1, seg.hx, seg.hy, seg.hz, seg.tx, seg.ty, seg.tz, TRACER.trail.halfPx, trailRgb, TRACER.trail.alpha, 0);
      n++;
    }
    tracers.visible = n > 0;
    if (!n) return;
    for (let k = 0; k < tAttrs.length; k++) tAttrs[k].needsUpdate = true; // small buffers: sent whole (no update-range objects)
    tGeometry.setDrawRange(0, n * 12);
  }

  // ---- The capture rings
  const MAX_POINTS = 3;
  let rings = capturePoints(level).slice(0, MAX_POINTS);
  const marks = opts.terrain ? createGroundMarks(opts.terrain.uniforms, RING.verts) : null;
  if (marks) group.add(marks.mesh);
  // What each ring shows now (-2: nothing built yet); fixed arrays, nothing allocated per frame.
  const ringOwner = new Int8Array(MAX_POINTS).fill(-2), ringSide = new Int8Array(MAX_POINTS).fill(-2), ringStep = new Int16Array(MAX_POINTS).fill(-1);
  const arcs = Array.from({ length: MAX_POINTS }, () => ({ owner: -1, side: -1, fraction: 0 }));
  let redraw = true; // the next setCapture builds the mesh again (new rings, a reset)
  function setCapture(bars) {
    if (!marks) return;
    let changed = redraw;
    redraw = false;
    for (let i = 0; i < rings.length; i++) {
      const { owner, side, fraction } = captureArcInto(bars ? bars[i] : null, arcs[i]);
      const step = Math.round(fraction * RING.steps);
      if (owner !== ringOwner[i] || side !== ringSide[i] || step !== ringStep[i]) changed = true;
      ringOwner[i] = owner; ringSide[i] = side; ringStep[i] = step;
    }
    if (!changed) return;
    const m = marks.builder;
    m.begin();
    for (let i = 0; i < rings.length; i++) {
      const p = rings[i], owner = ringOwner[i], side = ringSide[i], fraction = arcs[i].fraction;
      const owned = owner >= 0;
      m.ring(p.x, p.z, p.r, RING.base.minPx, RING.base.halfPx, owned ? SIDE_COLOR[owner] : RING.base.neutral, owned ? RING.base.alpha : RING.base.neutralAlpha);
      if (side >= 0 && ringStep[i] > 0) {
        const a1 = RING.start + fraction * Math.PI * 2;
        m.arc(p.x, p.z, p.r, RING.arc.minPx, RING.edge.halfPx, RING.edge.color, RING.edge.alpha, RING.start, a1);
        m.arc(p.x, p.z, p.r, RING.arc.minPx, RING.arc.halfPx, SIDE_COLOR[side], RING.arc.alpha, RING.start, a1);
      }
    }
    m.end();
  }
  /** The rings' places (the online page: the server's rings); the rings are drawn again. */
  function setPoints(list) {
    rings = (list ?? []).slice(0, MAX_POINTS);
    redraw = true;
    setCapture(null);
  }
  setCapture(null);

  // ---- Events
  const stamped = createCraterLedger();
  const stampCrater = (x, z, r) => { if (stamped.add(x, z) && wear) wear.stampCrater(x, z, r); };
  function onEvents(events) {
    markLanes();
    for (let k = 0; k < events.length; k++) {
      const e = events[k];
      switch (e.type) {
        case 'shot': {
          let dx = (e.to?.x ?? e.x + 1) - e.x, dz = (e.to?.z ?? e.z) - e.z;
          const l = Math.hypot(dx, dz) || 1;
          dx /= l; dz /= l;
          emitShot(fx, e.x, e.y, e.z, dx, dz, kindOf(e.id) === 'heavy', groundAt(e.x, e.z), Math.random);
          break;
        }
        case 'hit':
          emitBlast(fx, e.damage > 0 ? 'tank' : 'wreck', e.x, e.y, e.z, groundAt(e.x, e.z), Math.random);
          break;
        case 'miss':
          if (e.water) emitBlast(fx, 'water', e.x, Math.max(0, e.y), e.z, Math.max(0, e.y ?? 0), Math.random);
          else emitBlast(fx, 'ground', e.x, e.y, e.z, e.y, Math.random, craterAfter(events, k, CRATER_REF) / CRATER_REF);
          break;
        case 'crater':
          stampCrater(e.x, e.z, e.r);
          break;
        case 'destroyed': {
          const y = groundAt(e.x, e.z);
          emitBlast(fx, 'destroyed', e.x, y + 1.6, e.z, y, Math.random);
          startPlume(fx, e.x, y, e.z, e.heading ?? 0);
          break;
        }
        default:
      }
    }
    lightNew();
  }

  // ---- Per frame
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
   * has a result (its frozen shells are never drawn).
   */
  function update(shells, now, dt, camera = null) {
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
    drawShells(shells, now, camera);

    if (dt > 0) {
      markLanes();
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
    setPoints,
    setCapture,
    /** Stamps the craters of `craters` ({x, z, r}) not in the ground yet (any order with the events). */
    syncCraters(craters) {
      for (let k = 0; k < craters.length; k++) stampCrater(craters[k].x, craters[k].z, craters[k].r);
    },
    /** A new match: no particles, no smoke, no shells, the ring empty (the wear map is cleared by its owner). */
    reset() {
      clearFx(fx);
      stamped.clear();
      redraw = true;
      setCapture(null);
      tracers.visible = false;
      for (const c of clouds) c.obj.visible = false;
    },
    /** True while a particle lives or a wreck smokes (the page keeps drawing). */
    get active() { return fxActive(fx); },
  };
}
