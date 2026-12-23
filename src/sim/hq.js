// What a shell or an order aims at, and the marks explosions leave. Pure JavaScript (no DOM, no Three.js).
//
// Targets are live units and live (not ruined) buildings, the HQ among them (structures.js), found by id (targetOf). A hall is no target of its own: its id
// gives its HQ, for the base is one whole (issue #385, structures.js), and what is aimed at is the nearest part of it (nearestPart). Shells at a
// building always hit (no match.rng draw; combat.js fireShell), and distances to one count to its footprint (hqGap).
// Soot (addSoot): match.soot [{x, z, r}] holds one permanent mark per explosion (a tank's, r =
// a helicopter's no longer: a destroyed unit leaves a scorch mark, combat.js explode; an HQ's RULES.soot.hq, another building's RULES.soot.structure), each with a {type: 'soot'} event.

import { baseDistance } from '../world/level.js';
import { isBuildingId, isKnown, liveStructure, partsOf, wholeOf } from './structures.js';

/** Metres from (x, z) to the footprint of building `b` itself (0 on or inside it). */
export function hqGap(b, x, z) {
  return baseDistance(b, x, z);
}

/**
 * The part of building `b` nearest to (x, z) (issue #385): of an HQ itself or one of its halls, of those that `side` knows when one is given (the HQ always); any
 * other building is its own only part.
 */
export function nearestPart(match, b, x, z, side = null) {
  const parts = partsOf(match, b);
  let best = b, bestD = parts.length > 1 ? hqGap(b, x, z) : 0;
  for (let k = 1; k < parts.length; k++) {
    const p = parts[k];
    if (side !== null && !isKnown(p, side)) continue;
    const d = hqGap(p, x, z);
    if (d < bestD) { best = p; bestD = d; }
  }
  return best;
}

/** A permanent soot mark {x, z, r} (picture only; never removed) and its 'soot' event. */
export function addSoot(match, x, z, r) {
  match.soot.push({ x, z, r });
  match.events.push({ type: 'soot', x, z, r });
}

/** A live tank or a live (not ruined) building (structures.js), a hall's id its HQ; else null. */
export function targetOf(match, id) {
  if (isBuildingId(id)) { const b = liveStructure(match, id); return b && wholeOf(match, b); }
  for (const t of match.tanks) if (t.id === id) return t.hp > 0 && !(t.exit && !t.exit.arrived) ? t : null; // not while it drives out of the bay
  return null;
}
