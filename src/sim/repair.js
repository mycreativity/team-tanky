// Repair at the repair bay (t40; issue #242, wiki Spec-2026-12-17-repair-platform-design): a damaged unit drives to a repair bay (structures.js
// kind repairBay), in under its open frame, where the welding arms mend it at the kind's repairRate (default RULES.repair.rate) hp a second until
// it is full; then it drives off at the far end. Every hp costs money (repairCostPerHp), paid in step with the hp; out of money the unit waits on
// the bay. The doors of the HQ and the Workshop no longer repair. Pure JavaScript, no randomness; part of the match's step (build.js stepBuild calls
// stepRepair), so the page, the server and the bot run the same rules.
//
// The bay: s.bay = {seq, id, up, wreck} on the structure (structures.js addStructure). `seq` numbers the trips to it (the queue is in seq order), `id` the
// unit on it (one at a time: from the moment it rolls in until it rolls off), `up` the Mule upgrade under way {id, left (seconds), paid}, `wreck`
// {id, at} a wreck in its lane and since when. The bay works only finished, standing and with power (power.js): without power the arms stop, the unit
// on it and the queue wait, and it goes on by itself once the power is back.
//
// tank.repair = null | {seq, phase, k, at, building, upgrade, share (0..1 of a running upgrade), wait, roll, tries}:
//   phase 'go'   driving to its place in the queue behind the bay's entry (its back end; k 0 the first, the others in a line behind it)
//   phase 'in'   the first of the queue, the bay free: it drives in along the lane to the bay's middle
//   phase 'fix'  on the bay, standing: mended, then (a Mule sent with `upgrade`) upgraded
//   ('in' and 'out' are scripted rolls in a straight line along the lane at ROLL_SPEED (match.js does not drive it meanwhile))
//   phase 'out'  done: it rolls off at the bay's front end, its radius + 1 m clear of the frame (the bay is free for the next as soon as it starts)
//   phase 'park' then it drives to the nearest free spot off every bay's lane and its ways in and out (parkBusy); there the trip is over
// A unit on its way or on the bay stays in the open: it can be seen, shot at and fire itself. Any other order (move, attack, salvage, a job,
// deploy) ends the trip (endRepair): it keeps the health it has paid for. A unit never goes by itself.
// Which bay: of the side's finished, standing bays the one where it is done first: the drive there at its speed, plus the repairs and upgrades
// of those queued there before it; a bay without power counts as far away. Without a bay the order is refused 'bay'.
// The bay falls: the trips to it end where the units stand (its ruin blocks: the one on it drives out, structures.js), a running upgrade
// refunds the rest. A wreck left in the lane (a unit destroyed on it) is dragged aside by the arms after RULES.structure.repairBay.dragTime s,
// to the first free spot beside the bay (a 'wreckMoved', salvage.js).
//
// The Mule upgrade (orderUpgradeMule): the Mule takes its turn in the same queue, is mended first when hurt, then upgraded in
// RULES.structure.repairBay.upgradeTime s of powered work. The price (upgradeCost) is paid when the work starts (it waits on the bay without the
// money). If it leaves early, dies, or the bay falls, the share of the work not done is refunded (rounded down). Done: `t.upgraded` true for good,
// the event {type: 'muleUpgraded', id, side, x, z}. Only an upgraded Mule starts a turret (jobs.js orderBuild).

import { regionAt, nearestDrivable, speedAt } from '../world/navgrid.js';
import { baseDistance } from '../world/level.js';
import { SIM_DT, bodyRadius, planRoute, planStart } from './drive.js';
import { askPlan } from './plans.js';
import { RULES, repairRateOf, bodyRadiusOf, topSpeedOf } from './rules.js';
import { KINDS } from './kinds.js';
import { lifted, navOf } from './salvage.js';
import { STRUCTURES } from './structures.js';
import { endJobs } from './jobs.js';

