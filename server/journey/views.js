// What a page gets of the ranks (#452). Two pages get something else than the plain catalog:
//
//   - one of a player with `early` rights (it played before the rank road): the units that were open to it then are open in its catalog too;
//   - an older app, from when there were ten ranks: until it has renewed itself (src/platform/live_update.js) it must read ten. Its hello does not say
//     `ranks` (journey_protocol.js). It gets everything, only not the road: each rank is told as the highest of the ten it is past, and a unit
//     or a look as opening at the first of the ten that is past its stop.
//
// `PROTOCOL_VERSION` stays as it was: raising it puts every older page in maintenance.
import { rankFrom } from '../../src/journey/data/progress.js';
import { RANKS } from '../../src/journey/data/ranks.js';

/** The ranks an older app knows, in its order: its rank 1 is OLD_RANKS[0]. */
const OLD_NAMES = ['Rookie', 'Corporal', 'Sergeant', 'Marine', 'Commander', 'Lieutenant', 'Captain', 'Spy', 'Colonel', 'General'];
const OLD_RANKS = OLD_NAMES.map((name) => RANKS.find((r) => r.name === name).id);
/** The rank of the ten for rank `id` of now: the same one, or the last one below it. */
export const oldRank = (id) => Math.max(1, OLD_RANKS.findLastIndex((x) => x <= id) + 1);
/** The first of the ten that is not below rank `id`. */
const oldRankFrom = (id) => { const i = OLD_RANKS.findIndex((x) => x >= id); return i < 0 ? OLD_RANKS.length : i + 1; };

/** `catalog` for a page: with the player's `early` rights in it, and with `old` for an older app. The same object when neither is the case. */
export function catalogFor(catalog, { early = null, old = false } = {}) {
  if (!early && !old) return catalog;
  const ranks = catalog.ranks.filter((r) => !old || OLD_RANKS.includes(r.id)).map((r) => ({ ...r, id: old ? oldRank(r.id) : r.id, units: [] }));
  const opens = {};
  for (const s of catalog.stops) for (const kind of s.units ?? []) {
    const r = rankFrom(Math.min(s.points, early?.[kind] ?? Infinity), ranks);
    if (catalog.prices[kind]) opens[kind] = r.id; else r.units.push(kind);
  }
  const { stops, loop, ...rest } = catalog;
  return { ...rest, ranks, opens, ...(!old && { stops, loop }) };
}

const TOLD = new Set(['welcome', 'answer', 'player', 'catalog', 'found', 'result', 'friend']); // what names a rank; a battle's own messages have ranks of units, which stay

/** `message` as an older app reads it. A new object; what is in it is not changed. */
export function forOldApp(message) {
  if (!TOLD.has(message.type)) return message;
  const walk = (v, key) => {
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v === null || typeof v !== 'object' || key === 'rules' || key === 'catalog') return v;
    const o = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'rank' && Number.isInteger(x) ? oldRank(x) : walk(x, k)]));
    const w = v.rewards;
    if (w) {
      const { stops, loops, roadParts, ...rest } = o.rewards;
      const lost = v.outcome === 'loss' && w.rp?.result > 0; // it knows no points for a defeat and would write "Victory" before them
      o.rewards = { ...rest, ranks: (w.ranks ?? []).filter((id) => OLD_RANKS.includes(id)).map(oldRank), ...(lost && { rp: { result: 0, score: w.rp.result + w.rp.score } }) };
    }
    return o;
  };
  const out = walk(message);
  if (message.type === 'answer' && message.error === 'locked' && message.rank) out.rank = oldRankFrom(message.rank);
  return out;
}
