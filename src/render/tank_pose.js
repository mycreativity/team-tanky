// Where a tank is drawn: between its previous and current sim step, standing on the ground.
// No Three.js, so Node tests can import it (tank_view.js turns the pose into matrices).
//
// - Position, heading and turret are interpolated by `alpha` between the previous step
//   (prevX, prevZ, prevHeading, prevTurret) and the current one; angles on the shorter arc.
// - Tilt: the ground under the hull's footprint, not one point (one height cell either side
//   would make a 6 m tank rock on every bump): heights at the front and back (half the hull
//   length along the heading) and at the left and right (half its width) give the hull's
//   plane. The tank stands at the mean of those four heights, or at the height under its
//   centre where that is higher (on a crest the hull rests on its middle).

/** The angle from a to b by fraction t, the shorter way round (radians). */
export function lerpAngle(a, b, t) {
  let d = (b - a) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  else if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/**
 * The pose of `unit` at `alpha` (0 the previous step, 1 the current one) on the ground
 * `heightAt(x, z)`, for a hull `length` x `width` metres:
 * {x, y, z, heading, turret, normal: {x, y, z}} with the normal of the hull's plane (y > 0).
 * With `out` (an object from an earlier call) the result is written into it, its `normal` too, and returned:
 * no allocation, for the per-frame callers (tank_view.js); the values are the same.
 */
export function tankPose(unit, alpha, heightAt, { length, width }, out = null) {
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 1));
  const px = unit.prevX ?? unit.x, pz = unit.prevZ ?? unit.z;
  const x = px + (unit.x - px) * a, z = pz + (unit.z - pz) * a;
  const heading = lerpAngle(unit.prevHeading ?? unit.heading, unit.heading, a);
  const turret = lerpAngle(unit.prevTurret ?? unit.turret ?? heading, unit.turret ?? heading, a);
  const fx = Math.cos(heading), fz = Math.sin(heading); // forward
  const rx = -fz, rz = fx; // across (to the tank's right in x-z with y up: +90 degrees)
  const hl = length / 2, hw = width / 2;
  const hF = heightAt(x + fx * hl, z + fz * hl), hB = heightAt(x - fx * hl, z - fz * hl);
  const hR = heightAt(x + rx * hw, z + rz * hw), hL = heightAt(x - rx * hw, z - rz * hw);
  const y = Math.max((hF + hB + hR + hL) / 4, heightAt(x, z));
  // Hull plane from its two axes: F = (fx*L, hF - hB, fz*L), R = (rx*W, hR - hL, rz*W).
  const Fx = fx * length, Fy = hF - hB, Fz = fz * length;
  const Rx = rx * width, Ry = hR - hL, Rz = rz * width;
  let nx = Fy * Rz - Fz * Ry, ny = Fz * Rx - Fx * Rz, nz = Fx * Ry - Fy * Rx;
  let l = Math.hypot(nx, ny, nz) || 1;
  if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
  if (unit.kind === 'buggy' && unit.speed) {
    // The Hare bounces: a small tilt that grows with speed, a function of where it is (so the same every frame for the same state). View only.
    const k = Math.min(1, Math.abs(unit.speed) / 12) * 0.05 * l, ph = (x * 0.9 + z * 0.7) * 1.3 + (unit.id ?? 0);
    nx += Math.sin(ph * 2.1) * k; nz += Math.cos(ph * 1.7) * k;
    l = Math.hypot(nx, ny, nz) || 1;
  }
  if (!out) return { x, y, z, heading, turret, normal: { x: nx / l, y: ny / l, z: nz / l } };
  out.x = x; out.y = y; out.z = z; out.heading = heading; out.turret = turret;
  const n = out.normal ?? (out.normal = { x: 0, y: 1, z: 0 });
  n.x = nx / l; n.y = ny / l; n.z = nz / l;
  return out;
}

/**
 * Where the wreck in tow is drawn at `alpha`: the unit's tow pose {x, z, heading, turret, lift (0..1 while hoisted, else 1)} (the sim's
 * trailer, interpolated like a tank when it carries prev*; the online page interpolates it in
 * interp.js and sets prev* equal). Null without a tow.
 */
export function towedPose(unit, alpha, out = null) {
  const w = unit.tow;
  if (!w) return null;
  const a = Math.min(1, Math.max(0, Number.isFinite(alpha) ? alpha : 1));
  const px = w.prevX ?? w.x, pz = w.prevZ ?? w.z;
  const x = px + (w.x - px) * a, z = pz + (w.z - pz) * a, heading = lerpAngle(w.prevHeading ?? w.heading, w.heading, a);
  if (!out) return { x, z, heading, turret: w.turret ?? w.heading, lift: w.lift ?? 1 };
  out.x = x; out.z = z; out.heading = heading; out.turret = w.turret ?? w.heading; out.lift = w.lift ?? 1;
  return out;
}

// A Beetle's recoil (issue #143, view only): the truck dips `depth` metres at once as the mortar fires and eases back up
// within `time` seconds (the springs taking the kick).
export const RECOIL_DIP = { depth: 0.15, time: 0.25, down: 0.04 };

/** How far (metres, >= 0) a Beetle is pushed down `age` seconds after its shot: a quick drop over RECOIL_DIP.down, easing back to 0 at RECOIL_DIP.time. */
export function recoilDip(age) {
  const { depth, time, down } = RECOIL_DIP;
  if (!(age >= 0) || age >= time) return 0;
  if (age < down) return depth * Math.sin((age / down) * Math.PI / 2);
  const k = (age - down) / (time - down);
  return depth * (1 - k) * (1 - k); // eased back: fast at first, settling at the end
}
