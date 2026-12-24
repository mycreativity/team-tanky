// The numbers of a player's progress (#268, #270): the defaults of ranks, prices, unlocks and rewards, and the sums on them. Pure, shared
// by the page and the server. The server decides: it sends its values as `catalog` (the welcome, and the push 'catalog' after a change in
// /admin) and the screens read only that; these are the defaults it starts from.
//   Catalog {rev, ranks: [{id, points, units, stickers, camos}], prices: {kind: parts}, opens: {kind: rank}, rewards: {win, draw, rpPer, partsPer}}
//     ranks[].units   given free at that rank, once and for good (never put in the loadout by themselves)
//     prices          units bought with parts; `opens[kind]` is the rank from which one may be bought (1: at once)
//     rewards         `win` and `draw`: rank points for the result; `rpPer` and `partsPer`: damage done for one rank point and one part
// A catalog names only kinds the game has (src/sim/kinds.js). The design gives the Rhino (`breaker`, rank 5) and sells the Heron (`howitzer`)
// and the Mantis (`airdefence`). A unit that is no kind yet (FUTURE_KINDS, none now) is named in TUNING under the kind it is expected to
// get and comes into the catalog by itself once the kind exists. The Heron and the Rhino became kinds with #179 and #180 (their TUNING
// keys were 'heron' and 'rhino' before: a published diff with those keys is stripped with a log line, rules_store.js).
// A player who passed rank 5 before that gets the Rhino then (server/journey/players.js settle).
//
// TUNING is what /admin changes (server/journey/progress.js): numbers only, in objects, so the diff of src/sim/rules_diff.js works on it.
//   points.<rank>    rank points needed for rank 2 to 10 (rank 1 is 0)
//   opens.<kind>     the rank that opens the kind: free when its price is 0, for sale from then on when it has one; 0 = not opened
//   prices.<kind>    parts; 0 = not for sale
//   rewards          as in the catalog
// The rates come from a measurement of 54 bot battles on valley_01 with base building (#224) (wiki: Spec-2026-12-17-player-journey,
// "Rates, measured"): a side does about 2 600 damage in a battle, so 30 damage a part gives some 85 parts (a Bison after about 12 battles)
// and 900 damage a rank point some 2.4 score points (Commander after about 80 wins for a player who wins half). When the battle changes,
// measure again with tools/reward_rates.mjs and set the two numbers in /admin.

import { isKind, UNIT_KINDS } from '../../sim/kinds.js';
import { STICKERS, CAMOS, looksAtRank, lookMet } from './looks.js';

export const LOADOUT_PLACES = 6;
export const RANK_COUNT = 10;
/** Units the design names that are not kinds yet: their numbers wait in TUNING until the kind exists. */
export const FUTURE_KINDS = []; // none now: the Mantis is the kind airdefence since #246, the Heron and the Rhino howitzer and breaker since #179/#180

const ORDER = ['buggy', 'mortar', 'lynx', 'light', 'laser', 'artillery', 'heavy', 'howitzer', 'airdefence']; // a new player's loadout: the first five, in this order (the Gecko since #349); the Rhino
// (`breaker`, given at rank 5) is not in it until #249 makes it buildable (kinds.js comingSoon); it comes in after these through UNIT_KINDS
const KINDS = [...new Set([...ORDER, ...UNIT_KINDS, ...FUTURE_KINDS])];

export const TUNING = Object.freeze({
  rewards: { win: 20, draw: 10, rpPer: 900, partsPer: 30 },
  points: { 2: 100, 3: 350, 4: 900, 5: 2000, 6: 3500, 7: 5500, 8: 8000, 9: 12000, 10: 17000 },
  opens: Object.fromEntries(KINDS.map((k) => [k, { buggy: 1, mortar: 1, lynx: 1, light: 1, artillery: 5, breaker: 5, heavy: 1, howitzer: 1, airdefence: 1, atgm: 1, uav: 1, laser: 1, bomber: 1, radar: 1, raider: 1 }[k] ?? 0])), // the Viper (#262): for sale from rank 1 // the Kestrel (#263): for sale from rank 1 // the Fox (#429): free from rank 1, not in a new player's loadout
  prices: Object.fromEntries(KINDS.map((k) => [k, { howitzer: 600, heavy: 1000, airdefence: 600, atgm: 600, uav: 600, bomber: 600, radar: 600 }[k] ?? 0])), // the Viper: the Heron's price // the Kestrel: the Heron's price (both 200K) // the Mantis: a medium unit's since #379 // the Condor (#375): as the Kestrel // the Owl (#390): as the Mantis
});

