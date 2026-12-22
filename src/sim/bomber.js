// The Condor (issue #375; wiki Spec-2026-12-22-condor-design): a truck with one large winged drone on a launch rail, used once, with a big explosion.
// Pure JavaScript (no DOM, no Three.js), part of the match's step: the server and the page run the same rules. The numbers are RULES.bomber.
//
// The truck. Fields: `aboard` 1 | 0 (its drone), `deploy` (0 rail down, 1 coming up, 2 up, 3 going down) and `unfold` 0..1 (the Scorpion's fields, so they
// ride on the tank tuple as they are), `load` (seconds of a paid loading left, 0: none), `launch` ({x, z, bend: {x, z} | null}: a launch ordered and not
// gone yet, or null), `goHome` (it is to drive home by itself). stepRail (match.js, before the tanks drive): a loaded truck that stands raises its rail in
// openTime s, a route lowers it first in foldTime s; an empty one keeps it down.
// orderLaunch: a place the side sees now (or an enemy building it has seen), reachMin to reachMax m from the truck, never a unit: a target id means the place
// where it stands at that moment. The nearest loaded truck that can reach it goes (one without a launch waiting before one with); it stops, raises its rail and launches. A
// move order cancels it (match.js endOrders). The reach is measured from where it will come to rest; should it stand elsewhere by then (it was pushed), out of reach, the launch is dropped
// ('launchDropped'). Then the truck drives to a free spot at its own HQ (homeSpot) unless it has another order.
// orderLoad: an empty truck within loadReach m of its own HQ's footprint: droneCost is paid at once; loading takes loadTime s of standing there, and waits meanwhile.
//
// The route: from the drone's place on the raised rail SLIDE m straight on along it (the truck's heading, 30 degrees up), a turn of TURN_R m if the way lies elsewhere, then
// straight, or one smooth curve (a quadratic Bezier) through the point `bend`; with all of that at most routeMax m long (routeLength, clampBend). It is worked out once,
// at the launch, as ROUTE_KNOTS knots {x, y, z, s} (s metres along it): climbing from the rail to flyHeight over the ground, diving over the last diveRun m,
// and lifted over any house, rock or known building under it on the way up or down (clearWay).
//
// The drone is a record in match.drones beside the Kestrel's (uav.js), with `kind: 'bomber'`: id, side, truck, phase 'fly' | 'fall', path, t0, flight, flown (metres),
// x, y, z, prevX.., heading, hits (it can still take), inbound (Mantis rockets on their way to it), by (who shot it down). It sees nothing and never turns back. uav.js,
// vision.js, laser.js and airdefence.js ask hitDrone, seesDrone and isTarget (uav.js) in place of touching a record of another kind.
// hitBomber: `hits` count down; at 0 it falls on in its direction for fallTime s and explodes on the ground with full force.
// The explosion (blowUp): combat.js blast with the `bomb` row, own units too, the HQ hqDamage; single pines fall; a crater and a soot mark.
// A loaded truck that is destroyed (combat.js) is put on match.bombs; one explodes per step, the lowest id first, so a chain is the same everywhere.
//
// What the enemy may know (shownTo): the drone where it sees the ground under it, and in its last warnTime s, but by that warning never in its first
// hideRun m, nor nearer than that to where it started (a drone that turns round passes its truck again). A Mantis, a Hare and a Gecko shoot only at one their side is shown. Events:
//   {type: 'droneLaunch', kind: 'bomber', id, truck, side}, {type: 'launchDropped', id, side}, {type: 'bombLoaded', id, side}: own side only
//   {type: 'droneHit', kind: 'bomber', id, side, by, left, x, y, z}, {type: 'droneDown', kind: 'bomber', ...}: its own side, and the other when it is shown the drone at that moment (`seenBy`, as below)
//   {type: 'bombBlast', side, x, y, z, r, drone?}: the explosion, `drone` its id (absent: a truck's); told to a side that sees the place, was shown the drone, or was hurt
//   by it (`seenBy`, not enumerable: never sent). It never names the truck.
// No randomness here.

