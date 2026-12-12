// #172: the range rings a selected shooter shows. Pure model (no three.js): which kinds get a max ring and which a min ring, and their radii in metres.
//   - a unit with a gun (RULES[kind].range > 0; the salvage truck has none): max = range, min = minRange, both from its centre;
//   - a turret (STRUCTURES[kind].gun) and the HQ (kind 'hq', RULES.hq.defence): the sim measures to the footprint's edge (hqGap), so the rings
//     are drawn `footprintReach` metres beyond the centre.
// min is 0 when the shooter has no minRange (no min ring is drawn).
import { RULES } from '../sim/rules.js';
import { STRUCTURES } from '../sim/structures.js';

/** Metres from a footprint's centre to its edge, as one number for a round ring (the mean half-extent). shortcut: exact only along the axes, a rounded rectangle would be exact. */
export const footprintReach = (length, width) => (length + width) / 4;

/**
 * The rings of `kind` into `out` ({max, min}, reused: no allocation); `length`/`width` only matter for a structure or the HQ.
 * Unknown kinds, salvage, and structures without a gun give {max: 0, min: 0}.
 */
export function rangeRings(kind, length = 0, width = 0, out = { max: 0, min: 0 }) {
  let rule = null, reach = 0;
  if (kind === 'hq') { rule = RULES.hq?.defence; reach = footprintReach(length, width); }
  else if (STRUCTURES[kind]) { if (STRUCTURES[kind].gun) { rule = RULES.structure?.[kind]; reach = footprintReach(length, width); } }
  else rule = RULES[kind];
  const range = rule?.range ?? 0;
  out.max = range > 0 ? range + reach : 0;
  out.min = range > 0 && rule.minRange > 0 ? rule.minRange + reach : 0;
  return out;
}
