// The numbers on a unit's plates (Task 9, Task 10). Each side counts its units from 1
// (match.serials, never reused in a match), but a plate does not show that count: an enemy could
// read off how many units a side has built. The k-th unit of a side shows
//     ((k - 1 + plateOffset(seed, side)) % 999) + 1
// so 1..999, consecutive within a side, never 000, wrapping after 999. The offset is a hash of the
// match's seed and the side (0..998): the server and both players' pages see the same numbers
// because the number itself is what a tank carries (tank.serial, sent in the tank tuple). Pure: no
// draw from match.rng, so the sim stays as deterministic as before.

/** 0..998 for a match seed and a side: an integer hash (murmur3's finaliser). */
export function plateOffset(seed, side) {
  let h = (Math.floor(seed) ^ Math.imul(side + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h % 999;
}

/** The number the k-th unit (k >= 1) of `side` shows in a match seeded `seed`: 1..999. */
export function unitNumber(seed, side, k) {
  return ((k - 1 + plateOffset(seed, side)) % 999) + 1;
}

/** The number of the next unit of `side` (counts match.serials[side] up by one). */
export function nextSerial(match, side) {
  return unitNumber(match.seed ?? 0, side, ++match.serials[side]);
}
