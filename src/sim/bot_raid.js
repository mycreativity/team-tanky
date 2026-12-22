// Where a strike of the computer hurts an enemy base most (issue #237): what makes its power. Pure, no randomness. Only from what its side sees: buildings it
// has seen (`seen`) and their power as it was when last in sight (`told`: the page shows it). (The cables went with #294.)
//   plantGoal   the enemy Plant to strike first, when its fall switches something off: more buildings get power than the HQ alone can feed; with
//               `pays` (issue #366) also one that only makes money (RULES.structure.plant.income)

import { isSource } from './power.js';
import { RULES } from './rules.js';
import { footprintSeen } from './structures.js';

/** Keeps in `told` (building id -> whether it had power; a Plant: whether it fed anything) what `side` sees now of the enemy's buildings. */
export function lookAtPower(match, side, told) {
  for (const s of match.structures) if (s.side !== side && !s.ruin && s.seen[side] && footprintSeen(match, side, s)) told.set(s.id, s.kind === 'plant' ? s.feeds > 0 : s.powered);
}

/** The enemy Plant (the first built) a strike of `side` takes first, or null (see the header). */
export function plantGoal(match, side, told, pays = false) {
  const earns = pays && RULES.structure.plant.income > 0;
  const on = (s) => earns || (told.get(s.id) ?? true); // shown by the fall of its HQ, never in sight: as far as it knows it works
  let plant = null, hq = false, fed = 0;
  for (const s of match.structures) {
    if (s.side === side || s.ruin || !s.seen[side]) continue;
    if (s.kind === 'plant') { if (on(s)) plant ??= s; } else if (s.kind === 'hq') hq = s.built >= 1;
    else if (!isSource(s.kind) && on(s)) fed++;
  }
  return plant && (earns || fed * RULES.power.use > (hq ? RULES.power.hq : 0)) ? plant : null;
}
