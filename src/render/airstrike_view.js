// The Vulture in the air (issue #437; wiki Spec-2026-12-23-vulture-design): the aircraft, its shadow on the ground and the bombs that leave it.
//
//   const aircraft = createAirstrikeView(stage, models, groundAt); // after createTankView (stage.unitLook)
//   aircraft.update(list, wallTime, dt, camera);  // every frame; list: sim/airstrike.js flightsShown, or net/online_view.js `aircraft`
//
// The model: assets/models/units/airstrike/ (tools/blender/kit/airstrike.py), nose +x, y up. Near it has two bay doors and four fans that move; medium and far are
// one body. It wears its side's camouflage through the tanks' own material, so it needs no program of its own. A side has at most one or two in the air: per
// aircraft one draw call for the body, near two more (doors, fans); one for all bombs and one for all shadows. All made with the view and hidden, for prewarm.js.
//
// The rules give only place, heading, whether it falls and how far the bay is (`bay`, sim/airstrike.js bayOf). The lean into a turn, the doors' swing, the nose that
// drops and the bombs' way down are made here. The aircraft and its shadow are the warning: they are drawn on every preset, also over the fog.

import * as THREE from 'three';
import { RULES } from '../sim/rules.js';
import { LOD3_PHONE_MID, LOD3_PHONE_FAR } from './props_layout.js';
import { createFlyerShadows } from './bomber_drone_view.js';
import { UNITS, maskName, matchModelNames } from './model_files.js';

const ID = 'airstrike';
export const AIRSTRIKE_BOMB = 'units/airstrike/airstrike_bomb';
/** Every model this view draws, and its mask: main.js loads them. */
export const AIRSTRIKE_MODELS = Object.freeze([...matchModelNames(UNITS, ID), AIRSTRIKE_BOMB]);
export const AIRSTRIKE_MASK = maskName(UNITS, ID, 1);

export const OPEN = (95 * Math.PI) / 180; // rad, a bay door: the twin of tools/blender/kit/airstrike.py OPEN
const DOOR_S = 0.8; // seconds a door takes
const LEAN = { most: 0.5, rate: 0.6, settle: 3 }; // rad at most, rad for each rad/s of turning, how fast it follows (1/s)
const FALL = { nose: 0.55, roll: 0.9, seconds: 2 }; // rad at the ground
const SPIN = 21; // rad/s of the fans: not in step with a frame
const BOMB = { below: 1.7, apart: 0.45, curve: 1.4, size: 1.35 }; // metres under the middle, beside it; how it speeds up; a little over life size, to be seen
const CLEAR = [16, 30]; // metres from the camera: nearer it fades, so it never fills the screen in the nearest view
const BAND = 0.05; // a level's switch, as the units'
const SHADOW = { dark: 0.5, soft: 0.7 }; // darkness, the edge's blur (m)
const ROOM = 4; // aircraft a mesh holds; doubled when more fly
const BOMBS = 32;

// |across| against the edges of the wings, the tail and the body (tools/sculta/units/airstrike/lod1), metres; about the distance inside.
const OUTLINE = /* glsl */ `
float inside(vec2 p) {
  float a = abs(p.y);
  float wing = min(min((4.6 - 0.445 * a - p.x) * 0.91, (p.x + 1.4 + 0.155 * a) * 0.98), 15.0 - a);
  float tail = min(min((-7.6 - 0.385 * a - p.x) * 0.93, p.x + 10.4 + 0.115 * a), 5.2 - a);
  float body = min(1.45 - a, (11.0 - abs(p.x)) * 0.35);
  return max(max(wing, tail), body);
}
`;

const clamp01 = (v) => Math.min(1, Math.max(0, v || 0));
const smooth = (v) => v * v * (3 - 2 * v);
const turnOf = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _big = new THREE.Vector3(BOMB.size, BOMB.size, BOMB.size);
const _m = new THREE.Matrix4(), _n = new THREE.Matrix4(), _r = new THREE.Matrix4();

/** One frame of what the page makes itself for aircraft `d`, in `s` {heading, lean, door, falls}: pure but for `s`. */
export function stepLook(s, d, dt) {
  if (!(dt > 0)) return s;
  const turning = turnOf(d.heading - s.heading) / dt, want = Math.max(-LEAN.most, Math.min(LEAN.most, turning * LEAN.rate));
  s.heading = d.heading;
  s.lean += (want - s.lean) * Math.min(1, dt * LEAN.settle);
  const open = d.bay >= 0 && d.bay < RULES.airstrike.bombs && !d.falling ? 1 : 0;
  s.door += Math.max(-dt / DOOR_S, Math.min(dt / DOOR_S, open - s.door));
  if (d.falling) s.falls = Math.min(1, s.falls + dt / FALL.seconds);
  return s;
}

