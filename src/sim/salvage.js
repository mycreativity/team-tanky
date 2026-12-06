// The salvage tank: a gunless tank that tows wrecks home to its HQ for money. Pure JavaScript
// (no DOM, no Three.js), part of the match's step (src/sim/match.js), so the page, the server and
// the bot run the same rules. No randomness. The values are RULES.salvage (rules.js).
//
// A salvage tank (kind 'salvage') takes three orders: orderSalvage (fetch this wreck), orderAuto
// (switch automatic mode) and a plain move order (which turns auto off and drops the claim).
//   - Fetching: `fetch` holds the wreck's id. Within touching distance of it (plus pickupSlack)
//     the wreck leaves match.wrecks (the grid cells it blocked drive again) and becomes the tank's
//     `tow`: a wreck record that trails the tank like a trailer (towPoint at pick-up, then `trail`: pulled after the crane's hook at a fixed distance, so it lags in turns). The tank then drives to the
//     delivery point at the front of its HQ by itself, at towSpeedFactor of its speed.
//   - Delivery: loaded and within deliverRadius of the own HQ centre, the side is paid
//     wreckValue (ownShare of the wreck kind's price for an own wreck, enemyShare for an enemy's),
//     match.stats counts it and the tank is free. A free tank at the base waits there. A loaded
//     tank that stands idle outside the zone (a move order, a give-up) drives home again.
//   - Killed while loaded: the load drops where it hung (dropTow), a wreck again, nobody is paid.
//   - A wreck that is gone (taken by the other side's salvage tank first) clears the claim.
//   - HQ ruins are never wrecks to salvage (id < 0 or a kind without a price: refused, skipped).
// Wrecks do not stop a salvage tank (salvageNav: the grid without wrecks, for its routes and its
// driving; other tanks still see them as blocking). A driving salvage tank whose body overlaps a
// wreck (not the one it fetches) shoves it away at RULES.salvage.pushSpeed and slows to pushSlow of
// its speed (`pushing`); a wreck never goes onto blocked ground or a base, and is re-blocked on the
// grid and announced every PUSH_EVERY s: {type: 'wreckMoved', wreck, x, z}.
// Events: {type: 'towed', id, wreck, side, kind} (id: the salvage tank, side its side, kind the
// wreck's), {type: 'salvaged', id, side, wreck, kind, value}, {type: 'dropped', id, wreck, x, z, wreckSide, kind, heading, turret}
// (the page puts the wreck back on the ground from it).
//
// Automatic mode (`auto`): every AUTO_EVERY s of match time (`autoAt`) an idle tank (no load, no
// claim, no path) picks the nearest wreck that no other live salvage tank of its side has claimed
// and that has no live enemy tank within dangerRange (both sides see the whole island); a wreck
// with no route is skipped for skipTime s (`skip`: wreck id -> match time, decision memory only,
// not in snapshots; at most MAX_SEARCHES route searches per decision). With none it
// waits at the base. While fetching, the claim is dropped (and the tank goes home) when an enemy
// comes within dangerRange of the wreck.

import { TANK_RADIUS, blockCircle, nearestDrivable, regionAt, relabelRegions, speedAt, cellIndex } from '../world/navgrid.js';
import { baseOf } from './match.js';
import { SIM_DT, bodyRadius, leaveBlocked, planRoute, planStart, stopSoon } from './drive.js';
import { askPlan } from './plans.js';
import { RULES } from './rules.js';

const AUTO_EVERY = 0.5; // seconds of match time between two automatic decisions of a tank
const MAX_SEARCHES = 3; // route searches in one automatic decision
const TOW_GAP = 0.6; // metres between the tank's body and its load
const PUSH_EVERY = 0.25; // seconds of match time between two re-blocks of the grid and 'wreckMoved' events
const DROP_SNAP = 6; // metres a dropped wreck may move to reach drivable ground

/** The grid a salvage tank plans and drives on: the level as built (props, sea, bases) with no wrecks on it. */
export function salvageNav(match) {
  if (!match.navS) {
    const { nav } = match;
    match.navS = { ...nav, speed: Float32Array.from(nav.baseSpeed ?? nav.speed), region: new Int32Array(nav.region.length) };
    relabelRegions(match.navS);
  }
  return match.navS;
}

