// Repair (t40): a damaged tank that can still drive goes home and through the base's repair door (doors.js, the third door),
// is mended there at RULES.repair.rate hp a second until it is full (free), and drives out again. Pure JavaScript, no randomness;
// part of the match's step (build.js stepBuild calls stepRepair), so the page, the server and the bot run the same rules.
//
// tank.repair = null | {seq, phase, back, k, at}:
//   phase 'go'   driving to its place in the queue in front of the door (k 0: the first, at the door; the others stand along the wall)
//   phase 'in'   in the door's trip (tank.exit.door is the repair door): rolling in, then mending, hidden, the door shut; the tank cannot be
//                ordered (those orders are refused 'busy') and cannot be targeted or hit (exit set and not arrived: as in any door)
//   phase 'out'  driving out; once it has cleared the door it goes back to `back` (where it was going or standing when it was sent) and the trip is over
// build[side].repairId is the tank in the door (one at a time; the next may start once the door has closed behind the last).
// seq numbers the trips of a side: the queue is in seq order. A move, attack or salvage order given to a tank in phase 'go' cancels the trip.
//
// Orders: orderRepair (the options bar's Repair) and orderAutoRepair (its Auto repair toggle: tank.autoRepair). With Auto repair on, a tank
// below RULES.repair.autoBelow of its hp that has had no enemy within its gun's range for RULES.repair.quietTime seconds (tank.quiet, server memory) goes
// by itself; a salvage tank only when it has no load (it finishes its delivery first) and its automatic mode (salvage.js) goes on afterwards.
// A level without a base building has no repair door: orders are refused 'invalid'.

import { regionAt, nearestDrivable } from '../world/navgrid.js';
import { SIM_DT, bodyRadius, planRoute, planStart } from './drive.js';
import { askPlan } from './plans.js';
import { RULES } from './rules.js';
import { DOORS, doorPlane } from './doors.js';
import { LANE_CLEAR } from './build.js';
import { lifted, navOf } from './salvage.js';

const REPAIR_DOOR = DOORS.findIndex((d) => d.name === 'repair');
const APPROACH = 5; // metres in front of the door where the first tank of the queue stands
const DOCK_NEAR = 6; // metres from that point at which a tank may start its trip through the door
const IN_DEPTH = 3; // metres past 'wholly inside' the trip's limit lies
const OUT_SIDE = -5; // metres along the wall the tank leaves to (away from the queue, which stands the other way)
const REPLAN_EVERY = 0.5; // seconds between two route searches of a waiting tank
const RETRY_AFTER = 5; // seconds before an automatic trip that found no route is tried again

const maxHp = (t) => RULES[t.kind].hp;
const inDoor = (t) => !!t.exit && !t.exit.arrived;
const hidden = (t) => inDoor(t); // a tank in a door cannot be ordered

function site(match, side) {
  const s = (match.level.baseSites ?? []).find((k) => k.side === side);
  return s?.length ? s : null;
}

/** The repair door's plane of `side` {x, z, nx, nz, tx, tz}, or null without a base building. */
export function repairDoor(match, side) {
  const s = site(match, side);
  return s ? doorPlane(s, REPAIR_DOOR) : null;
}

const outerSide = (p, t) => (t.x - p.x) * p.nx + (t.z - p.z) * p.nz >= 3;

/** Where queue place `k` is: in front of the door, the places after the first along the wall. */
function slot(match, t, p, k) {
  const gap = 2 * bodyRadius(t) + 1;
  const raw = { x: p.x + p.nx * APPROACH + p.tx * k * gap, z: p.z + p.nz * APPROACH + p.tz * k * gap };
  const nav = navOf(match, t), start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0;
  return { raw, q: nearestDrivable(nav, raw.x, raw.z, 6, region) ?? raw };
}

