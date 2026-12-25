// The picture of combat without Three.js (so Node tests can check it): pooled particles for
// muzzle flashes, explosions, splashes and the smoke where a unit burnt out, and where a shell is drawn.
// combat_view.js draws it. Picture only (never in the match
// state), so Math.random is fine here; every emitter takes `rand` for the tests.
//
// A hit, a miss on land and whatever is destroyed play from a film (#359: blast_film.js, blast_sizes.js); of those only the bits thrown out come from here (BLASTS
// hit, burst, wreck, soil, rubble). Their fire, smoke and dust described below are what the page shows until that film has loaded, soon after the first frame.
//
// The look (the controller's brief after Task 7; board r4-A; anti-goals: no cartoon effects,
// no comic flashes, no bouncing debris). Sizes are for the normal zoom, about 130 m across a
// phone (1 m about 6.5 CSS px) and 40 to 200 m on a laptop:
//   - a hit on a tank: a brief fireball of several metres with a hot core over a short warm
//     glare on the ground, metal bits thrown out, a dark burst of smoke and a dark column
//     that rises about ten metres, drifts with the wind and lingers some seconds
//   - a miss on land: more earth than fire: a small flash, a brown fountain of thrown earth
//     and clods arcing out and falling back (gone where they land, no bounce), a dust ring
//     racing out over the ground and a brown-grey dust column; sized by the crater (the
//     heavy gun's miss throws more than the light one's)
//   - a destroyed tank: a clearly bigger fireball rolling up, more and higher debris, a big
//     dust ring and a longer, thicker smoke column, after which its burnt-out spot (the scorch mark, #294: no wreck) smokes on (plumes)
//   - a miss in the water: a white column of spray with drops falling back and mist at its foot
//   - a Beetle's mortar round (issue #143): no rocket: no smoke trail, no exhaust flame (emitRocketTrail skips
//     `sh.lob`); it lands in an earth-heavy burst, a small flash and no fireball (BLASTS.lob, COLUMN.lob). Its shot is
//     a small flame up along the tube and a grey puff, no backblast (emitMortarShot)
//   - a Heron's shot (#179, shot 'howitzer'): a large flash along the long barrel and smoke thrown out to both sides of the muzzle brake
//     (emitHowitzerShot); its shell (a lob too, but not the Beetle's) lands in a tall column of earth (BLASTS.howitzer, COLUMN.howitzer)
//   - a Rhino's shot (#180, shot 'breaker'): a bright flash and a ball of grey smoke round the short muzzle (emitBreakerShot); on a building
//     dust and chunks about twice a Bison's hit there (BLASTS.breach, drawn at BREACH_SCALE)
//
// Pools: two point pools of fixed size, allocated once (typed arrays, struct of arrays), so a
// shot or a frame allocates nothing:
//   glow   drawn additively: the muzzle flash, the fireball's hot core and the glare
//   matte  drawn with ordinary blending: smoke, dust, earth, debris, water, and the fireball
//          itself (unlit, in the last lane, so it is drawn over the smoke: an orange ball that
//          darkens into smoke, never added up into a white disc)
// Each pool is split into lanes, each lane a ring of its own fixed size (LANES, times the
// preset's scale), so one kind of effect can never push out another: ten plumes cannot
// evict the smoke of a fresh explosion. A full lane reuses its oldest slot.
//
// Kinds (KINDS, their numbers are what the shaders read; from SOLID_FROM on they are drawn as
// firm lumps, before that as soft discs):
//   flash   glow: the muzzle flash, about 0.08 s, along the gun
//   fire    the fireball's puffs, 0.3 to 0.8 s, grow, rise, cool from orange to dark red-brown
//   core    glow: the hot heart of an explosion, about 0.1 s
//   glare   glow: a wide, faint warm flash on the ground under an explosion, about 0.15 s
//   smoke   dark smoke of a hit or a destruction: the first burst and the column's puffs
//   haze    brown-grey dust and smoke of a miss on land (its column)
//   muzzle  light grey smoke at the muzzle, pushed forward, 1-1.6 s
//   trail   the same smoke shed along a rocket's flight (its own lane: 80 puffs/s x 1.6 s x 2 rockets)
//   dust    light earth dust racing out low over the ground
//   plume   the slow column over a burnt-out spot (plumes below)
//   earth   the brown fountain of thrown earth: soft, thrown up, slowed by the air and falling
//   mist    the pale spray at the foot of a water splash
//   spout   the white column of a water splash: thrown up, falling back
//   dirt    clods: fall under gravity and are gone where they land again (no bouncing)
//   metal   dark bits from a hit on a tank, falling the same way
//   drop    water drops of a splash, falling back
//   flame   small flames burning where a unit was just destroyed (PLUME.burn), drawn as the fire's puffs
//   wisp    thin light grey smoke of a tank below half its hit points (damageSmoke)
//   dsmoke  thick dark smoke of a tank below a quarter of them
//   puff    grey smoke that curls up after a shot and hangs one to two seconds: out of a Beetle's tube
//           (emitMortarShot, #143) and from the muzzle of a Bison, Jackal or Lynx (emitShotSmoke, #146); its own lane, faded in slowly so it reads as coming after the flash
//   steam   the white plume of a working Plant's cooling tower; stack: the thin grey smoke of a working Tank Works (#240, emitChimney)
//   spark   glow: hot bits thrown out by a destruction, falling back
//
// Columns (one emitter each, at most COLUMN_MAX, the oldest reused): an explosion's smoke or
// dust rises as a column, not a ball, because it is emitted over a second or more (COLUMN per
// blast type), each puff thrown up fast at first and rising on by its buoyancy.
// Plumes: the spot where a unit or a building was destroyed burns for PLUME.burn seconds (low flames, at most FIRE_MAX
// at once: the oldest goes to smoulder early), its smoke column fading over PLUME.fade more seconds
// to a light smoulder (PLUME.smoulder of the column), which lasts until PLUME.life; then it
// is cold (not for ever: it would keep a phone drawing every frame after the match). One emitter
// each, at most PLUME_MAX.
// Damage smoke (emitDamageSmoke): a hurt tank sheds wisps or thick smoke from its engine deck
// into the 'damage' lane (a ring: the oldest is reused, so the count is bounded).
//
// A gas particle never sinks into the ground: its centre stays at least GAS_FLOOR of its size
// above the floor it was born over (the view also draws it at its front, so a big puff is not
// cut by the ground or a hull).
//
// Fill on phones (FX_PRESET): the blended fill of big soft puffs is what costs on a phone's
// GPU, and it grows with the zoom (a puff's screen area goes as 1 / view width squared). So
// per preset: `scale` sizes the pools and every blast's counts; `cap` bounds a point's size on
// screen to that share of the drawing buffer's height, a bigger puff drawn at the cap and
// faded by (cap / size)^2, so a puff the camera is in thins away instead of standing as a flat
// disc of a fixed size (pointDraw); and the closer the view,
// the fewer and smaller the puffs born (viewThin: counts times `thin`, soft sizes times
// thin^THIN_SIZE, from THIN_VIEW metres of view width down to `thinFloor`). high keeps the
// full look: no cap but the GPU's own, no thinning.

import { shellAt } from '../sim/combat.js';
import { shotOf, hasTubes } from '../sim/kinds.js';
import { isExtension } from '../sim/structures.js';

export const KINDS = ['flash', 'fire', 'core', 'glare', 'smoke', 'haze', 'muzzle', 'trail', 'dust', 'plume', 'earth', 'mist', 'spout', 'flame', 'wisp', 'dsmoke', 'puff', 'steam', 'stack', 'dirt', 'metal', 'drop', 'spark'];
export const K = Object.fromEntries(KINDS.map((k, i) => [k, i]));
export const SOLID_FROM = K.dirt; // kinds from here on are firm lumps
const GRAVITY = 9.8;
export const WIND = { x: 1.1, z: 0.5 }; // m/s the smoke drifts (one wind for the island)
export const GAS_FLOOR = 0.3;

// Lanes per pool: [name, size] at scale 1 (high). The fixed caps per effect type,
// for about five impacts a second (ten tanks fighting) with room to spare (tests: no lane
// fills in a long fight).
export const LANES = {
  glow: [['flash', 24], ['core', 16], ['glare', 16], ['spark', 48]],
  // puff: 40 tanks firing about once a second at two puffs of up to 2 s each (#146): 160, the rest for the Beetles' (#143).
  // plume: PLUME_MAX young plumes at about 32 live puffs each (rate x life), so units dying
  // together never reach the cap (a full lane would drop the columns' tops).
  matte: [['smoke', 384], ['haze', 256], ['muzzle', 64], ['trail', 256], ['dust', 128], ['plume', 448], ['earth', 256], ['debris', 288], ['water', 288], ['fire', 96], ['flame', 192], ['damage', 160], ['puff', 192],
    ['chimney', 192]], // #240: six Plants (CHIMNEY.steam: 21 live puffs each) and six Tank Works (6 each) at once; past that the oldest go,
};

