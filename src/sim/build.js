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
// tank.exit = {t, go, clear, arrived, from, via, to, len}: seconds since the exit began, the time the roll (re)starts, the time the
// door starts to close, whether the tank is at the spot, the polyline (bay, building front, spot)
// and its length. A level without base sites (or a site without a footprint) has no bay: the tank appears at the spot at once.
// An exiting tank cannot be targeted (hq.js targetOf, combat.js) and takes no order until it is at the spot.

import { RULES } from './rules.js';
import { SIM_DT, bodyRadius, createTank } from './drive.js';

export const BAY_V = -4.9; // metres, the bay lane's offset along the building's local z (its +v: (-sin h, cos h)), as base_hq.py's bay (blender y 4.9)
export const BAY_FRONT = 0.6; // metres, the bay's door plane along the heading from the building centre
const LANE_CLEAR = 0.5; // metres past the door the tank's rear must be before the door closes

export function createBuild() {
  return [0, 1].map(() => ({ queue: [], left: 0, ready: [], exitId: null, roomId: null }));
}

/** Units of `side` queued or waiting to drive out (they count against RULES.unitCap). */
export function pendingCount(match, side) {
  const b = match.build[side];
  return b.queue.length + b.ready.length;
}

/** True while either side is building a unit or has one driving out (the page keeps stepping for it). */
export function buildBusy(match) {
  return !!match.build?.some((b) => b.queue.length > 0 || b.exitId !== null);
}

/** Puts `kind` at the end of the side's queue; the caller has checked the limits. */
export function enqueue(match, side, kind) {
  const b = match.build[side];
  if (!b.queue.length) b.left = RULES.buildTime[kind];
  b.queue.push(kind);
}

/** One step of both sides' queues, builds and exits. */
export function stepBuild(match, spawnSpot, makeRoom) {
  for (const side of [0, 1]) {
    const b = match.build[side];
    if (b.queue.length) {
      b.left -= SIM_DT;
      if (b.left <= 1e-9) {
        b.ready.push(b.queue.shift());
        b.left = b.queue.length ? b.left + RULES.buildTime[b.queue[0]] : 0;
      }
    }
    if (b.exitId !== null) {
      const t = match.tanks.find((k) => k.id === b.exitId);
      if (t && t.hp > 0 && t.exit) stepExit(match, t, spawnSpot);
      if (!t || t.hp <= 0 || !t.exit) b.exitId = null;
    }
    if (b.exitId === null && b.ready.length) startExit(match, side, spawnSpot, makeRoom);
  }
}

function startExit(match, side, spawnSpot, makeRoom) {
  const b = match.build[side], kind = b.ready[0];
  const spot = spawnSpot(match, side, kind);
  if (!spot) { makeRoom(match, side); return; } // the apron is blocked: it waits inside, and idle own tanks give way
  b.ready.shift();
  const site = (match.level.baseSites ?? []).find((s) => s.side === side);
  let tank;
  if (!site?.length) tank = createTank({ id: match.nextId++, side, kind, x: spot.x, z: spot.z, heading: spot.heading });
  else {
    const h = site.heading, c = Math.cos(h), s = Math.sin(h), r = RULES[kind].bodyRadius;
    const at = (u) => ({ x: site.x + c * u - s * BAY_V, z: site.z + s * u + c * BAY_V });
    const from = at(BAY_FRONT - r - 0.3), via = at(site.length / 2), to = { x: spot.x, z: spot.z };
    const l1 = Math.hypot(via.x - from.x, via.z - from.z), len = l1 + Math.hypot(to.x - via.x, to.z - via.z);
    tank = createTank({ id: match.nextId++, side, kind, x: from.x, z: from.z, heading: h });
    tank.exit = { t: 0, go: RULES.doorTime, clear: RULES.doorTime + (BAY_FRONT + r + LANE_CLEAR - (BAY_FRONT - r - 0.3)) / RULES.exitSpeed, arrived: false, from, via, to, len };
  }
  match.tanks.push(tank);
  b.exitId = tank.id;
  match.events.push({ type: 'built', side, kind, id: tank.id });
}

function stepExit(match, t, spawnSpot) {
  const e = t.exit;
  e.t += SIM_DT;
  if (!e.arrived) {
    t.prevX = t.x; t.prevZ = t.z; t.prevHeading = t.heading; t.prevTurret = t.turret;
    const s = Math.min(e.len, Math.max(0, e.t - e.go) * RULES.exitSpeed);
    const l1 = Math.hypot(e.via.x - e.from.x, e.via.z - e.from.z);
    const [a, b, k] = s <= l1 ? [e.from, e.via, s / l1] : [e.via, e.to, (s - l1) / (e.len - l1)];
    t.x = a.x + (b.x - a.x) * k; t.z = a.z + (b.z - a.z) * k;
    if (s > 0) t.heading = t.turret = Math.atan2(b.z - a.z, b.x - a.x);
    if (s >= e.len) {
      if (!spotTaken(match, t)) e.arrived = true;
      else { // someone parked on the spot meanwhile: roll on to a free one, or wait here
        const p = spawnSpot(match, t.side, t.kind);
        if (p) { e.from = { x: t.x, z: t.z }; e.via = e.to = { x: p.x, z: p.z }; e.len = Math.hypot(p.x - t.x, p.z - t.z); e.go = e.t; }
      }
    }
  }
  if (e.arrived && e.t >= e.clear + RULES.doorTime) t.exit = null;
}

function spotTaken(match, t) {
  const r = bodyRadius(t);
  return match.tanks.some((o) => o !== t && o.hp > 0 && Math.hypot(o.x - t.x, o.z - t.z) < r + bodyRadius(o))
    || match.wrecks.some((o) => Math.hypot(o.x - t.x, o.z - t.z) < r + bodyRadius(o));
}

/** Whether each side's garage door is wanted open (1) or shut (0), into `out` [side 0, side 1]: a unit is driving out and has not cleared the door. `tanks` are tanks or decoded snapshot units. */
export function doorWanted(tanks, out) {
  out[0] = out[1] = 0;
  for (let i = 0; i < tanks.length; i++) {
    const e = tanks[i].exit;
    if (e && e.t < e.clear) out[tanks[i].side] = 1;
  }
  return out;
}
