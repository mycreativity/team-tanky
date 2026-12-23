// The Kestrel (issue #263; wiki Spec-2026-12-17-viper-and-kestrel-design): a drone truck that watches and strikes behind the enemy's front.
// Pure JavaScript (no DOM, no Three.js), part of the match's step: the server and the page run the same rules. The numbers are RULES.uav.
//
// The rack (stepRack, before the tanks drive, match.js): fields `deploy` (0 closed, 1 opening, 2 open, 3 folding) and `unfold` 0..1 on the
// truck, the Scorpion's fields, so they ride on the tank tuple as they are. A truck that stands (no route, speed 0, not in a door)
// opens its rack by itself over `openTime` s; a route folds it first over `foldTime` s and it drives once folded. Only an open rack sends
// drones. `aboard` drones lie in the rack. It makes none itself (#396): with none aboard its side buys one for every empty place, driving or not (loading.js:
// `load` seconds left, `coming` drones). A drone in the air keeps its place.
//
// Drones (match.drones) are not units: each is a record that flies set legs, like a slow shell (no route search, no collision). A leg is
// {from, to, t0, flight}: the drone goes from `from` to `to` from t0 on, in `flight` s (legAt): back in a straight line; out from the rack climbing almost straight
// up in the first climbTime s while it gathers speed; the dive in an arc, level at first and ever steeper (#338). Fields: id (from match.nextId), side, truck (the id of
// the truck that sent it), mode 'watch' | 'strike', target (a strike's id), phase, the leg, `until` (end of a hover or a wait), `centre` and `r` (of the
// circle it flies while it hovers or waits; the way out ends on its rim), x, y, z and heading (where it is after this step), engaged / missed (a Mantis rocket on its way,
// airdefence.js), downed (shot down this step).
//   watch:  'out' to the ordered point at watchSpeed, flyHeight over the ground there; 'hover' hoverTime s on a circle of HOVER_R m round it; it
//           hunts (below) from the end of its climb on; 'back' to the truck; landed in the rack again ('droneHome').
//   strike: 'out' to diveLead m short of the target as it stood at the launch, at strikeSpeed; there 'wait': as soon as its side sees the target within
//           diveReach m of that place (over the ground) it 'dive's in diveTime s on the point where the target will be if it drives on as it does (lead); after loiterTime s
//           without that (or with the target gone) it flies 'back'. The dive ends on its point: it hits when the target (alive, on the ground,
//           not in a door) is still within its body radius plus hitSlack m of it, a building or a piece of cable always; strikeDamage x the
//           damage table's `drone` row, through combat.js's landing of a shell (the hit, the kill, the stats, the rank of the truck). A miss
//           digs a droneCrater. Either way the drone is spent. So a target that turns or brakes in time slips away.
//           The base is one target (issue #385): it dives on the part of it, the HQ or a hall its side knows, nearest to the truck that sent it.
//   back:   to where its truck stands at the start of the leg; at the end of the leg it lands when the truck is within CATCH m, else a new leg
//           to the truck. A truck destroyed meanwhile: the drone is lost ('droneLost').
// At most `inAir` drones of one truck fly at once. While it flies a drone sees droneSight m round it for its side (vision.js). An enemy is
// sent a drone only while it sees the point under it (protocol.js), so the launch place is never given away.
//
// Orders (orderDrone): watch a point (one off the island is moved onto its edge), or strike a target the side sees now (a building or a piece of cable once seen). The side's trucks (or
// the given `ids`) with a drone ready (aboard, fewer than inAir up) and the point within reach: the order waits on the side
// (match.droneOrders[side], a list: the first given goes first) until one of them stands with its rack open; the nearest then sends it, one drone a truck a step.
// No more orders wait than there are drones ready for them (`fits`), so none is accepted that no drone can carry out, and none is lost without a word: a strike whose
// target is gone or no longer seen, an order whose trucks are gone or have no drone left, or stand out of reach of it by then, is dropped ('droneDropped' with its reason).
// Drones in the air cannot be called back.
//
// Nothing leaves without an order (#396). A strike the player ordered never picks another target (#397): with its target destroyed, driven off or out of sight it comes back.
// A drone sent to a place hunts (`hunts`, #339): on its way there, once it has climbed, and over it, it turns into a strike on the nearest enemy unit its side sees within
// droneSight m of it, never at a building and never more drones at a target than its health needs (those of the whole side on their way count). It goes after a target that
// drove off; with nothing left to hunt it flies to its `post` and hovers there until `fuel` (hoverTime s after it would have arrived), then back.
//
// Shot down (downDrone): by a Mantis rocket (airdefence.js) or a Hare's machine gun (stepDroneGuns): a Hare whose gun is ready, with an enemy
// drone within its droneReach m over the ground that its side sees (vision.js visibleTo at the point under it), fires a burst at the nearest one: one match.rng draw, droneChance to
// down it ('droneShot'). #170: the drone burst has its own timer, `t.droneAt` (match.time + RULES.buggy.droneReload): it may come during the ground
// reload (not in the middle of a ground burst), and it keeps the gun busy droneReload without shortening a longer ground reload.
// A downed drone falls ('droneDown') and is lost.
// Events: {type: 'droneLaunch', id, truck, side, mode}, {type: 'droneHome' | 'droneLost', id, truck, side, x, y, z}, {type: 'droneDropped', side, reason: 'invalid' | 'drones' | 'range'},
//         {type: 'droneShot', id (the Hare), side, drone, x, y, z, to, hit}, {type: 'droneDown', id (the drone), side, by, x, y, z}.
// No randomness of its own but the Hare's draw; nothing here depends on the order of anything but match.tanks and match.drones.

