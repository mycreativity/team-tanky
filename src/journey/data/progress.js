// The numbers of a player's progress (#268, #270, #452): the defaults of the rank road, prices and rewards, and the sums on them. Pure, shared
// by the page and the server. The server decides: it sends its values as `catalog` (the welcome, and the push 'catalog' after a change in
// /admin) and the screens read only that; these are the defaults it starts from. What stands on the road is data of its own: road.js.
//   Catalog {rev, stops: [{id, points, rank?, units?, stickers?, camos?, parts?}], loop: {from, step, parts}, ranks: [{id, points, units, stickers, camos}],
//            prices: {kind: parts}, opens: {kind: rank}, rewards: {win, draw, loss, payFrom, leftWin, leftDamage, leftSeconds, rpPer, partsPer}}
//     stops           the road, by points; a list that is empty is left out. `rank`: the rank's id on the big stops. `units` with a price are for
//                     sale from that stop on, the others are given (never put in the loadout by themselves)
//     loop            after the highest rank: `parts` at from + step, from + 2 x step, ... without end
//     ranks           the big stops alone. ranks[].units: given by that rank at the latest (a unit of a small stop counts for the rank after it)
//     prices          units bought with parts; `opens[kind]` is the rank from which one may be bought at the latest (1: at once)
//     rewards         `win`, `draw`, `loss`: rank points for the result, `draw` and `loss` only from `payFrom` damage on; `leftWin` in place of `win` when the
//                     other one left before it was a battle: under `leftDamage` damage by the winner and under `leftSeconds` seconds; `rpPer` and `partsPer`: damage
//                     done for one rank point and one part
// A catalog names only kinds the game has (src/sim/kinds.js); a unit of the road that is no kind yet comes in by itself once it is one.
//
// TUNING is what /admin changes (server/journey/progress.js), in objects, so the diff of src/sim/rules_diff.js works on it. Stops go by their id.
//   points.<stop>    rank points of the stop (the first one is at 0)
//   parts.<stop>     parts it gives, 0: none
//   loop             step and parts of the stops without end
//   opens.<kind>     the id of the stop that opens the kind: free when its price is 0, for sale from then on when it has one; '' = not opened
//   prices.<kind>    parts; 0 = not for sale
//   rewards          as in the catalog
// The rates (#453): 37 real battles of December 2026, MEASURED below. A battle must move the marker, a defeat too. When the battle changes, measure
// again and set the numbers in /admin; the pace beside each stop there is battlesTo().

import { isKind, UNIT_KINDS } from '../../sim/kinds.js';
import { STICKERS, CAMOS, lookMet, roadPoints } from './looks.js';
import { LOOP, STOPS } from './road.js';
import { RANKS } from './ranks.js';

export const LOADOUT_PLACES = 6;
export const RANK_COUNT = RANKS.length;

const KINDS = [...new Set([...STOPS.flatMap((s) => s.units ?? []), ...UNIT_KINDS])]; // in the order of the road
/** Units of the road that are not kinds yet: their numbers wait in TUNING until the kind exists. */
export const FUTURE_KINDS = KINDS.filter((k) => !isKind(k));
const START = STOPS.find((s) => s.rank && s.points === 0); // where everybody begins
const STOP_IDS = STOPS.map((s) => s.id);
const rankId = new Map(RANKS.map((r) => [r.stop, r.id]));

export const TUNING = Object.freeze({
  rewards: { win: 50, draw: 30, loss: 20, payFrom: 100, leftWin: 10, leftDamage: 1000, leftSeconds: 180, rpPer: 100, partsPer: 30 },
  points: Object.fromEntries(STOPS.filter((s) => s !== START).map((s) => [s.id, s.points])),
  parts: Object.fromEntries(STOPS.map((s) => [s.id, s.parts ?? 0])),
  loop: { ...LOOP },
  opens: Object.fromEntries(KINDS.map((k) => [k, STOPS.find((s) => s.units?.includes(k))?.id ?? ''])),
  prices: Object.fromEntries(KINDS.map((k) => [k, { heavy: 500, atgm: 600, airdefence: 600, raider: 600, howitzer: 600, uav: 600, radar: 600, bomber: 600 }[k] ?? 0])), // a medium unit 600; the Bison, the first to buy, 500
});

