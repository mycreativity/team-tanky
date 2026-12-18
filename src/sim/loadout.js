// The player's loadout in the battle (issue #271, part of #266; rules: wiki Spec-2026-12-17-unit-field-advice). Pure, no DOM:
// shared by the server (the match and the bot), the loadout screen and the tests.
//
// A loadout is a list of at most LOADOUT_MAX unit kinds (src/sim/kinds.js) that have a `level` ('light' | 'medium' | 'heavy'). The Mule
// ('salvage') has no level: it always comes along, takes no place and is never in a loadout. A match without a loadout (null: the old
// game, the sandbox, training, an admin test) allows every unit.
//
// What a loadout costs in the battle follows the tables, never a typed number:
//   - the building of a kind is KINDS[kind].buyAt at level KINDS[kind].needLevel. Today's main: 'hq' (stands from the start, costs
//     nothing) or 'workshop'; base building (#224): 'hq' (the Mule's), 'workshop' (wheels) or 'tankWorks' (tracks). #249 brings the
//     Tank Works' level 2: until then the heavy units keep the needLevel kinds.js gives them.
//   - a building costs RULES.structure[building].cost, its level 2 on top RULES.structure[building].upgradeCost; the HQ, which every
//     side has or gets for RULES.structure.hq.firstCost (#224; none on main), counts as that first cost.
//   - the first unit is the cheapest kind of the loadout with its building and level included: the unit's RULES.cost plus that.
// The mark (the loadout screen marks a first unit from it): twice the start money of base building. Read from RULES once base building
// is in it (RULES.structure.tankWorks exists), else BASE_START_MONEY: main's own start money (200K) is not that of base building.

import { KINDS } from './kinds.js';
import { RULES } from './rules.js';
import { mulberry32 } from './rng.js';

export const LOADOUT_MAX = 6; // unit types in a loadout at most
export const BASE_START_MONEY = 150000; // the start money of base building (#224: owner, 16 December 2026), until RULES has it
const BUILDING_ORDER = ['workshop', 'tankWorks']; // the order 'Needs in battle' names them in (J04a, J04b); others after these, as met

/** True for a kind that may be in a loadout: a unit kind with a level (never the Mule). */
export const isLoadoutKind = (kind, kinds = KINDS) => typeof kind === 'string' && Object.hasOwn(kinds, kind) && !!kinds[kind].level;

/**
 * The loadout `list` as the match keeps it: a frozen list of the loadout kinds in it, each once, in its order, at most LOADOUT_MAX.
 * Empty places (null, as Player.loadout has them), the Mule and kinds the game does not have (yet: a stored 'mantis') are left out.
 * null or undefined: no loadout (every unit allowed), null back. An empty result is a loadout too: only the Mule.
 */
export function normalLoadout(list, kinds = KINDS) {
  if (list == null) return null;
  if (!Array.isArray(list)) throw new TypeError('a loadout is a list of unit kinds');
  return Object.freeze([...new Set(list)].filter((k) => isLoadoutKind(k, kinds)).slice(0, LOADOUT_MAX));
}

/** True when `loadout` (normalLoadout's form, or null) allows buying `kind`: no loadout, a kind without a level (the Mule), or in it. */
export const allows = (loadout, kind, kinds = KINDS) => !loadout || !kinds[kind]?.level || loadout.includes(kind);

/** True when `loadout` (normalLoadout's form; null: every unit) holds a kind made at `building` (kinds.js buyAt) from `level` on: building it buys something. */
export const makesAt = (loadout, building, level = 1, kinds = KINDS) => !loadout || loadout.some((k) => kinds[k]?.buyAt === building && (kinds[k].needLevel ?? 1) >= level);

/** What a building costs up to `level` in `rules`: its cost (the HQ: its first cost; main has no HQ entry: 0) and, from level 2, its upgrade. */
export function buildingCost(building, level = 1, rules = RULES) {
  const s = rules.structure?.[building];
  const base = building === 'hq' ? s?.firstCost ?? 0 : s?.cost ?? 0;
  return base + (level >= 2 ? s?.upgradeCost ?? 0 : 0);
}

/**
 * The buildings a loadout needs in the battle: [{building, level}], each building once at the highest needLevel of its kinds, in
 * BUILDING_ORDER. The HQ is never named: every side has it (main) or places it first (base building).
 */
export function needsOf(loadout, { kinds = KINDS } = {}) {
  const need = new Map();
  for (const kind of loadout ?? []) {
    const k = kinds[kind];
    if (!k?.level || k.buyAt === 'hq') continue;
    need.set(k.buyAt, Math.max(need.get(k.buyAt) ?? 0, k.needLevel ?? 1));
  }
  const rank = (b) => (BUILDING_ORDER.includes(b) ? BUILDING_ORDER.indexOf(b) : BUILDING_ORDER.length);
  return [...need].map(([building, level]) => ({ building, level })).sort((a, b) => rank(a.building) - rank(b.building));
}

