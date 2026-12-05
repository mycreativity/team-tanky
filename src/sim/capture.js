// The capture points, the match clock and the duel result. Pure JavaScript (no DOM, no
// Three.js), part of the match's step (src/sim/match.js) in mode 'duel' only: a sandbox match
// never fills a bar and never ends (the bars stay {owner: null, progress: 0} and
// match.result null). No randomness.
//
// The points: match.points = capturePoints(level) = level.points (src/world/level.js): the
// big point (the level's site of kind 'capture', r 12.5) and, when the level has
// capture_points.json, the two small points (r 8) north and south of it, in the order big,
// north, south. A level without the file has the big point alone (the single-point rule
// below); one without a capture site has none (no bar; health decides at the clock).
// A tank stands in a point's ring when it is live (hp > 0) and its centre lies within r of
// the point (distance <= r, on the ground plane). Wrecks never count: they are not live tanks
// (combat.js moves them to match.wrecks; a tank with hp <= 0 still in match.tanks does not
// count either).
//
// The bars: match.capture = one {owner: 0 | 1 | null, progress} per point, in the same order,
// progress in -1..1, +1 fully side 0 and -1 fully side 1. Each bar on its own, each step:
//   - only one side's tanks in the ring: progress moves towards that side's end by
//     SIM_DT / the point's capture time (RULES.captureTime 15 s for the big point,
//     captureTimeSmall 10 s for a small one; so an empty bar fills in that time, and a full
//     bar of the other side takes it to empty and as long again to fill);
//   - both sides in the ring, or nobody: progress stands still (an abandoned bar does not
//     drain back; builder's choice);
//   - progress moves continuously, so the bar must cross 0 before it fills for the other side.
//     Floating sums of the step share do not land exactly on 0 or the ends, so a progress
//     within SNAP of 0 or of an end is set to it.
// The owner: it becomes a side when progress reaches that side's end (event {type:
// 'captured', side, point}, `point` the index in match.points), stays that side while
// progress is on its side of 0, and becomes null when progress reaches 0 or crosses it
// (event {type: 'lost', side, point}, the side that lost it).
// Draining part way and filling up again without reaching 0 keeps the owner, with no event.
//
// The score meters (src/sim/score.js) run after the bars: a side owning 2 of the 3 points
// gains a second a second, up to RULES.scoreTarget.
//
// The result: match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every
// step (after combat, the bars and the meters, with match.time already advanced), the duel
// win rules in order:
//   1. a side without live tanks and with too little money for a light tank (RULES.cost,
//      src/sim/money.js) is out: the other wins, reason 'eliminated'. As long as it can buy
//      one, play goes on (task 17; the money only grows, so a side that can buy one is never
//      out until it buys). Both sides out in the same step (shells outlive their shooters, so
//      both can die at once): a draw, {winner: null, reason: 'draw'};
//   2. a side whose meter reached scoreTarget wins at once, reason 'points' (an early win);
//   3. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps): the side with the higher meter wins, reason 'points';
//   4. the single-point rule (a level with one point): its owner wins, reason 'plateau' (the
//      owner, not the sign of progress: a bar part way filled holds nothing);
//   5. otherwise the side with the most total hp over its live tanks wins, reason 'health';
//   6. otherwise a draw, {winner: null, reason: 'draw'}.
// When the result is set, the event {type: 'ended', winner, reason} is added once, and
// stepMatch does nothing more (match.js): the clock, the tanks, the shells in flight and the
// bar stay as they were, matchBusy (combat.js) is false, and orderMove and orderAttack refuse
// with the reason 'ended'.
// The result comes after combat in the same step, so the deciding step can still fire: its
// events may read 'shot', 'destroyed', 'ended', and a shell fired in it (or earlier and not
// yet landed) stays in match.shells, frozen half way, for good. The contract for the view and
// the snapshot: once match.result is set, match.shells is ignored (no shell is drawn or sent).
//
// "Passes 0": the owner is cleared when progress reaches 0 as well as when it crosses it. A
// bar drained to exactly 0 (the SNAP makes a full drain land on it, at step captureTime /
// SIM_DT) holds nothing, so 'lost' fires at that step and a clock running out then decides on
// health, not on the point.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';
import { scoreReached } from './score.js';
import { canAfford } from './money.js';

const SNAP = 1e-9; // a progress this close to 0, +1 or -1 is set to it
const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime

/** The level's capture site {x, z, r} (the big point), or null. */
export function captureSite(level) {
  return (level.sites ?? []).find((s) => s.kind === 'capture') ?? null;
}

/** The level's capture points [{x, z, r, size}] in the order big, north, south (see the header). */
export function capturePoints(level) {
  if (level.points) return level.points;
  const site = captureSite(level); // a level object made without buildLevel
  return site ? [{ x: site.x, z: site.z, r: site.r, size: 'big' }] : [];
}

/** Seconds to fill the bar of `point` with one side alone in its ring. */
export function captureTime(point) {
  return point.size === 'small' ? RULES.captureTimeSmall : RULES.captureTime;
}

/** Empty bars for `points`. */
export function emptyBars(points) {
  return points.map(() => ({ owner: null, progress: 0 }));
}

const _inside = [false, false];

/** Which sides have live tanks in the ring of `site`: [side 0, side 1] as booleans (into `out`). */
export function sidesInRing(match, site, out = [false, false]) {
  out[0] = false; out[1] = false;
  if (!site) return out;
  for (const t of match.tanks) {
    if (t.hp > 0 && (t.side === 0 || t.side === 1) && Math.hypot(t.x - site.x, t.z - site.z) <= site.r) out[t.side] = true;
  }
  return out;
}

/** One step of every bar (see the header); adds 'captured' and 'lost' events. */
export function stepCapture(match) {
  for (let i = 0; i < match.points.length; i++) {
    const point = match.points[i];
    const [zero, one] = sidesInRing(match, point, _inside);
    if (zero === one) continue; // both or nobody: it stands still
    const cap = match.capture[i];
    let p = cap.progress + (zero ? 1 : -1) * SIM_DT / captureTime(point);
    if (p >= 1 - SNAP) p = 1;
    else if (p <= -1 + SNAP) p = -1;
    else if (Math.abs(p) <= SNAP) p = 0;
    cap.progress = p;
    if (cap.owner !== null && (cap.owner === 0 ? p <= 0 : p >= 0)) {
      match.events.push({ type: 'lost', side: cap.owner, point: i });
      cap.owner = null;
    }
    const full = p === 1 ? 0 : p === -1 ? 1 : null;
    if (full !== null && cap.owner !== full) {
      cap.owner = full;
      match.events.push({ type: 'captured', side: full, point: i });
    }
  }
}

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const alive = [0, 0], hp = [0, 0];
  for (const t of match.tanks) {
    if (t.hp > 0 && (t.side === 0 || t.side === 1)) { alive[t.side]++; hp[t.side] += t.hp; }
  }
  const out = [0, 1].map((s) => !alive[s] && !canAfford(match.money?.[s] ?? 0, 'light'));
  if (out[0] && out[1]) return { winner: null, reason: 'draw' };
  if (out[0] || out[1]) return { winner: out[0] ? 1 : 0, reason: 'eliminated' };
  const [s0, s1] = match.score;
  if (scoreReached(s0) || scoreReached(s1)) return { winner: scoreReached(s0) ? 0 : 1, reason: 'points' };
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  if (s0 !== s1) return { winner: s0 > s1 ? 0 : 1, reason: 'points' };
  if (match.capture.length === 1 && match.capture[0].owner !== null) return { winner: match.capture[0].owner, reason: 'plateau' };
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