/** The limits of each part of TUNING: [min, max], whole numbers. `opens` has none: the id of a stop, or ''. */
export const TUNING_LIMITS = { 'rewards.rpPer': [1, 1e7], 'rewards.partsPer': [1, 1e7], 'rewards.payFrom': [0, 1e7], 'rewards.leftDamage': [0, 1e7], 'rewards.leftSeconds': [0, 3600], rewards: [0, 1000], points: [1, 1e7], parts: [0, 1e6], 'loop.step': [1, 1e7], 'loop.parts': [0, 1e6], prices: [0, 1e6] };

/** The defaults with `diff` (a checked one: checkTuning) laid over them. */
export function tuningOf(diff = {}) {
  const t = structuredClone(TUNING);
  for (const [group, values] of Object.entries(diff ?? {})) if (t[group]) for (const [k, v] of Object.entries(values)) if (k in t[group]) t[group][k] = v;
  return t;
}

/** The values of a tuning: {stops: [{id, points, rank, units, stickers, camos, parts}] by points, loop, prices, rewards}, with every kind, also those still to come. */
export function progressOf(tuning = TUNING) {
  const stops = STOPS.map((s) => ({
    id: s.id, points: s === START ? 0 : tuning.points[s.id], rank: rankId.get(s.id) ?? null,
    units: KINDS.filter((k) => tuning.opens[k] === s.id), stickers: [...s.stickers ?? []], camos: [...s.camos ?? []], parts: tuning.parts[s.id],
  })).sort((a, b) => a.points - b.points);
  return { stops, loop: { from: stops.findLast((s) => s.rank).points, ...tuning.loop }, prices: Object.fromEntries(KINDS.filter((k) => tuning.prices[k] > 0 && tuning.opens[k]).map((k) => [k, tuning.prices[k]])), rewards: { ...tuning.rewards } };
}

export const PROGRESS = progressOf();

/**
 * What is wrong in a diff of TUNING: {diff, problems}, `diff` with the good values only (equal to the default: left out). Also across
 * fields: the points of the ranks rise from rank to rank (a small stop may stand anywhere).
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
      if (group === 'opens') {
        if (v !== '' && !STOP_IDS.includes(v)) { problems.push(`${where} must be a stop of the road`); continue; }
      } else {
        const [min, max] = TUNING_LIMITS[where] ?? TUNING_LIMITS[group];
        if (!Number.isInteger(v) || v < min || v > max) { problems.push(`${where} must be a whole number from ${min} to ${max}`); continue; }
      }
      if (v !== defaults[group][k]) (out[group] ??= {})[k] = v;
    }
  }
  const merged = tuningOf(out), points = merged.points;
  for (const [i, r] of RANKS.entries()) if (i > 1 && points[r.stop] <= points[RANKS[i - 1].stop]) problems.push(`points.${r.stop} must be more than points.${RANKS[i - 1].stop}`);
  if (merged.rewards.draw > merged.rewards.win) problems.push('rewards.draw must be at most rewards.win');
  if (merged.rewards.leftWin > merged.rewards.win) problems.push('rewards.leftWin must be at most rewards.win');
  if (merged.rewards.loss > merged.rewards.draw) problems.push('rewards.loss must be at most rewards.draw');
  // A new player gets the units of the first stop as its loadout: without one, no player could be made (players.js create).
  if (!KINDS.some((k) => merged.opens[k] === START.id && !merged.prices[k] && isKind(k))) problems.push('opens: the first stop must give at least one unit of the game for free (a new player\'s loadout)');
  return { diff: out, problems };
}

/** The catalog for `values` (PROGRESS, or that with the server's changes): only kinds that exist. */
export function catalogOf(values = PROGRESS, rev = 1) {
  const prices = Object.fromEntries(Object.entries(values.prices).filter(([kind]) => isKind(kind)));
  const stops = values.stops.map(({ id, points, rank, parts, ...lists }) => {
    const units = lists.units.filter(isKind);
    return { id, points, ...(rank && { rank }), ...(units.length && { units }), ...(lists.stickers.length && { stickers: lists.stickers }), ...(lists.camos.length && { camos: lists.camos }), ...(parts > 0 && { parts }) };
  });
  const ranks = stops.filter((s) => s.rank).map((s) => ({ id: s.rank, points: s.points, units: [], stickers: s.stickers ?? [], camos: s.camos ?? [] })).sort((a, b) => a.id - b.id);
  const opens = {};
  for (const s of stops) for (const kind of s.units ?? []) { const r = rankFrom(s.points, ranks); if (prices[kind]) opens[kind] = r.id; else r.units.push(kind); }
  return { rev, stops, loop: { ...values.loop }, ranks, prices, opens, rewards: { ...values.rewards } };
}

