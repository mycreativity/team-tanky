// Repair (t40): a damaged tank that can still drive goes home and through the base's repair door (doors.js, the third door),
// is mended there at the kind's repairRate (default RULES.repair.rate) hp a second until it is full, and drives out again. Every hp costs money (repairCostPerHp), paid in step
// with the hp; out of money the tank waits in the bay (the page derives 'paused' from the money) and goes on when income comes. Pure JavaScript, no randomness;
// part of the match's step (build.js stepBuild calls stepRepair), so the page, the server and the bot run the same rules.
//
// tank.repair = null | {seq, phase, k, at, building}:
//   phase 'go'   driving to its place in the queue in front of the door (k 0: the first, at the door; the others stand along the wall)
//   phase 'in'   in the door's trip (tank.exit.door is the repair door): rolling in, then mending, hidden, the door shut; the tank cannot be
//                ordered (those orders are refused 'busy') and cannot be targeted or hit (exit set and not arrived: as in any door)
//   phase 'out'  driving out; once it has cleared the door the trip is over and the tank stays there, by the door (story 15: no way back)
// build[side].repairId is the tank in the door (one at a time; the next may start once the door has closed behind the last).
// seq numbers the trips of a side: the queue is in seq order. A move, attack or salvage order given to a tank in phase 'go' cancels the trip.
//
// Orders: orderRepair only (the options bar's Repair, or the bot's own order); a unit never goes by itself.
// A level without a base building has no repair door: orders are refused 'invalid'.
//
// Per building (story 06): a kind bought at the Workshop (kinds.js buyAt 'workshop': the Bison, the Scorpion) is mended at the
// side's finished, live Workshop's repair door (doors.js WORKSHOP_DOORS), never at the HQ's; with no Workshop it cannot be repaired
// (refused 'invalid'). Every other kind uses the HQ's door. The queue is per door: tank.repair.building is the structure id (null for
// the HQ), the place in the queue counts only the tanks bound for the same door, and repairSeq / repairId live on that building's
// record (build.js). A Workshop that falls cancels the trips to it; a tank inside its door is put out at once, unmended further.

import { regionAt, nearestDrivable, speedAt } from '../world/navgrid.js';
import { SIM_DT, bodyRadius, planRoute, planStart } from './drive.js';
import { askPlan } from './plans.js';
import { RULES, repairRateOf } from './rules.js';
import { DOORS, doorIndex, doorPlane } from './doors.js';
import { KINDS } from './kinds.js';
import { LANE_CLEAR } from './build.js';
import { lifted, navOf } from './salvage.js';

const REPAIR_DOOR = DOORS.findIndex((d) => d.name === 'repair');
const APPROACH = 5; // metres in front of the door where the first tank of the queue stands
const DOCK_NEAR = 6; // metres from that point at which a tank may start its trip through the door
const IN_DEPTH = 3; // metres past 'wholly inside' the trip's limit lies
const OUT_SIDE = -5; // metres along the wall the tank leaves to (away from the queue, which stands the other way)
const REPLAN_EVERY = 0.5; // seconds between two route searches of a waiting tank
const PARK_SEARCH = 48; // metres round the door's way out searched for a free spot to park a repaired tank (story 15)
const RETRY_AFTER = 5; // seconds before a queued tank whose route search failed tries again

const maxHp = (t) => RULES[t.kind].hp;
const inDoor = (t) => !!t.exit && !t.exit.arrived;
const hidden = (t) => inDoor(t); // a tank in a door cannot be ordered

function site(match, side) {
  const s = (match.level.baseSites ?? []).find((k) => k.side === side);
  return s?.length ? s : null;
}

/** The HQ repair door's plane of `side` {x, z, nx, nz, tx, tz}, or null without a base building. */
export function repairDoor(match, side) {
  const s = site(match, side);
  return s ? doorPlane(s, REPAIR_DOOR) : null;
}

const WS_REPAIR = doorIndex('workshop', 'repair');
/** The side's finished, live workshop (structures.js workshopOf, without the import cycle). */
const workshop = (match, side) => (match.structures ?? []).find((s) => s.side === side && s.build && s.built >= 1 && !s.ruin) ?? null;

/** The repair door tank `t` uses (see the header): {p (the plane), rec (the building's build record), id (structure id, null for the HQ), door}, or null when it has none. */
function doorOf(match, t) {
  if (KINDS[t.kind]?.buyAt === 'workshop') {
    const w = workshop(match, t.side);
    return w ? { p: doorPlane(w, WS_REPAIR, 'workshop'), rec: w.build, id: w.id, door: WS_REPAIR } : null;
  }
  const p = match.hqs[t.side].hp > 0 ? repairDoor(match, t.side) : null; // a fallen HQ has no repair door (story 11)
  return p ? { p, rec: match.build[t.side], id: null, door: REPAIR_DOOR } : null;
}

