// The computer and the Armadillo (issue #431; wiki Spec-2026-12-23-armadillo-design, "The computer opponent"): hand-written rules, part of bot.js's think. They draw
// nothing from the bot's rng, and without an Armadillo on either side, or a loadout with one, they do nothing, so such a match plays as before.
//   - Buy: with a finished tracked extension and LINE other fighting units it keeps GROUP Armadillos while it saw more units they stop (Hares, Geckos, Jackals, Foxes)
//     than units that break them (Beetles, Herons, Bisons, Scorpions) in the last FORGET s, and does not clearly outnumber the enemy; after a loss not again for AGAIN s. bot_macro.js MIX 0: nothing else buys them.
//   - Place: each drives to its spot AHEAD metres in front of the muster on the enemy's way, SPREAD to either side of it, and stays there: it digs itself in and fires by
//     itself (dig.js). It is no combat tank of bot.js: no muster, no strike, no focus, no defence order.
//   - Answer: ROW enemy ones it knows dug in make it buy what hits from above, once KEEP of those are there no more; its Beetles and Heron shell a dug-in one as they do a
//     turret (bot.js beetleStep, dugIn below), and its other units fire at whatever else is in range first.

import { RULES } from './rules.js';
import { digs } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';

export const GROUP = 2; // Armadillos it keeps
export const LINE = 3; // other fighting units before it buys one
export const AGAIN = 75; // seconds after a loss before the next
export const AHEAD_BY = 1; // with more fighting units than the enemy's it knows of plus this, it attacks and buys none
export const FORGET = 60; // seconds a seen unit counts for the buying
export const AHEAD = 42, SPREAD = 11; // metres in front of the muster, and to either side. Measured over whole matches (wiki, "The computer opponent"): next to the muster two in three go to the clock, at 55 m the side that has them loses more
export const ROW = 2, KEEP = 1; // enemy ones dug in before it buys an answer; Beetles and Herons it wants then (with two its attack came too late)
const NEAR = 6; // metres from its spot where one counts as there
const RESEND = 8, TRIES = 3; // seconds between two orders to a spot, and how many at most: each one brings it out of the ground
const STOPS = new Set(['buggy', 'laser', 'light', 'raider']), BREAKS = new Set(['mortar', 'howitzer', 'heavy', 'artillery']);

const round = (v) => Math.round(v * 100) / 100;

/** The rules' state of one bot: `seen` enemy id -> {kind, at}, `had` the Armadillos it had at the last think, `lostAt` when one was lost, `spots` unit id -> its place. */
export const createPicketBrain = () => ({ seen: new Map(), had: 0, lostAt: -Infinity, spots: new Map() });

/** What the bot saw this think, and how many Armadillos it has (`own`, those being built too). */
export function picketSaw(s, seenNow, now, own = 0) {
  if (own < s.had) s.lostAt = now;
  s.had = own;
  for (const e of seenNow) if (STOPS.has(e.kind) || BREAKS.has(e.kind)) s.seen.set(e.id, { kind: e.kind, at: now });
  for (const [id, e] of s.seen) if (now - e.at > FORGET) s.seen.delete(id);
}

/** The enemy units of `known` that are dug in, as bot.js remembers them. */
export const dugIn = (known) => known.filter((e) => e.dug);

/** Whether the bot of `side` buys an Armadillo, or what beats a row of them: a buy order, or null. `spare` the money it may spend, `others` its fighting units, `known` the enemies it remembers. */
export function picketBuy(s, match, side, spare, others, known) {
  if (liveCount(match, side) + pendingCount(match, side) + 1 >= RULES.unitCap) return null; // the last place stays free: the Mantis (bot.js aaStep) may take it in the same think
  const may = (kind, at) => spare >= RULES.cost[kind] && finishedOf(match, side, at) && allows(match.loadouts?.[side] ?? null, kind);
  if (dugIn(known).length >= ROW && pendingCount(match, side) === 0 && ownedCount(match, side, 'mortar') + ownedCount(match, side, 'howitzer') < KEEP) {
    if (may('mortar', 'extWheeled')) return { type: 'buy', kind: 'mortar', why: 'dug-in' };
    if (may('howitzer', 'extTracked') && ownedCount(match, side, 'howitzer') < 1) return { type: 'buy', kind: 'howitzer', why: 'dug-in' };
  }
  const guns = known.filter((e) => !e.dug && RULES[e.kind]?.damage > 0).length;
  if (others < LINE || others > guns + AHEAD_BY || match.time - s.lostAt < AGAIN || ownedCount(match, side, 'picket') >= GROUP || !may('picket', 'extTracked')) return null;
  let good = 0, bad = 0;
  for (const e of s.seen.values()) if (STOPS.has(e.kind)) good++; else bad++;
  return good >= 2 && good > bad ? { type: 'buy', kind: 'picket', why: 'picket' } : null;
}

/** The Armadillos' orders this think: to their spots, and no other (`used` gets their ids). `geo`, `usable`, `orders`, `max` as in bot_viper.js. */
export function picketStep(s, match, { geo, mine, used, usable, orders, max }) {
  const own = mine.filter((t) => digs(t.kind)).sort((a, b) => a.id - b.id);
  for (const id of [...s.spots.keys()]) if (!own.some((t) => t.id === id)) s.spots.delete(id);
  for (const t of own) {
    if (used.has(t.id) || orders.length >= max) continue;
    let spot = s.spots.get(t.id);
    if (!spot) {
      const taken = new Set([...s.spots.values()].map((q) => q.k));
      let k = 0;
      while (taken.has(k)) k++; // the free place: a new one takes that of a dead one
      const off = SPREAD * (1 + 2 * Math.floor(k / 2)) * (k % 2 ? -1 : 1);
      const { site, ux, uz, nx, nz } = geo;
      const p = usable(match, t, { x: site.x + ux * AHEAD + nx * off, z: site.z + uz * AHEAD + nz * off }) ?? usable(match, t, { x: site.x + ux * AHEAD, z: site.z + uz * AHEAD });
      if (!p) continue;
      s.spots.set(t.id, spot = { x: p.x, z: p.z, k, sent: -Infinity, tries: 0 });
    }
    used.add(t.id);
    if (spot.tries < TRIES && match.time - spot.sent >= RESEND && Math.hypot(t.x - spot.x, t.z - spot.z) > NEAR && !t.path) {
      spot.sent = match.time; spot.tries++;
      orders.push({ type: 'move', ids: [t.id], x: round(spot.x), z: round(spot.z), why: 'picket-place', kind: 'picket' });
    }
  }
}
