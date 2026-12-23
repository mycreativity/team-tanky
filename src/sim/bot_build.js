// Where the computer places a building (stories 09 and 06, issue #237): its base stands close together, and it lies the same way round its HQ for both
// sides. Pure and deterministic (no randomness). Each kind has places it likes (PLACES), in metres ahead of the HQ and to its right as it looks at the
// enemy; the site is the free point of a lattice nearest to one of them: canPlace without the 'cut' check, then at most FULL_CHECKS times in full.
// So one launcher and one muster guard all of it.
//   'behind'  the Plant: beside and behind the HQ, never nearer to the enemy's start point than it
//   'front'   the turrets: before the base, one to each side of the way in, high ground first
// With no such place it takes one anywhere round the HQ, on the looser ground a player may build on.
// An HQ extension (issue #295) goes against its HQ, where the base is smallest; a player may place his free (issue #400). So it leaves both places there open with the ways
// out of them, and the ground before the HQ's yard (canPlace `reserve`), and its base is the one its duels were balanced on.
// The HQ stands from the start (match.js placeStartHq, #294). What is built when: bot_base.js and the model.

import { sampleHeight } from '../world/level.js';
import { baseOf } from './match.js';
import { canPlace, extensionPlace, extensionSpot, frontDir, hqOf, isExtension } from './structures.js';

export const FULL_CHECKS = 10; // candidates checked with the 'cut' check per call at most
const REACH = 60, STEP = 4; // metres from the HQ, and between two places of the lattice
const HIGH_GROUND = 3; // metres nearer to its place one metre of height is worth for a turret
const PLACES = { // [metres ahead of the HQ, metres to its right]; a kind without a row takes the Plant's or the turrets'
  plant: [[-22, 0]],
  turret: [[2, 26], [2, -26]], // issue #295: no turret ahead of the HQ's front edge; one by each extension's outer flank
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
  const opts = { ...rules, reserve: true };
  let checks = 0;
  for (const s of sites.sort((a, b) => a.score - b.score)) { // a stable sort: ties by lattice order
    if (skip(s) || !canPlace(match, side, kind, s.x, s.z, dir, { ...opts, connect: false }).ok) continue;
    if (canPlace(match, side, kind, s.x, s.z, dir, opts).ok) return { type: 'place', kind, x: s.x, z: s.z, dir };
    if (++checks >= FULL_CHECKS) return null;
  }
  return null;
}

/** {type: 'place', kind, x, z, dir} for the best site of `kind` for `side`, or null when there is none (also without an HQ). */
export function pickSite(match, side, kind, prefer = 'behind', skip = () => false) {
  const hq = hqOf(match, side);
  if (!hq) return null;
  if (isExtension(kind)) {
    const spot = extensionSpot(hq, kind), { ok, reason } = canPlace(match, side, kind, spot.x, spot.z, spot.dir);
    if (reason === 'unit') return null; // a seen enemy unit stands on it: it waits
    const at = ok ? spot : extensionPlace(match, side, kind); // something of a player's stands there (it took over his seat, server/lobby.js): the nearest place that is free
    return at && { type: 'place', kind, ...at };
  }
  const enemy = baseOf(match.level, 1 - side), dir = frontDir(match.level, side), far = Math.hypot(hq.x - enemy.x, hq.z - enemy.z);
  const turret = prefer === 'front', places = turret ? PLACES.turret : PLACES[kind] ?? PLACES.plant;
  const sites = [], rest = [];
  for (const s of lattice(hq, REACH, STEP, dir)) {
    const ahead = Math.hypot(s.x - enemy.x, s.z - enemy.z) < far, off = Math.min(...places.map(([u, v]) => Math.hypot(s.u - u, s.v - v)));
    const site = { ...s, score: turret ? off - HIGH_GROUND * sampleHeight(match.level, s.x, s.z) : off };
    rest.push(site);
    if (ahead === turret) sites.push(site);
  }
  return firstFit(match, side, kind, sites, dir, { strict: true }, skip) ?? firstFit(match, side, kind, rest, dir, {}, skip);
}
