// The computer's base (issue #237): the rules that build, power, mend and rebuild it. The trained model (bot_brain.js) knows the rules of before the
// base building, so what it has no action for, or never learned to save for, is decided here. Pure and deterministic, no randomness: bot.js asks once a
// think, and the micro draws never shift by what stands here. It reads what the side's player sees: its own things, and the enemies bot.js remembers.
//
// baseRules(match, side, view) -> {order, reserve}: at most one order, and the money the model and the repairs must leave alone. In this order:
//   1. No Mule left: one is bought before anything else (the HQ is the only place that makes them).
//   2. No HQ: bot.js places it, before any think; here its price is kept back.
//   3. A building nobody works on goes on, the one the side misses most first (NEED). Not while an enemy gun stands near it.
//   4. A cut cable is mended, one Mule each, the first laid first.
//   5. The next building (wanted): the Workshop, the Tank Works, a Plant once the power is used up, a repair bay (issue #242), then a gun turret for each raid it
//      had, TURRETS_MAX at most. One that fell is wanted again at once, on another place (its ruin stays). New places keep clear of enemy guns seen lately.
//      Only an upgraded Mule builds a turret: before the first one, a free Mule is sent to the repair bay for the upgrade (repair.js orderUpgradeMule), one at a time.
//   6. A second way for the power (secondRoute): once a Plant stands, a free Mule joins two buildings that stand near each other, where one cut would
//      otherwise switch something off.
// Saving: the price of what it cannot do without (a Mule, the HQ, the Workshop; a Tank Works or a Plant that fell) is kept back whole.
// With a loadout (issue #271, match.loadouts) it builds the Workshop and the Tank Works only when the loadout has a unit made there; with no unit from the
// Workshop (or only the scout) the Tank Works comes at once, first, and is kept back whole. For the Tank Works, the
// first Plant and the turrets it grows with the time since they are wanted, SAVE_SHARE of the income: units keep coming meanwhile. With an enemy near its base
// all of that goes to units, and while there is no place for the building nothing is kept.

import { incomeAt } from './money.js';
import { onJob, plannedOf, powerFor } from './jobs.js';
import { cableCost, gapOf, mendCost, powerOf } from './power.js';
import { RULES } from './rules.js';
import { baysOf } from './repair.js';
import { capCount, finishedOf, hqOf, liveStructure, placeTerms } from './structures.js';
import { makesAt } from './loadout.js';
import { KINDS } from './kinds.js';

export const SAVE_SHARE = 0.75; // share of the income kept back for the next building while nothing is wrong
const TANK_WORKS_AT = 180; // seconds into the match from which it saves for the Tank Works at the latest: before that, as soon as a first gun unit is bought
const TURRETS_MAX = 2, RAID_GAP = 60; // gun turrets it builds by rule at most, one for each raid on its HQ or Workshop; hits closer together in seconds are one raid
const DANGER_R = 50; // metres from an enemy gun seen lately within which no Mule is sent to build
const DANGER_FOR = 8; // seconds such an enemy counts after it left sight
const ROUTE_MAX = 30; // metres between two buildings a second cable may join
const JOB_RETRY = 25; // seconds before a Mule is sent again to a building or a cut that another left without finishing (it may be out of reach)
const ROUTE_RETRY = 45; // seconds before the second way is looked for again after a try
const NEED = ['hq', 'workshop', 'tankWorks', 'plant', 'repairBay']; // what to go on with first; the turrets after these

/** The state of the rules for one match: since when a building is wanted, which kinds it has had, whether it ever had a gun unit (a Hare only scouts), when the second way was last tried, and when a Mule was sent to what (id -> time). */
export const createBase = () => ({ wanted: null, since: 0, had: new Set(), armed: false, raids: 0, raidAt: -Infinity, routeAt: 0, sent: new Map(), kept: 0 });

/** The own Mules, also one in a door. */
const mulesOf = (match, side) => match.tanks.filter((t) => t.side === side && t.kind === 'salvage' && t.hp > 0);
const need = (kind) => { const i = NEED.indexOf(kind); return i < 0 ? NEED.length : i; };
const STRUCTURES_TURRET = new Set(['gunTurret', 'rocketTurret']);

/** Whether an enemy gun of `known` ([{kind, x, z, at}], bot.js) was seen within DANGER_R metres of `p` in the last DANGER_FOR seconds. */
export const danger = (known, p, now) => known.some((e) => RULES[e.kind].range > 0 && now - e.at <= DANGER_FOR && Math.hypot(e.x - p.x, e.z - p.z) <= DANGER_R);

