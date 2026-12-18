// The salvage tank: a gunless tank that tows wrecks home to its HQ for money. Pure JavaScript
// (no DOM, no Three.js), part of the match's step (src/sim/match.js), so the page, the server and
// the bot run the same rules. No randomness. The values are RULES.salvage (rules.js).
//
// Pickup is a timed phase (RULES.salvage.liftTime): the tank stops, its crane turns to the wreck, then `tow.lift` (0..1,
// absent once done) runs: the wreck leaves match.wrecks at once, hangs from the hook and swings round the tank (the shorter way, never through the hull) from where it lay to the tow
// point behind the tank (smoothstep over the middle LIFT_SWING of the time), so its pose never jumps; the view draws the
// hook going down, the cable and the rise from `lift`. Delivery goes through the HQ's salvage door
// (doors.js): the loaded tank drives to the point APPROACH m in front of it, the door opens, the tank rolls
// in with its wreck (build.js stepExit moves it, `tank.exit.door`, `enter`), the side is paid when the wreck is wholly
// inside (finishDock), the wreck is gone, the tank (hidden inside) turns round and drives out sideways, the door closes.
// One tank at a time (the HQ record's dockId); the others wait outside. Without a finished HQ there is nowhere to bring
// scrap: no Mule fetches any (orderSalvage refuses 'locked', auto mode waits) and one with a load keeps it until an HQ stands.
//
// A salvage tank (kind 'salvage') takes three orders: orderSalvage (fetch this wreck), orderAuto
// (switch automatic mode) and a plain move order (which turns auto off and drops the claim).
//   - Fetching: `fetch` holds the wreck's id. Within touching distance of it (plus pickupSlack)
//     the wreck leaves match.wrecks (the grid cells it blocked drive again) and becomes the tank's
//     `tow`: a wreck record that trails the tank like a trailer (towPoint at pick-up, then `trail`: pulled after the crane's hook at a fixed distance, so it lags in turns). The tank then drives to the
//     delivery point at the front of its HQ by itself, at towSpeedFactor of its speed.
//   - Delivery: inside the HQ, the side is paid
//     wreckValue (the wreck kind's wreckOwn share of its price for an own wreck, wreckEnemy for an enemy's; default ownShare, enemyShare),
//     match.stats counts it and the tank is free. A free tank at the base waits there. A loaded
//     tank that stands idle outside the zone (a move order, a give-up) drives home again.
//   - Killed while loaded: the load drops where it hung (dropTow), a wreck again, nobody is paid.
//   - A wreck that is gone (taken by the other side's salvage tank first) clears the claim.
// Wrecks do not stop a salvage tank (salvageNav: the grid without wrecks, for its routes and its
// driving; other tanks still see them as blocking). A driving salvage tank whose body overlaps a
// wreck (not the one it fetches) shoves it away at RULES.salvage.pushSpeed and slows to pushSlow of
// its speed (`pushing`); a wreck never goes onto blocked ground or a base, and is re-blocked on the
// grid and announced every PUSH_EVERY s: {type: 'wreckMoved', wreck, x, z}.
// Every other unit pushes aside what it is strong enough for: src/sim/push.js (issue #257).
// Issue #147: a tank that wrecks alone cut off from its own base (walled) drives and shoves like a salvage tank until it is out.
// Events: {type: 'towed', id, wreck, side, kind} (id: the salvage tank, side its side, kind the
// wreck's), {type: 'salvaged', id, side, wreck, kind, value}, {type: 'dropped', id, wreck, x, z, wreckSide, kind, heading, turret}
// (the page puts the wreck back on the ground from it).
//
// Automatic mode (`auto`): every AUTO_EVERY s of match time (`autoAt`) an idle tank (no load, no
// claim, no path) picks the wreck with the most value per distance (wreckValue / (metres + VALUE_DISTANCE); neutral scrap included) that no other live salvage tank of its side has claimed
// and that has no live enemy tank within dangerRange (both sides see the whole island); a wreck
// with no route is skipped for skipTime s (`skip`: wreck id -> match time, decision memory only,
// not in snapshots; at most MAX_SEARCHES route searches per decision). With none it
// waits at the base. While fetching, the claim is dropped (and the tank goes home) when an enemy
// comes within dangerRange of the wreck.