// Per kind: lane, life (s), size (m), growth (m/s, slowing to nothing at the end of its life),
// drag (1/s), falls (gravity), buoyancy (m/s² up), opacity.
export const SPEC = {
  flash: { pool: 'glow', lane: 'flash', life: [0.06, 0.09], size: [1, 1], grow: 4, drag: 0, falls: false, lift: 0, alpha: 0.85 },
  fire: { pool: 'matte', lane: 'fire', life: [0.3, 0.55], size: [2.2, 3.2], grow: 4, drag: 3.5, falls: false, lift: 4, alpha: 1 },
  core: { pool: 'glow', lane: 'core', life: [0.07, 0.11], size: [1.7, 2.1], grow: 5, drag: 0, falls: false, lift: 0, alpha: 0.55 },
  glare: { pool: 'glow', lane: 'glare', life: [0.13, 0.17], size: [8, 9], grow: 10, drag: 0, falls: false, lift: 0, alpha: 0.24 },
  smoke: { pool: 'matte', lane: 'smoke', life: [3.5, 5.5], size: [2.4, 3.4], grow: 2.2, drag: 0.9, falls: false, lift: 1.3, alpha: 0.9 },
  haze: { pool: 'matte', lane: 'haze', life: [2.6, 4.0], size: [2.2, 3.2], grow: 2.4, drag: 1.1, falls: false, lift: 0.9, alpha: 0.7 },
  muzzle: { pool: 'matte', lane: 'muzzle', life: [1.0, 1.6], size: [0.6, 0.9], grow: 1.3, drag: 2.2, falls: false, lift: 0.3, alpha: 0.34 },
  trail: { pool: 'matte', lane: 'trail', life: [1.0, 1.6], size: [0.6, 0.9], grow: 1.3, drag: 2.2, falls: false, lift: 0.3, alpha: 0.34 }, // a rocket's smoke trail: its own lane
  dust: { pool: 'matte', lane: 'dust', life: [1.4, 2.2], size: [1.6, 2.4], grow: 3, drag: 2.4, falls: false, lift: 0.1, alpha: 0.55 },
  plume: { pool: 'matte', lane: 'plume', life: [5, 7.5], size: [1.6, 2.3], grow: 1.2, drag: 0.6, falls: false, lift: 0.25, alpha: 0.62 },
  earth: { pool: 'matte', lane: 'earth', life: [1.4, 2.0], size: [1.2, 2.2], grow: 1.6, drag: 1.3, falls: true, lift: 0, alpha: 0.9 },
  mist: { pool: 'matte', lane: 'water', life: [2.8, 4.0], size: [3.0, 4.5], grow: 2.4, drag: 2.0, falls: false, lift: 0.4, alpha: 0.6 },
  spout: { pool: 'matte', lane: 'water', life: [2.2, 3.0], size: [1.6, 2.8], grow: 1.4, drag: 0.8, falls: true, lift: 0, alpha: 0.92 },
  dirt: { pool: 'matte', lane: 'debris', life: [2.0, 3.0], size: [0.25, 0.55], grow: 0, drag: 0.25, falls: true, lift: 0, alpha: 1 },
  metal: { pool: 'matte', lane: 'debris', life: [2.0, 3.0], size: [0.2, 0.45], grow: 0, drag: 0.15, falls: true, lift: 0, alpha: 1 },
  drop: { pool: 'matte', lane: 'water', life: [1.4, 2.2], size: [0.3, 0.55], grow: 0.3, drag: 0.5, falls: true, lift: 0, alpha: 0.9 },
  flame: { pool: 'matte', lane: 'flame', life: [0.7, 1.3], size: [1.6, 2.7], grow: 0.5, drag: 1.6, falls: false, lift: 4.5, alpha: 1 },
  wisp: { pool: 'matte', lane: 'damage', life: [2.4, 3.6], size: [1.0, 1.6], grow: 1.5, drag: 0.8, falls: false, lift: 0.8, alpha: 0.34 },
  dsmoke: { pool: 'matte', lane: 'damage', life: [2.8, 4.0], size: [1.3, 2.0], grow: 1.6, drag: 0.7, falls: false, lift: 1.1, alpha: 0.7 },
  puff: { pool: 'matte', lane: 'puff', life: [1.2, 2.0], size: [0.5, 0.8], grow: 1.1, drag: 1.6, falls: false, lift: 0.6, alpha: 0.6, fadeIn: 0.3, fadeOut: 1 }, // the grey smoke that hangs after a Beetle's shot (#143) or a Bison's, Jackal's or Lynx's (#146)
  steam: { pool: 'matte', lane: 'chimney', life: [4.5, 6], size: [2.2, 2.9], grow: 1.4, drag: 0.5, falls: false, lift: 1.6, alpha: 0.44, fadeIn: 0.35, fadeOut: 0.8 }, // #240
  stack: { pool: 'matte', lane: 'chimney', life: [3, 4.4], size: [1.1, 1.6], grow: 1.1, drag: 0.6, falls: false, lift: 0.4, alpha: 0.32, fadeIn: 0.3 },
  spark: { pool: 'glow', lane: 'spark', life: [0.5, 1.1], size: [0.14, 0.26], grow: 0, drag: 0.3, falls: true, lift: 0, alpha: 1 },
};

const SPEC_BY_K = KINDS.map((k) => SPEC[k]);
const SOFT_FALL = KINDS.map((k, i) => SPEC[k].falls && i < SOLID_FROM); // soft discs that fall (earth, spout)

export const PLUME_MAX = 12; // burnt-out spots smoking at once
export const FIRE_MAX = 4; // spots with flames at once; a fifth sends the oldest to smoulder
export const PLUME = {
  burn: 14, // seconds the flames burn after a destruction (guttering towards the end)
  fade: 12, // seconds after that the column thins to the smoulder
  smoulder: 0.12, // share of the column's thickness that is left, until life
  life: 75, // seconds the spot smokes in all
  rate: 6, // puffs a second at first (times the strength)
  flames: 40, // flame puffs a second at first
  rise: [1.3, 2.1], // m/s up at the start
  height: 0.6, // metres above the ground where the flames and the smoke start (#294: no wreck, so low over the scorch mark)
  back: 0, // metres behind the unit's centre where it burns
};

export const COLUMN_MAX = 24; // explosion columns rising at once
// Per blast type: the puffs' kind, how long the column is fed (s), puffs a second at first
// (falling as (1 - age / life) ^ 1.5, so about rate x life / 2.5 puffs in all), how fast a puff
// leaves upwards (m/s; the later ones slower), its size factor and the spread at its foot (m).
export const COLUMN = {
  ground: { kind: 'haze', life: 1.1, rate: 22, rise: [3.5, 6.5], size: 1, spread: 0.7 },
  lob: { kind: 'haze', life: 1.4, rate: 24, rise: [3.5, 6.5], size: 1.05, spread: 0.8 }, // a mortar round's brown dust column
  howitzer: { kind: 'haze', life: 1.8, rate: 22, rise: [6, 10], size: 1.25, spread: 0.9 }, // a Heron's shell (#179): a tall brown column over the thrown earth
  breach: { kind: 'haze', life: 2.2, rate: 16, rise: [2, 4], size: 1.3, spread: 1.4 }, // a Rhino's hit on a building (#180): the dust hangs low and wide
  tank: { kind: 'smoke', life: 2.0, rate: 18, rise: [3, 5.5], size: 1.15, spread: 0.7 },
  destroyed: { kind: 'smoke', life: 4.5, rate: 15, rise: [3.5, 6.5], size: 1.6, spread: 1.4 },
};

// Per quality preset (see above): pools and counts, point cap (share of the buffer height; 0
// none but the GPU's), and the floor of the view thinning (1: none).
export const FX_PRESET = Object.freeze({
  high: Object.freeze({ scale: 1, cap: 0, thinFloor: 1 }),
  medium: Object.freeze({ scale: 0.8, cap: 0.35, thinFloor: 0.6 }),
  low: Object.freeze({ scale: 0.6, cap: 0.3, thinFloor: 0.5 }),
});
export const THIN_VIEW = 130; // metres of view width (the normal phone zoom) from which nothing is thinned
export const THIN_SIZE = 0.5; // soft puffs' sizes go with thin to this power (counts with thin itself)

/** The share of counts kept at `viewWidth` metres across for thinning floor `floor` (1 when unknown or off). */
export function viewThin(viewWidth, floor) {
  if (!(floor < 1) || !(viewWidth > 0)) return 1;
  return Math.min(1, Math.max(floor, viewWidth / THIN_VIEW));
}