/** The first of `ranks` that has `points` or more: who has that rank is past them. The highest one when none has. */
export const rankFrom = (points, ranks) => ranks.find((r) => r.points >= points) ?? ranks.at(-1);

/** The rank id for `rp` rank points. */
export function rankOf(rp, ranks) {
  let id = ranks[0].id;
  for (const r of ranks) if (rp >= r.points) id = r.id;
  return id;
}

/**
 * The rank points from which `kind` is open (given, or for sale when it has a price): its stop, or sooner by a player's `early` rights
 * {kind: points} (who played before the road, #452, keeps what was open to him then). Infinity: not opened.
 */
export function unitFrom(kind, catalog, early = null) {
  const stop = catalog.stops.find((s) => s.units?.includes(kind));
  return Math.min(stop?.points ?? Infinity, early?.[kind] ?? Infinity);
}

/** Everything a player with these rank points, stats, counts and early rights has a right to: {rank, stops: the ones passed, units, stickers, camos}. What was bought is not in it. */
export function earned({ rp, stats, counts, early = null }, catalog) {
  const passed = catalog.stops.filter((s) => s.points <= rp), open = Object.keys(early ?? {}).filter((k) => isKind(k) && early[k] <= rp);
  const all = (list) => passed.flatMap((s) => s[list] ?? []);
  const deeds = (looks) => looks.filter((l) => !l.get.road && lookMet(l, { stats, counts })).map((l) => l.id);
  return {
    rank: rankOf(rp, catalog.ranks), stops: passed,
    units: [...new Set([...all('units'), ...open])].filter((k) => !catalog.prices[k]),
    stickers: [...new Set([...all('stickers'), ...deeds(STICKERS)])], camos: [...new Set([...all('camos'), ...deeds(CAMOS)])],
  };
}

/** The looks (`list`: 'stickers' | 'camos') of the road up to rank `rank`: what a player of that rank has at least. */
export const looksOfRank = (list, rank, catalog) => catalog.stops.filter((s) => s.points <= (catalog.ranks.find((r) => r.id === rank)?.points ?? 0)).flatMap((s) => s[list] ?? []);

/**
 * The stops without end that `rp` has passed since `loopAt`, the points of the last one it passed (0: none yet): {n, loopAt}. They stand every
 * `step` from there, or from General, so another step in /admin never pays the same rank points twice. Those at or below `road`, up to where the player was
 * settled before (-1: nowhere yet), are not paid: they came there by a change in /admin (General lowered), as with a stop of the table.
 */
export function loopStops(rp, loopAt, loop, road = -1) {
  const from = Math.max(loop.from, loopAt), upTo = (points) => (points > from ? Math.floor((points - from) / loop.step) : 0), all = upTo(rp);
  return { n: Math.max(0, all - upTo(road)), loopAt: all ? from + all * loop.step : loopAt };
}

/** The mean damage of a side that won and one that lost: 13 and 24 real battles, December 2026 (Spec-2026-12-23-rank-road, 2). */
export const MEASURED = Object.freeze({ win: 3236, loss: 1035 });
/** About how many battles `points` rank points take a player who wins `share` (0 to 1) of them. */
export function battlesTo(points, rewards, share) {
  const one = (what) => { const r = rewardOf({ outcome: what, reason: 'buildings', me: { damage: MEASURED[what] } }, rewards, 'person').rp; return r.result + r.score; };
  const mean = share * one('win') + (1 - share) * one('loss');
  return mean > 0 ? Math.round(points / mean) : Infinity;
}

