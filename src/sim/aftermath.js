// The seconds after the result (issue #355), for the eye only: the battle does not freeze in the step that decides it. Units drive and fire on under the orders
// they have, shells in the air land, and a loser whose HQ still stands (decided on the clock, or he left) loses it now, so every decided match ends with a fall.
// Pure JavaScript, part of the sim: the sandbox and the server step it in place of stepMatch once match.result is set, for AFTERMATH.seconds.
//
// Nothing of it counts:
//   - the result stands, and no order is taken (every order refuses with 'ended');
//   - the statistics and the damage taken are put aside while a step runs (match.stats is null then: every count in the sim allows that) and the money stands still;
//   - an HQ that stands once the match is decided takes no damage any more (structures.js damageStructure), only the loser's goes, by fellLoser;
//   - what is news to a player and no picture (a rank, a unit or building finished, an order given up) is not told, and every event that is carries `after: true`:
//     drawn and heard, but no line in the battle log, no alert and no cue.
// match.time runs on (shells fly by it), so what is stored of a match is read at the decision, before the first of these steps (server/lobby.js, journey/manager.js).

import { stepField } from './match.js';
import { hqOf, ruinStructure } from './structures.js';

/** `seconds` the battle plays on; `fall`: seconds after the result that the HQ of a loser who still has one goes. */
export const AFTERMATH = Object.freeze({ seconds: 8, fall: 0.5 });

const UNTOLD = new Set(['rank', 'built', 'queued', 'placed', 'finished', 'upgrading', 'upgraded', 'halted', 'ended']);
const NEAR = 1e-6; // seconds: the float sum of the steps

/** The loser's HQ, when it still stands: it falls as any other, by nobody. A draw has no loser. */
function fellLoser(match) {
  const { winner } = match.result, hq = winner === null ? null : hqOf(match, 1 - winner);
  if (hq) ruinStructure(match, hq, null);
}

/** Seconds since the result as far as the aftermath has run; 0 before its first step. */
const since = (match) => (match.aftermath ? match.time - match.aftermath.from : 0);

/** Whether the battle still plays on after its result: the page keeps drawing and the server keeps sending. */
export const aftermathBusy = (match) => !!match.result && since(match) < AFTERMATH.seconds - NEAR;

/** `events` without what happened after the result: what the battle log, the alerts and the cues are told. The same list when there is nothing to leave out. */
export const told = (events) => (events.some((e) => e.after) ? events.filter((e) => !e.after) : events);

/** The match time to show: it stands still at the result. */
export const shownTime = (match) => match.aftermath?.from ?? match.time;

/** One step of SIM_DT after the result (see the header). Nothing before a result, nor once the seconds are over. */
export function stepAftermath(match) {
  if (!aftermathBusy(match)) return;
  match.aftermath ??= { from: match.time, felled: false };
  const { stats, vitalDamage } = match, from = match.events.length;
  match.stats = null; match.vitalDamage = [0, 0];
  try {
    if (!match.aftermath.felled && since(match) >= AFTERMATH.fall - NEAR) { match.aftermath.felled = true; fellLoser(match); }
    stepField(match);
  } finally {
    match.stats = stats; match.vitalDamage = vitalDamage;
  }
  let k = from;
  for (let i = from; i < match.events.length; i++) { const e = match.events[i]; if (!UNTOLD.has(e.type)) { e.after = true; match.events[k++] = e; } }
  match.events.length = k;
}
