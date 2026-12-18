// What a shell or an order aims at, and the marks explosions leave. Pure JavaScript (no DOM, no Three.js).
//
// Targets are live units and live (not ruined) buildings, the HQ among them (structures.js), found by id (targetOf). Shells at a
// building always hit (no match.rng draw; combat.js fireShell), and distances to one count to its footprint (hqGap).
// Soot (addSoot): match.soot [{x, z, r}] holds one permanent mark per explosion (a tank's, r =
// a helicopter's no longer: a destroyed unit leaves a scorch mark, combat.js explode; an HQ's RULES.soot.hq, another building's RULES.soot.structure), each with a {type: 'soot'} event.

import { baseDistance } from '../world/level.js';
import { isBuildingId, liveStructure } from './structures.js';

/** Metres from (x, z) to the footprint of building `b` (0 on or inside it). */
export function hqGap(b, x, z) {
  return baseDistance(b, x, z);
}

/** A permanent soot mark {x, z, r} (picture only; never removed) and its 'soot' event. */
export function addSoot(match, x, z, r) {
  match.soot.push({ x, z, r });
  match.events.push({ type: 'soot', x, z, r });
}

/** A live tank or a live (not ruined) building (structures.js); else null. */
export function targetOf(match, id) {
  if (isBuildingId(id)) return liveStructure(match, id);
  for (const t of match.tanks) if (t.id === id) return t.hp > 0 && !(t.exit && !t.exit.arrived) ? t : null; // not while it drives out of the bay
  return null;
}
