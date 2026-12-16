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

// The two opt-in trade-offs of #116 (quality layers shadowMap and shadowTaps; both default to
// today's look). Both rest on one number: screen pixels per shadow texel, which does not
// change with the zoom while the window follows the view (window width = 2 * WINDOW_SCALE *
// view radius, and the view radius is about VIEW_RADIUS_PER_WIDTH view widths), so it is
// fixed by the drawing buffer's width and the map's size.
export const VIEW_RADIUS_PER_WIDTH = 0.8; // 0.80 in a 16:9 window, 0.75 on a phone in landscape (measured)
export const REFERENCE_BUFFER_WIDTH = 3200; // the laptop the look was made on: 1600 CSS px at pixel ratio 2
export const MAP_SIZE_STEP = 256, MAP_SIZE_MIN = 1024;
export const FEW_TAPS_BELOW = 2.5; // pixels per texel

/** Screen pixels per shadow texel at the focus, for a drawing buffer `bufferWidth` pixels wide. */
export function pixelsPerTexel(bufferWidth, mapSize) {
  return (2 * WINDOW_SCALE * VIEW_RADIUS_PER_WIDTH * bufferWidth) / mapSize;
}

/**
 * shadowMap:screen: the smallest map (in steps of 256, never under 1024, never over the
 * `shadows` level's own `fixedSize`) that gives this drawing buffer as many texels per screen
 * pixel as the reference laptop gets from 4096. A phone at pixel ratio 2 (1688 px): 2304.
 */
export function shadowMapSizeFor(fixedSize, bufferWidth) {
  if (!(bufferWidth > 0)) return fixedSize;
  const wanted = Math.ceil((bufferWidth * 4096) / REFERENCE_BUFFER_WIDTH / MAP_SIZE_STEP) * MAP_SIZE_STEP;
  return Math.min(fixedSize, Math.max(MAP_SIZE_MIN, wanted));
}

/**
 * shadowTaps:screen: 9 taps instead of three.js's 17 where a shadow texel is under
 * FEW_TAPS_BELOW screen pixels. The 17 are a 3 x 3 at the full radius plus a ring at half of
 * it; the ring only adds steps a quarter of a texel apart, under a pixel there.
 */
export function shadowTapsFor(bufferWidth, mapSize) {
  return bufferWidth > 0 && pixelsPerTexel(bufferWidth, mapSize) < FEW_TAPS_BELOW ? 9 : 17;
}

// The ground shadow mask (#214, groundShadow:mask; ground_shadow.js): a square texture over a
// rectangle of world x and z that holds all the ground the screen can reach before the window is
// made anew: WINDOW_SCALE view radii around the window's focus, but no more than the level.
export const GROUND_MASK_SHARE = 0.5; // of the sun map's width
export const GROUND_MASK_MARGIN = 8; // metres: past the level's edge, and for ground below the focus plane

// One axis: `span` metres inside lo..hi around c, on texels that stay fixed in the world (so a pan's
// redraw gives the same values), with one texel of border at both ends (ground_shadow.js: always lit).
function maskAxis(c, half, lo, hi, size) {
  const span = Math.min(2 * half, hi - lo), texel = span / (size - 3);
  const start = 2 * half >= hi - lo ? lo : Math.min(Math.max(c - half, lo), hi - span);
  return [(Math.floor(start / texel) - 1) * texel, size * texel];
}

/**
 * Writes the mask's rectangle for the shadow window `w` (nextShadowWindow) into `out`.
 * @param {{minX, minZ, width, depth}} level
 * @param {{x0, z0, width, depth}} out
 * @returns {boolean} whether it changed
 */
export function groundMaskRect(w, level, size, out) {
  const half = (w.wide ?? w.radius) + GROUND_MASK_MARGIN, m = GROUND_MASK_MARGIN;
  const [x0, width] = maskAxis(w.fx ?? w.x, half, level.minX - m, level.minX + level.width + m, size);
  const [z0, depth] = maskAxis(w.fz ?? w.z, half, level.minZ - m, level.minZ + level.depth + m, size);
  const changed = x0 !== out.x0 || z0 !== out.z0 || width !== out.width || depth !== out.depth;
  out.x0 = x0; out.z0 = z0; out.width = width; out.depth = depth;
  return changed;
}

/**
 * Tells when the mask has to be drawn again: after every redraw of the sun's map, and also when only the
 * filter's radius or the mask's rectangle (`rect`, kept up to date here) changed: a pinch while the window
 * is the whole level.
 * @returns {(window: object, radius: number) => boolean} call it with every new nextShadowWindow
 */
export function createMaskTracker(level, size, rect) {
  let last = 0; // the filter's radius of the mask's latest drawing
  let half = 0, x = 0, z = 0; // the window the rectangle was made for: groundMaskRect allocates, so not every frame
  return (window, radius) => {
    const h = window.wide ?? window.radius, fx = window.fx ?? window.x, fz = window.fz ?? window.z;
    const moved = (h !== half || fx !== x || fz !== z) && groundMaskRect(window, level, size, rect);
    half = h; x = fx; z = fz;
    if (!moved && !window.redraw && radius === last) return false;
    last = radius;
    return true;
  };
}

// The 9 taps sit at this share of the radius: the same spread (variance) as the 17, so an edge is as wide.
export const FEW_TAPS_SPREAD = 0.81;