const ENTRY = 2; // metres behind the bay's back end where the first of the queue stands (plus its radius)
const DOCK_NEAR = 4; // metres from that point at which it may drive in
const REPLAN_EVERY = 0.5; // seconds between two route searches of a waiting unit
const PARK_SEARCH = 48; // metres round the way off searched for a free spot to park a repaired unit
const RETRY_AFTER = 5; // seconds before a queued unit whose route search failed tries again
const ROLL_SPEED = 3; // m/s a unit rolls in under the frame and off it again (a scripted straight line along the lane)
const ROLL_TURN = 2; // rad/s it turns to the lane meanwhile
const PARK_TRIES = 6; // looks for a free spot after the roll out before it stays where it is
const WAIT = 16, WAIT_SEARCH = 36; // metres behind the bay's back end round which the queue waits, and how far round it a spot is looked for
const ENTRY_CLEAR = 14; // metres round the way in (beyond a unit's radius) where nobody waits
const CLEAR_AHEAD = 22; // metres beyond each end of a bay kept free of parked units (the way in and the way out)
const FAR = 1000; // seconds a bay without power counts extra when a unit picks one

const maxHp = (t) => RULES[t.kind].hp;
const inDoor = (t) => !!t.exit && !t.exit.arrived;
const rule = () => RULES.structure.repairBay;

/** A new bay's record (structures.js addStructure). */
export const createBay = () => ({ seq: 0, id: null, up: null, wreck: null });

/** The side's finished, standing repair bays, in id order. */
export const baysOf = (match, side) => match.structures.filter((s) => s.side === side && s.kind === 'repairBay' && !s.ruin && s.built >= 1);

/** The finished, standing repair bay with id `id`, or null. */
const liveBay = (match, id) => match.structures.find((s) => s.id === id && s.kind === 'repairBay' && !s.ruin && s.built >= 1) ?? null;

/** Whether `t` can be repaired at all: a unit on the ground (a helicopter is not, issue #265). */
const repairable = (t) => !KINDS[t.kind]?.air;

/** A point `u` metres along bay `s`'s heading from its middle. */
const along = (s, u) => ({ x: s.x + Math.cos(s.heading) * u, z: s.z + Math.sin(s.heading) * u });

/** The seconds of work the trips to bay `s` before `seq` still need (mending, upgrades). */
function workBefore(match, s, seq = Infinity) {
  let w = 0;
  for (const o of match.tanks) {
    const r = o.repair;
    if (o.hp <= 0 || !r || r.building !== s.id || r.phase === 'out' || r.phase === 'park' || r.seq >= seq) continue;
    w += (maxHp(o) - o.hp) / repairRateOf(o.kind) + (r.upgrade && !o.upgraded ? (s.bay.up?.id === o.id ? s.bay.up.left : rule().upgradeTime) : 0);
  }
  return w;
}

/** The bay where `t` is done first (see the header), or null without one. */
export function bayFor(match, t) {
  let best = null, score = Infinity;
  for (const s of baysOf(match, t.side)) {
    const v = Math.hypot(s.x - t.x, s.z - t.z) / topSpeedOf(t.kind) + workBefore(match, s) + (s.powered ? 0 : FAR);
    if (v < score - 1e-9) { best = s; score = v; }
  }
  return best;
}

/**
 * Queue place `k` of `t` at bay `s`: {raw, q} (q snapped to drivable ground of its region). k 0: ENTRY plus its radius behind the bay's back end, on its
 * middle line. The others wait at a spot of their own, kept until their turn (`t.repair.wait`, so a queue that moves on does not reshuffle): the
 * first free spot of rings round a point WAIT metres further back (drivable, in its region, off every building, out of the way in or out of every
 * bay, away from the way in, and clear of the other queued units' spots).
 */
function slot(match, t, s, k) {
  const r = bodyRadius(t), raw = along(s, -(s.length / 2 + r + ENTRY));
  const nav = navOf(match, t), start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0;
  if (k === 0) return { raw, q: nearestDrivable(nav, raw.x, raw.z, 6, region) ?? raw };
  if (!t.repair.wait) {
    const taken = match.tanks.filter((o) => o !== t && o.hp > 0 && o.repair?.wait && o.repair.building === s.id).map((o) => ({ ...o.repair.wait, r: bodyRadius(o) }));
    t.repair.wait = waitSpot(match, nav, region, s, t, taken);
  }
  return { raw: t.repair.wait, q: t.repair.wait };
}