/**
 * The point caps for preset `p` (FX_PRESET entry) on a drawing buffer `bufferHeight` px high,
 * on a GPU whose points reach at most `gpuMax` px (ALIASED_POINT_SIZE_RANGE[1]): {maxPx, fadePx}.
 * A point is drawn at most maxPx wide and faded above fadePx (pointDraw); without a cap
 * (high) the GPU's limit only shrinks the biggest, as it always has. Written into `out`.
 */
export function pointCaps(p, bufferHeight, gpuMax, out = {}) {
  if (!(p?.cap > 0)) { out.maxPx = gpuMax; out.fadePx = Infinity; return out; }
  const cap = Math.max(1.5, Math.min(gpuMax, p.cap * bufferHeight));
  out.maxPx = cap; out.fadePx = cap;
  return out;
}

/**
 * A point `px` wide on screen as drawn under the caps (the vertex shader does the same):
 * [drawn width (at least 1.5 px), opacity factor].
 */
export function pointDraw(px, maxPx, fadePx) {
  const fade = px > fadePx ? (fadePx / px) ** 2 : 1;
  return [Math.max(1.5, Math.min(maxPx, px)), fade];
}

/** One pool of `lanes` [[name, size], ...] with every size times `scale` (at least 4): struct of arrays, every slot free (kind -1). */
export function createPool(lanes, scale = 1) {
  const sized = lanes.map(([name, size]) => [name, Math.max(4, Math.round(size * scale))]);
  const max = sized.reduce((n, [, size]) => n + size, 0);
  const laneOf = {};
  let start = 0;
  for (const [name, size] of sized) { laneOf[name] = { start, size, next: 0 }; start += size; }
  return {
    max, lanes: laneOf,
    x: new Float32Array(max), y: new Float32Array(max), z: new Float32Array(max),
    vx: new Float32Array(max), vy: new Float32Array(max), vz: new Float32Array(max),
    age: new Float32Array(max), life: new Float32Array(max), size: new Float32Array(max),
    floor: new Float32Array(max), // ground height: where a falling particle is gone, what gas stays above
    scale: new Float32Array(max), // opacity factor given at birth (a thinning plume)
    seed: new Float32Array(max), // 0..1, the shape of a smoke puff
    kind: new Int8Array(max).fill(-1),
  };
}

/**
 * Both pools, the columns and the plume emitters: the whole effect state, allocated once.
 * `scale` (default 1) sizes the lanes and the particle counts of every blast (a cheaper
 * preset: fewer, the same size).
 */

export function createFx({ scale = 1 } = {}) {
  return {
    scale,
    thin: 1, // counts born now times this (setThin: the view's zoom on a phone)
    thinSize: 1, // soft puffs born now times this in size
    glow: createPool(LANES.glow, scale),
    matte: createPool(LANES.matte, scale),
    columns: {
      x: new Float32Array(COLUMN_MAX), y: new Float32Array(COLUMN_MAX), z: new Float32Array(COLUMN_MAX),
      floor: new Float32Array(COLUMN_MAX), age: new Float32Array(COLUMN_MAX), owed: new Float32Array(COLUMN_MAX),
      size: new Float32Array(COLUMN_MAX), type: new Int8Array(COLUMN_MAX), live: new Uint8Array(COLUMN_MAX), next: 0,
    },
    plumes: {
      x: new Float32Array(PLUME_MAX), y: new Float32Array(PLUME_MAX), z: new Float32Array(PLUME_MAX),
      age: new Float32Array(PLUME_MAX), owed: new Float32Array(PLUME_MAX), fowed: new Float32Array(PLUME_MAX), gowed: new Float32Array(PLUME_MAX), size: new Float32Array(PLUME_MAX), live: new Uint8Array(PLUME_MAX), next: 0,
    },
  };
}

const lerp = (r, a, b) => a + (b - a) * r;

/** From now on blasts, columns and plumes are born thinned by `thin` (viewThin, 1 none): fewer, and soft puffs smaller. */
export function setThin(fx, thin) {
  const t = Math.min(1, Math.max(0.05, thin || 1));
  fx.thin = t;
  fx.thinSize = t ** THIN_SIZE;
}

/**
 * A new particle of `kind` at (x, y, z) with velocity (vx, vy, vz); `floor` the ground height
 * where a falling one is gone (and gas stays above). Returns its slot.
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
export function emitShot(fx, x, y, z, dx, dz, heavy, floor, rand, scale = heavy ? 1.3 : 1) {
  const s = scale; // the machine gun's small flash passes 0.45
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

export const BACKBLAST = { count: 8, behind: 3.5, out: 6, spread: 0.9 }; // the Scorpion's launch (story 01): dust puffs, metres behind the muzzle, m/s back, sideways share

/**
 * The backblast of a Scorpion's rocket launch (story 01): a few brown dust puffs thrown back and out over the ground behind the
 * launcher pod, the shot leaving from the muzzle (x, z) along (dx, dz) (unit, ground plane), over ground at height `floor`.
 * Counts times the preset's scale and the view's thin, as a blast's (phones get fewer). Returns how many were born.
 */
export function emitBackblast(fx, x, z, dx, dz, floor, rand) {
  const n = Math.max(1, Math.round(BACKBLAST.count * fx.scale * fx.thin));
  const bx = x - dx * BACKBLAST.behind, bz = z - dz * BACKBLAST.behind;
  for (let k = 0; k < n; k++) {
    const side = (rand() * 2 - 1) * BACKBLAST.spread, v = lerp(rand(), 0.4, 1) * BACKBLAST.out;
    const vx = (-dx - dz * side) * v, vz = (-dz + dx * side) * v;
    spawn(fx, 'dust', bx + (rand() - 0.5), floor + 0.4, bz + (rand() - 0.5), vx, lerp(rand(), 0.3, 1.2), vz, floor, rand, 1.2 * fx.thinSize);
  }
  return n;
}

// The Beetle's mortar shot (issue #143; owner, 11 December 2026): a small, short flame out of the tube's mouth, up along the
// tube (the shell's launch direction), smaller than a cannon's flash; then a little grey smoke that curls up out of the tube and
// hangs one to two seconds ('puff'). No backblast, no smoke pushed forward. flash: the cannon flash's scale; puffs: count at
// scale 1 (times the preset's scale and the view's thin); rise: m/s out of the tube along it.
export const MORTAR_SHOT = { flash: 0.55, puffs: 5, rise: [0.4, 1.8], size: 1.3 };
const _u = { x: 0, y: 1, z: 0 };

/** The unit direction a shot event's shell leaves its muzzle along (the slope of shellAt at its start), written into `out`; straight up without `to`. */
export function launchDir(e, out = _u) {
  if (!e.to) { out.x = 0; out.y = 1; out.z = 0; return out; }
  const dx = e.to.x - e.x, dy = e.to.y - e.y + 4 * (e.arc ?? 0), dz = e.to.z - e.z, l = Math.hypot(dx, dy, dz) || 1;
  out.x = dx / l; out.y = dy / l; out.z = dz / l;
  return out;
}

/** A Beetle's shot event `e` (its x, y, z the tube's mouth): the small flame along the tube and the grey puff. Returns the puffs born. */
export function emitMortarShot(fx, e, floor, rand) {
  const u = launchDir(e), s = MORTAR_SHOT.flash;
  for (let f = 0; f < FLASHES.length; f++) {
    const ahead = FLASHES[f][0] * s, size = FLASHES[f][1] * s * (1 + (rand() * 2 - 1) * FLASH_JITTER.size);
    spawn(fx, 'flash', e.x + u.x * ahead, e.y + u.y * ahead, e.z + u.z * ahead, u.x * 2, u.y * 2, u.z * 2, floor, rand, size);
  }
  const n = Math.max(1, Math.round(MORTAR_SHOT.puffs * fx.scale * fx.thin));
  for (let k = 0; k < n; k++) {
    const v = lerp(rand(), MORTAR_SHOT.rise[0], MORTAR_SHOT.rise[1]), out = 0.3 + 0.35 * k; // stacked up the tube's line: a little column, not one ball
    spawn(fx, 'puff', e.x + u.x * out, e.y + u.y * out, e.z + u.z * out, u.x * v + (rand() - 0.5) * 0.4, u.y * v, u.z * v + (rand() - 0.5) * 0.4,
      floor, rand, MORTAR_SHOT.size * lerp(rand(), 0.85, 1.2) * fx.thinSize);
  }
  return n;
}

