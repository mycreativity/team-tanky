// The Viper's pose (#262, #326; unit id atgm), pure (no Three.js) so the tests, the game and the model script agree on it: from driving (unfold 0,
// the launcher box flush in the deck, its missile end forward) to ready (unfold 1, the arm up, the box tilted on its tip and free to aim all round).
// Every moving part is a node of the model (tools/blender/kit/atgm.py NODES, whose numbers are the twins of these):
//   hull                the unmanned carrier
//     arm               about z (across the hull) at HINGE; 0 lying back under the box, -ARM_UP standing up (+ about z lifts the front)
//     turret            the launcher's foot and box. A child of the hull, not of the arm: it rides on the arm's tip (dx, dy from its place in the
//                       model), tilts its missile end up by TILT as the arm rises, and turns about the vertical (y), the full circle, to aim.
//       gun             the box, fixed on the foot (merged with it in the game); muzzle: the middle of its missile end
//     radar             a small panel, flat in its bed on the front deck: it stands up by RADAR_UP (about z), then turns about the vertical (y)
//                       for as long as the Viper is set up
// Axes as in the GLB: x forward, y up, z to the right; + about y turns the front to the left.
//
// The order, in shares of `unfold` (STEPS): the arm rises (the box rides up and tilts with it, so it clears the recess), and only then does the launcher turn to aim. Folding runs
// it backwards: the launcher turns back to the front first.

const RAD = Math.PI / 180;
export const ARM_UP = 65 * RAD; // the twin of atgm.py ARM_UP
export const TILT = 35 * RAD; // the raised box: its missile end up; the twin of atgm.py TILT
export const HINGE = Object.freeze([-1.2, 0.8]); // x, y of the arm's hinge in the hull's frame (m)
export const KNUCKLE = Object.freeze([-2.1, 0.8]); // x, y of the arm's tip, folded: the launcher's pivot
export const RADAR_UP = 72 * RAD; // from lying on the sloping deck to standing; the twin of atgm.py RADAR_UP
export const RADAR_TURN = 3; // s a turn of the radar takes
export const STEPS = Object.freeze({ arm: [0, 0.85], aim: [0.85, 1], radar: [0.1, 0.7] });
/** How it stands in the hangar (owner, #326): the box part of the way up and turned a little to the right, clear of the deck (tests/atgm_pose.test.js). */
export const HANGAR_STAND = Object.freeze({ unfold: 0.55, yaw: -20 * RAD });
/** A launch: the launcher nods back on its knuckle and returns. */
export const KICK = Object.freeze({ nod: 3 * RAD, rise: 0.06, time: 0.5 });

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const smooth = (t) => t * t * (3 - 2 * t); // ease in and out: the ram starts and stops softly
const step = (k, [from, to]) => smooth(clamp01((k - from) / (to - from)));

/** How much of the kick is left `t` s after a launch, 0..1 (0 before one, and when it is over). */
export function kickOf(t) {
  if (!(t >= 0) || t >= KICK.time) return 0;
  return t < KICK.rise ? t / KICK.rise : 1 - smooth((t - KICK.rise) / (KICK.time - KICK.rise));
}

/** An empty pose, to fill with atgmPose: arm {z}; turret {y, z: rad; dx, dy: m from its place in the model}; radar {y, z: rad}. */
export const emptyPose = () => ({ arm: { z: 0 }, turret: { y: 0, z: 0, dx: 0, dy: 0 }, radar: { y: 0, z: 0 } });

/**
 * The pose of a Viper. `unfold` 0..1; `launcher` the launcher's aim against the hull (rad about y, + to the left); `sinceLaunch` s since its last
 * missile (none: undefined); `radar` the radar's turn (rad about y). Fills and returns `out`. The launcher turns only as far as the set-up lets it, so `unfold` 0 is always the folded car.
 */
export function atgmPose({ unfold = 0, launcher = 0, sinceLaunch = undefined, radar = 0 } = {}, out = emptyPose()) {
  const k = clamp01(unfold), up = step(k, STEPS.arm), arm = -ARM_UP * up, aim = step(k, STEPS.aim);
  const near = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // the short way round
  out.arm.z = arm;
  const rx = KNUCKLE[0] - HINGE[0], ry = KNUCKLE[1] - HINGE[1], c = Math.cos(arm), s = Math.sin(arm);
  out.turret.dx = HINGE[0] + rx * c - ry * s - KNUCKLE[0];
  out.turret.dy = HINGE[1] + rx * s + ry * c - KNUCKLE[1];
  out.turret.y = aim * near(launcher || 0);
  out.turret.z = TILT * up + (k === 1 ? KICK.nod * kickOf(sinceLaunch) : 0);
  out.radar.z = -RADAR_UP * step(k, STEPS.radar);
  out.radar.y = aim * near(radar || 0);
  return out;
}

/** The launcher's pivot (the knuckle) in the hull's frame at `unfold`: {x, y}. Ready, it stands about 1.6 m up, 1.6 m behind the middle. */
export function knuckleAt(unfold) {
  const p = atgmPose({ unfold });
  return { x: KNUCKLE[0] + p.turret.dx, y: KNUCKLE[1] + p.turret.dy };
}
