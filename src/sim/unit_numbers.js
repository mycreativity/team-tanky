// The tactical numbers on a unit's plates (Task 9, Task 10; issue #111: two digits, large on the roof and the
// sides). Each side counts its units from 1 (match.serials, never reused in a match), but a plate does not show
// that count: an enemy could read off how many units a side has built. The k-th unit of a side shows
//     ((k - 1 + plateOffset(seed, side)) % 90) + 10
// so 10..99, consecutive within a side, wrapping from 99 to 10. The offset is a hash of the match's seed and
// the side (0..89): the server and both players' pages see the same numbers because the number itself is what
// a tank carries (tank.serial, sent in the tank tuple). Pure: no draw from match.rng, so the sim stays as
// deterministic as before.
// The wrap: a side has at most RULES.unitCap (20) live and queued units, so two live units share a number only
// when one of them outlived 89 units of its side built after it; the number is for the eye (plates, the
// selection line), nothing keys on it.

export const FIRST = 10;
export const COUNT = 90;

/** 0..89 for a match seed and a side: an integer hash (murmur3's finaliser). */
export function plateOffset(seed, side) {
  let h = (Math.floor(seed) ^ Math.imul(side + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h % COUNT;
}

/** The number the k-th unit (k >= 1) of `side` shows in a match seeded `seed`: 10..99. */
export function unitNumber(seed, side, k) {
  return ((k - 1 + plateOffset(seed, side)) % COUNT) + FIRST;
}

/** The number of the next unit of `side` (counts match.serials[side] up by one). */
export function nextSerial(match, side) {
  return unitNumber(match.seed ?? 0, side, ++match.serials[side]);
}

/** The number a unit with `serial` shows (10..99; an older 1..999 serial wrapped into it), or 0 for none. */
export function shownNumber(serial) {
  return serial >= 1 ? (((Math.floor(serial) - FIRST) % COUNT) + COUNT) % COUNT + FIRST : 0;
}
