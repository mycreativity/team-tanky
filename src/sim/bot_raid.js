// Where a strike of the computer hurts an enemy base most (issue #237): what makes its power. Pure, no randomness. Only from what its side sees: buildings it
// has seen (`seen`), their power as it was when last in sight (`told`: the page shows it), and pieces of cable in sight now.
//   plantGoal   the enemy Plant to strike first, when its fall switches something off: more buildings get power than the HQ alone can feed
//   weakCable   the one piece of cable that ends at a turret: cut (120 hp against its 350), the turret falls silent

import { hqGap } from './hq.js';
import { isSource, pieceSeen } from './power.js';
import { RULES } from './rules.js';
import { footprintSeen } from './structures.js';

const AT_END = 1.5; // metres from a building within which the end of a cable counts as joined to it

/** Keeps in `told` (building id -> whether it had power; a Plant: whether it fed anything) what `side` sees now of the enemy's buildings. */
export function lookAtPower(match, side, told) {
  for (const s of match.structures) if (s.side !== side && !s.ruin && s.seen[side] && footprintSeen(match, side, s)) told.set(s.id, s.kind === 'plant' ? s.feeds > 0 : s.powered);
}

/** The enemy Plant (the first built) a strike of `side` takes first, or null (see the header). */
export function plantGoal(match, side, told) {
  const on = (s) => told.get(s.id) ?? true; // shown by the fall of its HQ, never in sight: as far as it knows it works
  let plant = null, hq = false, fed = 0;
  for (const s of match.structures) {
    if (s.side === side || s.ruin || !s.seen[side]) continue;
    if (s.kind === 'plant') { if (on(s)) plant ??= s; } else if (s.kind === 'hq') hq = s.built >= 1;
    else if (!isSource(s.kind) && on(s)) fed++;
  }
  return plant && fed * RULES.power.use > (hq ? RULES.power.hq : 0) ? plant : null;
}

/** The piece of cable in sight of `side` whose cut silences the enemy turret `turret`, or null: none in sight, or more than one cable ends there. */
export function weakCable(match, side, turret) {
  let cut = null;
  for (const c of match.cables) {
    if (c.side === side) continue;
    const p = c.pieces.find((k) => k.hp > 0 && k.live && k.seen[side] && Math.min(hqGap(turret, k.x0, k.z0), hqGap(turret, k.x1, k.z1)) <= AT_END && pieceSeen(match, side, k));
    if (p && cut) return null;
    cut ??= p ?? null;
  }
  return cut;
}
