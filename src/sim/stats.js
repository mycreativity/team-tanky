// The match statistics: per side, tanks destroyed, tanks lost, shots fired, hits, seconds on
// the capture points, and tanks bought. Pure JavaScript (no DOM, no Three.js), part of the match's step
// (src/sim/match.js), so the server, the sandbox and the tests count alike. No randomness.
//
// match.stats = [side 0, side 1], each {destroyed, lost, shots, hits, points, bought}.
// `bought` is counted by orderBuy itself (match.js): a buy can come between two steps, before
// the `from` of the next step's events. tallyStep runs
// at the end of every step over the events that step added (from index `from` of
// match.events), so it reads exactly what the page is told:
//   - 'shot': one shot for the shooter's side;
//   - 'hit': one hit for the side opposite the struck tank's (fire is only ever aimed at an
//     enemy). A shell that was a hit at launch but strikes a wreck (its target destroyed by an
//     earlier shell, damage 0) still counts: it was an accurate shot. Each hit is a shell
//     fired earlier by the same side, so hits never exceed shots;
//   - 'destroyed': one lost for the victim's side and one destroyed for the other. Counted from
//     the victim only (the shooter may be gone), so one side's destroyed always equals the
//     other's lost;
//   - points: SIM_DT seconds, once per step for each side that owns at least one point after the
//     step (capture.js owner, not the bar's lean), so a side's time never exceeds the match
//     length however many points it holds; the score meters (score.js) say how long it held two.
// Once match.result is set stepMatch does nothing, so the statistics freeze with the result.

import { SIM_DT } from './drive.js';

/** Zero statistics for both sides. */
export function createStats() {
  return [0, 1].map(() => ({ destroyed: 0, lost: 0, shots: 0, hits: 0, points: 0, bought: 0 }));
}

/** The side of tank `id`, live or wreck; null when unknown. */
function sideOf(match, id) {
  for (const t of match.tanks) if (t.id === id) return t.side;
  for (const w of match.wrecks) if (w.id === id) return w.side;
  return null;
}

const isSide = (s) => s === 0 || s === 1;

/** Counts the events match.events[from..] of this step and the point owners after it (see the header). */
export function tallyStep(match, from) {
  const stats = match.stats;
  if (!stats) return;
  const events = match.events;
  for (let i = from; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'shot') {
      const s = sideOf(match, e.id);
      if (isSide(s)) stats[s].shots++;
    } else if (e.type === 'hit') {
      const s = sideOf(match, e.id);
      if (isSide(s)) stats[1 - s].hits++;
    } else if (e.type === 'destroyed' && isSide(e.side)) {
      stats[e.side].lost++;
      stats[1 - e.side].destroyed++;
    }
  }
  const bars = match.capture ?? [];
  let has0 = false, has1 = false;
  for (let i = 0; i < bars.length; i++) { if (bars[i].owner === 0) has0 = true; else if (bars[i].owner === 1) has1 = true; }
  if (has0) stats[0].points += SIM_DT;
  if (has1) stats[1].points += SIM_DT;
}