/** The plane of the repair door tank `t` uses (the Workshop's for a kind bought there, else the HQ's), or null when it has none. */
export function repairDoorFor(match, t) {
  return doorOf(match, t)?.p ?? null;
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
  for (const o of match.tanks) if (o !== t && o.side === t.side && o.hp > 0 && o.repair?.phase === 'go' && o.repair.building === t.repair.building && o.repair.seq < t.repair.seq) k++;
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

/** Sends tank `t` for repair at `door` (doorOf): {ok: true} or {ok: false, reason} (the route's). */
function send(match, t, door) {
  const p = door.p;
  t.repair = { seq: door.rec.repairSeq++, phase: 'go', k: 0, at: 0, building: door.id };
  t.repair.k = queueIndex(match, t);
  const { q } = slot(match, t, p, t.repair.k);
  const r = Math.hypot(t.x - q.x, t.z - q.z) < 1.5 ? { ok: true } : planRoute(navOf(match, t), t, q.x, q.z);
  if (r.ok) { t.target = null; t.attackAngle = null; t.chase = null; t.pick = null; t.home = null; t.sight = null; t.fetch = null; } else t.repair = null;
  return r;
}

/**
 * The side's tanks `ids` go for repair. {ok: true}, or {ok: false, reason}: 'ended' once match.result is set, 'invalid' (no such tank, or the
 * level has no repair door), 'busy' (every one is in a door, lifting a wreck, loaded, or already on its way), 'full' (nobody is damaged),
 * 'money' (the side cannot pay one second of repair), else the first route's reason ('blocked' | 'unreachable').
 */
export function orderRepair(match, side, ids) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'invalid' };
  const set = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && !set.includes(t) && doorOf(match, t)) set.push(t); // a Bison without a Workshop has no door
  }
  if (!set.length) return { ok: false, reason: 'invalid' };
  const free = set.filter((t) => !hidden(t) && !lifted(t) && !t.tow && !t.repair);
  if (!free.length) return { ok: false, reason: 'busy' };
  const hurt = free.filter((t) => t.hp < maxHp(t));
  if (!hurt.length) return { ok: false, reason: 'full' };
  const perSec = Math.max(...hurt.map((t) => repairRateOf(t.kind) * repairCostPerHp(t.kind)));
  if (match.money[side] < perSec) return { ok: false, reason: 'money' };
  let refused = null, any = false;
  for (const t of hurt.sort((a, b) => a.hp / maxHp(a) - b.hp / maxHp(b) || a.id - b.id)) { // the most hurt first in the queue
    const r = send(match, t, doorOf(match, t));
    if (r.ok) any = true; else refused ??= r.reason;
  }
  return any ? { ok: true } : { ok: false, reason: refused };
}

/** Money per hp of mending a tank of `kind`, a whole number: its price times costShare over its hp, rounded down (every kind scales with its own price; a Jackal 590). */
export const repairCostPerHp = (kind) => Math.max(0, Math.floor(RULES.cost[kind] * RULES.repair.costShare / RULES[kind].hp));

/**
 * What mending a tank of `kind` from `from` hp to `to` hp costs, a whole number (issue #32: money is an integer). Hp mend in fractions
 * of a step, so the price of the hp so far is rounded and a step pays the difference: the steps of a repair add up to exactly
 * the price of its whole stretch, never more than a unit off repairCostPerHp x hp.
 */
export const repairCharge = (kind, from, to) => Math.round(to * repairCostPerHp(kind)) - Math.round(from * repairCostPerHp(kind));

/** What mending tank `t` from its hp to full costs (the sum of its steps' charges). */
export const repairCost = (t) => repairCharge(t.kind, t.hp, maxHp(t));

/** What the next step of mending tank `t` costs (stepFix's own test: below it, the tank waits for money). */
export const repairStepCost = (t) => repairCharge(t.kind, t.hp, Math.min(maxHp(t), t.hp + repairRateOf(t.kind) * SIM_DT));

/** One step for every live tank: the queue, the way back. */
export function stepRepair(match) {
  for (const t of match.tanks) {
    if (t.hp <= 0) continue;
    const r = t.repair;
    if (!r) continue;
    if (r.phase === 'out') { if (!t.exit || t.exit.arrived) park(match, t); continue; }
    if (r.phase !== 'go' || t.exit) continue;
    const door = doorOf(match, t);
    if (!door || door.id !== (r.building ?? null)) { t.repair = null; continue; } // its door is gone (the Workshop fell)
    const p = door.p;
    const k = queueIndex(match, t), a = slot(match, t, p, 0).raw;
    if (k === 0 && door.rec.repairId === null && Math.hypot(t.x - a.x, t.z - a.z) <= DOCK_NEAR && outerSide(p, t)) { startDock(match, t, door); continue; }
    if ((k === r.k && t.path) || match.time < r.at) continue;
    const q = slot(match, t, p, k).q;
    if (!t.path && Math.hypot(t.x - q.x, t.z - q.z) < 1.5) continue; // already at its place
    if (askPlan(match, t) && !goQueue(match, t, p) && !t.path) r.at = match.time + RETRY_AFTER;
  }
}

