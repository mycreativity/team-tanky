// The repair bay's four welding arms (#242, building kind repairBay), pure (no Three.js) so the tests and the model script agree on it.
// Each arm hangs from the rail along its side: arm_* slides along the building's x and carries arm_*_upper (the shoulder, turning about x), which
// carries arm_*_fore (the elbow, about x) with the torch at its end. Axes as in the GLB: x along the lane, y up, z across (the block-out's +Y deck is
// z < 0). The numbers are the twins of tools/blender/kit/repair_bay.py.

export const ARM_X = Object.freeze({ lf: 2.2, lr: -2.2, rf: 2.2, rr: -2.2 }); // where an arm rests along the lane, m
export const ARM_SIDE = Object.freeze({ lf: -1, lr: -1, rf: 1, rr: 1 }); // the sign of z
export const SHOULDER = Object.freeze([3.15, 4.6]), UPPER = 2.0, FORE = 2.45; // the shoulder (|z|, y); from shoulder to elbow; from elbow to the torch's tip
export const REST_OUT = (20 * Math.PI) / 180, REST_IN = (25 * Math.PI) / 180; // how the model is drawn: the upper arm out, the fore arm in
export const REACH_X = 1.35, DRIFT = 0.12; // m an arm slides either way from its rest, m it follows a seam on top of that (two carriages on one rail, 1 m wide, stay 0.4 m apart and stop before the rail's ends)
export const WORK = Object.freeze({ clear: 0.12, dip: 0.55, dwell: 1.6, move: 0.9 }); // m between torch and hull, m it lifts between two seams, s

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (t) => t * t * (3 - 2 * t);

/** The joint angles {upper, fore} (rad, as turns from the drawn rest, for an arm at z < 0; the other side turns the other way) that put the torch's tip at (w, h): w m from the lane's middle, h m up. */
export function armAngles(w, h) {
  const dw = SHOULDER[0] - w, dh = SHOULDER[1] - h, d = clamp(Math.hypot(dw, dh), Math.abs(FORE - UPPER) + 0.05, UPPER + FORE - 0.02);
  const toTip = Math.atan2(dw, dh), atShoulder = Math.acos((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d));
  const out = atShoulder - toTip; // the upper arm's lean away from the lane
  const ew = SHOULDER[0] + UPPER * Math.sin(out), eh = SHOULDER[1] - UPPER * Math.cos(out);
  const inward = Math.atan2(ew - (SHOULDER[0] - Math.sin(toTip) * d), eh - (SHOULDER[1] - Math.cos(toTip) * d)); // the fore arm's lean to the lane
  return { upper: out - REST_OUT, fore: -(inward - REST_IN) - (out - REST_OUT) };
}

const hash = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

/**
 * One arm's pose `t` s into the work: {x: m along the lane from its rest, upper, fore: rad about x, spark: 0..1 (the torch burns), tip: [x, y, z]}.
 * `name` lf, lr, rf or rr; `work` 0..1 how far the arms have come to the hull (0: at rest; ease it over a second or so); `hull` {half: half width, top,
 * low: the heights between which there is steel, long: half length} of the unit in the bay. Without power the caller freezes `t` and gives work as it
 * was: the arms hang still where they are, and nothing burns.
 */
export function armPose(name, t, work, hull, powered = true) {
  const side = ARM_SIDE[name], k = smooth(clamp(work || 0, 0, 1)), cycle = WORK.dwell + WORK.move;
  const seed = { lf: 1, lr: 2, rf: 3, rr: 4 }[name], time = Math.max(0, t) + seed * 0.83, i = Math.floor(time / cycle), u = time - i * cycle;
  const spot = (n) => ({ x: clamp((hash(seed * 31 + n) * 2 - 1) * REACH_X, -REACH_X, REACH_X), h: hull.low + (hull.top - hull.low) * (0.25 + 0.75 * hash(seed * 17 + n * 3)) });
  const a = spot(i), b = spot(i + 1), m = u > WORK.dwell ? smooth((u - WORK.dwell) / WORK.move) : 0;
  const limit = Math.max(0, hull.long - Math.abs(ARM_X[name])); // not past the hull's ends on the outer side
  const along = (x) => (Math.sign(x) === Math.sign(ARM_X[name]) ? clamp(x, -limit, limit) : x);
  const drift = DRIFT * Math.sin(Math.min(u, WORK.dwell) * 2.4); // it follows the seam while it burns
  const x = along(a.x + (b.x - a.x) * m) + drift * (1 - m), lift = WORK.dip * Math.sin(Math.PI * m);
  const w = hull.half + WORK.clear + lift, h = a.h + (b.h - a.h) * m;
  const j = armAngles(w, h);
  return { x: k * x, upper: -side * k * j.upper, fore: -side * k * j.fore, spark: powered && k > 0.98 && m === 0 ? 0.6 + 0.4 * hash(Math.floor(time * 24) + seed) : 0,
    tip: [ARM_X[name] + k * x, h, side * w] };
}
