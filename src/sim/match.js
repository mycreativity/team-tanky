// The match: many tanks on one level, the orders they take and one step of SIM_DT for all of
// them. Pure JavaScript (no DOM, no Three.js), so the Node server and the page run the same
// rules. The state changes only through orderMove, orderAttack and stepMatch, and all
// randomness comes from `match.rng` (seeded), so the same seed, orders and steps always give
// the same match (orderBuy, below, is the fourth way in: a queued unit; orderPlace, structures.js, the fifth: a placed building). Each tank drives by the rules in drive.js and fights by those in combat.js
// (attack orders, turrets, shells, craters). In mode 'duel' the match also pays the
// income and decides the result by the rules in result.js (a side's HQ destroyed, or the clock); a 'sandbox' match never does either
// and never ends.
// Buildings and felled trees change the navigation grid, so every match needs a grid of its own.
//
// The start (issue #294): in a duel each side's HQ stands finished at its base site from the first step (placeStartHq), facing the other
// base; nobody places or rebuilds it. Each side gets RULES.duelStart units (none today) round its start point (side 0 the bay base, side 1
// the massif base), facing the centre of the field (the midpoint between the two starts), and RULES.startMoney.
// A side's home (homePoint, homeRegion) is its HQ while it has one, else its start point.
//
// Destroyed units (issue #294): a unit at 0 hp leaves no wreck. combat.js removes it from match.tanks, adds a scorch mark {x, z, r} to
// match.scorch (kept the whole match, sent whole in every snapshot) and the event {type: 'exploded', id, side, kind, x, z, heading}.
//
// Group orders: one tank goes to the point itself (planRoute's rules). A group gets slots:
//   - the first slot is the point, snapped as for one tank (8 m, in the tanks' region);
//   - the others are the points of a triangular lattice SLOT_SPACING metres apart around it,
//     nearest first, each taken as it is or snapped to the nearest drivable cell centre
//     within SLOT_SNAP metres in the tanks' region, and kept only when it lies in a straight
//     drivable line from the first slot (not across a cliff or the water) and at least
//     SLOT_GAP metres from every slot already kept. The search stops after SLOT_RINGS rings
//     beyond what the group needs; tanks left over share the nearest slot;
//   - the slots farthest along the way the group travels go first, each to the nearest tank
//     not yet given one, so the front tanks drive to the far slots and nobody has to cross
//     the formation to reach theirs.
//   - Each tank of the group keeps its slot and the order's number (`groupSlot`, {group, x, z,
//     swaps, partner, swapTry}; match.nextGroup counts the group orders). The slots are dealt again as the tanks
//     arrive (issue #56): a tank held for YIELD_AFTER seconds by a tank of the same order that
//     is parked on its own slot within YIELD_NEAR_DEST metres of the mover's slot (where the
//     parked one never gives way, below) swaps slots with it, when the parked tank stands
//     nearer the mover's slot than the mover does: the parked tank drives on to the mover's
//     slot and the mover takes the one it leaves. So a tank slowed on the way (a heavy uphill)
//     is never shut out of the formation by one that got there first. A tank swaps at most
//     MAX_SWAPS times an order. Both routes are planned at once, or neither changes (then the
//     mover tries again after SWAP_RETRY seconds at the earliest, `swapTry`). While the
//     parked tank is still on its way out (it may first turn on the spot), the wait does not
//     count towards the mover giving up its order (drive.js GIVE_UP_NEAR).
//
// Avoidance: each tank avoids the other live tanks as it drives (steering, a
// speed cap and a step that never overlaps two bodies; see the header of drive.js). The match
// adds yielding, which needs more than one tank:
//   - A tank held up for YIELD_AFTER seconds by a tank of its own side that has no order
//     (idle, or one that gave up its order) makes that tank give way, unless the idle tank
//     stands within YIELD_NEAR_DEST metres of the mover's destination (then the mover simply
//     stops close by, as drive.js says, unless the two swap slots as above), or it gave up an order itself less than YIELD_REST
//     seconds ago (it is stuck too; asking again at once would keep it standing with an
//     order for longer than the give-up time).
//   - A tank that is itself giving way does not ask one that gave up giving way (`yieldSpot`),
//     until that one is YIELD_MOVED metres from there in a straight line: rocking on the spot does
//     not count (#430). Else stuck tanks ask each other for ever. A tank with an order of its own
//     may ask it again after YIELD_REST, so nothing stands in a player's way for good.
//   - The idle tank gets a short order: forward along the mover's route, every YIELD_STEP
//     metres from where the idle tank stands, to the first point beside the route with room
//     (drivable, in reach sideways in a straight drivable line, at least the two radii plus
//     YIELD_CLEAR off the route and its destination, and clear of every other body). So on a
//     single-file bridge it drives on ahead of the mover to the far bank and pulls aside. With
//     no such point within YIELD_SEARCH metres of route, it goes to the nearest point around
//     itself clear of the route. The mover keeps its order and drives on behind it.
//   - Enemy tanks never yield. Two moving groups meeting head on in a choke (any sides) jam:
//     with bodies of 2.9 and 3.6 m radius a 14 m bridge holds one stream, and the tanks in
//     the jam give up their orders after 8 s (combat settles it between enemies; a new order
//     between friends). On open ground two groups pass each other.
//   - A tank with an attack order is busy and never gives way.
// Tanks are stepped in the order of match.tanks (by id); that order is fixed, so the result
// is deterministic. A tank that gives up its order adds {type: 'halted', id} to match.events;
// giving up ends an attack order too, unless its target is in range (it stands and fires on).
// Route searches made in the step (chases, routes planned again) share the match's budget of
// one long search a step, taken in turns (src/sim/plans.js); orderMove answers at once.
//
// Trees (issue #33, src/sim/trees.js): the Bison knocks over sparse pines on a shortcut, missed shells fell them too;
// match.felled lists every felled pine {id, t, dx, dz}, and at the start of a step the ones whose fall is over open
// their cells (stepTrees).
// One step: attack orders chase or stop (combat.js steerAttacks), every live tank drives,
// then shells land, tanks fire and the destroyed explode (combat.js stepCombat), the
// clock advances, and in a duel the money comes in (money.js: before the result, so a side
// whose last tank died with a light tank's price just reached stays in) and the result is
// evaluated (result.js), and the statistics count the step (stats.js). Once match.result is
// set a step does nothing at all: the clock, the tanks, the shells in flight stay as they were, and orderMove and orderAttack refuse
// with the reason 'ended' (nothing changes).
//
// Money and buying (polish task 17; the build queue t33): match.money and match.rate per side (money.js; income
// only in a duel). orderBuy(match, side, kind) is the order {type: 'buy', kind}: refused with
// 'ended' once there is a result, 'kind' for no unit kind, 'cap' when the
// side's live tanks plus queued units reach RULES.unitCap, 'queue' when
// RULES.buildQueueMax units are queued, 'money' when it cannot pay RULES.cost[kind] (checked in that
// order; nothing changes). Accepted, it takes the money, queues the unit (src/sim/build.js: built one
// at a time in RULES.buildTime[kind] seconds, then it drives out of the base), counts it in match.stats
// (bought) and adds the event {type: 'queued', side, kind}; the tank itself comes later with the event
// {type: 'built', side, kind, id} (match.nextId only grows, so ids stay unique through the match and the
// order of match.tanks stays by id).
// The spawn spot (spawnSpot; the spec's "Spawning" rule): where a finished unit stops after the bay, in front of its building:
// from the build door's lane (doors.js) at the building's front, EXIT_RUN metres plus SPAWN_CLEAR on along its heading. From there the nearest
// free drivable spot: rings SPAWN_RING metres apart out to SPAWN_SEARCH, each tried from
// straight ahead outwards to both sides, the first point that is drivable, in the region in front of
// the building, at least the tank's radius off its footprint (baseDistance), at least
// the two radii plus SPAWN_GAP from every live tank, and with the way from the building's front
// to it clear (LANE_SHARE of the two radii off every body). A tank standing in the way keeps the unit waiting
// inside. No randomness.

