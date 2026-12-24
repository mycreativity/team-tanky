// The Condor's pose (#375, unit id bomber), pure (no Three.js) so the tests, the game and the model script agree on it: from driving (unfold 0,
// the rail flat in the deck) to ready (unfold 1, the rail up at OPEN), and whether the drone is on it. Every moving part is a node of the model
// (tools/blender/kit/bomber.py NODES, whose numbers are the twins of these):
//   hull                the truck; its wheels do not steer, as on no truck in the game
//     rail              about z at its hinge at the rear of the deck: 0 flat, OPEN the front up
//       drone           shown while one is aboard
//     ram_cylinder      both rams' lower halves, about z at their feet: they point at the rail's cross beam
//     ram_rod           both rams' upper halves: the head on the cross beam, at the cylinder's angle, so they slide out of the cylinders
// Axes as in the GLB: x forward, y up, z to the right. One angle drives everything: the rams follow the rail and never run on their own clock.

const RAD = Math.PI / 180;
export const OPEN = 30 * RAD; // the twin of bomber.py OPEN
export const HINGE = Object.freeze([-2.55, 1.35]); // x, y of the rail's hinge in the truck's frame, m
export const FOOT = Object.freeze([-1.0, 1.35]); // of the rams' feet
export const REACH = 2.5; // m from the hinge to the cross beam, along the rail
export const DRONE_AT = Object.freeze([-0.5, 1.95]); // the drone's middle, the rail flat

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const smooth = (t) => t * t * (3 - 2 * t); // the rams start and stop softly

/** An empty pose, to fill with bomberPose: the turns about z (rad), the rods' place (truck's frame, m), the rams' length and whether the drone shows. */
export const emptyPose = () => ({ rail: 0, ram: 0, headX: HINGE[0] + REACH, headY: HINGE[1], length: HINGE[0] + REACH - FOOT[0], drone: true });

/** The pose of a Condor: `unfold` 0..1 (the sim's rail), `aboard` 1 or 0 (undefined: loaded). Fills and returns `out`. */
export function bomberPose({ unfold = 0, aboard = 1 } = {}, out = emptyPose()) {
  const a = OPEN * smooth(clamp01(unfold));
  out.rail = a;
  out.headX = HINGE[0] + REACH * Math.cos(a);
  out.headY = HINGE[1] + REACH * Math.sin(a);
  out.ram = Math.atan2(out.headY - FOOT[1], out.headX - FOOT[0]);
  out.length = Math.hypot(out.headX - FOOT[0], out.headY - FOOT[1]);
  out.drone = aboard === undefined || aboard === null || aboard > 0;
  return out;
}
