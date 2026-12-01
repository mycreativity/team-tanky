// The game state and its rules: one tank that drives to the point the player taps, in fixed
// steps of SIM_DT. Pure JavaScript: the state changes only through orderMove and stepGame
// (no clock, no randomness), so the same orders and steps always give the same game.
//
// How the tank drives:
//   - It steers towards a point LOOKAHEAD metres ahead on its path, and only towards a point
//     it can reach in a straight line over drivable cells (segmentClear). When it has lost
//     sight of its path (for example after the ground changed), it plans again from where it
//     stands. The nose turns at most TURN_RATE rad/s.
//   - The wanted speed is the ground speed under the tank, scaled down linearly as the
//     heading error grows and zero above STOP_ERROR rad: the tank then turns on the spot.
//   - Speed changes by at most ACCEL m/s^2 either way, and never exceeds
//     sqrt(2 * ACCEL * remaining), so it brakes in time for its destination.
//   - It has arrived within ARRIVE metres of its destination: speed 0, path null.
//   - A step that would put the centre of the tank in a blocked cell is not taken: the tank
//     stops (speed 0) and only turns that step. So a tank on drivable ground never enters
//     blocked ground.
//   - Stranded: when the ground under a tank becomes blocked (later obstacles, craters), it
//     picks the nearest drivable cell centre within SNAP metres as its exit and keeps that
//     exit until it is out (a new one, within SNAP + EXIT_MARGIN, only if the exit itself
//     becomes blocked). Its speed is held at or below CRAWL_SPEED, and it stops at once
//     while facing more than STOP_ERROR away from the exit, so it only ever moves towards
//     the exit and crosses at most about SNAP metres of blocked ground. It never steps off
//     the grid. Back on drivable ground it plans its route again. With no drivable cell
//     within SNAP it stops where it is. It never arrives inside blocked ground.
//   - Whenever it plans again and its destination has become blocked or cut off, the
//     destination moves to the nearest drivable point within SNAP metres in the tank's
//     region; without one the tank stops.
//   - `mud` rises by MUD_RATE per second while the tank moves over ground with a mud weight
//     above WET_MUD; nothing lowers it in this step.
//   - Every TRACK_SPACING metres driven adds a track stamp; turning on the spot adds one per
//     TURN_STAMP rad. The log has no maximum and never expires.

import { cellIndex, mudAt, nearestDrivable, regionAt, segmentClear, speedAt } from '../world/navgrid.js';
import { findNavPath } from './navpath.js';

export const SIM_DT = 1 / 30; // seconds per step
export const TRACK_SPACING = 0.5; // metres between track stamps
export const MAX_CATCHUP_STEPS = 5; // steps per frame at most

const LOOKAHEAD = 3; // metres
const TURN_RATE = 1.6; // rad/s
const STOP_ERROR = 0.8; // rad; above this heading error the tank turns on the spot
const ACCEL = 4; // m/s^2, speeding up and braking
const ARRIVE = 0.3; // metres
const SAME_SPOT = 0.5; // metres; an order this close to a standing tank changes nothing
const SNAP = 8; // metres; a tap on blocked ground goes to the nearest drivable point this close
const MUD_RATE = 0.15; // per second
const WET_MUD = 127; // mud weight above which the ground is wet
const TURN_STAMP = 0.2; // rad per stamp when turning on the spot
const CRAWL_SPEED = 2.5; // m/s while driving out of a blocked cell
const EXIT_MARGIN = 1; // metres; wider search for a new exit when the first one became blocked
const STAMP_FLOATS = 4; // x, z, heading, wet

/**
 * A new game on a level (src/world/level.js) and its navigation grid (buildNavGrid(level)).
 * The tank starts at the first base, facing +X.
 */
export function createGame(level, nav) {
  const c = level.bases[0];
  return {
    level,
    nav,
    time: 0,
    tank: { x: c.x, z: c.z, heading: 0, speed: 0, mud: 0, path: null, dest: null },
    tankPrev: { x: c.x, z: c.z, heading: 0 },
    tracks: { count: 0, data: new Float32Array(STAMP_FLOATS * 1024) },
    odometer: { distance: 0, turn: 0 }, // driven distance and on-the-spot turn since the last stamp
    stranded: null, // the exit {x, z} while escaping blocked ground; the route is planned again after
  };
}

/**
 * Orders the tank to (x, z). A point on blocked ground goes to the nearest drivable point
 * within 8 m, and a point outside the tank's region to the nearest point within 8 m that is
 * in it. Returns {ok: true, dest} or {ok: false, reason: 'blocked' | 'unreachable'}.
 * Never moves the tank: a new order while driving plans from where the tank is.
 */
