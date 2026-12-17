// The Dragonfly, trial version (issue #265): an attack helicopter that flies on fuel from an Airbase of its own. Pure JavaScript (no DOM, no
// Three.js), part of the match's step (match.js), no randomness: the page and the server would run it alike. Only a match made with
// createMatch {trial: true} (the ?sandbox page) sells it or builds an Airbase (`match.trial`); a normal or online match refuses both
// ('kind'), so nothing of this reaches the protocol. The numbers are RULES.dragonfly and RULES.structure.airbase (rules.js).
//
// The unit lives in match.tanks (kind 'dragonfly', kinds.js `air`), but it never drives: stepMatch hands it to stepAir instead of
// drive.js, keeps it out of the ground bodies (it flies over everything), and planRoute / leaveBlocked leave it alone. Its own fields
// (createTank): `y` its height in the world (null until the first step), `prevY`, `fuel` seconds of flight left, `base` the id of its
// Airbase (or null), `mode` 'ground' or 'air', `goal` {x, z} where it flies (null: it hovers), `homing` true while it flies home to land,
// `dry` true after an emergency landing until a Mule has filled it again. `low` true from the turn back for fuel (or the emergency
// landing) until it is full again: the fuel bar shows red then.
//
// Flying (mode 'air'): straight at the goal at `flySpeed` (speeding up at `accel`), turning its nose at `turnRate`, at `flyHeight` metres
// over the higher of the ground under it and the ground `LOOK_AHEAD` metres ahead, climbing or sinking at `climbRate`. No route search.
// Two flying helicopters closer than `separation` metres push apart sideways (in id order, the same on every machine). Fuel runs down one
// second a second while it is in the air (hovering too), and by `shotFuel` a rocket (combat.js fireShell).
// Orders (match.js orderMove, combat.js orderAttack): tap the ground = fly there and hover; tap an enemy = fly to `hoverShare` of its range
// from it (from a building's footprint) and hover there while combat.js fires its rockets; a goal on its own pad = land there. A grounded
// one with fuel takes off for any order. It fires only in the air and never while it flies home.
// Return (homing): in the air, once its fuel is no more than the time to fly to its pad and settle (distance / flySpeed + its height /
// climbRate) plus `reserve` seconds, it drops its order and flies home by itself ('airReturn' event). On the pad it lands ('airLanded')
// and fills up in `refuelTime` seconds from empty while the Airbase has power (power.js `powered`); without power it waits there.
// No Airbase (it fell) and dry: it glides down where it is, to the nearest drivable point ('airDown'), and stands there without defence
// (it fires nothing, and every gun may hit it, mortars too: it is on the ground) until an own Mule stands within `rescueReach` metres of
// its edge; the Mule fills it in `rescueTime` seconds ('airRescued' once full). A helicopter whose Airbase fell takes the first free one
// of its side (by id) as its new home.
// Who hits it in the air (canHitAir): any direct gun of a unit, turret or HQ; never an indirect one (the Beetle), the Scorpion's rockets
// or a splash (blast). Kinds with `noAir` (kinds.js; the Rhino when it comes) cannot either. The Mantis (#246) hooks in here: an
// anti-air kind gets `antiAir` in kinds.js, and canHitAir / RULES[kind].airHit are where it will count double.
// Buying (orderBuyAir): at an own finished Airbase that has no helicopter (alive, or being built there) and power; at most
// KINDS.dragonfly.max a side; the unit cap and the money as orderBuy. It is built in RULES.buildTime.dragonfly seconds on the pad (while
// the Airbase has power) and stands there, landed and full ('built' event).
// Events: {type: 'airReturn' | 'airLanded' | 'airDown' | 'airRescued' | 'airRefuelled', id, side, x, z}.

import { sampleHeight, baseGroundRange } from '../world/level.js';
import { nearestDrivable } from '../world/navgrid.js';
import { RULES } from './rules.js';
import { KINDS, isIndirect, isManual } from './kinds.js';
import { SIM_DT, createTank } from './drive.js';
import { nextSerial } from './unit_numbers.js';
import { STRUCTURES, finishedOf, isBuildingId } from './structures.js';
import { hqGap, targetOf } from './hq.js';
import { canAfford } from './money.js';

