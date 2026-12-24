// The Vulture (issue #437; wiki Spec-2026-12-23-vulture-design): a bomber on request. A side earns one flight a match that drops a strip of bombs where and in the
// direction it chose. Pure JavaScript (no DOM, no Three.js), part of the match's step: the server and the page run the same rules. The numbers are RULES.airstrike.
//
// It is no unit (kinds.js STRIKES, not KINDS): no building, no body, none of the unit places. It costs no money: match.strikeCharge[side] fills with the fighting
// (chargeStrike, called by stats.js countDamage before the health goes down) and at `fill` the side may send, once: match.strikeUsed[side]. Damage a side does counts once, damage it
// takes takenShare times, what it does to itself never. Damage it does to what it does not see does not count: the meter would tell of a hit in the fog.
// Only a side that may have a Vulture fills one (loadout.js allows: with it in the loadout, or a match without loadouts).
//
// The strip (stripOf, pure; the page draws the same one): from its first edge (x, z) in the direction `heading`, `bombs` bombs `gap` m apart with the first one
// blastRadius in, so its length is (bombs - 1) * gap + 2 * blastRadius. One that would leave the field is moved inwards. Its middle must be a place the side sees
// now or an enemy building it has seen (bomber.js maySeePlace), asked of the moved strip.
//
// The flight (pathOf, at): `leadTime` s from the order to the first bomb's landing, the last straightTime of them straight along the strip. Before that it flies one
// turn of TURN_R m, or none: of the turns that begin outside the field the one whose first course is nearest to its own side's way forward. So it never appears out
// of nothing over the field, and it comes from its own side wherever that fits. It flies on straight after the last bomb and goes once it is OUT m past the field.
// Bomb i lands under the aircraft at landsAt(f, i) and is let go bombFall s earlier; what has been let go lands, whatever happens to the aircraft.
//
// Shooting it down: only a Mantis (airdefence.js), `hits` rockets; Hares and Geckos never look at match.flights. Once its last bomb is let go it is no target any more.
// Down: it falls on for fallTime s and burns out, without damage; the bombs still aboard are gone.
//
// What the enemy may know: the aircraft, always (place, height, heading, hits, its bay), never the strip. Events: {type: 'strikeSent', id, side} its own side only;
// {type: 'strikeHit' | 'strikeDown', id, side, by, x, y, z} and {type: 'strikeBomb', side, flight, x, y, z, r} both sides.
// No randomness here.

import { RULES } from './rules.js';
import { SIM_DT } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL } from '../world/navgrid.js';
import { addSoot } from './hq.js';
import { fellNear } from './trees.js';
import { allows } from './loadout.js';
import { maySeePlace } from './bomber.js';
import { seesTank } from './vision.js';
import { footprintSeen, frontDir, isBuildingId } from './structures.js';
import { blast } from './combat.js'; // combat.js imports from here too: safe, both are only used inside functions

const EPS = 1e-6;
export const TURN_R = 30; // metres, the turn before the straight course
const TURN_STEP = Math.PI / 12, TURNS = 12; // the turns tried: 0 to 180 degrees either way, in steps of 15
const OUT = 25; // metres outside the field where a flight begins and ends: more than its nose or a wing tip reaches
const CLEAR = 15; // metres it stays above the highest ground under it
const BAY = 1.4; // seconds the bay doors begin to open before the first bomb is let go
const SOOT_SHARE = 0.6; // the soot mark's radius, of the blast's

const ground = (level, x, z) => (level ? sampleHeight(level, x, z) : 0);
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const outside = (L, x, z) => Math.max(L.minX - x, x - L.minX - L.width, L.minZ - z, z - L.minZ - L.depth); // metres outside the field (below 0: inside)
const landsAt = (f, i) => f.t0 + f.lead + (i * f.gap) / f.speed;
const letGoAt = (f, i) => landsAt(f, i) - f.bombFall;

