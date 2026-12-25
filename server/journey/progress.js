// Ranks, parts, rewards and buying camos (#270, #472), decided by the server. A unit is never bought (#487): its stop gives it.
//
// The numbers (src/journey/data/progress.js TUNING: the points and parts of the road's stops, which stop gives which unit, reward rates) are kept like the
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
// look.buy (#472): the price check and the payment are one players.change, which is one transaction with the write lock taken before the
// read (server/db.js): two taps, two devices or two server processes never pay twice and never go below zero.
// unit.buy is still answered, for an app of before #487 that asks: 'owned' or 'locked', and nothing is paid.

import { TUNING, catalogOf, checkTuning, progressOf, rewardOf, tuningOf } from '../../src/journey/data/progress.js';
import { camoOf } from '../../src/journey/data/looks.js';
import { grows, lookCount, lookOf, toNextLook } from '../../src/journey/data/rank_looks.js';
import { isShown } from '../../src/sim/kinds.js';
import { createRulesStore } from '../rules_store.js';

/** What the camos cost until #487: an app of then shows these (its looks.js) and says no price in its ask. */
const BEFORE_487 = { drybed: 400, patchwork: 600, burnt: 600, rattler: 800, patina: 800, giraffe: 1000, regatta: 1000, nightfall: 1200, jade: 1200, harlequin: 1500, peacock: 1500, koi: 2000, galaxy: 2000, hotrod: 2500, wyvern: 4000 };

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
  function reward(p, result, { vs, rates: at = null, units = [], built = 0, when = 0 }) {
    const r = rewardOf(result, at ?? rates(), vs);
    p.rp += r.rp.result + r.rp.score;
    p.parts += r.parts;
    p.stats.battles += r.counts.battles;
    p.stats.won += r.counts.won;
    p.stats.destroyed += r.counts.destroyed;
    p.stats.parts += r.parts;
    p.lastParts.push(r.parts);
    if (r.counts.hq) p.counts.hqs += 1;
    p.counts.hits += r.counts.hits;
    p.counts.hitsTaken += r.counts.hitsTaken;
    if (vs !== 'computer') p.counts.built += built;
    if (r.counts.real) for (const k of units) p.counts.wonWith[k] = (p.counts.wonWith[k] ?? 0) + 1;
    // #484: what it destroyed in this rank. `p.rank` is still the rank of before: a battle that brings a promotion counts for that one, and the new one begins at 0 (rank_looks.js lookCount)
    const { rank } = p, { n } = lookCount(p.counts.look, rank), now = n + r.counts.destroyed;
    p.counts.look = { rank, n: now, at: when };
    const look = grows(rank) && vs !== 'computer' ? { rank, from: lookOf(rank, n), to: lookOf(rank, now), n: now, destroyed: r.counts.destroyed, next: toNextLook(rank, now) } : null;
    return { rp: r.rp, parts: r.parts, damage: r.damage, ...(r.less && { less: r.less }), ...(look && { look }) };
  }

  /** results.js `finish`: the rewards with what they opened, from the player before (`was`) and after the change. */
  function finish(rewards, was, player, got) {
    const fresh = (list) => player[list].filter((id) => !was[list].includes(id));
    const ranks = [];
    for (let id = was.rank + 1; id <= player.rank; id++) ranks.push(id);
    const at = (p) => ({ rp: p.rp, rank: p.rank, parts: p.parts });
    return { ...rewards, before: at(was), after: at(player), ranks, units: fresh('units'), stickers: fresh('stickers'), camos: fresh('camos'), emotes: fresh('emotes'), stops: got.stops, loops: got.loops, roadParts: got.parts };
  }

  /** The asks look.buy and unit.buy (ask.js `more`). */
  const asks = {
    'unit.buy': async (c, { kind }, { change, players, toPlayer }) => {
      if (!isShown(kind)) return { error: 'unknown' };
      const out = await change(c); // what its stops give comes first: it may have the unit by now
      if (out.error) return out;
      if (out.player.units.includes(kind)) return { ...out, error: 'owned' };
      const rank = catalog().ranks.find((r) => r.units.includes(kind))?.id;
      return { error: 'locked', ...(rank && { rank }) };
    },
    // A camo with a price in looks.js. The army wears it at once; a second ask changes nothing, also not what is worn by then.
    // `price`: what the page shows. Nobody pays more than that: without it the page is one of before #487, with the prices of then.
    'look.buy': async (c, { camo, price: shown }, { change, players, toPlayer }) => {
      const look = camoOf(camo);
      if (!look) return { error: 'unknown' };
      const out = await change(c, (p) => {
        if (p.camos.includes(camo)) return { error: 'owned' };
        const { from } = look.get, price = shown === undefined ? Math.min(look.get.price, BEFORE_487[camo] ?? look.get.price) : look.get.price;
        if (!(price > 0)) return { error: 'locked' };
        if (shown !== undefined && shown !== price) return { error: 'bad' };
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