import { baseDistance } from '../world/level.js';
import { TANK_RADIUS, blockCircle, nearestDrivable, regionAt, relabelRegions, segmentClear, speedAt, cellIndex } from '../world/navgrid.js';
import { homePoint, homeRegion } from './match.js';
import { SIM_DT, bodyRadius, leaveBlocked, planRoute, planStart, stopSoon } from './drive.js';
import { askPlan } from './plans.js';
import { visibleTo } from './vision.js';
import { RULES, bodyRadiusOf, damageSlowOf, hurtShare, pushesAll, wreckShareOf } from './rules.js';
import { canPushAny, onPlan, plough, pushGround, pushNav } from './push.js';
import { LANE_CLEAR } from './build.js';
import { doorIndex, doorPlane } from './doors.js';
import { finishedOf, moveSeen, wreckKnown } from './structures.js';
import { endJobs } from './jobs.js';
import { endRepair } from './repair.js';

export const AUTO_EVERY = 0.5; // seconds of match time between two automatic decisions of a tank
const VALUE_DISTANCE = 20; // metres added to a wreck's distance when auto mode ranks wrecks by value per distance (so a wreck at the tank's feet does not win by dividing by almost nothing)
const MAX_SEARCHES = 3; // route searches in one automatic decision
const TOW_GAP = 0.6; // metres between the tank's body and its load
const PUSH_EVERY = 0.25; // seconds of match time between two re-blocks of the grid and 'wreckMoved' events
const DROP_SNAP = 6; // metres a dropped wreck may move to reach drivable ground
const SALVAGE_DOOR = doorIndex('hq', 'salvage');
const HOME_NEAR = 12; // metres from the HQ's centre within which a Mule without a load is home
export const APPROACH = 8; // metres in front of the salvage door where a loaded tank turns in
const DOCK_NEAR = 6; // metres from that point at which a loaded tank may start its trip through the door
const UNLOAD_WAIT = 0.6; // seconds a tank stands inside before it drives out
const OUT_SIDE = 5; // metres along the wall the tank leaves to, clear of the next one waiting in front of the door
const CRANE_ALIGN = 0.4; // rad: the lift starts once the crane points this close to the wreck (or after MAX_AIM s)
const MAX_AIM = 3;
const BACK_RUN = 4; // metres before the load's tow distance at which a fetching tank stops, turns its back to the wreck and reverses the last stretch (owner 2026-12-08)
const BACK_SHARE = 0.5; // the reverse's speed: this share of the forward ground speed (terrain, speedFactor and damage count as in drive.js)
const BACK_TURN = 2.4; // rad/s the hull turns in place to face away from the wreck
const BACK_ALIGNED = 0.12; // rad: reversing starts once the back points this close to the wreck
const BACK_TIMEOUT = 10; // seconds of backing after which the old front pick-up is used (a blocked approach)
const SWING_SPEED = 8; // m/s: the most the swinging wreck moves at
const LIFT_LAG = 0.15, LIFT_SWING = 0.75; // the lift's shares: the hook goes down and takes up the slack, then the swing, then it settles

/** The grid a salvage tank plans and drives on: the level as built (props, sea, bases) with no wrecks on it. */
export function salvageNav(match) {
  if (!match.navS) {
    const { nav } = match;
    match.navS = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length), wreckFree: true };
    relabelRegions(match.navS);
  }
  return match.navS;
}

/**
 * Issue #147: true for a tank (not a salvage tank) that wrecks alone cut off from its own base: where it plans from and its
 * base lie in different regions of the grid (or it stands so deep in wreck footprints that it has no start at all), but in
 * the same region of the grid without wrecks (salvageNav). Decided on demand for every order (navOf). A route planned on
 * the grid without wrecks marks the tank `overWrecks` (drive.js planRoute): until that route ends it drives like a salvage
 * tank (driveNav, the body view without wrecks, push), so it does not switch grids halfway when one gap opens.
 */
export function walled(match, t) {
  if (pushesAll(t.kind) || !match.level.bases?.length) return false;
  const bs = baseStarts(match, t.side);
  const reg = (nav, p) => (p ? regionAt(nav, p.x, p.z) : 0);
  const a = reg(match.nav, planStart(match.nav, t));
  if (!bs.b || a === bs.b) return false;
  const s = salvageNav(match), as = reg(s, planStart(s, t));
  return as !== 0 && as === bs.bs;
}

/** The regions of side's home (match.js homeRegion) on both grids, {b, bs}, once per match step (match.wallBase: not state, never sent). */
function baseStarts(match, side) {
  if (match.wallBase?.time !== match.time) match.wallBase = { time: match.time, sides: {} };
  const c = match.wallBase.sides;
  if (!(side in c)) {
    c[side] = { b: homeRegion(match, match.nav, side), bs: homeRegion(match, salvageNav(match), side) };
  }
  return c[side];
}

