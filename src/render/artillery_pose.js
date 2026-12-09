// The Scorpion's deploy pose (story 01), pure (no Three.js) so the tests and the model script agree on it. The sim keeps
// `deploy` (0 packed, 1 deploying, 2 deployed, 3 folding) and `unfold` 0..1 (0 packed, 1 deployed) on the unit; the view
// swings the four stabiliser legs out over the first LEG_SHARE of `unfold` and then raises the launcher pod to LAUNCH_PITCH over
// the rest. Folding runs the same mapping backwards (unfold falls), so the pod comes down first and the legs fold last.
// tools/blender/kit/tanks.py: the legs hinge LEG_PIVOT_Z (1.0 m) above the ground, LEG_LEN (1.18 m) long, folded straight up;
// LEG_SWING = pi - acos(1.0 / 1.18) puts the foot pad on level ground. The pod pitches about its rear end (the `gun` node).

export const LAUNCH_PITCH = 0.7; // rad the pod rises to fire (tanks.py ARTY_LAUNCH_PITCH, the deployed check view)
export const LEG_SWING = Math.PI - Math.acos(1.0 / 1.18); // rad a leg turns about the hull's length axis from folded to deployed
export const LEG_SHARE = 0.6; // the share of `unfold` the legs take; the pod rises over the rest

const smooth = (t) => t * t * (3 - 2 * t); // ease in and out: the rams start and stop softly

/** How far a unit is unfolded, 0..1: its `unfold`, else from `deploy` alone (2: deployed), else 0 (an older page, another kind). */
export function unfoldOf(u) {
  const k = u?.unfold;
  if (typeof k === 'number' && Number.isFinite(k)) return Math.min(1, Math.max(0, k));
  return u?.deploy === 2 ? 1 : 0;
}

/** The pose for `unfold` 0..1: {legs: 0..1 of LEG_SWING, pitch: rad of the pod}. */
export function artilleryPose(unfold, out = {}) {
  const k = Math.min(1, Math.max(0, unfold || 0));
  out.legs = smooth(Math.min(1, k / LEG_SHARE));
  out.pitch = LAUNCH_PITCH * smooth(Math.max(0, (k - LEG_SHARE) / (1 - LEG_SHARE)));
  return out;
}
