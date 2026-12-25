// The computer and the Gecko (issue #349; wiki Spec-2026-12-22-gecko-design, "The computer opponent"): hand-written rules, part of bot.js's think.
//   - Buy: with the tracked extension first (no finished wheeled one) it opens with OPEN Geckos (easy one fewer). Later it keeps KEEP while it has seen PREY_SEEN different
//     enemy light units (light armour with a job in the field: Hares, Beetles, Vipers), and no Geckos otherwise beyond the buying mix (RULES.botMix).
//   - Fight (laserStep): a Gecko goes for the nearest seen prey within HUNT m, takes no focus order on a tank, and leaves a Bison or a Rhino that comes
//     within KEEP_OFF m, unless prey is in its reach.
//   - Answer (laserCover): an own light unit under a seen enemy beam past HOT of its strength drives behind the nearest cover. Whether it notices is one draw of the bot's
//     rng a beam with the difficulty's `notice` (bot.js), so a match without a beam draws exactly as before.

import { RULES } from './rules.js';
import { armourOf, isBeam } from './kinds.js';
import { liveCount, ownedCount } from './match.js';
import { pendingCount } from './build.js';
import { finishedOf, sightBoxes } from './structures.js';
import { allows } from './loadout.js';
import { canSee } from './sight.js';

export const OPEN = 3, KEEP = 2, PREY_SEEN = 2;
const OPEN_FOR = 120; // seconds into the match the opening rule holds
export const HUNT = 70; // metres
export const KEEP_OFF = 62; // metres: a Bison's range and a little
export const HOT = 0.4; // beam strength from which a unit pulls back
const RETREAT = 30; // metres it backs off
const COVER_AT = [10, 18, 28]; // metres round the unit where it looks for cover
const COVER_FOR = 4; // seconds a unit that ducked is left alone
const PREY = new Set(['buggy', 'mortar', 'atgm']);
const BIG = new Set(['heavy', 'breaker', 'superheavy']);

/** The rules' state of one bot. */
export const createLaserBrain = () => ({ prey: new Set(), asked: new Map(), ducked: new Map() });

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const at = (p) => ({ x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100 });

/** Whether the bot of `side` buys a Gecko now: a buy order, or null. `spare` the money it may spend. */
export function laserBuy(s, match, side, seenNow, spare, difficulty) {
  for (const e of seenNow) if (PREY.has(e.kind)) s.prey.add(e.id);
  if (spare < RULES.cost.laser || !finishedOf(match, side, 'extTracked') || !allows(match.loadouts?.[side] ?? null, 'laser')) return null;
  if (liveCount(match, side) + pendingCount(match, side) >= RULES.unitCap || pendingCount(match, side) > 0) return null;
  const opening = match.time < OPEN_FOR && !finishedOf(match, side, 'extWheeled') && match.stats[side].boughtBy.laser < OPEN - (difficulty === 'easy' ? 1 : 0);
  if (!opening && (s.prey.size < PREY_SEEN || ownedCount(match, side, 'laser') >= KEEP)) return null;
  return { type: 'buy', kind: 'laser', why: 'laser' };
}

/** Own light units under a hot beam: move orders behind cover on `orders`; returns the ids that are ducking now (the other rules leave them alone). */
export function laserCover(s, match, { side, mine, seenNow, usable, orders, max, notice, rng }) {
  const now = match.time;
  for (const [id, until] of s.ducked) if (now >= until || !mine.some((t) => t.id === id)) s.ducked.delete(id);
  const lasers = seenNow.filter((e) => isBeam(e.kind)).map((e) => match.tanks.find((t) => t.id === e.id)).filter((t) => t?.beam);
  for (const key of [...s.asked.keys()]) if (!lasers.some((g) => `${g.id}:${g.beam.target}` === key)) s.asked.delete(key);
  for (const g of lasers) {
    const t = mine.find((k) => k.id === g.beam.target), key = `${g.id}:${g.beam.target}`;
    if (!t || t.side !== side || armourOf(t.kind) !== 'light' || g.beam.power < HOT || s.asked.has(key) || s.ducked.has(t.id) || orders.length >= max) continue;
    s.asked.set(key, true);
    if (rng() >= notice) continue;
    const p = coverFrom(match, t, g, usable);
    if (!p) continue;
    orders.push({ type: 'move', ids: [t.id], ...at(p), why: 'laser-cover', kind: 'cover' });
    s.ducked.set(t.id, now + COVER_FOR);
  }
  return new Set(s.ducked.keys());
}

/** The nearest drivable point round `t` that `g` does not see, else straight away from it out of its reach. */
function coverFrom(match, t, g, usable) {
  const boxes = sightBoxes(match), away = Math.atan2(t.z - g.z, t.x - g.x);
  for (const r of COVER_AT) for (const turn of [0, 0.7, -0.7, 1.4, -1.4, 2.1, -2.1]) {
    const p = usable(match, t, { x: t.x + Math.cos(away + turn) * r, z: t.z + Math.sin(away + turn) * r });
    if (p && !canSee(match.level, g, { ...t, x: p.x, z: p.z }, boxes)) return p;
  }
  return usable(match, t, { x: t.x + Math.cos(away) * RULES.laser.range, z: t.z + Math.sin(away) * RULES.laser.range });
}

/** The Geckos' own orders this think (`fighting`: the tanks that fight; `used`: ids with an order, those it handles are added). */
export function laserStep(match, { geo, fighting, seenNow, used, usable, orders, max }) {
  for (const t of fighting) {
    if (!isBeam(t.kind) || used.has(t.id) || orders.length >= max) continue;
    const prey = seenNow.filter((e) => PREY.has(e.kind) && dist(e, t) <= HUNT).sort((a, b) => dist(a, t) - dist(b, t) || a.id - b.id)[0];
    const big = seenNow.filter((e) => BIG.has(e.kind) && dist(e, t) <= KEEP_OFF).sort((a, b) => dist(a, t) - dist(b, t) || a.id - b.id)[0];
    if (prey && (!big || dist(prey, t) <= RULES.laser.range)) {
      used.add(t.id);
      if (t.target !== prey.id) orders.push({ type: 'attack', ids: [t.id], target: prey.id, why: 'laser-hunt' });
    } else if (big) {
      used.add(t.id);
      if (t.path && t.target === null) continue; // on its way out
      const d = dist(big, t) || 1, dx = (t.x - big.x) / d - geo.ux * 0.5, dz = (t.z - big.z) / d - geo.uz * 0.5, l = Math.hypot(dx, dz) || 1; // away from it, and a little homewards
      const p = usable(match, t, { x: t.x + dx / l * RETREAT, z: t.z + dz / l * RETREAT });
      if (p) orders.push({ type: 'move', ids: [t.id], ...at(p), why: 'laser-keep-off', kind: 'laser' });
    }
  }
}