const YARD_R = 40; // metres round its own home within which a tank whose way out only wrecks block may plan over them (#147)

/**
 * Plans tank t to (x, z) on `nav` (navOf); a tank in its own yard whose goal only wrecks cut off (the base mouth sealed,
 * the tank and the base on the same side of it, so not walled) plans over the wrecks instead (#147). planRoute's result.
 */
export function planOut(match, t, x, z, nav = navOf(match, t)) {
  const pushes = nav === match.nav && !pushesAll(t.kind) && canPushAny(match, t); // issue #257; its grid (pushNav) is only made when it is needed
  const onto = pushes && speedAt(nav, x, z) <= 0 && speedAt(salvageNav(match), x, z) > 0 && speedAt(pushNav(match, t), x, z) > 0; // sent onto a wreck it can push
  const r = planRoute(nav, t, x, z);
  if (r.ok && onto && pushOnto(pushNav(match, t), t, x, z)) return { ok: true, dest: { x, z } };
  if (r.ok || nav !== match.nav || pushesAll(t.kind)) return r;
  if (pushes) { const p = planRoute(pushNav(match, t), t, x, z); if (p.ok) return p; }
  if (r.reason !== 'unreachable') return r;
  if (!match.level.bases?.length) return r;
  const home = homePoint(match, t.side);
  if (Math.hypot(t.x - home.x, t.z - home.z) > YARD_R) return r;
  const o = planRoute(salvageNav(match), t, x, z);
  return o.ok ? o : r;
}

/** The route `t` just got ends beside the wreck at (x, z): on to it in a straight line over `over` (push.js pushNav), or a route through wrecks there. Whether it goes. */
function pushOnto(over, t, x, z) {
  const last = t.path?.[t.path.length - 1];
  if (!last || !segmentClear(over, last, { x, z })) return planRoute(over, t, x, z).ok;
  t.path.push({ x, z }); t.dest = { x, z }; t.overWrecks = 'push';
  return true;
}

/** The grid tank `t` plans on (an order, a chase): the grid without wrecks for a kind that pushes them all (the Mule, the Rhino) and a walled one. */
export const navOf = (match, t) => (pushesAll(t.kind) || walled(match, t) ? salvageNav(match) : match.nav);

/** The grid tank `t` drives on this step: that of its route (overWrecks, see walled). */
export const driveNav = (match, t) => (t.overWrecks === 'push' && t.path ? pushNav(match, t) : pushesAll(t.kind) || (t.overWrecks && t.path) ? salvageNav(match) : match.nav);

/** True for a wreck a salvage tank may claim: a tank's wreck or neutral scrap (side null). */
export function salvageable(w) {
  return Number.isFinite(RULES.cost[w.kind]) || w.kind in RULES.scrap;
}

/** Where the load hangs at pick-up: straight behind the tank, its front a TOW_GAP behind the hook (see towing). */
export function towPoint(tank, wreckKind) {
  const d = bodyRadius(tank) + RULES.salvage.hookReach + bodyRadiusOf(wreckKind) + TOW_GAP;
  return { x: tank.x - Math.cos(tank.heading) * d, z: tank.z - Math.sin(tank.heading) * d };
}

/** The money `side` gets for delivering `wreck`. */
export function wreckValue(wreck, side) {
  if (wreck.side === null) return RULES.scrap[wreck.kind]; // neutral scrap: a fixed value for either side
  return Math.round(RULES.cost[wreck.kind] * wreckShareOf(wreck.kind, wreck.side === side));
}

/** Where a Mule without a load waits: in front of the HQ `hq`, on drivable ground of its region. */
function waitPoint(match, hq) {
  const { nav } = match, front = hq.length / 2 + 4;
  const fx = hq.x + Math.cos(hq.heading) * front, fz = hq.z + Math.sin(hq.heading) * front;
  return nearestDrivable(nav, fx, fz, 8, homeRegion(match, nav, hq.side)) ?? nearestDrivable(nav, fx, fz, 8) ?? { x: fx, z: fz };
}

const liveSalvage = (match, side, id) => {
  const t = match.tanks.find((k) => k.id === id);
  return t && t.side === side && t.hp > 0 && t.kind === 'salvage' && !(t.exit && !t.exit.arrived) ? t : null; // not while it drives out
};

