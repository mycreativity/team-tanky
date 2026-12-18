// Which way the camera looks (issue #226). No Three.js here, so Node tests can import it.
//
// The yaw is the camera's rotation.y: at 0 it looks along -Z. On the ground, forward is (-sin yaw, -cos yaw) and
// screen right (cos yaw, -sin yaw), so looking along +X is -PI / 2. A level whose level.json says "camera": "behind"
// is seen from behind the own start towards the other one, along whichever axis the two starts lie on (west-east on
// valley_01, south-north on valley_02, #293); every other level along -Z by both sides. The camera never turns freely:
// the yaw is a quarter turn that the level and the played side fix.

import { baseOf } from '../sim/match.js';

const QUARTER = Math.PI / 2;

/** The camera's yaw for `side` (0 | 1; anything else, an onlooker or the start screen, sees what side 0 sees), radians. */
export function viewYaw(level, side) {
  if (level.camera !== 'behind') return 0;
  const s = side === 1 ? 1 : 0;
  const own = baseOf(level, s), other = baseOf(level, 1 - s);
  if (!own || !other) return 0;
  return Math.round(Math.atan2(own.x - other.x, own.z - other.z) / QUARTER) * QUARTER;
}

/**
 * The names of side 0 and side 1 by where their starts lie on the level (the sandbox's side switch): ['West', 'East']
 * when they lie further apart along x than along z, else ['South', 'North'] (north is -z); either pair in the bases'
 * order. Without two bases ['West', 'East'].
 */
export function sideNames(level) {
  const a = baseOf(level, 0), b = baseOf(level, 1);
  if (!a || !b) return ['West', 'East'];
  if (Math.abs(b.x - a.x) >= Math.abs(b.z - a.z)) return a.x <= b.x ? ['West', 'East'] : ['East', 'West'];
  return a.z >= b.z ? ['South', 'North'] : ['North', 'South'];
}

/** sin or cos with the rounding error of a quarter turn taken off (cos(PI / 2) is 6e-17), so those turns are exact. */
const exact = (v) => (Math.abs(v - Math.round(v)) < 1e-12 ? Math.round(v) : v);

/** The view's axes on the ground: unit vectors (fx, fz) forward and (rx, rz) screen right. */
export function viewAxes(yaw) {
  const s = exact(Math.sin(yaw)), c = exact(Math.cos(yaw));
  return { fx: -s, fz: -c, rx: c, rz: -s };
}

const OPENING_AHEAD = 0.05; // of the view's width: the start point just below the middle, clear of the hint at the bottom, the field ahead above it

/**
 * Where the camera opens for `side` at a view `width` metres wide, {x, z}, or null without a base. On a level seen from
 * behind the start: ahead of the start point; on any other level the start point itself.
 */
export function openingFocus(level, side, width) {
  const base = baseOf(level, side);
  if (!base || level.camera !== 'behind') return base ? { x: base.x, z: base.z } : null;
  const { fx, fz } = viewAxes(viewYaw(level, side));
  return { x: base.x + fx * OPENING_AHEAD * width, z: base.z + fz * OPENING_AHEAD * width };
}

/**
 * When the online page turns the view: the returned function takes the seat (0 | 1, null for none) as often as it is
 * told, and calls `turn(side)` only when it changed. The view starts as side null's (the rig's first yaw).
 */
export function createSeatView(turn) {
  let seat = null;
  return (side) => {
    const next = side === 0 || side === 1 ? side : null;
    if (next === seat) return;
    seat = next;
    turn(next);
  };
}