/** The first free waiting spot for `t` at bay `s` (see slot), clear of `taken` [{x, z, r}]; the wait point itself when none is free. */
function waitSpot(match, nav, region, s, t, taken) {
  const r = bodyRadius(t), w = along(s, -(s.length / 2 + WAIT)), entry = along(s, -(s.length / 2 + ENTRY));
  const free = (x, z) => speedAt(nav, x, z) > 0 && (!region || regionAt(nav, x, z) === region) && Math.hypot(x - entry.x, z - entry.z) >= r + ENTRY_CLEAR
    && !match.structures.some((b) => !b.ruin ? baseDistance(b, x, z) < r + 1 || (STRUCTURES[b.kind]?.lane && inWay(b, x, z, r)) : baseDistance(b, x, z) < r + 1)
    && !taken.some((o) => Math.hypot(x - o.x, z - o.z) < r + o.r + 1);
  for (let rad = 0; rad <= WAIT_SEARCH; rad += 3) {
    const n = rad ? Math.max(6, Math.round((2 * Math.PI * rad) / 3)) : 1;
    for (let i = 0; i < n; i++) {
      const a = s.heading + Math.PI + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * (2 * Math.PI / n), x = w.x + Math.cos(a) * rad, z = w.z + Math.sin(a) * rad;
      if (free(x, z)) return { x, z };
    }
  }
  return w;
}

const queueIndex = (match, t) => {
  let k = 0;
  for (const o of match.tanks) if (o !== t && o.side === t.side && o.hp > 0 && o.repair?.phase === 'go' && o.repair.building === t.repair.building && o.repair.seq < t.repair.seq) k++;
  return k;
};

/** Plans the way to the unit's queue place; false when there is none. */
function goQueue(match, t, s) {
  t.repair.k = queueIndex(match, t);
  t.repair.at = match.time + REPLAN_EVERY;
  const { q } = slot(match, t, s, t.repair.k);
  if (Math.hypot(t.x - q.x, t.z - q.z) < 1.5) return true;
  return planRoute(navOf(match, t), t, q.x, q.z).ok;
}

/** Sends unit `t` to bay `s` (upgrade: a Mule to be upgraded there): {ok: true} or {ok: false, reason} (the route's). */
function send(match, t, s, upgrade = false) {
  t.repair = { seq: s.bay.seq++, phase: 'go', k: 0, at: 0, building: s.id, upgrade };
  t.repair.k = queueIndex(match, t);
  const { q } = slot(match, t, s, t.repair.k), nav = navOf(match, t);
  let r = Math.hypot(t.x - q.x, t.z - q.z) < 1.5 ? { ok: true } : planRoute(nav, t, q.x, q.z);
  if (!r.ok && t.repair.k > 0) { const a = slot(match, t, s, 0).q; r = planRoute(nav, t, a.x, a.z); } // its place in the line is not reachable now: towards the bay, the line is looked at again on the way
  if (r.ok) { endJobs(match, t); t.target = null; t.attackAngle = null; t.chase = null; t.pick = null; t.home = null; t.sight = null; t.fetch = null; if (t.wantDeploy) t.wantDeploy = false; } else t.repair = null;
  return r;
}

/** The side's live units among `ids` that may take a trip now (none in a door, lifting, towing or on a trip already), without repeats; `all` too. */
function takers(match, side, ids) {
  const all = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && repairable(t) && !all.includes(t)) all.push(t);
  }
  return { all, free: all.filter((t) => !inDoor(t) && !lifted(t) && !t.tow && !t.repair) };
}

/**
 * The side's units `ids` go for repair. {ok: true}, or {ok: false, reason}: 'ended' once match.result is set, 'invalid' (no such unit), 'bay' (the
 * side has no finished, standing repair bay), 'busy' (every one is in a door, lifting a wreck, loaded, or already on its way), 'full' (nobody is
 * damaged), 'money' (the side cannot pay one second of repair), else the first route's reason ('blocked' | 'unreachable').
 */
