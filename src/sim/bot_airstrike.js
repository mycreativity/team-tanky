// The computer and the Vulture (issue #437; wiki Spec-2026-12-23-vulture-design, "The computer opponent"): hand-written rules, part of bot.js's think. Pure and
// deterministic: no randomness of its own. It goes by what its side has seen; of an enemy aircraft it reads only where that is and which way it flies.
//   - Send (strikeStep): only with a Vulture in its loadout. When UNITS enemies that stayed within STAYS m for STILL s in sight (strikeSaw: a fight shifts a little, a strip is 24 m wide), or TURRETS turrets it has seen,
//     lie in one strip, along the line through two of them that catches the most (by price). Never with an own unit within SAFE m, never at the HQ. On normal and hard not where a
//     Mantis it has seen has it in reach for longer than UNDER s before half its bombs are gone.
//   - It pays from what is left after its cheapest unit; with ESCORT fighting units and AHEAD more than the enemy shows it saves for one that is loaded within SOON s (strikeSaves), once it has seen such a target.
//     Measured (tools/airstrike_trials.mjs): saving while level with the enemy costs it the match (about 30 % won in place of 50), so in an even match it seldom sends one.
//   - Against one (strikeDodge): once the aircraft has flown straight for REACT s its units ahead in its line drive out sideways; a deployed Mantis stays and shoots.

import { RULES } from './rules.js';
import { KINDS } from './kinds.js';
import { strikeWait, stripLength, stripOf } from './airstrike.js';
import { maySeePlace } from './bomber.js';
import { AHEAD, ESCORT, SAVE_FROM, STILL } from './bot_bomber.js';
import { hqGap } from './hq.js';

export const UNITS = 3, TURRETS = 2; // in one strip worth a flight
export const SAFE = 12; // metres from the strip to the nearest own unit
export const REACT = { easy: 2.5, normal: 1.5, hard: 0.5 }; // seconds of straight flight before its units move
const WIDE = 9; // metres beside the strip's middle line that still count as in it
const UNDER = 1.5; // seconds in a Mantis's reach it accepts
const HOLD = 180000; // with this much saved it goes on, also when the enemy comes
const STAYS = 5; // metres a unit may shift and still count as staying
const SOON = 30; // seconds before it is loaded that it begins to save
const CLEAR = 7; // metres past the blast a unit drives

const round = (v) => Math.round(v * 100) / 100;
const isTurret = (b) => b.kind === 'gunTurret' || b.kind === 'rocketTurret';
/** Metres of (x, z) along the line from `s` in its heading, and beside it. */
const inLine = (s, p) => { const c = Math.cos(s.heading), n = Math.sin(s.heading), dx = p.x - s.x, dz = p.z - s.z; return { a: dx * c + dz * n, b: -dx * n + dz * c }; };

/** The rules' state of one bot. */
export const createStrikeBrain = () => ({ wanted: false, still: new Map(), seen: new Map(), dodged: new Map() });

/** Whether `side` has a Vulture to send: only with one in its loadout (never without a loadout: the bot's old matches stay as they were). */
const has = (match, side) => !!match.loadouts?.[side]?.includes('airstrike');
/** What it keeps for its next unit: its cheapest one. */
const nextUnit = (match, side) => Math.min(...match.loadouts[side].filter((k) => KINDS[k]).map((k) => RULES.cost[k]), RULES.cost.light);

/** What the rules remember of the enemies in sight (`seenNow`), once a think. */
export function strikeSaw(s, seenNow, now) {
  const seen = new Set(seenNow.map((e) => e.id));
  for (const id of [...s.still.keys()]) if (!seen.has(id)) s.still.delete(id);
  for (const e of seenNow) {
    const m = s.still.get(e.id);
    if (!m || Math.hypot(m.x0 - e.x, m.z0 - e.z) > STAYS) s.still.set(e.id, { id: e.id, x: e.x, z: e.z, x0: e.x, z0: e.z, since: now });
    else { m.x = e.x; m.z = e.z; } // where it stands now
  }
}

