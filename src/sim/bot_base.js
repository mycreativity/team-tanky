// The computer's base (issue #237, simplified in #294 and #298): the rules that build and rebuild it; the unit buys and the postures are
// bot_macro.js's. Pure and deterministic, no randomness: bot.js asks once a
// think, and the micro draws never shift by what stands here. It reads what the side's player sees: its own things, and the enemies bot.js remembers.
// The HQ stands from the start (match.js placeStartHq) and is never built; buildings rise on their own once placed (structures.js orderBuild).
//
// The HQ extensions (issue #295) take the old factories' places in these rules: the wheeled one ('extWheeled') where the Workshop was, the tracked
// one ('extTracked') where the Tank Works was; their place is fixed on the HQ (structures.js extensionSpot), so `site` always finds it.
// baseRules(match, side, view) -> {order, reserve}: at most one order, and the money the unit buys must leave alone. The next building (wanted): the wheeled extension,
// the tracked one, then a gun turret for each raid it had, TURRETS_MAX at most; a Plant first whenever the next one needs power the side has not got, and
// whenever buildings stand without power (issue #298: the HQ's 2 feed both extensions, so the first Plant comes with the first turret). One that fell is wanted again at once, on
// another place (its ruin stays). New places keep clear of enemy guns seen lately.
// Saving: the price of what it cannot do without (the wheeled extension; a tracked extension or a Plant that fell) is kept back whole.
// With a loadout (issue #271, match.loadouts) it builds the wheeled extension and the tracked extension only when the loadout has a unit made there; with no unit from the
// wheeled extension (or only the scout) the tracked extension comes at once, first, and is kept back whole. For the tracked extension, the
// first Plant and the turrets it grows with the time since they are wanted, SAVE_SHARE of the income: units keep coming meanwhile. With an enemy near its base
// all of that goes to units, and while there is no place for the building nothing is kept.

import { incomeAt } from './money.js';
import { powerOf } from './power.js';
import { RULES } from './rules.js';
import { capCount, finishedOf, placeTerms } from './structures.js';
import { makesAt } from './loadout.js';
import { KINDS } from './kinds.js';

export const SAVE_SHARE = 0.75; // share of the income kept back for the next building while nothing is wrong
const TANK_WORKS_AT = 180; // seconds into the match from which it saves for the tracked extension at the latest: before that, as soon as a first gun unit is bought
const TURRETS_MAX = 2, RAID_GAP = 60; // gun turrets it builds by rule at most, one for each raid on its HQ or wheeled extension; hits closer together in seconds are one raid
const DANGER_R = 50; // metres from an enemy gun seen lately within which it places nothing
const DANGER_FOR = 8; // seconds such an enemy counts after it left sight

/** The state of the rules for one match: since when a building is wanted, which kinds it has had, whether it ever had a gun unit (a Hare only scouts). */
export const createBase = () => ({ wanted: null, since: 0, had: new Set(), armed: false, raids: 0, raidAt: -Infinity, kept: 0 });

/** Whether an enemy gun of `known` ([{kind, x, z, at}], bot.js) was seen within DANGER_R metres of `p` in the last DANGER_FOR seconds. */
export const danger = (known, p, now) => known.some((e) => RULES[e.kind].range > 0 && now - e.at <= DANGER_FOR && Math.hypot(e.x - p.x, e.z - p.z) <= DANGER_R);

/**
 * The rules above for `side` in this think. `view` {now, state (createBase), placing (a placement is on its way to be carried out), canTry (a site may be
 * looked for now), calm (no enemy near its base lately), hurtAt, siteless(kind) (the last search found no place), site(kind) -> a place order or null}.
 * Returns {order: the order or null, reserve: money to leave alone, tried: the kind a site was looked for}.
 */
export function baseRules(match, side, { now, state, placing, calm, hurtAt, canTry, siteless, site }) {
  const money = match.money[side];
  for (const s of match.structures) if (s.side === side && s.built >= 1) state.had.add(s.kind);
  if (match.tanks.some((t) => t.side === side && t.hp > 0 && RULES[t.kind].range > 0 && t.kind !== 'buggy')) state.armed = true;
  if (hurtAt > state.raidAt + RAID_GAP) { state.raids++; state.raidAt = hurtAt; }
  const kind = wanted(match, side, now, state);
  if (kind !== state.wanted) { state.wanted = kind; state.since = now; state.kept = 0; }
  const reserve = kind && !siteless(kind) ? saved(match, side, kind, state, now, calm) : 0;
  if (placing) return { order: null, reserve };
  if (kind && canTry && money >= RULES.structure[kind].cost) {
    const o = site(kind);
    return { order: o && { ...o, why: 'build' }, reserve: o ? reserve : 0, tried: kind };
  }
  return { order: null, reserve };
}

/** The kind the side builds next, or null. */
function wanted(match, side, now, state) {
  const has = (kind) => capCount(match.structures, side, kind) > 0;
  // Issue #271: with a loadout only the buildings that make one of its units; when the wheeled extension makes no fighting unit of it (only the
  // scout, or nothing), the tracked extension comes first and at once.
  const loadout = match.loadouts?.[side] ?? null, ws = makesAt(loadout, 'extWheeled'), tw = makesAt(loadout, 'extTracked');
  const power = powerOf(match.structures.filter((s) => s.side === side), { promised: true }).nets[0], short = !power || power.made - power.used < RULES.power.use; // a rising Plant counts
  const need = (kind) => (short ? 'plant' : kind); // issue #298: a Plant only when the next building needs power the side has not got
  if (tw && !has('extTracked') && !fightsAt(loadout, 'extWheeled')) return need('extTracked');
  if (ws && !has('extWheeled') && (state.armed || fightsAt(loadout, 'extWheeled'))) return need('extWheeled'); // only the scout there: once it has a fighting unit
  if (tw && !has('extTracked')) return (state.armed || now >= TANK_WORKS_AT) && finishedOf(match, side, 'extWheeled') ? need('extTracked') : null;
  if (power && power.made < power.used) return 'plant'; // buildings stand without power (a Plant fell): a new one
  const turrets = capCount(match.structures, side, 'gunTurret');
  return turrets < Math.min(TURRETS_MAX, state.raids) ? need('gunTurret') : null;
}

/** Issue #271: whether `loadout` (null: every unit) has a fighting unit made at `building` : not the scout (as `armed`). */
const fightsAt = (loadout, building) => !loadout || loadout.some((k) => KINDS[k].buyAt === building && k !== 'buggy');
/** Issue #271: the tracked extension is the only building that makes a fighting unit of the side's loadout: it cannot do without it. */
const onlyMaker = (match, side, kind) => { const l = match.loadouts?.[side] ?? null; return kind === 'extTracked' && !!l && !fightsAt(l, 'extWheeled') && makesAt(l, 'extTracked'); };

/** The money kept back for `kind`, wanted since `state.since` (see the header); `calm`: no enemy near its base lately. */
function saved(match, side, kind, state, now, calm) {
  const { cost } = placeTerms(match, side, kind);
  if (kind === 'extWheeled' || state.had.has(kind) && kind !== 'gunTurret' || onlyMaker(match, side, kind)) return cost;
  if (!calm) { state.since = Math.max(state.since, now - (state.kept / Math.max(1, incomeAt(now) * SAVE_SHARE))); return 0; } // units first; what was saved counts again after it
  return state.kept = Math.min(cost, Math.round((now - state.since) * incomeAt(now) * SAVE_SHARE));
}