/**
 * The rules above for `side` in this think. `view` {now, known, state (createBase), placing (a placement is on its way to be carried out), canTry (a site may be
 * looked for now), calm (no enemy near its base lately), siteless(kind) (the last search found no place), site(kind) -> a place order or null}. Returns {order: the order or null, reserve: money to leave alone, tried: the kind a site was looked for}.
 */
export function baseRules(match, side, { now, known, state, placing, calm, hurtAt, canTry, siteless, site }) {
  const mules = mulesOf(match, side), hq = hqOf(match, side), money = match.money[side];
  for (const s of match.structures) if (s.side === side && s.built >= 1) state.had.add(s.kind);
  if (!mules.length) {
    if (!finishedOf(match, side, 'hq')) return { order: null, reserve: 0 }; // it cannot build any more: it fights on with what it has
    const coming = finishedOf(match, side, 'hq').build.queue.includes('salvage') || finishedOf(match, side, 'hq').build.ready.includes('salvage');
    return { order: !coming && money >= RULES.cost.salvage ? { type: 'buy', kind: 'salvage', why: 'mule' } : null, reserve: coming ? 0 : RULES.cost.salvage };
  }
  if (match.tanks.some((t) => t.side === side && t.hp > 0 && RULES[t.kind].range > 0 && t.kind !== 'buggy')) state.armed = true;
  if (hurtAt > state.raidAt + RAID_GAP) { state.raids++; state.raidAt = hurtAt; }
  const planned = plannedOf(match, side), ordered = (kind) => planned.some((j) => j.kind === kind);
  const kind = hq || ordered('hq') ? wanted(match, side, now, ordered, state) : 'hq';
  if (kind !== state.wanted) { state.wanted = kind; state.since = now; state.kept = 0; }
  const reserve = kind && !siteless(kind) ? saved(match, side, kind, state, now, calm) : 0, out = (order) => ({ order, reserve });
  const again = (id) => now - (state.sent.get(id) ?? -Infinity) >= JOB_RETRY;
  const free = mules.some((t) => !t.jobs.length), idle = mules.some((t) => !onJob(t));
  if (idle) {
    const left = match.structures.filter((s) => s.side === side && !s.ruin && s.built < 1 && !mules.some((t) => t.jobs.some((j) => j.structure === s.id)) && again(s.id) && !danger(known, s, now))
      .sort((a, b) => need(a.kind) - need(b.kind) || a.id - b.id)[0];
    if (left) { state.sent.set(left.id, now); return out({ type: 'continue', structure: left.id, why: 'continue' }); }
  }
  if (free) {
    const cut = match.cables.filter((c) => c.side === side && c.b !== null && liveStructure(match, c.a) && liveStructure(match, c.b)).flatMap((c) => c.pieces)
      .find((p) => p.hp <= 0 && !mules.some((t) => t.jobs.some((j) => j.type === 'mend' && j.piece === p.id)) && again(p.id) && !danger(known, p, now));
    if (cut && money >= mendCost(cut)) { state.sent.set(cut.id, now); return out({ type: 'mend', piece: cut.id, why: 'mend' }); }
  }
  if (placing) return out(null);
  if (kind && STRUCTURES_TURRET.has(kind) && !mules.some((t) => t.upgraded)) { // issue #242: a turret needs an upgraded Mule first
    const cost = RULES.structure.repairBay.upgradeCost;
    if (mules.some((t) => t.repair?.upgrade) || !baysOf(match, side).some((s) => s.powered)) return { order: null, reserve: 0 }; // under way, or no bay that works
    const m = mules.filter((t) => !t.tow && !t.repair && !t.jobs.length && !(t.exit && !t.exit.arrived)).sort((a, b) => a.id - b.id)[0];
    return { order: m && money >= cost ? { type: 'upgradeMule', ids: [m.id], why: 'upgrade' } : null, reserve: cost };
  }
  if (kind && kind !== 'hq' && canTry && !ordered(kind) && money >= RULES.structure[kind].cost) {
    const o = site(kind);
    return { order: o && { ...o, why: 'build' }, reserve: o ? reserve : 0, tried: kind };
  }
  if (free && !mules.some((t) => t.jobs.some((j) => j.type === 'cable')) && now >= state.routeAt && state.had.has('plant') && !known.some((e) => hq && danger([e], hq, now))) {
    state.routeAt = now + ROUTE_RETRY;
    const way = secondRoute(match, side);
    if (way && money >= way.cost) return out({ type: 'join', a: way.a, b: way.b, why: 'route' });
  }
  return out(null);
}