import { cellIndex, mainRegion, regionAt, segmentClear, speedAt, nearestDrivable } from '../world/navgrid.js';
import { baseDistance } from '../world/level.js';
import { mulberry32, DEFAULT_SEED } from './rng.js';
import { nextSerial } from './unit_numbers.js';
import { RULES, damageSlowOf, hurtShare, maxOf } from './rules.js';
import { KINDS, isKind } from './kinds.js';
import { createBodyGrid, fillBodyGrid } from './body_grid.js';
import { SIM_DT, bodyRadius, createTank, createTrackLog, planRoute, planStart, snapOrder, standOf, stepDrive } from './drive.js';
import { attackInRange, dropPick, isSoft, steerAttacks, stepCombat } from './combat.js';
import { askPlan, createPlans, endPlans, startPlans } from './plans.js';
import { stepResult } from './result.js';
import { stepLead } from './final_phase.js';
import { createStats, tallyStep } from './stats.js';
import { canAfford, incomeRate, stepMoney } from './money.js';
import { enqueue, pendingCount, stepBuild } from './build.js';
import { DOORS_OF } from './doors.js';
import { addStructure, finishedOf, footprint, frontDir, hqOf, stepStructures, structureMaxHp } from './structures.js';
import { deploys, hasDrones, isBomber, isRadar } from './kinds.js';
import { dropDeployWish, stepDeploy } from './deploy.js';
import { stepRack } from './uav.js';
import { stepRail } from './bomber.js';
import { stepMast, stepRadar } from './radar.js';
import { digs, isAmbush, needsOf } from './kinds.js';
import { stepAmbush } from './atgm.js';
import { stepDig } from './dig.js';
import { updatePower } from './power.js';
import { fellAt, initTrees, stepTrees } from './trees.js';
import { relabelRegions } from '../world/navgrid.js';
import { isAir, orderBuyAir, orderFly, stepAir, stepAirbases } from './air.js';
import { allows, normalLoadout } from './loadout.js';

export { orderAttack, matchBusy } from './combat.js';
export { orderBuild } from './structures.js';
export { orderDeploy } from './deploy.js';
export { orderBuyAir, orderHome } from './air.js';

const HOME_R = 20; // metres round a side's HQ or start point that tell its region (homeRegion): beyond an HQ standing on the very point
const START_AHEAD = 12; // metres in front of a standing HQ's front where the start units gather (createMatch)
/** The point `d` metres ahead of building `b`'s centre along its heading. */
const ahead = (b, d) => ({ x: b.x + Math.cos(b.heading) * d, z: b.z + Math.sin(b.heading) * d, kind: b.kind });
const FRONT_R = 10; // metres round the search's start in front of a building that tell the region its units come out in
const SLOT_SPACING = 8; // metres between neighbouring slots of a group
const SLOT_GAP = 7; // metres between two slots at least, after snapping
const SLOT_SNAP = 3; // metres; a lattice point on blocked ground moves at most this far
const SLOT_RINGS = 3; // lattice rings searched beyond the ones the group needs
const MAX_SWAPS = 3; // times a tank may swap slots with a parked tank of its group in one order
const SWAP_RETRY = 1; // seconds after a swap that could not be planned before the mover tries again
const startGap = () => 2 * Math.max(RULES.light.bodyRadius, RULES.heavy.bodyRadius) + 0.4; // metres between start tanks (read at use: ?admin overrides RULES after load)
const YIELD_AFTER = 1; // seconds a tank is held by an idle tank of its side before that one gives way
const YIELD_NEAR_DEST = 15; // metres; an idle tank this close to the mover's destination stays put
const YIELD_CLEAR = 1; // metres beyond the two radii between a yield point and the mover's route
const YIELD_STEP = 2; // metres between the points tried along the mover's route
const YIELD_SEARCH = 80; // metres of the mover's route searched for room to the side
const YIELD_AROUND = 24; // metres around the idle tank searched when the route has no room
const DUG_LAST = 1e4; // makeRoom: added to a dug-in Armadillo's distance, so everybody else goes first
const ROUND_CLEAR = 0.6, ROUND_MOVED = 4; // metres beyond the two radii on the way round a dug-in Armadillo, and between two places a way round is looked for from (#431)
const YIELD_REST = 3; // seconds after giving up an order before a tank is asked to give way
const YIELD_MOVED = 8; // metres from where it failed that count as having moved: more than a wheeled unit's shuffle
const ARRIVE_NEAR = 1; // metres; a tank without a path this close to its slot is parked on it
const spawnClear = () => RULES.heavy.bodyRadius + 0.4; // metres from the building's front to where the search for a spawn spot starts
const SPAWN_RING = 2; // metres between the rings searched for a spawn spot
const SPAWN_SEARCH = 30; // metres from the start of the search to its last ring
const EXIT_RUN = 5; // metres past the base building's front where the search for a spot starts: a tank left there does not block the next one's way out
const LANE_SHARE = 0.55; // the way out only needs the hulls' width, about this share of the two radii (half the lengths)
const SPAWN_GAP = 0.6; // metres between a new tank's body and any other

