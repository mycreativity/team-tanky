// The duel result. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js) in mode 'duel' only: a sandbox match never ends. No randomness.
//
// match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every step (after
// combat and money, with match.time already advanced), the duel win rules in order:
//   1. a side without live tanks and with too little money for a light tank (RULES.cost,
//      src/sim/money.js) is out: the other wins, reason 'eliminated'. As long as it can buy
//      one, play goes on (the money only grows, so a side that can buy one is never out
//      until it buys). Both sides out in the same step (shells outlive their shooters, so
//      both can die at once): a draw, {winner: null, reason: 'draw'};
//   2. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps): the side with the most total hp over its live tanks wins, reason 'health';
//   3. otherwise a draw, {winner: null, reason: 'draw'}.
// When the result is set, the event {type: 'ended', winner, reason} is added once, and
// stepMatch does nothing more (match.js): the clock, the tanks, the shells in flight stay as
// they were, matchBusy (combat.js) is false, and orderMove and orderAttack refuse with the
// reason 'ended'.
// The result comes after combat in the same step, so the deciding step can still fire: its
// events may read 'shot', 'destroyed', 'ended', and a shell fired in it (or earlier and not
// yet landed) stays in match.shells, frozen half way, for good. The contract for the view and
// the snapshot: once match.result is set, match.shells is ignored (no shell is drawn or sent).

import { RULES } from './rules.js';
import { canAfford } from './money.js';

const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const alive = [0, 0], hp = [0, 0];
  for (const t of match.tanks) {
    if (t.hp > 0 && (t.side === 0 || t.side === 1)) { alive[t.side]++; hp[t.side] += t.hp; }
  }
  const out = [0, 1].map((s) => !alive[s] && !canAfford(match.money?.[s] ?? 0, 'light'));
  if (out[0] && out[1]) return { winner: null, reason: 'draw' };
  if (out[0] || out[1]) return { winner: out[0] ? 1 : 0, reason: 'eliminated' };
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  if (hp[0] !== hp[1]) return { winner: hp[0] > hp[1] ? 0 : 1, reason: 'health' };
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
