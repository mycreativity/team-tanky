// The picture of combat without Three.js (so Node tests can check it): pooled particles for
// muzzle flashes, explosions, splashes and the smoke of wrecks, where a shell is drawn, and
// what the capture ring shows. combat_view.js draws it. Picture only (never in the match
// state), so Math.random is fine here; every emitter takes `rand` for the tests.
//
// Pools: two point pools of fixed size, allocated once (typed arrays, struct of arrays), so a
// shot or a frame allocates nothing:
//   glow   drawn additively: the muzzle flash and the fireball (short, warm, never a cartoon
//          star: soft discs that cool from pale yellow to dark red as they die)
//   matte  drawn with ordinary blending: smoke, dust, dirt, metal bits, water
// Each pool is split into lanes, each lane a ring of its own fixed size (LANES), so one kind
// of effect can never push out another: ten wreck plumes cannot evict the smoke of a fresh
// explosion. A full lane reuses its oldest slot.
//
// Kinds (KINDS, their numbers are what the shaders read):
//   flash   glow: the muzzle flash, about 0.08 s, along the gun
//   fire    glow: the fireball, about 0.3-0.5 s, grows, rises a little
//   smoke   dark smoke of an explosion: grows, rises slowly, drifts with the wind, 2-4 s
//   muzzle  light grey smoke at the muzzle, pushed forward, 1-1.6 s
//   dust    light earth dust of a ground impact, low and wide
//   plume   the slow column over a wreck (plumes below)
//   dirt    clods thrown up by an explosion: fall under gravity and are gone where they land
//           again (no bouncing)
//   metal   dark bits from a hit on a tank, falling the same way
//   drop    water thrown up by a miss in the water, falling back
//   mist    the pale spray over that splash
//
// Plumes: a wreck smokes for PLUME.life seconds (one emitter each, at most PLUME_MAX), dense
// at first and thinning out to nothing; then the wreck stands cold (no permanent smoulder:
// it would keep a phone drawing every frame after the match).

export const KINDS = ['flash', 'fire', 'smoke', 'muzzle', 'dust', 'plume', 'dirt', 'metal', 'drop', 'mist'];
export const K = Object.fromEntries(KINDS.map((k, i) => [k, i]));
const GRAVITY = 9.8;
export const WIND = { x: 0.7, z: 0.35 }; // m/s the smoke drifts (one wind for the island)

// Lanes per pool: [name, size]. The fixed caps per effect type.
export const LANES = {
  glow: [['flash', 24], ['fire', 48]],
  // plume: PLUME_MAX young plumes at about 32 live puffs each (rate x life), so wrecks dying
  // together never reach the cap (a full lane would drop the columns' tops).
  matte: [['smoke', 256], ['muzzle', 64], ['dust', 64], ['plume', 384], ['debris', 192], ['water', 64]],
};

