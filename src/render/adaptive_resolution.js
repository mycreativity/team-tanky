// Adaptive resolution (spec 2026-11-30, "Snelheid"): the pixel ratio drawn drops in steps when
// the frame rate misses 30 fps and rises again when there is clear headroom, never below 1
// (one pixel per CSS pixel) and never above the preset's cap (quality.js PIXEL_RATIO_CAP) or
// the screen's own device pixel ratio. No Three.js, so Node tests can import it.
//
// The caller feeds it frame times, and only those of frames drawn back to back while the game
// renders continuously (main.js: a finger or mouse button down, a wheel turn, the debug panel
// open). Idle frames are on demand and the sea redraws at ANIM_FPS, so their intervals say
// nothing about speed.
//
// Rules:
// - Decisions use the mean of the last WINDOW frames without their TRIM slowest, so a single
//   hitch (a shader compile, a shadow-map redraw, garbage collection) cannot step the ratio
//   down: a phone at 30 fps would never earn that step back. Frames longer than STALL_MS (a
//   tab switch, a page load) are dropped, and so are the SETTLE frames right after a change,
//   while the GPU reallocates the drawing buffer and the render targets. main.js also skips
//   the first second after loading, when hitches are most likely.
// - Lower one step (RATIO_STEP) when the mean is above LOWER_MS. That is clearly below 30 fps:
//   with vsync a phone that just makes 30 fps shows 33.3 ms frames with jitter, and iOS Low
//   Power Mode caps the frame rate at 30, which must not walk the ratio down to 1.
// - Raise one step when the mean is below RAISE_MS (nearly every frame at a 60 Hz refresh) and
//   the mean scaled by the next step's pixel count stays below RAISE_PREDICTED_MS. Vsync hides
//   headroom, so this is a cautious guess, hence the hold below.
// - Hysteresis: after a lowering, no raise for `hold` ms of sampled rendering time (HOLD_MS to
//   start). A raise that is undone within FLAP_MS doubles the hold (up to HOLD_MAX_MS); a raise
//   that lasts FLAP_MS puts it back to HOLD_MS. The clock is the sum of the sampled frame times,
//   so time spent idle does not count.

export const RATIO_STEP = 0.25;
export const WINDOW = 30; // frames
export const TRIM = 3; // slowest frames of the window left out of the mean
export const SETTLE = 6; // frames dropped after a change
export const LOWER_MS = 37; // about 27 fps
export const RAISE_MS = 20; // about 50 fps
export const RAISE_PREDICTED_MS = 28;
export const HOLD_MS = 4000;
export const HOLD_MAX_MS = 64000;
export const FLAP_MS = 8000;
const STALL_MS = 250;

/**
 * The pixel ratios the controller may use, highest first: min(devicePixelRatio, cap), then
 * down in RATIO_STEP steps to 1. A screen at or below 1 gets [max(1, ratio)] (nothing to adapt).
 */
export function ratioSteps(devicePixelRatio, cap) {
  const max = Math.max(1, Math.min(devicePixelRatio > 0 ? devicePixelRatio : 1, cap > 0 ? cap : 1));
  const steps = [max];
  let r = Math.ceil(max / RATIO_STEP - 1e-9) * RATIO_STEP - RATIO_STEP;
  while (r > 1 + 1e-9) { steps.push(r); r -= RATIO_STEP; }
  if (max > 1) steps.push(1);
  return steps;
}

/** Mean of `times` without its TRIM largest values. */
function trimmedMean(times) {
  const sorted = times.slice().sort((a, b) => a - b);
  let sum = 0;
  const n = sorted.length - TRIM;
  for (let i = 0; i < n; i++) sum += sorted[i];
  return sum / n;
}

/**
 * @param {{devicePixelRatio: number, cap: number}} opts
 * @returns {{ratio: number, max: number, steps: number[], frame(ms: number): number|null, reset(): void}}
 *   frame() returns the new ratio when it changed, else null.
 */
export function createResolutionController({ devicePixelRatio, cap }) {
  const steps = ratioSteps(devicePixelRatio, cap);
  let index = 0;
  let times = [];
  let settle = 0;
  let clock = 0;
  let lastLower = -Infinity;
  let lastRaise = -Infinity;
  let hold = HOLD_MS;

  function change(next) {
    index = next;
    times = [];
    settle = SETTLE;
    return steps[index];
  }

  return {
    get ratio() { return steps[index]; },
    get max() { return steps[0]; },
    steps,
    /** Forgets the frames collected so far (for example when continuous rendering stopped). */
    reset() { times = []; },
    frame(ms) {
      if (!(ms > 0) || ms > STALL_MS) return null;
      clock += ms;
      if (lastRaise > lastLower && clock - lastRaise >= FLAP_MS) hold = HOLD_MS; // the raise held
      if (settle > 0) { settle--; return null; }
      times.push(ms);
      if (times.length > WINDOW) times.shift();
      if (times.length < WINDOW) return null;
      const mean = trimmedMean(times);
      if (mean > LOWER_MS && index < steps.length - 1) {
        if (clock - lastRaise < FLAP_MS) hold = Math.min(hold * 2, HOLD_MAX_MS); // the raise was too much
        lastLower = clock;
        return change(index + 1);
      }
      if (mean < RAISE_MS && index > 0 && clock - lastLower >= hold) {
        const scale = (steps[index - 1] / steps[index]) ** 2;
        if (mean * scale < RAISE_PREDICTED_MS) {
          lastRaise = clock;
          return change(index - 1);
        }
      }
      return null;
    },
  };
}