const queueIndex = (match, t) => {
  let k = 0;
  for (const o of match.tanks) if (o !== t && o.side === t.side && o.hp > 0 && o.repair?.phase === 'go' && o.repair.seq < t.repair.seq) k++;
  return k;
};

/** Plans the way to the tank's queue place; false when there is none. */
function goQueue(match, t, p) {
  t.repair.k = queueIndex(match, t);
  t.repair.at = match.time + REPLAN_EVERY;
  const { q } = slot(match, t, p, t.repair.k);
  if (Math.hypot(t.x - q.x, t.z - q.z) < 1.5) return true;
  return planRoute(navOf(match, t), t, q.x, q.z).ok;
}

/** Sends tank `t` for repair: {ok: true} or {ok: false, reason} (the route's). */
function send(match, t, p) {
  const b = match.build[t.side];
  const back = t.dest ? { x: t.dest.x, z: t.dest.z } : { x: t.x, z: t.z };
  t.repair = { seq: b.repairSeq++, phase: 'go', back, k: 0, at: 0 };
  t.repair.k = queueIndex(match, t);
  const { q } = slot(match, t, p, t.repair.k);
  const r = Math.hypot(t.x - q.x, t.z - q.z) < 1.5 ? { ok: true } : planRoute(navOf(match, t), t, q.x, q.z);
  if (r.ok) { t.target = null; t.attackAngle = null; t.chase = null; t.sight = null; t.fetch = null; } else t.repair = null;
  return r;
}

/**
 * The side's tanks `ids` go for repair. {ok: true}, or {ok: false, reason}: 'ended' once match.result is set, 'invalid' (no such tank, or the
 * level has no repair door), 'busy' (every one is in a door, lifting a wreck, loaded, or already on its way), 'full' (nobody is damaged),
 * else the first route's reason ('blocked' | 'unreachable').
 */
export function orderRepair(match, side, ids) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'invalid' };
  const p = repairDoor(match, side), set = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && !set.includes(t)) set.push(t);
  }
  if (!p || !set.length) return { ok: false, reason: 'invalid' };
  const free = set.filter((t) => !hidden(t) && !lifted(t) && !t.tow && !t.repair);
  if (!free.length) return { ok: false, reason: 'busy' };
  const hurt = free.filter((t) => t.hp < maxHp(t));
  if (!hurt.length) return { ok: false, reason: 'full' };
  let refused = null, any = false;
  for (const t of hurt.sort((a, b) => a.hp / maxHp(a) - b.hp / maxHp(b) || a.id - b.id)) { // the most hurt first in the queue
    const r = send(match, t, p);
    if (r.ok) any = true; else refused ??= r.reason;
  }
  return any ? { ok: true } : { ok: false, reason: refused };
}

/** Sets Auto repair on the side's live tanks in `ids`: {ok: true, ids} (those tanks) or {ok: false, reason: 'ended' | 'invalid'}. */
export function orderAutoRepair(match, side, ids, on) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids) || typeof on !== 'boolean') return { ok: false, reason: 'invalid' };
  const set = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && !set.includes(t)) { t.autoRepair = on; set.push(t); }
  }
  return set.length ? { ok: true, ids: set.map((t) => t.id) } : { ok: false, reason: 'invalid' };
}

/** The range an enemy must be outside of for a tank's quiet time: its gun's (the salvage tank, which has none, takes the light tank's). */
const watchRange = (t) => RULES[t.kind].range || RULES.light.range;

function enemyInRange(match, t) {
  const r = watchRange(t);
  for (const o of match.tanks) if (o.side !== t.side && o.hp > 0 && !inDoor(o) && Math.hypot(o.x - t.x, o.z - t.z) <= r) return true;
  return false;
}