// Per kind: lane, life (s), size (m), growth (m/s), drag (1/s), gravity (falls), buoyancy
// (m/s² up), opacity.
export const SPEC = {
  flash: { pool: 'glow', lane: 'flash', life: [0.06, 0.09], size: [1, 1], grow: 4, drag: 0, falls: false, lift: 0, alpha: 0.85 },
  fire: { pool: 'glow', lane: 'fire', life: [0.26, 0.42], size: [1.3, 2.0], grow: 2.8, drag: 3, falls: false, lift: 2.5, alpha: 0.62 },
  smoke: { pool: 'matte', lane: 'smoke', life: [2.2, 3.6], size: [1.2, 2.0], grow: 1.6, drag: 1.8, falls: false, lift: 0.6, alpha: 0.62 },
  muzzle: { pool: 'matte', lane: 'muzzle', life: [1.0, 1.6], size: [0.6, 0.9], grow: 1.3, drag: 2.2, falls: false, lift: 0.3, alpha: 0.34 },
  dust: { pool: 'matte', lane: 'dust', life: [1.2, 2.0], size: [1.4, 2.2], grow: 1.8, drag: 2.0, falls: false, lift: 0.1, alpha: 0.45 },
  plume: { pool: 'matte', lane: 'plume', life: [5, 7.5], size: [1.1, 1.6], grow: 0.8, drag: 0.6, falls: false, lift: 0.15, alpha: 0.62 },
  dirt: { pool: 'matte', lane: 'debris', life: [1.6, 2.4], size: [0.16, 0.34], grow: 0, drag: 0.3, falls: true, lift: 0, alpha: 1 },
  metal: { pool: 'matte', lane: 'debris', life: [1.6, 2.4], size: [0.12, 0.26], grow: 0, drag: 0.2, falls: true, lift: 0, alpha: 1 },
  drop: { pool: 'matte', lane: 'water', life: [1.2, 2.0], size: [0.26, 0.44], grow: 0.3, drag: 0.5, falls: true, lift: 0, alpha: 0.85 },
  mist: { pool: 'matte', lane: 'water', life: [1.2, 2.0], size: [1.6, 2.4], grow: 2.2, drag: 2.0, falls: false, lift: 0.4, alpha: 0.42 },
};

const SPEC_BY_K = KINDS.map((k) => SPEC[k]);

export const PLUME_MAX = 12; // wrecks smoking at once
export const PLUME = {
  life: 26, // seconds a wreck smokes
  rate: 5, // puffs a second at first ...
  thin: 1.6, // ... falling as (1 - age / life) ^ thin
  rise: [1.3, 2.1], // m/s up at the start
  height: 1.6, // metres above the wreck's ground where the smoke leaves the engine deck
  back: 1.6, // metres behind the hull's centre
};

/** One pool of `lanes` [[name, size], ...]: struct of arrays, every slot free (kind -1). */
export function createPool(lanes) {
  const max = lanes.reduce((n, [, size]) => n + size, 0);
  const laneOf = {};
  let start = 0;
  for (const [name, size] of lanes) { laneOf[name] = { start, size, next: 0 }; start += size; }
  return {
    max, lanes: laneOf,
    x: new Float32Array(max), y: new Float32Array(max), z: new Float32Array(max),
    vx: new Float32Array(max), vy: new Float32Array(max), vz: new Float32Array(max),
    age: new Float32Array(max), life: new Float32Array(max), size: new Float32Array(max),
    floor: new Float32Array(max), // ground height where a falling particle lands
    scale: new Float32Array(max), // opacity factor given at birth (a thinning plume)
    seed: new Float32Array(max), // 0..1, the shape of a smoke puff
    kind: new Int8Array(max).fill(-1),
  };
}

/** Both pools and the plume emitters: the whole effect state, allocated once. */
export function createFx() {
  return {
    glow: createPool(LANES.glow),
    matte: createPool(LANES.matte),
    plumes: {
      x: new Float32Array(PLUME_MAX), y: new Float32Array(PLUME_MAX), z: new Float32Array(PLUME_MAX),
      age: new Float32Array(PLUME_MAX), owed: new Float32Array(PLUME_MAX), live: new Uint8Array(PLUME_MAX), next: 0,
    },
  };
}

const lerp = (r, a, b) => a + (b - a) * r;

/**
 * A new particle of `kind` at (x, y, z) with velocity (vx, vy, vz); `floor` the ground height
 * where a falling one is gone. Returns its slot.
 */
export function spawn(fx, kind, x, y, z, vx, vy, vz, floor, rand, sizeScale = 1, alphaScale = 1) {
  const s = SPEC[kind];
  const pool = fx[s.pool], lane = pool.lanes[s.lane];
  const i = lane.start + lane.next;
  lane.next = (lane.next + 1) % lane.size;
  pool.kind[i] = K[kind];
  pool.x[i] = x; pool.y[i] = y; pool.z[i] = z;
  pool.vx[i] = vx; pool.vy[i] = vy; pool.vz[i] = vz;
  pool.age[i] = 0;
  pool.life[i] = lerp(rand(), s.life[0], s.life[1]);
  pool.size[i] = lerp(rand(), s.size[0], s.size[1]) * sizeScale;
  pool.floor[i] = floor;
  pool.scale[i] = alphaScale;
  pool.seed[i] = rand();
  return i;
}

