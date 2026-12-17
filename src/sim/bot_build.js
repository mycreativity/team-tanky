// Where the computer places a building (story 09): a shared helper; stories 06 and 05 decide when it builds what.
// Pure and deterministic (no randomness): a small lattice of places near its own buildings, kept where canPlace holds without
// the 'cut' check, best first by `prefer`, then at most FULL_CHECKS of them checked fully; the first that passes is the site.
//   'behind'  away from the enemy's start point (the Workshop, the Tank Works)
//   'front'   towards it, high ground first (turrets)
// The HQ goes near the start point (hqSite), its front towards the enemy. Until issue #237 gives the bot rules of its own.

import { sampleHeight } from '../world/level.js';
import { baseOf } from './match.js';
import { plannedOf } from './jobs.js';
import { canPlace, finishedOf, frontDir, hqOf } from './structures.js';

export const FULL_CHECKS = 10; // candidates checked with the 'cut' check per call at most
const REACH = 100, STEP = 10; // metres from the anchor, and between two places of the lattice
const HQ_REACH = 48, HQ_STEP = 4; // the same for the HQ
const HQ_BACK = 16; // metres behind the start point where the HQ stands by preference: its units come out on open ground
const HIGH_GROUND = 3; // metres closer to the enemy one metre of height is worth for 'front'

/** The points of a square lattice within `reach` metres of `c`. */
function lattice(c, reach, step) {
  const out = [], n = Math.floor(reach / step);
  for (let j = -n; j <= n; j++) for (let i = -n; i <= n; i++) if (Math.hypot(i, j) * step <= reach) out.push({ x: c.x + i * step, z: c.z + j * step });
  return out;
}

/** The place order of the first of `sites` ({x, z, score}, lowest first) that canPlace passes in full, or null; not at one `skip(site)` says no to. */
function firstFit(match, side, kind, sites, dir, rules, skip) {
  const opts = { ...rules, planned: plannedOf(match, side) };
  const open = sites.filter((s) => !skip(s) && canPlace(match, side, kind, s.x, s.z, dir, { ...opts, connect: false }).ok).sort((a, b) => a.score - b.score); // a stable sort: ties by lattice order
  for (const s of open.slice(0, FULL_CHECKS)) if (canPlace(match, side, kind, s.x, s.z, dir, opts).ok) return { type: 'place', kind, x: s.x, z: s.z, dir };
  return null;
}

/** {type: 'place', kind, x, z, dir} for the best site of `kind` for `side`, or null when there is none. */
export function pickSite(match, side, kind, prefer = 'behind', skip = () => false) {
  const enemy = baseOf(match.level, 1 - side), anchors = [hqOf(match, side) ?? plannedOf(match, side).find((j) => j.kind === 'hq'), prefer === 'front' ? finishedOf(match, side, 'workshop') : null].filter(Boolean);
  const sites = anchors.flatMap((a) => lattice(a, REACH, STEP)).map((c) => {
    const d = Math.hypot(c.x - enemy.x, c.z - enemy.z);
    return { ...c, score: prefer === 'front' ? d - HIGH_GROUND * sampleHeight(match.level, c.x, c.z) : -d };
  });
  return firstFit(match, side, kind, sites, frontDir(match.level, side), { strict: true }, skip);
}

/** The place order for the HQ of `side` near its start point, on level ground without trees when there is some; null when there is no room. */
export function hqSite(match, side, skip = () => false) {
  const base = baseOf(match.level, side), front = frontDir(match.level, side), h = front * Math.PI / 2;
  const want = { x: base.x - Math.cos(h) * HQ_BACK, z: base.z - Math.sin(h) * HQ_BACK };
  const sites = lattice(want, HQ_REACH, HQ_STEP).map((c) => ({ ...c, score: Math.hypot(c.x - want.x, c.z - want.z) }));
  for (const opts of [{ strict: true }, {}]) for (const turn of [0, 1, 3, 2]) {
    const o = firstFit(match, side, 'hq', sites, (front + turn) % 4, opts, skip);
    if (o) return o;
  }
  return null;
}