/** The pose of aircraft `d` with look `s` into `m`: it leans into its turn (the right wing down when it turns right), and drops its nose and rolls over as it falls. */
export function aircraftMatrix(d, s, m) {
  const k = s.falls * s.falls;
  _e.set(s.lean + FALL.roll * k, -d.heading, -FALL.nose * k, 'YZX');
  return m.compose(_p.set(d.x, d.y, d.z), _q.setFromEuler(_e), _one);
}

/** Where a bomb `b` {x, y, z, vx, vz, floor, age} is, into `out`: straight on with the aircraft's speed, and down to `floor` in bombFall seconds. `nose`: rad down. */
export function bombAt(b, out = {}) {
  const T = RULES.airstrike.bombFall, k = clamp01(b.age / T), drop = b.y - b.floor;
  out.x = b.x + b.vx * b.age; out.z = b.z + b.vz * b.age;
  out.y = b.y - drop * k ** BOMB.curve;
  out.nose = Math.atan2((drop * BOMB.curve * k ** (BOMB.curve - 1)) / T, Math.hypot(b.vx, b.vz) || 1);
  return out;
}

/**
 * @param {{scene: THREE.Scene, unitLook?: {materialOf(kind: string, side: number): THREE.Material, terrain: object|null}}} stage
 * @param {Map<string, {parts: {name: string, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4}[]}|null>} models with AIRSTRIKE_MODELS
 * @param {(x: number, z: number) => number} groundAt
 */