/** Whether the tank is in the lift phase: it takes no orders until the wreck hangs behind it. */
export const lifted = (t) => t.tow?.lift !== undefined;
/** Whether the side's live tank `id` is in the lift phase. */
export const isLifting = (match, side, id) => {
  const t = match.tanks.find((k) => k.id === id);
  return !!t && t.side === side && t.hp > 0 && lifted(t);
};

/**
 * The side's salvage tanks `ids` without a load fetch wreck `wreckId`. {ok: true}, or
 * {ok: false, reason}: 'ended' once match.result is set, 'invalid' (no such tank, or the wreck is
 * not a wreck to salvage), 'locked' (the side has no finished HQ to bring it to), else the reason of the first route refused ('blocked' | 'unreachable').
 */
export function orderSalvage(match, side, ids, wreckId) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'invalid' };
  const tanks = [];
  for (const id of ids) {
    const t = liveSalvage(match, side, id);
    if (t && t.tow === null && !tanks.includes(t)) tanks.push(t);
  }
  const wreck = match.wrecks.find((w) => w.id === wreckId);
  if (!tanks.length && ids.some((id) => isLifting(match, side, id))) return { ok: false, reason: 'busy' };
  if (!tanks.length || !wreck || !salvageable(wreck)) return { ok: false, reason: 'invalid' };
  if (!finishedOf(match, side, 'hq')) return { ok: false, reason: 'locked' };
  let refused = null, any = false;
  for (const t of tanks) {
    const r = planRoute(salvageNav(match), t, wreck.x, wreck.z);
    if (r.ok) { endJobs(match, t); t.fetch = wreckId; t.auto = false; any = true; t.back = null; t.backTried = false;
      endRepair(match, t); } else refused ??= r.reason;
  }
  return any ? { ok: true } : { ok: false, reason: refused };
}

/** Sets automatic mode on the side's live salvage tanks in `ids`: {ok: true, ids} (those tanks) or {ok: false, reason: 'ended' | 'invalid'}. */
export function orderAuto(match, side, ids, on) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids) || typeof on !== 'boolean') return { ok: false, reason: 'invalid' };
  const set = [];
  for (const id of ids) {
    const t = liveSalvage(match, side, id);
    if (t && !set.includes(t) && !lifted(t)) { t.auto = on; set.push(t); }
  }
  if (set.length) return { ok: true, ids: set.map((t) => t.id) };
  return { ok: false, reason: ids.some((id) => isLifting(match, side, id)) ? 'busy' : 'invalid' };
}

/** The grid as built plus a block for every wreck (see the header: a wreck leaving gives its cells back). */
export function reblockWrecks(match, relabel = relabelRegions) {
  const { nav } = match;
  nav.speed.set(nav.baseSpeed);
  for (const w of match.wrecks) blockCircle(nav, w.x, w.z, bodyRadiusOf(w.kind) + TANK_RADIUS);
  relabel(nav);
}

/**
 * A destroyed tank's load goes back among the wrecks (see the header), on ground of the tank's own region: near a slope the
 * nearest drivable cell may lie above it, where nobody can fetch the load. Call relabelRegions after.
 */
export function dropTow(match, tank) {
  const w = tank.tow;
  if (!w) return;
  const { nav } = match;
  let region = regionAt(nav, tank.x, tank.z), regions = nav.region; // its own wreck blocks the cell by now, the label is still the old one
  if (!region) { // it stood among wrecks, which do not stop a Mule: its region on the grid without them
    const free = salvageNav(match), start = planStart(free, tank);
    regions = free.region;
    region = start ? regionAt(free, start.x, start.z) : 0;
  }
  const p = nearestDrivable(nav, w.x, w.z, DROP_SNAP, region, regions) ?? { x: tank.x, z: tank.z };
  tank.tow = null; tank.liftFrom = null;
  delete w.lift; // a wreck dropped mid-lift lies where it hung
  match.wrecks.push({ ...w, x: p.x, z: p.z, ...(w.seen && { seen: w.seen.map((k, side) => side === tank.side || (k && visibleTo(match, side, p.x, p.z))) }) }); // the tank's side sees where it drops it, the other only if it sees the spot
  blockCircle(nav, p.x, p.z, bodyRadiusOf(w.kind) + TANK_RADIUS);
  match.events.push({ type: 'dropped', id: tank.id, wreck: w.id, x: p.x, z: p.z, wreckSide: w.side, kind: w.kind, heading: w.heading, turret: w.turret });
}

