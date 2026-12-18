// #172: the range rings a selected shooter shows. Pure model (no three.js): which kinds get a max ring and which a min ring, and their radii in metres.
//   - a unit with a gun (RULES[kind].range > 0; the salvage truck has none): max = range, min = minRange, both from its centre;
//   - the Mantis (KINDS antiAir, #246): max = the circle it guards (RULES.airdefence.radius);
//   - the Bat (KINDS jammer, #264): max = how far from it a blackout may be set off (RULES.jammer.reach);
//   - a turret (STRUCTURES[kind].gun) and the HQ (kind 'hq', RULES.hq.defence): the sim measures to the footprint (hqGap = baseDistance), so the
//     rings are the footprint's outline offset by the radius (mark_shapes.js roundedRectLoop).
// The rings show the flat-ground range; standing higher adds range in the sim (rangeOver).
// min is 0 when the shooter has no minRange (no min ring is drawn).
import { RULES } from '../sim/rules.js';
import { STRUCTURES } from '../sim/structures.js';
import { KINDS } from '../sim/kinds.js';

/**
 * The rings of `kind` into `out` ({max, min, foot}, reused: no allocation). Radii are the sim's range and minRange in metres;
 * `foot` is true for a turret or the HQ, whose rings are the footprint's outline offset by that radius (the sim's baseDistance),
 * false for a unit (a circle round its centre). Unknown kinds, salvage and structures without a gun give 0 and 0.
 */
export function rangeRings(kind, out = { max: 0, min: 0, foot: false }) {
  let rule = null;
  out.foot = false;
  if (kind === 'hq') { rule = RULES.hq?.defence; out.foot = true; }
  else if (STRUCTURES[kind]) { if (STRUCTURES[kind].gun) { rule = RULES.structure?.[kind]; out.foot = true; } }
  else rule = RULES[kind];
  const range = (rule && KINDS[kind]?.antiAir ? rule.radius : rule && KINDS[kind]?.jammer ? rule.reach : rule?.range) ?? 0; // the Mantis (#246): the circle it guards against shells
  out.max = range > 0 ? range : 0;
  out.min = range > 0 && rule.minRange > 0 ? rule.minRange : 0;
  return out;
}
