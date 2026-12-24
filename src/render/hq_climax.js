// How an HQ goes up (issue #355): small blasts run along the building while it still stands, then one big one takes it. Plain numbers, no three.js and no imports
// (the journey's shell reads BIG_AT, ui/battle_end.js). base_view.js gives the moment (ruin_fall.js) and the beats (beatsDue) and brings the model down into its
// ruin, combat_view.js blast() draws each beat, main.js moves the camera with it and plays the sounds.
//
// A beat: when (`t` seconds from the start), where (`u` ahead, `v` to the right in the footprint's frame, `up` metres above the ground), how large (`size`: beside the
// big one, which is 1; how many metres that is, how slowly it burns and how far its dust runs stands with all other explosions in blast_sizes.js, BLAST_SIZES.hq),
// `turn` and `flip` so that no two look alike. `fire` false: sparks and pieces only. (Until #359 a mirrored picture was not drawn at all, so these two never showed
// their fire, and that is how the end of the HQ was judged and approved.)

export const BIG_AT = 1.8; // seconds from the start to the big one

const SMALL = [
  { t: 0, u: 3, v: -7, up: 1, size: 0.25, turn: 0.2 },
  { t: 0.42, u: -2, v: 5, up: 8, size: 0.22, turn: -0.3, flip: true, fire: false },
  { t: 0.8, u: 4, v: 3, up: 2, size: 0.24, turn: 0.5 },
  { t: 1.12, u: -3, v: -4, up: 5, size: 0.27, turn: -0.15, flip: true, fire: false },
  { t: 1.42, u: 3, v: 7, up: 2, size: 0.29, turn: 0.1 },
];
export const BEATS = Object.freeze([...SMALL, { t: BIG_AT, u: 0, v: 0, up: 0, size: 1, turn: 0, big: true }].map((b) => Object.freeze({ flip: false, big: false, fire: true, ...b })));

// Where the ruin burns from the big blast on, in the same frame: on top of its pile (`up`: the ruin's height there), two fires of different size, so that the ruin
// is still on fire when the smoke has gone.
export const FIRES = Object.freeze([{ u: -4, v: 5, up: 4.6, size: 1.9 }, { u: 1, v: -4, up: 3.6, size: 1.35 }].map(Object.freeze));

/** The fires of HQ `s`'s ruin at their places in the world: [{x, z, up, size}]. */
export function firesOf(s) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  return FIRES.map((f) => ({ x: s.x + f.u * c - f.v * n, z: s.z + f.u * n + f.v * c, up: f.up, size: f.size }));
}

/**
 * The beats of HQ `s` ({x, z, heading}) due after `from` seconds up to and with `to`, each at its place in the world: {t, x, z, up, size, turn, flip, big, fire, hq: {x, z, side}, fires: firesOf(s) on the big one}.
 * `built` (0..1): an HQ that was still rising goes with less, and no higher than it stood.
 */
export function beatsDue(s, from, to, built = 1, out = []) {
  const c = Math.cos(s.heading), n = Math.sin(s.heading), k = Math.min(1, Math.max(0, built));
  for (const b of BEATS) {
    if (b.t <= from || b.t > to) continue;
    out.push({ t: b.t, x: s.x + b.u * c - b.v * n, z: s.z + b.u * n + b.v * c, up: b.up * k, size: b.size * (0.5 + 0.5 * k), turn: b.turn, flip: b.flip, big: b.big, fire: b.fire, hq: { x: s.x, z: s.z, side: s.side }, fires: b.big ? firesOf(s) : null });
  }
  return out;
}

// ---- The camera