/** One step for every live salvage tank, in id order (see the header). */
export function stepSalvage(match) {
  for (const t of match.tanks) {
    if (t.hp <= 0 || t.kind !== 'salvage') continue;
    if (t.exit && !t.exit.arrived) { // moved by build.js (the bay, the salvage door)
      if (t.tow) trail(t);
      if (t.exit.bay) t.autoAt = match.time + AUTO_EVERY; // story 15: a new Mule (Automatic) decides AUTO_EVERY after it has left the bay
      continue;
    }
    if (t.fetch === null) t.backTried = false;
    if (t.fetch === null || (t.path && !t.backTried)) t.back = null; // a new order ends the reverse
    if (t.fetch !== null) fetching(match, t);
    if (t.tow) towing(match, t);
    else if (t.auto && t.fetch === null && !t.repair && !t.jobs?.length) automatic(match, t);
    push(match, t);
  }
  const ground = pushGround(match);
  for (const t of match.tanks) { // issue #147: a tank on a route over wrecks shoves them; any other pushes what it is strong enough for (push.js)
    if (t.kind === 'salvage') continue;
    if (t.hp <= 0 || (t.exit && !t.exit.arrived)) t.pushing = false;
    else if (t.overWrecks === true && t.path && !pushesAll(t.kind)) push(match, t);
    else plough(ground, t); // issue #257
  }
  const moved = match.wreckMoved;
  if (moved?.size && match.time >= (match.pushAt ?? 0)) {
    match.pushAt = match.time + PUSH_EVERY;
    reblockWrecks(match);
    for (const k of match.tanks) if (k.hp > 0 && !pushesAll(k.kind)) leaveBlocked(navOf(match, k), k); // a footprint may have grown under it
    for (const w of moved) moveSeen(match, w);
    for (const w of moved) if (match.wrecks.includes(w)) match.events.push({ type: 'wreckMoved', wreck: w.id, x: w.x, z: w.z });
    moved.clear();
  }
}

/** A driving salvage tank shoves the wrecks its body overlaps (see the header). */
function push(match, t) {
  t.pushing = false;
  if (t.speed <= 0 && !t.back) return; // a reversing Mule shoves too
  for (const w of match.wrecks) {
    const dx = w.x - t.x, dz = w.z - t.z, d = Math.hypot(dx, dz);
    if (w.id === t.fetch || d >= bodyRadius(t) + bodyRadius(w)) continue;
    t.pushing = RULES.salvage.pushSlow;
    shove(match, w, d > 1e-6 ? Math.atan2(dz, dx) : t.heading, t);
  }
}

const SHOVE_TURNS = [0, 0.9, -0.9, Math.PI / 2, -Math.PI / 2]; // radians off straight away from the tank, tried in order

/** Moves wreck w one step along `away` (or round it): onto drivable ground, preferably clear of the other wrecks. */
function shove(match, w, away, pusher) {
  const ground = pushGround(match), nav = ground.nav, step = RULES.salvage.pushSpeed * SIM_DT, r = bodyRadius(w);
  const free = (x, z) => match.wrecks.every((o) => o === w || Math.hypot(x - o.x, z - o.z) >= (r + bodyRadius(o)) * 0.8);
  const onTank = (x, z) => match.tanks.some((k) => k !== pusher && k.hp > 0 && !pushesAll(k.kind) && Math.hypot(x - k.x, z - k.z) < r + bodyRadius(k));
  const wet = (x, z) => nav.mud[cellIndex(nav, x, z)] === 255; // ponds and standing water
  const walls = (x, z) => match.structures.some((b) => { const d = baseDistance(b, x, z); return d < r && d < baseDistance(b, w.x, w.z); }); // further into a building or a ruin (#257)
  let fallback = null;
  for (const a of SHOVE_TURNS) {
    const x = w.x + Math.cos(away + a) * step, z = w.z + Math.sin(away + a) * step;
    if (speedAt(nav, x, z) <= 0 || wet(x, z) || onTank(x, z) || walls(x, z) || onPlan(ground.planned, w, x, z)) continue;
    if (free(x, z)) { fallback = { x, z }; break; }
    fallback ??= { x, z }; // a crowd: overlapping wrecks beat a deadlock
  }
  if (!fallback) return;
  w.x = fallback.x; w.z = fallback.z;
  (match.wreckMoved ??= new Set()).add(w);
}