import { RULES } from './rules.js';
import { isBomber } from './kinds.js';
import { SIM_DT, bodyRadius, brakeDistance, planRoute, planStart, standOf, stopSoon } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { WATER_LEVEL, regionAt, speedAt } from '../world/navgrid.js';
import { addSoot, hqGap } from './hq.js';
import { hqOf, isBuildingId } from './structures.js';
import { DOORS_OF, doorPlane } from './doors.js';
import { seesTank, visibleTo } from './vision.js';
import { sightBlockers } from './sight.js';
import { askPlan } from './plans.js';
import { fellNear } from './trees.js';
import { blast } from './combat.js'; // combat.js imports from here too: safe, both are only used inside functions

const EPS = 1e-6;
export const ROUTE_KNOTS = 72; // pieces of a route
export const RAIL_AT = -1.4; // metres from the truck's centre to the drone on the raised rail, along its heading (src/render/bomber_pose.js; RULES.bomber.launchHeight up)
export const SLIDE = 5.3; // metres it goes straight on along the rail, at the rail's angle: by then its tail is past the rail's end
const RAIL_SLOPE = Math.tan(Math.PI / 6); // the raised rail: 30 degrees
const TURN_R = 8, TURN_KNOTS = 40; // metres, the turn towards its route after the rail, and at most so many pieces of it
const TAU = 2 * Math.PI;
export const DIVE_SLOPE = Math.tan((55 * Math.PI) / 180); // the slope the view draws at dive 1 (src/render/bomber_drone_view.js BOMBER_DIVE); noseOf counts in it
const CLIMB_RUN = 28; // metres after the rail over which it climbs to its flying height, never much steeper than the rail
const WING = 3, CLEAR = 1.5, STEEP = 2.5; // metres beside a house it keeps over it, metres it keeps above, and the steepest it climbs or dives for that
const SOOT_SHARE = 0.6; // the soot mark's radius, of the blast's
const LONG_SLACK = 1.05; // a bend asked this much too long is pulled in, not refused: the page measured from where it drew the truck
const DRIFT = 1; // metres out of reach that a truck pushed aside may launch from
const HOME_EVERY = 1; // seconds between two tries to drive home
const LANE = 8; // metres a parking spot keeps from the way out of a hall
const OWN_ROOM = 1; // metres between a parked truck's body and any other

const ground = (match, x, z) => (match.level ? sampleHeight(match.level, x, z) : 0);

// ---- The route (pure; the page's button uses these too)

/** The control point of the curve from `a` to `b` through `p`, or null for a straight line. */
function control(a, b, p) {
  if (!p) return null;
  const l1 = Math.hypot(p.x - a.x, p.z - a.z), l2 = Math.hypot(b.x - p.x, b.z - p.z);
  const u = Math.min(0.8, Math.max(0.2, l1 / (l1 + l2 || 1))), v = 1 - u;
  return { x: (p.x - v * v * a.x - u * u * b.x) / (2 * u * v), z: (p.z - v * v * a.z - u * u * b.z) / (2 * u * v) };
}

/** The route from `from` {x, z, heading} to `to` {x, z} through `bend` (null: straight) as ROUTE_KNOTS + 1 points {x, z, s}, s metres from the start; null when no turn leads there. `from` is the truck (its centre): the drone starts on the raised rail and leaves along it. Without a heading: from the point itself, no rail. */
export function routePoints(from, to, bend = null) {
  if (!Number.isFinite(from.heading)) return knots([{ x: from.x, z: from.z, s: 0 }], to, bend);
  const cos = Math.cos(from.heading), sin = Math.sin(from.heading), at = (d) => ({ x: from.x + cos * d, z: from.z + sin * d, s: d - RAIL_AT });
  const end = at(RAIL_AT + SLIDE), slide = [at(RAIL_AT), at(RAIL_AT + SLIDE / 2), end];
  let best = null;
  for (const turn of [1, -1]) {
    const a = turnFor(end, from.heading, turn, to, bend);
    if (a === null) continue;
    const n = Math.min(TURN_KNOTS, Math.ceil(a * TURN_R / 0.8)), pts = slide.slice();
    for (let i = 1; i <= n; i++) pts.push({ ...onTurn(end, from.heading, turn, a * i / n), s: SLIDE + a * TURN_R * i / n });
    const r = knots(pts, to, bend);
    if (!best || r[ROUTE_KNOTS].s < best[ROUTE_KNOTS].s) best = r;
    if (a === 0) break;
  }
  return best;
}