/**
 * A new match on a level and its own navigation grid (buildNavGrid(level); the match changes
 * it). `mode` is 'sandbox' or 'duel'; both start with RULES.duelStart units per side at its start point (see the header). `seed` seeds match.rng. `combat: false` leaves combat out of the step (for
 * tests of driving alone); the game always fights. `startHq` (default: true in a duel, false in a sandbox) places each side's finished HQ
 * (placeStartHq). `trial: true` (the ?sandbox page only, never
 * the server) sells the kinds on trial: the Dragonfly and its Airbase (issue #265, air.js); without it both are refused ('kind').
 */
export function createMatch(level, nav, { mode = 'sandbox', seed = DEFAULT_SEED, combat = true, startHq = mode === 'duel', trial = false, loadouts = null } = {}) {
  const match = {
    level, nav, mode, combat, seed, time: 0,
    trial: trial === true, // issue #265: the kinds on trial (the Dragonfly and its Airbase, air.js) are for sale; only the ?sandbox page sets it
    tanks: [], shells: [], craters: [], soot: [],
    scorch: [], // one mark {x, z, r} per destroyed unit, kept the whole match (issue #294; combat.js)
    drones: [], droneOrders: [[], []], // the Kestrels' drones in the air and each side's waiting drone orders (issue #263, uav.js)
    flights: [], strikeCharge: [0, 0], strikeUsed: [false, false], // the Vultures in the air, each side's meter and whether it sent its one (issue #437, airstrike.js)
    bombs: [], // destroyed loaded Condors still to explode, one a step (issue #375, bomber.js)
    // soot: permanent explosion marks (hq.js addSoot)
    structures: [], nextStructure: 0, // placed buildings, the HQs too (src/sim/structures.js)
    power: null, // who gets power (src/sim/power.js)
    result: null,
    vitalDamage: [0, 0], // per side: hit points its HQ lost so far (structures.js damageStructure); it decides nothing since #356 (result.js scoreOf)
    lead: null, // who is ahead in the final phase, as told (final_phase.js)
    money: [RULES.startMoney, RULES.startMoney], // per side (money.js)
    moneyCarry: [0, 0], // per side: the income's part of a whole not paid yet (money.js stepMoney; issue #32)
    rate: [0, 0], // money a second per side, as last credited (money.js)
    stats: createStats(), // per side: destroyed, lost, shots, hits, tanks bought (stats.js)
    tracks: createTrackLog(),
    events: [],
    rng: mulberry32(seed),
    nextId: 1,
    serials: [0, 0], // per side: how many units it has had (never reused in a match); tank.serial is the number its plates show (unit_numbers.js nextSerial)
    nextGroup: 1, // the number of the next group order (orderMove: groupSlot)
    radar: [0, 1].map(() => ({ contacts: [], last: new Map() })), // what each side's Owl found in the last turn (issue #390, radar.js)
    plans: createPlans(), // the route-search budget and its queue (src/sim/plans.js)
  };
  match.rate = [incomeRate(), incomeRate()];
  initTrees(match); // the pines the Bison and shells may fell (trees.js)
  relabelRegions(nav); // and the felling kinds' regions
  match.loadouts = Object.freeze([0, 1].map((side) => normalLoadout(loadouts?.[side]))); // issue #271: per side the units it may buy, fixed at the start; null: every unit (loadout.js)
  const hqs = startHq ? [0, 1].map((side) => placeStartHq(match, side)) : null;
  updatePower(match);
  const centre = islandCentre(level);
  for (const side of [0, 1]) {
    const base = hqs ? ahead(hqs[side], hqs[side].length / 2 + START_AHEAD) : baseOf(level, side); // with the HQ standing on the base site: in front of it
    const facing = Math.atan2(centre.z - base.z, centre.x - base.x);
    const kinds = ['light', 'heavy'].flatMap((kind) => Array(RULES.duelStart[kind] ?? 0).fill(kind));
    if (!kinds.length) continue;
    const slots = groupSlots(nav, mainRegion(nav, base.x, base.z, HOME_R), base.x, base.z, kinds.length, facing, startGap());
    if (!slots.ok || slots.points.length < kinds.length) throw new Error(`createMatch: no room for the start units at the ${base.kind} base`);
    kinds.forEach((kind, i) => {
      const p = slots.points[i];
      const heading = Math.atan2(centre.z - p.z, centre.x - p.x);
      const t = createTank({ id: match.nextId++, side, kind, x: p.x, z: p.z, heading, serial: nextSerial(match, side) });
      match.tanks.push(t);
    });
  }
  return match;
}

/**
 * The finished HQ of `side` at its base site (baseOf), its front towards the other base (structures.js frontDir), at full health; returns
 * it (issue #294). No placing rule is checked: the level's base site is the HQ's place. Its 'placed' event is told as any building's.
 */
export function placeStartHq(match, side) {
  const base = baseOf(match.level, side);
  const s = addStructure(match, side, 'hq', footprint(match.level, 'hq', base.x, base.z, frontDir(match.level, side)), { cost: 0, buildTime: 1 });
  s.built = 1; s.hp = structureMaxHp(s);
  delete match.stats[side].builtBy.hq; // not bought
  return s;
}

/**
 * Orders the side's tanks `ids` to (x, z). Ids that are not live tanks of that side are
 * ignored (as are repeats). One tank goes to the point by planRoute's rules; a group gets
 * slots around it (see the header). Returns {ok: true, dests: {[id]: {x, z}}} with the tanks
 * that got a route, or {ok: false, reason}: 'ended' once match.result is set (nothing
 * changes, no route search), 'no tanks' when no id is a live tank of the side, 'blocked' for
 * a point that is not a finite number, else the reason of the first tank refused ('blocked' |
 * 'unreachable').
 */
