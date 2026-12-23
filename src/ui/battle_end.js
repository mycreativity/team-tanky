// What the page does when after the end of a battle (issue #355). The battle plays on for a few seconds (sim/aftermath.js) while the loser's HQ goes up
// (render/hq_climax.js); the card comes after the big blast, and the battlefield stays behind it until the player goes on (#454, render/result_view.js). A draw on the clock,
// a battle the server stopped, or one this player left, has no blast: the card at once. Pure: the battle's own end card (match_hud.js) and the journey's shell (screens/result/flow.js,
// trip.js) both read it.

import { BIG_AT } from '../render/hq_climax.js';

export const LATE_FALL = 0.5; // sim/aftermath.js AFTERMATH.fall (tests/battle_end.test.js keeps the two equal: the shell does not load the sim for it)
const AFTER_BIG = 2.2; // seconds the big blast has for itself: the fire has turned to smoke
const WAIT = 3.5; // seconds after the card's moment that the battlefield waits for a card that has not come (the server's result is late)
export const PLAIN = Object.freeze({ card: 300, leave: 3800 }); // no blast; `card`: the battle first takes its guard out of the history (battle_back.js), J09's entry comes after that

/**
 * Seconds from the result until an HQ starts to go up, null when none does. `result`: the match's ({winner, reason: 'base' | 'damage' | 'left' | 'draw'}) or the one
 * the server keeps ({outcome: 'win' | 'loss' | 'draw', reason: 'buildings' | 'time' | 'left' | 'server'}).
 */
export function fallAfter(result) {
  if (!result) return null;
  if (result.outcome === 'loss' && result.reason === 'left') return null; // this player left: the server tells this page no more of the battle
  if (result.reason === 'base' || result.reason === 'buildings' || result.reason === 'draw') return 0; // shot down, one or both
  const decided = result.winner === 0 || result.winner === 1 || result.outcome === 'win' || result.outcome === 'loss';
  return decided && result.reason !== 'server' ? LATE_FALL : null; // on the clock, or the other one left
}

/** Milliseconds after the result: {card: J09 (or the battle's own end card) comes, leave: the battle goes from the screen when no J09 has come}. */
export function endTimes(result) {
  const fall = fallAfter(result);
  if (fall === null) return PLAIN;
  const card = Math.round(1000 * (fall + BIG_AT + AFTER_BIG));
  return { card, leave: card + 1000 * WAIT };
}