/**
 * About after how many battles look `look` can be had by a player who wins half of them, destroys 17 units in each, builds a unit in every third win and
 * sees an HQ fall in every third battle: the order of the look screen. A look for sale: when its rank comes. Compare only; nothing is given by it.
 */
export function lookAt(look, catalog) {
  const [what] = Object.keys(look.get), n = look.get[what], top = catalog.ranks.at(-1).points, a = top / battlesTo(top, catalog.rewards, 0.5);
  if (what === 'start') return 0;
  if (what === 'road') return roadPoints(look, catalog.stops) / a;
  if (what === 'price') return (catalog.ranks.find((r) => r.id === look.get.from) ?? catalog.ranks.at(-1)).points / a;
  return n * { battles: 1, won: 2, destroyed: 1 / 17, wonWith: 6, hqs: 3 }[what];
}

/** A count from a battle as a whole number from 0 to MAX_COUNT: anything else (NaN, Infinity, a negative) is 0. */
export const MAX_COUNT = 1e7;
const count = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(Math.min(v, MAX_COUNT)) : 0);

/**
 * The rewards of one battle for one player (#270), as plain numbers: {rp: {result, score}, parts, damage, less?, counts}. `result` is a Result
 * (src/net/journey_protocol.js), `rates` the catalog's `rewards` of when the battle began, `vs` 'person' | 'stand-in' | 'computer'.
 *   - parts: every battle, from the damage done (floor(damage / partsPer)); also when the player left or the server went down
 *   - rank points: `win` for a win, `draw` for a draw and `loss` for a defeat, both only with at least `payFrom` damage done (#452: standing still
 *     pays nothing), plus floor(damage / rpPer) as the score; never for the computer by choice, and
 *     none at all for a player who left (gave up, or away when the battle had to make room); a draw because the server went down gives
 *     the score points but not the draw points; a stand-in counts as a person
 *   - a win because the other one left pays `leftWin` when it was no battle yet (#452): less than `leftDamage` damage done and shorter than
 *     `leftSeconds`; so two friends cannot give up in turns for a full win. `less`: 'left' says that this is why it was less;
 *     'computer': the computer by choice, whatever the outcome. A stand-in never gets a word a person would not get
 *   - counts for the stats: every battle; `won` and `destroyed` not for the computer by choice (deeds open stickers and camos).
 *     `hq`: the other HQ fell; `real`: a win that paid in full (players.js counts)
 */
export function rewardOf(result, rates, vs) {
  const damage = count(result.me?.damage);
  const parts = Math.floor(damage / Math.max(1, rates.partsPer));
  const chosen = vs === 'computer', left = result.reason === 'left' && result.outcome === 'loss';
  const ranked = !chosen && !left;
  const fought = damage >= (rates.payFrom ?? 0);
  const short = result.reason === 'left' && result.outcome === 'win' && damage < (rates.leftDamage ?? 0) && !(result.seconds >= (rates.leftSeconds ?? 0));
  const win = short ? Math.min(rates.win, rates.leftWin ?? rates.win) : rates.win;
  const points = result.reason === 'server' ? 0 : { win, draw: fought ? rates.draw : 0, loss: fought ? rates.loss ?? 0 : 0 }[result.outcome] ?? 0;
  return {
    rp: { result: ranked ? points : 0, score: ranked ? Math.floor(damage / Math.max(1, rates.rpPer)) : 0 },
    parts,
    damage,
    ...(chosen ? { less: 'computer' } : ranked && win < rates.win && { less: 'left' }),
    counts: { battles: 1, won: !chosen && result.outcome === 'win' ? 1 : 0, real: !chosen && result.outcome === 'win' && !short, hq: !chosen && !!result.foe?.buildingsLost?.includes('hq'), destroyed: chosen ? 0 : count(result.me?.destroyed) },
  };
}

/** About how many battles `need` more parts take with the parts of the last battles (J04l); null without any. */
export function battlesFor(need, lastParts) {
  const got = (lastParts ?? []).filter((n) => Number.isFinite(n));
  if (need <= 0) return 0;
  const mean = got.reduce((a, b) => a + b, 0) / (got.length || 1);
  return mean > 0 ? Math.ceil(need / mean) : null;
}