function fetching(match, t) {
  const w = match.wrecks.find((k) => k.id === t.fetch);
  if (!w || (t.auto && !wreckKnown(w, t.side))) { t.fetch = null; t.back = null; if (t.path) stopSoon(salvageNav(match), t); return; }
  const d = Math.hypot(w.x - t.x, w.z - t.z), dTow = bodyRadius(t) + RULES.salvage.hookReach + bodyRadiusOf(w.kind) + TOW_GAP;
  const near = d <= bodyRadius(t) + bodyRadius(w) + TANK_RADIUS + RULES.salvage.pickupSlack;
  // Final approach (owner 2026-12-08): back to the wreck, crane over the back; falls back to the front pick-up when blocked or too slow.
  if (!t.tow && !t.backTried && (t.back || d <= dTow + BACK_RUN)) {
    if (d > dTow + 0.05 && !(t.backT > BACK_TIMEOUT) && backUp(match, t, w, dTow)) return;
    t.back = null; t.backTried = true; // gave up: the old front pick-up
    if (!near && planRoute(salvageNav(match), t, w.x, w.z).ok) return;
  }
  if (near && !t.tow) {
    match.wrecks.splice(match.wrecks.indexOf(w), 1);
    reblockWrecks(match);
    t.tow = { ...w, lift: 0, prevX: w.x, prevZ: w.z, prevHeading: w.heading };
    t.liftFrom = { x: w.x, z: w.z, heading: w.heading, turret: w.turret ?? w.heading };
    t.liftWait = 0;
    t.fetch = null; t.back = null; t.backT = 0; // backTried is cleared by the next step
    match.events.push({ type: 'towed', id: t.id, wreck: w.id, side: t.side, kind: w.kind });
    t.path = null; t.dest = null; // it stops at the wreck for the lift
  } else if (!near && !t.path) { if (t.backTried) t.skip[w.id] = match.time + RULES.salvage.skipTime; t.fetch = null; } // the route ended or was given up short of the wreck (after a failed reverse auto leaves it alone a while)
  else if (t.auto && match.time >= t.autoAt) {
    t.autoAt = match.time + AUTO_EVERY;
    if (enemyNear(match, t.side, w)) { t.fetch = null; goHome(match, t); }
  }
}

/** One step of the reverse: stop, turn the back to wreck `w`, then roll back until it hangs at the tow distance `dTow`. False when the ground behind is blocked. */
function backUp(match, t, w, dTow) {
  if (!t.back) { t.back = { x: w.x, z: w.z }; t.backT = 0; }
  t.back.x = w.x; t.back.z = w.z; t.backT += SIM_DT;
  t.path = null; t.dest = null; t.speed = 0;
  const want = Math.atan2(t.z - w.z, t.x - w.x), diff = angDiff(want, t.heading);
  const turn = Math.max(-BACK_TURN * SIM_DT, Math.min(BACK_TURN * SIM_DT, diff));
  t.heading = angDiff(t.heading + turn, 0); t.turret = angDiff(t.turret + turn, 0);
  if (Math.abs(diff - turn) > BACK_ALIGNED) return true;
  const nav = salvageNav(match), ground = speedAt(nav, t.x, t.z, RULES.salvage.waterFactor) * RULES.salvage.speedFactor * Math.max(0, 1 - damageSlowOf('salvage') * hurtShare('salvage', t.hp)) * (t.pushing || 1);
  const step = Math.min(BACK_SHARE * ground * SIM_DT, Math.hypot(w.x - t.x, w.z - t.z) - dTow);
  const nx = t.x - Math.cos(t.heading) * step, nz = t.z - Math.sin(t.heading) * step;
  if (ground <= 0 || speedAt(nav, nx, nz) <= 0) return false;
  if (match.tanks.some((o) => o !== t && o.hp > 0 && Math.hypot(nx - o.x, nz - o.z) < bodyRadius(t) + bodyRadius(o))) return false; // a tank behind: the old front pick-up
  t.x = nx; t.z = nz; t.speed = 0;
  return true;
}

function towing(match, t) {
  if (lifted(t)) { lifting(match, t); return; }
  trail(t);
  const door = salvageDoor(match, t.side);
  if (!door) return; // nowhere to bring it: it stands with its load
  if (canDock(match, t, door)) startDock(match, t, door);
  else if (!t.path && match.time >= t.autoAt && askPlan(match, t)) { t.autoAt = match.time + AUTO_EVERY; goHome(match, t); }
}

/** The side's money for the load in tow; the load is gone. */
function pay(match, t) {
  const value = wreckValue(t.tow, t.side);
  match.money[t.side] += value;
  match.events.push({ type: 'salvaged', id: t.id, side: t.side, wreck: t.tow.id, kind: t.tow.kind, value });
  t.tow = null;
}