export const LOOK_AHEAD = 20; // metres ahead whose ground the flight height also clears
export const ARRIVE_AIR = 1; // metres: at its goal
export const PAD_U = 2; // metres ahead of the Airbase's centre along its heading where the pad's middle is (the fuel tank and tower stand behind)
export const LAND_SNAP = 6; // metres: a goal this close to the own pad is a landing
const GLIDE = 0.5; // share of flySpeed while it glides down dry
const DOWN_FIND = 20; // metres round it in which a dry helicopter looks for ground to land on

/** True for a kind that flies (kinds.js `air`). */
export const isAir = (kind) => KINDS[kind]?.air === true;
/** True while unit `t` is in the air: only then do the anti-air rules count (on the ground everything hits it). */
export const airborne = (t) => isAir(t?.kind) && t.mode === 'air';
/**
 * Whether a gun of unit kind `kind` may aim at a flying unit: every direct gun, never an indirect or manual one (the Beetle, the Scorpion) nor a
 * kind marked `noAir` (the Rhino, when it comes). A building's gun (`kind` a structure kind or undefined) may. Hook for the Mantis (#246): `antiAir`.
 */
export const canHitAir = (kind) => !(KINDS[kind] && (isIndirect(kind) || isManual(kind) || KINDS[kind].noAir === true));
/** Whether a shooter of `kind` may aim at unit `o` now. */
export const mayAim = (kind, o) => !airborne(o) || canHitAir(kind);

/** The middle of Airbase `s`'s pad {x, z} and its top height `y`. */
export function padOf(match, s) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  return { x: s.x + c * PAD_U, z: s.z + n * PAD_U, y: baseGroundRange(match.level, s)[1] + STRUCTURES.airbase.height };
}

const liveAirbase = (match, id) => {
  if (id === null || id === undefined) return null;
  const s = match.structures.find((k) => k.id === id);
  return s && s.kind === 'airbase' && !s.ruin && s.built >= 1 ? s : null;
};

/** The own finished Airbases of `side` without a helicopter (alive and homed there, or being built there), in id order. */
export function freeAirbases(match, side) {
  return match.structures.filter((s) => s.side === side && s.kind === 'airbase' && !s.ruin && s.built >= 1 && !s.make
    && !match.tanks.some((t) => t.hp > 0 && isAir(t.kind) && t.base === s.id));
}

/** Flying units of `kind` the side has: alive, or being built at an Airbase. */
export function airCount(match, side, kind = 'dragonfly') {
  let n = 0;
  for (const t of match.tanks) if (t.side === side && t.hp > 0 && t.kind === kind) n++;
  for (const s of match.structures) if (s.side === side && !s.ruin && s.make?.kind === kind) n++;
  return n;
}

/**
 * Buys a Dragonfly at Airbase `baseId` of `side` (null: the first free one). {ok: true, id} (the Airbase) or {ok: false, reason}: 'ended', 'kind' (a match
 * without `trial`: not for sale), 'locked' (no such finished own Airbase), 'busy' (it has its helicopter), 'max' (KINDS max a side), 'power', 'cap', 'money'.
 */