/** Metres from the strip's first edge to its last. */
export const stripLength = (rule = RULES.airstrike) => (rule.bombs - 1) * rule.gap + 2 * rule.blastRadius;

/** The strip from its first edge (x, z) in the direction `heading` on `level`, moved inwards when it would leave the field: {x, z, heading, length, middle: {x, z}, bombs: [{x, z}]}, or null for no numbers. */
export function stripOf(level, x, z, heading, rule = RULES.airstrike) {
  if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(heading)) return null;
  const length = stripLength(rule), cos = Math.cos(heading), sin = Math.sin(heading);
  const inside = (v, run, min, size) => Math.min(min + size - Math.max(0, run), Math.max(min - Math.min(0, run), v));
  if (level) { x = inside(x, cos * length, level.minX, level.width); z = inside(z, sin * length, level.minZ, level.depth); }
  const at = (d) => ({ x: x + cos * d, z: z + sin * d });
  return { x, z, heading, length, middle: at(length / 2), bombs: Array.from({ length: rule.bombs }, (_, i) => at(rule.blastRadius + i * rule.gap)) };
}

/** Where the way to the first bomb is `back` m before it: {x, z, heading} into `out`. `turn`: radians, signed, flown before the last `straight` m. */
function before(first, heading, straight, turn, back, out = {}) {
  const run = Math.min(back, straight);
  let x = first.x - Math.cos(heading) * run, z = first.z - Math.sin(heading) * run, h = heading;
  const w = back - run, arc = Math.abs(turn) * TURN_R;
  if (w > 0 && arc > 0) {
    const a = Math.min(w, arc) / TURN_R, s = Math.sign(turn), r = s * TURN_R;
    h = heading - s * a;
    x += r * (Math.sin(h) - Math.sin(heading)); z -= r * (Math.cos(h) - Math.cos(heading));
  }
  const rest = Math.max(0, w - arc);
  out.x = x - Math.cos(h) * rest; out.z = z - Math.sin(h) * rest; out.heading = h;
  return out;
}

/** The turn (radians, signed) a flight of `side` to `strip` makes: see the header. Pure. */
export function turnOf(level, side, strip, rule = RULES.airstrike) {
  if (!level) return 0;
  const own = frontDir(level, side) * Math.PI / 2, straight = rule.straightTime * rule.speed, all = rule.leadTime * rule.speed, p = {};
  let best = 0, score = Infinity;
  for (let k = 0; k <= TURNS; k++) for (const s of k ? [1, -1] : [1]) {
    const turn = s * k * TURN_STEP;
    before(strip.bombs[0], strip.heading, straight, turn, all, p);
    const short = Math.max(0, OUT - outside(level, p.x, p.z)), v = short * 1000 + Math.abs(angle(p.heading - own)) + k * 1e-3;
    if (v < score - EPS) { score = v; best = turn; }
  }
  return best;
}

/** Flight `f` at match time `t`: {x, y, z, heading} into `out`. */
export function flightAt(f, t, out = {}) {
  const s = (t - f.t0 - f.lead) * f.speed; // metres past the first bomb
  if (s >= 0) { out.x = f.first.x + Math.cos(f.heading0) * s; out.z = f.first.z + Math.sin(f.heading0) * s; out.heading = f.heading0; } else before(f.first, f.heading0, f.straight, f.turn, -s, out);
  out.y = f.alt;
  return out;
}

/** Until when flight `f` may be shot at: its last bomb is let go. */
export const targetUntil = (f) => letGoAt(f, f.strip.bombs.length - 1);
/** Whether a Mantis may shoot at flight `f` at match time `t`. */
export const flightTarget = (f, t) => f.phase === 'fly' && t < targetUntil(f) - EPS;

/** Whether bombs of flight `f` are still to land on its strip. */
export const stripLive = (f) => f.landed < (f.phase === 'fly' ? f.strip.bombs.length : f.letGo);

