// The computer and the Bat (issue #264; wiki Spec-2026-12-17-viper-and-kestrel-design, "The Bat", "The computer opponent"): hand-written rules
// until the trained model can buy it (#251), as bot_viper.js does for the Viper. Pure JavaScript, part of bot.js's think, deterministic: no
// randomness of its own, no wall time. It uses only what its side may know: enemy buildings its side has seen (`seen[side]`; a building does not
// move), enemy units it sees now (`seenNow`), and the rings of match.blackouts (public: both sides see every ring and its shimmer point).
//   - Buy: one Bat (BATS) at Workshop level 2 once it has seen three enemy turrets (Badger or Hornet) or an enemy Mantis, when the loadout allows
//     the Bat and the money is there over what it owes.
//   - Use: the aim is the middle of the most seen enemy turrets one circle covers. The Bat follows its own attack: when at least PUSH of its own
//     armed units (RULES.cost; the Bat itself not counted) stand within FOLLOW m of the aim, it drives to a point on the line from the aim
//     through their middle: BEHIND m behind them while they stand farther out, at reach - STAND m once they are that close, and in between at
//     most reach - 1 m (never in front of the attack, and in reach once they are). It charges when PUSH of them stand within NEAR m of the aim and the aim is in its reach. With no attack
//     near the turrets it waits at the muster point.
//   - Answer: an enemy ring (a record of match.blackouts of the other side, charging) gets the nearest ANSWER armed units of its own, once per
//     ring, on the first think that sees it: a move to the ring's shimmer point (hx, hz), what the defender is told; an attack on the Bat only
//     when its side sees that Bat now. They keep that job (no other order this think) while the ring charges.
// Cost: nothing when the side has no Bat and no enemy ring charges (jammerStep returns at once); the aim and the driving every EVERY-th think.

import { RULES } from './rules.js';
import { ownedCount } from './match.js';
import { workshopLevel } from './structures.js';
import { allows } from './loadout.js';
import { seesTank } from './vision.js';

export const BATS = 1; // the most it keeps (the design: one)
export const TURRETS = 3; // seen enemy turrets that make it buy one (or one Mantis)
export const PUSH = 400000; // worth of its own armed units near the aim before the Bat charges
export const NEAR = 60; // metres from the aim within which those units count
export const FOLLOW = 130; // metres from the aim within which its units count as an attack on the turrets the Bat follows
export const STAND = 5; // metres inside its reach the Bat stands from the aim, at the nearest
export const BEHIND = 10; // metres the Bat keeps behind the middle of its units
export const ANSWER = 2; // own units sent at an enemy ring
export const EVERY = 2; // the Bat's aim and driving every EVERY-th think
const MOVED = 8; // metres a new goal must lie from the last one before the Bat is sent again
const THERE = 6; // metres from its goal where the Bat counts as there
const TURRET = new Set(['gunTurret', 'rocketTurret']);
const ARMED = new Set(['light', 'heavy', 'buggy', 'lynx', 'breaker']); // units that answer a ring (drive and shoot straight)
const SUPPORT = new Set(['salvage', 'jammer']); // never counted as attack worth

/** The rules' state of one bot (one per side). */
export function createJammerBrain() {
  return { mantis: false, n: 0, goal: null, answered: new Map() }; // answered: ring id -> own unit ids sent
}

/** What the bot saw this think (`seenNow`): an enemy Mantis counts towards its buy. */
export function jammerSaw(s, seenNow) {
  if (s.mantis) return;
  for (const e of seenNow) if (e.kind === 'airdefence') { s.mantis = true; return; }
}

/** The enemy turrets standing that `side` has seen (finished). */
function seenTurrets(match, side) {
  const out = [];
  for (const k of match.structures) if (k.side !== side && !k.ruin && TURRET.has(k.kind) && k.built >= 1 && k.seen[side]) out.push(k);
  return out;
}

/** Whether the bot of `side` buys a Bat now: a buy order, or null. `spare` the money it may spend. Cheapest checks first. */
export function jammerBuy(s, match, side, spare) {
  if (spare < RULES.cost.jammer || workshopLevel(match, side) < 2 || !allows(match.loadouts?.[side] ?? null, 'jammer')) return null;
  if (ownedCount(match, side, 'jammer') >= BATS) return null;
  if (!s.mantis && seenTurrets(match, side).length < TURRETS) return null;
  return { type: 'buy', kind: 'jammer', why: 'bat' };
}

/** The circle's middle that covers the most of `turrets` (each turret's neighbours' middle; ties: the first), or null. */
export function aimAt(turrets, r = RULES.jammer.radius) {
  let best = null, n = 0;
  for (const k of turrets) {
    let x = 0, z = 0, m = 0;
    for (const o of turrets) if (Math.hypot(o.x - k.x, o.z - k.z) <= r) { x += o.x; z += o.z; m++; }
    const c = { x: x / m, z: z / m };
    let cover = 0;
    for (const o of turrets) if (Math.hypot(o.x - c.x, o.z - c.z) <= r) cover++;
    if (cover > n) { best = c; n = cover; }
  }
  return best;
}