export function orderRepair(match, side, ids) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'invalid' };
  const { all, free } = takers(match, side, ids);
  if (!all.length) return { ok: false, reason: 'invalid' };
  if (!baysOf(match, side).length) return { ok: false, reason: 'bay' };
  if (!free.length) return { ok: false, reason: 'busy' };
  const hurt = free.filter((t) => t.hp < maxHp(t));
  if (!hurt.length) return { ok: false, reason: 'full' };
  const perSec = Math.max(...hurt.map((t) => repairRateOf(t.kind) * repairCostPerHp(t.kind)));
  if (match.money[side] < perSec) return { ok: false, reason: 'money' };
  let refused = null, any = false;
  for (const t of hurt.sort((a, b) => a.hp / maxHp(a) - b.hp / maxHp(b) || a.id - b.id)) { // the most hurt first in the queue
    const r = send(match, t, bayFor(match, t));
    if (r.ok) any = true; else refused ??= r.reason;
  }
  return any ? { ok: true } : { ok: false, reason: refused };
}

/**
 * The side's Mules `ids` go to a repair bay to be upgraded (mended first when hurt). {ok: true}, or {ok: false, reason}: 'ended', 'invalid' (no such
 * Mule), 'bay' (no finished, standing bay), 'done' (every one is upgraded already), 'busy' (every one is on a trip, in a door or loaded), 'money'
 * (the side cannot pay the upgrade now; it is paid when the work starts), else the route's reason.
 */
export function orderUpgradeMule(match, side, ids) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'invalid' };
  const { all, free } = takers(match, side, ids);
  const mules = all.filter((t) => t.kind === 'salvage');
  if (!mules.length) return { ok: false, reason: 'invalid' };
  if (!baysOf(match, side).length) return { ok: false, reason: 'bay' };
  const want = mules.filter((t) => !t.upgraded);
  if (!want.length) return { ok: false, reason: 'done' };
  if (match.money[side] < rule().upgradeCost) return { ok: false, reason: 'money' };
  let refused = null, any = false;
  for (const t of want) {
    if (!t.repair) continue;
    if (t.repair.phase === 'park') { endRepair(match, t); endDrive(t); } // just mended, looking for a place to stop: free for the upgrade trip (below)
    else if (t.repair.phase === 'out') { t.repair.next = 'upgrade'; any = true; } // rolling off the bay: it goes back in line for the upgrade once out of the lane (roll)
    else { t.repair.upgrade = true; any = true; } // on its way to be mended already: upgraded there too
  }
  const go = all.filter((t) => t.kind === 'salvage' && !t.upgraded && !inDoor(t) && !lifted(t) && !t.tow && !t.repair);
  if (!go.length && !any) return { ok: false, reason: 'busy' };
  for (const t of go) {
    const r = send(match, t, bayFor(match, t), true);
    if (r.ok) any = true; else refused ??= r.reason;
  }
  return any ? { ok: true } : { ok: false, reason: refused };
}

/** Money per hp of mending a unit of `kind`, a whole number: its price times costShare over its hp, rounded down (a Jackal 590). */
export const repairCostPerHp = (kind) => Math.max(0, Math.floor(RULES.cost[kind] * RULES.repair.costShare / RULES[kind].hp));

/**
 * What mending a unit of `kind` from `from` hp to `to` hp costs, a whole number (issue #32: money is an integer). Hp mend in fractions
 * of a step, so the price of the hp so far is rounded and a step pays the difference: the steps of a repair add up to exactly
 * the price of its whole stretch, never more than a unit off repairCostPerHp x hp.
 */
export const repairCharge = (kind, from, to) => Math.round(to * repairCostPerHp(kind)) - Math.round(from * repairCostPerHp(kind));

/** What mending unit `t` from its hp to full costs (the sum of its steps' charges). */
export const repairCost = (t) => repairCharge(t.kind, t.hp, maxHp(t));

/** What the next step of mending unit `t` costs (below it, the unit waits for money). */
export const repairStepCost = (t) => repairCharge(t.kind, t.hp, Math.min(maxHp(t), t.hp + repairRateOf(t.kind) * SIM_DT));

