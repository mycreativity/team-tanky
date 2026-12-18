// The build queue (t33): a bought unit is not spawned, it is built. Pure JavaScript, no randomness.
//
// Every structure with doors (doors.js DOORS_OF: the HQ, the Workshop) has a record `s.build` =
// {queue, left, ready, exitId, dockId, repairId, repairSeq, roomId}:
//   queue   kinds bought and not finished, first in first out; queue[0] is being built and
//           `left` seconds remain of it (RULES.buildTime[kind]); one unit builds at a time
//   ready   kinds finished and waiting inside the base for the bay to clear
//   exitId  id of the tank that is driving out, or null; only one unit exits at a time
// A kind is queued at the side's finished building of KINDS[kind].buyAt (recordFor). orderBuy (match.js) pays and queues; stepBuild runs first in every step. A finished unit leaves
// when no unit is exiting and a spawn spot is free (spawnSpot): then its tank is created inside
// the building's build door (doors.js: the HQ's bay, the Workshop's front door), the door
// opens for RULES.doorTime, the tank rolls at RULES.exitSpeed along the lane to the building's
// front and on to the spot, and the door closes once the tank has cleared it. While `tank.exit`
// is set the tank is moved by this file, not by drive.js, and cannot be ordered to move. The
// door state is not stored: doorWanted(tanks) gives it from the exiting tanks' `exit` (the view rolls the door at RULES.doorTime).
// The same mechanism moves a salvage tank through the base's salvage door (doors.js, salvage.js): exit.door is the door's
// index, `plane` its plane (server memory), `hid` bit 1 / 2 set once the tank / its load is wholly inside; the HQ record's dockId
// is that tank (one at a time, like exitId).
// tank.exit = {building, door, t, go, clear, arrived, from, via, to, len}: the structure's id, the door's index, seconds since the exit began, the time the roll (re)starts, the time the
// door starts to close, whether the tank is at the spot, the polyline (bay, building front, spot)
// and its length.
// An exiting tank cannot be targeted (hq.js targetOf, combat.js) and takes no order until it is at the spot.
//
// Each building builds one unit at a time, in parallel with the others. stepBuild steps the records in match.structures order (by
// id). A ruin's record keeps stepping the trips already under way (a unit driving out, a tank in its repair door) until they are
// done; its queue was cleared and refunded by structures.js (producerLost). RULES.unitCap counts the queued and ready units of
// every building (pendingCount).

import { RULES } from './rules.js';
import { SIM_DT, bodyRadius, createTank } from './drive.js';
import { nextSerial } from './unit_numbers.js';
import { DOORS_OF } from './doors.js';
import { KINDS } from './kinds.js';
import { AUTO_EVERY, finishDock } from './salvage.js';
import { beginFix, stepFix, stepRepair } from './repair.js';
import { finishedOf } from './structures.js';

export const LANE_CLEAR = 0.5; // metres past the door the tank's rear must be before the door closes
const EXIT_TURN = 3; // rad/s a scripted tank turns to the direction of its leg

/** An empty build record (a building's queue, exits and repair door). */
export const createRecord = () => ({ queue: [], left: 0, ready: [], exitId: null, dockId: null, repairId: null, repairSeq: 0, roomId: null });

/** The structures of `side` (of both sides without one) that have a build record, live or ruined, in match.structures order. */
const producers = (match, side) => match.structures.filter((s) => s.build && (side === undefined || s.side === side));

/** The record a unit of `kind` bought by `side` is queued at: that of its finished, live building of KINDS[kind].buyAt, or null when it has none. */
export const recordFor = (match, side, kind) => finishedOf(match, side, KINDS[kind].buyAt)?.build ?? null;

/** Units of `side` queued or waiting to drive out at any of its buildings (they count against RULES.unitCap). */
export function pendingCount(match, side) {
  let n = 0;
  for (const s of producers(match, side)) n += s.build.queue.length + s.build.ready.length;
  return n;
}

const busyRecord = ({ build: b, powered }) => (b.queue.length > 0 && powered) || b.ready.length > 0 || b.exitId !== null || b.dockId !== null || b.repairId !== null;

/** True while either side is building a unit or has one driving out (the page keeps stepping for it). */
export function buildBusy(match) {
  return producers(match).some((s) => busyRecord(s));
}

/** Puts `kind` at the end of the queue of its building (recordFor); the caller has checked the limits. */
export function enqueue(match, side, kind) {
  const b = recordFor(match, side, kind);
  if (!b.queue.length) b.left = RULES.buildTime[kind];
  b.queue.push(kind);
}

/** One step of every building's queue, build and exits (by id). */
export function stepBuild(match, spawnSpot, makeRoom) {
  for (const s of producers(match)) stepBuildRecord(match, s, spawnSpot, makeRoom);
  stepRepair(match);
}

/** One step of the record of `building`. A ruin only finishes its trips. */
function stepBuildRecord(match, building, spawnSpot, makeRoom) {
  const b = building.build, working = !building.ruin;
  if (working && building.powered && b.queue.length) { // without power (power.js) the unit stays as far as it is; one that is ready drives out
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
  if (working && b.exitId === null && b.ready.length) startExit(match, building, spawnSpot, makeRoom);
}

function startExit(match, building, spawnSpot, makeRoom) {
  const b = building.build, side = building.side, kind = b.ready[0];
  const spot = spawnSpot(match, building, kind);
  if (!spot) { makeRoom(match, building); return; } // the apron is blocked: it waits inside, and idle own tanks give way
  b.ready.shift();
  const { u: front, v: lane } = DOORS_OF[building.kind][0], h = building.heading, c = Math.cos(h), s = Math.sin(h), r = RULES[kind].bodyRadius;
  const at = (u) => ({ x: building.x + c * u - s * lane, z: building.z + s * u + c * lane });
  const from = at(front - r - 0.3), via = at(Math.max(front, building.length / 2)), to = { x: spot.x, z: spot.z };
  const l1 = Math.hypot(via.x - from.x, via.z - from.z), len = l1 + Math.hypot(to.x - via.x, to.z - via.z);
  const tank = createTank({ id: match.nextId++, side, kind, x: from.x, z: from.z, heading: h, serial: nextSerial(match, side) });
  tank.exit = { building: building.id, t: 0, go: RULES.doorTime, clear: RULES.doorTime + (2 * r + 0.3 + LANE_CLEAR) / RULES.exitSpeed, arrived: false, from, via, to, len, bay: true }; // bay: a new unit leaving its building (not a door trip)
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
        const p = spawnSpot(match, match.structures.find((k) => k.id === e.building), t.kind);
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
