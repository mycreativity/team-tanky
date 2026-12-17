// The numbers of a player's progress (#268): the defaults of ranks, prices and rewards, and the sums on them. Pure, shared by the page
// and the server. The server decides: it sends its values as `catalog` (the welcome, and the push 'catalog' from #270) and the screens
// read only that; these are the defaults it starts from.
//   Catalog {rev, ranks: [{id, points, units, stickers, camos}], prices: {kind: parts}, rewards: {win, draw, rpPer, partsPer}}
// A catalog names only kinds the game has (src/sim/kinds.js). The design also gives the Rhino (rank 5) and sells the Heron and the
// Mantis: they are named below under the kind they are expected to get and come into the catalog by themselves once the kind exists. A
// player who passed rank 5 before that gets the Rhino then (server/journey/players.js settle).
// The Mule ('salvage') is in no list: everybody has it, it takes no place and is never in `units`.

import { isKind } from '../../sim/kinds.js';
import { STICKERS, CAMOS, looksAtRank, lookMet } from './looks.js';

export const MULE = 'salvage';
export const LOADOUT_PLACES = 6;

export const PROGRESS = {
  ranks: [ // src/journey/data/ranks.js has their names
    { id: 1, points: 0, units: ['buggy', 'mortar', 'lynx', 'light'] }, // a new player: Hare, Beetle, Lynx and Jackal (J04a), in this order in the loadout
    { id: 2, points: 100, units: [] },
    { id: 3, points: 350, units: [] },
    { id: 4, points: 900, units: [] },
    { id: 5, points: 2000, units: ['artillery', 'rhino'] },
    { id: 6, points: 3500, units: [] },
    { id: 7, points: 5500, units: [] },
    { id: 8, points: 8000, units: [] },
    { id: 9, points: 12000, units: [] },
    { id: 10, points: 17000, units: [] },
  ],
  prices: { heron: 600, heavy: 1000, mantis: 1000 }, // parts
  // `win` and `draw`: rank points; `rpPer` and `partsPer`: damage done for one rank point and for one part. Those two are the example
  // of J10a (12.4K damage: 5 points, 124 parts) until #270 has measured real battles.
  rewards: { win: 20, draw: 10, rpPer: 2500, partsPer: 100 },
};

/** The catalog for `values` (PROGRESS, or that with the server's changes): only kinds that exist, and the looks of each rank. */
export function catalogOf(values = PROGRESS, rev = 1) {
  const real = (kind) => isKind(kind) && kind !== MULE;
  return {
    rev,
    ranks: values.ranks.map((r) => ({ id: r.id, points: r.points, units: r.units.filter(real), stickers: looksAtRank(STICKERS, r.id), camos: looksAtRank(CAMOS, r.id) })),
    prices: Object.fromEntries(Object.entries(values.prices).filter(([kind]) => real(kind))),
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
