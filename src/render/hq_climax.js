// How an HQ goes up (issue #355): small blasts run along the building while it still stands, then one big one takes it. Plain numbers, no three.js; base_view.js
// starts it (ruin_fall.js gives the moment) and hands every beat to combat_view.js blast(), main.js moves the camera with it.
//
// A beat: when (`t` seconds from the start), where (`u` ahead, `v` to the right in the footprint's frame, `up` metres above the ground), `size` metres across the
// film's whole picture (blast_film.js; the fire is about half of it), `turn` and `flip` so that no two look alike.

export const BIG_AT = 1.8; // seconds from the start to the big one
export const CLIMAX_SECONDS = 7; // until the last of its smoke has gone

const SMALL = [
  { t: 0, u: 3, v: -7, up: 1, size: 13, turn: 0.2 },
  { t: 0.42, u: -2, v: 5, up: 8, size: 11.5, turn: -0.3, flip: true },
  { t: 0.8, u: 4, v: 3, up: 2, size: 12.5, turn: 0.5 },
  { t: 1.12, u: -3, v: -4, up: 5, size: 14, turn: -0.15, flip: true },
  { t: 1.42, u: 3, v: 7, up: 2, size: 15, turn: 0.1 },
];
const BIG = { t: BIG_AT, u: 0, v: 0, up: 0, size: 52, turn: 0, big: true };
export const BEATS = Object.freeze([...SMALL, BIG].map(Object.freeze));

/** The beats of HQ `s` ({x, z, heading}) due after `from` seconds up to and with `to`, each at its place in the world: {x, z, up, size, turn, flip, big, t}. */
export function beatsDue(s, from, to, out = []) {
  out.length = 0;
  const c = Math.cos(s.heading), n = Math.sin(s.heading);
  for (const b of BEATS) if (b.t > from && b.t <= to) out.push({ ...b, x: s.x + b.u * c - b.v * n, z: s.z + b.u * n + b.v * c, heading: s.heading });
  return out;
}

/** How far the ground shakes the camera `age` seconds after a blast of strength 1: metres, 0..1, short and heavy. */
export const shakeAt = (age) => (age >= 0 && age < 0.75 ? (1 - age / 0.75) ** 2 : 0);
