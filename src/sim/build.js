// The build queue (t33): a bought unit is not spawned, it is built. Pure JavaScript, no randomness.
//
// match.build[side] = {queue, left, ready, exitId}:
//   queue   kinds bought and not finished, first in first out; queue[0] is being built and
//           `left` seconds remain of it (RULES.buildTime[kind]); one unit builds at a time
//   ready   kinds finished and waiting inside the base for the bay to clear (the match's first
//           RULES.duelStart units start here, with no build time)
//   exitId  id of the tank that is driving out, or null; only one unit exits at a time
// orderBuy (match.js) pays and queues; stepBuild runs first in every step. A finished unit leaves
// when no unit is exiting and a spawn spot is free (spawnSpot): then its tank is created inside
// the vehicle bay of the side's base building (tools/blender/kit/base_hq.py: the bay's lane at
// BAY_V metres to the side of the centre, its door plane BAY_FRONT metres ahead of it), the door
// opens for RULES.doorTime, the tank rolls at RULES.exitSpeed along the lane to the building's
// front and on to the spot, and the door closes once the tank has cleared it. While `tank.exit`
// is set the tank is moved by this file, not by drive.js, and cannot be ordered to move. The
// door state is not stored: doorWanted(tanks) gives it from the exiting tanks' `exit` (the view rolls the door at RULES.doorTime).
// The same mechanism moves a salvage tank through the base's salvage door (doors.js, salvage.js): exit.door is the door's
// index, `plane` its plane (server memory), `hid` bit 1 / 2 set once the tank / its load is wholly inside; build[side].dockId
// is that tank (one at a time, like exitId).
// tank.exit = {door, t, go, clear, arrived, from, via, to, len}: seconds since the exit began, the time the roll (re)starts, the time the
// door starts to close, whether the tank is at the spot, the polyline (bay, building front, spot)
// and its length. A level without base sites (or a site without a footprint) has no bay: the tank appears at the spot at once.
// An exiting tank cannot be targeted (hq.js targetOf, combat.js) and takes no order until it is at the spot.
//
// Per building (story 06): match.build[side] stays the HQ's record; a workshop structure has its own record `s.build` = {queue, left,
// ready, exitId, dockId (always null: salvage delivers at the HQ), repairId, repairSeq, roomId}. A kind is queued at the building of
// KINDS[kind].buyAt (recordFor). Each building builds one unit at a time, in parallel with the other; its finished units drive out of
// its own build door (doors.js: the HQ's bay, the Workshop's front door) and tank.exit.building is the structure id (null for the HQ).
// stepBuild steps the HQ records, then every workshop's record in match.structures order (by id). A ruined workshop's record keeps
// stepping the trips already under way (a unit driving out, a tank in its repair door) until they are done; its queue was cleared and
// refunded by structures.js (workshopLost). RULES.unitCap counts the queued and ready units of both buildings (pendingCount).

import { RULES } from './rules.js';
import { SIM_DT, bodyRadius, createTank } from './drive.js';
import { nextSerial } from './unit_numbers.js';
import { BAY_FRONT, BAY_V, DOOR_COUNT, DOORS_OF, doorWanted } from './doors.js';
import { KINDS } from './kinds.js';
import { AUTO_EVERY, finishDock } from './salvage.js';
import { beginFix, stepFix, stepRepair } from './repair.js';

export { BAY_FRONT, BAY_V, DOOR_COUNT, doorWanted }; // the doors live in doors.js (build, salvage; the list is the place to add one)
export const LANE_CLEAR = 0.5; // metres past the door the tank's rear must be before the door closes
const EXIT_TURN = 3; // rad/s a scripted tank turns to the direction of its leg

/** An empty build record (a building's queue, exits and repair door). */
export const createRecord = () => ({ queue: [], left: 0, ready: [], exitId: null, dockId: null, repairId: null, repairSeq: 0, roomId: null });

export function createBuild() {
  return [0, 1].map(createRecord);
}

/** The side's workshop structures that have a build record (live or ruined), in match.structures order. */
function workshops(match, side) {
  const out = [];
  for (const s of match.structures ?? []) if (s.build && (side === undefined || s.side === side)) out.push(s);
  return out;
}

