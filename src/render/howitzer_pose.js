// The Heron's pose (#179, unit id howitzer), pure (no Three.js) so the tests and the model script agree on it: driving (0) to ready to fire (1), the
// turret, the long gun and its recoiling barrel. Every moving part is a node of the model (tools/blender/kit/tracked_units.py UNITS); a node only
// turns about its own y (the vertical) and z (across the vehicle), or shifts along x. Axes as in the GLB: x forward, y up, z to the right; + about y
// turns the front to the left, + about z lifts it.
//
// The order, in shares of `ready` (STEPS): the gun lifts a little out of its travel lock, the lock folds down on the front deck and the spade swings
// down into the ground, and only then may the turret turn and the gun rise. Driving off runs it backwards.

const RAD = Math.PI / 180;
export const LOCK_DOWN = -101 * RAD, SPADE_DOWN = 118 * RAD; // the twins of tracked_units.py (there + is front down)
export const GUN_DOWN = -2 * RAD, GUN_UP = 55 * RAD, LIFT_OFF = 6 * RAD; // LIFT_OFF: clear of the lock's jaws
export const STEPS = Object.freeze({ lift: [0, 0.2], lock: [0.2, 0.6], spade: [0.1, 0.7], aim: [0.6, 1] });
/** A shot: the barrel slides back, the hull rocks on its spade; m, rad and s. */
export const RECOIL = Object.freeze({ back: 0.7, nod: 1.2 * RAD, rise: 0.07, time: 1.5 });

const smooth = (t) => t * t * (3 - 2 * t); // ease in and out
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v || 0));
const step = (k, [from, to]) => smooth(clamp((k - from) / (to - from), 0, 1));

/** How far back the barrel is `t` s after a shot, 0..1 (0 before one, and when it is over). */
export function recoilOf(t) {
  if (!(t >= 0) || t >= RECOIL.time) return 0;
  return t < RECOIL.rise ? t / RECOIL.rise : 1 - smooth((t - RECOIL.rise) / (RECOIL.time - RECOIL.rise));
}

/** An empty pose, to fill with howitzerPose: node -> {y, z: rad; dx: m from its place in the model}. `hull.z` is the rock of a shot, on top of the ground's tilt. */
export const emptyPose = () => Object.fromEntries(['hull', 'turret', 'gun', 'barrel', 'travel_lock', 'spade'].map((n) => [n, { y: 0, z: 0, dx: 0 }]));

/**
 * The pose of a Heron. `ready` 0..1 (0 driving: gun locked, spade up; 1 may fire); `turret` rad about y, `gun` rad up; `sinceShot` s since its last shot
 * (none: undefined). The turret and the gun follow only as far as `ready` lets them, so 0 is always the locked vehicle.
 */
export function howitzerPose({ ready = 0, turret = 0, gun = 0, sinceShot = undefined } = {}, out = emptyPose()) {
  const k = clamp(ready, 0, 1), aim = step(k, STEPS.aim), kick = k === 1 ? recoilOf(sinceShot) : 0;
  const near = Math.atan2(Math.sin(turret || 0), Math.cos(turret || 0)); // the short way round
  const lift = LIFT_OFF * step(k, STEPS.lift);
  out.turret.y = aim * near;
  out.gun.z = lift + aim * (clamp(gun, GUN_DOWN, GUN_UP) - lift);
  out.barrel.dx = -RECOIL.back * kick;
  out.travel_lock.z = LOCK_DOWN * step(k, STEPS.lock);
  out.spade.z = SPADE_DOWN * step(k, STEPS.spade);
  out.hull.z = RECOIL.nod * kick * Math.cos(out.turret.y); // a shot to the side does not lift the nose
  return out;
}
