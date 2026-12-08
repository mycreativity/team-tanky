// The duel result. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js) in mode 'duel' only: a sandbox match never ends. No randomness.
//
// match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every step (after
// combat and money, with match.time already advanced), the duel win rules in order:
//   1. a side no longer standing (structures.js standing, story 11: its HQ at 0 hp, match.hqs, src/sim/hq.js, AND every
//      vital structure, the Workshop, a ruin; a rising one still stands; turrets never count) loses: the other side wins,
//      reason 'base' (the key from before story 11: the game log and the insights count old and new alike). Both sides
//      down in the same step: a draw, {winner: null, reason: 'draw'}. This comes before the clock, so the last building
//      dying in the step the clock runs out still wins. An HQ at 0 with a Workshop up goes on (hq.js says what is left);
//   2. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps): the side whose HQ has less hp left loses, reason 'damage'; equal hp (both at 0 too): a draw.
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
import { standing } from './structures.js';

const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const up0 = standing(match, 0), up1 = standing(match, 1);
  if (!up0 && !up1) return { winner: null, reason: 'draw' };
  if (!up0 || !up1) return { winner: up0 ? 0 : 1, reason: 'base' };
  const [h0, h1] = match.hqs.map((h) => h.hp);
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  if (h0 !== h1) return { winner: h0 > h1 ? 0 : 1, reason: 'damage' };
  return { winner: null, reason: 'draw' };
}

/** Sets match.result and adds the 'ended' event when the duel is decided (see the header). */
export function stepResult(match) {
  if (match.result) return;
  const r = duelResult(match);
  if (!r) return;
  match.result = r;
  match.events.push({ type: 'ended', winner: r.winner, reason: r.reason });
}