// The Heron's shot (#179; wiki Spec-2026-12-17-heron-and-rhino-design, "Shot and sound"): a large flash along the barrel (`flash` times the
// cannon's), and the muzzle brake's smoke thrown out to both sides of the muzzle (`jets` puffs at scale 1, `out` m/s sideways, a little back),
// then a grey puff that hangs. Counts times the preset's scale and the view's thin.
export const HOWITZER_SHOT = { flash: 1.9, jets: 10, out: [5, 9], back: 0.25, size: 2.6, puffs: 3 };

/** A Heron's shot event `e` (its x, y, z the muzzle): the flash along its launch direction, the brake's side jets and a puff. Returns the puffs born. */
export function emitHowitzerShot(fx, e, floor, rand) {
  const u = launchDir(e), s = HOWITZER_SHOT.flash;
  const hl = Math.hypot(u.x, u.z) || 1, sx = -u.z / hl, sz = u.x / hl; // across the barrel, level
  for (let f = 0; f < FLASHES.length; f++) {
    const ahead = FLASHES[f][0] * s, size = FLASHES[f][1] * s * (1 + (rand() * 2 - 1) * FLASH_JITTER.size);
    spawn(fx, 'flash', e.x + u.x * ahead, e.y + u.y * ahead, e.z + u.z * ahead, u.x * 2, u.y * 2, u.z * 2, floor, rand, size);
  }
  for (const side of [-1, 1]) spawn(fx, 'flash', e.x + sx * side * 0.5, e.y, e.z + sz * side * 0.5, sx * side * 3, 0, sz * side * 3, floor, rand, s * 0.45); // the brake's side ports flash too
  const n = Math.max(2, Math.round(HOWITZER_SHOT.jets * fx.scale * fx.thin));
  for (let k = 0; k < n; k++) {
    const side = k % 2 ? 1 : -1, v = lerp(rand(), HOWITZER_SHOT.out[0], HOWITZER_SHOT.out[1]), back = HOWITZER_SHOT.back * v;
    spawn(fx, 'muzzle', e.x + sx * side * 0.6, e.y, e.z + sz * side * 0.6, sx * side * v - u.x * back, lerp(rand(), 0.2, 1), sz * side * v - u.z * back,
      floor, rand, HOWITZER_SHOT.size * lerp(rand(), 0.85, 1.25) * fx.thinSize);
  }
  const m = Math.max(1, Math.round(HOWITZER_SHOT.puffs * fx.scale * fx.thin));
  for (let k = 0; k < m; k++) {
    spawn(fx, 'puff', e.x + u.x * (0.6 + k * 0.6), e.y + u.y * (0.6 + k * 0.6), e.z + u.z * (0.6 + k * 0.6), (rand() - 0.5) * 0.6, lerp(rand(), 0.3, 0.8), (rand() - 0.5) * 0.6,
      floor, rand, 2 * lerp(rand(), 0.85, 1.2) * fx.thinSize);
  }
  return n + m;
}

// The Rhino's shot (#180): a bright flash (`flash` times the cannon's) and a ball of grey smoke round the short muzzle that rolls a little
// forward and hangs (`puffs` at scale 1, `size`, m/s `drift`).
export const BREAKER_SHOT = { flash: 1.6, puffs: 8, size: 3, drift: [0.4, 1.6] };

/** A Rhino's shot from the muzzle (x, y, z) along (dx, dz) (unit, ground plane), over ground `floor`. Returns the puffs born. */
export function emitBreakerShot(fx, x, y, z, dx, dz, floor, rand) {
  emitShot(fx, x, y, z, dx, dz, true, floor, rand, BREAKER_SHOT.flash);
  const n = Math.max(2, Math.round(BREAKER_SHOT.puffs * fx.scale * fx.thin));
  for (let k = 0; k < n; k++) {
    const a = rand() * Math.PI * 2, r = 0.5 * rand(), v = lerp(rand(), BREAKER_SHOT.drift[0], BREAKER_SHOT.drift[1]);
    spawn(fx, 'puff', x + dx * 1.2 + Math.cos(a) * r, y + (rand() - 0.4) * 0.6, z + dz * 1.2 + Math.sin(a) * r, dx * v + Math.cos(a) * 0.5, lerp(rand(), 0.15, 0.6), dz * v + Math.sin(a) * 0.5,
      floor, rand, BREAKER_SHOT.size * lerp(rand(), 0.8, 1.2) * fx.thinSize);
  }
  return n;
}

// The Fox's shot (#429): six small rockets in 0.6 s. Per rocket a flash about half a cannon's at its own tube, and a puff of smoke out of the
// open back of that tube, `behind` metres back, thrown `out` m/s. Fewer particles a shot than a cannon's, for a volley is six of them.
export const TUBE_SHOT = { flash: 0.55, behind: 1.9, out: 4, size: 0.8 };
/** Their smoke in flight: this share of a big rocket's puffs each, and together never more than `most` big rockets make, however many Foxes fire. */
export const TUBE_TRAIL = { share: 0.4, most: 3 };
export const tubeTrailShare = (rockets) => Math.min(TUBE_TRAIL.share, TUBE_TRAIL.most / Math.max(1, rockets));

/** One rocket of a Fox from the tube at (x, y, z) along (dx, dz) (unit, ground plane), over ground `floor`. Returns the particles born. */
export function emitTubeShot(fx, x, y, z, dx, dz, floor, rand) {
  const s = TUBE_SHOT.flash;
  for (let f = 0; f < 2; f++) spawn(fx, 'flash', x + dx * FLASHES[f][0] * s, y, z + dz * FLASHES[f][0] * s, dx * 2, 0, dz * 2, floor, rand, FLASHES[f][1] * s * (1 + (rand() * 2 - 1) * FLASH_JITTER.size));
  const v = TUBE_SHOT.out * lerp(rand(), 0.6, 1);
  spawn(fx, 'muzzle', x - dx * TUBE_SHOT.behind, y, z - dz * TUBE_SHOT.behind, -dx * v, lerp(rand(), 0.1, 0.5), -dz * v, floor, rand, TUBE_SHOT.size);
  return 3;
}

/**
 * The smoke trail and exhaust flame of a rocket in flight (a shell with an arc: the Hornet's, the Scorpion's) for one frame:
 * the flame at its head `head` and `n` trail puffs on the path from `prev` (tracerAt of last frame) to it, over ground `floor`.
 * A Beetle's mortar round (`sh.lob`, issue #143) is no rocket: nothing. `size`: a Fox's little rocket (#429) under 1. Returns the particles born.
 */
export function emitRocketTrail(fx, sh, head, prev, n, floor, rand, missile = false, size = 1) {
  if (!(sh.arc > 0 || missile) || sh.lob) return 0; // `missile`: a Viper's, which has no arc near its minRange (issue #341)
  const l = Math.hypot(head.dx, head.dy, head.dz) || 1, bx = -head.dx / l, by = -head.dy / l, bz = -head.dz / l;
  spawn(fx, 'flash', head.hx + bx * 0.3, head.hy + by * 0.3, head.hz + bz * 0.3, bx, by, bz, floor, rand, 0.35 * size); // the flame
  for (let i = 0; i < n; i++) {
    const r = (i + rand()) / n;
    spawn(fx, 'trail', prev.hx + (head.hx - prev.hx) * r + bx * 0.4, prev.hy + (head.hy - prev.hy) * r + by * 0.4, prev.hz + (head.hz - prev.hz) * r + bz * 0.4, (rand() - 0.5) * 0.4, 0.2, (rand() - 0.5) * 0.4, floor, rand, 1.1 * size);
  }
  return 1 + n;
}

// Issue #146 (owner, 11 December 2026): the same muzzle flash and forward smoke for a Bison, a Jackal and the Lynx to come
// (the Jackal's size: the Bison no longer gets the heavy gun's 1.3; the gun turret still does), and after it a small grey
// smoke wisp drifts up from the muzzle and lingers one to two seconds ('puff', as a Beetle's). The same for all three:
// one size and timing, never scaled per tank. kinds: the unit kinds that get it (a set: the Lynx is one word); puffs:
// count at scale 1 (times the preset's scale and the view's thin); ahead: metres in front of the muzzle; forward: m/s
// along the gun at birth; rise: m/s up.
export const SHOT_SMOKE = { kinds: new Set(['light', 'heavy', 'lynx']), puffs: 2, ahead: 0.9, forward: [0.6, 1.4], rise: [0.35, 0.8], size: 1.5 };

