// The Owl's pose (#390, #404, unit id radar), pure (no Three.js) so the tests, the game and the model script agree on it: the mast from folded
// (`unfold` 0) to up (1) and the panel's turn. Every moving part is a node of the model (tools/blender/kit/radar.py NODES, whose numbers are the
// twins of these), at 0 with the mast up and the panel upright, facing the front:
//   hull                      the vehicle
//     mast_1 .. mast_4        a telescope: each tube slides STEP down into the one before it
//       turn                  about y: the panel's direction
//         panel               about z at its pin: tilted back TILT_UP at work, TILT_FOLDED when it lies face up on its posts
//           wing_l, wing_r    about y at their hinges: open at work, turned FOLD over onto the middle panel when folded
// Axes as in the GLB: x forward, y up, z to the right. Angles here are headings as in the sim, against the hull: 0 the front, growing to the right.
//
// The mast's height and tilt are one function of `unfold`, down and up alike, so a fold that turns round half-way never jumps:
//   unfold 0 .. TURNED   the mast goes up; the panel stays lengthwise (its hinges fore and aft) and its wings folded, so that it lies over its four posts
//   TURNED .. 1          the mast is up; the wings open or close and the panel turns between lengthwise and the beam. With RULES.radar's foldTime 2 s that is 0.75 s down
//                        (from the beam's direction at the order, the shortest way, at most 90 degrees), with openTime 4 s 1.5 s up
//   1                    at work: the panel points where the beam does (src/sim/radar.js beamAngle), so the small map and the model agree
// Going up it speeds up to the beam's pace and arrives with it. radarPose keeps in `out` where a turn began; the rest follows from unfold and time.

import { beamAngle } from '../sim/radar.js';

const RAD = Math.PI / 180, TAU = Math.PI * 2;
export const STEP = 0.5415; // m; these ten are the twins of radar.py
export const TOP = 1.02;
export const PIN_Z = 3.42;
export const MAST_X = 0.03;
export const HINGE_X = 0.36, HINGE_Y = 0.84; // the wings' hinges from the pin, forward and to the side
export const FOLD = 202 * RAD; // how far a wing turns from its place at work onto the middle panel
export const TILT_UP = 15 * RAD;
export const TILT_FOLDED = 90 * RAD;
export const TILT_BY = 0.6; // the panel is flat after this share of the way down
export const TURNED = 0.625;
export const TIMES = Object.freeze({ turn: 3, openTime: 4, foldTime: 2 }); // s, until RULES.radar has them (#401)

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const smooth = (t) => t * t * (3 - 2 * t);
/** `a` brought within half of `period` of `near`. */
const closeTo = (a, near, period) => a + Math.round((near - a) / period) * period;
/** The lengthwise direction (a quarter turn to either side) nearest to `a`. */
const lengthwise = (a) => closeTo(Math.PI / 2, a, Math.PI);

/** The mast for `unfold` 0..1 into `out`: `sink` 0 up, 1 folded (each tube is STEP times it down), `tilt` the panel's (rad), `wing` 0 folded, 1 open. */
export function mastPose(unfold, out = {}) {
  const down = smooth(1 - clamp01(clamp01(unfold) / TURNED));
  out.sink = down;
  out.tilt = TILT_UP + (TILT_FOLDED - TILT_UP) * Math.min(1, down / TILT_BY);
  out.wing = smooth(clamp01((clamp01(unfold) - TURNED) / (1 - TURNED)));
  return out;
}

/** An empty pose, to fill with radarPose; one per Owl, since it remembers the turn it is in. */
export const emptyPose = () => ({ sink: 1, tilt: TILT_FOLDED, wing: 0, yaw: Math.PI / 2, unfold: NaN, up: true, from: 0, to: 0, at: 0 });

/**
 * The pose of an Owl at match time `time`, standing at `heading` (rad): fills and returns `out`, the pose of the frame before (emptyPose for a
 * new one). `yaw`: the panel's direction against the hull. An Owl first seen half-way is drawn as if it had come all the way.
 */
export function radarPose({ unfold = 0, time = 0, heading = 0, turn = TIMES.turn, openTime = TIMES.openTime, foldTime = TIMES.foldTime } = {}, out = emptyPose()) {
  const u = clamp01(unfold), was = out.unfold, fresh = Number.isNaN(was);
  mastPose(u, out);
  out.unfold = u;
  if (u >= 1) { out.yaw = beamAngle(time, turn) - heading; out.up = false; out.at = 1; out.from = out.yaw; out.to = lengthwise(out.yaw); return out; }
  if (u <= 0) { if (!fresh) out.yaw = lengthwise(out.yaw); out.up = true; return out; }
  const up = fresh || u === was ? out.up : u > was;
  const end = () => beamAngle(time + (1 - u) * openTime, turn) - heading; // the beam when the mast is ready: the same all the way up
  const pace = TAU / turn; // rad/s
  if (up && (fresh || was <= 0)) { // it leaves its posts, where either end of the panel may lie forward: the one from which it has a fair turn forward, 60 to 240 degrees at these times
    const least = (pace * (1 - TURNED) * openTime) / 3, e = end();
    out.yaw = lengthwise(e - least - Math.PI / 2);
    if (e - out.yaw < least) out.yaw -= Math.PI;
  }
  if (fresh && !up) out.yaw = beamAngle(time - (1 - u) * foldTime, turn) - heading;
  if (fresh || up !== out.up || (up && was < TURNED && u >= TURNED)) { // a turn begins, from the direction it has now
    out.up = up;
    out.at = fresh ? (up ? TURNED : 1) : Math.max(TURNED, up && was < TURNED ? TURNED : was);
    out.from = out.yaw;
    out.to = up ? closeTo(end(), out.yaw + (pace * (1 - out.at) * openTime) / 2, TAU) : lengthwise(out.yaw);
  }
  if (!up) out.yaw = out.from + (out.to - out.from) * smooth(out.at > TURNED ? clamp01((out.at - u) / (out.at - TURNED)) : 1);
  else if (u >= TURNED) {
    const s = clamp01((u - out.at) / (1 - out.at)), lead = pace * (1 - out.at) * openTime;
    out.yaw = out.from + (closeTo(end(), out.to, TAU) - out.from) * smooth(s) + lead * s * s * (s - 1); // starts still, arrives at the beam's pace
  }
  return out;
}