export function orderMove(match, side, ids, x, z) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (!Array.isArray(ids)) return { ok: false, reason: 'no tanks' };
  const tanks = [];
  for (const id of ids) {
    const t = match.tanks.find((k) => k.id === id);
    if (t && t.side === side && t.hp > 0 && !tanks.includes(t)) tanks.push(t); // also one that still drives out of its building: it goes on from the end of its lane (#362)
  }
  if (!tanks.length) return { ok: false, reason: 'no tanks' };
  if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, reason: 'blocked' };
  if (tanks.some((t) => isAir(t.kind))) { // the flying ones fly straight there (issue #265, air.js); the others as ever
    const flyers = tanks.filter((t) => isAir(t.kind)), rest = tanks.filter((t) => !isAir(t.kind));
    const air = orderFly(match, flyers, x, z);
    if (!rest.length) return air;
    const ground = orderMove(match, side, rest.map((t) => t.id), x, z);
    if (!ground.ok) return air.ok ? air : ground;
    return { ...ground, dests: { ...ground.dests, ...(air.dests ?? {}) } };
  }
  const nav = match.nav;
  if (tanks.length === 1) {
    const r = planRoute(nav, tanks[0], x, z);
    if (r.ok) { endOrders(match, tanks[0]); tanks[0].groupSlot = null; }
    return r.ok ? { ok: true, dests: { [tanks[0].id]: r.dest } } : { ok: false, reason: r.reason };
  }

  // The tanks' region: that of the first tank with drivable ground near it.
  let region = 0;
  for (const t of tanks) {
    const from = planStart(nav, t);
    if (from && (region = regionAt(nav, from.x, from.z))) break;
  }
  let cx = 0, cz = 0;
  for (const t of tanks) { const at = standOf(t); cx += at.x / tanks.length; cz += at.z / tanks.length; }
  const facing = Math.atan2(z - cz, x - cx);
  const slots = groupSlots(nav, region, x, z, tanks.length, facing);
  if (!slots.ok) return { ok: false, reason: slots.reason };

  // Far slots first, each to the nearest tank without one; tanks left over share the nearest slot.
  const along = (p) => (p.x - x) * Math.cos(facing) + (p.z - z) * Math.sin(facing);
  const far = slots.points.map((p, i) => i).sort((a, b) => along(slots.points[b]) - along(slots.points[a]) || a - b);
  const slotOf = new Map();
  for (const i of far) {
    const p = slots.points[i];
    let best = null, bestD = Infinity;
    for (const t of tanks) {
      if (slotOf.has(t)) continue;
      const at = standOf(t), d = Math.hypot(at.x - p.x, at.z - p.z);
      if (d < bestD) { best = t; bestD = d; }
    }
    if (best) slotOf.set(best, p);
  }
  for (const t of tanks) {
    if (slotOf.has(t)) continue;
    let best = slots.points[0], bestD = Infinity;
    const at = standOf(t);
    for (const p of slots.points) {
      const d = Math.hypot(at.x - p.x, at.z - p.z);
      if (d < bestD) { best = p; bestD = d; }
    }
    slotOf.set(t, best);
  }

  const dests = {};
  let refused = null, any = false;
  const group = match.nextGroup ?? 1; // ?? : a match from before the counter
  match.nextGroup = group + 1;
  for (const t of tanks) {
    const p = slotOf.get(t);
    const r = planRoute(nav, t, p.x, p.z);
    if (r.ok) {
      dests[t.id] = r.dest; any = true; endOrders(match, t);
      t.groupSlot = { group, x: r.dest.x, z: r.dest.z, swaps: 0, partner: null, swapTry: null };
    } else refused ??= r.reason;
  }
  if (!any) return { ok: false, reason: refused };
  return { ok: true, dests };
}

/**
 * The side buys a tank of `kind` (see the header): {ok: true, id} for the new tank, or
 * {ok: false, reason: 'ended' | 'kind' | 'locked' | 'needs' | 'max' | 'cap' | 'queue' | 'money'} (nothing changes). 'max' (story 01): the side already
 * has maxOf(kind) (rules.js) of the kind alive, queued or waiting to drive out (ownedCount). 'locked': the side has no finished, live building
 * of KINDS[kind].buyAt (its HQ extension, issue #295). 'needs': nor of KINDS[kind].needs (the Bear a Plant, #433). 'queue' counts the queue of that building only.
 */
export function orderBuy(match, side, kind) {
  if (match.result) return { ok: false, reason: 'ended' };
  if (isKind(kind) && !allows(match.loadouts?.[side], kind)) return { ok: false, reason: 'loadout' }; // issue #271: outside the side's loadout
  if (!isKind(kind) || (side !== 0 && side !== 1)) return { ok: false, reason: 'kind' };
  if (KINDS[kind].trial && !match.trial) return { ok: false, reason: 'kind' }; // issue #265: not for sale outside the sandbox
  if (isAir(kind)) return orderBuyAir(match, side, null, kind); // at its own Airbase (air.js)
  const building = finishedOf(match, side, KINDS[kind].buyAt);
  if (!building) return { ok: false, reason: 'locked' };
  if (needsOf(kind) && !finishedOf(match, side, needsOf(kind))) return { ok: false, reason: 'needs' }; // the Bear without a Plant (#433)
  if (ownedCount(match, side, kind) >= maxOf(kind)) return { ok: false, reason: 'max' }; // story 01: one Scorpion a side
  if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap) return { ok: false, reason: 'cap' };
  if (building.build.queue.length >= RULES.buildQueueMax) return { ok: false, reason: 'queue' };
  if (!canAfford(match.money[side], kind)) return { ok: false, reason: 'money' };
  match.money[side] = Math.max(0, match.money[side] - RULES.cost[kind]);
  enqueue(match, side, kind);
  if (match.stats) { const st = match.stats[side]; st.bought++; st.boughtBy[kind]++; st.spent += RULES.cost[kind]; } // here, not from the event: a buy between steps lands before the step's events
  match.events.push({ type: 'queued', side, kind });
  return { ok: true, queued: building.build.queue.length };
}