/** Starts the trip through the door: the tank turns to it while the door opens, then rolls in until it is wholly inside (build.js stepExit). */
function startDock(match, t, door) {
  const p = door.p, r = bodyRadius(t), at = (d) => ({ x: p.x + p.nx * d, z: p.z + p.nz * d });
  const from = { x: t.x, z: t.z }, via = at(r + 1), to = at(-(r + IN_DEPTH));
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.path = null; t.dest = null; t.speed = 0; t.stranded = null;
  t.exit = { door: door.door, enter: true, repair: true, plane: p, t: 0, go: RULES.doorTime, clear: 1e6, arrived: false, from, via, to, len, hid: 0 };
  if (door.id) t.exit.building = door.id;
  t.repair.phase = 'in';
  door.rec.repairId = t.id;
}

/** The tank is wholly inside: the door shuts (clear 0) and the mending runs on (stepFix). */
export function beginFix(t) {
  const e = t.exit;
  e.fix = true; e.t = 0; e.clear = 0; e.go = 1e9; e.hid = 1;
  t.speed = 0;
}

/** One step of mending; at full hp the tank turns round and drives out along the wall, the door opening for it. In a fallen Workshop or HQ: out at once. */
export function stepFix(match, t) {
  const e = t.exit;
  if (e.building ? !(match.structures ?? []).some((s) => s.id === e.building && !s.ruin) : match.hqs[t.side].hp <= 0) { driveOut(t); return; }
  const max = maxHp(t), dHp = Math.min(repairRateOf(t.kind) * SIM_DT, max - t.hp), cost = repairCharge(t.kind, t.hp, t.hp + dHp);
  if (match.money[t.side] < cost) return; // no money: it holds its place in the bay
  match.money[t.side] -= cost;
  if (match.stats) match.stats[t.side].repairSpent += cost;
  t.hp += dHp;
  if (t.hp < max - 1e-9) return;
  t.hp = max;
  driveOut(t);
}

/** The tank turns round inside the door and drives out along the wall, the door opening for it. */
function driveOut(t) {
  const e = t.exit, p = e.plane, r = bodyRadius(t);
  const at = (d, along = 0) => ({ x: p.x + p.nx * d + p.tx * along, z: p.z + p.nz * d + p.tz * along });
  const from = at(-(r + 0.3)), via = at(r + 1), to = at(r + 3, OUT_SIDE);
  const go = RULES.doorTime;
  t.x = t.prevX = from.x; t.z = t.prevZ = from.z;
  t.heading = t.prevHeading = t.turret = t.prevTurret = Math.atan2(p.nz, p.nx);
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.exit = { door: e.door, enter: false, plane: p, t: 0, go, clear: go + (2 * r + 0.3 + LANE_CLEAR) / RULES.exitSpeed, arrived: false, from, via, to, len, hid: 1 };
  if (e.building) t.exit.building = e.building;
  if (t.repair) t.repair.phase = 'out';
}

/** Clear of the door: the trip is over and the tank stays by the door (story 15). When it came out onto another tank or a wreck it drives to the nearest free spot. */
function park(match, t) {
  t.repair = null;
  const r = bodyRadius(t), nav = navOf(match, t), start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0;
  const busy = (x, z) => match.tanks.some((o) => o !== t && o.hp > 0 && Math.hypot(x - o.x, z - o.z) < r + bodyRadius(o) + 0.5)
    || match.wrecks.some((w) => Math.hypot(x - w.x, z - w.z) < r + bodyRadius(w) + 0.5);
  if (!busy(t.x, t.z)) return;
  for (let rad = 2 * r + 1; rad <= PARK_SEARCH; rad += 2) {
    for (let k = 0; k < 12; k++) {
      const a = t.heading + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 6, x = t.x + Math.cos(a) * rad, z = t.z + Math.sin(a) * rad;
      if (speedAt(nav, x, z) > 0 && (!region || regionAt(nav, x, z) === region) && !busy(x, z) && planRoute(nav, t, x, z).ok) return;
    }
  }
  // No free spot within PARK_SEARCH: it stays where it came out; idle, it gives way to a unit that needs the room (match.js makeRoom).
}