/** `pts` (the way so far) with the curve from its last point to `to` through `bend`, in all ROUTE_KNOTS + 1 points. */
function knots(pts, to, bend) {
  const from = pts[pts.length - 1], c = control(from, to, bend), n = ROUTE_KNOTS + 1 - pts.length;
  for (let i = 1; i <= n; i++) {
    const u = i / n, v = 1 - u, p = pts[pts.length - 1];
    const x = c ? v * v * from.x + 2 * u * v * c.x + u * u * to.x : from.x + (to.x - from.x) * u;
    const z = c ? v * v * from.z + 2 * u * v * c.z + u * u * to.z : from.z + (to.z - from.z) * u;
    pts.push({ x, z, s: p.s + Math.hypot(x - p.x, z - p.z) });
  }
  return pts;
}

/** The point after `a` radians of a turn of TURN_R m from `e` with heading `h`; `turn` 1 towards +z of it, -1 the other way. */
function onTurn(e, h, turn, a) {
  const g = h + turn * a;
  return { x: e.x + turn * TURN_R * (Math.sin(g) - Math.sin(h)), z: e.z - turn * TURN_R * (Math.cos(g) - Math.cos(h)) };
}

/** Radians it turns that way until it looks along the curve from there to `to` through `bend`; null: never (the bend lies inside the turn). */
function turnFor(e, h, turn, to, bend) {
  const left = (a) => { // radians still to turn, 0..2 pi
    const p = onTurn(e, h, turn, a), c = control(p, to, bend) ?? to;
    const d = turn * (Math.atan2(c.z - p.z, c.x - p.x) - h) - a;
    return d - Math.floor(d / TAU) * TAU;
  };
  const first = left(0);
  if (first < 1e-6 || first > TAU - 1e-6) return 0;
  const step = TAU / 48;
  for (let a = 0, l = first; a < TAU; a += step) {
    const next = left(a + step);
    if (next > l + Math.PI) { // past it
      let lo = a, hi = a + step;
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (left(m) > l + 1e-9 && left(m) > Math.PI) hi = m; else lo = m; }
      return hi;
    }
    l = next;
  }
  return null;
}

/** The length in metres of that route. */
export const routeLength = (from, to, bend = null) => routePoints(from, to, bend)?.[ROUTE_KNOTS].s ?? Infinity;

/** `bend`, pulled back towards the straight line as far as the route needs to be no longer than RULES.bomber.routeMax (null stays null). */
export function clampBend(from, to, bend) {
  const max = RULES.bomber.routeMax;
  if (!bend || routeLength(from, to, bend) <= max) return bend ?? null;
  const dx = to.x - from.x, dz = to.z - from.z, l2 = dx * dx + dz * dz || 1;
  const k = Math.min(0.8, Math.max(0.2, ((bend.x - from.x) * dx + (bend.z - from.z) * dz) / l2)), mx = from.x + dx * k, mz = from.z + dz * k; // the line's point beside it
  const at = (f) => ({ x: mx + (bend.x - mx) * f, z: mz + (bend.z - mz) * f });
  let lo = 0, hi = 1;
  for (let i = 0; i < 24; i++) { const f = (lo + hi) / 2; if (routeLength(from, to, at(f)) <= max) lo = f; else hi = f; }
  return lo > 0 ? at(lo) : null;
}

/** Where, and with which heading, truck `t` will launch from when it is told to now: where it comes to rest (its lane's end while it still drives out of its hall). */
export function launchPlace(t) {
  const p = standOf(t) ?? t;
  if (p !== t || !t.path || !(t.speed > 0)) return { x: p.x, z: p.z, heading: t.heading };
  const d = brakeDistance(t.speed, t.kind), a = t.heading + (t.reverse ? Math.PI : 0);
  return { x: t.x + Math.cos(a) * d, z: t.z + Math.sin(a) * d, heading: t.heading };
}

/** The live Condors of `side` with a drone aboard among `units` (the match's tanks, or a page's decoded units): the button's number is its length. */
export const loadedTrucks = (units, side) => units.filter((t) => isBomber(t.kind) && t.side === side && t.aboard > 0 && !(t.hp <= 0));

/**
 * Whether `side` can launch at (x, z), over `bend` ({x, z} or null), with one of its loaded trucks (of `ids` when it names any), and which one goes: the nearest that
 * reaches it, one without a launch waiting before one with. `seen`: whether the side sees the place (the caller knows). Pure. {ok: true, truck (the unit), from, bend
 * (pulled in when it was a little too long), length} or {ok: false, reason}: 'invalid', 'drones' (no loaded truck), 'near', 'range', 'seen', 'long' (the bend).
 */