/** Units of `kind` the side has: alive (also driving out), queued, or built and waiting to drive out, at any building. */
export function ownedCount(match, side, kind) {
  let n = 0;
  for (const t of match.tanks) if (t.side === side && t.hp > 0 && t.kind === kind) n++;
  for (const s of match.structures) {
    if (s.side !== side || s.ruin || !s.build) continue;
    for (const q of s.build.queue) if (q === kind) n++;
    for (const q of s.build.ready) if (q === kind) n++;
  }
  return n;
}

/** Live tanks of `side`. */
export function liveCount(match, side) {
  let n = 0;
  for (const t of match.tanks) if (t.side === side && t.hp > 0) n++;
  return n;
}

/**
 * Where a unit of `kind` leaving `building` stops (see the header): {x, z, heading} facing the
 * centre of the field, or null when no spot within the search is free.
 */
export function spawnSpot(match, building, kind) {
  const { level, nav } = match;
  const centre = islandCentre(level);
  const facing = building.heading, lane = DOORS_OF[building.kind][0].v, front = building.length / 2, ahead = front + EXIT_RUN + spawnClear();
  const ax = building.x + Math.cos(facing) * ahead - Math.sin(facing) * lane, az = building.z + Math.sin(facing) * ahead + Math.cos(facing) * lane;
  const fx = building.x + Math.cos(facing) * front - Math.sin(facing) * lane, fz = building.z + Math.sin(facing) * front + Math.cos(facing) * lane; // the lane at the building's front
  const region = mainRegion(nav, ax, az, FRONT_R);
  const r = RULES[kind].bodyRadius;
  // The live tanks near enough to matter, once per call (issue #115: a unit that cannot get out searches
  // every step): every point of the search lies within SPAWN_SEARCH of (ax, az) and every way out within `reach`, so a
  // body farther than that plus its clearance and a margin can neither cover a point nor touch a way out.
  const reach = Math.max(SPAWN_SEARCH, Math.hypot(fx - ax, fz - az)) + 2;
  const near = spawnBodies;
  let count = 0;
  const add = (o) => {
    const br = bodyRadius(o), body = r + br + SPAWN_GAP, lane = LANE_SHARE * (r + br) + SPAWN_GAP;
    if (Math.hypot(o.x - ax, o.z - az) >= reach + Math.max(body, lane)) return;
    if (near.length < 4 * (count + 1)) near.push(0, 0, 0, 0);
    near[4 * count] = o.x; near[4 * count + 1] = o.z; near[4 * count + 2] = body; near[4 * count + 3] = lane;
    count++;
  };
  for (const o of match.tanks) if (o.hp > 0 && !isAir(o.kind)) add(o); // a helicopter is not in the way (issue #265)
  const free = (x, z) => {
    if (!(speedAt(nav, x, z) > 0) || (region && regionAt(nav, x, z) !== region)) return false;
    if (baseDistance(building, x, z) < r) return false;
    for (let i = 0; i < count; i++) if (within(x - near[4 * i], z - near[4 * i + 1], near[4 * i + 2])) return false;
    for (let i = 0; i < count; i++) if (nearSegment(near[4 * i], near[4 * i + 1], fx, fz, x, z, near[4 * i + 3])) return false; // the way from the building's front to the spot is clear too
    return true;
  };
  for (let rad = 0; rad <= SPAWN_SEARCH; rad += SPAWN_RING) {
    const n = rad ? Math.max(8, Math.round((2 * Math.PI * rad) / SPAWN_RING)) : 1;
    // Straight ahead first, then outwards to both sides (left before right).
    for (let k = 0; k <= n / 2; k++) {
      for (const sgn of k && k < n / 2 ? BOTH_SIDES : AHEAD_ONLY) {
        const a = facing + sgn * (k * 2 * Math.PI) / n;
        const x = ax + Math.cos(a) * rad, z = az + Math.sin(a) * rad;
        if (free(x, z)) return { x, z, heading: Math.atan2(centre.z - z, centre.x - x) };
      }
    }
  }
  return null;
}

/**
 * A finished unit cannot get out (no free spot): the idle own tank nearest the building's front drives
 * off the apron, to a free point just beyond the search area. One tank at a time. A dug-in Armadillo only when nobody else is there (#431): else a hall
 * walled in by them would never open again.
 */
function makeRoom(match, building) {
  const b = building.build, side = building.side;
  const busy = match.tanks.find((t) => t.id === b.roomId);
  if (busy && busy.hp > 0 && busy.path && busy.held < YIELD_AFTER) return; // one at a time, unless it is stuck
  const h = building.heading, u = building.length / 2, lane = DOORS_OF[building.kind][0].v;
  const fx = building.x + Math.cos(h) * u - Math.sin(h) * lane, fz = building.z + Math.sin(h) * u + Math.cos(h) * lane;
  let idle = null, best = Infinity;
  for (const t of match.tanks) {
    const d = Math.hypot(t.x - fx, t.z - fz) + (digs(t.kind) && t.deploy === 2 ? DUG_LAST : 0);
    if (t.side === side && t.hp > 0 && !isAir(t.kind) && !t.exit && (!t.path || isSoft(t)) && t.target === null && !t.launch && d < best && d % DUG_LAST < SPAWN_SEARCH + EXIT_RUN) { idle = t; best = d; }
  }
  if (!idle) return;
  const away = Math.atan2(idle.z - fz, idle.x - fx); // outwards from the front, the way the tank is already facing out of the block
  const nav = match.nav, r = bodyRadius(idle), rad = SPAWN_SEARCH + EXIT_RUN + r;
  for (let k = 0; k < 16; k++) {
    const a = away + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI / 8, x = fx + Math.cos(a) * rad, z = fz + Math.sin(a) * rad;
    if (match.tanks.some((o) => o !== idle && o.hp > 0 && Math.hypot(o.x - x, o.z - z) < r + bodyRadius(o) + SPAWN_GAP)) continue;
    if (planRoute(nav, idle, x, z).ok) { b.roomId = idle.id; return; }
  }
}

const BOTH_SIDES = [1, -1], AHEAD_ONLY = [1]; // spawnSpot's sides of a ring, left first

/** spawnSpot's bodies near the search: x, z, the clearance of a point and of the way out, four numbers each; reused. */
const spawnBodies = [];

