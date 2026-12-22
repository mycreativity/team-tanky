// Spray behind moving tanks (visual target P4), without Three.js (so Node tests can check it):
// at most SPRAY_MAX particles in one pool, picture only (never in the match state, so
// Math.random is fine here). spray_view.js draws the pool as one point cloud.
//
// Each frame every live tank that moves at least MIN_SPEED m/s throws particles off the back
// of both tracks, SPRAY[kind].perMetre per metre driven (so the amount follows the speed),
// of the kind its ground asks for (sprayKind):
//   clod  in mud: dark brown lumps thrown up and back, falling under gravity, gone when they
//         land again;
//   drop  in mud too, one in three: lighter, smaller spray that falls the same way;
//   dust  on dry earth, paths and sand: a light cloud that rises slowly, grows and fades;
//   puff  on grass: a little dust, fewer and fainter.
// A full pool reuses its oldest slot (a ring), so the newest spray is always behind the tanks.
// Standing still throws nothing; the pool empties within the longest life (about 2 s).

export const SPRAY_MAX = 120;
export const MIN_SPEED = 0.6; // m/s
export const KINDS = ['clod', 'drop', 'dust', 'puff'];
const GRAVITY = 9.8;
// Per kind: particles per metre per track, life (s), start size and growth (m, m/s),
// throw (m/s: back as a share of the speed, up, sideways), drag (1/s), opacity.
export const SPRAY = {
  clod: { perMetre: 1.6, life: [0.5, 0.9], size: [0.2, 0.34], grow: 0, back: [0.25, 0.6], up: [1.8, 3.4], side: 0.9, drag: 0.4, alpha: 1, falls: true },
  drop: { perMetre: 0.8, life: [0.4, 0.7], size: [0.08, 0.14], grow: 0, back: [0.3, 0.7], up: [1.5, 3.0], side: 1.1, drag: 0.6, alpha: 0.9, falls: true },
  dust: { perMetre: 0.9, life: [1.2, 2.0], size: [1.0, 1.5], grow: 1.8, back: [0.1, 0.25], up: [0.3, 0.8], side: 0.5, drag: 1.6, alpha: 0.6, falls: false },
  puff: { perMetre: 0.45, life: [0.9, 1.4], size: [0.7, 1.1], grow: 1.2, back: [0.08, 0.2], up: [0.2, 0.5], side: 0.4, drag: 1.8, alpha: 0.42, falls: false },
};

const KIND_LISTS = { mud: ['clod', 'drop'], dust: ['dust'], puff: ['puff'] }; // spray kinds per ground

/** An empty pool of `max` particles (kind -1: free). */
export function createSprayPool(max = SPRAY_MAX) {
  return {
    max, next: 0,
    x: new Float32Array(max), y: new Float32Array(max), z: new Float32Array(max),
    vx: new Float32Array(max), vy: new Float32Array(max), vz: new Float32Array(max),
    age: new Float32Array(max), life: new Float32Array(max), size: new Float32Array(max),
    floor: new Float32Array(max), // ground height where a falling particle lands
    kind: new Int8Array(max).fill(-1),
    carry: new Map(), // tank id -> particles owed (fractions carried between frames)
  };
}

/** How many particles are alive. */
export function sprayAlive(pool) {
  let n = 0;
  for (let i = 0; i < pool.max; i++) if (pool.kind[i] >= 0) n++;
  return n;
}

/**
 * Which spray a ground throws: 'mud' (clods and drops) when wet, 'dust' on earth, paths and
 * sand (`weights` the eight GROUND weights there), 'puff' on grass, null on rock.
 */
export function sprayKind(wet, weights) {
  if (wet) return 'mud';
  const [grass, dry, earth, path, , sand, sandWet, rock] = weights;
  const bare = earth + path + sand + sandWet + 0.5 * dry;
  if (rock > bare && rock > grass + dry) return null;
  return bare >= grass + 0.5 * dry ? 'dust' : 'puff';
}

const lerp = (r, a, b) => a + (b - a) * r;

