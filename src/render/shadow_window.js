// The cached shadow window (research section 9): the sun's shadow map covers a square
// window around the camera focus and is drawn again only when it has to be. No Three.js
// here, so Node tests can import it.
//
// The window's half-size is WINDOW_SCALE times the view radius (the furthest point of the
// screen on the ground from the focus), rounded up to RADIUS_STEP. It is drawn again when
//  - the focus has moved more than a quarter of the window's width (half its half-size)
//    from the window's centre,
//  - the view radius has changed by more than ZOOM_TOLERANCE since the window was made,
//  - or something in it changed (a prop; the caller passes `dirty`): then the same window
//    is drawn again.
// With WINDOW_SCALE = 2.4 the screen always stays inside the window: a view radius up to
// 1.2 times the original plus a move up to half the half-size is 1.2 r + 1.2 r = 2.4 r.

export const WINDOW_SCALE = 2.4;
export const MOVE_FRACTION = 0.5; // of the window's half-size: a quarter of its width
export const ZOOM_TOLERANCE = 1.2;
export const RADIUS_STEP = 16; // metres

/**
 * @param {{x, z, radius, viewRadius}|null} current the window in use, or null
 * @param {{x, z}} focus the camera focus
 * @param {number} viewRadius furthest screen point on the ground from the focus, metres
 * @param {boolean} [dirty] something in the window changed
 * @returns {{x, z, radius, viewRadius, redraw: boolean}} the window to use and whether the
 *   shadow map must be drawn again
 */
export function nextShadowWindow(current, focus, viewRadius, dirty = false) {
  if (current) {
    const moved = Math.hypot(focus.x - current.x, focus.z - current.z);
    const zoom = viewRadius / current.viewRadius;
    if (moved <= MOVE_FRACTION * current.radius && zoom <= ZOOM_TOLERANCE && zoom >= 1 / ZOOM_TOLERANCE) {
      return { ...current, redraw: dirty }; // still covers the screen: same window
    }
  }
  const radius = Math.ceil((viewRadius * WINDOW_SCALE) / RADIUS_STEP) * RADIUS_STEP;
  return { x: focus.x, z: focus.z, radius, viewRadius, redraw: true };
}
