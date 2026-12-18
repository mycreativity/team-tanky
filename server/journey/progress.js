// Ranks, parts, rewards and buying units (#270), decided by the server.
//
// The numbers (src/journey/data/progress.js TUNING: rank points, which rank opens which unit, prices, reward rates) are kept like the
// battle rules: a store of versions (server/rules_store.js, file progress.json next to history.json), changed in /admin
// (POST /admin/api/progress). The newest version counts:
//   - for every battle that begins after it (manager.js keeps the rates of a battle from its start to its end);
//   - for what a rank opens, at the player's next change (players.js settle). Nothing is ever taken away: a unit, sticker or camo a player
//     has stays when the ladder moves (players.js demand). The rank itself follows the ladder of now, as #268 decided.
// Every page gets the new catalog at once (push 'catalog'), and every welcome carries it.
//
// The rewards of a battle are made in the same transaction as its result row (results.js save: once per player and battle, also when the
// end is reported twice or after a restart). reward() adds rank points, parts and the stats; finish() then writes what that opened, taken
// from the player before and after the change, so it can never differ from what the player really got.
//
// unit.buy: the price check and the payment are one players.change, which is one SQLite transaction with the write lock taken before the
// read (BEGIN IMMEDIATE): two taps, two devices or two server processes never pay twice and never go below zero.

import { TUNING, catalogOf, checkTuning, progressOf, rewardOf, tuningOf } from '../../src/journey/data/progress.js';
import { isKind } from '../../src/sim/kinds.js';
import { createRulesStore } from '../rules_store.js';

export const PROGRESS_FILE = 'progress.json';

/**
 * The progress numbers in `dir` (null: in memory, the defaults until something is published).
 * Returns {store, catalog(), rates(), reward, finish, asks, onChange(fn)}; `published(version)` is called by /admin after a publish.
 */
export function createProgress({ dir = null, log = () => {} } = {}) {
  const store = createRulesStore({ dir, log, name: PROGRESS_FILE, defaults: TUNING, check: checkTuning, migrate: false });
  let cache = null;
  const listeners = [];
  /** The catalog of the newest version; `rev` is its id + 1, so it only goes up (the defaults are rev 1). */
  function catalog() {
    const v = store.current();
    const rev = (v?.id ?? 0) + 1;
    if (cache?.rev !== rev) cache = catalogOf(progressOf(tuningOf(v?.diff)), rev);
    return cache;
  }
  const rates = () => ({ ...catalog().rewards });

  /** results.js `reward`: adds the battle's rank points, parts and stats to `p`; returns the start of the Result's rewards. */
  function reward(p, result, { vs, rates: at = null }) {
    const r = rewardOf(result, at ?? rates(), vs);
    p.rp += r.rp.result + r.rp.score;
    p.parts += r.parts;
    p.stats.battles += r.counts.battles;
    p.stats.won += r.counts.won;
    p.stats.destroyed += r.counts.destroyed;
    p.stats.parts += r.parts;
    p.lastParts.push(r.parts);
    return { rp: r.rp, parts: r.parts, damage: r.damage };
  }

  /** results.js `finish`: the rewards with what they opened, from the player before (`was`) and after the change. */
  function finish(rewards, was, player) {
    const fresh = (list) => player[list].filter((id) => !was[list].includes(id));
    const ranks = [];
    for (let id = was.rank + 1; id <= player.rank; id++) ranks.push(id);
    const at = (p) => ({ rp: p.rp, rank: p.rank, parts: p.parts });
    return { ...rewards, before: at(was), after: at(player), ranks, units: fresh('units'), stickers: fresh('stickers'), camos: fresh('camos') };
  }

  /** The ask unit.buy (ask.js `more`). */
  const asks = {
    'unit.buy': (c, { kind }, { change, players, toPlayer }) => {
      if (!isKind(kind) || kind === 'salvage') return { error: 'unknown' };
      const out = change(c, (p) => {
        if (p.units.includes(kind)) return { error: 'owned' };
        const { prices, opens, ranks } = catalog();
        const price = prices[kind];
        const given = ranks.find((r) => r.units.includes(kind));
        if (!(price > 0)) return { error: 'locked', ...(given && { rank: given.id }) };
        if (p.rank < (opens[kind] ?? 1)) return { error: 'locked', rank: opens[kind] };
        if (p.parts < price) return { error: 'parts', missing: price - p.parts, price };
        p.parts -= price;
        p.units.push(kind);
        return null;
      });
      return out.error === 'owned' ? { ...out, player: toPlayer(players.read(c.id)) } : out; // asked twice: the first one bought it
    },
  };

  return {
    store, catalog, rates, reward, finish, asks,
    onChange(fn) { listeners.push(fn); },
    /** After a publish in /admin: every listener gets the new catalog. */
    published() { const c = catalog(); for (const fn of listeners) { try { fn(c); } catch (err) { log(`progress: after a publish: ${err.message}`); } } },
  };
}