/** The lingering wisp of a cannon shot from the muzzle (x, y, z) along (dx, dz) (unit, ground plane), over ground `floor`. Returns the puffs born. */
export function emitShotSmoke(fx, x, y, z, dx, dz, floor, rand) {
  const n = Math.max(1, Math.round(SHOT_SMOKE.puffs * fx.scale * fx.thin));
  for (let k = 0; k < n; k++) {
    const ahead = SHOT_SMOKE.ahead * (1 + 0.5 * k), v = lerp(rand(), SHOT_SMOKE.forward[0], SHOT_SMOKE.forward[1]), side = (rand() - 0.5) * 0.5;
    spawn(fx, 'puff', x + dx * ahead, y + 0.1 * k, z + dz * ahead, dx * v - dz * side, lerp(rand(), SHOT_SMOKE.rise[0], SHOT_SMOKE.rise[1]), dz * v + dx * side,
      floor, rand, SHOT_SMOKE.size * lerp(rand(), 0.85, 1.15) * fx.thinSize);
  }
  return n;
}

/**
 * Everything a shot event `e` of a unit or structure of `kind` makes at its muzzle: a Beetle's mortar flame and puff
 * (e.lob, or a kind whose kinds.js shot is 'mortar'), else the flash and smoke along the gun (emitShot; the gun turret's
 * bigger, the machine gun's small, the three cannon tanks' all the Jackal's size), the lingering wisp of a Bison, Jackal or Lynx (#146), and a Scorpion's backblast. `tip` the barrel tip's offset of a building (barrelTip) or
 * null; `groundAt(x, z)` the ground height.
 */
export function emitShotEvent(fx, e, kind, tip, groundAt, rand) {
  const shot = shotOf(kind);
  if (shot === 'howitzer') { emitHowitzerShot(fx, e, groundAt(e.x, e.z), rand); return; } // a lob too (kinds.js indirect), but not the Beetle's
  if (e.lob || shot === 'mortar') { emitMortarShot(fx, e, groundAt(e.x, e.z), rand); return; }
  let dx = (e.to?.x ?? e.x + 1) - (e.x + (tip?.x ?? 0)), dz = (e.to?.z ?? e.z) - (e.z + (tip?.z ?? 0));
  const l = Math.hypot(dx, dz) || 1;
  dx /= l; dz /= l;
  if (shot === 'breaker') { emitBreakerShot(fx, e.x, e.y, e.z, dx, dz, groundAt(e.x, e.z), rand); return; }
  if (hasTubes(kind)) { emitTubeShot(fx, e.x + (tip?.x ?? 0), e.y + (tip?.y ?? 0), e.z + (tip?.z ?? 0), dx, dz, groundAt(e.x, e.z), rand); return; }
  if (e.roof) { emitShot(fx, e.x, e.y, e.z, dx, dz, false, groundAt(e.x, e.z), rand, 0.5); return; } // the Bear's small gun (#433): a small flash
  const tank = SHOT_SMOKE.kinds.has(kind); // a Bison, Jackal or Lynx: one flash and smoke for all three (#146, the Jackal's); the gun turret keeps the heavy gun's
  emitShot(fx, e.x + (tip?.x ?? 0), e.y + (tip?.y ?? 0), e.z + (tip?.z ?? 0), dx, dz, !tank && shot === 'heavy', groundAt(e.x, e.z), rand, shot === 'mg' ? 0.45 : undefined);
  if (tank || kind === 'superheavy') emitShotSmoke(fx, e.x, e.y, e.z, dx, dz, groundAt(e.x, e.z), rand); // #146: the wisp that lingers (units only: a turret's kind is not in the set)
  if (kind === 'artillery') emitBackblast(fx, e.x, e.z, dx, dz, groundAt(e.x - dx * BACKBLAST.behind, e.z - dz * BACKBLAST.behind), rand); // the Scorpion's launch throws dust behind the pod (story 01)
}

// Explosions per kind of impact: [kind, count, size factor, speed out (m/s), speed up (m/s),
// height of birth above the burst (m, times the blast's scale)]. Speeds are the most a
// particle gets (each draws between about 0.4 and 1 of them).
export const BLASTS = {
  ground: [
    ['core', 1, 0.9, 0, 0, 0.5], ['fire', 3, 0.75, 2, 2.5, 0.8], ['glare', 1, 0.8, 0, 0, 0.2],
    ['earth', 24, 1.3, 4, 13, 0.3], ['dirt', 18, 1, 6, 12, 0.3], ['dust', 9, 1.3, 10, 0.5, 0.6], ['haze', 5, 1.1, 1.5, 2, 1.2],
  ],
  tank: [
    ['core', 1, 1.3, 0, 0, 0], ['fire', 7, 1.4, 3, 3, 0.4], ['glare', 1, 1.1, 0, 0, -1.1],
    ['metal', 10, 1, 5, 8, 0], ['dirt', 6, 0.8, 4, 6, -1.0], ['smoke', 6, 1.1, 2, 1.5, 0.6], ['dust', 5, 1.1, 7, 0.4, -0.8],
  ],
  sparks: [['metal', 3, 0.8, 3, 5, 0], ['spark', 12, 1, 5, 8, 0.3]], // a splash hit: sparks on the hull, no second fireball
  glance: [['core', 1, 0.7, 0, 0, 0], ['fire', 3, 0.7, 1.5, 2, 0.3], ['metal', 4, 1, 3, 5, 0], ['smoke', 3, 0.8, 1, 1, 0.5]], // a hit that does no damage
  destroyed: [
    ['core', 2, 2.2, 0.5, 0.5, 0], ['fire', 16, 2.0, 4.5, 5.5, 0.8], ['glare', 1, 2, 0, 0, -1.4],
    ['metal', 22, 1.2, 7, 15, 0.2], ['dirt', 14, 1, 6, 10, -1.2], ['earth', 10, 1.4, 3, 8, -1.2],
    ['dust', 14, 1.7, 11, 0.6, -1.0], ['smoke', 12, 1.6, 3, 2, 1],
    ['flame', 9, 1.7, 3.5, 4, 0.2], ['spark', 30, 1, 9, 15, 0.3],
  ],
  // What an HQ throws round the fire of the film (#355; combat_view.js blast): the small blasts along its walls, and the one that takes it. The large pieces are
  // blast_debris.js's; these are the small ones, fast enough to come out of the fire. No soft smoke: the film has the fire and the smoke, and a phone pays for
  // every soft disc on top of it.
  breakup: [['metal', 6, 0.9, 8, 10, 0], ['dirt', 6, 0.9, 8, 9, 0], ['spark', 14, 1.1, 11, 11, 0]],
  // What stays round the film of every other explosion (#359; blast_sizes.js `throws`): the bits, no fire and no soft smoke. A shell on a hull or a wall, an explosive
  // one, a unit or a building that goes, a shell in the ground; `rubble`: what a Rhino's breaks out of a wall, on top of its burst, at BREACH_SCALE.
  hit: [['metal', 4, 0.8, 5, 6, 0], ['spark', 9, 0.9, 7, 8, 0]],
  burst: [['metal', 5, 0.9, 7, 8, 0], ['dirt', 7, 0.8, 6, 8, -0.4], ['spark', 14, 1, 9, 10, 0]],
  wreck: [['metal', 16, 1.1, 9, 14, 0], ['dirt', 12, 1, 8, 10, -0.4], ['spark', 28, 1.1, 12, 14, 0], ['dust', 5, 1.6, 11, 0.6, -0.6]],
  soil: [['dirt', 18, 0.9, 5, 12, 0], ['dust', 3, 1.2, 8, 0.5, 0.2]],
  rubble: [['dirt', 16, 1.1, 6, 8, 0.2], ['metal', 6, 1, 6, 7, 0], ['dust', 4, 1.4, 8, 0.6, -0.6]],
  havoc: [['metal', 16, 1.1, 21, 15, 0.2], ['dirt', 20, 1.2, 20, 14, 0], ['earth', 10, 1.5, 9, 10, -0.4], ['spark', 48, 1.3, 26, 17, 0.4], ['dust', 10, 1.8, 15, 0.6, -0.8]],
  water: [['spout', 26, 1, 1.3, 17, 0.1], ['drop', 32, 1, 4.5, 14, 0.1], ['mist', 10, 1, 5, 1.2, 0.4]],
  // A Mantis rocket meets a shell in the air (issue #246): a hit bursts both (a flash, a fireball, fragments falling, a black puff that hangs);
  // a miss is the rocket's own small burst beside it. No earth, no dust: nothing touches the ground.
  air: [['core', 1, 1.0, 0, 0, 0], ['fire', 4, 0.9, 3, 1.5, 0], ['glare', 1, 0.9, 0, 0, 0], ['metal', 8, 0.8, 6, 4, 0], ['spark', 16, 1, 8, 6, 0], ['smoke', 4, 1.1, 1.5, 0.5, 0]],
  airMiss: [['glare', 1, 0.5, 0, 0, 0], ['spark', 6, 0.7, 5, 3, 0], ['smoke', 2, 0.7, 1, 0.3, 0]],
  // A Beetle's mortar round landing (issue #143): earth-heavy, a small flash, no fireball: clods and brown dust thrown up steeply.
  lob: [
    ['core', 1, 0.5, 0, 0, 0.4], ['glare', 1, 0.35, 0, 0, 0.2],
    ['earth', 30, 1.3, 3.5, 14, 0.3], ['dirt', 30, 0.75, 6, 13, 0.3], ['dust', 12, 1.4, 10, 0.5, 0.6], ['haze', 7, 1.2, 1.5, 2.2, 1.2],
  ],
  // A Heron's shell landing (#179): a tall column of earth thrown nearly straight up (narrow, fast), a short flash, clods and a dust ring.
  howitzer: [
    ['core', 1, 0.9, 0, 0, 0.4], ['glare', 1, 0.7, 0, 0, 0.2], ['fire', 2, 0.6, 1, 2, 0.6],
    ['earth', 34, 1.5, 2.2, 24, 0.3], ['dirt', 26, 0.9, 4, 20, 0.3], ['dust', 14, 1.6, 11, 0.5, 0.6], ['haze', 8, 1.4, 1.2, 3.5, 2],
  ],
  // A Rhino's shell on a building (#180), drawn at BREACH_SCALE: little fire, much grey-brown dust rolling out, chunks thrown out and falling.
  breach: [
    ['core', 1, 0.8, 0, 0, 0], ['fire', 3, 0.8, 2, 2.5, 0.3], ['glare', 1, 0.8, 0, 0, -0.8],
    ['dust', 12, 1.4, 8, 0.6, -0.6], ['haze', 8, 1.3, 2, 2, 0.4], ['dirt', 16, 1.1, 5, 8, 0.2], ['metal', 6, 1, 5, 7, 0], ['smoke', 3, 0.9, 1.5, 1.2, 0.5],
  ],
  // What a Condor's explosion throws out of its fire (#375; bomber_fx.js has the rest): earth and clods high and wide, hot bits.
  bomb: [['earth', 14, 1.9, 9, 19, 0.3], ['dirt', 22, 1.3, 16, 17, 0.3], ['metal', 8, 1.1, 18, 14, 0.4], ['spark', 26, 1.4, 22, 17, 0.4]],
};
export const BREACH_SCALE = 2; // a Rhino's hit on a building: twice the size of a Bison's there (its 'tank' blast at scale 1)
const FIXED_COUNT = new Set(['flash', 'core', 'glare']); // one or two each: kept on every preset (the fire puffs are thinned too)

