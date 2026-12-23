// The camera rig's small formulas (camera_rig.js), without Three.js so Node tests can use them.

export const FOLLOW_FULL = 60; // metres of view width: from here in, the focus height is the ground's
export const FOLLOW_NONE = 130; // metres of view width: from here out, the focus height is the fixed one
export const NEAR_SHARE = 0.2; // the near plane is this share of the camera distance (at least 1 m)
export const CLEARANCE_MARGIN = 1.5; // metres beyond the near plane

/** How far the focus height follows the ground at view width w: 1 up to FOLLOW_FULL, 0 from FOLLOW_NONE, smooth between. */
export function focusBlend(w) {
  const t = (FOLLOW_NONE - w) / (FOLLOW_NONE - FOLLOW_FULL);
  if (!(t > 0)) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** The camera's near plane at distance d. */
export function nearPlane(d) {
  return Math.max(1, NEAR_SHARE * d);
}

/**
 * How far below the camera everything it could see must stay, at distance d: the near plane
 * plus CLEARANCE_MARGIN. A point that far below the camera is at least that far in front of
 * it along the view axis too (every ray of the view goes down by less than its depth).
 */
export function cameraClearance(d) {
  return nearPlane(d) + CLEARANCE_MARGIN;
}

// Metres past the field's edge that a pan may bring in (camera_rig.js, #229): least at the bottom of the screen, where nothing hides
// the empty ground behind the rim; more at the sides, whose bottom corners show less than the middle row, and at the top, under the status bar.
export const FIELD_OVERHANG = Object.freeze({ side: 8, ahead: 8, behind: 1 });

/**
 * The range [from, to] of the focus along one axis of a field from `lo` to `hi`, for a view that needs `toLo` metres of
 * room between the focus and lo and `toHi` to hi; the focus stays on the field. A view too long for that stays where it shows as much past one end as past the other.
 */
export function focusRange(lo, hi, toLo, toHi) {
  const from = Math.max(lo, lo + toLo), to = Math.min(hi, hi - toHi);
  if (from <= to) return [from, to];
  const mid = Math.max(lo, Math.min(hi, (lo + toLo + hi - toHi) / 2));
  return [mid, mid];
}

const UNDER_CARD = 3; // metres of the field that stay under the card too: its rim is rough and stands higher than the ground in front of it
/**
 * The least metres between the focus and the field's edge on the screen's left (below 0: the focus is past it) at which that edge stays, on every row, under a card
 * that covers `covered` of the screen's width from the left. The view is `width` metres across on its middle row, `near` and `far` times that on its bottom and top row.
 */
export function coveredRoom(covered, width, near, far) {
  const past = (covered - 0.5) * width;
  return UNDER_CARD - past * (past > 0 ? near : far);
}

/**
 * The part of the view that comes within one metre below the camera, seen from above: every
 * ray of the view has gone down a metre before it leaves the disc `ahead` metres in front of
 * the camera (along its view direction on the ground) with radius `radius`. Times the clearance, it is
 * where something could come closer to the camera than the clearance; whatever lies outside
 * it is more than the clearance below the camera wherever the camera sees it. The rays go
 * down one metre at the furthest out at the view's top corners; the disc is the smallest one
 * round the camera's own spot and those two points (the bottom corners lie inside it).
 * @param {number} aspect width / height
 * @param {number} tanHalfV tangent of half the vertical field of view
 * @param {number} sinT sine of the tilt below the horizontal; cosT its cosine
 * @returns {{ahead: number, radius: number}}
 */
export function clearanceDisc(aspect, tanHalfV, sinT, cosT) {
  const corner = (ty) => { // a top (ty = 1) or bottom (ty = -1) corner ray where it is one metre down
    const down = sinT - ty * tanHalfV * cosT;
    return { forward: (cosT + ty * tanHalfV * sinT) / down, side: aspect * tanHalfV / down };
  };
  const top = corner(1), bottom = corner(-1);
  const ahead = (top.forward ** 2 + top.side ** 2) / (2 * top.forward); // as far from the camera as from the top corners
  const radius = Math.max(ahead, Math.hypot(bottom.forward - ahead, bottom.side));
  return { ahead, radius };
}

/**
 * The smallest d >= 0 where the increasing function f(d) reaches 0 (bisection), searching
 * up to hi first and further out if f is still below 0 there. 0 when f(0) >= 0 already.
 */
export function solveDistance(f, hi) {
  if (f(0) >= 0) return 0;
  let lo = 0;
  let top = hi > 0 ? hi : 1;
  for (let i = 0; i < 20 && !(f(top) >= 0); i++) { lo = top; top *= 2; }
  for (let i = 0; i < 50; i++) {
    const mid = (lo + top) / 2;
    if (f(mid) >= 0) top = mid; else lo = mid;
  }
  return top;
}