import { RULES, damageFactor } from './rules.js';
import { armourOf, hasDrones } from './kinds.js';
import { SIM_DT, bodyRadius, turnTurret } from './drive.js';
import { sampleHeight } from '../world/level.js';
import { nearestPart, targetOf } from './hq.js';
import { isBuildingId } from './structures.js';
import { seesTank, visibleTo } from './vision.js';
import { bomberAt, bomberDive, hitBomber, noseOf, shownTo } from './bomber.js'; // the Condor's drone is a record in match.drones too (issue #375)
import { stepLoad } from './loading.js';
import { landShell } from './combat.js'; // combat.js imports from here too: safe, both are only used inside functions

const EPS = 1e-6;
export const HOVER_R = 6; // metres: the circle a watching drone flies round its point (a waiting strike drone: RULES.uav.diveLead)
const HOVER_W = 0.6; // rad/s along that circle
export const CATCH = 8; // metres: a returning drone lands when its truck stands this close to the end of its leg
const HIT_H = 1.3; // metres above the ground where a dive strikes a unit (combat.js HIT_HEIGHT)
const BUILDING_H = 2.5; // ... a building
const BUGGY_MUZZLE = 2.1;

const ground = (match, x, z) => (match.level ? sampleHeight(match.level, x, z) : 0);

/** The drones of truck `t` in the air. */
export function flyingOf(match, t) {
  let n = 0;
  for (const d of match.drones ?? []) if (d.truck === t.id) n++;
  return n;
}

/** How many drones truck `t` can send now (rack open or not): aboard, and fewer than inAir up. */
export function readyOf(match, t) {
  if (!hasDrones(t?.kind) || t.hp <= 0) return 0;
  return Math.max(0, Math.min(t.aboard, RULES[t.kind].inAir - flyingOf(match, t)));
}

/** Whether `t` stands where its rack may open: no route, at rest, not in or out of a door. */
const mayStand = (t) => !t.path && t.speed === 0 && !(t.exit && !t.exit.arrived);

function keepStill(t) {
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret; t.speed = 0;
  return true;
}

/**
 * One step of a Kestrel's rack and its loading, before the tanks drive (match.js stepMatch). Returns true when it must not drive this
 * step (the rack is not folded); its prev pose is then kept current, as stepDrive would.
 */
