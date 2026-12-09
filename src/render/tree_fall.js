// The fall of a felled pine as the view draws it (issue #33; props_view.js setFalls): a scripted rotation about the
// foot of the trunk, no physics. Pure numbers (no Three.js), so the tests read it in Node.
//
// The sim only says "felled at time t, along (dx, dz)" (src/sim/trees.js) and how long a fall takes
// (RULES.trees.fallTime). The view turns the tree about the horizontal axis through its foot, across the fall
// direction, from upright to its rest angle:
//   - over fallTime the angle grows with the square of the time (it tips slowly, then drops, as under gravity);
//   - then it rebounds BOUNCE of the rest angle and settles over SETTLE x fallTime (a sine hump);
//   - the rest angle lets the crown lie on the ground ahead: the point CROWN_AT of the tree's height along the trunk
//     rests CROWN_REST x the crown's half-width above the ground there (sampled from the level), so on a downhill
//     slope a tree lies past level, uphill it stops short; clamped to MIN_REST..MAX_REST;
//   - the foot rises as the tree tips, by its sink into the ground (the grounding depth) plus half the trunk radius at
//     rest, so the lying trunk rests on the surface instead of under it (most of it in contact with the ground).

export const BOUNCE = 0.05; // share of the rest angle the tree springs back after it hits the ground
export const SETTLE = 0.25; // share of fallTime the rebound lasts
export const CROWN_AT = 0.55; // share of the height along the trunk where the crown meets the ground
export const CROWN_REST = 0.6; // share of the crown's half-width that point rests above the ground
export const MIN_REST = (60 * Math.PI) / 180;
export const MAX_REST = (100 * Math.PI) / 180;

/** The angle (radians from upright) at `u` = time since the fall began / fallTime, for the rest angle `rest`. */
export function fallAngle(u, rest) {
  if (!(u > 0)) return 0;
  if (u < 1) return rest * u * u;
  const k = (u - 1) / SETTLE;
  return k >= 1 ? rest : rest * (1 - BOUNCE * Math.sin(Math.PI * k));
}

/** True once the fall at `u` (see fallAngle) has settled for good. */
export const fallSettled = (u) => u >= 1 + SETTLE;

/**
 * The rest angle of a tree whose foot (pivot) is at height `pivotY` at (x, z), `height` and `halfWidth` its model's
 * size times its scale, falling along (dx, dz); `ground(x, z)` the drawn surface's height.
 */
export function restAngle(ground, x, z, pivotY, height, halfWidth, dx, dz) {
  const l = height * CROWN_AT;
  const rise = ground(x + dx * l, z + dz * l) + halfWidth * CROWN_REST - pivotY;
  const c = Math.max(-1, Math.min(1, rise / l));
  return Math.max(MIN_REST, Math.min(MAX_REST, Math.acos(c)));
}
