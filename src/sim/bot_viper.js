// The computer and the Viper (issue #262; wiki Spec-2026-12-17-viper-and-kestrel-design, "The computer opponent"): hand-written rules until the
// trained model can buy it (#251). Pure JavaScript, part of bot.js's think, deterministic: no randomness of its own.
//   - Buy: two Vipers once it has seen two different enemy Bisons (or one Rhino, `breaker`, when that kind exists), when its tracked extension is finished,
//     the loadout allows the Viper and the money is there over what it owes.
//   - With an Owl of its own (#403, `owl`; not on easy) it buys two as well, because they are what fires at the Owl's contacts (bot_radar.js), and these stand beside its muster, WITH_OWL m
//     ahead of it and WIDE m off the axis: from there radarRange reaches over the enemy's muster, and its own units stand before them.
//   - Place: each Viper drives to its ambush spot (sent again RESEND s after an order if it stands short of it, at most TRIES orders), AMBUSH metres ahead of the muster point towards the enemy's base (the way the enemy comes),
//     SPREAD metres to either side of that axis, and is then left alone: it sets up by itself and fires by itself (atgm.js). It is no combat tank
//     of bot.js (no muster slot, strike, focus or defence order). An ordered attack of its own only on a seen Bison or Rhino in its range.
//   - Answer: an enemy Viper it sees (a shot reveals one for RULES.atgm.revealTime s) gets an attack order from its Hares within HUNT m.

import { RULES } from './rules.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';

export const VIPERS = 2; // the most it keeps
export const AMBUSH = [50, 65]; // metres ahead of the muster point, the first and the second Viper
export const SPREAD = 9; // metres off the axis, either side
export const WITH_OWL = [0, 6], WIDE = 22; // the same with an Owl of its own
export const HUNT = 120; // metres from an enemy Viper within which a Hare goes for it
const NEAR = 6; // metres from its spot where a Viper counts as there
export const RESEND = 8; // seconds after an order before a Viper that stands short of its spot (no route) is sent again
export const TRIES = 3; // orders to one spot at most: one it cannot reach is not tried for ever (each re-send folds it)

/** The rules' state of one bot (one per side). */
export function createViperBrain() {
  return { heavies: new Set(), rhino: false, spots: new Map() };
}

/** What the bot saw this think (`seenNow`: [{id, kind, x, z}]): the enemy Bisons and Rhinos count towards its buy. */
export function viperSaw(s, seenNow) {
  for (const e of seenNow) {
    if (e.kind === 'heavy') s.heavies.add(e.id);
    if (e.kind === 'breaker' || e.kind === 'superheavy') s.rhino = true; // a Bear too (#433)
  }
}

/** Whether the bot of `side` buys a Viper now: a buy order, or null. `spare` the money it may spend, `owl` whether it has an Owl to serve. */
export function viperBuy(s, match, side, spare, owl = false) {
  if (s.heavies.size < 2 && !s.rhino && !owl) return null;
  if (ownedCount(match, side, 'atgm') >= VIPERS || spare < RULES.cost.atgm) return null;
  if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap) return null; // the unit cap (15 since #297)
  if (!finishedOf(match, side, 'extTracked') || !allows(match.loadouts?.[side] ?? null, 'atgm')) return null;
  return { type: 'buy', kind: 'atgm', why: 'viper' };
}

/**
 * The Vipers' and the Hares' orders this think (pushed to `orders`, at most `max` in all): `geo` the bot's frame (bot.js setup: site, ux, uz,
 * nx, nz), `mine` its live units, `seenNow` the enemies it sees, `used` ids with an order this think, `usable(match, t, p)` a drivable point near p.
 */
export function viperStep(s, match, { geo, mine, seenNow, used, usable, orders, max, owl = false }) {
  const vipers = mine.filter((t) => t.kind === 'atgm').sort((a, b) => a.id - b.id);
  for (const id of [...s.spots.keys()]) if (!vipers.some((t) => t.id === id)) s.spots.delete(id);
  vipers.forEach((t, i) => {
    if (orders.length >= max || used.has(t.id)) return;
    let spot = s.spots.get(t.id);
    if (!spot) {
      const taken = new Set([...s.spots.values()].map((q) => q.k));
      const k = [...Array(VIPERS).keys()].find((n) => !taken.has(n)) ?? 0; // the free spot: a new Viper takes the place of a dead one
      const ahead = (owl ? WITH_OWL : AMBUSH)[k], wide = owl ? WIDE : SPREAD, side = k === 0 ? 1 : -1;
      const p = { x: geo.site.x + geo.ux * ahead + geo.nx * wide * side, z: geo.site.z + geo.uz * ahead + geo.nz * wide * side };
      spot = usable(match, t, p) ?? usable(match, t, { x: geo.site.x + geo.ux * ahead, z: geo.site.z + geo.uz * ahead });
      if (!spot) return;
      spot.sent = -Infinity; spot.tries = 0; spot.k = k; // sent: match time of its last order
      s.spots.set(t.id, spot);
    }
    used.add(t.id);
    if (spot.tries < TRIES && match.time - spot.sent >= RESEND && Math.hypot(t.x - spot.x, t.z - spot.z) > NEAR && !t.path) { // first order, or it stopped short
      spot.sent = match.time; spot.tries++;
      orders.push({ type: 'move', ids: [t.id], x: Math.round(spot.x * 100) / 100, z: Math.round(spot.z * 100) / 100, why: 'viper-ambush', kind: 'atgm' });
    }
  });
  // The answer to an enemy Viper: the Hares go for it.
  const foe = seenNow.find((e) => e.kind === 'atgm');
  if (!foe) return;
  const hares = mine.filter((t) => t.kind === 'buggy' && !used.has(t.id) && t.target !== foe.id && Math.hypot(t.x - foe.x, t.z - foe.z) <= HUNT).map((t) => t.id);
  if (hares.length && orders.length < max) {
    orders.push({ type: 'attack', ids: hares, target: foe.id, why: 'viper-hunt' });
    for (const id of hares) used.add(id);
  }
}
