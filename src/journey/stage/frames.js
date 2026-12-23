// The hangar's measures (#272, #405): where things stand in the hall, and the camera of the painting they were taken from. Pure: no DOM,
// no Three.js (tests/journey_stage.test.js).
//
// The hall was a picture first (assets/ui/journey/hangar.webp, 1584 x 672), measured for the render script (tools/blender/render/render_unit.py,
// HANGAR day): focal length 820 px, the eye 1.75 m above the floor, the hall's long axis vanishes at x 355, the horizon is at y 333.
// The model (tools/sculta/hangar, tools/blender/hangar) is built on these measures, so the screens over it kept their composition. The floor is y 0; the hall
// runs along -Z, its right wall is at +X. The scripts' (x, y, z) is (x, z, -y) here. The picture itself is only the still stand-in now.

export const PLATE = { w: 1584, h: 672 };
export const FOCAL = 820;
export const EYE = 1.75;
export const HORIZON = 333;
export const YAW = Math.atan((PLATE.w / 2 - 355) / FOCAL); // the camera looks this much to the right of the hall's axis
export const PITCH = Math.atan((HORIZON - PLATE.h / 2) / FOCAL);

/** The lift's middle on the floor (m), its half width and length, its top over the floor. `TABLE`: the place was a turntable until #405. */
export const TABLE = { x: 5.3, z: -9.6, w: 2.47, l: 5.17, top: 0.002 };
/** The biggest circle a unit may turn in, its gun included. The unit no longer turns; it keeps every unit inside the lift's length. */
export const TURN_R = 4.4;
/** Where units park, in the order they fill: the four bays back to front, then beside the door. The middle of the footprint, the nose to the lane. */
export const BAYS = [[17.6, -22.2], [17.0, -15.8], [15.4, -9.8], [13.9, -4.3], [11.6, -28.6]];
/** The middle of the flag's top edge, and the door in the back wall the daylight comes through (x from, to; height). */
export const FLAG = { x: 5.35, y: 6.2, z: -18, w: 4.2, h: 2.8 };
export const DOOR = { x0: 2, x1: 12, y0: 0, y1: 7, z: -33 };

/** A point in the hall to its place in the picture: [px, px, distance along the view]. */
export function toPlate(x, y, z) {
  const ahead = x * Math.sin(YAW) - z * Math.cos(YAW), right = x * Math.cos(YAW) + z * Math.sin(YAW), up = y - EYE;
  const c = Math.cos(PITCH), s = Math.sin(PITCH);
  const depth = ahead * c + up * s, rise = up * c - ahead * s;
  return [PLATE.w / 2 + FOCAL * right / depth, PLATE.h / 2 - FOCAL * rise / depth, depth];
}

/** How a unit stands on the lift: {turret} in degrees. The nose is always at the player; in the hub a turret looks a little aside. */
export const standing = (frame) => ({ turret: frame === 'hub' || frame === 'dim' ? -14 : 0 });

/**
 * How far back (m, along the hull) a unit has to stand so that it turns inside TURN_R: 0 when it fits round its own middle, else the
 * smallest step of 1 cm that does. `xz`: flat list of the model's points (x forward, z sideways), gun straight ahead.
 */
export function backFor(xz, r = TURN_R) {
  for (let back = 0; back < 2; back += 0.01) if (turnRadius(xz, back) <= r + 1e-6) return Math.round(back * 100) / 100;
  return 0;
}
/** The radius of the circle the points turn in round a middle `back` m in front of the model's own. */
export function turnRadius(xz, back = 0) {
  let m = 0;
  for (let i = 0; i < xz.length; i += 2) m = Math.max(m, Math.hypot(xz[i] - back, xz[i + 1]));
  return m;
}
