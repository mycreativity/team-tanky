// The computer and the Kestrel (issue #263; wiki Spec-2026-12-17-viper-and-kestrel-design, "The computer opponent"): hand-written rules until
// the trained model can buy it (#251). Pure JavaScript, part of bot.js's think (so as often as a think, never more), deterministic: no
// randomness of its own. A side without a Kestrel and without a seen enemy drone pays one pass over its units and nothing more.
//   - Buy: one Kestrel once it owns a Scorpion or a Heron (`howitzer`, when that kind exists), or once it has seen more than two different
//     enemy Mules; only with a Workshop at level 2 (it does not upgrade for it), the loadout allowing it and the money over what it owes.
//   - Place: the truck drives to BACK m behind its front (its own fighting unit furthest towards the enemy's base, else the muster point),
//     never behind its own HQ, and stands there (its rack opens by itself, uav.js). It moves on only when that spot moved more than MOVE_ON m,
//     at most one order every RESEND s. It is no combat tank of bot.js (no muster slot, strike, focus or defence order).
//   - Watch: with a drone ready and no watch drone of its own in the air, at most every WATCH_EVERY s, a watch drone to the place it fought
//     last (a seen enemy within FIGHT_R m of an own unit), else WATCH_AHEAD m ahead of the truck towards the enemy's base.
//   - Strike: a seen enemy Mule, or a lone Beetle (no other seen enemy within LONE m), that one of its drones in the air sees (within
//     droneSight), within strikeRange of a truck with a drone ready. Not twice at one target within RESTRIKE s.
//   - A charging blackout ring (the Bat, #264; public, both sides see every ring): no drone is sent to a point in it, as drones in the air
//     cannot be called back and the pulse drops them (the spec: "pulls its drones out of the ring").
//   - Answer: once it has seen an enemy drone, one Hare beside each of its own Mules (sent again when more than GUARD_FAR m off).

import { RULES } from './rules.js';
import { KINDS } from './kinds.js';
import { ownedCount } from './match.js';
import { finishedOf, workshopLevel } from './structures.js';
import { allows } from './loadout.js';
import { readyOf } from './uav.js';
import { visibleTo } from './vision.js';

export const BACK = 95; // metres behind the front (the spec: 80 to 110)
export const MOVE_ON = 30; // metres the spot must move before the truck follows
export const RESEND = 8; // seconds between two move orders of one truck or one guard Hare
export const WATCH_EVERY = 30; // seconds between two watch drones of one side
export const WATCH_AHEAD = 100; // metres ahead of the truck a watch drone goes while it has not fought yet
export const FIGHT_R = 60; // metres from an own unit within which a seen enemy marks a fight
export const LONE = 30; // metres: a Beetle with no other seen enemy this close is alone
export const RESTRIKE = 12; // seconds before the same target is struck at again
export const GUARD_AT = 6; // metres a guard Hare stands from its Mule, on the Mule's home side
export const GUARD_FAR = 15; // metres off before a guard Hare is sent again
const HOME_GAP = 10; // metres: the truck's spot is never closer to the own base than this along the axis

/** The rules' state of one bot (one per side). */
export function createKestrelBrain() {
  return { mules: new Set(), fight: null, spot: new Map(), watchAt: -Infinity, struck: new Map(), foeDrone: false, guards: new Map() };
}

/** What the bot saw this think (`seenNow`: [{id, kind, x, z}]): the enemy Mules count towards its buy. */
export function kestrelSaw(s, seenNow) {
  for (const e of seenNow) if (e.kind === 'salvage') s.mules.add(e.id);
}

/** Whether the bot of `side` buys a Kestrel now: a buy order, or null. `spare` the money it may spend. */
export function kestrelBuy(s, match, side, spare) {
  if (!KINDS.uav || spare < RULES.cost.uav || ownedCount(match, side, 'uav') >= 1) return null;
  const guns = ownedCount(match, side, 'artillery') + (KINDS.howitzer ? ownedCount(match, side, 'howitzer') : 0);
  if (!guns && s.mules.size <= 2) return null;
  if (!finishedOf(match, side, 'workshop') || workshopLevel(match, side) < KINDS.uav.needLevel) return null;
  if (!allows(match.loadouts?.[side] ?? null, 'uav')) return null;
  return { type: 'buy', kind: 'uav', why: 'kestrel' };
}

