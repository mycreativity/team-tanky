// The computer and the Owl (issues #390, #403; wiki Spec-2026-12-22-radar-design, "The computer opponent"): hand-written rules, part of bot.js's think. Pure and
// deterministic: no randomness of its own, so a match without an Owl draws exactly as before.
//
// What it knows of the enemy here is what a player is told, and nothing else: the places of its own radar (match.radar[side].contacts), the place of a working enemy Owl
// once a turn (match.radar[side].foeOwl), and the enemies its side sees (`seenNow`). A contact has no id and no kind, and these rules never look one up.
//
//   - Buy (radarBuy): one, with FIGHTERS units with a gun, its wheeled extension and a loadout that allows it; after a loss not again for AGAIN s. The mix spends all it earns, so
//     it saves for it, and then for the two Vipers that go with it (bot_viper.js), while it is not behind and nobody is near its HQ (radarSaves).
//   - Place: AHEAD m in front of its own HQ and beside the road, behind the muster: from there the circle holds its own half and the middle. It is left alone there.
//   - Threatened (an enemy with a gun seen within FLEE m, or hit): it lowers its mast and drives behind its HQ, or to the other side of the road when it does not see what hit
//     it; back when it was quiet for CALM s.
//   - Vipers (normal and hard): one that is set up and loaded and has no enemy in sight within its own range fires at a contact, through the same order as a player's tap. Only at
//     one that stands: found at the same place a turn before (a missile at a place misses what drives, and the shot shows the Viper). The enemy's Owl first (its marker says where).
//     The same place not again within WAIT s: by then the beam has told whether something still stands there. Never near an own unit.
//   - Look (radarLook): where a scout and a Kestrel's watch drone go first: the nearest contact.
//   - Hunt: up to HUNTERS fast units go for an enemy Owl they see; at its marker only during a strike or when it stands away from its HQ, since the HQ's launcher guards it there.

import { RULES } from './rules.js';
import { isAmbush, isRadar } from './kinds.js';
import { hasGun } from './combat.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf } from './structures.js';
import { allows } from './loadout.js';
import { launcherBusy } from './atgm.js';
import { inReach, radarsOf } from './radar.js';
import { VIPERS } from './bot_viper.js';

export const FIGHTERS = 5; // units with a gun before it buys one
export const AGAIN = 60; // seconds after a loss before the next
export const AHEAD = 24, BESIDE = 16; // metres in front of its HQ, and beside the road
export const FLEE = 45; // metres: an enemy with a gun seen this close
export const CALM = 15; // seconds without a threat before it goes back to its place
export const STOOD = 1.5; // metres between two contacts a turn apart of a unit that stands (a contact is a whole metre)
export const WAIT = 8; // seconds before the same place is fired at again: the flight and a turn of the beam
export const SAFE = 10; // metres from such a place to the nearest own unit
export const HUNTERS = 2, HUNT_R = 150; // fast units after an enemy Owl, and from how far (as the Mantis's)
export const GUARDED = 60; // metres from the enemy's HQ within which its Owl is hunted during a strike only
export const LOOK = 55; // metres short of a contact where a scout stops: it sees further than that
const RESEND = 8, NEAR = 6, HUNT_FOR = 25; // seconds between two orders of one Owl, metres that count as there, seconds after a marker its hunters give up
const FAST = new Set(['buggy', 'light', 'lynx']);

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p) => ({ x: Math.round(p.x * 100) / 100 + 0, z: Math.round(p.z * 100) / 100 + 0 });

/** The rules' state of one bot. */
export const createRadarBrain = () => ({ heard: [], shot: [], spot: null, id: null, hp: 0, sent: -Infinity, alarm: -Infinity, away: false, had: false, lostAt: -Infinity, hunt: null });

/** What its radar told since the last think, once a think: `s.heard` [{x, z, at, stands}], the contacts of the last two turns. */
export function radarSaw(s, match, side) {
  const { turn } = RULES.radar, now = match.time;
  s.heard = s.heard.filter((c) => now - c.at <= 2 * turn);
  for (const c of match.radar?.[side]?.contacts ?? []) {
    if (s.heard.some((h) => h.x === c.x && h.z === c.z && h.at === c.at)) continue;
    s.heard.push({ x: c.x, z: c.z, at: c.at, stands: s.heard.some((h) => c.at - h.at > turn * 0.6 && c.at - h.at < turn * 1.4 && dist(h, c) <= STOOD) });
  }
  s.shot = s.shot.filter((p) => now - p.at < WAIT);
  const alive = ownedCount(match, side, 'radar') > 0;
  if (s.had && !alive) s.lostAt = now;
  s.had = alive;
}