const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const smooth = (x) => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

/** The pickup: the crane turns to the wreck, then over liftTime the wreck is lifted and swung to the tow point (see the header). */
function lifting(match, t) {
  const w = t.tow, f = t.liftFrom;
  t.path = null; t.dest = null;
  if (w.lift === 0 && t.liftWait < MAX_AIM && Math.abs(angDiff(t.turret, Math.atan2(f.z - t.z, f.x - t.x))) > CRANE_ALIGN) { t.liftWait += SIM_DT; return; }
  w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading;
  // The load swings round the tank (the crane's slew), the shorter way, so it never passes through the hull: polar about the tank.
  const q = towPoint(t, w.kind);
  const a0 = Math.atan2(f.z - t.z, f.x - t.x), r0 = Math.hypot(f.x - t.x, f.z - t.z), r1 = Math.hypot(q.x - t.x, q.z - t.z);
  // The swing's peak speed is capped at SWING_SPEED (smoothstep peaks at 1.5x the mean), so liftTime is a minimum.
  const dA = Math.abs(angDiff(Math.atan2(q.z - t.z, q.x - t.x), a0));
  const swingTime = Math.max(RULES.salvage.liftTime * LIFT_SWING, 1.5 * Math.hypot(dA * Math.max(r0, r1), r1 - r0) / SWING_SPEED);
  w.lift = Math.min(1, w.lift + SIM_DT * LIFT_SWING / swingTime);
  const s = smooth((w.lift - LIFT_LAG) / LIFT_SWING);
  const a = a0 + angDiff(Math.atan2(q.z - t.z, q.x - t.x), a0) * s, r = r0 + (r1 - r0) * s;
  w.x = t.x + Math.cos(a) * r; w.z = t.z + Math.sin(a) * r;
  w.heading = f.heading + angDiff(t.heading, f.heading) * s;
  w.turret = f.turret + angDiff(t.heading, f.turret) * s;
  if (w.lift >= 1) {
    delete w.lift; t.liftFrom = null;
    w.heading = w.turret = t.heading;
    goHome(match, t);
  }
}

/** The salvage door of the side's finished HQ: its plane {x, z, nx, nz, tx, tz} (doors.js) and the HQ as `hq`, or null without one. */
export function salvageDoor(match, side) {
  const hq = finishedOf(match, side, 'hq');
  return hq && { ...doorPlane(hq, SALVAGE_DOOR), hq };
}

const approachRaw = (p) => ({ x: p.x + p.nx * APPROACH, z: p.z + p.nz * APPROACH });

/** A loaded tank may start its trip: near the point in front of the door, on the outer side of it, and the door is free. */
function canDock(match, t, p) {
  if (p.hq.build.dockId !== null || t.exit) return false;
  const a = approachRaw(p);
  return Math.hypot(t.x - a.x, t.z - a.z) <= DOCK_NEAR && outerSide(p, t);
}

/** On the outer side of the door plane (3 m out), so a tank never starts or rests in the sliver beside the wall. */
const outerSide = (p, t) => (t.x - p.x) * p.nx + (t.z - p.z) * p.nz >= 3;

/** Starts the trip through the door: the tank turns to it while the door opens, then rolls in until its load is wholly inside. */
function startDock(match, t, { hq, ...p }) {
  const r = bodyRadius(t), wr = bodyRadiusOf(t.tow.kind);
  const at = (d) => ({ x: p.x + p.nx * d, z: p.z + p.nz * d });
  const from = { x: t.x, z: t.z }, via = at(r + 1), to = at(-(r + RULES.salvage.hookReach + 2 * wr + TOW_GAP + 4)); // the load is wholly inside well before this: the trip ends when it is (build.js stepExit), this is only the limit
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.path = null; t.dest = null; t.speed = 0; t.stranded = null;
  t.exit = { building: hq.id, door: SALVAGE_DOOR, enter: true, plane: p, t: 0, go: RULES.doorTime, clear: 1e6, arrived: false, from, via, to, len, hid: 0 };
  hq.build.dockId = t.id;
}

