// The duel result. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js) in mode 'duel' only: a sandbox match never ends. No randomness.
//
// match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every step (after
// combat and money, with match.time already advanced), the duel win rules in order:
//   1. a side no longer standing (structures.js standing) loses: the other side wins, reason 'base' (the key from before story 11:
//      the game log and the insights count old and new alike). Standing is: a vital structure (the HQ, the Workshop) that is no
//      ruin, a rising one too; turrets never count. Until its first HQ is finished a side whose
//      last Mule dies is out too, whatever rises: nothing can finish that HQ or make a Mule.
//      Both sides down in the same step: a draw, {winner: null, reason: 'draw'}. This comes before the clock, so the last
//      building dying in the step the clock runs out still wins;
//   2. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps), reason 'damage': a side that never built an HQ loses to one that did; else the side whose vital buildings took
//      more damage over the whole match loses (owner: "wie het meest schade heeft gedaan, wint"; damageTaken: a running
//      total, so a rebuilt HQ wipes nothing out); equal damage: {winner: null, reason: 'damage'} (a draw on
//      the clock; 'draw' is only the wipe of rule 1, so the page tells the two apart by the reason).
// A side with no tanks and no money is not out: its buildings are the life.
// When the result is set, the event {type: 'ended', winner, reason} is added once, and
// stepMatch does nothing more (match.js): the clock, the tanks, the shells in flight stay as
// they were, matchBusy (combat.js) is false, and orderMove and orderAttack refuse with the
// reason 'ended'.
// The result comes after combat in the same step, so the deciding step can still fire: its
// events may read 'shot', 'destroyed', 'ended', and a shell fired in it (or earlier and not
// yet landed) stays in match.shells, frozen half way, for good. The contract for the view and
// the snapshot: once match.result is set, match.shells is ignored (no shell is drawn or sent).

import { RULES } from './rules.js';
import { everHq, standing } from './structures.js';

const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime
const DAMAGE_SLACK = 1e-6; // hp; float sums of the hits

/** Hit points the vital buildings of `side` lost over the whole match (structures.js damageStructure). */
export const damageTaken = (match, side) => match.vitalDamage[side];

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const up0 = standing(match, 0), up1 = standing(match, 1);
  if (!up0 && !up1) return { winner: null, reason: 'draw' };
  if (!up0 || !up1) return { winner: up0 ? 0 : 1, reason: 'base' };
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  const built0 = everHq(match, 0), built1 = everHq(match, 1);
  if (built0 !== built1) return { winner: built0 ? 0 : 1, reason: 'damage' };
  const d0 = damageTaken(match, 0), d1 = damageTaken(match, 1);
  return { winner: Math.abs(d0 - d1) <= DAMAGE_SLACK ? null : d0 < d1 ? 0 : 1, reason: 'damage' };
}

/** Sets match.result and adds the 'ended' event when the duel is decided (see the header). */
export function stepResult(match) {
  if (match.result) return;
  const r = duelResult(match);
  if (!r) return;
  match.result = r;
  match.events.push({ type: 'ended', winner: r.winner, reason: r.reason });
}