/** 'Workshop level 2 and Tank Works': the needs as the screen says them after 'Needs in battle: '; `nameOf(building)` gives the names. '' for none. */
export function needsLine(needs, nameOf) {
  const parts = needs.map((n) => (n.level >= 2 ? `${nameOf(n.building)} level ${n.level}` : nameOf(n.building)));
  return parts.length <= 1 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

/**
 * What the first `kind` costs in the battle with its building (and level 2) included; null for a kind the game does not have or has
 * no price for. On purpose without the Scorpion's Rocket rack (the Workshop's level 3): it is not needed to make the unit, and the
 * screen shows the unit's cost with its building.
 */
export function firstCostOf(kind, { kinds = KINDS, rules = RULES } = {}) {
  const k = Object.hasOwn(kinds, kind) ? kinds[kind] : null;
  if (!k || typeof rules.cost?.[kind] !== 'number') return null;
  return rules.cost[kind] + buildingCost(k.buyAt, k.needLevel ?? 1, rules);
}

/** The cheapest first unit of a loadout: {kind, cost, building, level}, building and level included; ties keep the loadout order. null: no units. */
export function firstUnitOf(loadout, { kinds = KINDS, rules = RULES } = {}) {
  let best = null;
  for (const kind of loadout ?? []) {
    const cost = kinds[kind]?.level ? firstCostOf(kind, { kinds, rules }) : null;
    if (cost === null) continue;
    if (!best || cost < best.cost) best = { kind, cost, building: kinds[kind].buyAt, level: kinds[kind].needLevel ?? 1 };
  }
  return best;
}

/** The first-unit cost from which the loadout screen marks it: twice the start money of base building (see the header). */
export const markOf = (rules = RULES) => 2 * (rules.structure?.tankWorks ? rules.startMoney : BASE_START_MONEY);

/** Everything the loadout screen says about a loadout: {needs, first, mark, marked}. `marked`: the first unit costs the mark or more. */
export function loadoutSummary(loadout, { kinds = KINDS, rules = RULES } = {}) {
  const needs = needsOf(loadout, { kinds }), first = firstUnitOf(loadout, { kinds, rules }), mark = markOf(rules);
  return { needs, first, mark, marked: !!first && first.cost >= mark };
}

/** Heavy units a computer opponent of `rank` (1..10) brings at most: none at the first two ranks, then more as it climbs. */
export const botHeavyMax = (rank) => (rank <= 2 ? 0 : rank <= 4 ? 1 : rank <= 7 ? 2 : 3);

/**
 * The loadout of a computer opponent of `rank` (1..10) that has `units` (the kinds it owns or has unlocked; the Mule and unknown kinds are
 * ignored): at most LOADOUT_MAX of them, at most botHeavyMax(rank) heavy, and always a gun unit it can buy without level 2 (a cannon,
 * light or medium first) when it has one, so it can fight from the start. `seed` (optional) shuffles the choice for variety; without it
 * `units` keep their order. Pure. Never empty, never null: when the rank's heavy cap leaves nothing (only heavy units owned) the first
 * of them comes along anyway, a cannon unit first; with no loadout kind owned at all (only the Mule) the cheapest light or medium cannon
 * unit of `kinds` (by first-unit cost), else the cheapest unit.
 */
export function botLoadout(rank, units, { seed = null, kinds = KINDS, rules = RULES } = {}) {
  let pool = [...new Set(units ?? [])].filter((k) => isLoadoutKind(k, kinds));
  if (!pool.length) {
    const cost = (k) => firstCostOf(k, { kinds, rules }) ?? Infinity;
    const all = Object.keys(kinds).filter((k) => isLoadoutKind(k, kinds)).sort((a, b) => cost(a) - cost(b));
    pool = [all.find((k) => kinds[k].gun === 'cannon' && kinds[k].level !== 'heavy') ?? all[0]];
  }
  if (seed !== null) { const rng = mulberry32(seed); for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; } }
  pool = [...pool.filter((k) => !kinds[k].ambush), ...pool.filter((k) => kinds[k].ambush)]; // the Viper (#262) only in a place nothing else takes: the trained bot cannot buy it yet (#251), only its hand rules (bot_viper.js)
  const fighter = (k) => kinds[k].gun === 'cannon' && (kinds[k].needLevel ?? 1) < 2;
  const core = pool.find((k) => fighter(k) && kinds[k].level !== 'heavy') ?? pool.find(fighter);
  const out = core ? [core] : [];
  let heavies = core && kinds[core].level === 'heavy' ? 1 : 0;
  const cap = Math.max(botHeavyMax(rank), heavies);
  for (const k of pool) {
    if (out.length >= LOADOUT_MAX) break;
    if (out.includes(k)) continue;
    if (kinds[k].level === 'heavy') { if (heavies >= cap) continue; heavies++; }
    out.push(k);
  }
  if (!out.length) out.push(pool.find((k) => kinds[k].gun === 'cannon') ?? pool[0]); // only heavies above the rank's cap: one comes along
  return normalLoadout(out, kinds);
}
