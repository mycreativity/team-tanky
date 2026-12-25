// When a page that runs a match itself (?sandbox) keeps stepping it, so it can stop drawing
// when nothing changes (battery on the phones) without ever freezing a running duel.
//   - A duel steps for as long as matchBusy says: its clock runs from the first frame until
//     the result, whether anyone drives or not, and then for the seconds the battle plays on (aftermath.js).
//   - A match in mode 'sandbox' steps while matchBusy says and a tank moves, with a safety
//     net: when no live tank's pose has changed for STILL_SLEEP seconds of match time it
//     sleeps even if routes remain, so a liveness bug in the rules cannot keep a phone drawing
//     at full rate. STILL_SLEEP is longer than the rules' own waits (a tank held up gives up
//     its order after 2.5 s near its destination and 8 s anywhere, drive.js).
// `still` {since} is the caller's: the match time since which no pose has changed. stillAt
// resets it (an order wakes the page), keepStepping moves it on whenever a pose changes.

import { matchBusy } from './match.js';
import { buildBusy } from './build.js';
import { aftermathBusy } from './aftermath.js';
import { hallsFalling } from './structures.js';

export const STILL_SLEEP = 10; // seconds of match time without any tank's pose changing

/** A fresh `still` record for `match` (nothing has been still yet). */
export function stillAt(match, still = { since: 0 }) {
  still.since = match.time;
  return still;
}

const changed = (t) => t.x !== t.prevX || t.z !== t.prevZ || t.heading !== t.prevHeading || t.turret !== t.prevTurret || (t.roofGun != null && t.roofGun.turret !== t.roofGun.prev); // a Bear's roof gun (#433)

/** Whether `match` is to be stepped on (see the header); updates `still.since`. */
export function keepStepping(match, still) {
  if (match.result) return aftermathBusy(match);
  if (!matchBusy(match)) return false;
  if (match.mode === 'duel' || buildBusy(match) || hallsFalling(match)) return true;
  const tanks = match.tanks;
  for (let i = 0; i < tanks.length; i++) {
    if (tanks[i].hp > 0 && changed(tanks[i])) { still.since = match.time; return true; }
  }
  if (match.time - still.since > STILL_SLEEP) return false;
  for (let i = 0; i < tanks.length; i++) {
    const t = tanks[i];
    if (t.hp > 0 && (t.path || t.speed !== 0)) return true;
  }
  return match.shells.length > 0;
}