// [metres ahead of the muzzle, size factor]: overlapping discs that taper into one flash.
const FLASHES = [[0.25, 1.4], [0.8, 0.9], [1.3, 0.45]];
export const FLASH_JITTER = { side: 0.15, size: 0.2 }; // metres sideways, share of the size (either way)

/**
 * The muzzle flash and smoke puff of a shot from the muzzle (x, y, z), firing along the unit
 * direction (dx, dz) on the ground plane; `heavy` a bigger flash. `floor` the ground height.
 */
export function emitShot(fx, x, y, z, dx, dz, heavy, floor, rand) {
  const s = heavy ? 1.3 : 1;
  // Three soft overlapping discs along the gun, the biggest at the muzzle, each a little off
  // the line and of its own size, so they read as one short tapered flash, not a row of beads.
  for (let f = 0; f < FLASHES.length; f++) {
    const ahead = FLASHES[f][0] * s, side = (rand() * 2 - 1) * FLASH_JITTER.side;
    const size = FLASHES[f][1] * s * (1 + (rand() * 2 - 1) * FLASH_JITTER.size);
    spawn(fx, 'flash', x + dx * ahead - dz * side, y, z + dz * ahead + dx * side, dx * 2, 0, dz * 2, floor, rand, size);
  }
  for (let k = 0; k < 3; k++) {
    const v = lerp(rand(), 2.5, 5) * s, side = (rand() - 0.5) * 1.6;
    spawn(fx, 'muzzle', x + dx * 0.8, y, z + dz * 0.8, dx * v - dz * side, lerp(rand(), 0.1, 0.5), dz * v + dx * side, floor, rand, s);
  }
}

// Explosions per kind of impact: [kind, count, size factor, speed out (m/s), speed up (m/s)].
export const BLASTS = {
  ground: [['fire', 3, 1, 1.5, 1.5], ['smoke', 6, 1, 1.6, 1.2], ['dust', 4, 1, 3, 0.4], ['dirt', 16, 1, 4.5, 7]],
  tank: [['fire', 3, 0.9, 1.2, 1.2], ['smoke', 5, 0.9, 1.2, 1.2], ['metal', 7, 1, 4, 5.5], ['dirt', 4, 0.9, 3, 4]],
  wreck: [['fire', 2, 0.7, 1, 1], ['smoke', 3, 0.8, 1, 1], ['metal', 3, 1, 3, 4]],
  destroyed: [['fire', 5, 1.5, 2.2, 2.5], ['smoke', 10, 1.4, 2, 1.6], ['metal', 12, 1.1, 5, 8], ['dirt', 8, 1, 4, 6], ['dust', 3, 1.3, 3, 0.4]],
  water: [['drop', 22, 1, 1.8, 9], ['mist', 6, 1, 1.5, 1.6]],
};

/**
 * An explosion of `type` (BLASTS: 'ground', 'tank', 'wreck', 'destroyed', 'water') at
 * (x, y, z), over ground at height `floor`.
 */
export function emitBlast(fx, type, x, y, z, floor, rand) {
  const parts = BLASTS[type];
  for (let b = 0; b < parts.length; b++) {
    const part = parts[b], kind = part[0], count = part[1], sizeScale = part[2], out = part[3], up = part[4];
    for (let k = 0; k < count; k++) {
      const a = rand() * Math.PI * 2, o = out * lerp(rand(), 0.35, 1);
      const vy = up * lerp(rand(), kind === 'drop' ? 0.55 : 0.4, 1);
      // Fire and smoke start a little spread out, so the ball is not one disc.
      const spread = kind === 'fire' || kind === 'smoke' ? 0.6 * sizeScale : 0.2;
      const px = x + Math.cos(a) * spread * rand(), pz = z + Math.sin(a) * spread * rand();
      // Water and dirt are thrown from the ground; fire and smoke start where the shell burst.
      const py = kind === 'drop' || kind === 'mist' ? floor + 0.1 : y;
      spawn(fx, kind, px, py, pz, Math.cos(a) * o, vy, Math.sin(a) * o, floor, rand, sizeScale);
    }
  }
}