export function orderBuyAir(match, side, baseId = null, kind = 'dragonfly') {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!match.trial || !isAir(kind) || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  const s = baseId === null ? freeAirbases(match, side)[0] ?? finishedOf(match, side, 'airbase') : liveAirbase(match, baseId);
  if (!s || s.side !== side) return { ok: false, reason: 'locked' };
  if (!freeAirbases(match, side).includes(s)) return { ok: false, reason: 'busy' };
  if (KINDS[kind].max && airCount(match, side, kind) >= KINDS[kind].max) return { ok: false, reason: 'max' };
  if (!s.powered) return { ok: false, reason: 'power' };
  let live = 0;
  for (const t of match.tanks) if (t.side === side && t.hp > 0) live++;
  for (const b of match.structures) if (b.side === side && !b.ruin) live += (b.build ? b.build.queue.length + b.build.ready.length : 0) + (b.make ? 1 : 0);
  if (live >= RULES.unitCap) return { ok: false, reason: 'cap' };
  if (!canAfford(match.money[side], kind)) return { ok: false, reason: 'money' };
  match.money[side] = Math.max(0, match.money[side] - RULES.cost[kind]);
  s.make = { kind, left: RULES.buildTime[kind] };
  if (match.stats) { const st = match.stats[side]; st.bought++; st.boughtBy[kind] = (st.boughtBy[kind] ?? 0) + 1; st.spent += RULES.cost[kind]; }
  match.events.push({ type: 'queued', side, kind });
  return { ok: true, id: s.id };
}

/** The Airbases build their helicopter (powered), and each one done stands on its pad, landed and full. Before the units step. */
export function stepAirbases(match) {
  for (const s of match.structures) {
    if (!s.make) continue;
    if (s.ruin) { s.make = null; continue; } // lost with it
    if (!s.powered) continue;
    s.make.left -= SIM_DT;
    if (s.make.left > 1e-9) continue;
    const kind = s.make.kind, p = padOf(match, s);
    s.make = null;
    const t = createTank({ id: match.nextId++, side: s.side, kind, x: p.x, z: p.z, heading: s.heading, serial: nextSerial(match, s.side) });
    t.base = s.id; t.y = t.prevY = p.y;
    match.tanks.push(t);
    match.events.push({ type: 'built', side: s.side, kind, id: t.id });
  }
}

/**
 * Orders the flying units `tanks` (live, of one side) to (x, z): each flies there and hovers, a group round the point SLOT apart; a point on
 * its own pad lands it. {ok, dests} as orderMove; {ok: false, reason: 'fuel'} when every one is dry.
 */
export function orderFly(match, tanks, x, z) {
  const dests = {};
  const nav = match.nav, b = nav ? { minX: nav.minX, minZ: nav.minZ, maxX: nav.minX + (nav.nx - 1) * nav.cell, maxZ: nav.minZ + (nav.nz - 1) * nav.cell } : null; // over the level only
  tanks.forEach((t, i) => {
    if (t.dry) return;
    const a = (i * 2 * Math.PI) / Math.max(1, tanks.length), r = tanks.length > 1 ? RULES[t.kind].separation * 0.6 : 0;
    let gx = x + Math.cos(a) * r, gz = z + Math.sin(a) * r;
    if (b) { gx = Math.min(b.maxX, Math.max(b.minX, gx)); gz = Math.min(b.maxZ, Math.max(b.minZ, gz)); }
    const base = liveAirbase(match, t.base), pad = base ? padOf(match, base) : null;
    const land = !!pad && Math.hypot(x - pad.x, z - pad.z) <= LAND_SNAP;
    t.goal = land ? { x: pad.x, z: pad.z } : { x: gx, z: gz };
    t.homing = land;
    t.target = null; t.attackAngle = null; t.pick = null; t.home = null;
    dests[t.id] = { x: t.goal.x, z: t.goal.z };
  });
  return Object.keys(dests).length ? { ok: true, dests } : { ok: false, reason: 'fuel' };
}

/** The Return option: the flying units `ids` of `side` fly home and land (a helicopter without an Airbase: 'base'). */
export function orderHome(match, side, ids) {
  let any = false;
  for (const t of match.tanks) {
    if (t.side !== side || t.hp <= 0 || !isAir(t.kind) || !ids.includes(t.id)) continue;
    const base = liveAirbase(match, t.base) ?? claimBase(match, t);
    if (!base || t.dry) continue;
    const p = padOf(match, base);
    t.goal = { x: p.x, z: p.z }; t.homing = true; t.target = null;
    any = true;
  }
  return any ? { ok: true } : { ok: false, reason: 'base' };
}

/** Takes the first free own Airbase as `t`'s home (its own fell); null without one. */
function claimBase(match, t) {
  const s = freeAirbases(match, t.side)[0] ?? null;
  t.base = s ? s.id : null;
  return s;
}

