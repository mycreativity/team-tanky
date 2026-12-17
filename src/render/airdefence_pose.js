// The Mantis' pose (#246, unit id airdefence), pure (no Three.js) so the tests and the model script agree on it: from driving (0) to deployed (1),
// the turning radar, the launcher's aim, the kick of a launch and the trailer in a bend. Every moving part is a node of the model
// (tools/blender/kit/airdefence.py NODES); a node only turns about its own y (the vertical) and z (across the vehicle), shifts along x and y, or
// stretches along x. Axes as in the GLB: x forward, y up, z to the right; + about y turns the front to the left, + about z lifts it.
//
// The order of the deploy, in shares of `unfold` (STEPS): the legs swing out and their feet go down, the radar rises on its mast and slides out, the
// tubes rise, and only then does the launcher turn. Folding runs it backwards. The shares overlap where the parts stay clear of each other (checked with
// a collision sweep, also with the trailer bent by BEND_MAX).

const RAD = Math.PI / 180;
export const GUN_UP = 60 * RAD, MAST_UP = 78 * RAD, LEG_OUT = 75 * RAD; // the twins of airdefence.py
export const RADAR_OUT = 1.1, FOOT_DOWN = 0.93; // m
export const BEND_MAX = 40 * RAD; // the trailer's largest turn about the hitch
export const RADAR_TURN = 4; // s a turn of the radar takes
export const STEPS = Object.freeze({ legs: [0, 0.28], feet: [0.26, 0.42], mast: [0.2, 0.62], slide: [0.55, 0.75], tubes: [0.42, 0.85], aim: [0.8, 1] });
/** A launch: the tubes slide back on their cradle and the launcher nods, then both return. */
export const KICK = Object.freeze({ back: 0.14, nod: 2 * RAD, rise: 0.05, time: 0.7 });

// The two lifting cylinders, side view (x, y in the vehicle's frame, m): the foot, the pin on what it lifts (folded), that part's pivot, and the length drawn.
export const LIFT = Object.freeze({ foot: [-3.05, 1.5], pin: [-3.9, 1.72], pivot: [-5.0, 1.65], length: 1.85 });
export const MAST_LIFT = Object.freeze({ foot: [0.55, 1.6], pin: [0.3, 2.2], pivot: [1.15, 2.28], length: 1.53 });

const clamp01 = (t) => Math.min(1, Math.max(0, t || 0));
const smooth = (t) => t * t * (3 - 2 * t); // ease in and out
const step = (k, [from, to]) => smooth(clamp01((k - from) / (to - from)));

/** {angle, stretch} of cylinder `c` when the part it lifts stands `angle` rad about z (+ lifts the front) and slid `back` m along itself. */
export function cylinder(c, angle, back = 0) {
  const px = c.pin[0] - c.pivot[0] - back, py = c.pin[1] - c.pivot[1], cos = Math.cos(angle), sin = Math.sin(angle);
  const x = c.pivot[0] + px * cos - py * sin - c.foot[0], y = c.pivot[1] + px * sin + py * cos - c.foot[1];
  return { angle: Math.atan2(y, x), stretch: Math.hypot(x, y) / c.length };
}

/** How much of the kick is left `t` s after a launch, 0..1 (0 before one, and when it is over). */
export function kickOf(t) {
  if (!(t >= 0) || t >= KICK.time) return 0;
  return t < KICK.rise ? t / KICK.rise : (1 - smooth((t - KICK.rise) / (KICK.time - KICK.rise)));
}

const LEGS = [['fl', -1], ['fr', 1], ['rl', 1], ['rr', -1]]; // which way each leg swings about y
const NODES = ['trailer', 'turret', 'gun', 'lift', 'radar_yaw', 'radar_mast', 'radar', 'mast_lift', ...LEGS.flatMap(([n]) => [`leg_${n}`, `foot_${n}`])];
/** An empty pose, to fill with airDefencePose: node -> {y, z: rad; dx, dy: m from its place in the model; sx: stretch along x}. */
export const emptyPose = () => Object.fromEntries(NODES.map((n) => [n, { y: 0, z: 0, dx: 0, dy: 0, sx: 1 }]));

/**
 * The pose of a Mantis. `unfold` 0..1; `launcher` the launcher's turn on the trailer (rad about y); `radar` the radar's turn (rad about y); `bend` the
 * trailer's turn about the hitch (rad about y); `sinceLaunch` s since its last launch (none: undefined). Fills and returns `out`.
 * The launcher and the radar turn only as far as the deploy lets them, so `unfold` 0 is always the folded vehicle.
 */
export function airDefencePose({ unfold = 0, launcher = 0, radar = 0, bend = 0, sinceLaunch = undefined } = {}, out = emptyPose()) {
  const k = clamp01(unfold), kick = k === 1 ? kickOf(sinceLaunch) : 0, aim = step(k, STEPS.aim);
  const near = (a) => Math.atan2(Math.sin(a), Math.cos(a)); // the short way round
  out.trailer.y = Math.min(BEND_MAX, Math.max(-BEND_MAX, bend || 0));
  out.turret.y = aim * near(launcher || 0);
  const gun = GUN_UP * step(k, STEPS.tubes) + KICK.nod * kick, back = KICK.back * kick, mast = -MAST_UP * step(k, STEPS.mast);
  Object.assign(out.gun, { z: gun, dx: -back * Math.cos(gun), dy: -back * Math.sin(gun) });
  const lift = cylinder(LIFT, gun, back), mastLift = cylinder(MAST_LIFT, mast);
  out.lift.z = lift.angle; out.lift.sx = lift.stretch;
  out.radar_yaw.y = aim * near(radar || 0);
  out.radar_mast.z = mast;
  out.radar.dx = -RADAR_OUT * step(k, STEPS.slide);
  out.mast_lift.z = mastLift.angle; out.mast_lift.sx = mastLift.stretch;
  const legs = LEG_OUT * step(k, STEPS.legs), feet = -FOOT_DOWN * step(k, STEPS.feet);
  for (const [n, way] of LEGS) { out[`leg_${n}`].y = way * legs; out[`foot_${n}`].dy = feet; }
  return out;
}