/** A running upgrade on bay `s` stops: the share of the work not done comes back. */
function dropUpgrade(match, s) {
  const up = s.bay.up;
  if (!up) return;
  s.bay.up = null;
  if (up.paid > 0) match.money[s.side] += Math.floor(up.paid * Math.max(0, up.left) / rule().upgradeTime);
}

/** Ends unit `t`'s trip (an order, a job, its death): it keeps the health it paid for; a running upgrade refunds the rest; the bay is free. */
export function endRepair(match, t) {
  const r = t.repair;
  if (!r) return;
  t.repair = null;
  const s = match.structures.find((k) => k.id === r.building);
  if (!s?.bay) return;
  if (s.bay.up?.id === t.id) dropUpgrade(match, s);
  if (s.bay.id === t.id) s.bay.id = null;
}

/** One step for every bay (the unit on it, the wreck in its lane) and every unit on a trip. */
export function stepRepair(match) {
  for (const s of match.structures) if (s.kind === 'repairBay' && s.bay) stepBay(match, s);
  for (const t of match.tanks) {
    if (t.hp <= 0) continue;
    const r = t.repair;
    if (!r) continue;
    const s = liveBay(match, r.building);
    if (!s) { endRepair(match, t); continue; } // its bay fell: it stops where it is
    if (r.phase === 'go') stepGo(match, t, s);
    else if (r.phase === 'in' || r.phase === 'out') roll(match, t, s);
    else if (r.phase === 'park') stepPark(match, t);
  }
}

function stepGo(match, t, s) {
  const r = t.repair, k = queueIndex(match, t), a = slot(match, t, s, 0).raw;
  if (k === 0 && s.bay.id === null && Math.hypot(t.x - a.x, t.z - a.z) <= DOCK_NEAR) { // its turn: it rolls in
    if (laneBusy(match, t, s)) return;
    s.bay.id = t.id;
    startRoll(match, t, 'in', { x: s.x, z: s.z });
    return;
  }
  if ((k === r.k && t.path) || match.time < r.at) return;
  const q = slot(match, t, s, k).q;
  if (!t.path && Math.hypot(t.x - q.x, t.z - q.z) < 1.5) { r.k = k; return; } // already at its place
  if (askPlan(match, t) && !goQueue(match, t, s) && !t.path) r.at = match.time + RETRY_AFTER;
}

/** Whether a unit or a wreck other than `t` stands on the lane of bay `s` (the roll in waits for it). */
function laneBusy(match, t, s) {
  const lane = STRUCTURES[s.kind].lane;
  const on = (o, r) => baseDistance(s, o.x, o.z) < r && Math.abs(-(o.x - s.x) * Math.sin(s.heading) + (o.z - s.z) * Math.cos(s.heading)) < lane + r;
  return match.tanks.some((o) => o !== t && o.hp > 0 && !KINDS[o.kind]?.air && on(o, bodyRadius(o))) || match.wrecks.some((w) => on(w, bodyRadius(w)));
}

/** Starts the scripted roll of `t` (phase 'in' to the bay's middle, 'out' beyond its front end) in a straight line at ROLL_SPEED. */
function startRoll(match, t, phase, to) {
  endDrive(t);
  t.repair.phase = phase;
  t.repair.roll = { x0: t.x, z0: t.z, x1: to.x, z1: to.z, s: 0, len: Math.hypot(to.x - t.x, to.z - t.z) };
}

function endDrive(t) {
  t.path = null; t.dest = null; t.speed = 0; t.stranded = null; t.groupSlot = null;
}