/** A wreck starts to smoke at (x, z) on ground height y, facing `heading`. Returns its emitter or -1. */
export function startPlume(fx, x, y, z, heading = 0) {
  const p = fx.plumes;
  // A free emitter, else the oldest (the next in the ring).
  let i = -1;
  for (let k = 0; k < PLUME_MAX; k++) if (!p.live[k]) { i = k; break; }
  if (i < 0) { i = p.next; p.next = (p.next + 1) % PLUME_MAX; }
  p.x[i] = x - Math.cos(heading) * PLUME.back;
  p.z[i] = z - Math.sin(heading) * PLUME.back;
  p.y[i] = y + PLUME.height;
  p.age[i] = 0; p.owed[i] = 0; p.live[i] = 1;
  return i;
}

/** How thick plume smoke is at emitter age `age` (1 at first, 0 when it stops). */
export function plumeStrength(age) {
  return age >= PLUME.life ? 0 : (1 - age / PLUME.life) ** PLUME.thin;
}

/** Moves every particle on by `dt` seconds, emits the plumes' puffs, frees the dead and the landed. */
export function stepFx(fx, dt, rand) {
  if (!(dt > 0)) return;
  const p = fx.plumes;
  for (let i = 0; i < PLUME_MAX; i++) {
    if (!p.live[i]) continue;
    p.age[i] += dt;
    const strength = plumeStrength(p.age[i]);
    if (strength <= 0) { p.live[i] = 0; continue; }
    p.owed[i] += PLUME.rate * strength * dt;
    while (p.owed[i] >= 1) {
      p.owed[i] -= 1;
      const a = rand() * Math.PI * 2, r = rand() * 0.5;
      spawn(fx, 'plume', p.x[i] + Math.cos(a) * r, p.y[i], p.z[i] + Math.sin(a) * r,
        Math.cos(a) * 0.2, lerp(rand(), PLUME.rise[0], PLUME.rise[1]), Math.sin(a) * 0.2, 0, rand,
        lerp(strength, 0.7, 1), lerp(strength, 0.45, 1));
    }
  }
  stepPool(fx.glow, dt);
  stepPool(fx.matte, dt);
}

function stepPool(pool, dt) {
  for (let i = 0; i < pool.max; i++) {
    const k = pool.kind[i];
    if (k < 0) continue;
    const s = SPEC_BY_K[k];
    pool.age[i] += dt;
    if (pool.age[i] >= pool.life[i]) { pool.kind[i] = -1; continue; }
    const damp = Math.exp(-s.drag * dt);
    if (s.falls) {
      pool.vx[i] *= damp; pool.vz[i] *= damp;
      pool.vy[i] -= GRAVITY * dt;
    } else {
      // Gas: slows down towards the wind and rises by its buoyancy.
      pool.vx[i] = WIND.x + (pool.vx[i] - WIND.x) * damp;
      pool.vz[i] = WIND.z + (pool.vz[i] - WIND.z) * damp;
      pool.vy[i] = pool.vy[i] * damp + s.lift * dt;
    }
    pool.x[i] += pool.vx[i] * dt; pool.y[i] += pool.vy[i] * dt; pool.z[i] += pool.vz[i] * dt;
    pool.size[i] += s.grow * dt;
    if (s.falls && pool.vy[i] < 0 && pool.y[i] <= pool.floor[i]) pool.kind[i] = -1; // landed: gone, no bounce
  }
}

