// The Fox's launcher (#429), pure (no Three.js) so the tests and the model script agree on it: how far it is up, and which tube a rocket leaves.
//
// The model (tools/blender/kit/raider.py): hull > turret (the foot, turning about the yaw axis) > gun (the box, tilting at its back). The sim keeps
// `unfold` 0..1 on the unit (combat.js stepLift): 0 level, 1 up and free to fire. LIFT is enough for every rocket to pass over the cab.
// The six rockets are parts of the gun's mesh (_PART 10 + k): rocket k shows while at least k are left, so the first of a burst is number 6.

export const LIFT = 14 * Math.PI / 180; // rad (raider.py LIFT)
export const TILT_BACK = 0.55; // metres the tilt axis lies behind the yaw axis (raider.py YAW_X - TILT x)
export const TILT_Y = 1.72; // its height above the ground
export const MOUTH = 1.47; // from the tilt axis to the front plate
/** Each rocket's place in the front plate, 1 to 6: [to the left, up] of its middle (metres). */
export const TUBES = Object.freeze([[-0.31, 0.155], [0.31, -0.155], [0.31, 0.155], [-0.31, -0.155], [0, 0.155], [0, -0.155]].map(Object.freeze));

const smooth = (t) => t * t * (3 - 2 * t);
/** The launcher's tilt (rad) at `unfold` 0..1. */
export const liftOf = (unfold) => LIFT * smooth(Math.min(1, Math.max(0, unfold || 0)));

/**
 * Where the mouth of rocket `k` (1 to 6) lies against the sim's muzzle (RULES `muzzleForward`, `muzzleHeight` in `rule`: the middle of the front
 * plate) with the launcher up and pointing along (dx, dz): writes metres {x, y, z} of the world into `out`.
 */
export function tubeTip(k, dx, dz, rule, out = {}) {
  const [left, up] = TUBES[Math.min(6, Math.max(1, k)) - 1], d = Math.hypot(dx, dz) || 1, c = dx / d, s = dz / d;
  const forward = MOUTH * Math.cos(LIFT) - up * Math.sin(LIFT) - TILT_BACK - rule.muzzleForward;
  out.x = c * forward + s * left; // left of the way it points: (s, -c)
  out.y = TILT_Y + MOUTH * Math.sin(LIFT) + up * Math.cos(LIFT) - rule.muzzleHeight;
  out.z = s * forward - c * left;
  return out;
}

const NEXT = 1.5; // seconds after a rocket within which the next one is of the same burst
/** Tells the rockets of a burst apart: rocketOf(shooter, shell, time) the number (6 first, 1 last) of the rocket that is shell `shell`, the same each time it is asked. */
export function createTubes() {
  const bursts = new Map(), known = new Map(); // shooter -> {k, at}; shell -> k
  return {
    rocketOf(shooter, shell, time) {
      let k = known.get(shell);
      if (k !== undefined) return k;
      const b = bursts.get(shooter);
      k = b && b.k > 1 && Math.abs(time - b.at) < NEXT ? b.k - 1 : 6;
      bursts.set(shooter, { k, at: time });
      known.set(shell, k);
      for (const m of [bursts, known]) if (m.size > 256) m.delete(m.keys().next().value);
      return k;
    },
    clear() { bursts.clear(); known.clear(); },
  };
}
