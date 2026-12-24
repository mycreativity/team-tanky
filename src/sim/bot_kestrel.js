// The computer and the Kestrel (issue #263; wiki Spec-2026-12-17-viper-and-kestrel-design, "The computer opponent"): hand-written rules until
// the trained model can buy it (#251). Pure JavaScript, part of bot.js's think (so as often as a think, never more), deterministic: no
// randomness of its own. A side without a Kestrel and without a seen enemy drone pays one pass over its units and nothing more.
//   - Buy: one Kestrel once it owns a Scorpion or a Heron (`howitzer`, when that kind exists); only with its wheeled extension standing, the loadout allowing it and the money over what it owes.
//   - Place: the truck drives to BACK m behind its front (its own fighting unit furthest towards the enemy's base, else the muster point),
//     never behind its own HQ, and stands there (its rack opens by itself, uav.js). It moves on only when that spot moved more than MOVE_ON m,
//     at most one order every RESEND s. It is no combat tank of bot.js (no muster slot, strike, focus or defence order).
//   - Watch: with SCOUT drones ready and no watch drone of its own in the air, at most every WATCH_EVERY s, a watch drone to what its Owl found (`look`, #403), else to the place it fought
//     last (a seen enemy within FIGHT_R m of an own unit), else WATCH_AHEAD m ahead of the truck towards the enemy's base.
//   - Defend: it orders a drone at the enemy units it sees within GUARD_R m of a truck, the nearest first, as many as each needs, with all it has (#396: the truck does not do
//     that by itself any more, for nobody).
//   - Strike: else at a seen enemy unit within strikeRange that it can destroy with the drones ready, that is worth more than those drones cost, that will still be there when
//     they arrive, and that is not under GUARDS Hares or Geckos or in the circle of a deployed Mantis it sees; the most money a drone first. A drone that missed or came back is
//     followed by another no sooner than RESTRIKE s after the last order at that target.
//   - Load (#396): a truck with an empty rack buys new drones, wherever it is, once the side has seen a fight or sees an enemy, with the money to spare; the mix saves for that
//     (kestrelSaves) while the side is not behind and nobody is near its HQ.
// (The Mule, its strike and its guard Hares went with #294.)

import { RULES, damageFactor } from './rules.js';
import { KINDS } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';
import { readyOf } from './uav.js';
import { emptyOf } from './loading.js';

export const BACK = 95; // metres behind the front (the spec: 80 to 110)
export const MOVE_ON = 30; // metres the spot must move before the truck follows
export const RESEND = 8; // seconds between two move orders of one truck
export const WATCH_EVERY = 30; // seconds between two watch drones of one side
export const WATCH_AHEAD = 100; // metres ahead of the truck a watch drone goes while it has not fought yet
export const FIGHT_R = 60; // metres from an own unit within which a seen enemy marks a fight
export const SCOUT = 2; // drones ready before one goes to watch: the last one stays for the truck
export const GUARD_R = 60; // metres from a truck within which it strikes at every seen enemy
export const GUARDS = 2; // Hares and Geckos near a target that stop most drones (tools/balance.mjs --drones)
export const RESTRIKE = 4; // seconds the drones ordered at a target count as on their way to it
export const SAVERS = 3; // units with a gun before it saves for a rack
const HOME_GAP = 10; // metres: the truck's spot is never closer to the own base than this along the axis

/** The rules' state of one bot (one per side). */
export function createKestrelBrain() {
  return { fight: null, spot: new Map(), watchAt: -Infinity, struck: new Map() }; // struck: target id -> {n, at}, the drones last ordered at it
}

/** Whether the bot of `side` buys a Kestrel now: a buy order, or null. `spare` the money it may spend. */
export function kestrelBuy(s, match, side, spare) {
  if (!KINDS.uav || spare < RULES.cost.uav || ownedCount(match, side, 'uav') >= 1) return null;
  if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap) return null; // the unit cap (15 since #297)
  const guns = ownedCount(match, side, 'artillery') + (KINDS.howitzer ? ownedCount(match, side, 'howitzer') : 0);
  if (!guns) return null;
  if (!finishedOf(match, side, 'extWheeled')) return null;
  if (!allows(match.loadouts?.[side] ?? null, 'uav')) return null;
  return { type: 'buy', kind: 'uav', why: 'kestrel' };
}

const round = (v) => Math.round(v * 100) / 100;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The Kestrels' orders this think (pushed to `orders`, at most `max` in all): `geo` the bot's frame (bot.js setup: site,
 * own, ux, uz), `mine` its live units, `fighting` its combat units, `seenNow` the enemies it sees, `used` ids with an order this think, `spare` the money it may spend,
 * `usable(match, t, p)` a drivable point near p, `look(p, r)` the radar contact nearest to p within r m, or null.
 */
