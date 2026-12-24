// The match statistics: per side, tanks destroyed, tanks lost, shots fired, hits, and tanks
// bought. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js), so the server, the sandbox and the tests count alike. No randomness.
//
// match.stats = [side 0, side 1], each {destroyed, lost, shots, hits, bought, spent, buildSpent, boughtBy, lostBy} (the last two per kind),
// plus builtBy (placed buildings per structure kind, counted by addStructure), structuresLost and structuresDestroyed (the Plant and the turrets only:
// destroyed and lost count units, and a hall is a part of its HQ, issue #385), turretKills (story 05: units destroyed by the side's turrets), extensionAt (issue #295: match seconds when the side's first HQ extension finished,
// null if never; from the 'finished' events), hqLostAt (story 11: match seconds when the
// side's HQ fell, null if never), volleys (story 01: Scorpion volleys started, artillery.js)
// and artyDamage (the damage its rockets' blasts did to units and buildings, combat.js land()).
// `bought` is counted by orderBuy itself (match.js): a buy can come between two steps, before
// the `from` of the next step's events. tallyStep runs
// at the end of every step over the events that step added (from index `from` of
// match.events), so it reads exactly what the page is told:
//   - 'shot': one shot for the shooter's side;
//   - 'hit': one hit for the side opposite the struck tank's (fire is only ever aimed at an
//     enemy). A shell that was a hit at launch but strikes where its target died (destroyed by an
//     earlier shell, damage 0) still counts: it was an accurate shot (the side of a destroyed unit is kept from its 'destroyed' event). Each hit is a shell
//     fired earlier by the same side, so hits never exceed shots;
//   - 'destroyed' of kind 'hq' is not a tank and no count of structuresLost: it only sets hqLostAt (the first one lost); a hall's, that goes up after it, counts nowhere;
//   - 'destroyed': one lost for the victim's side and one destroyed for the other. Counted from
//     the victim only (the shooter may be gone), so one side's destroyed always equals the
//     other's lost;
// `damageDone` (#269) is the health the side really took off enemy units and buildings: no more than was left, nothing for hits on
// its own units, nothing for a hall whose HQ is gone. combat.js and laser.js count it where the health goes down (countDamage), as a 'hit' event does not say how much was left.
// It is the score that decides on the clock (issue #356, result.js scoreOf); both sides are told both totals all through the match (protocol.js `score`),
// hits in the fog too (the owner, 23 December 2026): that something was hit and how much it lost, never what or where. A side that has one shot in the air (a Viper's missile at a radar contact, combat.js landAtPlace)
// knows by that which shot it was, and may guess the armour from the number.
// Once match.result is set stepMatch does nothing, so the statistics freeze with the result; the seconds the battle plays on (aftermath.js) count for nothing.

import { UNIT_KINDS } from './kinds.js';
import { chargeStrike } from './airstrike.js'; // the Vulture's meter (issue #437); it imports from here through combat.js: safe, only used inside functions
import { STRUCTURES, isBuildingId, isExtension } from './structures.js';

const perKind = () => Object.fromEntries(UNIT_KINDS.map((k) => [k, 0]));

/** Zero statistics for both sides. */
export function createStats() {
  return [0, 1].map(() => ({ destroyed: 0, lost: 0, shots: 0, hits: 0, bought: 0, spent: 0, buildSpent: 0, boughtBy: perKind(), lostBy: perKind(), builtBy: {}, structuresLost: 0, structuresDestroyed: 0, turretKills: 0, extensionAt: null, hqLostAt: null, volleys: 0, artyDamage: 0, damageDone: 0, stopped: 0 }));
}

/** `side` is about to take `amount` off the health of `victim` (a unit or a building). */
export function countDamage(match, side, victim, amount) {
  if (isExtension(victim.kind)) return; // a hall is hit as its HQ; one that outlives it (the same step) has only a share as hp
  chargeStrike(match, side, victim, amount);
  if (!match.stats?.[side] || victim.side === side) return;
  match.stats[side].damageDone = (match.stats[side].damageDone ?? 0) + Math.max(0, Math.min(amount, victim.hp));
}

const goneSides = new WeakMap(); // match -> Map(id -> side) of the units destroyed so far (no wreck keeps their side since #294)

/** The side of tank `id`, live or destroyed; null when unknown. */
function sideOf(match, id) {
  for (const t of match.tanks) if (t.id === id) return t.side;
  const gone = goneSides.get(match)?.get(id);
  if (gone !== undefined) return gone;
  for (const s of match.structures ?? []) if (s.id === id) return s.side;
  return null;
}

const isSide = (s) => s === 0 || s === 1;

/** Counts the events match.events[from..] of this step (see the header). */
export function tallyStep(match, from) {
  const stats = match.stats;
  if (!stats) return;
  const events = match.events;
  for (let i = from; i < events.length; i++) { // the units destroyed in this step first: a hit in the same step names one
    const e = events[i];
    if (e.type !== 'destroyed' || isBuildingId(e.id) || !isSide(e.side)) continue;
    if (!goneSides.has(match)) goneSides.set(match, new Map());
    goneSides.get(match).set(e.id, e.side);
  }
  for (let i = from; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'shot') {
      if (e.aa) continue; // a Mantis rocket (issue #246) is no shot at a target: `stopped` counts what it destroyed
      const s = sideOf(match, e.id);
      if (isSide(s)) stats[s].shots++;
    } else if (e.type === 'hit' && !e.splash && !e.beam) { // a splash hit is no shell's own target; a beam counts itself (laser.js)
      const s = sideOf(match, e.id);
      if (isSide(s)) stats[1 - s].hits++;
    } else if (e.type === 'finished' && STRUCTURES[e.kind]?.extension && isSide(e.side)) {
      stats[e.side].extensionAt ??= Math.round(match.time * 10) / 10;
    } else if (e.type === 'destroyed' && e.kind === 'hq' && isSide(e.side)) {
      stats[e.side].hqLostAt ??= Math.round(match.time * 10) / 10;
    } else if (e.type === 'destroyed' && isBuildingId(e.id) && isSide(e.side)) {
      if (isExtension(e.kind)) continue; // a part of its HQ
      stats[e.side].structuresLost++;
      stats[1 - e.side].structuresDestroyed++;
    } else if (e.type === 'destroyed' && isSide(e.side)) {
      stats[e.side].lost++;
      if (e.kind in stats[e.side].lostBy) stats[e.side].lostBy[e.kind]++;
      stats[1 - e.side].destroyed++;
      if (isBuildingId(e.by) && STRUCTURES[match.structures?.find((k) => k.id === e.by)?.kind]?.gun) stats[1 - e.side].turretKills++; // story 05: a unit a turret destroyed
    }
  }
}
