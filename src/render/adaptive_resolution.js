// Adaptive resolution (spec 2026-11-30, "Snelheid"): the pixel ratio drawn drops in steps when
// the frame rate misses 30 fps and rises again only when the higher ratio would still run at
// about 60 fps (smoothness beats sharpness, the owner's call), never below 1
// (one pixel per CSS pixel) and never above the preset's cap (quality.js PIXEL_RATIO_CAP) or
// the screen's own device pixel ratio. No Three.js, so Node tests can import it.
//
// The caller feeds it frame times, and only those of frames drawn back to back while the game
// renders continuously (main.js: a finger or mouse button down, a wheel turn, the debug panel
// open). Idle frames are on demand and the sea redraws at ANIM_FPS, so their intervals say
// nothing about speed.
//
// It starts at `start` (quality.js PIXEL_RATIO_START, #444) or, without one, at the cap: a phone that is known to miss
// 30 fps at the cap should not have to miss it first.
//
// Rules:
// - Decisions use the mean of the last WINDOW frames without their TRIM slowest, so a single
//   hitch (a shader compile, a shadow-map redraw, garbage collection) cannot step the ratio
//   down: a phone at 30 fps would never earn that step back. Frames longer than STALL_MS (a
//   tab switch, a page load) are dropped, and so are the SETTLE frames right after a change,
//   while the GPU reallocates the drawing buffer and the render targets. main.js also skips
//   the first second after loading, when hitches are most likely.
// - Lower one step (RATIO_STEP) when the mean is above LOWER_MS (about 28.6 fps): 30 fps is
//   missed. With vsync a phone that just makes 30 fps shows 33.3 ms frames with jitter, and iOS
//   Low Power Mode caps the frame rate at 30, which must not walk the ratio down to 1; the
//   trimmed mean keeps that jitter under LOWER_MS.
// - Raise one step only when the mean scaled by the next step's pixel count is at most
//   RAISE_PREDICTED_MS (17 ms, about 60 fps): a phone running near 60 fps is never pushed down
//   to about 30 fps for sharpness. Between the two thresholds the ratio holds. Under vsync a
//   frame is never shorter than the refresh interval, so on a 60 Hz screen (16.7 ms) the
//   prediction never gets under 17 ms and the ratio does not climb back after a lowering in
//   that session (a reload starts at the cap again); on a 90 Hz screen it climbs while frames
//   stay that fast. A 120 or 144 Hz screen is capped to every second refresh (frame_cap.js,
//   #117) and the frame times are those of the drawn frames, so it behaves as a 60 or 72 Hz one.
// - Steps that only turn MSAA on are skipped (ratioSteps, `samplesAt`): the effects target has
//   no MSAA from a ratio of 2 and 2x from 1.5 (effects_maps.js msaaSamples), so 2 -> 1.75 trades
//   23 % of the pixels for 2x MSAA and measured no cheaper with the sea on screen (cost log); the
//   controller goes 2 -> 1.5 instead. Later steps that raise the samples (1.5 -> 1.25, 2x to 4x)
//   measured cheaper and stay.
// - Hysteresis: after a lowering, no raise for `hold` ms of sampled rendering time (HOLD_MS to
//   start). A raise that is undone within FLAP_MS doubles the hold (up to HOLD_MAX_MS); a raise
//   that lasts FLAP_MS puts it back to HOLD_MS. The clock is the sum of the sampled frame times,
//   so time spent idle does not count.
// - `mayRaise(ratio)` can refuse a raise: the prediction assumes the same cost per pixel, which does not hold when the
//   raise would end the far bake's use (ground_far.js keepsAt, #213) and bring the slower ground shader back.

export const RATIO_STEP = 0.25;
export const WINDOW = 30; // frames
export const TRIM = 3; // slowest frames of the window left out of the mean
export const SETTLE = 6; // frames dropped after a change
export const LOWER_MS = 35; // about 28.6 fps
export const RAISE_PREDICTED_MS = 17; // about 60 fps at the next step
export const HOLD_MS = 4000;
export const HOLD_MAX_MS = 64000;
export const FLAP_MS = 8000;
const STALL_MS = 250;

/**
 * The pixel ratios the controller may use, highest first: min(devicePixelRatio, cap), then
 * down in RATIO_STEP steps to 1. A screen at or below 1 gets [max(1, ratio)] (nothing to adapt).
 * `samplesAt(ratio)`: the MSAA samples drawn at a ratio (main.js passes msaaSamples with
 * effects:on); a step that turns MSAA on below a step without it is left out when the next step
 * down has the same samples (header). The first and the last step (1) are always kept.
 */
export function ratioSteps(devicePixelRatio, cap, samplesAt = () => 0) {
  const max = Math.max(1, Math.min(devicePixelRatio > 0 ? devicePixelRatio : 1, cap > 0 ? cap : 1));
  const all = [max];
  let r = Math.ceil(max / RATIO_STEP - 1e-9) * RATIO_STEP - RATIO_STEP;
  while (r > 1 + 1e-9) { all.push(r); r -= RATIO_STEP; }
  if (max > 1) all.push(1);
  const steps = [all[0]];
  for (let i = 1; i < all.length; i++) {
    const last = i === all.length - 1;
    // Turns MSAA on, and the step below has the same samples with fewer pixels: go there directly.
    const turnsMsaaOn = samplesAt(steps[steps.length - 1]) === 0 && samplesAt(all[i]) > 0;
    if (!last && turnsMsaaOn && samplesAt(all[i + 1]) === samplesAt(all[i])) continue;
    steps.push(all[i]);
  }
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
 * @param {{devicePixelRatio: number, cap: number, start?: number, samplesAt?: (ratio: number) => number, mayRaise?: (ratio: number) => boolean}} opts
 * @returns {{ratio: number, max: number, steps: number[], frame(ms: number): number|null, reset(): void}}
 *   frame() returns the new ratio when it changed, else null.
 */
export function createResolutionController({ devicePixelRatio, cap, start = Infinity, samplesAt, mayRaise = () => true }) {
  const steps = ratioSteps(devicePixelRatio, cap, samplesAt);
  let index = Math.max(0, steps.findIndex((r) => r <= start + 1e-9));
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
    /** Forgets the frames collected so far (main.js: when a run of continuous frames starts). */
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
      if (index > 0 && clock - lastLower >= hold) {
        const scale = (steps[index - 1] / steps[index]) ** 2;
        if (mean * scale <= RAISE_PREDICTED_MS && mayRaise(steps[index - 1])) {
          lastRaise = clock;
          return change(index - 1);
        }
      }
      return null;
    },
  };
}