/** One step of a roll: the unit moves along it (match.js does not drive it meanwhile), turning to it; at its end 'in' becomes 'fix', 'out' becomes 'park'. */
function roll(match, t, s) {
  const r = t.repair, w = r.roll;
  if (!w) { r.phase = r.phase === 'in' ? 'fix' : 'park'; return; }
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret;
  w.s = Math.min(w.len, w.s + ROLL_SPEED * SIM_DT);
  const k = w.len > 1e-9 ? w.s / w.len : 1, turretOff = t.turret - t.heading;
  t.x = w.x0 + (w.x1 - w.x0) * k; t.z = w.z0 + (w.z1 - w.z0) * k;
  t.speed = w.s < w.len ? ROLL_SPEED : 0;
  if (w.len > 1e-9) { // the hull turns to the lane (a unit in the bay faces along it)
    const want = Math.atan2(w.z1 - w.z0, w.x1 - w.x0), d = Math.atan2(Math.sin(want - t.heading), Math.cos(want - t.heading)), step = ROLL_TURN * SIM_DT;
    t.heading = Math.abs(d) <= step ? want : t.heading + Math.sign(d) * step;
    if (!t.deploy) t.turret = t.heading + turretOff;
  }
  if (w.s < w.len) return;
  r.roll = null; t.speed = 0;
  if (r.phase === 'in') r.phase = 'fix';
  else {
    if (r.next === 'upgrade' && !t.upgraded && send(match, t, s, true).ok) return; // an upgrade ordered while it rolled off: back in line at this bay
    t.repair = r; r.phase = 'park'; r.at = 0; r.next = undefined; // (a failed send cleared t.repair: it parks as after any trip)
  }
}

/** After the roll out: it drives to a free spot off every bay's lane and its ways in and out; there the trip is over. */
function stepPark(match, t) {
  const r = t.repair;
  if (t.path || match.time < r.at) return;
  if (!parkBusy(match, t, t.x, t.z)) { t.repair = null; return; }
  r.at = match.time + REPLAN_EVERY;
  if (!askPlan(match, t)) return;
  r.tries = (r.tries ?? 0) + 1;
  if (r.tries > PARK_TRIES || !park(match, t)) t.repair = null; // nowhere to go (or it never got there): it stays, and gives way when asked (match.js)
}

/** Bay `s`'s step: who is on it, the mending and the upgrade (powered only), the wreck in its lane. */
function stepBay(match, s) {
  const b = s.bay;
  if (s.ruin) { dropUpgrade(match, s); b.id = null; b.wreck = null; return; }
  const t = b.id === null ? null : match.tanks.find((k) => k.id === b.id && k.hp > 0) ?? null;
  if (b.id !== null && !(t && t.repair?.building === s.id && (t.repair.phase === 'in' || t.repair.phase === 'fix'))) { b.id = null; }
  if (b.up && !(t && b.up.id === t.id)) dropUpgrade(match, s); // the Mule died or left
  dragWreck(match, s);
  if (!t || t.repair?.phase !== 'fix' || !s.powered || s.built < 1) return;
  const max = maxHp(t);
  if (t.hp < max - 1e-9) {
    const dHp = Math.min(repairRateOf(t.kind) * SIM_DT, max - t.hp), cost = repairCharge(t.kind, t.hp, t.hp + dHp);
    if (match.money[t.side] < cost) return; // no money: it waits on the bay
    match.money[t.side] -= cost;
    if (match.stats) match.stats[t.side].repairSpent += cost;
    t.hp += dHp;
    if (t.hp >= max - 1e-9) t.hp = max;
    return;
  }
  if (t.repair.upgrade && t.kind === 'salvage' && !t.upgraded) {
    if (!b.up) {
      const cost = rule().upgradeCost;
      if (match.money[t.side] < cost) return; // it waits for the money
      match.money[t.side] -= cost;
      if (match.stats) match.stats[t.side].spent += cost;
      b.up = { id: t.id, left: rule().upgradeTime, paid: cost };
      match.events.push({ type: 'muleUpgrading', id: t.id, side: t.side, building: s.id });
    }
    b.up.left -= SIM_DT;
    t.repair.share = Math.max(0, Math.min(1, 1 - b.up.left / rule().upgradeTime)); // the bar over the Mule (protocol.js)
    if (b.up.left > 1e-9) return;
    b.up = null;
    t.upgraded = true;
    match.events.push({ type: 'muleUpgraded', id: t.id, side: t.side, x: t.x, z: t.z });
  }
  leave(match, t, s);
}

