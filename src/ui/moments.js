// The match's moments (task 08), pure so the rules of which text shows when have Node tests
// (tests/moments.test.js); the DOM is src/ui/match_hud.js.
//   - The opening: while the match clock is under OPENING_S seconds and there is no result, a
//     banner names your side by its colour and base ("Green · west bay") over the goal.
//     Driven by match time, not by events: a reconnect in the middle of a match comes in with
//     a later time and sees no banner; a rematch (the clock back at 0, also while the server
//     holds the new match for pages moving to another island) opens again; the sandbox, the
//     online match and the computer opponent's match all take the same path.
//   - Turns of the match: one line under the clock when a point's owner becomes you or the
//     enemy (the big point, the Podium: 'held' / 'lost'; a small one: 'point' / 'pointLost'),
//     when a side comes to hold 2 of the 3 points and its score meter starts ('two' /
//     'twoEnemy'; src/sim/score.js scoringSide, read from the bars, so a reconnect needs no
//     event), or when the clock passes one minute left ('lastMinute'). One slot: a newer line
//     replaces the older, and of the changes in one frame only the last counts (2 points over
//     a point taken, the last minute over both); `seq` counts the lines so the view restarts its
//     fade. The first frame of a match, after a reconnect, a new match (the clock went back) or
//     a side switch (the sandbox) only takes note of where things stand, so nothing is
//     announced that happened before. The result clears the line. The sounds for these turns
//     are task 05's cues (src/audio/cues.js), fired from the events and the clock already.
//   - endStats: the end card's table rows from the match statistics (src/sim/stats.js).
// TEXTS holds every string, from art/BRAND.md's string table where it has them ("· west bay", the
// Podium lines); the rest is plain. The factions are paused (task 16): a side is its colour
// (src/ui/sides.js) and its base. Player text calls them "points", the big
// one the Podium. Task 11 swaps them here.
// The computer opponent is never named.

import { RULES } from '../sim/rules.js';
import { scoringSide } from '../sim/score.js';

export const OPENING_S = 3; // seconds of match time the opening banner shows
const LAST_MINUTE = 60; // seconds left
const NEW_MATCH_BACK = 1; // seconds the clock must go back to count as a new match (not interpolation jitter)

export const TEXTS = {
  opening: [
    { team: 'Green', place: 'west bay' }, // side 0: the bay base, green / dark blue
    { team: 'Red', place: 'east massif' }, // side 1: the massif base, red / brown
  ],
  goal: 'Knock them out, or hold 2 of the 3 points.',
  goalOne: 'Knock them out, or hold the Podium.', // a level with a single point
  lines: {
    held: 'You hold the Podium! The crowd goes wild.',
    lost: 'The Podium changes hands!',
    point: 'You took a point',
    pointLost: 'The enemy took a point',
    two: 'You hold 2 points: your score runs',
    twoEnemy: 'The enemy holds 2 points: their score runs',
    lastMinute: 'One minute left',
  },
  stats: { you: 'You', enemy: 'Enemy', score: 'Score', destroyed: 'Tanks destroyed', bought: 'Tanks bought', hitRate: 'Hit rate', points: 'Time on points' },
};

const isSide = (s) => s === 0 || s === 1;
const NO_BARS = [];

/** The banner's two lines for `side` on a level with `points` capture points: {name, goal}, or null without a side. */
export function openingText(side, points = 3) {
  if (!isSide(side)) return null;
  const o = TEXTS.opening[side];
  return { name: `${o.team} · ${o.place}`, goal: points === 1 ? TEXTS.goalOne : TEXTS.goal };
}

const MAX_POINTS = 3;

/** The moments model: update(t, capture, side, result) once per frame -> {banner, line, seq} (the same object). */
export function createMoments() {
  const out = { banner: false, line: null, seq: 0 };
  let primed = false, prevT = 0, prevSide = null, prevScoring = null, prevLeft = 0;
  const prevOwner = new Int8Array(MAX_POINTS); // per point: -1 nobody, else the side
  return {
    /** The last state {banner, line, seq}. */
    get state() { return out; },
    /** `t` match time in seconds, `capture` [{owner}] one per point, `side` 0 | 1 | null, `result` null | {winner, reason}. */
    update(t, capture, side, result) {
      const time = Number.isFinite(t) ? t : 0;
      const bars = Array.isArray(capture) ? capture : NO_BARS;
      const n = Math.min(bars.length, MAX_POINTS);
      const scoring = n >= 3 ? scoringSide(bars) : null;
      const left = RULES.matchTime - time;
      out.banner = !result && isSide(side) && time < OPENING_S;
      if (result || !isSide(side)) {
        out.line = null;
        primed = false;
      } else if (!primed || time < prevT - NEW_MATCH_BACK || side !== prevSide) {
        out.line = null;
        primed = true;
      } else {
        let line = null;
        for (let i = 0; i < n; i++) {
          const o = isSide(bars[i].owner) ? bars[i].owner : -1;
          if (o !== prevOwner[i] && o >= 0) line = i === 0 ? (o === side ? 'held' : 'lost') : (o === side ? 'point' : 'pointLost');
        }
        if (scoring !== prevScoring && scoring !== null) line = scoring === side ? 'two' : 'twoEnemy';
        if (prevLeft > LAST_MINUTE && left <= LAST_MINUTE) line = 'lastMinute';
        if (line !== null) { out.line = line; out.seq++; }
      }
      for (let i = 0; i < MAX_POINTS; i++) prevOwner[i] = i < n && isSide(bars[i].owner) ? bars[i].owner : -1;
      prevT = time; prevSide = side; prevScoring = scoring; prevLeft = left;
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

/**
 * The end card's rows [{label, you, enemy}] from `stats` ([side 0, side 1]) seen by `side`, with
 * the score meters first when `score` ([side 0, side 1] seconds) is given (a level with three
 * points); null without stats.
 */
export function endStats(stats, side, score = null) {
  if (!Array.isArray(stats) || !stats[0] || !stats[1]) return null;
  const me = side === 1 ? 1 : 0;
  const you = stats[me], enemy = stats[1 - me];
  const L = TEXTS.stats;
  const rows = [
    { label: L.destroyed, you: String(you.destroyed), enemy: String(enemy.destroyed) },
    ...(Number.isFinite(you.bought) ? [{ label: L.bought, you: String(you.bought), enemy: String(enemy.bought ?? 0) }] : []), // task 17; not from an older server
    { label: L.hitRate, you: rate(you), enemy: rate(enemy) },
    { label: L.points, you: minSec(you.points), enemy: minSec(enemy.points) },
  ];
  if (Array.isArray(score)) rows.unshift({ label: L.score, you: String(Math.floor(score[me] + 1e-6)), enemy: String(Math.floor(score[1 - me] + 1e-6)) });
  return rows;
}