/** How far the bay of flight `f` is at match time `t`: -1 shut, else the bombs let go so far; it opens BAY s before the first. Everybody sees it, as the aircraft. */
export const bayOf = (f, t) => (f.letGo > 0 ? f.letGo : f.phase === 'fly' && t >= letGoAt(f, 0) - BAY ? 0 : -1);

/** The aircraft to draw, `alpha` of a step past the last: [{id, side, x, y, z, heading, hits, falling, bay}] into `out`, its records from `pool`. Both sides': they are never hidden. */
export function flightsShown(match, alpha, out, pool) {
  out.length = 0;
  for (const f of match.flights ?? []) {
    if (f.phase === 'gone') continue;
    const o = pool[out.length] ??= { id: 0, side: 0, x: 0.5, y: 0.5, z: 0.5, heading: 0.5, hits: 0, falling: false, bay: -1 };
    o.id = f.id; o.side = f.side; o.heading = f.heading; o.hits = f.hits; o.falling = f.phase === 'fall'; o.bay = bayOf(f, match.time);
    o.x = f.prevX + (f.x - f.prevX) * alpha; o.y = f.prevY + (f.y - f.prevY) * alpha; o.z = f.prevZ + (f.z - f.prevZ) * alpha;
    out.push(o);
  }
  return out;
}

const mayFill = (match, side) => (side === 0 || side === 1) && !match.strikeUsed[side] && match.strikeCharge[side] < RULES.airstrike.fill && allows(match.loadouts?.[side], 'airstrike');
/** `side` takes `amount` off the health of `victim` (a unit or a building) of the other side: both meters fill (see the header). */
export function chargeStrike(match, side, victim, amount) {
  if (!match.strikeCharge || victim.side === side) return;
  const { fill, takenShare } = RULES.airstrike, done = Math.max(0, Math.min(amount, victim.hp)), charge = match.strikeCharge;
  if (mayFill(match, victim.side)) charge[victim.side] = Math.min(fill, charge[victim.side] + done * takenShare);
  if (mayFill(match, side) && (isBuildingId(victim.id) ? footprintSeen(match, side, victim) : seesTank(match, side, victim))) charge[side] = Math.min(fill, charge[side] + done);
}
/** How full the meter of `side` is, in whole percents (100: it may send); -1 once it has sent its flight. */
export const strikeFill = (match, side) => (match.strikeUsed[side] ? -1 : match.strikeCharge[side] >= RULES.airstrike.fill ? 100 : Math.min(99, Math.floor((100 * match.strikeCharge[side]) / RULES.airstrike.fill)));
/** Whether flights still fly (combat.js matchBusy). */
export const flightsBusy = (match) => match.flights.length > 0;

/** `side` sends its flight along the strip from (x, z) in the direction `heading`: {ok: true, id} or {ok: false, reason}: 'ended', 'loadout', 'invalid', 'used', 'filling', 'seen' (its middle). */
export function orderAirstrike(match, side, { x, z, heading } = {}) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (side !== 0 && side !== 1) return { ok: false, reason: 'invalid' };
  if (!allows(match.loadouts?.[side], 'airstrike')) return { ok: false, reason: 'loadout' };
  const rule = RULES.airstrike, L = match.level, strip = stripOf(L, x, z, heading, rule);
  if (!strip) return { ok: false, reason: 'invalid' };
  const full = strikeFill(match, side);
  if (full < 100) return { ok: false, reason: full < 0 ? 'used' : 'filling' };
  if (!maySeePlace(match, side, strip.middle.x, strip.middle.z)) return { ok: false, reason: 'seen' };
  match.strikeUsed[side] = true;
  const f = { id: match.nextId++, side, phase: 'fly', strip, first: strip.bombs[0], heading0: heading, turn: turnOf(L, side, strip, rule), t0: match.time, lead: rule.leadTime, straight: rule.straightTime * rule.speed,
    speed: rule.speed, gap: rule.gap, bombFall: rule.bombFall, alt: 0, landed: 0, letGo: 0, hits: rule.hits, inbound: 0, downAt: null, by: null };
  f.alt = heightOf(match, f, rule);
  flightAt(f, match.time, f);
  f.prevX = f.x; f.prevY = f.y; f.prevZ = f.z;
  match.flights.push(f);
  match.events.push({ type: 'strikeSent', id: f.id, side });
  return { ok: true, id: f.id };
}