export function stepRack(match, t) {
  const rule = RULES[t.kind];
  stepLoad(t);
  if (t.path && (t.deploy === 1 || t.deploy === 2)) t.deploy = 3;
  else if ((t.deploy === 0 || t.deploy === 3) && mayStand(t)) t.deploy = 1; // a fold not yet done opens again from where it got to
  if (t.deploy === 1) {
    t.unfold = rule.openTime > 0 ? Math.min(1, t.unfold + SIM_DT / rule.openTime) : 1;
    if (t.unfold >= 1 - EPS) { t.unfold = 1; t.deploy = 2; }
  } else if (t.deploy === 3) {
    t.unfold = rule.foldTime > 0 ? Math.max(0, t.unfold - SIM_DT / rule.foldTime) : 0;
    if (t.unfold <= EPS) { t.unfold = 0; t.deploy = 0; return keepStill(t); } // folded: it drives from the next step
  }
  return t.deploy === 0 ? false : keepStill(t);
}

/** Whether a Kestrel still changes by itself (combat.js matchBusy): opening or folding, about to open, or loading. */
export function rackBusy(t) {
  return t.deploy === 1 || t.deploy === 3 || (t.deploy === 0 && mayStand(t)) || t.load > 0;
}

/** Whether the match has drones in the air or a drone order waiting (combat.js matchBusy). */
export const dronesBusy = (match) => !!(match.drones?.length || match.droneOrders?.[0].length || match.droneOrders?.[1].length);

/** The drone orders of `side` that wait for a truck to send them. */
export const waitingOf = (match, side) => match.droneOrders?.[side] ?? [];

/** The side's live Kestrels: those of `ids` when it names any, else all; one that still drives out of its building sends its drone once it stands (#362). */
function ownTrucks(match, side, ids) {
  const pick = Array.isArray(ids) && ids.length ? ids : null;
  return match.tanks.filter((t) => t.side === side && t.hp > 0 && hasDrones(t.kind) && (!pick || pick.includes(t.id)));
}

/** What a strike of `side` at `tgt` goes for, seen from `from` ({x, z}): the target itself, of a base the nearest part `side` knows. It flies to its middle. */
const strikeAt = (match, side, tgt, from) => (isBuildingId(tgt.id) ? nearestPart(match, tgt, from.x, from.z, side) : tgt);

/** Whether `side` may strike `tgt` now: an enemy unit it sees, or an enemy building it has seen. */
function strikable(match, side, tgt) {
  if (!tgt || tgt.side === side) return false;
  if (isBuildingId(tgt.id)) return !!tgt.seen?.[side] && !tgt.ruin;
  return tgt.mode !== 'air' && seesTank(match, side, tgt);
}

/** Whether the drones ready (`left`: truck id -> how many) are enough for all of `orders` from the `i`th on, each from one of its own trucks. */
function fits(orders, left, i = 0) {
  if (i >= orders.length) return true;
  for (const id of orders[i].ids) {
    const n = left.get(id) ?? 0;
    if (n <= 0) continue;
    left.set(id, n - 1);
    const ok = fits(orders, left, i + 1);
    left.set(id, n);
    if (ok) return true;
  }
  return false;
}
const readyMap = (match, side) => new Map(ownTrucks(match, side).map((t) => [t.id, readyOf(match, t)]));

/**
 * A drone order of `side`: `target` an enemy id to strike, else watch the point (x, z). `ids` the trucks that may send it (empty or absent:
 * any). {ok: true} (it waits until one of them stands with its rack open) or {ok: false, reason}: 'ended', 'invalid' (no truck, a bad point,
 * a target the side does not see), 'drones' (no truck has a drone ready that no earlier order waits for), 'range' (none has the point within reach).
 */
export function orderDrone(match, side, { x, z, target = null, ids = null } = {}) {
  if (match.result) return { ok: false, reason: 'ended' };
  const invalid = { ok: false, reason: 'invalid' };
  const trucks = ownTrucks(match, side, ids);
  if (!trucks.length) return invalid;
  let mode = 'watch', p, tgt = null;
  if (target !== null && target !== undefined) {
    tgt = targetOf(match, target);
    if (!strikable(match, side, tgt)) return invalid;
    mode = 'strike'; p = { x: tgt.x, z: tgt.z };
  } else {
    if (!Number.isFinite(x) || !Number.isFinite(z)) return invalid;
    const L = match.level; // a point off the island is moved onto its edge
    p = L ? { x: Math.min(L.minX + L.width, Math.max(L.minX, x)), z: Math.min(L.minZ + L.depth, Math.max(L.minZ, z)) } : { x, z };
  }
  const ready = trucks.filter((t) => readyOf(match, t) > 0);
  if (!ready.length) return { ok: false, reason: 'drones' };
  const reach = RULES.uav[mode === 'strike' ? 'strikeRange' : 'watchRange'];
  const near = ready.filter((t) => { const at = tgt ? strikeAt(match, side, tgt, t) : p; return Math.hypot(at.x - t.x, at.z - t.z) <= reach; });
  if (!near.length) return { ok: false, reason: 'range' };
  const order = { mode, x: p.x, z: p.z, target: tgt ? tgt.id : null, ids: near.map((t) => t.id) };
  match.droneOrders ??= [[], []];
  if (!fits([order, ...match.droneOrders[side]], readyMap(match, side))) return { ok: false, reason: 'drones' };
  match.droneOrders[side].push(order);
  return { ok: true };
}