export function orderMove(game, x, z) {
  const { nav, tank } = game;
  let p = speedAt(nav, x, z) > 0 ? { x, z } : nearestDrivable(nav, x, z, SNAP);
  if (!p) return { ok: false, reason: 'blocked' };
  const here = { x: tank.x, z: tank.z };
  // The tank plans from where it stands; only if that cell is blocked, from the nearest drivable point.
  const start = speedAt(nav, here.x, here.z) > 0 ? here : nearestDrivable(nav, here.x, here.z, SNAP);
  const region = start ? regionAt(nav, start.x, start.z) : 0;
  if (!region) return { ok: false, reason: 'unreachable' };
  if (regionAt(nav, p.x, p.z) !== region) {
    p = nearestDrivable(nav, x, z, SNAP, region);
    if (!p) return { ok: false, reason: 'unreachable' };
  }
  const dest = { x: p.x, z: p.z };
  if (tank.speed === 0 && !tank.path && Math.hypot(dest.x - here.x, dest.z - here.z) <= SAME_SPOT) {
    return { ok: true, dest };
  }
  const route = findNavPath(nav, start, dest);
  if (!route) return { ok: false, reason: 'unreachable' };
  tank.path = start === here ? route.points.slice(1) : route.points;
  tank.dest = { x: dest.x, z: dest.z };
  return { ok: true, dest };
}

/** One step of SIM_DT. */
export function stepGame(game) {
  const { nav, tank } = game;
  const prev = game.tankPrev;
  prev.x = tank.x; prev.z = tank.z; prev.heading = tank.heading;
  game.time += SIM_DT;
  if (!tank.path) { tank.speed = 0; return; }

  const here = cellIndex(nav, tank.x, tank.z);
  const stranded = here < 0 || nav.speed[here] === 0;
  let target;
  if (stranded) {
    // Head for the nearest drivable ground and keep that exit until out (searching again
    // only if it became blocked too); plan again once there.
    const exit = game.stranded;
    if (!exit || speedAt(nav, exit.x, exit.z) === 0) {
      game.stranded = nearestDrivable(nav, tank.x, tank.z, exit ? SNAP + EXIT_MARGIN : SNAP);
      if (!game.stranded) { tank.path = null; tank.speed = 0; return; }
    }
    target = game.stranded;
    tank.speed = Math.min(tank.speed, CRAWL_SPEED);
  } else {
    if (game.stranded) {
      game.stranded = null;
      if (!replan(nav, tank)) { tank.path = null; tank.speed = 0; return; }
    }
    dropPassedPoints(nav, tank);
    target = pickTarget(nav, tank);
    if (!target) {
      // Lost sight of the path (the ground changed): plan again from here.
      if (!replan(nav, tank)) { tank.path = null; tank.speed = 0; return; }
      target = pickTarget(nav, tank) ?? tank.path[0];
    }
  }

  // Turn towards the target.
  const want = Math.atan2(target.z - tank.z, target.x - tank.x);
  const diff = wrapAngle(want - tank.heading);
  const maxTurn = TURN_RATE * SIM_DT;
  const turn = Math.max(-maxTurn, Math.min(maxTurn, diff));
  tank.heading = wrapAngle(tank.heading + turn);
  const error = Math.abs(diff - turn);
  // Stranded and facing away from the exit: stop at once rather than roll away from it.
  if (stranded && error > STOP_ERROR) tank.speed = 0;

  // Speed: ground speed, less when facing away, braking in time, limited acceleration.
  const ground = stranded ? CRAWL_SPEED : speedAt(nav, tank.x, tank.z);
  let wanted = error > STOP_ERROR ? 0 : ground * (1 - error / STOP_ERROR);
  if (!stranded) wanted = Math.min(wanted, Math.sqrt(2 * ACCEL * remaining(tank)));
  const dv = ACCEL * SIM_DT;
  tank.speed = Math.max(0, tank.speed + Math.max(-dv, Math.min(dv, wanted - tank.speed)));

  // Move, unless that puts the centre in a blocked cell.
  let moved = 0;
  if (tank.speed > 0) {
    const step = tank.speed * SIM_DT;
    const nx = tank.x + Math.cos(tank.heading) * step, nz = tank.z + Math.sin(tank.heading) * step;
    const to = cellIndex(nav, nx, nz);
    const intoBlocked = to < 0 || nav.speed[to] === 0;
    if (to < 0 || (intoBlocked && !stranded)) tank.speed = 0;
    else { tank.x = nx; tank.z = nz; moved = step; }
  }

  if (moved > 0 && mudAt(nav, tank.x, tank.z) > WET_MUD) tank.mud = Math.min(1, tank.mud + MUD_RATE * SIM_DT);
  leaveTracks(game, moved, turn);

  const d = tank.dest;
  if (Math.hypot(tank.x - d.x, tank.z - d.z) < ARRIVE && speedAt(nav, tank.x, tank.z) > 0) {
    tank.speed = 0; tank.path = null;
  }
}