// The view glides to the HQ, no closer and no wider than `min` and `max` metres across: the fire stands 30 m high and has to fit under the top of a phone's screen,
// which shows less than half its width in height. For the same reason it looks `ahead` metres past the HQ, which then stands in the lower half.
// The halls go up after the HQ, and one that stands on the player's side of it (#400: up to 24 m) is low on the screen or below it. So the further one stands to
// that side, from `near` to `far` metres, the wider the view and the less far past the HQ it looks (glideReach): with one at `far` it is `max` wide and looks at the HQ
// itself, where the fire just fits as high as before. Halls beside the HQ or behind it change nothing.
export const GLIDE = Object.freeze({ min: 84, max: 105, seconds: 1.3, least: 0.6, ahead: 9, near: 8, far: 21 });
/** Seconds a glide takes that starts `t` seconds after the HQ began to go up (a finger was on the screen until then): there by the big blast, but never in less than `least`. */
export const glideSeconds = (t) => Math.max(GLIDE.least, Math.min(GLIDE.seconds, BIG_AT - t));
/** How far the view of HQ `hq` along `axes` (view_yaw.js viewAxes) goes, from 0 (the HQ alone) to 1 (the widest), for its `halls` [{x, z}] that go up after it. */
export function glideReach(hq, halls, axes) {
  let d = 0;
  for (const h of halls) d = Math.max(d, (hq.x - h.x) * axes.fx + (hq.z - h.z) * axes.fz); // metres to the player's side
  return Math.min(1, Math.max(0, (d - GLIDE.near) / (GLIDE.far - GLIDE.near)));
}
export const glideWidth = (width, reach = 0) => Math.min(GLIDE.max, Math.max(GLIDE.min + reach * (GLIDE.max - GLIDE.min), width));
/** The point the view glides to for an HQ at `hq`, looking along `axes`: {x, z}. The HQ then stands `right` metres to the right of the middle. */
export function glidePoint(hq, axes, right = 0, reach = 0) {
  const ahead = GLIDE.ahead * (1 - reach);
  return { x: hq.x + axes.fx * ahead - axes.rx * right, z: hq.z + axes.fz * ahead - axes.rz * right };
}
const SIDE_LEAST = 0.3; // J09's card leaves a third free on the smallest phone (667 px), half on a common one
/**
 * When a card comes that lies from `from` to `to` over the screen (shares of its width), the burning ruin moves to the middle of the wider part beside it: how far
 * to the right of the middle of the screen, as a share of the width (to the left: below 0). 0 when the card leaves no side of `SIDE_LEAST` free.
 */
export function besideCard(from, to) {
  const left = from, right = 1 - to;
  if (!(Math.max(left, right) >= SIDE_LEAST)) return 0;
  return right >= left ? (1 + to) / 2 - 0.5 : from / 2 - 0.5;
}

export const SHAKE = Object.freeze({ seconds: 0.75, big: 0.007, small: 0.0016, bomb: 0.0045 }); // how long, and how far the picture moves, as a share of its width: 6, 1.4 and (a Condor's, #375) 4 px of 844

/** How strongly a blast at `b` is felt in a view on `focus`, `width` metres across: 1 in the picture, 0 from 1.6 widths away. */
export const felt = (b, focus, width) => Math.min(1, Math.max(0, 1.6 - Math.hypot(b.x - focus.x, b.z - focus.z) / width));

/** How far a Condor's explosion (a `bombBlast` event, #375) moves the picture of a view on `focus`, `width` metres across: only one that is in the picture or at its edge. */
export const bombShake = (e, focus, width) => (Math.hypot(e.x - focus.x, e.z - focus.z) <= 0.6 * width + (e.r ?? 0) ? (e.type === 'strikeBomb' ? 0.6 : 1) * SHAKE.bomb : 0); // a Vulture's (#437) come eight in a row

/** The ground shaking the camera: short and heavy, no wobble that goes on. */
export function createShake() {
  let start = -Infinity, size = 0;
  const left = (now) => { const a = (now - start) / SHAKE.seconds; return a >= 0 && a < 1 ? size * (1 - a) ** 2 : 0; };
  return {
    /** A blast at `now` seconds moves the picture by up to `share` of its width; a weaker one does not calm a stronger one that is still on. */
    kick(now, share) { if (share > 0 && share >= left(now)) { start = now; size = share; } },
    /** Into `out` {x, y}: how far the camera stands to the right and up of its place at `now`, as shares of the view's width. False: it stands still. */
    at(now, out) {
      const k = left(now), a = now - start;
      out.x = k ? k * Math.sin(a * 57) : 0; out.y = k ? k * Math.cos(a * 71) : 0; // 9 and 11 swings a second: a phone's 30 frames still show them
      return k > 0;
    },
    stop() { size = 0; start = -Infinity; },
  };
}
