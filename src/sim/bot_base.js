// The computer's base (issue #237, simplified in #294 and #298): the rules that build and rebuild it; the unit buys and the postures are
// bot_macro.js's. Pure and deterministic, no randomness: bot.js asks once a
// think, and the micro draws never shift by what stands here. It reads what the side's player sees: its own things, and the enemies bot.js remembers.
// The HQ stands from the start (match.js placeStartHq) and is never built; buildings rise on their own once placed (structures.js orderBuild).
//
// The HQ extensions (issue #295) take the old factories' places in these rules: the wheeled one ('extWheeled') where the Workshop was, the tracked
// one ('extTracked') where the Tank Works was; it builds them against its HQ and keeps both places there free (bot_build.js), so `site` always finds them.
// baseRules(match, side, view) -> {order, reserve}: at most one order, and the money the unit buys must leave alone. The next building (wanted): the wheeled extension,
// the tracked one, then a gun turret for each raid it had, TURRETS_MAX at most; a Plant first whenever the next one needs power the side has not got, and
// whenever buildings stand without power (issue #298: the HQ's 2 feed both extensions, so the first Plant comes with the first turret). A Plant or a turret that fell is wanted
// again at once, on another place (its ruin stays); an extension stands as long as its HQ does (issue #385). New places keep clear of enemy guns seen lately.
// Saving: the price of what it cannot do without (the wheeled extension; a Plant that fell) is kept back whole.
// With a loadout (issue #271, match.loadouts) it builds only the extensions that make a unit of it: first, at once and kept back whole, the
// cheapest one that makes a kind of its buying mix (#298, bot_macro.js mixOf), then the other. For the second extension, the
// first Plant and the turrets it grows with the time since they are wanted, SAVE_SHARE of the income: units keep coming meanwhile. With an enemy near its base
// all of that goes to units, and while there is no place for the building nothing is kept.

import { incomeAt } from './money.js';
import { powerOf } from './power.js';
import { RULES } from './rules.js';
import { capCount, finishedOf, placeTerms } from './structures.js';
import { makesAt } from './loadout.js';
import { KINDS } from './kinds.js';
import { fights, mixOf } from './bot_macro.js';

export const SAVE_SHARE = 0.75; // share of the income kept back for the next building while nothing is wrong
const TANK_WORKS_AT = 180; // seconds into the match from which it saves for the tracked extension at the latest: before that, as soon as a first gun unit is bought
const TURRETS_MAX = 2, RAID_GAP = 60; // gun turrets it builds by rule at most, one for each raid on its base; hits closer together in seconds are one raid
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
export function baseRules(match, side, { now, state, placing, calm, hurtAt, canTry, siteless, site, extra = null }) {
  const money = match.money[side];
  for (const s of match.structures) if (s.side === side && s.built >= 1) state.had.add(s.kind);
  if (match.tanks.some((t) => t.side === side && t.hp > 0 && RULES[t.kind].range > 0 && t.kind !== 'buggy')) state.armed = true;
  if (hurtAt > state.raidAt + RAID_GAP) { state.raids++; state.raidAt = hurtAt; }
  const kind = wanted(match, side, now, state) ?? extra; // `extra`: a building something it saves for needs (the Bear's Plant, #433)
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
  // Issue #271, #298: only the extensions that make a unit of its loadout. First, at once, the cheapest one that makes a kind of its buying mix
  // (bot_macro.js mixOf); a second one of the mix once the first stands and it has a fighting unit (or from TANK_WORKS_AT); one that makes
  // only kinds outside the mix (the scout, the Viper, the Kestrel...) after that.
  const loadout = match.loadouts?.[side] ?? null;
  const power = powerOf(match.structures.filter((s) => s.side === side), { promised: true }).nets[0], short = !power || power.made - power.used < RULES.power.use; // a rising Plant counts
  const need = (kind) => (short ? 'plant' : kind); // issue #298: a Plant only when the next building needs power the side has not got
  const [first, ...rest] = mixExtensions(loadout), later = state.armed || now >= TANK_WORKS_AT;
  if (first && !has(first)) return need(first);
  for (const b of rest) if (!has(b)) return later && finishedOf(match, side, first) ? need(b) : null;
  for (const b of EXTENSION_KINDS) if (!has(b) && makesAt(loadout, b) && !rest.includes(b) && b !== first) return now >= TANK_WORKS_AT ? need(b) : null; // nothing of the mix there: not before TANK_WORKS_AT
  if (power && power.made < power.used) return 'plant'; // buildings stand without power (a Plant fell): a new one
  const turrets = capCount(match.structures, side, 'gunTurret');
  return turrets < Math.min(TURRETS_MAX, state.raids) ? need('gunTurret') : null;
}

const EXTENSION_KINDS = ['extWheeled', 'extTracked'];
/** The HQ extensions that make a kind of the buying mix of `loadout` (null: every unit), the cheapest first (#298). */
const mixExtensions = (loadout) => {
  const mix = mixOf(loadout), at = new Set(mix.map(([k]) => KINDS[k].buyAt)), line = new Set(mix.filter(([k]) => fights(k)).map(([k]) => KINDS[k].buyAt)); // one that makes units for the line first (#501)
  return EXTENSION_KINDS.filter((b) => at.has(b)).sort((a, b) => line.has(b) - line.has(a) || RULES.structure[a].cost - RULES.structure[b].cost);
};

/** The money kept back for `kind`, wanted since `state.since` (see the header); `calm`: no enemy near its base lately. */
function saved(match, side, kind, state, now, calm) {
  const { cost } = placeTerms(match, side, kind);
  if (kind === mixExtensions(match.loadouts?.[side] ?? null)[0] || kind === 'extWheeled' || state.had.has(kind) && kind !== 'gunTurret') return cost; // the first maker of its mix: it cannot do without it
  if (!calm) { state.since = Math.max(state.since, now - (state.kept / Math.max(1, incomeAt(now) * SAVE_SHARE))); return 0; } // units first; what was saved counts again after it
  return state.kept = Math.min(cost, Math.round((now - state.since) * incomeAt(now) * SAVE_SHARE));
}