/**
 * Plans again from where the tank stands to its destination. A destination that is no
 * longer drivable or in the tank's region moves to the nearest drivable point within SNAP
 * metres in that region. False when there is no such point or no route.
 */
function replan(nav, tank) {
  const region = regionAt(nav, tank.x, tank.z);
  if (!region) return false;
  let dest = tank.dest;
  if (regionAt(nav, dest.x, dest.z) !== region) {
    dest = nearestDrivable(nav, dest.x, dest.z, SNAP, region);
    if (!dest) return false;
    tank.dest = dest;
  }
  const route = findNavPath(nav, { x: tank.x, z: tank.z }, dest);
  if (!route) return false;
  tank.path = route.points.slice(1);
  return true;
}

/** Drops waypoints the tank is close to once it can see the one after them in a straight line. */
function dropPassedPoints(nav, tank) {
  const path = tank.path;
  while (path.length > 1 && Math.hypot(path[0].x - tank.x, path[0].z - tank.z) < LOOKAHEAD && segmentClear(nav, tank, path[1])) {
    path.shift();
  }
}

/** The point LOOKAHEAD metres ahead along the path, or the next waypoint; only if clear. Null otherwise. */
function pickTarget(nav, tank) {
  const path = tank.path;
  let rest = LOOKAHEAD, px = tank.x, pz = tank.z, ahead = null;
  for (const q of path) {
    const d = Math.hypot(q.x - px, q.z - pz);
    if (d >= rest) { ahead = { x: px + ((q.x - px) * rest) / d, z: pz + ((q.z - pz) * rest) / d }; break; }
    rest -= d; px = q.x; pz = q.z;
  }
  if (!ahead) ahead = path[path.length - 1];
  if (segmentClear(nav, tank, ahead)) return ahead;
  if (segmentClear(nav, tank, path[0])) return path[0];
  return null;
}

/** Distance left to drive along the path. */
function remaining(tank) {
  let sum = 0, px = tank.x, pz = tank.z;
  for (const q of tank.path) { sum += Math.hypot(q.x - px, q.z - pz); px = q.x; pz = q.z; }
  return sum;
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function leaveTracks(game, moved, turn) {
  const { tank, odometer, nav } = game;
  if (moved > 0) {
    odometer.distance += moved;
    while (odometer.distance >= TRACK_SPACING) {
      odometer.distance -= TRACK_SPACING;
      // The stamp lies where the tank passed the spacing mark, `back` metres behind it.
      const back = odometer.distance;
      const x = tank.x - Math.cos(tank.heading) * back, z = tank.z - Math.sin(tank.heading) * back;
      addStamp(game.tracks, x, z, tank.heading, mudAt(nav, x, z) > WET_MUD ? 1 : 0);
    }
  } else if (turn !== 0) {
    odometer.turn += Math.abs(turn);
    while (odometer.turn >= TURN_STAMP) {
      odometer.turn -= TURN_STAMP;
      addStamp(game.tracks, tank.x, tank.z, tank.heading, mudAt(nav, tank.x, tank.z) > WET_MUD ? 1 : 0);
    }
  }
}

/** Appends a stamp; the storage doubles when full and has no maximum. */
function addStamp(tracks, x, z, heading, wet) {
  if ((tracks.count + 1) * STAMP_FLOATS > tracks.data.length) {
    const grown = new Float32Array(tracks.data.length * 2);
    grown.set(tracks.data);
    tracks.data = grown;
  }
  const o = tracks.count * STAMP_FLOATS;
  tracks.data[o] = x;
  tracks.data[o + 1] = z;
  tracks.data[o + 2] = heading;
  tracks.data[o + 3] = wet;
  tracks.count++;
}

/**
 * Fixed-step clock. advance(game, elapsedSeconds) runs the steps that fit, at most
 * MAX_CATCHUP_STEPS per call, and drops the rest of the backlog (back from the background,
 * the game does not race through minutes). Returns alpha, 0 to 1: how far the picture is
 * between the previous step (tankPrev) and the current one.
 */
export function createClock() {
  let backlog = 0;
  return {
    advance(game, elapsedSeconds) {
      if (elapsedSeconds > 0 && Number.isFinite(elapsedSeconds)) backlog += elapsedSeconds;
      else if (elapsedSeconds === Infinity) backlog = MAX_CATCHUP_STEPS * SIM_DT; // away forever
      let steps = 0;
      while (backlog >= SIM_DT - 1e-9 && steps < MAX_CATCHUP_STEPS) {
        stepGame(game);
        backlog -= SIM_DT;
        steps++;
      }
      if (backlog >= SIM_DT) backlog %= SIM_DT; // drop what could not be caught up
      if (backlog < 0) backlog = 0;
      return Math.min(1, backlog / SIM_DT);
    },
  };
}
