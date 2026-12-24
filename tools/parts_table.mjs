#!/usr/bin/env node
// The parts a player has earned against the camos for sale, at each rank (#487): is there always something to save for? With the numbers of the game itself:
// the battles measured (MEASURED), the rewards, the stops of the road and the prices of the camos. Run it again when one of those changes.
//
//   node tools/parts_table.mjs [--share 0.5]        the share of the battles that is won
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MEASURED, catalogOf, loopStops, rewardOf } from '../src/journey/data/progress.js';
import { CAMOS } from '../src/journey/data/looks.js';
import { RANKS } from '../src/journey/data/ranks.js';

/** One row a rank: {rank, points, battles, fromBattles, fromStops, earned, open: camos for sale, price: together}, at the end of the battle that reaches it. */
export function partsTable(share = 0.5, catalog = catalogOf()) {
  const rows = [], paid = new Set(), sale = CAMOS.filter((c) => c.get.price > 0);
  let rp = 0, battles = 0, won = 0, fromBattles = 0, fromStops = 0, loopAt = 0;
  const pay = () => {
    for (const s of catalog.stops) if (s.points <= rp && !paid.has(s.id)) { paid.add(s.id); fromStops += s.parts ?? 0; }
    const loop = loopStops(rp, loopAt, catalog.loop);
    loopAt = loop.loopAt; fromStops += loop.n * catalog.loop.parts;
  };
  pay();
  for (const r of catalog.ranks) {
    while (rp < r.points) {
      battles++;
      const win = Math.floor(battles * share + 1e-9) > won, what = win ? 'win' : 'loss';
      if (win) won++;
      const got = rewardOf({ outcome: what, reason: 'buildings', me: { damage: MEASURED[what] } }, catalog.rewards, 'person');
      rp += got.rp.result + got.rp.score; fromBattles += got.parts;
      pay();
    }
    const open = sale.filter((c) => c.get.from <= r.id);
    rows.push({ rank: RANKS[r.id - 1].name, points: r.points, battles, fromBattles, fromStops, earned: fromBattles + fromStops, open: open.length, price: open.reduce((n, c) => n + c.get.price, 0) });
  }
  return rows;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf('--share'), rows = partsTable(i > 0 ? Number(process.argv[i + 1]) : 0.5);
  console.log('| Rank | RP | Battles | Parts of battles | Parts of stops | Earned together | Camos for sale | Their price together |\n|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const r of rows) console.log(`| ${Object.values(r).join(' | ')} |`);
}
