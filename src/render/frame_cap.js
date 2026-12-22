// Frame cap on high-refresh screens (#117). While the game draws continuously (a match, a pan,
// the start screen's drift) main.js asks for every display frame, and on a 90, 120 or 144 Hz
// phone that is up to 120 frames a second for a match the server sends at 15 Hz: heat and
// battery for nothing. On those screens the page draws only every `divisor`-th display frame;
// the frames in between are skipped (no work but the next requestAnimationFrame).
//
// The divisor (divisorFor): the largest whole number that keeps the drawn rate at or above
// CAP_MIN_FPS, so a capped screen never draws fewer frames than a 60 Hz panel shows:
//   60 Hz and slower -> 1 (unchanged), 90 Hz -> 1 (45 fps would be a visible step down from the
//   60 a 60 Hz phone gets; the owner's rule is no visible loss), 120 Hz -> 2 (60 fps),
//   144 Hz -> 2 (72 fps), 165 Hz -> 2, 240 Hz -> 4.
// A whole divisor keeps the pacing even (every frame on screen for the same number of refreshes);
// a fixed 60 fps on a 90 Hz screen would show frames for 1 and 2 refreshes in turn (judder).
//
// The display rate is measured, not assumed (createFrameCap): from the intervals between
// requestAnimationFrame callbacks that follow each other directly (drawn or skipped), the
// fast cluster: the mean of the last WINDOW intervals within CLUSTER of their INTERVAL_QUANTILE quantile. A slow frame
// arrives as a multiple of the refresh interval and only lengthens the slow tail, so a busy
// GPU does not read as a slower screen; a GPU too slow to reach the refresh rate at all gives a
// rate under 2 x CAP_MIN_FPS and divisor 1 (nothing to cap). With fewer than MIN_SAMPLES
// intervals the divisor is 1: when unsure, no cap.
//
// Drawn frames only feed the frame meter and the adaptive resolution (main.js): the interval
// between two drawn frames is the frame time. No Three.js here, so Node tests can import it.

export const CAP_MIN_FPS = 58; // the lowest capped rate: 60 fps with room for a screen that measures 116-119 Hz
export const WINDOW = 60; // callback intervals kept for the display-rate estimate
export const MIN_SAMPLES = 20; // fewer intervals than this: no estimate, no cap
export const INTERVAL_QUANTILE = 0.25; // the fast cluster: a quarter of the intervals are single refreshes even at divisor 4
export const CLUSTER = 0.25; // intervals within 25 % of that quantile are averaged: single refreshes, not doubles
export const MAX_INTERVAL_MS = 100; // a longer gap (a hidden tab, a long task) says nothing about the screen
export const MIN_INTERVAL_MS = 2; // shorter (two callbacks in one task) neither

/** The divisor for a display rate `hz` (header): the largest n with hz / n >= CAP_MIN_FPS, at least 1. */
export function divisorFor(hz) {
  if (!(hz > 0) || !Number.isFinite(hz)) return 1;
  return Math.max(1, Math.floor(hz / CAP_MIN_FPS));
}

/**
 * Whether the callback at `now` draws: always with divisor 1 or no drawn frame before
 * (`lastDrawAt` 0), else once `divisor - 0.5` refresh intervals have passed since the last drawn
 * frame. The half interval absorbs timestamp jitter; a drawn frame that ran long is followed by
 * a draw at the next callback, so a missed refresh is never followed by a skipped one.
 */
export function shouldDraw(now, lastDrawAt, divisor, intervalMs) {
  if (divisor <= 1 || !lastDrawAt || !(intervalMs > 0)) return true;
  return now - lastDrawAt >= (divisor - 0.5) * intervalMs;
}

/**
 * The display-rate estimate and the draw decision. `force`: a fixed divisor (?frames=<n>, a
 * test hook; 1 is ?frames=full: every display frame drawn); null measures.
 * - interval(ms): one interval between two directly following callbacks
 * - draw(now, lastDrawAt): shouldDraw with the current divisor
 * - hz, intervalMs, divisor: the current estimate (hz 0 and divisor 1 until MIN_SAMPLES)
 * - screenHz: the highest estimate so far, 0 until known: the screen's own rate for the speed log (#384). A GPU that cannot keep up for a while only
 *   lowers the estimate, and the log is sent in the middle of the HQ's explosion
 */
export function createFrameCap({ force = null } = {}) {
  const ring = new Float64Array(WINDOW), sorted = new Float64Array(WINDOW);
  let count = 0, next = 0;
  const cap = {
    hz: 0,
    screenHz: 0,
    intervalMs: 0,
    divisor: force ?? 1,
    forced: force !== null,
    interval(ms) {
      if (!(ms >= MIN_INTERVAL_MS) || ms > MAX_INTERVAL_MS) return;
      ring[next] = ms;
      next = (next + 1) % WINDOW;
      if (count < WINDOW) count++;
      if (count < MIN_SAMPLES) return;
      for (let i = 0; i < count; i++) sorted[i] = ring[i];
      const view = sorted.subarray(0, count).sort();
      // The fast cluster's mean: the intervals within CLUSTER of the quantile (a quantile alone reads jitter as speed).
      const anchor = view[Math.floor((count - 1) * INTERVAL_QUANTILE)];
      let sum = 0, n = 0;
      for (let i = 0; i < count; i++) if (Math.abs(view[i] - anchor) <= CLUSTER * anchor) { sum += view[i]; n++; }
      cap.intervalMs = sum / n;
      cap.hz = 1000 / cap.intervalMs;
      if (cap.hz > cap.screenHz) cap.screenHz = cap.hz;
      if (force === null) cap.divisor = divisorFor(cap.hz);
    },
    draw(now, lastDrawAt) {
      return shouldDraw(now, lastDrawAt, cap.divisor, cap.intervalMs || 1000 / 60);
    },
  };
  return cap;
}

/**
 * The ?frames= option: 'full' draws every display frame (divisor 1), a whole number 1-8 forces
 * that divisor (a test hook: ?frames=2 on a 60 Hz screen draws 30 fps); anything else or none
 * measures (null).
 */
export function parseFramesParam(value) {
  if (value === 'full') return 1;
  const n = Number(value);
  return value !== null && value !== '' && Number.isInteger(n) && n >= 1 && n <= 8 ? n : null;
}