/** The point of leg {from, to, t0, flight} at match time `at` into `out` {x, y, z}. */
function legAt(d, at, out) {
  let k = d.flight > 0 ? Math.min(1, Math.max(0, (at - d.t0) / d.flight)) : 1, up = k;
  if (d.phase === 'dive') up = k * k;
  else if (d.phase === 'out' && d.climb > 0 && d.flight > 0) {
    const c = Math.min(1, d.climb / d.flight), u = Math.min(1, k / c);
    up = u * (2 - u); // fast off the rack, easing into the flying height
    k = (k < c ? (k * u) / 2 : k - c / 2) / (1 - c / 2); // from standstill to full speed over the climb
  }
  out.x = d.from.x + (d.to.x - d.from.x) * k;
  out.y = d.from.y + (d.to.y - d.from.y) * up;
  out.z = d.from.z + (d.to.z - d.from.z) * k;
  return out;
}

/**
 * Where drone `d` is at match time `at`, if it keeps its present phase: {x, y, z} into `out`. A Mantis aims with it (airdefence.js); a phase
 * that ends before `at` holds its end point (out, back and the dive) or keeps circling (hover, wait).
 */
export function droneAt(d, at, out = {}) {
  if (d.kind === 'bomber') return bomberAt(d, at, out);
  if (d.phase === 'hover' || d.phase === 'wait') {
    const a = d.phase0 + HOVER_W * (at - d.since);
    out.x = d.centre.x + Math.cos(a) * d.r; out.z = d.centre.z + Math.sin(a) * d.r; out.y = d.centre.y;
    return out;
  }
  return legAt(d, at, out);
}

/** The match time drone `d`'s present phase ends at (a leg's end, a hover's or a wait's `until`). */
export const phaseEnd = (d) => (d.phase === 'hover' || d.phase === 'wait' ? d.until : d.t0 + d.flight);

function setLeg(d, from, to, t0, speed) {
  d.from = { x: from.x, y: from.y, z: from.z }; d.to = { x: to.x, y: to.y, z: to.z }; d.t0 = t0;
  d.flight = Math.max(SIM_DT, Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / speed);
}

/** What the picture gets as `dive`, it pitches the nose with it: diveOf, for a Condor's drone below 0 while it climbs (bomber.js noseOf). */
export const noseAt = (d, at) => (d.kind === 'bomber' ? noseOf(d, at) : diveOf(d, at));
/** How far drone `d` is in its dive, 0..1 (0: it does not dive). */
export const diveOf = (d, at) => (d.kind === 'bomber' ? bomberDive(d, at) : d.phase === 'dive' ? Math.min(1, Math.max(0.01, (at - d.t0) / d.flight)) : 0);