/** The limits of each part of TUNING: [min, max], whole numbers. */
export const TUNING_LIMITS = { 'rewards.win': [0, 1000], 'rewards.draw': [0, 1000], 'rewards.rpPer': [1, 1e7], 'rewards.partsPer': [1, 1e7], points: [1, 1e7], opens: [0, RANK_COUNT], prices: [0, 1e6] };

/** The six places of a new player's loadout, from the units they own: only those of ORDER, so a free unit that came later (the Fox, #429) leaves the free place free. */
export function firstLoadout(units) {
  const first = units.filter((k) => ORDER.includes(k)), row = first.length ? first : units; // an /admin that opens only others: never an empty one
  return Array.from({ length: LOADOUT_PLACES }, (_, i) => row[i] ?? null);
}

/** The defaults with `diff` (a checked one: checkTuning) laid over them. */
export function tuningOf(diff = {}) {
  const t = structuredClone(TUNING);
  for (const [group, values] of Object.entries(diff ?? {})) if (t[group]) for (const [k, v] of Object.entries(values)) if (k in t[group]) t[group][k] = v;
  return t;
}

/** The values of a tuning: {ranks: [{id, points, units}], prices, opens, rewards}, with every kind, also those still to come. */
export function progressOf(tuning = TUNING) {
  const priced = KINDS.filter((k) => tuning.prices[k] > 0 && tuning.opens[k] > 0);
  return {
    ranks: Array.from({ length: RANK_COUNT }, (_, i) => ({
      id: i + 1, points: i ? tuning.points[i + 1] : 0, units: KINDS.filter((k) => tuning.opens[k] === i + 1 && !(tuning.prices[k] > 0)),
    })),
    prices: Object.fromEntries(priced.map((k) => [k, tuning.prices[k]])),
    opens: Object.fromEntries(priced.map((k) => [k, tuning.opens[k]])),
    rewards: { ...tuning.rewards },
  };
}

export const PROGRESS = progressOf();

/**
 * What is wrong in a diff of TUNING: {diff, problems}, `diff` with the good numbers only (equal to the default: left out). Also across
 * fields: the points of the ladder rise from rank to rank.
 */
export function checkTuning(diff, defaults = TUNING) {
  const problems = [], out = {};
  if (diff === null || typeof diff !== 'object' || Array.isArray(diff)) return { diff: {}, problems: ['the diff must be an object'] };
  for (const [group, values] of Object.entries(diff)) {
    if (!Object.hasOwn(defaults, group)) { problems.push(`unknown rule ${group}`); continue; }
    if (values === null || typeof values !== 'object' || Array.isArray(values)) { problems.push(`${group} must be an object`); continue; }
    for (const [k, v] of Object.entries(values)) {
      const where = `${group}.${k}`;
      if (!Object.hasOwn(defaults[group], k)) { problems.push(`unknown rule ${where}`); continue; }
      const [min, max] = TUNING_LIMITS[where] ?? TUNING_LIMITS[group];
      if (!Number.isInteger(v) || v < min || v > max) { problems.push(`${where} must be a whole number from ${min} to ${max}`); continue; }
      if (v !== defaults[group][k]) (out[group] ??= {})[k] = v;
    }
  }
  const merged = tuningOf(out), points = merged.points;
  for (let r = 3; r <= RANK_COUNT; r++) if (points[r] <= points[r - 1]) problems.push(`points.${r} must be more than points.${r - 1}`);
  if (merged.rewards.draw > merged.rewards.win) problems.push('rewards.draw must be at most rewards.win');
  // A new player gets the units rank 1 gives as its loadout: without one, no player could be made (players.js create).
  if (!progressOf(merged).ranks[0].units.some((k) => isKind(k))) problems.push('opens: rank 1 must give at least one unit of the game for free (a new player\'s loadout)');
  return { diff: out, problems };
}