/** The grid tank `t` plans and drives on. */
export const navOf = (match, t) => (t.kind === 'salvage' ? salvageNav(match) : match.nav);

/** True for a wreck a salvage tank may claim: a tank's wreck, never an HQ ruin (negative id, kind 'hq'). */
export function salvageable(w) {
  return w.id > 0 && Number.isFinite(RULES.cost[w.kind]);
}

/** Where the load hangs at pick-up: straight behind the tank, its front a TOW_GAP behind the hook (see towing). */
export function towPoint(tank, wreckKind) {
  const d = bodyRadius(tank) + RULES.salvage.hookReach + RULES[wreckKind].bodyRadius + TOW_GAP;
  return { x: tank.x - Math.cos(tank.heading) * d, z: tank.z - Math.sin(tank.heading) * d };
}

/** The money `side` gets for delivering `wreck`. */
export function wreckValue(wreck, side) {
  return Math.round(RULES.cost[wreck.kind] * (wreck.side === side ? RULES.salvage.ownShare : RULES.salvage.enemyShare));
}

/** Where a load is taken to: in front of the side's HQ, on drivable ground of its region, inside deliverRadius. */
export function deliveryPoint(match, side) {
  const hq = match.hqs[side], { nav } = match;
  const front = (hq.length ?? 0) / 2 + 4;
  const fx = hq.x + Math.cos(hq.heading) * front, fz = hq.z + Math.sin(hq.heading) * front;
  const start = planStart(nav, baseOf(match.level, side));
  const region = start ? regionAt(nav, start.x, start.z) : 0;
  return nearestDrivable(nav, fx, fz, 8, region) ?? nearestDrivable(nav, fx, fz, 8) ?? { x: fx, z: fz };
}

const homeGap = (match, t) => Math.hypot(t.x - match.hqs[t.side].x, t.z - match.hqs[t.side].z);
const liveSalvage = (match, side, id) => {
  const t = match.tanks.find((k) => k.id === id);
  return t && t.side === side && t.hp > 0 && t.kind === 'salvage' && !(t.exit && !t.exit.arrived) ? t : null; // not while it drives out
};

/**
 * The side's salvage tanks `ids` without a load fetch wreck `wreckId`. {ok: true}, or
 * {ok: false, reason}: 'ended' once match.result is set, 'invalid' (no such tank, or the wreck is
 * not a wreck to salvage), else the reason of the first route refused ('blocked' | 'unreachable').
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
  if (!tanks.length || !wreck || !salvageable(wreck)) return { ok: false, reason: 'invalid' };
  let refused = null, any = false;
  for (const t of tanks) {
    const r = planRoute(salvageNav(match), t, wreck.x, wreck.z);
    if (r.ok) { t.fetch = wreckId; t.auto = false; any = true; } else refused ??= r.reason;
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
    if (t && !set.includes(t)) { t.auto = on; set.push(t); }
  }
  return set.length ? { ok: true, ids: set.map((t) => t.id) } : { ok: false, reason: 'invalid' };
}

/** The grid as built plus a block for every wreck (see the header: a wreck leaving gives its cells back). */
export function reblockWrecks(match) {
  const { nav } = match;
  nav.speed.set(nav.baseSpeed);
  for (const w of match.wrecks) blockCircle(nav, w.x, w.z, RULES[w.kind].bodyRadius + TANK_RADIUS);
  relabelRegions(nav);
}

/** A destroyed tank's load goes back among the wrecks (see the header). Call relabelRegions after. */
export function dropTow(match, tank) {
  const w = tank.tow;
  if (!w) return;
  const p = nearestDrivable(match.nav, w.x, w.z, DROP_SNAP) ?? { x: tank.x, z: tank.z };
  tank.tow = null;
  match.wrecks.push({ ...w, x: p.x, z: p.z });
  blockCircle(match.nav, p.x, p.z, RULES[w.kind].bodyRadius + TANK_RADIUS);
  match.events.push({ type: 'dropped', id: tank.id, wreck: w.id, x: p.x, z: p.z, wreckSide: w.side, kind: w.kind, heading: w.heading, turret: w.turret });
}