/** Truck `t` sends a drone on order `o` (it stands, open, with one ready). */
function launch(match, t, o, now) {
  const rule = RULES[t.kind];
  const from = { x: t.x, y: ground(match, t.x, t.z) + rule.launchHeight, z: t.z };
  const centre = { x: o.x, y: ground(match, o.x, o.z) + rule.flyHeight, z: o.z };
  const dist = Math.hypot(o.x - t.x, o.z - t.z), r = Math.min(o.mode === 'strike' ? rule.diveLead : HOVER_R, dist / 2);
  const to = { x: o.x - ((o.x - t.x) / (dist || 1)) * r, y: centre.y, z: o.z - ((o.z - t.z) / (dist || 1)) * r }; // the rim of its circle, on the truck's side
  const d = { id: match.nextId++, side: t.side, truck: t.id, mode: o.mode, target: o.target, phase: 'out', from: null, to: null, t0: 0, flight: 0,
    until: 0, centre, r, hunts: o.mode === 'watch', post: centre, fuel: 0, climb: rule.climbTime, phase0: 0, since: 0, x: from.x, y: from.y, z: from.z, prevX: from.x, prevY: from.y, prevZ: from.z, heading: Math.atan2(to.z - from.z, to.x - from.x), engaged: null, missed: false, downed: false, sees: true };
  setLeg(d, from, to, now, o.mode === 'strike' ? rule.strikeSpeed : rule.watchSpeed);
  d.flight += rule.climbTime / 2; // it gathers speed while it climbs
  d.fuel = now + d.flight + rule.hoverTime;
  t.aboard--;
  match.drones.push(d);
  match.events.push({ type: 'droneLaunch', id: d.id, truck: t.id, side: t.side, mode: d.mode });
}

/** The waiting drone orders, the first given first: the nearest truck of the order that stands open with a drone ready sends it, one that leaves enough for the orders after it when there is a choice. */
function sendOrders(match, now) {
  if (!match.droneOrders) return;
  for (const side of [0, 1]) {
    const orders = match.droneOrders[side];
    if (!orders.length) continue;
    const sent = new Set();
    for (let i = 0; i < orders.length; i++) {
      const o = orders[i], tgt = o.mode === 'strike' ? targetOf(match, o.target) : null, drop = (reason) => { orders.splice(i--, 1); match.events.push({ type: 'droneDropped', side, reason }); };
      if (o.mode === 'strike' && !strikable(match, side, tgt)) { drop('invalid'); continue; }
      const goal = (t) => (tgt ? strikeAt(match, side, tgt, t) : o); // where it stands now, of a base the part nearest to that truck
      const able = ownTrucks(match, side, o.ids).filter((t) => readyOf(match, t) > 0);
      if (!able.length) { drop('drones'); continue; }
      const reach = RULES.uav[o.mode === 'strike' ? 'strikeRange' : 'watchRange'], dist = (t) => { const p = goal(t); return Math.hypot(p.x - t.x, p.z - t.z); };
      const open = able.filter((t) => t.deploy === 2 && !t.path), near = open.filter((t) => dist(t) <= reach).sort((a, b) => dist(a) - dist(b));
      if (!near.length) { if (open.length === able.length) drop('range'); continue; }
      const rest = orders.slice(i + 1), left = readyMap(match, side);
      const best = near.find((t) => { const n = left.get(t.id); left.set(t.id, n - 1); const ok = fits(rest, left); left.set(t.id, n); return ok; }) ?? near[0];
      if (sent.has(best.id)) continue; // its next one leaves in the next step
      sent.add(best.id);
      orders.splice(i--, 1);
      const p = goal(best);
      launch(match, best, { mode: o.mode, target: o.target, x: p.x, z: p.z }, now);
    }
  }
}

/** Drones it takes to destroy unit `e` now, less the strike drones of `side` on their way to it. */
export function dronesFor(match, side, e) {
  const each = RULES.uav.strikeDamage * damageFactor('drone', armourOf(e.kind));
  if (!(each > 0)) return 0; // the rules let a drone do nothing to it: send none
  let n = Math.ceil(e.hp / each - EPS);
  for (const d of match.drones) if (d.side === side && d.mode === 'strike' && d.target === e.id && d.phase !== 'back') n--;
  return n;
}

/** Drone `d` turns to the rim of a circle of `r` m round `centre`, in a straight line from where it is. */
function turnTo(d, centre, r, now, speed) {
  const dist = Math.hypot(centre.x - d.x, centre.z - d.z) || 1, k = Math.max(0, 1 - r / dist);
  d.phase = 'out'; d.climb = 0; d.centre = centre; d.r = Math.min(r, dist);
  setLeg(d, d, { x: d.x + (centre.x - d.x) * k, y: centre.y, z: d.z + (centre.z - d.z) * k }, now, speed);
}

