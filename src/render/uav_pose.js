// The Kestrel's pose (#263, unit id uav), pure (no Three.js) so the tests, the game and the model script agree on it: from driving (unfold 0,
// both launch banks standing closed on the bed) to ready (unfold 1, each bank swung OPEN out about its hinge into a wing, the cells facing up),
// and which of the four drones in the rack show. Every moving part is a node of the model (tools/blender/kit/uav.py NODES, whose numbers are
// the twins of these):
//   hull                the truck
//     bank_l            about x (along the truck) at its hinge; 0 closed, -OPEN open (its top goes out to the left, +z in the GLB is right)
//       drone_1, drone_3    a drone in its front and rear cell
//     bank_r            the same to the right: +OPEN open
//       drone_2, drone_4
// Axes as in the GLB: x forward, y up, z to the right.
//
// The drones: drone_N shows while N <= aboard (the sim's drones in the rack, 0..4), so the last ones go first and the front cells stay full
// longest. A wreck has the banks half open (WRECK_UNFOLD) and WRECK_ABOARD drones left in them.

const RAD = Math.PI / 180;
export const OPEN = 76 * RAD; // the twin of uav.py OPEN
export const HINGE = Object.freeze([-1.275, 1.52, 0.58]); // x, y, |z| of the left bank's hinge in the truck's frame (GLB axes), m
export const CELLS = 4;
export const WRECK_UNFOLD = 0.5;
export const WRECK_ABOARD = 2;
export const DRONES = Object.freeze(['drone_1', 'drone_2', 'drone_3', 'drone_4']);

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const smooth = (t) => t * t * (3 - 2 * t); // the rams start and stop softly

/** An empty pose, to fill with uavPose: the banks' turn about x (rad) and whether each drone shows. */
export const emptyPose = () => ({ bank_l: 0, bank_r: 0, show: [true, true, true, true] });

/** The pose of a Kestrel: `unfold` 0..1 (the sim's rack), `aboard` 0..4 drones in it (undefined: a full rack). Fills and returns `out`. */
export function uavPose({ unfold = 0, aboard = CELLS } = {}, out = emptyPose()) {
  const a = OPEN * smooth(clamp01(unfold));
  out.bank_l = -a;
  out.bank_r = a;
  const n = Number.isFinite(aboard) ? Math.max(0, Math.min(CELLS, Math.round(aboard))) : CELLS;
  for (let i = 0; i < CELLS; i++) out.show[i] = i < n;
  return out;
}