/** One step for every live salvage tank, in id order (see the header). */
export function stepSalvage(match) {
  for (const t of match.tanks) {
    if (t.hp <= 0 || t.kind !== 'salvage') continue;
    if (t.fetch !== null) fetching(match, t);
    if (t.tow) towing(match, t);
    else if (t.auto && t.fetch === null) automatic(match, t);
    push(match, t);
  }
  const moved = match.wreckMoved;
  if (moved?.size && match.time >= (match.pushAt ?? 0)) {
    match.pushAt = match.time + PUSH_EVERY;
    reblockWrecks(match);
    for (const k of match.tanks) if (k.hp > 0 && k.kind !== 'salvage') leaveBlocked(match.nav, k); // a footprint may have grown under it
    for (const w of moved) if (match.wrecks.includes(w)) match.events.push({ type: 'wreckMoved', wreck: w.id, x: w.x, z: w.z });
    moved.clear();
  }
}

/** A driving salvage tank shoves the wrecks its body overlaps (see the header). */
function push(match, t) {
  t.pushing = false;
  if (t.speed <= 0) return;
  for (const w of match.wrecks) {
    const dx = w.x - t.x, dz = w.z - t.z, d = Math.hypot(dx, dz);
    if (w.id === t.fetch || d >= bodyRadius(t) + bodyRadius(w)) continue;
    t.pushing = true;
    shove(match, w, d > 1e-6 ? Math.atan2(dz, dx) : t.heading);
  }
}

const SHOVE_TURNS = [0, 0.9, -0.9, Math.PI / 2, -Math.PI / 2]; // radians off straight away from the tank, tried in order

/** Moves wreck w one step along `away` (or round it): onto drivable ground, preferably clear of the other wrecks. */
function shove(match, w, away) {
  const nav = salvageNav(match), step = RULES.salvage.pushSpeed * SIM_DT, r = bodyRadius(w);
  const free = (x, z) => match.wrecks.every((o) => o === w || Math.hypot(x - o.x, z - o.z) >= (r + bodyRadius(o)) * 0.8);
  const onTank = (x, z) => match.tanks.some((k) => k.hp > 0 && k.kind !== 'salvage' && Math.hypot(x - k.x, z - k.z) < r + bodyRadius(k));
  const wet = (x, z) => nav.mud[cellIndex(nav, x, z)] === 255; // ponds and standing water
  let fallback = null;
  for (const a of SHOVE_TURNS) {
    const x = w.x + Math.cos(away + a) * step, z = w.z + Math.sin(away + a) * step;
    if (speedAt(nav, x, z) <= 0 || wet(x, z) || onTank(x, z)) continue;
    if (free(x, z)) { fallback = { x, z }; break; }
    fallback ??= { x, z }; // a crowd: overlapping wrecks beat a deadlock
  }
  if (!fallback) return;
  w.x = fallback.x; w.z = fallback.z;
  (match.wreckMoved ??= new Set()).add(w);
}

function fetching(match, t) {
  const w = match.wrecks.find((k) => k.id === t.fetch);
  if (!w) { t.fetch = null; if (t.path) stopSoon(salvageNav(match), t); return; }
  const near = Math.hypot(w.x - t.x, w.z - t.z) <= bodyRadius(t) + bodyRadius(w) + TANK_RADIUS + RULES.salvage.pickupSlack;
  if (near && !t.tow) {
    match.wrecks.splice(match.wrecks.indexOf(w), 1);
    reblockWrecks(match);
    t.tow = { ...w };
    const q = towPoint(t, w.kind);
    t.tow.x = q.x; t.tow.z = q.z; t.tow.heading = t.heading; t.tow.turret = t.heading;
    t.tow.prevX = q.x; t.tow.prevZ = q.z; t.tow.prevHeading = t.heading;
    t.fetch = null;
    match.events.push({ type: 'towed', id: t.id, wreck: w.id, side: t.side, kind: w.kind });
    const p = deliveryPoint(match, t.side);
    planRoute(salvageNav(match), t, p.x, p.z);
  } else if (!near && !t.path) t.fetch = null; // the route ended or was given up short of the wreck
  else if (t.auto && match.time >= t.autoAt) {
    t.autoAt = match.time + AUTO_EVERY;
    if (enemyNear(match, t.side, w)) { t.fetch = null; goHome(match, t); }
  }
}