export function createAirstrikeView(stage, models, groundAt) {
  const look = stage.unitLook ?? null, plain = look ? null : new THREE.MeshLambertMaterial({ vertexColors: true });
  const levels = matchModelNames(UNITS, ID).map((n) => models.get(n)?.parts ?? null), bombModel = models.get(AIRSTRIKE_BOMB)?.parts?.[0] ?? null;
  if (levels.some((l) => !l)) console.warn('airstrike: a model is not loaded; the Vulture is drawn without it');
  const near = levels[0] ?? [], doors = near.filter((p) => p.name.startsWith('door')), fans = near.filter((p) => p.name.startsWith('fan'));
  const pools = []; // every instanced mesh with its count of this frame
  const material = (side) => (look ? look.materialOf(ID, side) : plain);

  function fit(pool, room) {
    if (pool.mesh) { stage.scene.remove(pool.mesh); pool.mesh.geometry.dispose(); pool.mesh.dispose(); }
    const g = pool.base.clone(), fill = (name, v) => { const a = new Float32Array(room * 4); for (let i = 0; i < room; i++) a.set(v, i * 4); g.setAttribute(name, new THREE.InstancedBufferAttribute(a, 4)); };
    fill('aTankBake', [-1000, 0, 1, 1]); // high over the ground: the whole sun and sky, no mud
    fill('aTankLook', [0, 0, 1, 0]);
    fill('aTankPlate', [-1, 1, -1, 0]); // no number, with the side's logo
    const mesh = pool.mesh = new THREE.InstancedMesh(g, material(pool.side), room);
    mesh.name = pool.name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false; mesh.receiveShadow = true; // as the units' pools: the same program
    mesh.count = 0; mesh.visible = false;
    pool.room = room;
    stage.scene.add(mesh);
  }
  function pool(part, side, name, room) {
    if (!part) return null;
    const p = { base: part.geometry, side, name, n: 0, room: 0, mesh: null };
    fit(p, room); pools.push(p);
    return p;
  }
  const bodyOf = (parts) => parts?.find((p) => p.name === 'body') ?? null;
  const sides = [0, 1].map((side) => ({
    bodies: levels.map((parts, i) => ({ part: bodyOf(parts), pool: pool(bodyOf(parts), side, `airstrike ${side} ${['near', 'mid', 'far'][i]}`, ROOM) })),
    doors: pool(doors[0], side, `airstrike ${side} doors`, ROOM * 2), fans: pool(fans[0], side, `airstrike ${side} fans`, ROOM * 4),
  }));
  const bombs = pool(bombModel, 0, 'airstrike bombs', BOMBS);
  let shadows = null, shadowRoom = ROOM;
  if (look?.terrain) { shadows = createFlyerShadows(look.terrain, { size: [32, 24], outline: OUTLINE, grid: 24 }); shadows.mesh.name = 'airstrike shadows'; shadows.fit(shadowRoom); stage.scene.add(shadows.mesh); }

  const state = new Map(); // id -> stepLook's, and {level, bay: bombs let go so far, seen}
  const falling = []; // the bombs on their way down
  const spot = {};
  let mid = LOD3_PHONE_MID, far = LOD3_PHONE_FAR, drawn = 0;

  function put(p, matrix, fade = 1) {
    if (!p) return;
    if (p.n >= p.room) { const had = p.mesh.instanceMatrix.array, looks = p.mesh.geometry.getAttribute('aTankLook').array; fit(p, p.room * 2); p.mesh.instanceMatrix.array.set(had); p.mesh.geometry.getAttribute('aTankLook').array.set(looks); }
    const at = p.mesh.geometry.getAttribute('aTankLook');
    if (at.array[p.n * 4 + 2] !== fade) { at.array[p.n * 4 + 2] = fade; at.needsUpdate = true; }
    p.mesh.setMatrixAt(p.n++, matrix);
  }
  /** The level at camera distance `d`, with a band round each switch so that it does not flicker. */
  function levelAt(d, was) {
    const a = mid * (was > 0 ? 1 - BAND : 1), b = far * (was > 1 ? 1 - BAND : 1);
    return d < a ? 0 : d < b ? 1 : 2;
  }
  function letGo(d, i) {
    const v = RULES.airstrike.speed, c = Math.cos(d.heading), n = Math.sin(d.heading), side = (i % 2 ? 1 : -1) * BOMB.apart, x = d.x - n * side, z = d.z + c * side, T = RULES.airstrike.bombFall;
    if (falling.length < BOMBS) falling.push({ x, y: d.y - BOMB.below, z, vx: c * v, vz: n * v, heading: d.heading, floor: groundAt(x + c * v * T, z + n * v * T), age: 0 });
  }

  return {
    get meshes() { return pools.map((p) => p.mesh); },
    get shadows() { return shadows?.mesh ?? null; },
    get bombs() { return falling; },
    /** True while something of it moves: the page keeps drawing. */
    get animating() { return drawn > 0 || falling.length > 0; },
    setLod3Distances(m, f) { mid = m; far = f; },
    /** For prewarm.js `once` (#415). */
    prewarm() { return [...pools.map((p) => p.mesh), shadows?.mesh].filter(Boolean); },
    prewarmTextures() { return [models.get(AIRSTRIKE_MASK)].filter(Boolean); },
    update(list, time, dt, camera = null) {
      if (!list.length && !drawn && !falling.length) { if (state.size) state.clear(); return; }
      dt = Math.min(Math.max(dt || 0, 0), 0.1);
      for (const p of pools) p.n = 0;
      for (const s of state.values()) s.seen = false;
      drawn = list.length;
      if (shadows && drawn > shadowRoom) shadows.fit(shadowRoom = drawn * 2);
      for (let i = 0; i < list.length; i++) {
        const d = list[i], own = sides[d.side === 1 ? 1 : 0];
        let s = state.get(d.id);
        if (!s) state.set(d.id, s = { heading: d.heading, lean: 0, door: d.bay >= 0 && d.bay < RULES.airstrike.bombs ? 1 : 0, falls: 0, level: 0, bay: Math.max(0, d.bay), seen: true }); // what fell before it was seen here is gone
        s.seen = true;
        stepLook(s, d, dt);
        for (; s.bay < d.bay; s.bay++) letGo(d, s.bay);
        const away = camera ? camera.position.distanceTo(_p.set(d.x, d.y, d.z)) : 0;
        s.level = camera ? levelAt(away, s.level) : 0;
        const fade = camera ? smooth(clamp01((away - CLEAR[0]) / (CLEAR[1] - CLEAR[0]))) : 1, body = own.bodies[s.level];
        aircraftMatrix(d, s, _m);
        if (body.pool && fade > 0) {
          put(body.pool, _n.multiplyMatrices(_m, body.part.matrix), fade);
          if (s.level === 0) {
            _r.makeRotationX(OPEN * smooth(s.door));
            for (const p of doors) put(own.doors, _n.multiplyMatrices(_m, p.matrix).multiply(_r), fade);
            for (let k = 0; k < fans.length; k++) put(own.fans, _n.multiplyMatrices(_m, fans[k].matrix).multiply(_r.makeRotationX(time * SPIN + k)), fade);
          }
        }
        shadows?.set(i, d.x, d.z, d.heading, SHADOW.dark, 1, SHADOW.soft);
      }
      for (const [id, s] of state) if (!s.seen) state.delete(id);
      let left = 0;
      for (const b of falling) {
        b.age += dt;
        if (b.age >= RULES.airstrike.bombFall) continue; // its explosion comes with the event
        falling[left++] = b;
        if (!bombs) continue;
        bombAt(b, spot);
        _e.set(0, -b.heading, -spot.nose, 'YZX');
        put(bombs, _n.compose(_p.set(spot.x, spot.y, spot.z), _q.setFromEuler(_e), _big).multiply(bombModel.matrix));
      }
      falling.length = left;
      for (const p of pools) { p.mesh.count = p.n; p.mesh.visible = p.n > 0; if (p.n) p.mesh.instanceMatrix.needsUpdate = true; }
      shadows?.show(drawn);
    },
    /** Another match: nothing in the air. */
    reset() { state.clear(); falling.length = 0; for (const p of pools) { p.mesh.count = 0; p.mesh.visible = false; } shadows?.show(0); drawn = 0; },
    dispose() {
      for (const p of pools) { stage.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.dispose(); }
      if (shadows) { stage.scene.remove(shadows.mesh); shadows.mesh.geometry.dispose(); shadows.mesh.material.dispose(); }
      plain?.dispose();
    },
  };
}