/**
 * Math.hypot(dx, dz) < limit, without the square root where the answer is plain: the squared length decides unless it
 * lies within a hair (1e-9 relative, far above rounding) of limit squared, and there Math.hypot itself does, so the
 * answer is always the one Math.hypot gives.
 */
function within(dx, dz, limit) {
  const d2 = dx * dx + dz * dz, l2 = limit * limit;
  if (d2 < l2 * (1 - 1e-9)) return true;
  if (d2 > l2 * (1 + 1e-9)) return false;
  return Math.hypot(dx, dz) < limit;
}

/** True when (px, pz) is nearer than `limit` to the segment (ax, az)-(bx, bz) (its nearest point compared as within() does). */
function nearSegment(px, pz, ax, az, bx, bz, limit) {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const k = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return within(px - (ax + dx * k), pz - (az + dz * k), limit);
}

/** A move order ends an attack order. */
function endOrders(match, t) {
  endAttack(t);
  if (t.mark) t.mark = null; // a Viper: an order ends its waiting shot at a contact (radar.js, #390)
  if (isBomber(t.kind)) t.launch = null; // a Condor: an order cancels its waiting launch (#375)
  dropDeployWish(t); // the Scorpion: a move order drops its wish to deploy (the route folds it, artillery.js)
}

/** An attack order ends. */
function endAttack(t) {
  t.target = null; t.attackAngle = null; t.chase = null; t.pick = null; t.home = null; t.sight = null;
}

const bodyGrid = createBodyGrid(); // stepMatch's body grid, filled again every step

/**
 * One step of SIM_DT: the field (stepField), then in mode 'duel' the money and the result (result.js), then the statistics.
 * Nothing once match.result is set: from then on the battle plays on without counting (aftermath.js).
 */
export function stepMatch(match) {
  if (match.result) return;
  const from = match.events.length; // this step's events, for the statistics
  stepField(match);
  if (match.mode === 'duel') {
    stepMoney(match);
    stepResult(match);
    stepLead(match);
  }
  tallyStep(match, from);
}

/**
 * What happens on the field in one step of SIM_DT, and the clock: buildings rise and build, attack orders chase or stop, every live tank drives (drive.js) in
 * the order of match.tanks, then combat (combat.js; not with `combat: false`). stepMatch calls it, and aftermath.js once the match is decided.
 */
export function stepField(match) {
  updatePower(match); // what was built, cut or lost since the last step (power.js; cheap when nothing was)
  stepBuild(match, spawnSpot, makeRoom);
  if (match.trial) stepAirbases(match); // issue #265: an Airbase builds its Dragonfly (air.js)
  stepTrees(match); // felled pines that are down open their cells, the tanks waiting for them drive on (trees.js)
  startPlans(match);
  stepStructures(match); // construction and what each side has seen (structures.js)
  const mayPlan = (t) => askPlan(match, t);
  const fell = (t, o) => fellAt(match, t, o);
  if (match.combat) steerAttacks(match);
  const bodies = [];
  for (const t of match.tanks) if (t.hp > 0 && !isAir(t.kind)) bodies.push(t); // a flying unit is no body on the ground (issue #265)
  // The bodies in a grid (issue #132): each tank looks only at those near it.
  const grid = fillBodyGrid(bodyGrid, bodies);
  let bi = -1; // t's index in bodies
  for (const t of match.tanks) {
    if (t.hp > 0 && !isAir(t.kind)) bi++;
    if (t.hp <= 0 || (t.exit && !t.exit.arrived)) continue; // an exiting tank is moved by build.js
    if (isAir(t.kind)) { stepAir(match, t); continue; } // it flies (issue #265, air.js)
    if (t.held > YIELD_AFTER && swapLeaving(match, t)) t.held = YIELD_AFTER; // waits for the tank it swapped slots with
    if (hasDrones(t.kind) && stepRack(match, t)) continue; // the Kestrel's rack opens while it stands and folds before it drives (issue #263, uav.js)
    if (isBomber(t.kind) && stepRail(match, t)) continue; // the Condor's rail comes up while it stands loaded and goes down before it drives (issue #375, bomber.js)
    if (isRadar(t.kind) && stepMast(match, t)) continue; // the Owl's mast comes up while it stands and goes down before it drives (issue #390, radar.js)
    if (deploys(t.kind) && stepDeploy(match, t)) continue; // the Scorpion unfolds, stands deployed or folds before it drives (artillery.js)
    if (digs(t.kind) && stepDig(t)) continue; // the Armadillo digs in where it stands and comes out before it drives (dig.js, issue #431)
    if (isAmbush(t.kind) && stepAmbush(match, t)) continue; // the Viper sets up, stands set up or folds before it drives (atgm.js, issue #262)
    const speedFactor = RULES[t.kind].speedFactor * Math.max(0, 1 - damageSlowOf(t.kind) * hurtShare(t.kind, t.hp));
    const halted = stepDrive(match.nav, t, speedFactor, grid, match.tracks, mayPlan, fell);
    grid.move(bi); // into its new cell, for the tanks after it
    if (halted) {
      if (t.yielding) { t.yielding = false; if (!boxedIn(t)) t.yieldSpot = { x: t.x, z: t.z }; }
      if (isSoft(t)) { dropPick(t, match.time); continue; } // an auto chase (or the way home) gave up: silent, no 'halted', the target is left for a while
      t.haltedAt = match.time;
      // Giving up the route ends an attack order too, unless the target is in range.
      if (match.combat && attackInRange(match, t)) t.chase = null;
      else endAttack(t);
      match.events.push({ type: 'halted', id: t.id });
    }
    else if (t.path && t.held >= YIELD_AFTER && t.blocker !== null) giveWay(match, t, bodies, mayPlan);
  }
  stepRadar(match); // the Owls' beams (radar.js), before anything fires
  if (match.combat) stepCombat(match);
  endPlans(match);
  updatePower(match); // so the page and the snapshots see what this step changed
  match.time += SIM_DT;
}

/** Whether `t` failed to give way and still stands about there. */
function boxedIn(t) {
  return !!t.yieldSpot && within(t.x - t.yieldSpot.x, t.z - t.yieldSpot.z, YIELD_MOVED);
}