const round = (v) => Math.round(v * 100) / 100;
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * The Kestrels' and the guard Hares' orders this think (pushed to `orders`, at most `max` in all): `geo` the bot's frame (bot.js setup: site,
 * own, ux, uz), `mine` its live units, `fighting` its combat units, `seenNow` the enemies it sees, `used` ids with an order this think,
 * `usable(match, t, p)` a drivable point near p.
 */
export function kestrelStep(s, match, { side, geo, mine, fighting, seenNow, used, usable, orders, max }) {
  const now = match.time;
  const trucks = mine.filter((t) => t.kind === 'uav');
  if (!s.foeDrone) for (const d of match.drones ?? []) if (d.side !== side && visibleTo(match, side, d.x, d.z)) { s.foeDrone = true; break; }
  if (s.foeDrone) guardMules(s, match, { geo, mine, used, usable, orders, max, now });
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

  // Drones: one order a think (the side keeps one waiting order, uav.js).
  if (orders.length >= max) return;
  const open = trucks.filter((t) => t.deploy === 2 && readyOf(match, t) > 0);
  if (!open.length) return;
  for (const [id, at] of s.struck) if (now - at > RESTRIKE) s.struck.delete(id);
  const own = (match.drones ?? []).filter((d) => d.side === side);
  const sight = RULES.uav.droneSight, reach = RULES.uav.strikeRange;
  const rings = match.blackouts?.length ? match.blackouts.filter((b) => b.state === 'charge') : null;
  const ringed = (p) => !!rings && rings.some((b) => dist(b, p) <= b.r);
  for (const e of seenNow) {
    if (e.kind !== 'salvage' && !(e.kind === 'mortar' && !seenNow.some((o) => o !== e && dist(o, e) <= LONE))) continue;
    if (s.struck.has(e.id) || own.some((d) => d.target === e.id) || !own.some((d) => dist(d, e) <= sight) || ringed(e)) continue;
    const t = open.find((u) => dist(u, e) <= reach);
    if (!t) continue;
    s.struck.set(e.id, now);
    orders.push({ type: 'drone', target: e.id, ids: [t.id], why: 'kestrel-strike' });
    return;
  }
  if (now - s.watchAt < WATCH_EVERY || own.some((d) => d.mode === 'watch')) return;
  const t = open[0], range = RULES.uav.watchRange;
  let p = s.fight && dist(s.fight, t) <= range ? s.fight : null;
  p ??= { x: t.x + geo.ux * WATCH_AHEAD, z: t.z + geo.uz * WATCH_AHEAD };
  if (ringed(p)) return; // asked again next think: the ring pulses within chargeTime
  s.watchAt = now;
  orders.push({ type: 'drone', x: round(p.x), z: round(p.z), ids: [t.id], why: 'kestrel-watch' });
}

/** One Hare beside each own Mule (the answer to enemy drones). */
function guardMules(s, match, { geo, mine, used, usable, orders, max, now }) {
  const mules = mine.filter((t) => t.kind === 'salvage');
  const hares = mine.filter((t) => t.kind === 'buggy');
  for (const [mule, g] of [...s.guards]) if (!mules.some((t) => t.id === mule) || !hares.some((t) => t.id === g.hare)) s.guards.delete(mule);
  const taken = new Set([...s.guards.values()].map((g) => g.hare));
  for (const mule of mules) {
    if (orders.length >= max) return;
    let g = s.guards.get(mule.id);
    if (!g) {
      let pick = null;
      for (const h of hares) if (!taken.has(h.id) && (!pick || dist(h, mule) < dist(pick, mule))) pick = h;
      if (!pick) return;
      g = { hare: pick.id, sent: -Infinity };
      s.guards.set(mule.id, g); taken.add(pick.id);
    }
    const h = hares.find((t) => t.id === g.hare);
    if (used.has(h.id) || orders.some((o) => o.ids?.includes(h.id))) continue;
    used.add(h.id); // a guard takes no other order of these rules
    if (dist(h, mule) <= GUARD_FAR || now - g.sent < RESEND) continue;
    const p = usable(match, h, { x: mule.x - geo.ux * GUARD_AT, z: mule.z - geo.uz * GUARD_AT }, 14);
    if (!p) continue;
    g.sent = now;
    orders.push({ type: 'move', ids: [h.id], x: round(p.x), z: round(p.z), why: 'kestrel-guard', kind: 'buggy' });
  }
}
