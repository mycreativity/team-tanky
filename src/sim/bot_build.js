// Where the computer places a building (stories 09 and 06, issue #237): its base stands close together, and it lies the same way round its HQ for both
// sides. Pure and deterministic (no randomness). Each kind has places it likes (PLACES), in metres ahead of the HQ and to its right as it looks at the
// enemy; the site is the free point of a lattice nearest to one of them: canPlace without the 'cut' check, then at most FULL_CHECKS times in full.
// So the cables are short and mostly free, the Mules lose no time on the road, and one launcher and one muster guard all of it.
//   'behind'  the Workshop, the Tank Works, the Plant and the repair bay: beside and behind the HQ, never nearer to the enemy's start point than it
//   'front'   the turrets: before the base, one to each side of the way in, high ground first
// With no such place it takes one anywhere round the HQ, on the looser ground a player may build on.
// The HQ goes near the start point (hqSite), its front towards the enemy. What is built when: bot_base.js and the model.

import { sampleHeight } from '../world/level.js';
import { speedAt } from '../world/navgrid.js';
import { baseOf } from './match.js';
import { plannedOf } from './jobs.js';
import { canPlace, footprint, frontDir, hqOf } from './structures.js';

export const FULL_CHECKS = 10; // candidates checked with the 'cut' check per call at most
const REACH = 60, STEP = 4; // metres from the HQ, and between two places of the lattice
const HQ_REACH = 48, HQ_STEP = 4; // the same for the HQ
const HQ_BACK = 6; // metres behind the start point where the HQ stands by preference: with room behind it for the Plant, also a second one, on both sides of valley_01 (#237; 16 left one of them none)
const HIGH_GROUND = 3; // metres nearer to its place one metre of height is worth for a turret
const PLACES = { // [metres ahead of the HQ, metres to its right]; a kind without a row takes the Workshop's or the turrets'
  workshop: [[-8, 32]],
  tankWorks: [[-8, -32]],
  plant: [[-26, 0]],
  repairBay: [[-4, 20], [-4, -20]], // issue #242: beside the HQ, its lane along the front, so the hurt come in from the base side and leave towards the front
  turret: [[28, 14], [28, -14]],
};

/** The points of a square lattice within `reach` metres of `c`, as the HQ looks: {x, z, u (metres ahead), v (metres to the right)}. */
function lattice(c, reach, step, dir = 0) {
  const out = [], n = Math.floor(reach / step), cos = [1, 0, -1, 0][dir], sin = [0, 1, 0, -1][dir];
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) {
    const u = i * step, v = j * step;
    if (Math.hypot(u, v) <= reach) out.push({ x: c.x + u * cos - v * sin, z: c.z + u * sin + v * cos, u, v });
  }
  return out;
}

/** The place order of the first of `sites` ({x, z, score}, lowest first) that canPlace passes in full, or null; not at one `skip(site)` says no to. */
function firstFit(match, side, kind, sites, dir, rules, skip) {
  const opts = { ...rules, planned: plannedOf(match, side) };
  let checks = 0;
  for (const s of sites.sort((a, b) => a.score - b.score)) { // a stable sort: ties by lattice order
    if (skip(s) || !canPlace(match, side, kind, s.x, s.z, dir, { ...opts, connect: false }).ok) continue;
    if (canPlace(match, side, kind, s.x, s.z, dir, opts).ok) return { type: 'place', kind, x: s.x, z: s.z, dir };
    if (++checks >= FULL_CHECKS) return null;
  }
  return null;
}

/** {type: 'place', kind, x, z, dir} for the best site of `kind` for `side`, or null when there is none (also without an HQ, standing or ordered). */
export function pickSite(match, side, kind, prefer = 'behind', skip = () => false) {
  const hq = hqOf(match, side) ?? plannedOf(match, side).find((j) => j.kind === 'hq');
  if (!hq) return null;
  const enemy = baseOf(match.level, 1 - side), dir = frontDir(match.level, side), far = Math.hypot(hq.x - enemy.x, hq.z - enemy.z);
  const turret = prefer === 'front', places = turret ? PLACES.turret : PLACES[kind] ?? PLACES.workshop;
  const sites = [], rest = [];
  for (const s of lattice(hq, REACH, STEP, dir)) {
    const ahead = Math.hypot(s.x - enemy.x, s.z - enemy.z) < far, off = Math.min(...places.map(([u, v]) => Math.hypot(s.u - u, s.v - v)));
    const site = { ...s, score: turret ? off - HIGH_GROUND * sampleHeight(match.level, s.x, s.z) : off };
    rest.push(site);
    if (ahead === turret) sites.push(site);
  }
  return firstFit(match, side, kind, sites, dir, { strict: true }, skip) ?? firstFit(match, side, kind, rest, dir, {}, skip);
}

const SIDE = { u: -3, v: -7.6 }; // metres in an HQ's frame: the middle of its yard-side wall (where the repair door was before issue #242)
/** Whether the ground beside the yard-side wall of an HQ at `p` with front `dir` is drivable: units gather there and pass round it (the HQ keeps the place it had). */
function doorFree(match, p, dir) {
  const f = footprint(match.level, 'hq', p.x, p.z, dir), c = Math.cos(f.heading), s = Math.sin(f.heading), a = f.heading - Math.PI / 2;
  const d = { x: f.x + c * SIDE.u - s * SIDE.v, z: f.z + s * SIDE.u + c * SIDE.v, nx: Math.cos(a), nz: Math.sin(a), tx: -Math.sin(a), tz: Math.cos(a) };
  return [[4, 0], [5, 5], [6, -5]].every(([out, off]) => speedAt(match.nav, d.x + d.nx * out + d.tx * off, d.z + d.nz * out + d.tz * off) > 0);
}

/** The place order for the HQ of `side` near its start point, on level ground without trees when there is some; null when there is no room. */
export function hqSite(match, side, skip = () => false) {
  const base = baseOf(match.level, side), front = frontDir(match.level, side), h = front * Math.PI / 2;
  const want = { x: base.x - Math.cos(h) * HQ_BACK, z: base.z - Math.sin(h) * HQ_BACK };
  const sites = lattice(want, HQ_REACH, HQ_STEP).map((c) => ({ ...c, score: Math.hypot(c.x - want.x, c.z - want.z) }));
  for (const opts of [{ strict: true }, {}]) for (const turn of [0, 1, 3, 2]) {
    const dir = (front + turn) % 4, o = firstFit(match, side, 'hq', sites, dir, opts, (s) => skip(s) || (opts.strict && !doorFree(match, s, dir)));
    if (o) return o;
  }
  return null;
}
