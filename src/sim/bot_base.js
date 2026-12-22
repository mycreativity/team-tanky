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
// With a loadout (issue #271, match.loadouts) it builds only the extensions that make a unit of it: first, at once and kept back whole, the
// cheapest one that makes a kind of its buying mix (#298, bot_macro.js mixOf), then the other. For the second extension, the
// first Plant and the turrets it grows with the time since they are wanted, SAVE_SHARE of the income: units keep coming meanwhile. With an enemy near its base
// all of that goes to units, and while there is no place for the building nothing is kept.
// Where a Plant makes money (issue #366, RULES.structure.plant.income) it builds one for that at once, before a second extension: then it has paid for itself
// before the first fight. (Measured on valley_02 at 1K a second: at once wins 53 % against none at all and 58 % against one at 0:45.) When it fell, a new one
// from what it saves beside its units, and never with an enemy near its base. (Measured on valley_03, a side whose Plant falls at 1:30: with a new one at once
// for 100K it wins 16 %, with none 34 %; for 50K 29 %. So where it matters a new one should be cheap.)
// A `plan` (issue #366, createBot) changes these rules on purpose, to measure what they are worth (tools/buildings.mjs); the game gives none:
//   late     seconds its first extension is held back, its price kept
//   first    the extension it begins with ('extWheeled' | 'extTracked')
//   second   the match second from which it wants the other one, or 'never'
//   plant    the match second from which it wants a Plant whether power is short or not, or 'never' (then nothing that needs one either)
//   plants   how many of them (1)
//   turret   the match second from which it wants one gun turret, raided or not, or 'never'
//   raid     1: its strikes take a seen enemy Plant that makes money first (bot_raid.js)

import { incomeAt } from './money.js';
import { powerOf } from './power.js';
import { RULES } from './rules.js';
import { capCount, finishedOf, isExtension, placeTerms } from './structures.js';
import { makesAt } from './loadout.js';
import { KINDS } from './kinds.js';
import { mixOf } from './bot_macro.js';

export const SAVE_SHARE = 0.75; // share of the income kept back for the next building while nothing is wrong
const TANK_WORKS_AT = 180; // seconds into the match from which it saves for the tracked extension at the latest: before that, as soon as a first gun unit is bought
const TURRETS_MAX = 2, RAID_GAP = 60; // gun turrets it builds by rule at most, one for each raid on its HQ or wheeled extension; hits closer together in seconds are one raid
const DANGER_R = 50; // metres from an enemy gun seen lately within which it places nothing
const DANGER_FOR = 8; // seconds such an enemy counts after it left sight

/** The state of the rules for one match: since when a building is wanted, which kinds it has had, whether it ever had a gun unit (a Hare only scouts), whether what it wants is a Plant for its money (`earning`); `plan`: see the header. */
export const createBase = (plan = null) => ({ plan: plan ?? {}, from: null, earning: false, wanted: null, since: 0, had: new Set(), armed: false, raids: 0, raidAt: -Infinity, kept: 0 });

/** Whether an enemy gun of `known` ([{kind, x, z, at}], bot.js) was seen within DANGER_R metres of `p` in the last DANGER_FOR seconds. */
export const danger = (known, p, now) => known.some((e) => RULES[e.kind].range > 0 && now - e.at <= DANGER_FOR && Math.hypot(e.x - p.x, e.z - p.z) <= DANGER_R);

/**
 * The rules above for `side` in this think. `view` {now, state (createBase), placing (a placement is on its way to be carried out), canTry (a site may be
 * looked for now), calm (no enemy near its base lately), hurtAt, siteless(kind) (the last search found no place), site(kind) -> a place order or null}.
 * Returns {order: the order or null, reserve: money to leave alone, tried: the kind a site was looked for}.
 */
export function baseRules(match, side, { now, state, placing, calm, hurtAt, canTry, siteless, site }) {
  const money = match.money[side];
  state.from ??= now;
  for (const s of match.structures) if (s.side === side && s.built >= 1) state.had.add(s.kind);
  if (match.tanks.some((t) => t.side === side && t.hp > 0 && RULES[t.kind].range > 0 && t.kind !== 'buggy')) state.armed = true;
  if (hurtAt > state.raidAt + RAID_GAP) { state.raids++; state.raidAt = hurtAt; }
  const kind = wanted(match, side, now, state);
  if (kind !== state.wanted) { state.wanted = kind; state.since = now; state.kept = 0; }
  const reserve = kind && !siteless(kind) ? saved(match, side, kind, state, now, calm) : 0;
  if (placing || held(match, side, kind, state, now) || (state.earning && !calm)) return { order: null, reserve };
  if (kind && canTry && money >= placeTerms(match, side, kind).cost) {
    const o = site(kind);
    return { order: o && { ...o, why: 'build' }, reserve: o ? reserve : 0, tried: kind };
  }
  return { order: null, reserve };
}