export function checkLaunch(units, side, { x, z, bend = null, ids = null }, seen = true) {
  const no = (reason) => ({ ok: false, reason }), rule = RULES.bomber;
  if (!Number.isFinite(x) || !Number.isFinite(z) || (bend && !(Number.isFinite(bend.x) && Number.isFinite(bend.z)))) return no('invalid');
  const trucks = loadedTrucks(units, side).filter((t) => !ids?.length || ids.includes(t.id));
  if (!trucks.length) return no('drones');
  let best = null, bestD = Infinity, nearest = Infinity;
  for (const t of trucks) {
    const from = launchPlace(t), d = Math.hypot(x - from.x, z - from.z);
    nearest = Math.min(nearest, d);
    if (d < rule.reachMin || d > rule.reachMax) continue;
    const rank = d + (t.launch ? 1e6 : 0);
    if (rank < bestD) { best = { truck: t, from }; bestD = rank; }
  }
  if (!best) return no(nearest < rule.reachMin ? 'near' : 'range');
  if (!seen) return no('seen');
  if (bend && routeLength(best.from, { x, z }, bend) > rule.routeMax * LONG_SLACK) return no('long');
  const to = { x, z }, b = clampBend(best.from, to, bend);
  return { ok: true, truck: best.truck, from: best.from, bend: b, length: routeLength(best.from, to, b) };
}

// ---- Orders

/** Whether `side` may aim at the place (x, z): it sees it now, or an enemy building it has seen stands there. */
export function maySeePlace(match, side, x, z) {
  if (visibleTo(match, side, x, z)) return true;
  return match.structures.some((b) => b.side !== side && b.seen?.[side] && !b.replaced && hqGap(b, x, z) <= EPS);
}

/** A launch order of `side` (see the header): {ok: true, truck: id} or {ok: false, reason}: 'ended' or one of checkLaunch's. */
export function orderLaunch(match, side, { x, z, target = null, bend = null, ids = null } = {}) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (target !== null && target !== undefined) {
    const e = isBuildingId(target) ? match.structures.find((s) => s.id === target && !s.replaced) : match.tanks.find((t) => t.id === target && t.hp > 0);
    if (!e || e.side === side) return { ok: false, reason: 'invalid' };
    if (isBuildingId(target) ? !e.seen?.[side] : !seesTank(match, side, e)) return { ok: false, reason: 'invalid' }; // as for an id that does not exist: no word on what the fog hides
    x = e.x; z = e.z;
  }
  const L = match.level;
  if (Number.isFinite(x) && Number.isFinite(z) && L && (x < L.minX || z < L.minZ || x > L.minX + L.width || z > L.minZ + L.depth)) return { ok: false, reason: 'invalid' };
  const r = checkLaunch(match.tanks, side, { x, z, bend, ids }, Number.isFinite(x) && Number.isFinite(z) && maySeePlace(match, side, x, z));
  if (!r.ok) return r;
  const t = r.truck;
  t.launch = { x, z, bend: r.bend && { x: r.bend.x, z: r.bend.z } };
  t.goHome = false;
  if (t.path && !(t.exit && !t.exit.arrived)) stopSoon(match.nav, t);
  else if (t.exit && !t.exit.arrived) { t.path = null; t.dest = null; } // out of its hall it stops at the end of its lane
  return { ok: true, truck: t.id };
}

/** Whether truck `t` stands near enough to its own HQ to load. */
export function atBase(match, t) {
  const hq = hqOf(match, t.side);
  return !!hq && hq.built >= 1 && hqGap(hq, t.x, t.z) <= RULES[t.kind].loadReach;
}