/** Done: `t` rolls off at the bay's front end; the bay is free at once (the next rolls in behind it). */
function leave(match, t, s) {
  s.bay.id = null;
  startRoll(match, t, 'out', along(s, s.length / 2 + bodyRadius(t) + 1));
}

/** A wreck in the lane of bay `s` (its centre on the footprint) is dragged aside after dragTime s, to the first free spot beside the bay. */
function dragWreck(match, s) {
  const b = s.bay, w = match.wrecks.find((k) => baseDistance(s, k.x, k.z) <= 0);
  if (!w) { b.wreck = null; return; }
  if (b.wreck?.id !== w.id) { b.wreck = { id: w.id, at: match.time }; return; }
  if (match.time - b.wreck.at < rule().dragTime) return;
  const r = bodyRadiusOf(w.kind), nav = match.nav;
  const busy = (x, z) => match.tanks.some((o) => o.hp > 0 && Math.hypot(x - o.x, z - o.z) < r + bodyRadius(o) + 0.5)
    || match.wrecks.some((o) => o !== w && Math.hypot(x - o.x, z - o.z) < r + bodyRadiusOf(o.kind) + 0.5)
    || match.structures.some((o) => baseDistance(o, x, z) < r + 0.5);
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  for (const off of [1.5, 4, 7]) for (const v of [1, -1]) for (const u of [0, -3, 3]) {
    const across = v * (s.width / 2 + r + off), x = s.x + c * u - n * across, z = s.z + n * u + c * across;
    if (speedAt(nav, x, z) > 0 && !busy(x, z)) {
      w.x = x; w.z = z; (match.wreckMoved ??= new Set()).add(w); b.wreck = null;
      return;
    }
  }
}

/** Whether a unit of radius `r` at (x, z) stands in the way in or out of bay `s`: within CLEAR_AHEAD metres beyond either end, nearer its middle line than the lane plus `r`. */
function inWay(s, x, z, r) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading), dx = x - s.x, dz = z - s.z;
  const u = Math.abs(dx * c + dz * n) - s.length / 2, v = Math.abs(-dx * n + dz * c);
  return u > -1 && u < CLEAR_AHEAD && v < STRUCTURES[s.kind].lane + r + 2;
}

/** Whether (x, z) is no place for `t` to stop: on another unit or a wreck, on a bay's lane or in its way in or out. */
function parkBusy(match, t, x, z) {
  const r = bodyRadius(t);
  return match.tanks.some((o) => o !== t && o.hp > 0 && !KINDS[o.kind]?.air && Math.hypot(x - o.x, z - o.z) < r + bodyRadius(o) + 0.5)
    || match.wrecks.some((w) => Math.hypot(x - w.x, z - w.z) < r + bodyRadius(w) + 0.5)
    || match.structures.some((s) => STRUCTURES[s.kind]?.lane && !s.ruin && (baseDistance(s, x, z) < r || inWay(s, x, z, r)));
}

/** Plans `t`'s way to the nearest free spot (parkBusy) within PARK_SEARCH metres; false without one. */
function park(match, t) {
  const r = bodyRadius(t), nav = navOf(match, t), start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0;
  for (let rad = 2 * r + 1; rad <= PARK_SEARCH; rad += 2) {
    for (let k = 0; k < 12; k++) {
      const a = t.heading + (k % 2 ? -1 : 1) * Math.ceil(k / 2) * Math.PI / 6, x = t.x + Math.cos(a) * rad, z = t.z + Math.sin(a) * rad;
      if (speedAt(nav, x, z) > 0 && (!region || regionAt(nav, x, z) === region) && !parkBusy(match, t, x, z) && planRoute(nav, t, x, z).ok) return true;
    }
  }
  return false;
}

/** The upgrade share done (0..1) of Mule `t` on a bay now, or 0 (the bay's line, the protocol). */
export function upgradeShare(match, t) {
  const s = t.repair ? match.structures.find((k) => k.id === t.repair.building) : null;
  return s?.bay?.up?.id === t.id ? Math.max(0, Math.min(1, 1 - s.bay.up.left / rule().upgradeTime)) : 0;
}
