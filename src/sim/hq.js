// The HQs as attackable targets (the base-kill win). Pure JavaScript (no DOM, no Three.js).
//
// match.hqs = [side 0's, side 1's], each {id, side, kind: 'hq', x, z, heading, length, width, hp}:
// the footprint of the side's base building (level.baseSites), or on a level without one a box
// BASE_HQ.length x BASE_HQ.width at the side's base point facing the island centre. The ids are
// negative (-1 - side), so they never meet a tank's or wreck's id; a tank's `target` may hold one.
// Shells at an HQ always hit (no match.rng draw; combat.js fireShell) and an HQ is only shot on
// an explicit attack order or, with no enemy unit to shoot, by a tank's auto-aim (t61). At hp 0 it adds
// {type: 'destroyed', id, side, kind: 'hq', x, z, heading, by}; result.js ends the match then.
// An HQ fires back: hq_defence.js (a rocket launcher, RULES.hq.defence); `reload` is its gun's.
// Soot (addSoot): match.soot [{x, z, r}] holds one permanent mark per explosion (a tank's, r =
// RULES.soot.factor x its bodyRadius; an HQ's, r = RULES.soot.hq), each with a {type: 'soot'} event.

import { BASE_HQ, baseDistance } from '../world/level.js';
import { RULES } from './rules.js';
import { baseOf, islandCentre } from './match.js';
import { isStructureId, liveStructure } from './structures.js';

/** The id of the HQ of `side`. */
export const hqId = (side) => -1 - side;

/** True for an HQ id (tank and wreck ids are positive). */
export const isHqId = (id) => id < 0;

/** The two HQs of a level, full hit points. */
export function createHqs(level) {
  return [0, 1].map((side) => {
    const site = (level.baseSites ?? []).find((s) => s.side === side);
    const hq = { id: hqId(side), side, kind: 'hq', hp: RULES.hq.hp };
    if (site) return { ...hq, x: site.x, z: site.z, heading: site.heading, length: site.length, width: site.width };
    const base = baseOf(level, side), centre = islandCentre(level);
    return { ...hq, x: base.x, z: base.z, heading: Math.atan2(centre.z - base.z, centre.x - base.x), length: BASE_HQ.length, width: BASE_HQ.width };
  });
}

/** Metres from (x, z) to the footprint of `hq` (0 on or inside it). */
export function hqGap(hq, x, z) {
  return baseDistance(hq, x, z);
}

/** Takes `dmg` off the hp of `hq` (nothing once it is destroyed); at 0 adds the 'destroyed' event. */
export function damageHq(match, hq, dmg, by) {
  if (hq.hp <= 0) return;
  hq.hp -= dmg;
  if (hq.hp > 0) return;
  hq.hp = 0;
  match.events.push({ type: 'destroyed', id: hq.id, side: hq.side, kind: 'hq', x: hq.x, z: hq.z, heading: hq.heading, by });
  addSoot(match, hq.x, hq.z, RULES.soot.hq);
}

/** A permanent soot mark {x, z, r} (picture only; never removed, a salvaged wreck leaves it) and its 'soot' event. */
export function addSoot(match, x, z, r) {
  match.soot.push({ x, z, r });
  match.events.push({ type: 'soot', x, z, r });
}

/** A live tank, the live HQ for a negative id, or a live (not ruined) placed structure (structures.js); else null. */
export function targetOf(match, id) {
  if (isHqId(id)) {
    const hq = match.hqs?.[-1 - id];
    return hq && hq.hp > 0 ? hq : null;
  }
  if (isStructureId(id)) return liveStructure(match, id);
  for (const t of match.tanks) if (t.id === id) return t.hp > 0 && !(t.exit && !t.exit.arrived) ? t : null; // not while it drives out of the bay
  return null;
}