/** Opacity of slot i: in quickly, out over its life (gas) or at the very end (falling bits). */
export function fxAlpha(pool, i) {
  const k = pool.kind[i];
  if (k < 0) return 0;
  const s = SPEC_BY_K[k], t = pool.age[i] / pool.life[i];
  const fadeIn = k === K.flash || s.falls ? 1 : Math.min(1, pool.age[i] / 0.12);
  const out = s.falls ? 1 - Math.max(0, (t - 0.85) / 0.15) : k === K.flash || k === K.fire ? (1 - t) ** 1.2 : (1 - t) ** 1.6;
  return s.alpha * pool.scale[i] * fadeIn * out;
}

/** How many particles live in `pool`. */
export function poolAlive(pool) {
  let n = 0;
  for (let i = 0; i < pool.max; i++) if (pool.kind[i] >= 0) n++;
  return n;
}

/** True while anything is alive or a wreck still smokes. */
export function fxActive(fx) {
  for (let i = 0; i < PLUME_MAX; i++) if (fx.plumes.live[i]) return true;
  return poolAlive(fx.glow) > 0 || poolAlive(fx.matte) > 0;
}

/** Empties every pool and stops every plume (a new match). */
export function clearFx(fx) {
  for (const pool of [fx.glow, fx.matte]) {
    pool.kind.fill(-1);
    for (const lane of Object.values(pool.lanes)) lane.next = 0;
  }
  fx.plumes.live.fill(0);
  fx.plumes.next = 0;
}

// ---------------------------------------------------------------------------
// Shells

/**
 * Where shell {from, to, t0, flight} is drawn at match time `now`, with a trail of at most
 * `trail` metres behind it: writes head and tail into `out` ({hx, hy, hz, tx, ty, tz}) and
 * returns true, or returns false when the shell has landed (now >= t0 + flight). Before t0
 * (the drawn time lags the sim by up to a step) it sits at the muzzle.
 */
export function tracerAt(shell, now, trail, out) {
  const flight = shell.flight > 0 ? shell.flight : 1e-6;
  const k = (now - shell.t0) / flight;
  if (!(k < 1)) return false;
  const p = Math.max(0, k);
  const f = shell.from, t = shell.to;
  const dx = t.x - f.x, dy = t.y - f.y, dz = t.z - f.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  out.hx = f.x + dx * p; out.hy = f.y + dy * p; out.hz = f.z + dz * p;
  const back = Math.min(trail, len * p) / len; // the trail never reaches behind the muzzle
  out.tx = out.hx - dx * back; out.ty = out.hy - dy * back; out.tz = out.hz - dz * back;
  return true;
}

// ---------------------------------------------------------------------------
// The capture ring

/**
 * What the ring at the capture site shows for match.capture {owner, progress} (progress +1
 * all side 0, -1 all side 1), written into `out` {owner, side, fraction} (nothing allocated:
 * combat_view.js calls it every frame) and returned: the owner (0, 1, or -1 for nobody) draws
 * the base ring in its colour; the arc is `fraction` (0 to 1) of the circle in the colour of
 * `side`, the side the bar leans to (-1 at 0).
 */
export function captureArcInto(capture, out) {
  const raw = capture?.progress;
  const p = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
  out.owner = capture?.owner === 0 || capture?.owner === 1 ? capture.owner : -1;
  out.side = p > 0 ? 0 : p < 0 ? 1 : -1;
  out.fraction = Math.abs(p);
  return out;
}

// ---------------------------------------------------------------------------
// Craters stamped

/**
 * Which craters are already in the ground, by identity (position), so a crater that comes
 * both as an event and in a snapshot (a client joining late, Task 9) is stamped once whatever
 * the order: add(x, z) is true for a crater not seen before. Keys are numbers (1/16 m).
 */
export function createCraterLedger() {
  const seen = new Set();
  return {
    add(x, z) {
      const key = Math.round(x * 16) * 1048576 + Math.round(z * 16);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    },
    clear() { seen.clear(); },
    get size() { return seen.size; },
  };
}