/**
 * The tank holding up `mover` gives way when it is an idle live tank of the same side without
 * an attack order, not near the mover's destination: it gets a short order to a point clear
 * of the mover's route (see the header). Nothing happens when there is no such point.
 */
function giveWay(match, mover, bodies, mayPlan) {
  const idle = match.tanks.find((k) => k.id === mover.blocker);
  if (!idle || idle.side !== mover.side || idle.hp <= 0 || idle.back || (idle.path && !isSoft(idle)) || idle.target !== null) return;
  if (idle.launch) return; // a Condor about to launch stays where it is (#375)
  if (digs(idle.kind) && idle.deploy) { if (idle.deploy === 2) goRound(match, mover, mayPlan); if (idle.deploy === 2 || idle.reload > 0) return; } // a dug-in Armadillo stays until its player orders it away: the others drive round it; one that still digs makes way (#431)
  if ((idle.deploy && !hasDrones(idle.kind) && !isBomber(idle.kind) && !digs(idle.kind)) || idle.volley) return; // (a Kestrel folds its rack by itself: it makes way) // a Scorpion unfolded, unfolding or about to fire is busy: it does not fold to make way
  if (idle.haltedAt !== null && match.time - idle.haltedAt < YIELD_REST) return; // it just failed to get through itself
  if (mover.yielding && boxedIn(idle)) return; // it could not give way before and still stands there (#430)
  if (Math.hypot(idle.x - mover.dest.x, idle.z - mover.dest.z) <= YIELD_NEAR_DEST) { swapSlots(match, mover, idle); return; }
  const nav = match.nav;
  const p = yieldPoint(nav, mover, idle, bodies);
  if (p && planRoute(nav, idle, p.x, p.z).ok) idle.yielding = true;
}

/**
 * `mover`, held by a dug-in Armadillo of its side, gets a new route to where it was going, round every dug-in one of its side: a search in which their
 * places count as blocked ground. Without such a route (a gap one unit wide) nothing happens and it gives up as before
 * anything else that stands still, and its player sees that.
 */
function goRound(match, mover, mayPlan) {
  const last = mover.round;
  if (last && last.toX === mover.dest.x && last.toZ === mover.dest.z && within(mover.x - last.x, mover.z - last.z, ROUND_MOVED)) return; // the last way round did not get it out of here: no other one from the same place
  if (!mayPlan(mover)) return;
  mover.round = { x: mover.x, z: mover.z, toX: mover.dest.x, toZ: mover.dest.z };
  const nav = match.nav, was = [], D = mover.dest;
  for (const t of match.tanks) {
    if (t.side !== mover.side || t.hp <= 0 || !digs(t.kind) || t.deploy !== 2) continue;
    const both = bodyRadius(mover) + bodyRadius(t), r = Math.min(both + ROUND_CLEAR, Math.hypot(t.x - D.x, t.z - D.z) - 2 * nav.cell), touch = Math.hypot(t.x - mover.x, t.z - mover.z) - nav.cell;
    for (let z = t.z - r; z <= t.z + r; z += nav.cell) for (let x = t.x - r; x <= t.x + r; x += nav.cell) {
      const d = Math.hypot(x - t.x, z - t.z);
      if (d > r || (d >= touch && within(x - mover.x, z - mover.z, ROUND_MOVED))) continue; // where it stands now it may leave, away from the hole
      const o = cellIndex(nav, x, z);
      if (o >= 0 && nav.speed[o] > 0) { was.push([o, nav.speed[o]]); nav.speed[o] = 0; }
    }
  }
  planRoute(nav, mover, mover.dest.x, mover.dest.z); // refused: it keeps the route it has
  for (const [o, v] of was) nav.speed[o] = v;
}

/** A tank's group slot, when it still has that order (its destination is the slot), else null. */
function slotOrder(t) {
  const g = t.groupSlot;
  return g && t.dest && g.x === t.dest.x && g.z === t.dest.z ? g : null;
}

/**
 * `mover`, held by `idle` (an idle tank of its side near the mover's destination), swaps slots
 * with it when both have the same group order, idle is parked on its slot and stands nearer
 * the mover's slot than the mover (see the header). Both routes are planned, or neither.
 */
function swapSlots(match, mover, idle) {
  const a = slotOrder(mover), b = slotOrder(idle);
  if (!a || !b || a.group !== b.group || (a.x === b.x && a.z === b.z)) return;
  if (a.swaps >= MAX_SWAPS || b.swaps >= MAX_SWAPS || idle.path) return;
  if (Math.hypot(idle.x - b.x, idle.z - b.z) > ARRIVE_NEAR) return; // not parked on its slot
  if (Math.hypot(idle.x - a.x, idle.z - a.z) >= Math.hypot(mover.x - a.x, mover.z - a.z)) return;
  if (a.swapTry != null && match.time - a.swapTry < SWAP_RETRY) return; // a failed swap is tried again after a while
  const was = { dest: idle.dest, pathFells: idle.pathFells };
  const ri = planRoute(match.nav, idle, a.x, a.z);
  const rm = ri.ok && idle.path ? planRoute(match.nav, mover, b.x, b.z) : null; // a failed planRoute changes nothing
  if (!rm?.ok) { idle.path = null; idle.dest = was.dest; idle.pathFells = was.pathFells; a.swapTry = match.time; return; }
  idle.groupSlot = { group: a.group, x: idle.dest.x, z: idle.dest.z, swaps: b.swaps + 1, partner: null, swapTry: null };
  mover.groupSlot = { group: a.group, x: mover.dest.x, z: mover.dest.z, swaps: a.swaps + 1, partner: idle.id, swapTry: null };
}

/**
 * Whether `t` is held by the tank it swapped slots with while that one is still on its way to
 * its new slot (turning on the spot first, say): then `t` does not count the wait towards
 * giving up its order. Once the partner arrives or gives up, the usual rules hold again.
 */
function swapLeaving(match, t) {
  const g = slotOrder(t);
  if (!g || g.partner == null || t.blocker !== g.partner) return false;
  const p = match.tanks.find((k) => k.id === g.partner);
  return !!p && p.hp > 0 && !!p.path && slotOrder(p)?.group === g.group;
}

