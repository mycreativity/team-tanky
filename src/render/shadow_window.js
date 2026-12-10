// The cached shadow window (research section 9): the sun's shadow map covers a square
// window around the camera focus and is drawn again only when it has to be. No Three.js
// here, so Node tests can import it.
//
// The window's half-size is WINDOW_SCALE times the view radius (the furthest point of the
// screen on the ground from the focus), rounded up to RADIUS_STEP. It is drawn again when
//  - the focus has moved more than a quarter of the window's width (half its half-size)
//    from where it was when the window was made,
//  - the view radius has changed by more than ZOOM_TOLERANCE since the window was made,
//  - or something in it changed (a prop; the caller passes `dirty`): then the same window
//    is drawn again.
// With WINDOW_SCALE = 2.4 the screen always stays inside the window: a view radius up to
// 1.2 times the original plus a move up to half the half-size is 1.2 r + 1.2 r = 2.4 r.
//
// The limit (#116, shadowLimit): the window is a square in the sun's own plane (the shadow
// camera's x and y), and so is everything that casts or receives a shadow: the level's box
// seen from the sun. A shadow lies at its caster's place in that plane, so the box is the
// level plus the reach of its shadows. The window never leaves that rectangle and is never
// larger than it: zoomed out it is the whole level, stays where it is, and is not drawn again
// for a pan or a pinch (before, a pinch from 130 m to 350 m drew it five times, mostly over
// open sea). `wide` is the half-size the window would have had without the limit; the stage
// widens the filter by wide / radius, so a shadow's edge is as soft as it was.

export const WINDOW_SCALE = 2.4;
export const MOVE_FRACTION = 0.5; // of the window's half-size: a quarter of its width
export const ZOOM_TOLERANCE = 1.2;
export const RADIUS_STEP = 16; // metres

export const LIMIT_MARGIN = 8; // metres around the level's box: the filter's reach and the texel snap

/**
 * The level's box seen from the sun: the rectangle in the shadow camera's plane that holds
 * everything that casts or receives a shadow.
 * @param {{minX, maxX, minY, maxY, minZ, maxZ}} box the level's ground, from its lowest point
 *   to its highest caster's top, metres
 * @param {{x, y, z}} lightX the shadow camera's x axis in the world (unit length)
 * @param {{x, y, z}} lightY its y axis
 * @returns {{u0, u1, v0, v1, lightX, lightY}} the rectangle, in metres along both axes
 */
export function shadowLimit(box, lightX, lightY, margin = LIMIT_MARGIN) {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const x of [box.minX, box.maxX]) for (const y of [box.minY, box.maxY]) for (const z of [box.minZ, box.maxZ]) {
    const u = x * lightX.x + y * lightX.y + z * lightX.z, v = x * lightY.x + y * lightY.y + z * lightY.z;
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  return {
    u0: u0 - margin, u1: u1 + margin, v0: v0 - margin, v1: v1 + margin,
    lightX: { x: lightX.x, y: lightX.y, z: lightX.z }, lightY: { x: lightY.x, y: lightY.y, z: lightY.z },
  };
}

/** The half-size of the window that holds the whole limit: no window is larger. */
export function limitRadius(limit) {
  return Math.ceil(Math.max(limit.u1 - limit.u0, limit.v1 - limit.v0) / 2 / RADIUS_STEP) * RADIUS_STEP;
}

// One axis: the centre of a window of half-size r that stays inside lo..hi (the middle when it is as wide or wider).
function inside(c, r, lo, hi) {
  return 2 * r >= hi - lo ? (lo + hi) / 2 : Math.min(Math.max(c, lo + r), hi - r);
}

/**
 * @param {{x, z, radius, viewRadius}|null} current the window in use, or null
 * @param {{x, z}} focus the camera focus
 * @param {number} viewRadius furthest screen point on the ground from the focus, metres
 * @param {boolean} [dirty] something in the window changed
 * @param {object|null} [limit] shadowLimit's rectangle: the window stays inside it. Without
 *   it the window is centred on the focus and follows the view radius, whatever the level.
 * @returns {{x, z, radius, viewRadius, redraw: boolean}} the window to use (x, z: its centre
 *   on the plane y = 0) and whether the shadow map must be drawn again. With a limit also
 *   fx, fz (the focus the window was made for) and wide (its half-size without the limit).
 */
export function nextShadowWindow(current, focus, viewRadius, dirty = false, limit = null) {
  if (current) {
    const moved = Math.hypot(focus.x - (current.fx ?? current.x), focus.z - (current.fz ?? current.z));
    const zoom = viewRadius / current.viewRadius;
    if (moved <= MOVE_FRACTION * (current.wide ?? current.radius) && zoom <= ZOOM_TOLERANCE && zoom >= 1 / ZOOM_TOLERANCE) {
      return { ...current, redraw: dirty }; // still covers the screen: same window
    }
  }
  const wide = Math.ceil((viewRadius * WINDOW_SCALE) / RADIUS_STEP) * RADIUS_STEP;
  if (!limit) return { x: focus.x, z: focus.z, radius: wide, viewRadius, redraw: true };
  // The square of half-size `wide` around the focus, moved into the limit and no larger than
  // it. What it loses lies outside the limit, where nothing casts or receives a shadow.
  const { lightX: a, lightY: b } = limit;
  const radius = Math.min(wide, limitRadius(limit));
  const u = inside(focus.x * a.x + focus.z * a.z, radius, limit.u0, limit.u1);
  const v = inside(focus.x * b.x + focus.z * b.z, radius, limit.v0, limit.v1);
  // Back to the point of the plane y = 0 that the sun sees at (u, v).
  const det = a.x * b.z - a.z * b.x;
  const x = (u * b.z - v * a.z) / det, z = (v * a.x - u * b.x) / det;
  const same = !!current && current.radius === radius && Math.abs(current.x - x) < 1e-6 && Math.abs(current.z - z) < 1e-6;
  return { x, z, radius, viewRadius, fx: focus.x, fz: focus.z, wide, redraw: dirty || !same };
}

// Live shadows fade out with the zoom instead of switching off (owner, 2 December 2026: they
// "disappear abruptly" when zooming out). Up to SHADOW_FADE_START of SHADOW_MAX_RADIUS of view
// radius they are at full strength, then they fade smoothly to nothing at SHADOW_MAX_RADIUS,
// where the shadow map is switched off. The cap is 1000 m of view radius (a view about 1250 m
// wide; island_01's overview is just beyond it): the 4096 map then covers 4800 m, about 1.2 m
// a texel, soft but enough for trees, which are a few pixels wide on screen there. The baked
// ground shadows and the props' contact blobs do not depend on it and stay at every zoom.
export const SHADOW_MAX_RADIUS = 1000; // metres of view radius
export const SHADOW_FADE_START = 0.7; // share of SHADOW_MAX_RADIUS where the fade begins

/** Strength of the live (shadow map) shadows for a view radius: 1 up close, 0 from the cap on. */
export function liveShadowFade(viewRadius) {
  if (!(viewRadius < SHADOW_MAX_RADIUS)) return 0; // also Infinity and NaN (horizon in view)
  const t = Math.min(1, Math.max(0, (viewRadius - SHADOW_FADE_START * SHADOW_MAX_RADIUS) / ((1 - SHADOW_FADE_START) * SHADOW_MAX_RADIUS)));
  return 1 - t * t * (3 - 2 * t);
}
