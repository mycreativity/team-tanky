// The Bat's pose (#264, unit id jammer), pure (no Three.js) so the tests, the game and the model script agree on it: from driving (unfold 0, both
// masts lying forward on the roof) to ready (unfold 1, both masts standing up and leaning out). The twins are in tools/blender/kit/jammer.py
// (MAST_UP, SPLAY, STEPS, angles). Every moving part is a node of the model:
//   hull
//     splay_l           the lean hinge at SPLAY_AT (GLB axes: x forward, y up, z right): about x by -lean (the mast leans out to the left)
//       mast_l          at the same point: about z by +rise (lifts the front: 0 lying forward, MAST_UP standing)
//         coil_l        the coil ring on the mast (pivot COIL_AT); it rides with the mast and does not move in it
//     splay_r, mast_r, coil_r   the same on the right: about x by +lean, z by +rise
// The rise takes the first three quarters of `unfold`, the lean starts at 0.35 and takes the rest (STEPS).

const RAD = Math.PI / 180;
export const MAST_UP = 82 * RAD;
export const SPLAY = 25 * RAD;
export const STEPS = Object.freeze({ mast: Object.freeze([0, 0.75]), splay: Object.freeze([0.35, 1]) });
export const SPLAY_AT = Object.freeze([-3.2, 3.8, 0.8]); // x, y, |z| of the hinge of the masts in the vehicle's frame (GLB axes), m
export const COIL_AT = Object.freeze([1.45, 3.94, 0.8]);
export const MASTS_TOP = 10.6; // m, the paddles' tops when ready (measured by the kit's --sweep)
export const WRECK = Object.freeze({ left: Object.freeze({ rise: MAST_UP, lean: SPLAY }), right: Object.freeze({ rise: 0, lean: 0 }) }); // one mast up and leaning, one folded

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const step = (k, a, b) => { const t = clamp01((k - a) / (b - a)); return t * t * (3 - 2 * t); };

/** An empty pose, to fill with jammerPose: the rise and lean of one mast (rad). */
export const emptyPose = () => ({ rise: 0, lean: 0 });

/** The rise and lean (rad) of both masts at `unfold` 0..1 (the sim's). Fills and returns `out`. */
export function jammerPose(unfold, out = emptyPose()) {
  out.rise = MAST_UP * step(unfold, STEPS.mast[0], STEPS.mast[1]);
  out.lean = SPLAY * step(unfold, STEPS.splay[0], STEPS.splay[1]);
  return out;
}