/** Hunting drone `d` goes for the nearest enemy unit it may strike within droneSight: true, or false when there is none. */
function hunt(match, d, now) {
  const rule = RULES.uav;
  let best = null, bestD = rule.droneSight;
  for (const e of match.tanks) {
    if (e.side === d.side || e.hp <= 0 || (e.exit && !e.exit.arrived)) continue;
    const dist = Math.hypot(e.x - d.x, e.z - d.z);
    if (dist > bestD || !strikable(match, d.side, e) || (e.id !== d.target && dronesFor(match, d.side, e) <= 0)) continue;
    best = e; bestD = dist;
  }
  if (!best) return false;
  d.mode = 'strike'; d.target = best.id;
  if (bestD <= rule.diveLead) startDive(match, d, best, now);
  else turnTo(d, { x: best.x, y: ground(match, best.x, best.z) + rule.flyHeight, z: best.z }, rule.diveLead, now, rule.strikeSpeed);
  return true;
}


function startBack(match, d, now) {
  const truck = match.tanks.find((t) => t.id === d.truck && t.hp > 0);
  if (!truck) return lose(match, d);
  const rule = RULES.uav, at = { x: d.x, y: d.y, z: d.z };
  setLeg(d, at, { x: truck.x, y: ground(match, truck.x, truck.z) + rule.launchHeight, z: truck.z }, now, rule.watchSpeed);
  d.phase = 'back';
  return true;
}

function lose(match, d) {
  match.events.push({ type: 'droneLost', id: d.id, truck: d.truck, side: d.side, x: d.x, y: d.y, z: d.z });
  return false;
}

function startCircle(d, phase, now, until) {
  d.phase = phase; d.since = now; d.until = until;
  d.phase0 = Math.atan2(d.to.z - d.centre.z, d.to.x - d.centre.x); // the way out ended there, on the rim
}

/** A strike drone `d` dives on `tgt` (of a base the part at hand; its `target` stays the HQ): the leg to the point where it will be at the end of the dive if it drives on as now. */
function startDive(match, d, tgt, now) {
  const fixed = isBuildingId(tgt.id);
  const lead = fixed ? 0 : (tgt.reverse ? -1 : 1) * (tgt.speed ?? 0) * RULES.uav.diveTime, x = tgt.x + Math.cos(tgt.heading ?? 0) * lead, z = tgt.z + Math.sin(tgt.heading ?? 0) * lead;
  const to = { x, y: ground(match, x, z) + (fixed ? BUILDING_H : HIT_H), z };
  d.phase = 'dive';
  d.from = { x: d.x, y: d.y, z: d.z }; d.to = to; d.t0 = now; d.flight = Math.max(SIM_DT, RULES.uav.diveTime);
}

/** The dive of `d` ends: the hit or the miss, as a shell landing (combat.js). */
function strike(match, d, dead) {
  const rule = RULES.uav, tgt = targetOf(match, d.target);
  let hit = false, to = d.to;
  if (tgt && tgt.side !== d.side) {
    if (isBuildingId(tgt.id)) hit = !tgt.ruin;
    else if (tgt.mode !== 'air' && Math.hypot(tgt.x - d.to.x, tgt.z - d.to.z) <= bodyRadius(tgt) + rule.hitSlack) {
      hit = true; to = { x: tgt.x, y: ground(match, tgt.x, tgt.z) + HIT_H, z: tgt.z };
    }
  }
  landShell(match, { id: d.id, from: d.from, to, t0: d.t0, flight: d.flight, hit, shooter: d.truck, target: d.target, damage: rule.strikeDamage, crater: rule.droneCrater,
    arc: 0, splash: 0, splashShare: 0, buildingShare: 1, weapon: 'drone', friendly: 0, side: d.side, fells: false, drone: true }, dead);
}

/** Whether drone `d` can still be shot at: not down, and not a Condor's that is falling (issue #375). */
export const isTarget = (d) => !d.downed && d.phase !== 'fall';
/** Whether `side` sees drone `d`: the point under it; a Condor's by its own rule (bomber.js shownTo). */
export const seesDrone = (match, side, d) => (d.kind === 'bomber' ? shownTo(match, side, d) : visibleTo(match, side, d.x, d.z));
/** Unit `by` hits drone `d`: a Kestrel's is down at once, a Condor's takes `n` of its hits (bomber.js). */
export const hitDrone = (match, d, by, n = 1) => (d.kind === 'bomber' ? hitBomber(match, d, by, n) : downDrone(match, d, by));

