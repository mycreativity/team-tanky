// Screen maps for the screen effects (effects.js, the `effects` quality layer): how much
// tilt-shift blur, atmospheric veil and sun glow each part of the screen gets. No Three.js
// here, so Node tests can import it. effects.js bakes buildScreenMap() into a small texture
// that the composite shader reads, so the tests below cover exactly what the shader uses.
//
// Screen coordinates: u from 0 (left) to 1 (right), v from 0 (bottom) to 1 (top).
//
// Tilt-shift (board, measured with the band statistics in the Task 15 report): the board's
// top tenth is as soft as its centre blurred with a Gaussian of about 1.1 px at 1600 px wide
// (0.8 px in the next tenth, 0.6 px, 0.3 px, then sharp from about 45 % down to 70 %); the
// bottom is softer than the centre too, but about half as much (0.6 px in the bottom tenth).
// So sigma rises from v = 0.6 to the top (a little faster than linear) and linearly from
// v = 0.25 to the bottom; measured on the game, the result is within about 0.15 px of the
// board per tenth of the screen. Sigma is a fraction of the screen height, so it is the
// same on a DPR 1 and a DPR 2 screen.
//
// Veil (owner, 2 December 2026; target L4): a faint milky haze over the island that grows
// towards the edges of the view, strongest at the top and towards the sun, light and warm,
// never fog. A small base everywhere, a top term, a sun-side term and a faint side-edge term
// (weaker on the side away from the sun), capped at VEIL.cap. The bottom stays clear (the
// board's bottom is darker, not hazier; the page vignette, L6, darkens the corners). Tuned
// on the shadow floor (5th percentile) and saturation of screen regions against the board,
// see the Task 15 report. effects.js scales the veil down for points nearer than the focus.
//
// Glow: a gentle warm brightening that rises towards the edge of the screen in the sun's
// screen direction (upper right with the level's sun and the fixed camera).

export const TILT_SHIFT = {
  topStart: 0.6, // v where the top blur starts
  topSigma: 1.4 / 900, // sigma at the top edge, fraction of the screen height (1.4 px at 900 px)
  topPower: 1.3, // the top ramp rises a little faster near the edge
  bottomStart: 0.25, // v where the bottom blur starts
  bottomSigma: 0.5 / 900, // sigma at the bottom edge
};

export const VEIL = {
  base: 0.03, // everywhere over the island
  top: 0.3, // added at the top edge
  topStart: 0.5, // v where the top term starts
  sun: 0.2, // added at the screen edge towards the sun
  side: 0.12, // added at the side edge towards the sun (not near the bottom)
  sideAway: 0.2, // the side edge away from the sun gets this share of it
  cap: 0.36, // never more than this: a veil, not fog
};

export const GLOW = {
  amount: 0.14, // at the screen edge towards the sun
  start: 0.15, // fraction of the way from the centre to that edge where it starts
};

export const SCREEN_MAP_SIZE = [64, 36];

// The sea surface (water_view.js draws it at y = 0) and the margin above it below which
// nothing gets contact shadows: under the blended shallows the depth is the seabed's, and a
// rock standing in the sea must not shade the water around it. (water_view.js still has its
// own 0; it should import SEA_SURFACE_Y from here when it is next edited.)
export const SEA_SURFACE_Y = 0;
export const SEA_SHADE_MARGIN = 0.05; // metres

/**
 * MSAA samples of the effects path's scene target by pixel ratio: 4x like the canvas at
 * DPR 1 (so with every effect at zero it matches the plain path pixel for pixel), 2x from
 * 1.5, none from 2 (controller ruling after the sea merge: a DPR 2 pixel is a quarter of a
 * CSS pixel and edges stay fine, while MSAA with the depth resolve and the large blended sea
 * cost about 1.9 ms per frame at 3200 x 1800; cost log).
 */