/**
 * An explosion of `type` (BLASTS: 'ground', 'tank', 'glance', 'destroyed', 'water', ...) at
 * (x, y, z), over ground at height `floor`; `scale` (default 1) sizes it (a heavy gun's miss
 * digs and throws more than a light one's): sizes times scale, speeds times its square root.
 * Counts times the preset's scale and the view's thin, soft sizes times fx.thinSize (setThin).
 * Starts the type's smoke column (COLUMN), if it has one.
 */
export function emitBlast(fx, type, x, y, z, floor, rand, scale = 1) {
  const parts = BLASTS[type];
  const speed = Math.sqrt(scale);
  for (let b = 0; b < parts.length; b++) {
    const part = parts[b], kind = part[0], out = part[3] * speed, up = part[4] * speed;
    const sizeScale = part[2] * scale * (K[kind] < SOLID_FROM ? fx.thinSize : 1);
    const count = FIXED_COUNT.has(kind) ? part[1] : Math.max(1, Math.round(part[1] * fx.scale * fx.thin));
    for (let k = 0; k < count; k++) {
      const a = rand() * Math.PI * 2, o = out * lerp(rand(), 0.35, 1);
      // Thrown things go up in a cone (the fastest out the least steep); gas puffs anywhere.
      const vy = up * lerp(rand(), kind === 'drop' || kind === 'spout' || kind === 'earth' ? 0.5 : 0.35, 1);
      // Fire and smoke start a little spread out, so the ball is not one disc.
      const gas = kind === 'fire' || kind === 'smoke' || kind === 'haze';
      const spread = (gas ? 0.7 : kind === 'core' || kind === 'glare' ? 0 : 0.3) * sizeScale * rand();
      const px = x + Math.cos(a) * spread, pz = z + Math.sin(a) * spread;
      const py = Math.max(floor + 0.05, y + part[5] * scale);
      spawn(fx, kind, px, py, pz, Math.cos(a) * o, vy, Math.sin(a) * o, floor, rand, sizeScale);
    }
  }
  if (COLUMN[type]) startColumn(fx, type, x, Math.max(floor, y - 0.5), z, floor, scale);
}

/** A falling building's dust (#255), besides its 'destroyed' blast: [kind, puffs per 100 m2 of footprint, size factor, speed out, speed up, height they start at, as shares of the building's]. */
export const COLLAPSE = [['haze', 40, 2.3, 1.5, 1.2, 0.1, 1], ['dust', 14, 2, 9, 0.5, 0, 0.05], ['dirt', 9, 2, 6, 8, 0, 0.5], ['metal', 7, 2, 7, 10, 0, 0.6]];
/** The share of that haze a hall of an HQ raises on a phone (a preset below high): it goes up in the smoke of its HQ, and every soft disc on top of it is paid for (issue #385, rule 12). */
export const HALL_HAZE = 0.3;

/**
 * A building that falls: dust that fills its whole footprint up to its height, thick enough to change the model in (ruin_fall.js), rolling out
 * over the ground, and some flying pieces. `s`: {kind, x, z, heading, length, width, height}, over ground `floor`. Counts times the preset's
 * scale and the view's thin, a hall's haze times HALL_HAZE. Returns the particles born.
 */
export function emitCollapse(fx, s, floor, rand) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading), area = (s.length * s.width) / 100, inSmoke = fx.scale < 1 && isExtension(s.kind) ? HALL_HAZE : 1;
  let born = 0;
  for (const [kind, per, size, out, up, low, high] of COLLAPSE) {
    const soft = K[kind] < SOLID_FROM;
    for (let k = Math.max(1, Math.round(per * area * fx.scale * fx.thin * (kind === 'haze' ? inSmoke : 1))); k > 0; k--) {
      let u = rand() * 2 - 1, v = rand() * 2 - 1;
      if (kind === 'dust') { const edge = Math.max(Math.abs(u), Math.abs(v)) || 1; u /= edge; v /= edge; } // from the foot of the walls, outwards
      const x = (u * s.length) / 2, z = (v * s.width) / 2, l = Math.hypot(x, z) || 1, o = out * lerp(rand(), 0.4, 1);
      spawn(fx, kind, s.x + x * c - z * n, floor + 0.3 + lerp(rand(), low, high) * s.height, s.z + x * n + z * c,
        ((x * c - z * n) / l) * o, up * lerp(rand(), 0.35, 1), ((x * n + z * c) / l) * o, floor, rand, size * (soft ? fx.thinSize : 1));
      born++;
    }
  }
  return born;
}

/**
 * How long a puff behind a thrown piece lives on a phone (a preset below high), as a share of its full life. A puff starts about a metre and a half wide and is four times
 * that when it goes: at the end of a whole trail, a dozen discs lie over each other that hardly show and cost the most (issue #385, rule 12).
 */
export const TRAIL_LIFE = 0.6;

/** One puff of dark smoke at (x, y, z) behind a piece of `size` metres that an explosion threw (blast_debris.js). */
export function emitDebrisTrail(fx, x, y, z, size, rand) {
  if (rand() >= fx.scale) return;
  const i = spawn(fx, 'smoke', x, y, z, 0, 0.4, 0, y - 20, rand, 0.16 * size * fx.thinSize, 0.75);
  if (fx.scale < 1) fx.matte.life[i] *= TRAIL_LIFE;
}

const COLUMN_TYPES = Object.keys(COLUMN);

/** An explosion's column of `type` (COLUMN) rising from (x, y, z) over ground `floor`. Returns its emitter. */
export function startColumn(fx, type, x, y, z, floor, scale = 1) {
  const c = fx.columns;
  let i = -1;
  for (let k = 0; k < COLUMN_MAX; k++) if (!c.live[k]) { i = k; break; }
  if (i < 0) { i = c.next; c.next = (c.next + 1) % COLUMN_MAX; }
  c.x[i] = x; c.y[i] = y; c.z[i] = z; c.floor[i] = floor;
  c.age[i] = 0; c.owed[i] = 0.6; c.size[i] = scale; c.type[i] = COLUMN_TYPES.indexOf(type); c.live[i] = 1;
  return i;
}