/** Seconds `t` needs to fly to (x, z) and settle there from its height now. */
export function timeTo(match, t, x, z) {
  const R = RULES[t.kind];
  return Math.hypot(x - t.x, z - t.z) / R.flySpeed + Math.max(0, (t.y ?? 0) - sampleHeight(match.level, x, z)) / R.climbRate;
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** One step of flying unit `t` (see the header): from stepMatch, in match.tanks order, instead of drive.js. */
export function stepAir(match, t) {
  const R = RULES[t.kind], level = match.level;
  t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret;
  t.path = null; t.dest = null; t.stranded = null; t.held = 0; t.blocker = null; // never driven (a yield or makeRoom asks nothing of it)
  const ground = sampleHeight(level, t.x, t.z);
  if (t.y === null || t.y === undefined) t.y = ground;
  t.prevY = t.y;
  let base = liveAirbase(match, t.base);
  if (!base && t.base !== null) { t.base = null; t.homing = false; }
  if (!base) base = claimBase(match, t);
  const pad = base ? padOf(match, base) : null;
  const target = t.target === null ? null : targetOf(match, t.target);
  if (t.target !== null && !target) { t.target = null; t.attackAngle = null; }

  if (t.mode === 'ground') {
    t.speed = 0;
    const onPad = !!pad && Math.hypot(t.x - pad.x, t.z - pad.z) <= LAND_SNAP;
    t.y = onPad ? pad.y : ground;
    if (onPad && base.powered && t.fuel < R.fuel) {
      t.fuel = Math.min(R.fuel, t.fuel + (R.fuel / R.refuelTime) * SIM_DT);
      if (t.fuel >= R.fuel) t.low = false;
      if (t.fuel >= R.fuel) match.events.push({ type: 'airRefuelled', id: t.id, side: t.side, x: t.x, z: t.z });
    } else if (!onPad && t.fuel < R.fuel && muleNear(match, t)) {
      t.fuel = Math.min(R.fuel, t.fuel + (R.fuel / R.rescueTime) * SIM_DT);
      if (t.fuel >= R.fuel) { t.dry = false; t.low = false; match.events.push({ type: 'airRescued', id: t.id, side: t.side, x: t.x, z: t.z }); }
    }
    const wants = (t.goal && !(onPad && t.homing && Math.hypot(t.goal.x - t.x, t.goal.z - t.z) <= LAND_SNAP)) || target;
    if (wants && !t.dry && t.fuel > R.reserve) { t.mode = 'air'; t.homing = t.homing && !!t.goal; }
    else { if (t.homing) t.goal = null; t.homing = false; return; }
  }

  // In the air.
  t.fuel = Math.max(0, t.fuel - SIM_DT);
  if (t.fuel <= 0 && !t.dry) { // dry: glide down where it is
    t.dry = true; t.low = true; t.homing = false; t.target = null;
    const p = nearestDrivable(match.nav, t.x, t.z, DOWN_FIND) ?? { x: t.x, z: t.z };
    t.goal = { x: p.x, z: p.z };
  }
  if (!t.dry && !t.homing && pad && t.fuel <= timeTo(match, t, pad.x, pad.z) + R.reserve) {
    t.homing = true; t.low = true; t.target = null; t.goal = { x: pad.x, z: pad.z };
    match.events.push({ type: 'airReturn', id: t.id, side: t.side, x: t.x, z: t.z });
  }
  const tgt = t.homing || t.dry ? null : t.target === null ? null : targetOf(match, t.target);
  let want = t.goal, face = null;
  if (tgt) { // stand off at hoverShare of the range from it, on the line from it to the helicopter
    const gap = isBuildingId(tgt.id) ? hqGap(tgt, t.x, t.z) : Math.hypot(tgt.x - t.x, tgt.z - t.z);
    const d = Math.hypot(tgt.x - t.x, tgt.z - t.z) || 1, stand = R.range * R.hoverShare;
    want = gap > R.range * 0.95 ? { x: t.x + ((tgt.x - t.x) / d) * (gap - stand), z: t.z + ((tgt.z - t.z) / d) * (gap - stand) } : null;
    face = Math.atan2(tgt.z - t.z, tgt.x - t.x);
    t.goal = null;
  }
  // Speed and heading towards `want`.
  const top = R.flySpeed * (t.dry ? GLIDE : 1);
  let vx = 0, vz = 0;
  if (want) {
    const dx = want.x - t.x, dz = want.z - t.z, d = Math.hypot(dx, dz);
    const brake = Math.sqrt(2 * R.accel * Math.max(0, d - ARRIVE_AIR * 0.5));
    t.speed = Math.min(top, t.speed + R.accel * SIM_DT, brake);
    if (d > 1e-6) {
      const step = Math.min(d, t.speed * SIM_DT);
      vx = (dx / d) * step; vz = (dz / d) * step;
      if (d > ARRIVE_AIR) face ??= Math.atan2(dz, dx);
    }
  } else t.speed = Math.max(0, t.speed - R.accel * SIM_DT);
  // Keep clear of the other flying ones: a push apart, by id order.
  for (const o of match.tanks) {
    if (o === t || o.hp <= 0 || !airborne(o)) continue;
    const dx = t.x - o.x, dz = t.z - o.z, d = Math.hypot(dx, dz);
    if (d >= R.separation) continue;
    const k = ((R.separation - d) / R.separation) * R.flySpeed * 0.5 * SIM_DT;
    if (d > 1e-6) { vx += (dx / d) * k; vz += (dz / d) * k; } else { vx += t.id < o.id ? -k : k; }
  }
  t.x += vx; t.z += vz;
  if (face !== null) {
    const turn = wrap(face - t.heading), s = R.turnRate * SIM_DT;
    t.heading = Math.abs(turn) <= s ? face : t.heading + Math.sign(turn) * s;
  }
  // Height: over the ground here and ahead, or down onto the pad (or the ground, dry).
  const here = sampleHeight(level, t.x, t.z);
  const goalNow = t.goal && Math.hypot(t.goal.x - t.x, t.goal.z - t.z) <= ARRIVE_AIR;
  let wantY;
  if (t.dry) wantY = goalNow ? here : here + R.flyHeight * 0.5;
  else if (t.homing && pad && goalNow) wantY = pad.y;
  else {
    const h = t.heading, ahead = sampleHeight(level, t.x + Math.cos(h) * LOOK_AHEAD, t.z + Math.sin(h) * LOOK_AHEAD);
    wantY = Math.max(here, ahead) + R.flyHeight;
  }
  const dy = wantY - t.y, cs = R.climbRate * SIM_DT;
  t.y = Math.abs(dy) <= cs ? wantY : t.y + Math.sign(dy) * cs;
  t.y = Math.max(t.y, here);
  // Down: on the pad (homing) or the ground (dry).
  if (goalNow && Math.abs(t.y - wantY) < 1e-6 && (t.dry || (t.homing && pad))) {
    t.mode = 'ground'; t.speed = 0; t.goal = null;
    match.events.push({ type: t.dry ? 'airDown' : 'airLanded', id: t.id, side: t.side, x: t.x, z: t.z });
    t.homing = false;
  } else if (goalNow && !t.homing && !t.dry) t.goal = null; // arrived: it hovers
}

/** Whether an own live Mule stands within rescueReach of grounded `t`'s edge. */
function muleNear(match, t) {
  const reach = RULES[t.kind].rescueReach + RULES[t.kind].bodyRadius;
  for (const o of match.tanks) if (o.side === t.side && o.hp > 0 && o.kind === 'salvage' && Math.hypot(o.x - t.x, o.z - t.z) <= reach + RULES.salvage.bodyRadius) return true;
  return false;
}

/** The fuel share of `t` (0..1), or null for a unit that has none. */
export const fuelShare = (t) => (isAir(t?.kind) ? Math.max(0, Math.min(1, t.fuel / RULES[t.kind].fuel)) : null);