/** The best strip of `side` now, {x, z, heading}, or null. `still` strikeSaw's map, `known` the enemies as last seen. */
export function bestStrike(match, side, still, known, difficulty) {
  const rule = RULES.airstrike, now = match.time, half = stripLength() / 2;
  const units = [...still.values()].filter((e) => now - e.since >= STILL).map((e) => ({ ...e, worth: RULES.cost[match.tanks.find((t) => t.id === e.id)?.kind] ?? 0 }));
  const turrets = match.structures.filter((b) => b.side !== side && b.seen?.[side] && !b.ruin && !b.replaced && isTurret(b)).map((b) => ({ id: b.id, x: b.x, z: b.z, worth: RULES.structure[b.kind].cost, turret: true }));
  if (units.length < UNITS && turrets.length < TURRETS) return null;
  const all = [...units, ...turrets], hqs = match.structures.filter((b) => b.kind === 'hq' && b.side !== side), own = match.tanks.filter((t) => t.side === side && t.hp > 0);
  const guards = difficulty === 'easy' ? [] : known.filter((e) => KINDS[e.kind]?.antiAir);
  let best = null, score = 0;
  for (const p of all) for (const q of all) {
    if (p === q || Math.hypot(p.x - q.x, p.z - q.z) > half * 2) continue;
    const heading = Math.atan2(q.z - p.z, q.x - p.x), mx = (p.x + q.x) / 2, mz = (p.z + q.z) / 2;
    const s = stripOf(match.level, mx - Math.cos(heading) * half, mz - Math.sin(heading) * half, heading);
    let n = 0, t = 0, worth = 0;
    for (const e of all) { const { a, b } = inLine(s, e); if (a >= 0 && a <= s.length && Math.abs(b) <= WIDE) { if (e.turret) t++; else n++; worth += e.worth; } }
    if ((n < UNITS && t < TURRETS) || worth <= score) continue;
    if (own.some((u) => { const { a, b } = inLine(s, u); return Math.hypot(Math.max(0, -a, a - s.length), Math.max(0, Math.abs(b) - rule.blastRadius)) < SAFE; })) continue;
    if (hqs.some((h) => s.bombs.some((k) => hqGap(h, k.x, k.z) < rule.blastRadius)) || !maySeePlace(match, side, s.middle.x, s.middle.z)) continue;
    if (guards.some((g) => underOf(s, g) > UNDER)) continue;
    best = s; score = worth;
  }
  return best && { x: best.x, z: best.z, heading: best.heading };
}

/** Seconds the straight course of strip `s`, up to half its bombs, lies in the reach of Mantis `g`. */
function underOf(s, g) {
  const rule = RULES.airstrike, { a, b } = inLine(s, g), r = RULES[g.kind].radius;
  if (Math.abs(b) >= r) return 0;
  const w = Math.sqrt(r * r - b * b), from = rule.blastRadius - rule.straightTime * rule.speed;
  return Math.max(0, Math.min(s.length / 2, a + w) - Math.max(from, a - w)) / rule.speed;
}

/** Its flight this think, on `orders`; returns what it costs. `spare` the money it may spend. */
export function strikeStep(s, match, { side, known, orders, max, spare, difficulty }) {
  if (!has(match, side) || strikeWait(match, side) > SOON) return 0;
  const at = bestStrike(match, side, s.still, known, difficulty);
  if (!at) return 0;
  s.wanted = true;
  if (strikeWait(match, side) > 0 || orders.length >= max || spare < RULES.airstrike.cost + nextUnit(match, side)) return 0;
  orders.push({ type: 'strike', x: round(at.x), z: round(at.z), heading: Math.round(at.heading * 1e4) / 1e4, why: 'vulture' });
  return RULES.airstrike.cost;
}

/** Whether the mix's unit buys wait so that a flight can be paid (as bot_bomber.js bomberSaves). */
export const strikeSaves = (s, match, side, { fighters, foes, calm }) => has(match, side) && s.wanted && strikeWait(match, side) <= SOON && fighters >= ESCORT && fighters >= foes + AHEAD && match.money[side] >= (calm ? SAVE_FROM : HOLD);

/** Own units out of the line of an enemy aircraft: move orders on `orders`; returns the ids that are on their way out, which the other rules leave alone. */
export function strikeDodge(s, match, { side, mine, usable, orders, max, difficulty }) {
  const now = match.time, rule = RULES.airstrike, foes = (match.flights ?? []).filter((f) => f.side !== side && f.phase === 'fly');
  for (const [id, until] of s.dodged) if (now >= until) s.dodged.delete(id);
  for (const id of [...s.seen.keys()]) if (!foes.some((f) => f.id === id)) s.seen.delete(id);
  for (const f of foes) {
    const m = s.seen.get(f.id);
    if (!m || Math.abs(Math.atan2(Math.sin(f.heading - m.heading), Math.cos(f.heading - m.heading))) > 1e-3) { s.seen.set(f.id, { heading: f.heading, since: now }); continue; }
    if (now - m.since < REACT[difficulty] - 1e-6) continue;
    const far = rule.straightTime * rule.speed + stripLength(), c = Math.cos(f.heading), n = Math.sin(f.heading);
    const there = mine.filter((t) => !s.dodged.has(t.id) && !(t.deploy === 2 && KINDS[t.kind].antiAir)).map((t) => ({ t, ...inLine(f, t), need: rule.blastRadius + (RULES[t.kind].bodyRadius ?? 3) }))
      .filter(({ a, b, need }) => a >= 0 && a <= far && Math.abs(b) < need + 2).sort((p, q) => p.a - q.a); // the nearest to the aircraft first
    for (const { t, a, b, need } of there) { // each its own way out: a group sent to one point stands in its own way
      if (orders.length >= max) break;
      const to = (sign) => usable(match, t, { x: f.x + c * a - n * (need + CLEAR) * sign, z: f.z + n * a + c * (need + CLEAR) * sign }, 14), sign = b >= 0 ? 1 : -1;
      const p = to(sign) ?? to(-sign);
      if (!p) continue;
      orders.push({ type: 'move', ids: [t.id], x: round(p.x), z: round(p.z), why: 'vulture-dodge', kind: 'dodge' });
      s.dodged.set(t.id, now + a / rule.speed + 1);
    }
  }
  return new Set(s.dodged.keys());
}