/** The contacts that are at most a turn old, the newest of each place. */
const fresh = (s, now) => s.heard.filter((c) => now - c.at <= RULES.radar.turn);

const may = (s, match, side) => ownedCount(match, side, 'radar') < 1 && match.time - s.lostAt >= AGAIN && !!finishedOf(match, side, 'extWheeled') && allows(match.loadouts?.[side] ?? null, 'radar')
  && liveCount(match, side) + pendingCount(match, side) < RULES.unitCap;

/** Whether the bot of `side` buys an Owl now: a buy order, or null. `spare` the money it may spend, `fighters` its units with a gun, `from` how many it wants first. */
export const radarBuy = (s, match, side, spare, fighters, from = FIGHTERS) => (fighters >= from && spare >= RULES.cost.radar && may(s, match, side) ? { type: 'buy', kind: 'radar', why: 'owl' } : null);

/** Whether the bot has an Owl for Vipers to fire by; on easy they do not. */
export const servesOwl = (match, side, difficulty) => difficulty !== 'easy' && match.tanks.some((t) => t.side === side && t.hp > 0 && isRadar(t.kind));

/** Whether the mix's unit buys wait, so that the Owl or a Viper for it can be paid: only when it has no fewer fighters than the enemy shows (`foes`) and nobody is near its HQ (`calm`). */
export const radarSaves = (s, match, side, { fighters, foes, calm, from = FIGHTERS }, difficulty) => calm && fighters >= from && fighters >= foes && (may(s, match, side)
  || (servesOwl(match, side, difficulty) && ownedCount(match, side, 'atgm') < VIPERS && !!finishedOf(match, side, 'extTracked') && allows(match.loadouts?.[side] ?? null, 'atgm')));

/** The contact nearest to `p` within `r` m, or null: where its side should look. */
export function radarLook(s, match, p, r = Infinity) {
  let best = null, bd = r;
  for (const c of fresh(s, match.time)) { const d = dist(c, p); if (d <= bd) { best = c; bd = d; } }
  return best && { x: best.x, z: best.z };
}

/** The point LOOK m short of `c` as seen from `t`, or null when it stands closer already. */
export const shortOf = (t, c) => { const d = dist(t, c); return d > LOOK ? { x: c.x + (t.x - c.x) * LOOK / d, z: c.z + (t.z - c.z) * LOOK / d } : null; };

/**
 * The orders this think of the Owl, of the Vipers at contacts and of the hunters (pushed to `orders`, at most `max` in all; the units they are for go into `used`): `geo` the
 * bot's frame (bot.js setup), `mine` its live units, `fighting` those with a gun that fight, `seenNow` the enemies it sees, `foeHq` where it knows or takes the enemy's HQ to
 * be, `striking` whether its strike is on, `usable(match, t, p, within)` a drivable point near p.
 */