/** Buys a new drone for the empty truck `id`: {ok: true} or {ok: false, reason}: 'ended', 'invalid' (no such truck), 'loaded' (a drone aboard, or one paid), 'base', 'money'. */
export function orderLoad(match, side, id) {
  if (match.result) return { ok: false, reason: 'ended' };
  const t = match.tanks.find((k) => k.id === id), cost = RULES.bomber.droneCost;
  if (!t || t.side !== side || t.hp <= 0 || !isBomber(t.kind)) return { ok: false, reason: 'invalid' };
  if (t.aboard > 0 || t.load > 0) return { ok: false, reason: 'loaded' };
  if ((t.exit && !t.exit.arrived) || !atBase(match, t)) return { ok: false, reason: 'base' };
  if (match.money[side] < cost) return { ok: false, reason: 'money' };
  match.money[side] -= cost;
  if (match.stats) { const s = match.stats[side]; s.spent += cost; s.bombs = (s.bombs ?? 0) + 1; }
  t.load = Math.max(SIM_DT, RULES.bomber.loadTime);
  return { ok: true };
}

// ---- The truck

const stands = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);
const loadsNow = (match, t) => t.load > 0 && t.deploy === 0 && stands(t) && atBase(match, t);

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/** One step of a Condor's rail, its loading and its way home, before the tanks drive (match.js). True when it must not drive this step (as uav.js stepRack). */
export function stepRail(match, t) {
  const rule = RULES[t.kind];
  if (t.goHome) startHome(match, t);
  if (loadsNow(match, t)) {
    t.load -= SIM_DT;
    if (t.load <= EPS) { t.load = 0; t.aboard = 1; match.events.push({ type: 'bombLoaded', id: t.id, side: t.side }); }
  }
  if ((t.path || !t.aboard) && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && t.aboard && stands(t)) t.deploy = 1;
  if (t.deploy === 1) {
    t.unfold = rule.openTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.openTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // down: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether a Condor still changes by itself (combat.js matchBusy). */
export function railBusy(match, t) {
  return t.deploy === 1 || t.deploy === 3 || (t.deploy === 0 && t.aboard > 0 && stands(t)) || (t.deploy === 2 && !t.aboard) || t.launch !== null || t.goHome || loadsNow(match, t);
}

/** An empty truck starts for its own HQ; without one, or already there, it stays where it is. */
function startHome(match, t) {
  const hq = hqOf(match, t.side);
  if (!hq || t.path) { t.goHome = false; return; }
  if (match.time < (t.homeTry ?? -Infinity) || !askPlan(match, t)) return;
  const p = homeSpot(match, t, hq);
  if (p === t || (p && planRoute(match.nav, t, p.x, p.z).ok)) t.goHome = false;
  else t.homeTry = match.time + HOME_EVERY;
}

/** The free spot nearest to `t` where it can load at `hq`, clear of bodies, other trucks' spots and the ways out of the halls; `t` itself when it stands on one; null: none now. */
export function homeSpot(match, t, hq) {
  const { nav } = match, start = planStart(nav, t), region = start ? regionAt(nav, start.x, start.z) : 0, r = bodyRadius(t), reach = RULES[t.kind].loadReach;
  const lanes = match.structures.filter((s) => s.side === t.side && !s.ruin && DOORS_OF[s.kind] && s.kind !== 'hq').map((s) => doorPlane(s, 0));
  const others = match.tanks.filter((o) => o !== t && o.hp > 0 && o.side === t.side); // an enemy there is no reason to stay away, and would tell of one unseen
  const free = (x, z) => {
    if (!(speedAt(nav, x, z) > 0) || regionAt(nav, x, z) !== region) return false;
    const gap = hqGap(hq, x, z);
    if (gap < r + 1 || gap > reach - 2) return false;
    if (match.structures.some((s) => !s.ruin && s !== hq && hqGap(s, x, z) < r + 1)) return false;
    for (const d of lanes) { const u = (x - d.x) * d.nx + (z - d.z) * d.nz, v = (x - d.x) * d.tx + (z - d.z) * d.tz; if (u > -2 && u < 30 && Math.abs(v) < LANE) return false; }
    return others.every((o) => { const at = o.dest && o.path ? o.dest : o; return Math.hypot(at.x - x, at.z - z) >= r + bodyRadius(o) + OWN_ROOM; });
  };
  if (free(t.x, t.z)) return t;
  let best = null, bestD = Infinity;
  const R = Math.hypot(hq.length, hq.width) / 2 + reach;
  for (let i = -Math.ceil(R / 3); i <= Math.ceil(R / 3); i++) for (let j = -Math.ceil(R / 3); j <= Math.ceil(R / 3); j++) {
    const x = hq.x + i * 3, z = hq.z + j * 3, d = Math.hypot(x - t.x, z - t.z);
    if (d < bestD && free(x, z)) { best = { x, z }; bestD = d; }
  }
  return best;
}

// ---- The drone

/** The knots {x, y, z, s} of a flight: the route with its heights over the ground of `match`. */
export function flightPath(match, from, to, bend, side = null) {
  const rule = RULES.bomber, pts = routePoints(from, to, bend), n = ROUTE_KNOTS, length = pts[n].s;
  const g = pts.map((p) => ground(match, p.x, p.z)), y0 = ground(match, from.x, from.z) + rule.launchHeight, yRail = y0 + RAIL_SLOPE * SLIDE;
  for (let i = 0; i <= n; i++) {
    let sum = 0, k = 0;
    for (let j = Math.max(0, i - 4); j <= Math.min(n, i + 4); j++) { sum += g[j]; k++; }
    const cruise = Math.max(sum / k, g[i] - rule.flyHeight * 0.3) + rule.flyHeight; // evened out over the ground's bumps
    const c = Math.min(1, (pts[i].s - SLIDE) / CLIMB_RUN);
    pts[i].y = c <= 0 ? y0 + RAIL_SLOPE * pts[i].s : yRail + (cruise - yRail) * c * c * (3 - 2 * c) + RAIL_SLOPE * CLIMB_RUN * c * (1 - c) * (1 - c); // it goes on at the rail's slope and levels off
  }
  const start = Math.max(0, length - rule.diveRun);
  const top = along(pts, start, {}).y, up = (top - along(pts, Math.max(0, start - 2), {}).y) / 2, run = length - start; // a short flight still climbs there: it bends over, no kink
  for (const p of pts) if (p.s > start) { const k = (p.s - start) / run; p.y = top + (g[n] - top) * k * k + up * run * k * (1 - k) * (1 - k); }
  clearWay(match, side, pts, g);
  return pts;
}

/** Lifts the knots `pts` over what stands under them: the ground (`g`, at the knots), the level's houses and rocks, and the buildings `side` knows of; what it starts beside or flies at does not count. */
function clearWay(match, side, pts, g) {
  const n = ROUTE_KNOTS, length = pts[n].s, need = new Float64Array(n + 1).fill(-Infinity), a = pts[0], b = pts[n];
  if (!match.level) return;
  const over = (gap, top) => { // gap(p): metres from a point to the thing
    if (gap(a) <= 0 || gap(b) <= 0) return;
    for (let i = 1; i < n; i++) if (gap(pts[i]) <= WING) need[i] = Math.max(need[i], top + CLEAR);
  };
  for (let i = 1; i < n; i++) if (pts[i].s > CLEAR && pts[i].s < length - CLEAR) need[i] = g[i] + CLEAR;
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, far = length / 2 + 20;
  for (const s of sightBlockers(match.level).shapes) if (Math.abs(s.x - mx) < far && Math.abs(s.z - mz) < far) over((p) => Math.hypot(p.x - s.x, p.z - s.z) - (s.r ?? Math.hypot(s.hw, s.hd)), s.top);
  for (const s of match.structures ?? []) if (!s.ruin && (s.side === side || s.seen?.[side])) over((p) => hqGap(s, p.x, p.z), ground(match, s.x, s.z) + (s.height ?? 6));
  for (let j = 1; j < n; j++) if (need[j] > pts[j].y) for (let i = 1; i < n; i++) if (pts[i].s > SLIDE + EPS) pts[i].y = Math.max(pts[i].y, need[j] - STEEP * Math.abs(pts[i].s - pts[j].s));
}

/** The point `s` metres along knots `pts` into `out`. */
function along(pts, s, out) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].s <= s) lo = m; else hi = m; }
  const a = pts[lo], b = pts[hi], k = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 1;
  out.x = a.x + (b.x - a.x) * k; out.y = a.y + (b.y - a.y) * k; out.z = a.z + (b.z - a.z) * k;
  return out;
}