/** One step for every live tank: the automatic trips, the queue, the way back. */
export function stepRepair(match) {
  for (const t of match.tanks) {
    if (t.hp <= 0) continue;
    if (t.autoRepair) {
      t.quiet = enemyInRange(match, t) ? 0 : t.quiet + SIM_DT;
      if (!t.repair && !hidden(t) && !t.exit && !lifted(t) && !t.tow && t.hp < RULES.repair.autoBelow * maxHp(t) && t.quiet >= RULES.repair.quietTime
        && match.time >= (t.repairAt ?? 0)) {
        const p = repairDoor(match, t.side);
        if (p && askPlan(match, t) && !send(match, t, p).ok) t.repairAt = match.time + RETRY_AFTER;
      }
    }
    const r = t.repair;
    if (!r) continue;
    if (r.phase === 'out') { if (!t.exit || t.exit.arrived) back(match, t); continue; }
    if (r.phase !== 'go' || t.exit) continue;
    const p = repairDoor(match, t.side);
    if (!p) { t.repair = null; continue; }
    const k = queueIndex(match, t), a = slot(match, t, p, 0).raw;
    if (k === 0 && match.build[t.side].repairId === null && Math.hypot(t.x - a.x, t.z - a.z) <= DOCK_NEAR && outerSide(p, t)) { startDock(match, t, p); continue; }
    if ((k === r.k && t.path) || match.time < r.at) continue;
    const q = slot(match, t, p, k).q;
    if (!t.path && Math.hypot(t.x - q.x, t.z - q.z) < 1.5) continue; // already at its place
    if (askPlan(match, t) && !goQueue(match, t, p) && !t.path) r.at = match.time + RETRY_AFTER;
  }
}

/** Starts the trip through the door: the tank turns to it while the door opens, then rolls in until it is wholly inside (build.js stepExit). */
function startDock(match, t, p) {
  const r = bodyRadius(t), at = (d) => ({ x: p.x + p.nx * d, z: p.z + p.nz * d });
  const from = { x: t.x, z: t.z }, via = at(r + 1), to = at(-(r + IN_DEPTH));
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.path = null; t.dest = null; t.speed = 0; t.stranded = null;
  t.exit = { door: REPAIR_DOOR, enter: true, repair: true, plane: p, t: 0, go: RULES.doorTime, clear: 1e6, arrived: false, from, via, to, len, hid: 0 };
  t.repair.phase = 'in';
  match.build[t.side].repairId = t.id;
}

/** The tank is wholly inside: the door shuts (clear 0) and the mending runs on (stepFix). */
export function beginFix(t) {
  const e = t.exit;
  e.fix = true; e.t = 0; e.clear = 0; e.go = 1e9; e.hid = 1;
  t.speed = 0;
}

/** One step of mending; at full hp the tank turns round and drives out along the wall, the door opening for it. */
export function stepFix(match, t) {
  const max = maxHp(t);
  t.hp = Math.min(max, t.hp + RULES.repair.rate * SIM_DT);
  if (t.hp < max - 1e-9) return;
  t.hp = max;
  const e = t.exit, p = e.plane, r = bodyRadius(t);
  const at = (d, along = 0) => ({ x: p.x + p.nx * d + p.tx * along, z: p.z + p.nz * d + p.tz * along });
  const from = at(-(r + 0.3)), via = at(r + 1), to = at(r + 3, OUT_SIDE);
  const go = RULES.doorTime;
  t.x = t.prevX = from.x; t.z = t.prevZ = from.z;
  t.heading = t.prevHeading = t.turret = t.prevTurret = Math.atan2(p.nz, p.nx);
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.exit = { door: e.door, enter: false, plane: p, t: 0, go, clear: go + (2 * r + 0.3 + LANE_CLEAR) / RULES.exitSpeed, arrived: false, from, via, to, len, hid: 1 };
  if (t.repair) t.repair.phase = 'out';
}

/** Clear of the door: back to where the tank was going (or stood); the trip is over. */
function back(match, t) {
  const b = t.repair.back;
  t.repair = null;
  if (Math.hypot(t.x - b.x, t.z - b.z) > 8) planRoute(navOf(match, t), t, b.x, b.z);
}
