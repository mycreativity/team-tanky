// The match's moments (task 08), pure so the rules of which text shows when have Node tests
// (tests/moments.test.js); the DOM is src/ui/match_hud.js.
//   - The opening: while the match clock is under OPENING_S seconds and there is no result, a
//     banner names your team and side of the island ("Bluejackets · west bay") over the goal.
//     Driven by match time, not by events: a reconnect in the middle of a match comes in with
//     a later time and sees no banner; a rematch (the clock back at 0, also while the server
//     holds the new match for pages moving to another island) opens again; the sandbox, the
//     online match and the computer opponent's match all take the same path.
//   - Turns of the match: one line under the clock when the plateau's owner becomes you
//     ('held') or the enemy ('lost'), or the clock passes one minute left ('lastMinute'). One
//     slot: a newer line replaces the older; `seq` counts the lines so the view restarts its
//     fade. The first frame of a match, after a reconnect, a new match (the clock went back) or
//     a side switch (the sandbox) only takes note of where things stand, so nothing is
//     announced that happened before. The result clears the line. The sounds for these turns
//     are task 05's cues (src/audio/cues.js), fired from the events and the clock already.
//   - endStats: the end card's table rows from the match statistics (src/sim/stats.js).
// TEXTS holds every string, from art/BRAND.md's string table where it has them (team names,
// "· west bay", the goal, the plateau lines); the rest is plain. Task 11 swaps them here.
// The computer opponent is never named.

import { RULES } from '../sim/rules.js';

export const OPENING_S = 3; // seconds of match time the opening banner shows
const LAST_MINUTE = 60; // seconds left
const NEW_MATCH_BACK = 1; // seconds the clock must go back to count as a new match (not interpolation jitter)

export const TEXTS = {
  opening: [
    { team: 'Bluejackets', place: 'west bay' }, // side 0: the bay base, blue
    { team: 'Brood', place: 'east massif' }, // side 1: the massif base; the rust tanks stand in for the Brood (BRAND.md)
  ],
  goal: 'Knock them out, or hold the Podium.',
  lines: {
    held: 'You hold the Podium! The crowd goes wild.',
    lost: 'The Podium changes hands!',
    lastMinute: 'One minute left',
  },
  stats: { you: 'You', enemy: 'Enemy', destroyed: 'Tanks destroyed', hitRate: 'Hit rate', plateau: 'Time on the plateau' },
};

const isSide = (s) => s === 0 || s === 1;

/** The banner's two lines for `side`: {name, goal}, or null without a side. */
export function openingText(side) {
  if (!isSide(side)) return null;
  const o = TEXTS.opening[side];
  return { name: `${o.team} · ${o.place}`, goal: TEXTS.goal };
}

/** The moments model: update(t, capture, side, result) once per frame -> {banner, line, seq} (the same object). */
export function createMoments() {
  const out = { banner: false, line: null, seq: 0 };
  let primed = false, prevT = 0, prevSide = null, prevHolder = null, prevLeft = 0;
  return {
    /** The last state {banner, line, seq}. */
    get state() { return out; },
    /** `t` match time in seconds, `capture` {owner}, `side` 0 | 1 | null, `result` null | {winner, reason}. */
    update(t, capture, side, result) {
      const time = Number.isFinite(t) ? t : 0;
      const owner = capture?.owner;
      const holder = isSide(owner) && isSide(side) ? (owner === side ? 'you' : 'enemy') : null;
      const left = RULES.matchTime - time;
      out.banner = !result && isSide(side) && time < OPENING_S;
      if (result || !isSide(side)) {
        out.line = null;
        primed = false;
      } else if (!primed || time < prevT - NEW_MATCH_BACK || side !== prevSide) {
        out.line = null;
        primed = true;
      } else {
        if (holder !== prevHolder && holder !== null) { out.line = holder === 'you' ? 'held' : 'lost'; out.seq++; }
        if (prevLeft > LAST_MINUTE && left <= LAST_MINUTE) { out.line = 'lastMinute'; out.seq++; }
      }
      prevT = time; prevSide = side; prevHolder = holder; prevLeft = left;
      return out;
    },
  };
}

/** Whole seconds as "m:ss". */
function minSec(seconds) {
  const s = Math.max(0, Math.round(Number.isFinite(seconds) ? seconds : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const rate = (s) => (s.shots > 0 ? `${Math.round((100 * s.hits) / s.shots)}%` : '–');

/** The end card's rows [{label, you, enemy}] from `stats` ([side 0, side 1]) seen by `side`; null without stats. */
export function endStats(stats, side) {
  if (!Array.isArray(stats) || !stats[0] || !stats[1]) return null;
  const you = stats[side === 1 ? 1 : 0], enemy = stats[side === 1 ? 0 : 1];
  const L = TEXTS.stats;
  return [
    { label: L.destroyed, you: String(you.destroyed), enemy: String(enemy.destroyed) },
    { label: L.hitRate, you: rate(you), enemy: rate(enemy) },
    { label: L.plateau, you: minSec(you.plateau), enemy: minSec(enemy.plateau) },
  ];
}
