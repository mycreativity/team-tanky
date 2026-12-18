// The Rhino's pose (#180, unit id breaker), pure (no Three.js) so the tests and the model script agree on it: the turret, the short gun with its
// recoiling barrel, and the ram on its two cylinders. Every moving part is a node of the model (tools/blender/kit/tracked_units.py UNITS); a node
// only turns about its own y (the vertical) and z (across the vehicle), shifts along x, or stretches along x. Axes as in the GLB: x forward, y up,
// z to the right; + about y turns the front to the left, + about z lifts it.

const RAD = Math.PI / 180;
/** The ram's angle about its pins in each state, rad, + up: driving, pushing a wreck or standing at a building (the edge on the ground), over pines. */
export const RAM = Object.freeze({ drive: 0, down: -8 * RAD, raised: 12 * RAD }); // the twins of tracked_units.py
export const RAM_SPEED = 14 * RAD; // rad a second: from driving to down in little more than half a second
export const GUN_DOWN = -2 * RAD, GUN_UP = 30 * RAD;
/** The lowest the gun may point with the turret `yaw` rad from the front: below level only over the nose, so it rides over the lamps and the rear bins. */
export const gunFloor = (yaw) => { const off = Math.abs(Math.atan2(Math.sin(yaw || 0), Math.cos(yaw || 0))) / RAD; return GUN_DOWN * clamp((28 - off) / 16, 0, 1); };
/** A shot: the barrel slides back, the hull stays; m and s. */
export const RECOIL = Object.freeze({ back: 0.45, rise: 0.06, time: 1.1 });
// The ram's cylinders, side view (x, y in the vehicle's frame, m): the foot on the nose, the pin on the ram as it drives, the ram's pivot, the length drawn.
export const LIFT = Object.freeze({ foot: [2.85, 1.36], pin: [3.44, 1.0], pivot: [2.05, 0.86], length: 0.69 });

const smooth = (t) => t * t * (3 - 2 * t); // ease in and out
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v || 0));

/** Where the ram goes: down to push a wreck aside or to break a building, up in the pines, else as it drives. Pushing and breaking win over the pines. */
export const ramTarget = ({ pushing = false, breaking = false, pines = false } = {}) => (pushing || breaking ? RAM.down : pines ? RAM.raised : RAM.drive);

/** The ram's angle `dt` s later on its way from `angle` to `target`. */
export const ramStep = (angle, target, dt) => angle + clamp(target - angle, -RAM_SPEED * dt, RAM_SPEED * dt);

/** How far back the barrel is `t` s after a shot, 0..1 (0 before one, and when it is over). */
export function recoilOf(t) {
  if (!(t >= 0) || t >= RECOIL.time) return 0;
  return t < RECOIL.rise ? t / RECOIL.rise : 1 - smooth((t - RECOIL.rise) / (RECOIL.time - RECOIL.rise));
}

/** {angle, stretch} of cylinder `c` when the part it moves stands `angle` rad about z. */
export function cylinder(c, angle) {
  const px = c.pin[0] - c.pivot[0], py = c.pin[1] - c.pivot[1], cos = Math.cos(angle), sin = Math.sin(angle);
  const x = c.pivot[0] + px * cos - py * sin - c.foot[0], y = c.pivot[1] + px * sin + py * cos - c.foot[1];
  return { angle: Math.atan2(y, x), stretch: Math.hypot(x, y) / c.length };
}

/** An empty pose, to fill with breakerPose: node -> {y, z: rad; dx: m from its place in the model; sx: stretch along x}. */
export const emptyPose = () => Object.fromEntries(['turret', 'gun', 'barrel', 'blade', 'blade_lift'].map((n) => [n, { y: 0, z: 0, dx: 0, sx: 1 }]));

/** The pose of a Rhino. `turret` rad about y, `gun` rad up, `ram` the ram's angle (ramStep), `sinceShot` s since its last shot (none: undefined). */
export function breakerPose({ turret = 0, gun = 0, ram = RAM.drive, sinceShot = undefined } = {}, out = emptyPose()) {
  const blade = clamp(ram, RAM.down, RAM.raised), lift = cylinder(LIFT, blade);
  out.turret.y = turret || 0;
  out.gun.z = clamp(gun, gunFloor(turret), GUN_UP);
  out.barrel.dx = -RECOIL.back * recoilOf(sinceShot);
  out.blade.z = blade;
  out.blade_lift.z = lift.angle; out.blade_lift.sx = lift.stretch;
  return out;
}