/** The catalog for `values` (PROGRESS, or that with the server's changes): only kinds that exist, and the looks of each rank. */
export function catalogOf(values = PROGRESS, rev = 1) {
  const real = (kind) => isKind(kind);
  const only = (map) => Object.fromEntries(Object.entries(map ?? {}).filter(([kind]) => real(kind)));
  return {
    rev,
    ranks: values.ranks.map((r) => ({ id: r.id, points: r.points, units: r.units.filter(real), stickers: looksAtRank(STICKERS, r.id), camos: looksAtRank(CAMOS, r.id) })),
    prices: only(values.prices),
    opens: only(values.opens ?? Object.fromEntries(Object.keys(values.prices).map((k) => [k, 1]))),
    rewards: { ...values.rewards },
  };
}

/** The rank id for `rp` rank points. */
export function rankOf(rp, ranks) {
  let id = ranks[0].id;
  for (const r of ranks) if (rp >= r.points) id = r.id;
  return id;
}

/** Everything a player with these rank points and stats has a right to: {rank, units, stickers, camos}. What was bought is not in it. */
export function earned({ rp, stats }, ranks) {
  const rank = rankOf(rp, ranks);
  const open = (list) => list.filter((l) => lookMet(l, { rank, stats })).map((l) => l.id);
  return { rank, units: ranks.filter((r) => r.id <= rank).flatMap((r) => r.units), stickers: open(STICKERS), camos: open(CAMOS) };
}

/** A count from a battle as a whole number from 0 to MAX_COUNT: anything else (NaN, Infinity, a negative) is 0. */
export const MAX_COUNT = 1e7;
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(Math.min(v, MAX_COUNT)) : 0);

/**
 * The rewards of one battle for one player (#270), as plain numbers: {rp: {result, score}, parts, damage, counts}. `result` is a Result
 * (src/net/journey_protocol.js), `rates` the catalog's `rewards` of when the battle began, `vs` 'person' | 'stand-in' | 'computer'.
 *   - parts: every battle, from the damage done (floor(damage / partsPer)); also when the player left or the server went down
 *   - rank points: `win` for a win, `draw` for a draw, plus floor(damage / rpPer) as the score; never for the computer by choice, and
 *     none at all for a player who left (gave up, or away when the battle had to make room); a draw because the server went down gives
 *     the score points but not the draw points; a stand-in counts as a person
 *   - counts for the stats: every battle; `won` and `destroyed` not for the computer by choice (deeds open stickers and camos)
 */
export function rewardOf(result, rates, vs) {
  const damage = count(result.me?.damage);
  const parts = Math.floor(damage / Math.max(1, rates.partsPer));
  const chosen = vs === 'computer', left = result.reason === 'left' && result.outcome === 'loss';
  const ranked = !chosen && !left;
  const points = result.reason === 'server' ? 0 : result.outcome === 'win' ? rates.win : result.outcome === 'draw' ? rates.draw : 0;
  return {
    rp: { result: ranked ? points : 0, score: ranked ? Math.floor(damage / Math.max(1, rates.rpPer)) : 0 },
    parts,
    damage,
    counts: { battles: 1, won: !chosen && result.outcome === 'win' ? 1 : 0, destroyed: chosen ? 0 : count(result.me?.destroyed) },
  };
}

/** About how many battles `need` more parts take with the parts of the last battles (J04l); null without any. */
export function battlesFor(need, lastParts) {
  const got = (lastParts ?? []).filter((n) => Number.isFinite(n));
  if (need <= 0) return 0;
  const mean = got.reduce((a, b) => a + b, 0) / (got.length || 1);
  return mean > 0 ? Math.ceil(need / mean) : null;
}