const round = (v) => Math.round(v * 100) / 100 + 0;

/**
 * The Bat's and the answer's orders this think (pushed to `orders`, at most `max` in all; the answer to a new ring first, before anything of this
 * think's later steps): `side`, `geo` the bot's frame (bot.js setup), `mine` its live units, `seenNow` the enemies it sees, `used` ids with an
 * order this think, `usable(match, t, p)` a drivable point near p.
 */
export function jammerStep(s, match, { side, geo, mine, seenNow, used, usable, orders, max }) {
  const rings = match.blackouts;
  let bat = null;
  for (const t of mine) if (t.kind === 'jammer') { bat = t; break; }
  if (!bat && !(rings && rings.length) && !s.answered.size) return;
  answer(s, match, side, mine, seenNow, used, usable, orders, max);
  if (bat) useBat(s, match, side, geo, bat, mine, used, usable, orders, max);
}

function answer(s, match, side, mine, seenNow, used, usable, orders, max) {
  const live = new Set();
  for (const b of match.blackouts ?? []) {
    if (b.side === side || b.state !== 'charge') continue;
    live.add(b.id);
    const seen = seenNow.find((e) => e.id === b.bat); // the Bat itself, only when its side sees it now
    let ids = s.answered.get(b.id);
    if (!ids) {
      const p = seen ?? { x: b.hx, z: b.hz };
      const near = mine.filter((t) => ARMED.has(t.kind) && !used.has(t.id))
        .sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z) || a.id - c.id).slice(0, ANSWER);
      if (!near.length) continue;
      if (orders.length >= max && orders.at(-1)?.why !== 'bat-answer') orders.pop(); // urgent: it takes the place of the least urgent order of this think
      if (orders.length >= max) continue; // (two new rings in one think: the second waits for the next think)
      ids = near.map((t) => t.id);
      if (seen) orders.push({ type: 'attack', ids, target: seen.id, why: 'bat-answer' });
      else {
        const q = usable(match, near[0], p, 14) ?? p;
        orders.push({ type: 'move', ids, x: round(q.x), z: round(q.z), why: 'bat-answer', kind: 'answer' });
      }
      s.answered.set(b.id, ids);
    } else if (seen && orders.length < max) { // the Bat came into sight: they go for it
      const go = ids.filter((id) => !used.has(id) && mine.some((t) => t.id === id && t.target !== seen.id));
      if (go.length) orders.push({ type: 'attack', ids: go, target: seen.id, why: 'bat-answer' });
    }
    for (const id of ids) used.add(id); // their job while the ring charges
  }
  for (const id of s.answered.keys()) if (!live.has(id)) s.answered.delete(id);
}

function useBat(s, match, side, geo, bat, mine, used, usable, orders, max) {
  used.add(bat.id);
  if (bat.charging) return; // any move would cancel the charge
  if (s.n++ % EVERY) return;
  const turrets = seenTurrets(match, side);
  const aim = turrets.length ? aimAt(turrets) : null;
  let near = 0, follow = 0, mx = 0, mz = 0;
  if (aim) {
    for (const t of mine) {
      if (SUPPORT.has(t.kind) || !(RULES[t.kind]?.range > 0)) continue;
      const d = Math.hypot(t.x - aim.x, t.z - aim.z);
      if (d > FOLLOW) continue;
      const c = RULES.cost[t.kind] ?? 0;
      follow += c; mx += t.x * c; mz += t.z * c;
      if (d <= NEAR) near += c;
    }
  }
  const R = RULES.jammer;
  if (aim && near >= PUSH && !(bat.recharge > 0) && !bat.path && Math.hypot(bat.x - aim.x, bat.z - aim.z) <= R.reach - 0.5) {
    if (orders.length < max) orders.push({ type: 'blackout', ids: [bat.id], id: bat.id, x: round(aim.x), z: round(aim.z), why: 'bat-charge' });
    return;
  }
  let goal;
  if (aim && follow >= PUSH) { // behind the attack's middle, on the line from the aim through it
    const cx = mx / follow, cz = mz / follow, d = Math.hypot(cx - aim.x, cz - aim.z) || 1;
    const back = d >= R.reach - 1 ? d + BEHIND : Math.max(R.reach - STAND, Math.min(d + BEHIND, R.reach - 1)); // behind them; once they are in its reach, in its reach too
    goal = { x: aim.x + (cx - aim.x) / d * back, z: aim.z + (cz - aim.z) / d * back };
  } else goal = geo.site; // no attack on the turrets: it waits at the muster point
  if (Math.hypot(bat.x - goal.x, bat.z - goal.z) <= THERE) { s.goal = null; return; }
  if (s.goal && bat.path && Math.hypot(s.goal.x - goal.x, s.goal.z - goal.z) <= MOVED) return; // on its way there
  if (orders.length >= max) return;
  const q = usable(match, bat, goal, 14);
  if (!q) return;
  s.goal = goal;
  orders.push({ type: 'move', ids: [bat.id], x: round(q.x), z: round(q.z), why: 'bat-follow', kind: 'jammer' });
}