/** The load is wholly inside: pay it, drop it, and let the tank (inside, hidden) turn round and drive out along the wall. */
export function finishDock(match, t) {
  const e = t.exit, p = e.plane, r = bodyRadius(t);
  pay(match, t);
  const at = (d, along = 0) => ({ x: p.x + p.nx * d + p.tx * along, z: p.z + p.nz * d + p.tz * along });
  const from = at(-(r + 0.3)), via = at(r + 1), to = at(r + 3, OUT_SIDE);
  const go = UNLOAD_WAIT;
  t.x = t.prevX = from.x; t.z = t.prevZ = from.z;
  t.heading = t.prevHeading = t.turret = t.prevTurret = Math.atan2(p.nz, p.nx);
  const len = Math.hypot(via.x - from.x, via.z - from.z) + Math.hypot(to.x - via.x, to.z - via.z);
  t.exit = { building: e.building, door: e.door, enter: false, plane: p, t: 0, go, clear: go + (2 * r + 0.3 + LANE_CLEAR) / RULES.exitSpeed, arrived: false, from, via, to, len, hid: 1 };
}

/**
 * The load is a trailer: the hook H hangs hookReach behind the hull's rear edge, and the wreck's
 * centre W is pulled after it at L = its radius + TOW_GAP (W = H + unit(W - H) * L), facing H.
 * prev* is the pose of the step before (for drawing between steps).
 */
function trail(t) {
  const w = t.tow, reach = bodyRadius(t) + RULES.salvage.hookReach;
  const hx = t.x - Math.cos(t.heading) * reach, hz = t.z - Math.sin(t.heading) * reach;
  const L = bodyRadiusOf(w.kind) + TOW_GAP;
  let dx = w.x - hx, dz = w.z - hz;
  const d = Math.hypot(dx, dz);
  if (d > 1e-9) { dx /= d; dz /= d; } else { dx = -Math.cos(t.heading); dz = -Math.sin(t.heading); }
  w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading;
  w.x = hx + dx * L; w.z = hz + dz * L;
  w.heading = Math.atan2(hz - w.z, hx - w.x);
  w.turret = w.heading;
}

/** A loaded tank drives to the point in front of the salvage door, any other to a spot in front of the HQ; without a finished HQ it stays. */
function goHome(match, t) {
  const p = salvageDoor(match, t.side);
  if (!p) return;
  const nav = salvageNav(match);
  if (t.tow) {
    const a = approachRaw(p);
    if (Math.hypot(t.x - a.x, t.z - a.z) <= DOCK_NEAR && outerSide(p, t)) { if (t.path) stopSoon(nav, t); return; }
    const start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0;
    const q = nearestDrivable(nav, a.x, a.z, 6, region) ?? a;
    planRoute(nav, t, q.x, q.z);
    return;
  }
  if (Math.hypot(t.x - p.hq.x, t.z - p.hq.z) <= HOME_NEAR) { if (t.path) stopSoon(nav, t); return; }
  const w = waitPoint(match, p.hq);
  planRoute(nav, t, w.x, w.z);
}

function enemyNear(match, side, w) {
  for (const o of match.tanks) {
    if (o.side !== side && o.hp > 0 && Math.hypot(o.x - w.x, o.z - w.z) <= RULES.salvage.dangerRange) return true;
  }
  return false;
}

function automatic(match, t) {
  if (t.path || match.time < t.autoAt || !finishedOf(match, t.side, 'hq')) return;
  const claimed = new Set();
  for (const o of match.tanks) if (o !== t && o.side === t.side && o.hp > 0 && o.kind === 'salvage' && o.fetch !== null) claimed.add(o.fetch);
  for (const id of Object.keys(t.skip)) if (t.skip[id] <= match.time || !match.wrecks.some((w) => w.id === +id)) delete t.skip[id];
  const candidates = match.wrecks
    .filter((w) => salvageable(w) && wreckKnown(w, t.side) && !(w.id in t.skip) && !claimed.has(w.id) && !enemyNear(match, t.side, w))
    .map((w) => ({ w, score: wreckValue(w, t.side) / (Math.hypot(w.x - t.x, w.z - t.z) + VALUE_DISTANCE) }))
    .sort((a, b) => b.score - a.score || a.w.id - b.w.id);
  if (!candidates.length) { t.autoAt = match.time + AUTO_EVERY; goHome(match, t); return; }
  if (!askPlan(match, t)) return;
  t.autoAt = match.time + AUTO_EVERY;
  for (const { w } of candidates.slice(0, MAX_SEARCHES)) {
    if (planRoute(salvageNav(match), t, w.x, w.z).ok) { t.fetch = w.id; return; }
    t.skip[w.id] = match.time + RULES.salvage.skipTime;
  }
  goHome(match, t);
}
