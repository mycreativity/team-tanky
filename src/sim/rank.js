// Experience ranks (issue #169, part of #159). Every unit counts the value it destroyed (`killValue`): a unit at its price
// (RULES.cost), a placed building at its cost (RULES.structure.<kind>.cost), the HQ at RULES.artillery.hqValue (valueOf, the same
// worth the Scorpion's auto-fire weighs). The shooter of the last hit gets it all: a direct hit, a splash (a Beetle's shell, a
// Scorpion rocket), whichever shell took the last hit point (combat.js `dead` with `by`, hq.js damageHq, structures.js
// damageStructure). Only a unit of the other side is credited, alive or dying in the same step (a mutual kill counts; it raises
// no 'rank' event); a turret or the HQ launcher has no rank, a shooter dead before this step gets nothing, and an own unit killed
// by friendly splash counts for nobody. A building still being built counts at its cost x the share built (`built`).
// Rank 1 at RULES.rank.at.1 x its own price, rank 2 at at.2 x, rank 3 at at.3 x (rankFor: the thresholds reached, so their order
// does not matter). Per rank the unit's hit chance is times RULES.rank.hit and its reload times RULES.rank.reload (combat.js
// hitChance and setReload, artillery.js endVolley). The rank lives on the tank object: a repair keeps it, the wreck has none.
// A rank-up adds {type: 'rank', id, side, kind, serial, rank} (its side only: vision.js eventVisibleTo). No match.rng draw.

import { RULES } from './rules.js';

export const RANK_MAX = 3;

/** What destroying `o` is worth: a unit's price, a placed building's cost, the HQ's RULES.artillery.hqValue. */
export function valueOf(o) {
  if (o.id < 0) return RULES.artillery.hqValue;
  return RULES.structure[o.kind]?.cost ?? RULES.cost[o.kind] ?? 0;
}

/** The rank of a unit of `kind` that destroyed `value` in all: how many of the RULES.rank.at thresholds (times its price) it reached. */
export function rankFor(kind, value) {
  const price = RULES.cost[kind];
  if (!(price > 0)) return 0;
  let n = 0;
  for (let r = 1; r <= RANK_MAX; r++) if (value >= RULES.rank.at[r] * price) n++;
  return n;
}

/** The factor a unit's rank puts on its hit chance (RULES.rank.hit per rank); 1 for a turret, the HQ or rank 0. */
export const rankHit = (shooter) => RULES.rank.hit ** (shooter.rank ?? 0);
/** The factor a unit's rank puts on its reload (RULES.rank.reload per rank). */
export const rankReload = (shooter) => RULES.rank.reload ** (shooter.rank ?? 0);

/** Credits the live unit `by` (an id) with destroying `victim` (a unit, a placed building or an HQ, before or after it left the lists); raises its rank. */
export function creditKill(match, by, victim) {
  if (!(by >= 0)) return; // an HQ launcher (negative id) or no shooter
  const t = match.tanks.find((k) => k.id === by); // a unit that died in this step is still in the list (combat.js removes the dead at its end)
  if (!t || t.side === victim.side) return; // a turret (not a tank), a shooter dead before this step, a friendly kill
  t.killValue = (t.killValue ?? 0) + valueOf(victim) * Math.min(1, victim.built ?? 1); // a building still going up: its cost x the share built
  const rank = rankFor(t.kind, t.killValue);
  if (rank <= (t.rank ?? 0)) return;
  t.rank = rank;
  if (t.hp > 0) match.events.push({ type: 'rank', id: t.id, side: t.side, kind: t.kind, serial: t.serial ?? 0, rank });
}
