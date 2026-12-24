// Ranks, parts, rewards and buying units (#270), decided by the server.
//
// The numbers (src/journey/data/progress.js TUNING: the points and parts of the road's stops, which stop opens which unit, prices, reward rates) are kept like the
// battle rules: a store of versions (server/rules_store.js, kind 'progress'), changed in /admin
// (POST /admin/api/progress). The newest version counts:
//   - for every battle that begins after it (manager.js keeps the rates of a battle from its start to its end);
//   - for what a stop of the road gives, at the player's next change (players.js settle; a stop is paid once, to who passes it, whatever changes here). Nothing is ever taken away: a unit, sticker or camo a player
//     has stays when the ladder moves (players.js demand). The rank itself follows the ladder of now, as #268 decided.
// Every page gets the new catalog at once (push 'catalog'), and every welcome carries it.
//
// The rewards of a battle are made in the same transaction as its result row (results.js save: once per player and battle, also when the
// end is reported twice or after a restart). reward() adds rank points, parts and the stats; finish() then writes what that opened, taken
// from the player before and after the change, so it can never differ from what the player really got.
//
// unit.buy, and look.buy for a camo (#472): the price check and the payment are one players.change, which is one transaction with the write lock taken before the
// read (server/db.js): two taps, two devices or two server processes never pay twice and never go below zero.

import { TUNING, catalogOf, checkTuning, progressOf, rewardOf, tuningOf, unitFrom } from '../../src/journey/data/progress.js';
import { camoOf } from '../../src/journey/data/looks.js';
import { isKind } from '../../src/sim/kinds.js';
import { createRulesStore } from '../rules_store.js';

/**
 * The progress numbers in `db` (null: in memory, the defaults until something is published); store.load() reads them.
 * Returns {store, catalog(), rates(), reward, finish, asks, onChange(fn)}; `published(version)` is called by /admin after a publish.
 */
export function createProgress({ db = null, log = () => {} } = {}) {
  const store = createRulesStore({ db, log, kind: 'progress', defaults: TUNING, check: checkTuning, migrate: false, onLoad: () => published() });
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
  function reward(p, result, { vs, rates: at = null, units = [] }) {
    const r = rewardOf(result, at ?? rates(), vs);
    p.rp += r.rp.result + r.rp.score;
    p.parts += r.parts;
    p.stats.battles += r.counts.battles;
    p.stats.won += r.counts.won;
    p.stats.destroyed += r.counts.destroyed;
    p.stats.parts += r.parts;
    p.lastParts.push(r.parts);
    if (r.counts.hq) p.counts.hqs += 1;
    if (r.counts.real) for (const k of units) p.counts.wonWith[k] = (p.counts.wonWith[k] ?? 0) + 1;
    return { rp: r.rp, parts: r.parts, damage: r.damage, ...(r.less && { less: r.less }) };
  }

  /** results.js `finish`: the rewards with what they opened, from the player before (`was`) and after the change. */
  function finish(rewards, was, player, got) {
    const fresh = (list) => player[list].filter((id) => !was[list].includes(id));
    const ranks = [];
    for (let id = was.rank + 1; id <= player.rank; id++) ranks.push(id);
    const at = (p) => ({ rp: p.rp, rank: p.rank, parts: p.parts });
    return { ...rewards, before: at(was), after: at(player), ranks, units: fresh('units'), stickers: fresh('stickers'), camos: fresh('camos'), stops: got.stops, loops: got.loops, roadParts: got.parts };
  }

  /** The asks unit.buy and look.buy (ask.js `more`). */
  const asks = {
    'unit.buy': async (c, { kind }, { change, players, toPlayer }) => {
      if (!isKind(kind)) return { error: 'unknown' };
      const out = await change(c, (p) => {
        if (p.units.includes(kind)) return { error: 'owned' };
        const c = catalog(), price = c.prices[kind];
        const rank = c.opens[kind] ?? c.ranks.find((r) => r.units.includes(kind))?.id;
        if (!(price > 0) || p.rp < unitFrom(kind, c, p.early)) return { error: 'locked', ...(rank && { rank }) };
        if (p.parts < price) return { error: 'parts', missing: price - p.parts, price };
        p.parts -= price;
        p.units.push(kind);
        return null;
      });
      return out.error === 'owned' ? { ...out, player: toPlayer(await players.read(c.id)) } : out; // asked twice: the first one bought it
    },
    // A camo with a price in looks.js. The army wears it at once; a second ask changes nothing, also not what is worn by then.
    'look.buy': async (c, { camo }, { change, players, toPlayer }) => {
      const look = camoOf(camo);
      if (!look) return { error: 'unknown' };
      const out = await change(c, (p) => {
        if (p.camos.includes(camo)) return { error: 'owned' };
        const { price, from } = look.get;
        if (!(price > 0)) return { error: 'locked' };
        if (p.rank < from) return { error: 'locked', rank: from };
        if (p.parts < price) return { error: 'parts', missing: price - p.parts, price };
        p.parts -= price;
        p.camos.push(camo);
        p.camo = camo;
        return null;
      });
      return out.error === 'owned' ? { ...out, player: toPlayer(await players.read(c.id)) } : out;
    },
  };

  /** After a publish in /admin: every listener gets the new catalog. */
  function published() { const c = catalog(); for (const fn of listeners) { try { fn(c); } catch (err) { log(`progress: after a publish: ${err.message}`, 'journey.failed', { err }); } } }

  return {
    store, catalog, rates, reward, finish, asks, published,
    onChange(fn) { listeners.push(fn); },
  };
}