/** The side's finished, live workshop, or null (structures.js workshopOf, here without the import cycle). */
const liveWorkshop = (match, side) => (match.structures ?? []).find((s) => s.side === side && s.build && s.built >= 1 && !s.ruin) ?? null;

/** The record a unit of `kind` bought by `side` is queued at: the HQ's, or the finished live workshop's (null when it has none). */
export function recordFor(match, side, kind) {
  return KINDS[kind]?.buyAt === 'workshop' ? liveWorkshop(match, side)?.build ?? null : match.build[side];
}

/** Units of `side` queued or waiting to drive out at any of its buildings (they count against RULES.unitCap). */
export function pendingCount(match, side) {
  const b = match.build[side];
  let n = b.queue.length + b.ready.length;
  for (const s of workshops(match, side)) n += s.build.queue.length + s.build.ready.length;
  return n;
}

const busyRecord = (b) => b.queue.length > 0 || b.exitId !== null || b.dockId !== null || b.repairId !== null;

/** True while either side is building a unit or has one driving out (the page keeps stepping for it). */
export function buildBusy(match) {
  return !!match.build?.some(busyRecord) || workshops(match).some((s) => busyRecord(s.build));
}

/** Puts `kind` at the end of the queue of its building (recordFor); the caller has checked the limits. */
export function enqueue(match, side, kind) {
  const b = recordFor(match, side, kind);
  if (!b.queue.length) b.left = RULES.buildTime[kind];
  b.queue.push(kind);
}

/** One step of both sides' queues, builds and exits: the HQ records, then every workshop's (by id). */
export function stepBuild(match, spawnSpot, makeRoom) {
  for (const side of [0, 1]) stepBuildRecord(match, side, match.build[side], null, spawnSpot, makeRoom);
  for (const s of workshops(match)) stepBuildRecord(match, s.side, s.build, s, spawnSpot, makeRoom);
  stepRepair(match);
}

/** One step of one building's record `b`: `building` the workshop structure, or null for the side's HQ. A ruin (a fallen HQ too) only finishes its trips. */
export function stepBuildRecord(match, side, b, building, spawnSpot, makeRoom) {
  const working = building ? !building.ruin : !(match.hqs?.[side]?.hp <= 0);
  if (working && b.queue.length) {
    b.left -= SIM_DT;
    if (b.left <= 1e-9) {
      b.ready.push(b.queue.shift());
      b.left = b.queue.length ? b.left + RULES.buildTime[b.queue[0]] : 0;
    }
  }
  for (const key of ['exitId', 'dockId', 'repairId']) { // the build door's exit, the salvage door's trip (salvage.js startDock), the repair door's (repair.js): one tank each at a time
    if (b[key] === null) continue;
    const t = match.tanks.find((k) => k.id === b[key]);
    if (t && t.hp > 0 && t.exit) stepExit(match, t, spawnSpot);
    if (!t || t.hp <= 0 || !t.exit) b[key] = null;
  }
  if (working && b.exitId === null && b.ready.length) startExit(match, side, b, building, spawnSpot, makeRoom);
}

/** The building a unit leaves from: the workshop structure, or the side's HQ base site (null on a level without one); its build door's lane. */
function exitFrame(match, side, building) {
  if (building) { const d = DOORS_OF.workshop[0]; return { site: building, front: d.u, lane: d.v }; }
  return { site: (match.level.baseSites ?? []).find((s) => s.side === side) ?? null, front: BAY_FRONT, lane: BAY_V };
}