function spawn(pool, kind, x, y, z, fx, fz, speed, rand) {
  const s = SPRAY[kind];
  const i = pool.next;
  pool.next = (pool.next + 1) % pool.max;
  const back = lerp(rand(), s.back[0], s.back[1]) * speed, side = (rand() * 2 - 1) * s.side;
  pool.kind[i] = KINDS.indexOf(kind);
  pool.x[i] = x; pool.y[i] = y; pool.z[i] = z; pool.floor[i] = y - 0.15;
  pool.vx[i] = -fx * back - fz * side;
  pool.vz[i] = -fz * back + fx * side;
  pool.vy[i] = lerp(rand(), s.up[0], s.up[1]);
  pool.age[i] = 0;
  pool.life[i] = lerp(rand(), s.life[0], s.life[1]);
  pool.size[i] = lerp(rand(), s.size[0], s.size[1]);
}

/**
 * Throws the spray of `dt` seconds for every tank in `tanks`. `ground(x, z)` -> {kind, y}:
 * the spray kind there (sprayKind) and the ground height; `trackOf(tank)` -> {back, gauge}:
 * metres from the tank's centre to the back of its tracks and to each track's middle. Both
 * may return one reused object each (read before the next call).
 */
export function emitSpray(pool, tanks, dt, ground, trackOf, rand = Math.random) {
  for (const t of tanks) {
    const speed = Math.abs(t.speed ?? 0);
    if (!(t.hp > 0) || speed < MIN_SPEED) { pool.carry.delete(t.id); continue; }
    const dir = t.reverse ? -1 : Math.sign(t.speed); // backing up: the sim's `reverse` (#350), online a negative speed
    const fx = Math.cos(t.heading), fz = Math.sin(t.heading);
    const { back, gauge } = trackOf(t);
    const rx = t.x - fx * back * dir, rz = t.z - fz * back * dir;
    const g = ground(rx, rz);
    if (!g.kind) { pool.carry.delete(t.id); continue; }
    const kinds = KIND_LISTS[g.kind];
    let owed = pool.carry.get(t.id) ?? 0;
    for (const kind of kinds) owed += SPRAY[kind].perMetre * 2 * speed * dt;
    let n = Math.floor(owed);
    pool.carry.set(t.id, owed - n);
    for (; n > 0; n--) {
      const kind = kinds.length === 1 || rand() < SPRAY.clod.perMetre / (SPRAY.clod.perMetre + SPRAY.drop.perMetre) ? kinds[0] : kinds[1];
      const side = rand() < 0.5 ? -1 : 1;
      const along = (rand() - 0.5) * 0.6;
      const x = rx + fx * along - fz * gauge * side, z = rz + fz * along + fx * gauge * side;
      spawn(pool, kind, x, g.y + 0.25, z, fx * dir, fz * dir, speed, rand);
    }
  }
}

/** Moves every particle on by `dt` seconds and frees the ones that died or landed. */
export function stepSpray(pool, dt) {
  for (let i = 0; i < pool.max; i++) {
    const k = pool.kind[i];
    if (k < 0) continue;
    const s = SPRAY[KINDS[k]];
    pool.age[i] += dt;
    const damp = Math.exp(-s.drag * dt);
    pool.vx[i] *= damp; pool.vz[i] *= damp;
    if (s.falls) pool.vy[i] -= GRAVITY * dt; else pool.vy[i] *= damp;
    pool.x[i] += pool.vx[i] * dt; pool.y[i] += pool.vy[i] * dt; pool.z[i] += pool.vz[i] * dt;
    pool.size[i] += s.grow * dt;
    if (pool.age[i] >= pool.life[i] || (s.falls && pool.vy[i] < 0 && pool.y[i] < pool.floor[i])) pool.kind[i] = -1;
  }
}

/** Opacity of particle i now: SPRAY alpha, in quickly, out over the last part of its life. */
export function sprayAlpha(pool, i) {
  const k = pool.kind[i];
  if (k < 0) return 0;
  const s = SPRAY[KINDS[k]], t = pool.age[i] / pool.life[i];
  const fadeIn = Math.min(1, pool.age[i] / 0.08);
  return s.alpha * fadeIn * (s.falls ? 1 - Math.max(0, (t - 0.8) / 0.2) : (1 - t) ** 1.5);
}