/** A destroyed unit's or building's spot starts to burn and smoke at (x, z) on ground height y, facing `heading`; `size` 1: a unit's fire (a ruin's is larger, #355). Returns its emitter or -1. */
export function startPlume(fx, x, y, z, heading = 0, size = 1) {
  const p = fx.plumes;
  // A free emitter, else the oldest (the next in the ring).
  let i = -1;
  for (let k = 0; k < PLUME_MAX; k++) if (!p.live[k]) { i = k; break; }
  if (i < 0) { i = p.next; p.next = (p.next + 1) % PLUME_MAX; }
  // At most FIRE_MAX burning: the oldest of them goes to smoulder at once.
  let burning = 0, oldest = -1;
  for (let k = 0; k < PLUME_MAX; k++) {
    if (k === i || !p.live[k] || p.age[k] >= PLUME.burn) continue;
    burning++;
    if (oldest < 0 || p.age[k] > p.age[oldest]) oldest = k;
  }
  if (burning >= FIRE_MAX) p.age[oldest] = PLUME.burn;
  p.x[i] = x - Math.cos(heading) * PLUME.back;
  p.z[i] = z - Math.sin(heading) * PLUME.back;
  p.y[i] = y + PLUME.height;
  p.age[i] = 0; p.owed[i] = 0; p.fowed[i] = 0; p.gowed[i] = 0; p.size[i] = size; p.live[i] = 1;
  return i;
}

/** How thick plume smoke is at emitter age `age` (1 at first, 0 when it stops). */
export function plumeStrength(age) {
  if (age >= PLUME.life) return 0;
  if (age < PLUME.burn) return 1 - 0.25 * (age / PLUME.burn);
  if (age < PLUME.burn + PLUME.fade) return 0.75 + (PLUME.smoulder - 0.75) * ((age - PLUME.burn) / PLUME.fade);
  return PLUME.smoulder;
}

/** How hard the flames burn at emitter age `age`: 1 at first, guttering to 0 at PLUME.burn. */
export function flameStrength(age) {
  return age >= PLUME.burn ? 0 : 1 - (age / PLUME.burn) ** 2;
}

export const DAMAGE = { wispRate: 3.5, thickRate: 7, height: 1.7, back: 1.2 }; // puffs a second, metres above the ground and behind the centre

/** 0 no smoke, 1 wisps, 2 thick smoke, for a tank with `hp` of `maxHp` and the thresholds (RULES.damageSmoke) as shares of the hit points. */
export function smokeLevel(hp, maxHp, limits) {
  const share = hp / maxHp;
  return !(hp > 0) ? 0 : share < limits.thick ? 2 : share < limits.wisp ? 1 : 0;
}

/**
 * A hurt tank at (x, z) on ground `floor`, facing `heading`, sheds smoke for `dt` seconds:
 * level 1 wisps, 2 thick smoke (smokeLevel). The count is drawn each call (no state per tank).
 */
export function emitDamageSmoke(fx, level, x, floor, z, heading, dt, rand) {
  if (level < 1) return;
  const thick = level > 1;
  let n = (thick ? DAMAGE.thickRate : DAMAGE.wispRate) * fx.thin * dt;
  const px = x - Math.cos(heading) * DAMAGE.back, pz = z - Math.sin(heading) * DAMAGE.back, py = floor + DAMAGE.height;
  while (n > 0) {
    if (n >= 1 || rand() < n) {
      const a = rand() * Math.PI * 2, r = rand() * 0.4;
      spawn(fx, thick ? 'dsmoke' : 'wisp', px + Math.cos(a) * r, py, pz + Math.sin(a) * r, Math.cos(a) * 0.15, lerp(rand(), 0.6, thick ? 1.8 : 1.1), Math.sin(a) * 0.15, floor, rand, fx.thinSize);
    }
    n -= 1;
  }
}

/** What comes out of a chimney at work (#240), per tone: puffs a second, m/s up at the mouth. Steam: 4 x 5.25 s = about 21 live puffs. */
export const CHIMNEY = { steam: { rate: 4, rise: [2.6, 3.6] }, stack: { rate: 1.6, rise: [1, 1.5] } };

/** The puffs of `dt` seconds out of the chimney `c`: {x, y, z (the middle of its mouth, world metres), r (the mouth's radius), tone ('steam' | 'stack')}
 * over ground `floor`. The count is drawn each call (no state per chimney). */
export function emitChimney(fx, c, floor, dt, rand) {
  const s = CHIMNEY[c.tone];
  for (let n = s.rate * fx.thin * dt; n > 0; n -= 1) {
    if (n < 1 && rand() >= n) continue;
    const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * c.r * 0.6;
    spawn(fx, c.tone, c.x + Math.cos(a) * r, c.y, c.z + Math.sin(a) * r, Math.cos(a) * 0.15, lerp(rand(), s.rise[0], s.rise[1]), Math.sin(a) * 0.15, floor, rand, fx.thinSize);
  }
}

/** Moves every particle on by `dt` seconds, feeds the columns and plumes, frees the dead and the landed. */
export function stepFx(fx, dt, rand) {
  if (!(dt > 0)) return;
  const c = fx.columns;
  for (let i = 0; i < COLUMN_MAX; i++) {
    if (!c.live[i]) continue;
    const spec = COLUMN[COLUMN_TYPES[c.type[i]]];
    const t = c.age[i] / spec.life;
    c.age[i] += dt;
    if (t >= 1) { c.live[i] = 0; continue; }
    c.owed[i] += spec.rate * fx.scale * fx.thin * (1 - t) ** 1.5 * dt;
    while (c.owed[i] >= 1) {
      c.owed[i] -= 1;
      const s = c.size[i] * spec.size, a = rand() * Math.PI * 2, r = rand() * spec.spread * s;
      const rise = lerp(rand(), spec.rise[0], spec.rise[1]) * (1 - 0.5 * t) * Math.sqrt(c.size[i]);
      spawn(fx, spec.kind, c.x[i] + Math.cos(a) * r, c.y[i] + 0.5 * s, c.z[i] + Math.sin(a) * r,
        Math.cos(a) * 0.6, rise, Math.sin(a) * 0.6, c.floor[i], rand, s * lerp(t, 0.85, 1.15) * fx.thinSize);
    }
  }
  const p = fx.plumes;
  for (let i = 0; i < PLUME_MAX; i++) {
    if (!p.live[i]) continue;
    p.age[i] += dt;
    const strength = plumeStrength(p.age[i]);
    if (strength <= 0) { p.live[i] = 0; continue; }
    const flame = flameStrength(p.age[i]);
    const size = p.size[i], quick = Math.sqrt(size); // a larger fire: larger flames over a wider foot, not more of them
    if (flame > 0) {
      // flicker: the fire breathes (two sines per plume, by its position) and gutters in gusts
      const flick = 0.7 + 0.3 * Math.sin(p.age[i] * 11 + p.x[i]) * Math.sin(p.age[i] * 4.3 + p.z[i]) + 0.25 * rand();
      p.fowed[i] += PLUME.flames * flame * flick * fx.thin * dt;
      p.gowed[i] += 5 * flame * flick * fx.thin * dt; // ember glow: short additive flashes at the base, night-dark spots show it most
      while (p.gowed[i] >= 1) {
        p.gowed[i] -= 1;
        spawn(fx, 'core', p.x[i] + (rand() - 0.5) * 1.2 * size, p.y[i] - 0.5, p.z[i] + (rand() - 0.5) * 1.2 * size, 0, 0.4, 0, p.y[i] - PLUME.height, rand, 0.9 * size * fx.thinSize);
      }
      if (rand() < 2.5 * flame * dt) spawn(fx, 'spark', p.x[i], p.y[i] - 0.2, p.z[i], (rand() - 0.5) * 3, lerp(rand(), 3, 6), (rand() - 0.5) * 3, p.y[i] - PLUME.height, rand, 1);
      while (p.fowed[i] >= 1) {
        p.fowed[i] -= 1;
        const a = rand() * Math.PI * 2, r = rand() * 1.1 * size;
        spawn(fx, 'flame', p.x[i] + Math.cos(a) * r, p.y[i] - 0.3, p.z[i] + Math.sin(a) * r, 0, lerp(rand(), 1.4, 3) * quick, 0, p.y[i] - PLUME.height, rand, lerp(flame * flick, 0.6, 1.25) * size * fx.thinSize);
      }
    }
    p.owed[i] += PLUME.rate * strength * fx.thin * dt;
    while (p.owed[i] >= 1) {
      p.owed[i] -= 1;
      const a = rand() * Math.PI * 2, r = rand() * 0.5 * size;
      spawn(fx, 'plume', p.x[i] + Math.cos(a) * r, p.y[i], p.z[i] + Math.sin(a) * r,
        Math.cos(a) * 0.2, lerp(rand(), PLUME.rise[0], PLUME.rise[1]) * quick, Math.sin(a) * 0.2, p.y[i] - PLUME.height, rand,
        lerp(strength, 0.7, 1) * size * fx.thinSize, lerp(strength, 0.45, 1));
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
      pool.vy[i] = pool.vy[i] * (SOFT_FALL[k] ? damp : 1) - GRAVITY * dt;
    } else {
      // Gas: slows down towards the wind and rises by its buoyancy.
      pool.vx[i] = WIND.x + (pool.vx[i] - WIND.x) * damp;
      pool.vz[i] = WIND.z + (pool.vz[i] - WIND.z) * damp;
      pool.vy[i] = pool.vy[i] * damp + s.lift * dt;
    }
    pool.x[i] += pool.vx[i] * dt; pool.y[i] += pool.vy[i] * dt; pool.z[i] += pool.vz[i] * dt;
    pool.size[i] += s.grow * dt * Math.max(0, 1 - pool.age[i] / pool.life[i]);
    if (s.falls) {
      if (pool.vy[i] < 0 && pool.y[i] <= pool.floor[i]) pool.kind[i] = -1; // landed: gone, no bounce
    } else {
      const low = pool.floor[i] + GAS_FLOOR * pool.size[i];
      if (pool.y[i] < low) { pool.y[i] = low; if (pool.vy[i] < 0) pool.vy[i] = 0; }
    }
  }
}