export function msaaSamples(pixelRatio) {
  return pixelRatio >= 2 ? 0 : pixelRatio >= 1.5 ? 2 : 4;
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const ramp = (a, b, x) => clamp01((x - a) / (b - a));

/**
 * The sun's direction on screen: a unit vector [x, y] (x right, y up, in screen units where
 * the height is 1) pointing from the centre of the screen towards the sun. `sun` is the
 * direction towards the sun, `right` and `up` the camera's axes in the world (unit vectors).
 * For a sun above the top of the view the projected point is far outside the screen, so its
 * direction from the centre is the direction of its (right, up) components.
 */
export function sunScreenDirection(sun, right, up) {
  const x = sun[0] * right[0] + sun[1] * right[1] + sun[2] * right[2];
  const y = sun[0] * up[0] + sun[1] * up[1] + sun[2] * up[2];
  const len = Math.hypot(x, y);
  return len > 1e-6 ? [x / len, y / len] : [0, 1];
}

/** Tilt-shift blur sigma at screen height v, as a fraction of the screen height. */
export function blurSigma(v) {
  return TILT_SHIFT.topSigma * ramp(TILT_SHIFT.topStart, 1, v) ** TILT_SHIFT.topPower
    + TILT_SHIFT.bottomSigma * ramp(TILT_SHIFT.bottomStart, 0, v);
}

/**
 * How far (u, v) lies towards the sun: 0 at the centre and on the far side, 1 at the
 * furthest screen corner in the sun's direction.
 */
export function sunward(u, v, aspect, sunDir) {
  const x = (u - 0.5) * aspect, y = v - 0.5;
  const reach = Math.max(
    Math.abs(sunDir[0]) * aspect * 0.5 + Math.abs(sunDir[1]) * 0.5, 1e-6,
  ); // the corner furthest along sunDir
  return clamp01((x * sunDir[0] + y * sunDir[1]) / reach);
}

/** The veil's amount (0..VEIL.cap) and warmth (0 milky neutral .. 1 warm sun haze) at (u, v). */
export function veilAt(u, v, aspect, sunDir) {
  const s = sunward(u, v, aspect, sunDir);
  const top = ramp(VEIL.topStart, 1, v) ** 1.5;
  const sunTerm = smoothstep(0.15, 1, s);
  // The side edges, weaker on the side away from the sun and fading out towards the bottom.
  const side = smoothstep(0.3, 0.5, Math.abs(u - 0.5)) * smoothstep(0.2, 0.6, v) * ((u - 0.5) * sunDir[0] > 0 ? 1 : VEIL.sideAway);
  const amount = Math.min(VEIL.cap, VEIL.base + VEIL.top * top + VEIL.sun * sunTerm * (0.6 + 0.4 * top) + VEIL.side * side);
  return { amount, warmth: clamp01(0.3 + 0.7 * sunTerm) };
}

/** The sun glow's amount at (u, v). */
export function glowAt(u, v, aspect, sunDir) {
  return GLOW.amount * smoothstep(GLOW.start, 1, sunward(u, v, aspect, sunDir)) ** 2;
}

/**
 * The screen map as RGBA bytes, row 0 at the bottom (v = 0), sampled at texel centres:
 * R tilt-shift sigma / TILT_SHIFT.topSigma, G veil amount, B glow amount, A veil warmth.
 * @returns {{width: number, height: number, data: Uint8Array, sigmaScale: number}}
 *   sigmaScale: multiply R (0..1) by it for sigma as a fraction of the screen height
 */
export function buildScreenMap(aspect, sunDir, [width, height] = SCREEN_MAP_SIZE) {
  const data = new Uint8Array(width * height * 4);
  const sigmaScale = Math.max(TILT_SHIFT.topSigma, TILT_SHIFT.bottomSigma);
  for (let j = 0; j < height; j++) {
    const v = (j + 0.5) / height;
    for (let i = 0; i < width; i++) {
      const u = (i + 0.5) / width;
      const veil = veilAt(u, v, aspect, sunDir);
      const k = (j * width + i) * 4;
      data[k] = Math.round(255 * blurSigma(v) / sigmaScale);
      data[k + 1] = Math.round(255 * veil.amount);
      data[k + 2] = Math.round(255 * glowAt(u, v, aspect, sunDir));
      data[k + 3] = Math.round(255 * veil.warmth);
    }
  }
  return { width, height, data, sigmaScale };
}
