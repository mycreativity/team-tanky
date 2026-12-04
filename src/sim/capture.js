// The plateau capture, the match clock and the duel result. Pure JavaScript (no DOM, no
// Three.js), part of the match's step (src/sim/match.js) in mode 'duel' only: a sandbox match
// never fills the bar and never ends (match.capture stays {owner: null, progress: 0} and
// match.result null). No randomness.
//
// The ring: the level's site of kind 'capture' (the first one), {x, z, r}. A tank stands in it
// when it is live (hp > 0) and its centre lies within r of the site's centre (distance <= r,
// on the ground plane). Wrecks never count: they are not live tanks (combat.js moves them to
// match.wrecks; a tank with hp <= 0 still in match.tanks does not count either). A level
// without a capture site has no ring: the bar stays where it is (empty) and nobody owns it.
//
// The bar: match.capture = {owner: 0 | 1 | null, progress}, progress in -1..1, +1 fully side
// 0 and -1 fully side 1. Each step:
//   - only one side's tanks in the ring: progress moves towards that side's end by
//     SIM_DT / RULES.captureTime (so an empty bar fills in captureTime seconds, and a full bar
//     of the other side takes captureTime to empty and captureTime more to fill);
//   - both sides in the ring, or nobody: progress stands still (an abandoned bar does not
//     drain back; builder's choice);
//   - progress moves continuously, so the bar must cross 0 before it fills for the other side.
//     Floating sums of the step share do not land exactly on 0 or the ends, so a progress
//     within SNAP of 0 or of an end is set to it.
// The owner: it becomes a side when progress reaches that side's end (event {type:
// 'captured', side}), stays that side while progress is on its side of 0, and becomes null
// when progress reaches 0 or crosses it (event {type: 'lost', side}, the side that lost it).
// Draining part way and filling up again without reaching 0 keeps the owner, with no event.
//
// The result: match.result = null or {winner: 0 | 1 | null, reason}, evaluated after every
// step (after combat and the capture, with match.time already advanced), the duel win rules
// in order:
//   1. a side without live tanks loses: the other wins, reason 'eliminated'. Both sides
//      without live tanks in the same step (shells outlive their shooters, so both can die at
//      once): a draw, {winner: null, reason: 'draw'};
//   2. at RULES.matchTime (match.time >= matchTime, with TIME_SLACK for the float sum of the
//      steps): the plateau owner wins, reason 'plateau' (the owner, not the sign of progress:
//      a bar part way filled holds nothing);
//   3. otherwise the side with the most total hp over its live tanks wins, reason 'health';
//   4. otherwise a draw, {winner: null, reason: 'draw'}.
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
// health, not on the plateau.

import { SIM_DT } from './drive.js';
import { RULES } from './rules.js';

const SNAP = 1e-9; // a progress this close to 0, +1 or -1 is set to it
const TIME_SLACK = 1e-6; // seconds; the float sum of SIM_DT steps may fall this short of matchTime

/** The level's capture site {x, z, r}, or null. */
export function captureSite(level) {
  return (level.sites ?? []).find((s) => s.kind === 'capture') ?? null;
}

/** Which sides have live tanks in the ring: [side 0, side 1] as booleans. */
export function sidesInRing(match, site) {
  const inside = [false, false];
  if (!site) return inside;
  for (const t of match.tanks) {
    if (t.hp > 0 && (t.side === 0 || t.side === 1) && Math.hypot(t.x - site.x, t.z - site.z) <= site.r) inside[t.side] = true;
  }
  return inside;
}

/** One step of the bar (see the header); adds 'captured' and 'lost' events. */
export function stepCapture(match) {
  const [zero, one] = sidesInRing(match, captureSite(match.level));
  if (zero === one) return; // both or nobody: it stands still
  const cap = match.capture;
  let p = cap.progress + (zero ? 1 : -1) * SIM_DT / RULES.captureTime;
  if (p >= 1 - SNAP) p = 1;
  else if (p <= -1 + SNAP) p = -1;
  else if (Math.abs(p) <= SNAP) p = 0;
  cap.progress = p;
  if (cap.owner !== null && (cap.owner === 0 ? p <= 0 : p >= 0)) {
    match.events.push({ type: 'lost', side: cap.owner });
    cap.owner = null;
  }
  const full = p === 1 ? 0 : p === -1 ? 1 : null;
  if (full !== null && cap.owner !== full) {
    cap.owner = full;
    match.events.push({ type: 'captured', side: full });
  }
}

/** The duel result for the match as it stands (see the header), or null while it runs. */
export function duelResult(match) {
  const alive = [0, 0], hp = [0, 0];
  for (const t of match.tanks) {
    if (t.hp > 0 && (t.side === 0 || t.side === 1)) { alive[t.side]++; hp[t.side] += t.hp; }
  }
  if (!alive[0] && !alive[1]) return { winner: null, reason: 'draw' };
  if (!alive[0] || !alive[1]) return { winner: alive[0] ? 0 : 1, reason: 'eliminated' };
  if (match.time < RULES.matchTime - TIME_SLACK) return null;
  if (match.capture.owner !== null) return { winner: match.capture.owner, reason: 'plateau' };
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