/** Where drone `d` is at match time `at` if nothing hits it, into `out` {x, y, z} (its end from then on). */
export function bomberAt(d, at, out = {}) {
  const k = Math.min(1, Math.max(0, (at - d.t0) / d.flight));
  if (d.phase === 'fall') {
    out.x = d.from.x + (d.to.x - d.from.x) * k; out.y = d.from.y + (d.to.y - d.from.y) * k * k; out.z = d.from.z + (d.to.z - d.from.z) * k;
    return out;
  }
  return along(d.path, d.path[ROUTE_KNOTS].s * k, out);
}

/** How far drone `d` is in its dive (or its fall), 0..1. */
export function bomberDive(d, at) {
  if (d.phase === 'fall') return 1;
  const left = (d.t0 + d.flight - at) * d.speed;
  return left >= RULES.bomber.diveRun ? 0 : Math.min(1, Math.max(0.01, 1 - left / RULES.bomber.diveRun));
}

/** Where drone `d`'s nose points, -1..1: its dive, less the climb (-0.4: 30 degrees up, on the rail). What the picture gets as `dive`. */
export function noseOf(d, at) {
  const dive = bomberDive(d, at);
  if (d.phase === 'fall') return dive;
  const w = ends(d, at), slope = w > 0 ? (_b.y - _a.y) / w : 0;
  return Math.max(-1, dive - Math.max(0, slope) / DIVE_SLOPE);
}
const _a = {}, _b = {};

