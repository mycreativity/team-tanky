// The hangar's camera (#405, #407): it goes round the unit on the lift. Pure: no DOM, no Three.js (tests/journey_stage.test.js).
//
// A view is {az, el, dist, ty, tan, at}: degrees round the unit (0: straight in front of its nose, positive to its left side, the bays'),
// degrees up, metres from the point `ty` metres over the lift's middle, the tangent of half the height of the view, and where on the
// screen (a share of its width and height) that point stands. FRAMES holds the first view of every screen; `hub`, `look` and `first` are the painted hall's
// own camera (frames.js), so what stands over them keeps its composition (J03, J05, J02b).

import { PLATE, FOCAL, EYE, TABLE, toPlate } from './frames.js';

const deg = (r) => r * 180 / Math.PI, rad = (d) => d * Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** The painted camera as a view of the unit: from (0, EYE, 0). */
const TY = 1.35;
const FLAT = Math.hypot(TABLE.x, TABLE.z);
const PAINTED = { az: deg(Math.atan2(-TABLE.x, -TABLE.z)), el: deg(Math.atan2(EYE - TY, FLAT)), dist: Math.hypot(FLAT, EYE - TY), ty: TY };
const MIDDLE = toPlate(TABLE.x, TY, TABLE.z);
/** The part of the picture [x, y, w, h] a screen of 844 x 390 showed, as a view. */
const cut = (x, y, w, h) => ({ ...PAINTED, tan: h / 2 / FOCAL, at: [(MIDDLE[0] - x) / w, (MIDDLE[1] - y) / h] });
const K = PLATE.w / 2532; // the cuts were made in the pictures of 2532 px
const HUB = cut(PLATE.w - 2324 * K, 0, 2324 * K, PLATE.h);
const CLOSE = cut(611 * K, 194 * K, 1905 * K, 880 * K);
export const PANEL = 304; // px at the right that the side panel takes (unit.css --un-beside)
export const FRAMES = {
  hub: HUB, dim: HUB, look: CLOSE, first: CLOSE,
  unit: { az: -38, el: 7, dist: 10, ty: 1.25, tan: 0.36, at: [0.32, 0.5], fit: true, beside: true },
  full: { az: -38, el: 7, dist: 10, ty: 1.25, tan: 0.4, at: [0.5, 0.53], fit: true },
};
/** What a finger may do in a frame: how far round (degrees either side of the first view; null: all the way), the highest view, the zoom. */
export const REACH = {
  hub: { round: 42, up: 16, zoom: [1, 1] }, dim: { round: 0, up: 0, zoom: [1, 1] },
  look: { round: null, up: 40, zoom: [0.55, 1.1] }, first: { round: null, up: 40, zoom: [0.55, 1.1] },
  unit: { round: null, up: 40, zoom: [0.45, 1.12] }, full: { round: null, up: 40, zoom: [0.4, 1.12] },
};
/** The room the eye has (m): inside the walls, under the crane, over the floor. The camera goes no further than this. */
export const ROOM = { x0: -5.2, x1: 20.5, z0: -20.6, z1: 6.6, y0: 0.42, y1: 6.2 };
const AIR = 1.1; // m between the eye and the unit, at the least

/** How far from the middle a unit of `size` {l: half its length, w: half its width} ends in direction `az`. */
export function edgeOf(size, az) {
  const c = Math.abs(Math.cos(rad(az))), s = Math.abs(Math.sin(rad(az)));
  return Math.min(size.l / Math.max(c, 1e-6), size.w / Math.max(s, 1e-6));
}

/** The first distance that shows a unit of this size whole in a frame that fits it. */
export const fitDist = (size) => clamp(1.9 + size.l * 1.86, 5, 10.2);

