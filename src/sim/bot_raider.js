// The computer and the Fox (issue #429; wiki Spec-2026-12-23-fox-design, "The computer opponent"): hand-written rules, part of bot.js's think. They draw nothing
// from the bot's rng, and without a Fox or a seen Bison or Viper they do nothing, so such a match plays as before.
//   - Buy: with a finished wheeled extension and LINE other fighting units it keeps GROUP Foxes while it saw a Bison or a Viper in the last FORGET s; after a loss not
//     again for AGAIN s. bot_macro.js MIX 0: nothing else buys them. They were three at once and bought again at once: then both computers shot each other's
//     Bisons for so long that a match took 9.3 minutes instead of 5.0, and 55 % ended by an HQ kill instead of 81 % (400 duels).
//   - They do not go along in a strike and do not count for one (bot.js): rockets do little to a base, and an empty Fox drives away.
//   - Fight (raiderStep), in this order: empty, it drives away from the nearest enemy gun that can nearly reach it, until it is almost loaded (on easy it stands);
//     a target in its reach is attacked, first one it can hit (not inside RULES.raider.minRange); with an enemy that is too near and no such target it makes room; it keeps off Hares, Geckos and Lynxes; a target within HUNT m is attacked. Else bot.js's other rules drive it.

import { RULES } from './rules.js';
import { hasTubes } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';

export const GROUP = 2; // Foxes it keeps
export const LINE = 3; // other fighting units before it buys one
export const AGAIN = 90; // seconds after a loss before the next
export const FORGET = 90; // seconds a seen unit counts for the buying
const HUNT = 80; // metres
const KEEP_OFF = 60; // metres from a unit that beats it
const SPARE = 15; // metres outside an enemy's range that count as safe
const AWAY = 30; // metres it drives at a time
const READY = 2.5; // seconds before it is loaded that it stops running
const ROOM = 2; // metres past its minimum range from which it does not make room
const WANTED = new Set(['heavy', 'atgm']); // what it is bought against
const TARGETS = new Set(['heavy', 'atgm', 'howitzer', 'breaker', 'radar']); // what it goes for (the Owl, #390: light, slower and without a gun)
const BEATS_IT = new Set(['buggy', 'laser', 'lynx']);

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (v) => Math.round(v * 100) / 100;

/** The rules' state of one bot: `wanted` the match time until which it buys, `had` the Foxes it had at the last think, `lostAt` when one was lost. */
export const createRaiderBrain = () => ({ wanted: -Infinity, had: 0, lostAt: -Infinity });

/** What the bot saw this think, and how many Foxes it has (`own`, those being built too). */
export function raiderSaw(s, seenNow, now, own = 0) {
  if (own < s.had) s.lostAt = now;
  s.had = own;
  if (seenNow.some((e) => WANTED.has(e.kind))) s.wanted = now + FORGET;
}

/** Whether the bot of `side` buys a Fox now: a buy order, or null. `spare` the money it may spend, `others` its fighting units besides Foxes. */
export function raiderBuy(s, match, side, spare, others) {
  if (match.time > s.wanted || match.time - s.lostAt < AGAIN || others < LINE || spare < RULES.cost.raider) return null;
  if (ownedCount(match, side, 'raider') >= GROUP || liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap) return null;
  if (!finishedOf(match, side, 'extWheeled') || !allows(match.loadouts?.[side] ?? null, 'raider')) return null;
  return { type: 'buy', kind: 'raider', why: 'raider' };
}

/** The Foxes' own orders this think (`fighting`: the tanks that fight; `used`: ids with an order, those it handles are added). */
export function raiderStep(match, { geo, fighting, seenNow, used, usable, orders, max, difficulty }) {
  for (const t of fighting) {
    if (!hasTubes(t.kind) || used.has(t.id) || orders.length >= max) continue;
    const nearest = (pick) => seenNow.filter(pick).sort((a, b) => dist(a, t) - dist(b, t) || a.id - b.id)[0];
    const leave = (e, why) => {
      used.add(t.id);
      if (t.path && t.target === null) return; // on its way out
      const d = dist(e, t) || 1, dx = (t.x - e.x) / d - geo.ux * 0.5, dz = (t.z - e.z) / d - geo.uz * 0.5, l = Math.hypot(dx, dz) || 1; // away from it, and a little homewards
      const p = usable(match, t, { x: t.x + (dx / l) * AWAY, z: t.z + (dz / l) * AWAY });
      if (p) orders.push({ type: 'move', ids: [t.id], x: round(p.x), z: round(p.z), why, kind: 'raider' });
    };
    const attack = (e) => { used.add(t.id); if (t.target !== e.id) orders.push({ type: 'attack', ids: [t.id], target: e.id, why: 'raider-hunt' }); };
    if (!t.burst && t.reload > READY) {
      const gun = difficulty === 'easy' ? null : nearest((e) => RULES[e.kind].range > 0 && dist(e, t) <= RULES[e.kind].range + SPARE);
      if (gun) leave(gun, 'raider-away');
      continue;
    }
    const target = nearest((e) => TARGETS.has(e.kind) && dist(e, t) <= HUNT), foe = nearest((e) => BEATS_IT.has(e.kind) && dist(e, t) <= KEEP_OFF);
    const near = t.burst ? null : nearest((e) => dist(e, t) < RULES.raider.minRange + ROOM), other = near ? nearest((e) => TARGETS.has(e.kind) && dist(e, t) >= RULES.raider.minRange + ROOM && dist(e, t) <= RULES.raider.range) : null;
    if (other) attack(other);
    else if (near) leave(near, 'raider-room');
    else if (target && (!foe || dist(target, t) <= RULES.raider.range)) attack(target);
    else if (foe) leave(foe, 'raider-keep-off');
  }
}