/** Whether a plan holds back `kind`, the first extension of `side`, in this think. */
const held = (match, side, kind, { plan, from }, now) => plan.late > 0 && isExtension(kind) && now < from + plan.late && !match.structures.some((s) => s.side === side && isExtension(s.kind));

/** The kind the side builds next, or null. */
function wanted(match, side, now, state) {
  const has = (kind) => capCount(match.structures, side, kind) > 0, { plan } = state;
  // Issue #271, #298: only the extensions that make a unit of its loadout. First, at once, the cheapest one that makes a kind of its buying mix
  // (bot_macro.js mixOf); a second one of the mix once the first stands and it has a fighting unit (or from TANK_WORKS_AT); one that makes
  // only kinds outside the mix (the scout, the Viper, the Kestrel...) after that.
  const loadout = match.loadouts?.[side] ?? null;
  const power = powerOf(match.structures.filter((s) => s.side === side), { promised: true }).nets[0], short = !power || power.made - power.used < RULES.power.use; // a rising Plant counts
  const need = (kind) => (!short ? kind : plan.plant === 'never' ? null : 'plant'); // issue #298: a Plant only when the next building needs power the side has not got
  const mix = mixExtensions(loadout, plan.first), first = firstOf(match, side, mix), rest = mix.filter((b) => b !== first);
  // Issue #366: one that comes by itself is not bought; a dear one (nextExtensionCost) waits for TANK_WORKS_AT: before the first fight it costs the match.
  const { otherAfter, nextExtensionCost } = RULES.build, bold = state.armed && !(nextExtensionCost > 0);
  const later = plan.second !== undefined ? now >= plan.second : otherAfter > 0 ? now > otherAfter : bold || now >= TANK_WORKS_AT;
  state.earning = false;
  if (first && !has(first)) return need(first);
  if (now >= plan.plant && capCount(match.structures, side, 'plant') < (plan.plants ?? 1)) return 'plant';
  if (plan.plant === undefined && RULES.structure.plant.income > 0 && !has('plant')) { state.earning = true; return 'plant'; }
  for (const b of rest) if (!has(b) && plan.second !== 'never') return later && finishedOf(match, side, first) ? need(b) : null;
  for (const b of EXTENSION_KINDS) if (!has(b) && makesAt(loadout, b) && !rest.includes(b) && b !== first) return now >= TANK_WORKS_AT ? need(b) : null; // nothing of the mix there: not before TANK_WORKS_AT
  if (power && power.made < power.used) return need('plant'); // buildings stand without power (a Plant fell): a new one
  const turrets = capCount(match.structures, side, 'gunTurret'), asked = plan.turret === 'never' ? 0 : Math.max(state.raids, now >= plan.turret ? 1 : 0);
  return turrets < Math.min(TURRETS_MAX, asked) ? need('gunTurret') : null;
}

const EXTENSION_KINDS = ['extWheeled', 'extTracked'];
/** The HQ extensions that make a kind of the buying mix of `loadout` (null: every unit), the cheapest first (#298), or `begin` when a plan names it. */
const mixExtensions = (loadout, begin) => {
  const at = new Set(mixOf(loadout).map(([k]) => KINDS[k].buyAt));
  return EXTENSION_KINDS.filter((b) => at.has(b)).sort((a, b) => (b === begin) - (a === begin) || RULES.structure[a].cost - RULES.structure[b].cost);
};

/** Which extension of `mix` counts as the first of `side`: the first in the list; where the first one is free (issue #366) the one it was given or took, as long as that stands. */
const firstOf = (match, side, mix) => (RULES.build.firstExtension > 0 ? mix.find((b) => capCount(match.structures, side, b) > 0) : null) ?? mix[0];

/** The money kept back for `kind`, wanted since `state.since` (see the header); `calm`: no enemy near its base lately. */
function saved(match, side, kind, state, now, calm) {
  const { cost } = placeTerms(match, side, kind), first = firstOf(match, side, mixExtensions(match.loadouts?.[side] ?? null, state.plan.first));
  const second = RULES.build.nextExtensionCost > 0 && isExtension(kind) && kind !== first; // issue #366: dear, and it has one: units meanwhile
  const again = state.earning && state.had.has('plant'); // a new Plant for its money: beside its units
  if (!second && !again && (state.earning || kind === first || kind === 'extWheeled' || state.had.has(kind) && kind !== 'gunTurret')) return cost; // the first maker of its mix: it cannot do without it
  if (now >= state.plan[kind === 'gunTurret' ? 'turret' : kind]) return cost; // a plan asks for it now
  if (!calm) { state.since = Math.max(state.since, now - (state.kept / Math.max(1, incomeAt(now) * SAVE_SHARE))); return 0; } // units first; what was saved counts again after it
  return state.kept = Math.min(cost, Math.round((now - state.since) * incomeAt(now) * SAVE_SHARE));
}