/** Drone `d` is shot down (by: the id of the Mantis or the Hare): it falls and is lost. */
export function downDrone(match, d, by) {
  if (d.downed) return;
  d.downed = true;
  match.events.push({ type: 'droneDown', id: d.id, side: d.side, by, x: d.x, y: d.y, z: d.z });
}

const _p = {};

/**
 * One step of the drones (combat.js stepCombat, after the shells landed and before the guns fire): waiting orders are sent, every drone moves
 * on its leg and changes phase, a dive that ends strikes (its kill goes on `dead`), then the Hares fire at drones within reach.
 */
export function stepDrones(match, dead) {
  if (!match.drones) return;
  const now = match.time + SIM_DT, rule = RULES.uav;
  sendOrders(match, now);
  if (!match.drones.length) return;
  let keep = 0;
  for (const d of match.drones) {
    if (d.downed) continue;
    if (d.kind === 'bomber') { match.drones[keep++] = d; continue; } // a Condor's: bomber.js flew it already
    d.prevX = d.x; d.prevY = d.y; d.prevZ = d.z; // where it was a step ago (the sandbox draws between the two)
    let alive = true;
    if (now >= phaseEnd(d) - EPS) {
      if (d.phase === 'out') {
        legAt(d, d.t0 + d.flight, d);
        if (d.mode === 'watch') startCircle(d, 'hover', now, d.fuel);
        else startCircle(d, 'wait', now, now + rule.loiterTime);
      } else if (d.phase === 'hover' || d.phase === 'wait') {
        droneAt(d, now, d);
        alive = startBack(match, d, now);
      } else if (d.phase === 'dive') {
        legAt(d, d.t0 + d.flight, d);
        strike(match, d, dead);
        alive = false; // spent
      } else if (d.phase === 'back') {
        legAt(d, d.t0 + d.flight, d);
        const truck = match.tanks.find((t) => t.id === d.truck && t.hp > 0);
        if (!truck) alive = lose(match, d);
        else if (Math.hypot(truck.x - d.x, truck.z - d.z) <= CATCH) {
          truck.aboard = Math.min(RULES[truck.kind].drones, truck.aboard + 1);
          match.events.push({ type: 'droneHome', id: d.id, truck: d.truck, side: d.side, x: d.x, y: d.y, z: d.z });
          alive = false;
        } else alive = startBack(match, d, now);
      }
    }
    if (d.target !== null && (d.phase === 'out' || d.phase === 'wait')) { const tgt = targetOf(match, d.target); if (tgt) d.sees = strikable(match, d.side, tgt); } // whether its side would see it destroyed
    if (alive && d.hunts && now < d.fuel) {
      if (d.mode === 'watch' && (d.phase === 'hover' || (d.phase === 'out' && now - d.t0 >= d.climb))) hunt(match, d, now);
      else if (d.phase === 'wait') {
        const tgt = targetOf(match, d.target);
        if (!(strikable(match, d.side, tgt) && Math.hypot(tgt.x - d.centre.x, tgt.z - d.centre.z) <= rule.diveReach) && !hunt(match, d, now)) {
          d.mode = 'watch'; d.target = null;
          turnTo(d, d.post, HOVER_R, now, rule.watchSpeed);
        }
      }
    }
    if (alive && d.phase === 'wait') { // it dives as soon as its side sees its target within diveReach
      const tgt = targetOf(match, d.target), at = tgt && strikeAt(match, d.side, tgt, d.centre); // of a base the part it was sent to
      if (!tgt ? d.sees : tgt.side === d.side || tgt.mode === 'air') alive = startBack(match, d, now); // gone out of its side's sight: it waits as for any it does not see (#396)
      else if (strikable(match, d.side, tgt) && Math.hypot(at.x - d.centre.x, at.z - d.centre.z) <= rule.diveReach) startDive(match, d, at, now);
    }
    if (!alive) continue;
    const px = d.x, pz = d.z;
    droneAt(d, now, d);
    if (Math.abs(d.x - px) + Math.abs(d.z - pz) > 1e-4) d.heading = Math.atan2(d.z - pz, d.x - px);
    match.drones[keep++] = d;
  }
  match.drones.length = keep;
  stepDroneGuns(match);
}