/** The points of `d`'s path a metre behind and ahead of where it is, into _a and _b; the metres between them. So its heading and its nose turn evenly over the knots. */
function ends(d, at) {
  const end = d.path[ROUTE_KNOTS].s, s = Math.min(end, Math.max(0, (at - d.t0) * d.speed)), a = Math.max(0, s - 1), b = Math.min(end, s + 1);
  along(d.path, a, _a); along(d.path, b, _b);
  return b - a;
}

/** Whether `side` is shown the Condor's drone `d` now (see the header; null: a spectator). */
export function shownTo(match, side, d) {
  if ((side !== 0 && side !== 1) || d.side === side || visibleTo(match, side, d.x, d.z)) return true;
  const hide = RULES.bomber.hideRun - EPS, a = d.path[0];
  return d.flown >= hide && Math.hypot(d.x - a.x, d.z - a.z) >= hide && d.t0 + d.flight - match.time <= RULES.bomber.warnTime + EPS;
}

/** Truck `t` launches at `o` = {x, z, bend}. */
function launch(match, t, o, now) {
  const rule = RULES[t.kind], path = flightPath(match, t, o, clampBend(t, o, o.bend), t.side), p = path[0], q = path[1];
  const d = { id: match.nextId++, kind: 'bomber', side: t.side, truck: t.id, mode: 'bomb', target: null, phase: 'fly', path, from: null, to: { x: o.x, y: path[ROUTE_KNOTS].y, z: o.z },
    speed: rule.flySpeed, t0: now, flight: Math.max(SIM_DT, path[ROUTE_KNOTS].s / rule.flySpeed), flown: 0, x: p.x, y: p.y, z: p.z, prevX: p.x, prevY: p.y, prevZ: p.z,
    heading: Math.atan2(q.z - p.z, q.x - p.x), hits: rule.hits, inbound: 0, downed: false, by: null };
  t.aboard = 0; t.launch = null; t.goHome = true; t.homeTry = -Infinity;
  if (rule.revealTime > 0) t.revealUntil = now + rule.revealTime;
  match.drones.push(d);
  if (match.stats) match.stats[t.side].bombsSent = (match.stats[t.side].bombsSent ?? 0) + 1;
  match.events.push({ type: 'droneLaunch', kind: 'bomber', id: d.id, truck: t.id, side: t.side });
}

/** Drone `d` takes `n` hits from `by` (a unit's id); with none left it falls (see the header). */
export function hitBomber(match, d, by, n = 1) {
  if (d.phase === 'fall') return;
  const seenBy = [0, 1].map((s) => shownTo(match, s, d)); // a rocket may land after the drone left the sight of the side that shot it
  const tell = (e) => match.events.push(Object.defineProperty(e, 'seenBy', { value: seenBy }));
  d.hits = Math.max(0, d.hits - n);
  if (d.hits > 0) { tell({ type: 'droneHit', kind: 'bomber', id: d.id, side: d.side, by, left: d.hits, x: d.x, y: d.y, z: d.z }); return; }
  const now = match.time + SIM_DT, time = Math.max(SIM_DT, Math.min(RULES.bomber.fallTime, d.t0 + d.flight - now)); // never further than its route
  const x = d.x + Math.cos(d.heading) * d.speed * time, z = d.z + Math.sin(d.heading) * d.speed * time;
  d.phase = 'fall'; d.by = by; d.from = { x: d.x, y: d.y, z: d.z }; d.to = { x, y: ground(match, x, z), z }; d.t0 = now; d.flight = time;
  tell({ type: 'droneDown', kind: 'bomber', id: d.id, side: d.side, by, x: d.x, y: d.y, z: d.z });
}