/** Opacity of slot i: in quickly, out over its life (gas) or at the very end (falling bits). */
export function fxAlpha(pool, i) {
  const k = pool.kind[i];
  if (k < 0) return 0;
  const s = SPEC_BY_K[k], t = pool.age[i] / pool.life[i];
  const firm = k >= SOLID_FROM;
  const fadeIn = k === K.flash || k === K.core || k === K.glare || firm ? 1 : Math.min(1, pool.age[i] / (k === K.fire ? 0.04 : s.fadeIn ?? 0.12));
  const out = firm ? 1 - Math.max(0, (t - 0.85) / 0.15)
    : SOFT_FALL[k] ? (1 - t) ** 0.7 // thrown earth and spray stay dense until they come down
      : k === K.flash || k === K.fire || k === K.core || k === K.glare ? (1 - t) ** 1.2 : (1 - t) ** (s.fadeOut ?? 1.6);
  return s.alpha * pool.scale[i] * fadeIn * out;
}

/** How many particles live in `pool`. */
export function poolAlive(pool) {
  let n = 0;
  for (let i = 0; i < pool.max; i++) if (pool.kind[i] >= 0) n++;
  return n;
}

/** True while anything is alive, a column still rises or a burnt-out spot still smokes. */
export function fxActive(fx) {
  for (let i = 0; i < PLUME_MAX; i++) if (fx.plumes.live[i]) return true;
  for (let i = 0; i < COLUMN_MAX; i++) if (fx.columns.live[i]) return true;
  return poolAlive(fx.glow) > 0 || poolAlive(fx.matte) > 0;
}

/** Empties every pool and stops every column and plume (a new match). */
export function clearFx(fx) {
  for (const pool of [fx.glow, fx.matte]) {
    pool.kind.fill(-1);
    for (const lane of Object.values(pool.lanes)) lane.next = 0;
  }
  fx.columns.live.fill(0);
  fx.columns.next = 0;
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
export const MG_BURST = [0, 0.06, 0.12]; // seconds behind the sim shot: the buggy's three tracers
/** The time offsets one shell is drawn at: a machine gun's shot is a burst of three tracers. */
export const burstOffsets = (mg) => (mg ? MG_BURST : [0]);

export const BURST_TAIL_MAX = 64; // landed machine-gun shells kept for their burst tail
/**
 * View-side tail of machine-gun shells: remembers each live mg shell of `shells` (by id) and
 * forgets one once its last tracer (MG_BURST) has landed, so tracers 2 and 3 fly their whole path
 * after the sim dropped the shell. `shells` null (a result is set) clears it. Returns the map (`tail`) it was given.
 */
export function trackBursts(tail, shells, now, isMg) {
  if (!shells) { tail.clear(); return tail; }
  for (const sh of shells) if (isMg(sh) && (!tail.has(sh.id) || tail.get(sh.id).synth)) tail.set(sh.id, sh); // a real shell replaces one made from its shot event
  const end = MG_BURST[MG_BURST.length - 1];
  for (const [id, sh] of tail) if (now >= sh.t0 + sh.flight + end) tail.delete(id);
  while (tail.size > BURST_TAIL_MAX) tail.delete(tail.keys().next().value);
  return tail;
}

// View only (story 13): a building's shell leaves the barrel tip, the sim's start stays at the head's centre. Metres from the yaw axis
// to the tip (tools/blender/kit/buildings.py: the Badger's brake, the Hornet's tube mouths; base_hq.py: the HQ launcher's tube mouths,
// TUBE_TIP), and how much higher the HQ launcher's tubes stand in the model (roof 4.6 m, pivot 4.36 + trunnion 1.05 + tube 0.08:
// base_hq.py TRUNNION, TUBE_Z) than the sim's RULES.hq.defence.muzzleHeight above the floor (negative: lower).
export const BARREL = { gun: 3.5, rocket: 2.3, hq: 1.8 };
export const HQ_LAUNCHER_RAISE = -0.51;
export const TIP_BLEND = 6; // metres of flight over which the drawn shell eases from the tip onto the sim's path

/**
 * Where a building's shot leaves, relative to the sim's start: `shot` {x, y, z, to, arc} (an event, or a shell with `from`), `shooter`
 * 'gunTurret' (the Badger, level), 'rocketTurret' (the Hornet turret) or 'hq' (the HQ launcher's two tubes, drawn
 * HQ_LAUNCHER_RAISE higher): the pods point along the launch pitch. Writes {x, y, z} into `out`; null for any other shooter or a shot without `to`.
 */
export function barrelTip(shot, shooter, out = {}) {
  if (!shot.to || (shooter !== 'gunTurret' && shooter !== 'rocketTurret' && shooter !== 'hq')) return null;
  const f = shot.from ?? shot, dx = shot.to.x - f.x, dz = shot.to.z - f.z, d = Math.hypot(dx, dz) || 1;
  const gun = shooter === 'gunTurret', len = gun ? BARREL.gun : shooter === 'hq' ? BARREL.hq : BARREL.rocket;
  const pitch = gun ? 0 : Math.atan((shot.to.y - f.y + 4 * (shot.arc ?? 0)) / d);
  out.x = (dx / d) * len * Math.cos(pitch);
  out.z = (dz / d) * len * Math.cos(pitch);
  out.y = len * Math.sin(pitch) + (shooter === 'hq' ? HQ_LAUNCHER_RAISE : 0);
  return out;
}

export function tracerAt(shell, now, trail, out, tip = null) {
  const flight = shell.flight > 0 ? shell.flight : 1e-6;
  const k = (now - shell.t0) / flight;
  if (!(k < 1)) return false;
  const p = Math.max(0, k), arc = shell.arc ?? 0;
  const f = shell.from, t = shell.to;
  const dx = t.x - f.x, dy = t.y - f.y, dz = t.z - f.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const head = shellAt(f, t, arc, p, _p), path = len * (1 + (8 / 3) * (arc / len) ** 2); // the parabola's length, near enough for a trail
  out.hx = head.x; out.hy = head.y; out.hz = head.z;
  const pt = Math.max(0, p - Math.min(trail, path * p) / path);
  const tail = shellAt(f, t, arc, pt, _p); // the trail never reaches behind the muzzle
  out.tx = tail.x; out.ty = tail.y; out.tz = tail.z;
  if (tip) { // the view's start at the barrel tip, eased out over TIP_BLEND metres
    const wh = Math.max(0, 1 - path * p / TIP_BLEND), wt = Math.max(0, 1 - path * pt / TIP_BLEND);
    out.hx += tip.x * wh; out.hy += tip.y * wh; out.hz += tip.z * wh;
    out.tx += tip.x * wt; out.ty += tip.y * wt; out.tz += tip.z * wt;
  }
  out.dx = dx; out.dy = dy + 4 * arc * (1 - 2 * p); out.dz = dz; // the way it flies now
  return true;
}
const _p = {};

// ---------------------------------------------------------------------------
// Craters stamped

export const CRATER_LOOKAHEAD = 4; // events after a miss searched for its crater

/**
 * The radius of the crater the miss events[k] leaves: the sim emits its 'crater' event at the
 * same x, z within the next CRATER_LOOKAHEAD events; `fallback` when none is found.
 */
export function craterAfter(events, k, fallback) {
  const m = events[k];
  for (let j = k + 1; j < events.length && j <= k + CRATER_LOOKAHEAD; j++) {
    const c = events[j];
    if (c.type === 'crater' && c.x === m.x && c.z === m.z) return c.r;
  }
  return fallback;
}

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