export function radarStep(s, match, { side, geo, mine, fighting, seenNow, foeHq, striking, used, usable, orders, max, difficulty }) {
  const now = match.time;
  const owl = mine.find((t) => isRadar(t.kind));
  if (owl) place(owl); else s.id = null;
  if (owl && difficulty !== 'easy') fire();
  hunt();

  function place(t) {
    if (s.id !== t.id) Object.assign(s, { id: t.id, hp: t.hp, spot: null, away: false, alarm: -Infinity, sent: -Infinity });
    const near = seenNow.filter((e) => hasGun(e.kind) && dist(e, t) <= FLEE).sort((a, b) => dist(a, t) - dist(b, t) || a.id - b.id)[0], hit = t.hp < s.hp;
    s.hp = t.hp;
    used.add(t.id);
    if (near || hit) s.alarm = now;
    if (orders.length >= max) return;
    const q = (p) => usable(match, t, p, 14);
    const spotAt = (sign, ahead = AHEAD) => q({ x: geo.own.x + geo.ux * ahead + geo.nx * BESIDE * sign, z: geo.own.z + geo.uz * ahead + geo.nz * BESIDE * sign });
    if ((near || hit) && !s.away) {
      const d = near && (dist(near, geo.own) || 1), sign = (t.x - geo.own.x) * geo.nx + (t.z - geo.own.z) * geo.nz >= 0 ? -1 : 1;
      const p = near ? q({ x: geo.own.x + (geo.own.x - near.x) / d * AHEAD, z: geo.own.z + (geo.own.z - near.z) / d * AHEAD }) ?? spotAt(sign, 0) : spotAt(sign, 0);
      if (p) { s.away = true; s.sent = now; go(t, p, 'owl-flee'); }
      return;
    }
    if (s.away) { if (now - s.alarm < CALM) return; s.away = false; s.sent = -Infinity; }
    s.spot ??= spotAt(1) ?? spotAt(-1) ?? spotAt(0);
    if (!s.spot || t.path || dist(t, s.spot) <= NEAR || now - s.sent < RESEND) return;
    if (s.sent > -Infinity && dist(t, s.spot) <= 2 * NEAR) return; // it was sent and stands close by: its mast stays up
    s.sent = now;
    go(t, s.spot, 'owl-place');
  }

  function go(t, p, why) { orders.push({ type: 'move', ids: [t.id], ...at(p), why, kind: 'radar' }); }

  function fire() {
    const radars = radarsOf(match, side);
    if (!radars.length) return;
    const mark = match.radar?.[side]?.foeOwl, stand = fresh(s, now).filter((c) => c.stands);
    if (!stand.length) return;
    const isOwl = (c) => (mark && now - mark.at <= RULES.radar.turn && dist(mark, c) <= STOOD ? 0 : 1);
    for (const t of mine) {
      if (!isAmbush(t.kind) || t.deploy !== 2 || t.path || t.mark || used.has(t.id) || orders.length >= max || launcherBusy(match, t)) continue;
      if (seenNow.some((e) => dist(e, t) <= RULES[t.kind].range)) continue; // it fires at those by itself
      const c = inReach(stand, [t], radars).filter((p) => !s.shot.some((k) => dist(k, p) <= STOOD) && mine.every((u) => dist(u, p) > SAFE))
        .sort((a, b) => isOwl(a) - isOwl(b) || dist(a, t) - dist(b, t) || a.x - b.x || a.z - b.z)[0];
      if (!c) continue;
      s.shot.push({ x: c.x, z: c.z, at: now });
      used.add(t.id);
      orders.push({ type: 'attackContact', ids: [t.id], x: c.x, z: c.z, why: 'owl-viper' });
    }
  }

  function hunt() {
    const e = seenNow.find((k) => isRadar(k.kind)), fast = mine.filter((t) => FAST.has(t.kind) && (t.kind === 'buggy' || fighting.includes(t)));
    const pick = (p, n) => fast.filter((t) => !used.has(t.id) && dist(t, p) <= HUNT_R).sort((a, b) => dist(a, p) - dist(b, p) || a.id - b.id).slice(0, n).map((t) => t.id);
    if (e) {
      s.hunt = null;
      const on = fast.filter((t) => t.target === e.id);
      for (const t of on) used.add(t.id);
      const ids = on.length < HUNTERS && orders.length < max ? pick(e, HUNTERS - on.length) : [];
      if (!ids.length) return;
      for (const id of ids) used.add(id);
      orders.push({ type: 'attack', ids, target: e.id, why: 'owl-hunt' });
      return;
    }
    const m = match.radar?.[side]?.foeOwl;
    if (s.hunt) {
      const on = fast.filter((t) => s.hunt.ids.includes(t.id));
      if (!on.length || !m || now - m.at > HUNT_FOR || now - s.hunt.at > HUNT_FOR || dist(m, s.hunt) > NEAR || on.every((t) => !t.path && now - s.hunt.at > 3)) s.hunt = null; // it moved, folded for long, or they are there and see nothing
      else for (const t of on) used.add(t.id);
      return;
    }
    if (!m || now - m.at > RULES.radar.turn * 1.5 || orders.length >= max || !(striking || dist(m, foeHq) > GUARDED) || now - (s.huntedAt ?? -Infinity) < HUNT_FOR) return;
    const ids = pick(m, HUNTERS), p = ids.length && usable(match, mine.find((t) => t.id === ids[0]), m, 14);
    if (!p) return;
    s.hunt = { x: m.x, z: m.z, ids, at: now }; s.huntedAt = now;
    for (const id of ids) used.add(id);
    orders.push({ type: 'move', ids, ...at(p), why: 'owl-marker', kind: 'hunt' });
  }
}