function startExit(match, side, b, building, spawnSpot, makeRoom) {
  const kind = b.ready[0];
  const spot = spawnSpot(match, side, kind, building);
  if (!spot) { makeRoom(match, side, building); return; } // the apron is blocked: it waits inside, and idle own tanks give way
  b.ready.shift();
  const { site, front, lane } = exitFrame(match, side, building);
  let tank;
  if (!site?.length) tank = createTank({ id: match.nextId++, side, kind, x: spot.x, z: spot.z, heading: spot.heading, serial: nextSerial(match, side) });
  else {
    const h = site.heading, c = Math.cos(h), s = Math.sin(h), r = RULES[kind].bodyRadius;
    const at = (u) => ({ x: site.x + c * u - s * lane, z: site.z + s * u + c * lane });
    const from = at(front - r - 0.3), via = at(Math.max(front, site.length / 2)), to = { x: spot.x, z: spot.z };
    const l1 = Math.hypot(via.x - from.x, via.z - from.z), len = l1 + Math.hypot(to.x - via.x, to.z - via.z);
    tank = createTank({ id: match.nextId++, side, kind, x: from.x, z: from.z, heading: h, serial: nextSerial(match, side) });
    tank.exit = { t: 0, go: RULES.doorTime, clear: RULES.doorTime + (2 * r + 0.3 + LANE_CLEAR) / RULES.exitSpeed, arrived: false, from, via, to, len, bay: true }; // bay: a new unit leaving its building (not a door trip)
    if (building) tank.exit.building = building.id;
  }
  if (kind === 'salvage') { tank.auto = true; tank.autoAt = match.time + AUTO_EVERY; } // story 15: a new salvage tank starts in automatic mode; its first decision waits AUTO_EVERY (the bay keeps pushing it on, salvage.js)
  match.tanks.push(tank);
  b.exitId = tank.id;
  match.events.push({ type: 'built', side, kind, id: tank.id });
}

function stepExit(match, t, spawnSpot) {
  const e = t.exit;
  e.t += SIM_DT;
  if (e.fix) { stepFix(match, t); return; } // inside the repair door, mending
  if (!e.arrived) {
    t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret;
    const s = Math.min(e.len, Math.max(0, e.t - e.go) * RULES.exitSpeed);
    const l1 = Math.hypot(e.via.x - e.from.x, e.via.z - e.from.z);
    const [a, b, k] = s <= l1 ? [e.from, e.via, l1 > 1e-9 ? s / l1 : 0] : [e.via, e.to, (s - l1) / (e.len - l1)];
    t.x = a.x + (b.x - a.x) * k; t.z = a.z + (b.z - a.z) * k;
    if (Math.hypot(b.x - a.x, b.z - a.z) > 1e-9) { // turn towards the leg (a bay exit already faces it)
      const want = Math.atan2(b.z - a.z, b.x - a.x), d = Math.atan2(Math.sin(want - t.heading), Math.cos(want - t.heading)), step = EXIT_TURN * SIM_DT;
      t.heading = Math.abs(d) <= step ? want : t.heading + Math.sign(d) * step;
      if (!t.tow) t.turret = t.heading; // a crane with a load follows it (combat.js)
    }
    if (e.plane) e.hid = hiddenBits(t, e.plane);
    if (e.repair && e.enter && ((e.hid & 1) || s >= e.len)) { beginFix(t); return; } // wholly inside: the door shuts and the mending starts
    if (e.enter && ((e.hid & 2) || s >= e.len)) { finishDock(match, t); return; } // the wreck is inside: paid, gone, the tank turns round and drives out
    if (s >= e.len) {
      if (e.plane || !spotTaken(match, t)) e.arrived = true;
      else { // someone parked on the spot meanwhile: roll on to a free one, or wait here
        const p = spawnSpot(match, t.side, t.kind, e.building ? match.structures.find((k) => k.id === e.building) ?? null : null);
        if (p) { e.from = { x: t.x, z: t.z }; e.via = e.to = { x: p.x, z: p.z }; e.len = Math.hypot(p.x - t.x, p.z - t.z); e.go = e.t; }
      }
    }
  }
  if (e.arrived && e.t >= e.clear + RULES.doorTime) t.exit = null;
}

/** Bits 1 (the tank) and 2 (its load) once they are wholly behind the door plane `p` {x, z, nx, nz}: the view draws neither (the wall hides them). */
function hiddenBits(t, p) {
  const depth = (o) => -((o.x - p.x) * p.nx + (o.z - p.z) * p.nz);
  return (depth(t) >= bodyRadius(t) + 0.2 ? 1 : 0) | (t.tow && depth(t.tow) >= bodyRadius(t.tow) + 0.2 ? 2 : 0);
}

function spotTaken(match, t) {
  const r = bodyRadius(t);
  return match.tanks.some((o) => o !== t && o.hp > 0 && Math.hypot(o.x - t.x, o.z - t.z) < r + bodyRadius(o))
    || match.wrecks.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < r + bodyRadius(o));
}
