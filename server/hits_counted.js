// Schema 12 (#496): hits landed and hits taken are kept per player from the first battle on, for what #484 unlocks. A migration (db.js MIGRATIONS):
// filled once from the results that are still there (the last 50 seen ones per player, and the unseen), as the live count does it
// (src/journey/data/progress.js rewardOf): not against the computer by choice. `me.hits` are the player's shots that landed, `foe.hits` the other's.
// Units built are not in a result, so they start at 0. Who has `hits` is done: twice does no harm.
// Back to schema 11: tools/db/undo_hits_counted.sql.

const sum = (who) => `sum(CASE WHEN jsonb_typeof(result->'${who}'->'hits') = 'number' THEN greatest(floor((result->'${who}'->>'hits')::numeric), 0) ELSE 0 END)::bigint`;

export async function hitsCounted(client) {
  await client.query(`WITH h AS (SELECT player, ${sum('me')} AS hits, ${sum('foe')} AS taken FROM results WHERE vs <> 'computer' GROUP BY player)
    UPDATE players p SET counts = coalesce(p.counts, '{}') || jsonb_build_object('hits', coalesce(h.hits, 0), 'hitsTaken', coalesce(h.taken, 0), 'built', 0)
    FROM players x LEFT JOIN h ON h.player = x.id WHERE x.id = p.id AND NOT coalesce(p.counts ? 'hits', false)`);
}