/** The height flight `f` keeps: `height` over the strip's middle, and CLEAR over all ground under its way. */
function heightOf(match, f, rule) {
  const L = match.level, p = {};
  let top = ground(L, f.strip.middle.x, f.strip.middle.z) + rule.height;
  if (L) for (let t = f.t0; ; t += 0.2) {
    flightAt(f, t, p);
    const o = outside(L, p.x, p.z);
    if (o <= 0) top = Math.max(top, ground(L, p.x, p.z) + CLEAR);
    else if (t > targetUntil(f)) return top;
  }
  return top;
}

/** A Mantis rocket of `by` hits flight `f`; with none left it falls. */
export function hitFlight(match, f, by) {
  if (!flightTarget(f, match.time)) return;
  f.hits--;
  match.events.push({ type: f.hits > 0 ? 'strikeHit' : 'strikeDown', id: f.id, side: f.side, by, x: f.x, y: f.y, z: f.z });
  if (f.hits > 0) return;
  f.phase = 'fall'; f.by = by; f.downAt = match.time + SIM_DT;
}

/** Bomb `i` of flight `f` lands. */
function land(match, f, i, dead) {
  const rule = RULES.airstrike, { x, z } = f.strip.bombs[i], y = ground(match.level, x, z), events = match.events;
  events.push({ type: 'strikeBomb', side: f.side, flight: f.id, x, y, z, r: rule.blastRadius });
  const from = events.length, fallen = dead.length;
  blast(match, x, z, rule.blastRadius, rule.damage, 1, f.side, f.id, null, dead, 1, 'bomb', rule.splashFriendly, rule.hqDamage);
  for (let k = fallen; k < dead.length; k++) dead[k].bySide = f.side; // whose it was: no unit did it (vision.js maskEvent, as the Condor's)
  for (let k = from; k < events.length; k++) if (events[k].type === 'destroyed') Object.defineProperty(events[k], 'bySide', { value: f.side });
  if (y >= WATER_LEVEL) {
    match.craters.push({ x, z, r: rule.crater });
    events.push({ type: 'crater', x, z, r: rule.crater });
    addSoot(match, x, z, rule.blastRadius * SOOT_SHARE);
  }
  fellNear(match, x, z, Math.cos(f.heading0), Math.sin(f.heading0), true, rule.treeRadius);
}

/** One step of the flights (combat.js stepCombat, after the Mantises' rockets arrived): they fly, let go, and their bombs land. */
export function stepFlights(match, dead) {
  if (!match.flights.length) return;
  const now = match.time + SIM_DT;
  let keep = 0;
  for (const f of match.flights) {
    const n = f.strip.bombs.length;
    f.prevX = f.x; f.prevY = f.y; f.prevZ = f.z;
    if (f.phase === 'fly') while (f.letGo < n && now >= letGoAt(f, f.letGo) - EPS) f.letGo++;
    while (f.landed < f.letGo && now >= landsAt(f, f.landed) - EPS) land(match, f, f.landed++, dead);
    if (f.phase !== 'gone') {
      flightAt(f, now, f);
      if (f.phase === 'fall') {
        const k = Math.min(1, (now - f.downAt) / Math.max(SIM_DT, RULES.airstrike.fallTime));
        f.y = f.alt + (ground(match.level, f.x, f.z) - f.alt) * k * k;
        if (k >= 1) f.phase = 'gone';
      } else if (f.landed >= n && (!match.level || outside(match.level, f.x, f.z) >= OUT)) f.phase = 'gone';
    }
    if (f.phase !== 'gone' || f.landed < f.letGo) match.flights[keep++] = f;
  }
  match.flights.length = keep;
}