/** The kind the side builds next, or null: the HQ stands, rises or is ordered. */
function wanted(match, side, now, ordered, state) {
  const has = (kind) => capCount(match.structures, side, kind) > 0 || ordered(kind);
  // Issue #271: with a loadout only the buildings that make one of its units; when the Workshop makes no fighting unit of it (only the
  // scout, or nothing), the Tank Works comes first and at once.
  const loadout = match.loadouts?.[side] ?? null, ws = makesAt(loadout, 'workshop'), tw = makesAt(loadout, 'tankWorks');
  const at = hqOf(match, side) ?? match.structures.find((k) => k.side === side && !k.ruin), plant = () => (ordered('plant') ? null : 'plant');
  const short = !!at && powerFor(match, side, 'plant', at).spare < RULES.power.use; // the repair bay may use the HQ's power: a fallen shop is rebuilt after a Plant
  if (tw && !has('tankWorks') && !fightsAt(loadout, 'workshop')) return short ? plant() : 'tankWorks';
  if (ws && !has('workshop') && (state.armed || fightsAt(loadout, 'workshop'))) return short ? plant() : 'workshop'; // only the scout there: once it has a fighting unit
  if (tw && !has('tankWorks')) return (state.armed || now >= TANK_WORKS_AT) && finishedOf(match, side, 'workshop') ? (short ? plant() : 'tankWorks') : null;
  if (short) return plant();
  if (!has('repairBay') && state.armed) return 'repairBay'; // issue #242: repairs happen only there; once it has a fighting unit (the first unit comes first)
  const turrets = capCount(match.structures, side, 'gunTurret');
  return !ordered('gunTurret') && turrets < Math.min(TURRETS_MAX, state.raids) ? 'gunTurret' : null;
}

/** Issue #271: whether `loadout` (null: every unit) has a fighting unit made at `building` from its first level: not the scout (as `armed`), not one that needs level 2. */
const fightsAt = (loadout, building) => !loadout || loadout.some((k) => KINDS[k].buyAt === building && k !== 'buggy' && (KINDS[k].needLevel ?? 1) < 2);
/** Issue #271: the Tank Works is the only building that makes a fighting unit of the side's loadout: it cannot do without it. */
const onlyMaker = (match, side, kind) => { const l = match.loadouts?.[side] ?? null; return kind === 'tankWorks' && !!l && !fightsAt(l, 'workshop') && makesAt(l, 'tankWorks'); };

/** The money kept back for `kind`, wanted since `state.since` (see the header); `calm`: no enemy near its base lately. */
function saved(match, side, kind, state, now, calm) {
  const { cost } = placeTerms(match, side, kind);
  if (kind === 'hq' || kind === 'workshop' || state.had.has(kind) && kind !== 'gunTurret' || onlyMaker(match, side, kind)) return cost;
  if (!calm) { state.since = Math.max(state.since, now - (state.kept / Math.max(1, incomeAt(now) * SAVE_SHARE))); return 0; } // units first; what was saved counts again after it
  return state.kept = Math.min(cost, Math.round((now - state.since) * incomeAt(now) * SAVE_SHARE));
}

/**
 * The second cable that pays (see the header): {a, b, cost} or null. For each cable that joins two buildings, the first laid first: without it, does a part of
 * the network miss power it has now? Then the nearest pair of buildings between the two parts, at most ROUTE_MAX metres apart, other than the pair it joins.
 */
export function secondRoute(match, side) {
  const own = match.structures.filter((s) => s.side === side && !s.ruin && s.built >= 1), cables = match.cables.filter((c) => c.side === side);
  for (const c of cables) {
    if (c.b === null || c.pieces.some((p) => p.hp <= 0)) continue;
    const { of } = powerOf(own, cables.filter((k) => k !== c)), a = of.get(c.a), b = of.get(c.b);
    if (!a || !b || a === b || (a.used <= a.made && b.used <= b.made)) continue;
    let best = null;
    for (const p of a.members) for (const q of b.members) {
      if (p.id === c.a && q.id === c.b) continue;
      const gap = gapOf(p, q);
      if (gap <= ROUTE_MAX && (!best || gap < best.gap)) best = { a: p.id, b: q.id, gap };
    }
    if (best && !cables.some((k) => (k.a === best.a && k.b === best.b) || (k.a === best.b && k.b === best.a))) return { a: best.a, b: best.b, cost: cableCost(best.gap) };
  }
  return null;
}