/** The first view of frame `name` on a screen `width` x `height` px with a unit of `size` (null: none yet). */
export function firstView(name, { width = 844, height = 390, size = null } = {}) {
  const f = FRAMES[name] ?? HUB;
  const v = { az: f.az, el: f.el, dist: f.fit && size ? fitDist(size) : f.dist, ty: f.fit && size ? clamp(size.h * 0.46, 0.75, 1.5) : f.ty, tan: f.tan, at: f.at.slice() };
  if (f.beside) v.at[0] = clamp((width - PANEL) / 2 / width, 0.25, 0.5);
  if (!f.fit) { // the painted views: a screen wider or narrower than the design keeps its height, the middle keeps its share
    return v;
  }
  const room = 2 * v.at[0] * width / height; // the room round the unit in screen heights: on a narrow one it stands further off
  v.dist = clamp(v.dist * Math.max(1, 1.35 / room), 5, 11);
  if (size && v.ty + v.dist * v.tan < size.h * 1.05) { // taller than the view, or its top at the very edge (the Owl with its mast up, #404): look at its middle, from so far that its top and the wheels nearest to the eye both stay in
    v.ty = size.h / 2;
    v.dist = clamp(Math.max(v.dist, v.ty / (0.9 * v.tan) + size.l * 0.8), 5, 11);
  }
  return v;
}

/**
 * The view `v` kept inside what the frame and the hall allow; a new object. `home`: the frame's first view, `size` as above. The eye
 * stays out of the unit, over the floor, under the crane and inside the walls: where a wall is near it comes closer, never through.
 */
export function keep(v, name, home, size = null) {
  const r = REACH[name] ?? REACH.hub;
  const o = { ...v, at: v.at.slice() };
  if (r.round !== null) o.az = clamp(o.az, home.az - r.round, home.az + r.round);
  o.dist = clamp(o.dist, home.dist * r.zoom[0], home.dist * r.zoom[1]);
  if (size) o.dist = Math.max(o.dist, edgeOf(size, o.az) + AIR);
  const sx = Math.sin(rad(o.az)), cz = Math.cos(rad(o.az));
  const flat = Math.min(sx > 0 ? (ROOM.x1 - TABLE.x) / sx : sx < 0 ? (ROOM.x0 - TABLE.x) / sx : Infinity, cz > 0 ? (ROOM.z1 - TABLE.z) / cz : cz < 0 ? (ROOM.z0 - TABLE.z) / cz : Infinity);
  o.dist = Math.min(o.dist, flat);
  const lo = deg(Math.asin(clamp((ROOM.y0 - o.ty) / o.dist, -1, 1))), hi = deg(Math.asin(clamp((ROOM.y1 - o.ty) / o.dist, -1, 1)));
  o.el = clamp(o.el, Math.max(lo, r.up ? -90 : home.el), Math.max(home.el, Math.min(hi, home.el + r.up)));
  return o;
}

/** The eye of a view: [x, y, z] in the hall. */
export function eyeOf(v) {
  const flat = v.dist * Math.cos(rad(v.el));
  return [TABLE.x + flat * Math.sin(rad(v.az)), v.ty + v.dist * Math.sin(rad(v.el)), TABLE.z + flat * Math.cos(rad(v.az))];
}

/** Between two views, `e` 0..1; round the short way. */
export function between(a, b, e) {
  const m = (x, y) => x + (y - x) * e;
  const turn = ((b.az - a.az + 180) % 360 + 360) % 360 - 180;
  return { az: a.az + turn * e, el: m(a.el, b.el), dist: m(a.dist, b.dist), ty: m(a.ty, b.ty), tan: m(a.tan, b.tan), at: [m(a.at[0], b.at[0]), m(a.at[1], b.at[1])] };
}

export const ROUND_PER_PX = 0.32, UP_PER_PX = 0.16; // degrees a px of the finger: across the whole screen most of a turn
/** The slow turn of the full screen: degrees a second, after this many ms without a finger. */
export const STROLL = { speed: 7, after: 2600, ease: 1400 };
