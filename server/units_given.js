// Schema 11 (#487): units are no longer sold, each is given at its stop. Whoever bought one gets the parts back, once. A migration (db.js MIGRATIONS), in
// the transaction of that. Everything it needs of the game is written out here as it was on 24 December 2026: NEVER import the lists of now.
//
// What the database knows of a purchase: a row of `owned` with its time, as for a unit that was given; not that it was bought, nor its price. So:
//   - bought is what had a price at that time: the defaults of then, or what /admin had published (`published`, in the words of the road). Not the
//     Fox of who has `early` rights: schema 10 gave it to everybody who was here (ranks_15.js);
//   - the price is the one of that time, less what schema 10 gave back already (the Bison: 1 000, of which 500 came back);
//   - the player's own sums are a second witness: all it ever earned (`parts_earned`) and got from the owner (`actions`, player.points) less what it has now
//     and what its camos cost is what its units cost. They are right unless somebody changed the parts by hand in the database.
// The higher of the two is paid: never too little. In the one case the time cannot settle (the Mantis went from 1 000 to 600 on 22 December, and the
// moment that went live is not known) the sums do.
//
// Rank points, units, looks, loadouts and `early` stay as they are; nothing reads `early` any more, it is there for the way back.
// `players.refunded` {units: [kind], parts}: what was paid back. Who has it is done, so twice does no harm; a new player begins with an empty one.
// The page tells it once (RoadNews: in `back`, which an app of before shows too, and `refund` {parts, units}).
// Back to schema 10: tools/db/undo_units_given.sql. It sets `again`: then only units that are not in `units` can have been bought since.

const PRICES = { heavy: 500, atgm: 600, airdefence: 600, raider: 600, howitzer: 600, uav: 600, radar: 600, bomber: 600 };
const MANTIS_UNTIL = Date.parse('2026-12-22T17:40:42Z'), MANTIS_FIRST = 1000; // #379: certainly not live before its commit
const CAMOS = { drybed: 400, patchwork: 600, burnt: 600, rattler: 800, patina: 800, giraffe: 1000, regatta: 1000, nightfall: 1200, jade: 1200, harlequin: 1500, peacock: 1500, koi: 2000, galaxy: 2000, hotrod: 2500, wyvern: 4000 };
const MOST = 2e9; // parts: as players.js MOST_PARTS
const NO_NEWS = { stops: [], loops: 0, parts: 0, units: [], stickers: [], camos: [] };

/** What `kind` cost at time `at` (ms), 0 when it was given. `versions`: what /admin published, [{at, prices}], rising. */
function priceAt(kind, at, versions) {
  const own = versions.findLast((v) => v.at <= at)?.prices?.[kind];
  if (Number.isInteger(own) && own >= 0) return own;
  return kind === 'airdefence' && at < MANTIS_UNTIL ? MANTIS_FIRST : PRICES[kind] ?? 0;
}

/** The migration, with `client` in its transaction. */
export async function unitsGiven(client) {
  const q = async (sql, values) => (await client.query(sql, values)).rows;
  await q('ALTER TABLE players ADD COLUMN IF NOT EXISTS refunded jsonb');
  const versions = (await q("SELECT at, diff->'prices' AS prices FROM published WHERE kind = 'progress' ORDER BY id")).map((v) => ({ at: v.at.getTime(), prices: v.prices }));
  const players = await q(`SELECT p.id, p.parts, p.parts_earned AS earned, p.early IS NOT NULL AS early, p.refunded, p.road_news AS news,
      (SELECT coalesce(json_agg(json_build_array(o.what, o.id, extract(epoch FROM o.since) * 1000) ORDER BY o.since, o.id), '[]') FROM owned o WHERE o.player = p.id AND o.what <> 'sticker') AS own,
      (SELECT coalesce(sum((a.data->'parts'->>'to')::numeric - (a.data->'parts'->>'from')::numeric), 0)::float8 FROM actions a WHERE a.player = p.id AND a.what = 'player.points') AS corrected
    FROM players p WHERE p.refunded IS NULL OR p.refunded ? 'again'`);
  for (const p of players) {
    const done = p.refunded ?? { units: [], parts: 0 };
    const units = p.own.filter(([what]) => what === 'unit').map(([, kind, at]) => ({ kind, price: priceAt(kind, at, versions) }))
      .filter((u) => u.price > 0 && !done.units.includes(u.kind) && !(u.kind === 'raider' && p.early));
    let parts = units.reduce((n, u) => n + u.price, 0);
    // the sums hold for the first time only: after the way back camos may have been bought at other prices
    if (units.length && !p.refunded) parts = Math.max(parts, p.earned + p.corrected - p.parts - p.own.reduce((n, [what, id]) => n + (what === 'camo' ? CAMOS[id] ?? 0 : 0), 0));
    parts = Math.min(parts, Math.max(0, MOST - p.parts));
    const kinds = units.map((u) => u.kind), old = p.news?.refund;
    const news = parts > 0 ? { ...NO_NEWS, ...p.news, back: (p.news?.back ?? 0) + parts, refund: { parts: (old?.parts ?? 0) + parts, units: [...old?.units ?? [], ...kinds] } } : p.news;
    await q('UPDATE players SET parts = parts + $2, refunded = $3, road_news = $4, rev = rev + $5 WHERE id = $1',
      [p.id, parts, JSON.stringify({ units: [...done.units, ...kinds], parts: done.parts + parts }), news && JSON.stringify(news), parts > 0 ? 1 : 0]);
  }
  await q(`ALTER TABLE players ALTER COLUMN refunded SET DEFAULT '{"units": [], "parts": 0}'`);
}
