// The Bear's pose (#433, unit id superheavy), pure (no Three.js): the large gun that slides back in its shield, and the small gun on the turret's roof that turns by
// itself. Nodes (tools/blender/kit/tracked_units.py UNITS): hull > turret > gun, and turret > roof_gun. Axes as in the GLB: x forward, y up; + about y turns to the left.

/** A shot of the large gun: it slides back fast and comes forward slowly; m and s. */
export const RECOIL = Object.freeze({ back: 0.5, rise: 0.06, time: 1.3 }); // back: the twin of tracked_units.py

/** How far back the gun is `t` s after a shot, 0..1 (0 before one, and when it is over). */
export function recoilOf(t) {
  if (!(t >= 0) || t >= RECOIL.time) return 0;
  if (t < RECOIL.rise) return t / RECOIL.rise;
  const k = (t - RECOIL.rise) / (RECOIL.time - RECOIL.rise);
  return 1 - k * k * (3 - 2 * k);
}

/** Where the roof gun of unit `u` points (sim angle, rad): the sim's own unit between its two last steps (`alpha`), a page's as it was told, else along `turret`. */
export function roofAngle(u, alpha, turret) {
  if (Number.isFinite(u.roofTurret)) return u.roofTurret;
  const g = u.roofGun;
  if (!g) return turret;
  const d = g.turret - g.prev;
  return g.prev + Math.atan2(Math.sin(d), Math.cos(d)) * alpha;
}