export function kestrelStep(s, match, { side, geo, mine, fighting, seenNow, used, usable, orders, max, spare = 0, look = () => null }) {
  const now = match.time;
  const trucks = mine.filter((t) => t.kind === 'uav');
  for (const id of [...s.spot.keys()]) if (!trucks.some((t) => t.id === id)) s.spot.delete(id);
  if (!trucks.length) return;

  // The place it fought last.
  let best = Infinity;
  for (const e of seenNow) for (const t of mine) {
    if (t.kind === 'uav') continue;
    const d = dist(e, t);
    if (d <= FIGHT_R && d < best) { best = d; s.fight = { x: e.x, z: e.z }; }
  }

  // Place: BACK m behind the front, not behind the own base.
  const along = (p) => (p.x - geo.own.x) * geo.ux + (p.z - geo.own.z) * geo.uz;
  let front = along(geo.site);
  for (const t of fighting) front = Math.max(front, along(t));
  const k = Math.max(HOME_GAP, front - BACK);
  const want = { x: geo.own.x + geo.ux * k, z: geo.own.z + geo.uz * k };
  for (const t of trucks) {
    if (orders.length >= max || used.has(t.id)) continue;
    const m = s.spot.get(t.id) ?? { x: NaN, z: NaN, sent: -Infinity };
    s.spot.set(t.id, m);
    if (!(dist(m, want) > MOVE_ON) && dist(t, m) <= MOVE_ON) continue; // NaN: no spot yet
    if (t.path || now - m.sent < RESEND) continue;
    const q = usable(match, t, want, 14);
    if (!q) continue;
    m.x = q.x; m.z = q.z; m.sent = now;
    if (dist(t, q) <= MOVE_ON) continue; // close enough: it stays and keeps its rack open
    used.add(t.id);
    orders.push({ type: 'move', ids: [t.id], x: round(q.x), z: round(q.z), why: 'kestrel-place', kind: 'uav' });
  }

  if (orders.length >= max) return;

  // New drones for an empty rack.
  const rule = RULES.uav;
  if (s.fight || seenNow.length) for (const t of trucks) {
    const cost = emptyOf(match, t) * rule.droneCost;
    if (!cost || cost > spare || orders.length >= max) continue;
    orders.push({ type: 'load', id: t.id, why: 'kestrel-load', cost });
    spare -= cost;
  }

  // Drones, from the trucks that stand open.
  const left = new Map();
  for (const t of trucks) if (t.deploy === 2) { const n = readyOf(match, t); if (n > 0) left.set(t, n); }
  if (!left.size) return;
  const total = () => { let n = 0; for (const v of left.values()) n += v; return n; };
  for (const [id, m] of s.struck) if (now - m.at > RESTRIKE) s.struck.delete(id);
  const own = (match.drones ?? []).filter((d) => d.side === side && d.kind !== 'bomber');
  /** The drones still to order at `e`: what its health needs less those on their way or ordered a moment ago. */
  const need = (e) => {
    const each = rule.strikeDamage * damageFactor('drone', KINDS[e.kind].armour);
    if (!(each > 0) || e.mode === 'air') return 0;
    const flying = own.reduce((n, d) => n + (d.mode === 'strike' && d.target === e.id && d.phase !== 'back' ? 1 : 0), 0);
    return Math.max(0, Math.ceil(e.hp / each - 1e-6) - Math.max(flying, s.struck.get(e.id)?.n ?? 0));
  };
  const truckFor = (e) => { let best = null, d = rule.strikeRange; for (const t of left.keys()) { const k = dist(t, e); if (k <= d) { best = t; d = k; } } return best; };
  const shooters = seenNow.filter((e) => e.kind === 'buggy' || e.kind === 'laser'), mantises = seenNow.filter((e) => KINDS[e.kind].antiAir && e.deploy === 2);
  const covered = (e) => shooters.filter((g) => dist(g, e) <= RULES[g.kind].droneReach).length >= GUARDS || mantises.some((g) => dist(g, e) <= RULES.airdefence.radius);
  const send = (e, n, why) => {
    for (; n > 0 && orders.length < max; n--) {
      const t = truckFor(e);
      if (!t) return;
      orders.push({ type: 'drone', target: e.id, ids: [t.id], why });
      const m = s.struck.get(e.id);
      if (m) { m.n++; m.at = now; } else s.struck.set(e.id, { n: own.filter((d) => d.mode === 'strike' && d.target === e.id && d.phase !== 'back').length + 1, at: now });
      if (left.get(t) > 1) left.set(t, left.get(t) - 1); else left.delete(t);
    }
  };
  const nearest = (e) => Math.min(...trucks.map((t) => dist(t, e)));
  for (const e of seenNow.filter((k) => nearest(k) <= GUARD_R).sort((a, b) => nearest(a) - nearest(b) || a.id - b.id)) send(e, need(e), 'kestrel-defend');
  const raids = [];
  for (const e of seenNow) {
    if (nearest(e) <= GUARD_R) continue;
    const t = truckFor(e), n = need(e);
    if (!t || !n || n > total() || RULES.cost[e.kind] < n * rule.droneCost || covered(e)) continue;
    if (Math.abs(e.speed ?? 0) * (dist(t, e) / rule.strikeSpeed + rule.climbTime) > rule.diveReach) continue; // it will have left
    raids.push({ e, n, worth: RULES.cost[e.kind] / n });
  }
  raids.sort((a, b) => b.worth - a.worth || a.e.id - b.e.id);
  for (const { e, n } of raids) if (n <= total()) send(e, n, 'kestrel-strike');

  if (orders.length >= max || total() < SCOUT || now - s.watchAt < WATCH_EVERY || own.some((d) => d.mode === 'watch')) return;
  const [t] = left.keys(), range = rule.watchRange;
  let p = look(t, range) ?? (s.fight && dist(s.fight, t) <= range ? s.fight : null);
  p ??= { x: t.x + geo.ux * WATCH_AHEAD, z: t.z + geo.uz * WATCH_AHEAD };
  s.watchAt = now;
  orders.push({ type: 'drone', x: round(p.x), z: round(p.z), ids: [t.id], why: 'kestrel-watch' });
}

/** Whether the mix's unit buys wait, so that an empty rack can be paid (as bot_bomber.js bomberSaves): with SAVERS fighters, no fewer than the enemy shows, and `calm`: no enemy near its HQ. */
export function kestrelSaves(match, side, { fighters, foes, calm }) {
  return calm && fighters >= SAVERS && fighters >= foes && match.tanks.some((t) => t.side === side && t.kind === 'uav' && emptyOf(match, t) > 0);
}