/** The Hares fire at enemy drones within their droneReach that their side sees (see the header): before the guns' own step; a burst here is ready again after droneReload (t.droneAt). */
function stepDroneGuns(match) {
  if (!match.drones.length) return;
  const reach = RULES.buggy.droneReach;
  for (const t of match.tanks) {
    // Its own drone timer (t.droneAt, #170): the ground reload does not gate it, only a running burst does (no new rng draw).
    if (t.kind !== 'buggy' || t.hp <= 0 || match.time + EPS < (t.droneAt ?? 0) || t.burst || (t.exit && !t.exit.arrived)) continue;
    let best = null, bestD = Infinity;
    for (const d of match.drones) {
      if (d.side === t.side || !isTarget(d)) continue;
      const dist = Math.hypot(d.x - t.x, d.z - t.z);
      if (dist <= reach && dist < bestD && seesDrone(match, t.side, d)) { best = d; bestD = dist; } // only a drone its side sees
    }
    if (!best) continue;
    turnTurret(t, Math.atan2(best.z - t.z, best.x - t.x), RULES.buggy.turretRate * 4);
    const hit = match.rng() < RULES.buggy.droneChance;
    t.droneAt = match.time + RULES.buggy.droneReload;
    t.reload = Math.max(t.reload, RULES.buggy.droneReload + SIM_DT); // the gun is busy droneReload (the gun's own step takes one step off); a longer ground reload stays
    const y0 = ground(match, t.x, t.z) + BUGGY_MUZZLE;
    match.events.push({ type: 'droneShot', id: t.id, side: t.side, drone: best.id, x: t.x, y: y0, z: t.z, to: { x: best.x, y: best.y, z: best.z }, hit });
    if (hit) hitDrone(match, best, t.id);
  }
  let keep = 0;
  for (const d of match.drones) if (!d.downed) match.drones[keep++] = d;
  match.drones.length = keep;
}

/**
 * The drones `side` sees (side null: all; its own always, the enemy's where it sees the point under them, as protocol.js sends them), drawn
 * `alpha` of the way from the last step to this one, as {x, y, z, heading, side, dive} into `out` (objects reused from `pool`). For the sandbox.
 */
export function dronesShown(match, side, alpha, out, pool, visible) {
  out.length = 0;
  for (const d of match.drones ?? []) {
    if (side === 0 || side === 1) { if (d.side !== side && !(d.kind === 'bomber' ? shownTo(match, side, d) : visible(match, side, d.x, d.z))) continue; }
    const o = pool[out.length] ??= { x: 0.5, y: 0.5, z: 0.5, heading: 0.5, side: 0, dive: 0.5, id: 0, hits: 0 };
    o.id = d.id; // a Gecko's beam finds its drone by it (#349)
    o.x = d.prevX + (d.x - d.prevX) * alpha; o.y = d.prevY + (d.y - d.prevY) * alpha; o.z = d.prevZ + (d.z - d.prevZ) * alpha;
    o.heading = d.heading; o.side = d.side; o.dive = noseAt(d, match.time);
    o.hits = d.hits ?? 0; // a Condor's: what it can still take, 0 while it falls
    o.kind = d.kind ?? 'uav'; o.aim = side === d.side || (side !== 0 && side !== 1) ? (d.kind === 'bomber' ? d.to : aimOf(d)) : null; // its own side's mark on what it was sent at (#375, #397)
    out.push(o);
  }
  return out;
}

/**
 * What Kestrel drone `d` was sent at, for its own side's mark (#397): {target, x, z}, `target` the enemy's id with the place the drone goes for it, or null with
 * the place it was sent to (also while it hunts from there); null once it is on its way back.
 */
export function aimOf(d) {
  if (d.kind === 'bomber' || d.phase === 'back') return null;
  return d.hunts ? { target: null, x: d.post.x, z: d.post.z } : { target: d.target, x: d.centre.x, z: d.centre.z };
}