/** The explosion at (x, z) of a drone of `side` sent by truck `by`, or of that truck itself (`drone` null). */
function blowUp(match, x, z, side, by, drone, dead) {
  const rule = RULES.bomber, y = ground(match, x, z), events = match.events;
  const seenBy = [0, 1].map((s) => s === side || visibleTo(match, s, x, z) || (drone !== null && shownTo(match, s, drone)));
  const from = events.length, fallen = dead.length;
  blast(match, x, z, rule.blastRadius, rule.bombDamage, 1, side, by, null, dead, 1, 'bomb', rule.splashFriendly, rule.hqDamage);
  for (let i = from; i < events.length; i++) { const e = events[i]; if (e.type === 'hit') seenBy[e.side ?? match.tanks.find((t) => t.id === e.id)?.side ?? side] = true; }
  // Whose it was, on what it destroyed: the truck may be gone by now, and its own side is still told (vision.js maskEvent). Not enumerable: never sent.
  for (let i = fallen; i < dead.length; i++) dead[i].bySide = side;
  for (let i = from; i < events.length; i++) if (events[i].type === 'destroyed') Object.defineProperty(events[i], 'bySide', { value: side });
  const e = { type: 'bombBlast', side, x, y, z, r: rule.blastRadius, ...(drone && { drone: drone.id }) };
  Object.defineProperty(e, 'seenBy', { value: seenBy });
  events.splice(from, 0, e); // before the hits it does
  if (y >= WATER_LEVEL) {
    match.craters.push({ x, z, r: rule.bombCrater });
    events.push({ type: 'crater', x, z, r: rule.bombCrater });
    addSoot(match, x, z, rule.blastRadius * SOOT_SHARE);
  }
  fellNear(match, x, z, 1, 0, true, rule.treeRadius);
}

/** Puts destroyed unit `t` down to explode if it is a loaded Condor (combat.js, as the dead leave match.tanks). */
export function bombOf(match, t) {
  if (isBomber(t.kind) && t.aboard > 0) (match.bombs ??= []).push({ id: t.id, side: t.side, x: t.x, z: t.z });
}

/** Whether a loaded truck still has to explode (combat.js matchBusy). */
export const bombsBusy = (match) => !!match.bombs?.length;

/** One step of the Condors in combat (combat.js, before the Kestrels' drones): one waiting truck explodes, trucks with their rail up launch, the drones fly and strike. */
export function stepBombers(match, dead) {
  const now = match.time + SIM_DT;
  if (match.bombs?.length) {
    let k = 0;
    for (let i = 1; i < match.bombs.length; i++) if (match.bombs[i].id < match.bombs[k].id) k = i;
    const [b] = match.bombs.splice(k, 1);
    blowUp(match, b.x, b.z, b.side, b.id, null, dead);
  }
  for (const t of match.tanks) {
    if (!t.launch || t.hp <= 0 || !t.aboard || t.deploy !== 2 || !stands(t)) continue;
    const d = Math.hypot(t.launch.x - t.x, t.launch.z - t.z);
    if (d < RULES.bomber.reachMin - DRIFT || d > RULES.bomber.reachMax + DRIFT) { t.launch = null; match.events.push({ type: 'launchDropped', id: t.id, side: t.side }); continue; }
    launch(match, t, t.launch, now);
  }
  if (!match.drones?.length) return;
  let spent = false;
  for (const d of match.drones) {
    if (d.kind !== 'bomber') continue;
    d.prevX = d.x; d.prevY = d.y; d.prevZ = d.z;
    bomberAt(d, now, d);
    const run = Math.hypot(d.x - d.prevX, d.z - d.prevZ);
    d.flown += run;
    if (d.phase === 'fly' && ends(d, now) > 0) d.heading = Math.atan2(_b.z - _a.z, _b.x - _a.x);
    if (now >= d.t0 + d.flight - EPS) { d.spent = true; spent = true; blowUp(match, d.x, d.z, d.side, d.truck, d, dead); }
  }
  if (spent) match.drones = match.drones.filter((d) => !d.spent);
}
