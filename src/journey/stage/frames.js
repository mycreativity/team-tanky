// The painted hangar's camera and what of the picture each screen shows (#272). Pure: no DOM, no Three.js (tests/journey_stage.test.js).
//
// The picture (assets/ui/journey/hangar.webp, 1584 x 672, art/hub/img/hangar-4.jpg) was measured for the render script
// (tools/blender/render/render_unit.py, HANGAR day): focal length 820 px, the eye 1.75 m above the floor, the hall's long axis
// vanishes at x 355, the horizon is at y 333. The floor is y 0; the hall runs along -Z, its right wall is at +X. The script's
// (x, y, z) is (x, z, -y) here.
//
// FRAMES: the part of the picture a screen shows, as the design's pictures were cut (art/brand-v2/render/README.md): `h` px of the
// picture over the screen's height, and where the turntable's middle stands in it (a share of the width and of the height), both at the
// design's 844 x 390. On a wider or narrower screen the height stays and the turntable keeps its share, as far as the picture goes.

export const PLATE = { w: 1584, h: 672 };
export const FOCAL = 820;
export const EYE = 1.75;
export const HORIZON = 333;
export const YAW = Math.atan((PLATE.w / 2 - 355) / FOCAL); // the camera looks this much to the right of the hall's axis
export const PITCH = Math.atan((HORIZON - PLATE.h / 2) / FOCAL);

/** The turntable's middle on the floor (m), the radius of the platform, of its steel rim, and of the ring round it. */
export const TABLE = { x: 5.3, z: -9.6, r: 4.6, rim: 4.796, hole: 4.905, ring: 5.189, top: 0.015 };
/** The biggest circle a unit may turn in, its gun included: 0.20 m stays free inside the platform. */
export const TURN_R = 4.4;
/** The bays, back to front: the middle of the footprint. Backed in, the nose to the lane. Bay 1 is behind the turntable. */
export const BAYS = [[17.6, -22.2], [17.0, -15.8], [15.4, -9.8], [13.9, -4.3]];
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

const MIDDLE = toPlate(TABLE.x, 0, TABLE.z);
const cut = (x, y, w, h) => ({ h, at: [(MIDDLE[0] - x) / w, (MIDDLE[1] - y) / h] });
const HUB = cut(PLATE.w - 2324 * PLATE.w / 2532, 0, 2324 * PLATE.w / 2532, PLATE.h);
const CLOSE = cut(611 * PLATE.w / 2532, 194 * PLATE.w / 2532, 1905 * PLATE.w / 2532, 880 * PLATE.w / 2532); // 1.22 x closer
export const FRAMES = { hub: HUB, dim: HUB, unit: CLOSE, look: CLOSE, first: CLOSE };

/** The cut [x, y, w, h] of the picture (px) for frame `name` on a screen `aspect` wide to high. Always inside the picture. */
export function frameRect(name, aspect) {
  const f = FRAMES[name] ?? HUB;
  let h = f.h, w = h * aspect;
  if (w > PLATE.w) { w = PLATE.w; h = w / aspect; }
  if (h > PLATE.h) { h = PLATE.h; w = h * aspect; }
  const inside = (v, max) => Math.min(Math.max(v, 0), max);
  return [inside(MIDDLE[0] - f.at[0] * w, PLATE.w - w), inside(MIDDLE[1] - f.at[1] * h, PLATE.h - h), w, h];
}

/**
 * How a unit stands on the turntable in a frame: {spin, turret} in degrees, as in the design's pictures. Spin 0: the nose to the
 * door's opposite, at the player; positive turns it to the right. Long guns (it does not fit its circle round its own middle: `back` > 0)
 * stand almost straight at the player.
 */
export function standing(frame, back) {
  const long = back > 0;
  if (frame === 'unit') return { spin: long ? 0 : 12, turret: 0 };
  if (frame === 'look') return { spin: long ? 12 : 28, turret: 0 };
  return long ? { spin: -10, turret: -14 } : { spin: 28, turret: -10 };
}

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