/** Where `idle` goes to clear the route of `mover`, or null (see the header). */
function yieldPoint(nav, mover, idle, bodies) {
  const line = [{ x: mover.x, z: mover.z }, ...mover.path];
  const R = bodyRadius(mover) + bodyRadius(idle) + YIELD_CLEAR;
  const from = planStart(nav, idle);
  const region = from ? regionAt(nav, from.x, from.z) : 0;
  if (!region) return null;
  const free = (c) => speedAt(nav, c.x, c.z) > 0 && regionAt(nav, c.x, c.z) === region
    && distToLine(c, line) >= R
    && bodies.every((o) => o === idle || Math.hypot(c.x - o.x, c.z - o.z) >= bodyRadius(idle) + bodyRadius(o) + YIELD_CLEAR);
  // Forward along the route from the point nearest the idle tank, to the first room to the side.
  let start = 0, best = Infinity, run = 0;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len > 0) {
      const t = Math.max(0, Math.min(1, ((idle.x - a.x) * (b.x - a.x) + (idle.z - a.z) * (b.z - a.z)) / (len * len)));
      const d = Math.hypot(a.x + (b.x - a.x) * t - idle.x, a.z + (b.z - a.z) * t - idle.z);
      if (d < best) { best = d; start = run + t * len; }
    }
    run += len;
  }
  for (let s = start; s <= Math.min(run, start + YIELD_SEARCH); s += YIELD_STEP) {
    const { x, z, dx, dz } = alongLine(line, s);
    for (const off of [R + 0.5, R + 2, R + 4]) for (const side of [-1, 1]) {
      const c = { x: x - dz * off * side, z: z + dx * off * side };
      if (free(c) && segmentClear(nav, { x, z }, c)) return c;
    }
  }
  // Else the nearest point around the idle tank that is clear of the route.
  for (let rad = YIELD_STEP; rad <= YIELD_AROUND; rad += YIELD_STEP) {
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      const c = { x: idle.x + Math.cos(a) * rad, z: idle.z + Math.sin(a) * rad };
      if (free(c)) return c;
    }
  }
  return null;
}

/** The point `s` metres along a polyline and the unit direction there (clamped to its end). */
function alongLine(line, s) {
  let last = null;
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len === 0) continue;
    last = { a, b, len };
    if (s <= len) {
      const t = s / len;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
    }
    s -= len;
  }
  if (!last) return { x: line[0].x, z: line[0].z, dx: 1, dz: 0 };
  const { a, b, len } = last;
  return { x: b.x, z: b.z, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
}

/** Distance from a point to a polyline. */
function distToLine(c, line) {
  let best = Math.hypot(c.x - line[0].x, c.z - line[0].z);
  for (let k = 1; k < line.length; k++) {
    const a = line[k - 1], b = line[k], l2 = (b.x - a.x) ** 2 + (b.z - a.z) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((c.x - a.x) * (b.x - a.x) + (c.z - a.z) * (b.z - a.z)) / l2)) : 0;
    best = Math.min(best, Math.hypot(a.x + (b.x - a.x) * t - c.x, a.z + (b.z - a.z) * t - c.z));
  }
  return best;
}

/** The events since the last call, oldest first; the list is emptied. */
export function drainEvents(match) {
  return match.events.splice(0);
}

/**
 * Up to n slots for a group ordered to (x, z) in `region`, travelling along `facing`
 * (see the header): {ok: true, points} with the snapped point first, or {ok: false, reason}.
 */
export function groupSlots(nav, region, x, z, n, facing, gap = SLOT_GAP) {
  const first = snapOrder(nav, region, x, z);
  if (!first.ok) return first;
  const points = [{ x: first.x, z: first.z }];
  if (n <= 1) return { ok: true, points };
  // Triangular lattice around the first slot, one axis along the travel direction.
  const rings = Math.ceil(Math.sqrt(n)) + SLOT_RINGS;
  const ux = Math.cos(facing) * SLOT_SPACING, uz = Math.sin(facing) * SLOT_SPACING;
  const vx = Math.cos(facing + Math.PI / 3) * SLOT_SPACING, vz = Math.sin(facing + Math.PI / 3) * SLOT_SPACING;
  const lattice = [];
  for (let a = -rings; a <= rings; a++) for (let b = -rings; b <= rings; b++) {
    if (a === 0 && b === 0) continue;
    const dx = a * ux + b * vx, dz = a * uz + b * vz, d = Math.hypot(dx, dz);
    if (d > rings * SLOT_SPACING + 1e-6) continue;
    // Nearest first; at equal distance the ones ahead first, then the left before the right.
    const ahead = (dx * Math.cos(facing) + dz * Math.sin(facing)) / d;
    lattice.push({ x: first.x + dx, z: first.z + dz, d: Math.round(d * 1000), ahead, a, b });
  }
  lattice.sort((p, q) => p.d - q.d || q.ahead - p.ahead || p.a - q.a || p.b - q.b);
  for (const c of lattice) {
    if (points.length >= n) break;
    const p = speedAt(nav, c.x, c.z) > 0 && regionAt(nav, c.x, c.z) === region
      ? { x: c.x, z: c.z } : nearestDrivable(nav, c.x, c.z, SLOT_SNAP, region);
    if (!p || !segmentClear(nav, points[0], p)) continue;
    if (points.every((q) => Math.hypot(q.x - p.x, q.z - p.z) >= gap)) points.push(p);
  }
  return { ok: true, points };
}

/** The base of a side: the bay base for side 0, the massif base for side 1 (else bases[side]). */
export function baseOf(level, side) {
  return level.bases.find((b) => b.kind === (side === 0 ? 'bay' : 'massif')) ?? level.bases[side];
}

/** A side's home: its HQ while it has one (rising or finished), else its start point. */
export const homePoint = (match, side) => hqOf(match, side) ?? baseOf(match.level, side);

/** The region of `nav` round the start point of `side` (navgrid.js mainRegion), 0 when nothing there drives. */
export function startRegion(nav, level, side) {
  const b = baseOf(level, side);
  return mainRegion(nav, b.x, b.z, HOME_R);
}

/** The region of `nav` round the side's home. */
export function homeRegion(match, nav, side) {
  const h = homePoint(match, side);
  return mainRegion(nav, h.x, h.z, HOME_R);
}

/** The centre of the island the tanks face at the start: the midpoint between the two bases. */
export function islandCentre(level) {
  const [a, b] = level.bases;
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
}
