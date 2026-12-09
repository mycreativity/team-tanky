// Where the computer places a building (story 09): a shared helper; stories 06 and 05 decide when it builds what.
// Pure and deterministic (no randomness): the hex centres the radius rule allows (structures.js candidateHexes),
// kept where canPlace holds without the connectivity check, best first by `prefer`, then at most FULL_CHECKS of them
// checked fully; the first that passes is the site. The bot never repairs a building (none can be).
//   'behind'  away from the enemy HQ (the workshop)
//   'front'   towards the enemy HQ, high ground first (turrets)

import { sampleHeight } from '../world/level.js';
import { STRUCTURES, canPlace, candidateHexes } from './structures.js';

export const FULL_CHECKS = 10; // candidates checked with the connectivity check per call at most
const HIGH_GROUND = 3; // metres closer to the enemy one metre of height is worth for 'front'

/** {type: 'place', kind, x, z} for the best site of `kind` for `side`, or null when there is none. */
export function pickSite(match, side, kind, prefer = 'behind') {
  if (!STRUCTURES[kind]) return null;
  const enemy = match.hqs[1 - side], sites = [];
  for (const c of candidateHexes(match, side, kind)) {
    if (!canPlace(match, side, kind, c.x, c.z, { connect: false, strict: true })) continue;
    const d = Math.hypot(c.x - enemy.x, c.z - enemy.z);
    sites.push({ ...c, score: prefer === 'front' ? d - HIGH_GROUND * sampleHeight(match.level, c.x, c.z) : -d });
  }
  sites.sort((a, b) => a.score - b.score || a.r - b.r || a.q - b.q);
  for (const s of sites.slice(0, FULL_CHECKS)) if (canPlace(match, side, kind, s.x, s.z, { strict: true })) return { type: 'place', kind, x: s.x, z: s.z };
  return null;
}