function towing(match, t) {
  trail(t);
  if (homeGap(match, t) <= RULES.salvage.deliverRadius) {
    const value = wreckValue(t.tow, t.side);
    match.money[t.side] += value;
    match.events.push({ type: 'salvaged', id: t.id, side: t.side, wreck: t.tow.id, kind: t.tow.kind, value });
    t.tow = null;
  } else if (!t.path && match.time >= t.autoAt && askPlan(match, t)) {
    t.autoAt = match.time + AUTO_EVERY;
    goHome(match, t);
  }
}

/**
 * The load is a trailer: the hook H hangs hookReach behind the hull's rear edge, and the wreck's
 * centre W is pulled after it at L = its radius + TOW_GAP (W = H + unit(W - H) * L), facing H.
 * prev* is the pose of the step before (for drawing between steps).
 */
function trail(t) {
  const w = t.tow, reach = bodyRadius(t) + RULES.salvage.hookReach;
  const hx = t.x - Math.cos(t.heading) * reach, hz = t.z - Math.sin(t.heading) * reach;
  const L = RULES[w.kind].bodyRadius + TOW_GAP;
  let dx = w.x - hx, dz = w.z - hz;
  const d = Math.hypot(dx, dz);
  if (d > 1e-9) { dx /= d; dz /= d; } else { dx = -Math.cos(t.heading); dz = -Math.sin(t.heading); }
  w.prevX = w.x; w.prevZ = w.z; w.prevHeading = w.heading;
  w.x = hx + dx * L; w.z = hz + dz * L;
  w.heading = Math.atan2(hz - w.z, hx - w.x);
  w.turret = w.heading;
}

/** Drives to the delivery point when outside deliverRadius of the HQ. */
function goHome(match, t) {
  if (homeGap(match, t) <= RULES.salvage.deliverRadius) { if (t.path) stopSoon(salvageNav(match), t); return; }
  const p = deliveryPoint(match, t.side);
  planRoute(salvageNav(match), t, p.x, p.z);
}

function enemyNear(match, side, w) {
  for (const o of match.tanks) {
    if (o.side !== side && o.hp > 0 && Math.hypot(o.x - w.x, o.z - w.z) <= RULES.salvage.dangerRange) return true;
  }
  return false;
}

function automatic(match, t) {
  if (t.path || match.time < t.autoAt) return;
  const claimed = new Set();
  for (const o of match.tanks) if (o !== t && o.side === t.side && o.hp > 0 && o.kind === 'salvage' && o.fetch !== null) claimed.add(o.fetch);
  for (const id of Object.keys(t.skip)) if (t.skip[id] <= match.time || !match.wrecks.some((w) => w.id === +id)) delete t.skip[id];
  const candidates = match.wrecks
    .filter((w) => salvageable(w) && !(w.id in t.skip) && !claimed.has(w.id) && !enemyNear(match, t.side, w))
    .map((w) => ({ w, d: Math.hypot(w.x - t.x, w.z - t.z) }))
    .sort((a, b) => a.d - b.d || a.w.id - b.w.id);
  if (!candidates.length) { t.autoAt = match.time + AUTO_EVERY; goHome(match, t); return; }
  if (!askPlan(match, t)) return;
  t.autoAt = match.time + AUTO_EVERY;
  for (const { w } of candidates.slice(0, MAX_SEARCHES)) {
    if (planRoute(salvageNav(match), t, w.x, w.z).ok) { t.fetch = w.id; return; }
    t.skip[w.id] = match.time + RULES.salvage.skipTime;
  }
  goHome(match, t);
}
