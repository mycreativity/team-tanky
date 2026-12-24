// Schema 10 (#452): ten ranks become fifteen, and the rank road begins. A migration (db.js MIGRATIONS), in the transaction of that. Everything it
// needs of the game is written out here as it was on 23 December 2026: NEVER import the lists of now, they go on changing and this may not.
//
// What it does (wiki: Spec-2026-12-23-rank-road, 8 and 9):
//   1. what a player had a right to under the ten ranks and had not fetched yet (it was away) becomes its own: units, camos and insignia;
//   2. `early`: from how many rank points each unit is open to who is here already, given or for sale, as it was;
//   3. who has a unit that costs less from now on gets the difference back (the Bison: 500);
//   4. every rank that is stored as a number goes from 1..10 to 1..15: the computer's people, and the results (they are shown again);
//   6. `counts`, for the deeds of #472: enemy HQs that fell, from `plays`; battles won with a unit, from the game log as far as it names the battle (#460);
//   5. what /admin published on the ten ranks is written in the words of the road; the original stays beside it (`ten`).
// Rank points stay. The stops a player is past are not paid here but at its next hello (journey/players.js change), by the table of that moment
// and in one go (`road` -1: nothing was settled yet); the server shows it once (RoadNews).
//
// Twice does no harm: `published.ten` says that 4 and 5 were done, `players.early` that 1 to 3 were done for that player.
// Back to schema 9: tools/db/undo_ranks_15.sql.

/** The number of each of the ten ranks among the fifteen. */
export const FROM_TEN = Object.freeze([1, 3, 4, 6, 7, 8, 10, 11, 13, 15]);

// --- the ten ranks (src/journey/data/progress.js and looks.js of then)
const TEN = {
  rewards: { win: 20, draw: 10, rpPer: 900, partsPer: 30 },
  points: { 2: 100, 3: 350, 4: 900, 5: 2000, 6: 3500, 7: 5500, 8: 8000, 9: 12000, 10: 17000 },
  opens: { buggy: 1, mortar: 1, lynx: 1, light: 1, laser: 1, artillery: 5, breaker: 5, heavy: 1, howitzer: 1, airdefence: 1, atgm: 1, uav: 1, bomber: 1, radar: 1, raider: 1 },
  prices: { howitzer: 600, heavy: 1000, airdefence: 600, atgm: 600, uav: 600, bomber: 600, radar: 600, buggy: 0, mortar: 0, lynx: 0, light: 0, laser: 0, artillery: 0, breaker: 0, raider: 0 },
};
/** The looks that stand on the road now, by their old rule. The other ones are deeds as before. */
const LOOKS = [
  ['sticker', 'chevrons', 'rank', 2], ['sticker', 'binoculars', 'rank', 3], ['sticker', 'shell', 'battles', 35], ['sticker', 'wolf', 'rank', 4], ['sticker', 'cannons', 'won', 42],
  ['sticker', 'scorpion', 'rank', 5], ['sticker', 'grenade', 'destroyed', 3200], ['sticker', 'fist', 'rank', 6], ['sticker', 'bayonet', 'battles', 285], ['sticker', 'map', 'battles', 355],
  ['sticker', 'medal', 'rank', 7], ['sticker', 'radar', 'destroyed', 7050], ['sticker', 'tank', 'battles', 450], ['sticker', 'eagle', 'rank', 8], ['sticker', 'moonwolf', 'battles', 650],
  ['sticker', 'bat', 'won', 345], ['sticker', 'goggles', 'won', 385], ['sticker', 'lion', 'rank', 9], ['sticker', 'laurel', 'won', 450], ['sticker', 'gunship', 'battles', 950],
  ['sticker', 'phoenix', 'won', 500], ['sticker', 'crown', 'rank', 10], ['sticker', 'knight', 'destroyed', 22100], ['sticker', 'samurai', 'won', 700], ['sticker', 'griffin', 'battles', 1600],
  ['sticker', 'goldeagle', 'won', 850],
  ['camo', 'desert', 'rank', 2], ['camo', 'fleck', 'battles', 20], ['camo', 'snow', 'rank', 3], ['camo', 'city', 'won', 25], ['camo', 'swamp', 'rank', 4], ['camo', 'dune', 'battles', 100],
  ['camo', 'arctic', 'won', 70], ['camo', 'rust', 'battles', 210], ['camo', 'splinter', 'battles', 230], ['camo', 'hive', 'won', 140], ['camo', 'shadow', 'rank', 7], ['camo', 'navy', 'won', 215],
  ['camo', 'carbon', 'destroyed', 8850], ['camo', 'lava', 'destroyed', 17000], ['camo', 'glacier', 'battles', 1050], ['camo', 'tiger', 'won', 650], ['camo', 'royal', 'battles', 1600],
  ['camo', 'blood', 'battles', 1800], ['camo', 'gold', 'won', 1000],
];

// --- the road as it came with this schema
/** The stop of each of the ten ranks. */
const STOP_OF = ['rookie', 'corporal', 'sergeant', 'marine', 'commander', 'lieutenant', 'captain', 'spy', 'colonel', 'general'];
const NEW_RANKS = ['gunner', 'demolisher', 'ace', 'major', 'brigadier'];
const LADDER = ['gunner', 'corporal', 'sergeant', 'demolisher', 'marine', 'commander', 'lieutenant', 'ace', 'captain', 'spy', 'major', 'colonel', 'brigadier', 'general']; // rising; before them the Rookie, at 0
const FIRST_UNITS = ['buggy', 'light', 'mortar']; // what a new player gets: at the first stop and free, whatever was published
const MOST = 1e7; // points
const PRICES = { ...TEN.prices, heavy: 500, raider: 600 };
const ROAD = { // with the ten camos of #472, which came in the same release: they took the place of parts, and three stops moved for them
  'parts-20': 20, gunner: 40, chevrons: 70, corporal: 100, 'parts-150': 150, shell: 200, swamp: 260, binoculars: 310, sergeant: 350, 'parts-410': 410,
  cannons: 470, 'parts-530': 530, demolisher: 600, grenade: 660, shadow: 740, wolf: 820, marine: 900, bayonet: 1050, drizzle: 1250, 'parts-1650': 1450,
  dune: 1650, scorpion: 1850, commander: 2000, 'parts-2250': 2250, tank: 2550, fox: 2850, arrowhead: 3070, fist: 3290, lieutenant: 3500, map: 3700, chart: 3950,
  gunship: 4220, ace: 4500, goggles: 4700, fjord: 4960, medal: 5230, captain: 5500, radar: 5900, reptile: 6350, 'parts-7200': 6800, hive: 7200, eagle: 7600,
  spy: 8000, bat: 8350, frostbite: 8750, moonwolf: 9150, 'parts-9550': 9550, major: 10000, laurel: 10400, thunder: 10800, lion: 11200, lava: 11600,
  colonel: 12000, 'parts-12400': 12400, knight: 12800, magma: 13200, phoenix: 13650, 'parts-14050': 14050, brigadier: 14500, griffin: 14900, ghostfire: 15300,
  samurai: 15700, onyx: 16100, crown: 16550, general: 17000,
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** What a server of the ten ranks took: [least, most]. */
const TOOK = { 'rewards.win': [0, 1000], 'rewards.draw': [0, 1000], rewards: [1, 1e7], points: [1, 1e7], opens: [0, 10], prices: [0, 1e6] };
/** The numbers of `diff` that a server of the ten ranks would have used, over its defaults. */
function tenOf(diff) {
  const t = structuredClone(TEN);
  for (const [group, values] of Object.entries(isObj(diff) ? diff : {})) if (Object.hasOwn(t, group) && isObj(values)) for (const [k, v] of Object.entries(values)) {
    const [min, max] = TOOK[`${group}.${k}`] ?? TOOK[group];
    if (Object.hasOwn(t[group], k) && Number.isInteger(v) && v >= min && v <= max) t[group][k] = v;
  }
  return t;
}
/** The rank points of rank `id` of the ten. */
const pointsAt = (ten, id) => (id <= 1 ? 0 : ten.points[id] ?? Infinity);

/**
 * What was published for the ten ranks, `diff`, in the words of the road. A rank's points go to the same rank; the stops and the new ranks between
 * two of the ten move along in proportion. The rates of the rank points were changed against a slower pace: they keep their ratio to the
 * default of then (a win at 25 in place of 20 becomes 63 in place of 50). Prices, damage a part and the rank that opens a unit are taken over.
 * It is always a road that /admin takes (checkTuning of now): the three units of a new player stay at the first stop and free, as the Lynx and the
 * Gecko are no longer there to be given; and ranks that lie too close for the new ones between them get room by moving the lower ones down, so
 * nobody falls in rank (up only when there is no room below).
 */
export function toRoad(diff) {
  const ten = tenOf(diff), out = {};
  const has = (group, k) => isObj(diff?.[group]) && Object.hasOwn(diff[group], k) && ten[group][k] === diff[group][k] && ten[group][k] !== TEN[group][k];
  const set = (group, k, v) => { (out[group] ??= {})[k] = v; };
  const { rewards: r } = ten;
  if (has('rewards', 'partsPer')) set('rewards', 'partsPer', r.partsPer);
  if (has('rewards', 'rpPer')) set('rewards', 'rpPer', Math.max(1, Math.round(r.rpPer / 9)));
  if (has('rewards', 'win') || has('rewards', 'draw')) {
    const win = Math.min(1000, Math.round(r.win * 2.5)), draw = Math.min(win, r.draw * 3);
    Object.assign(out.rewards ??= {}, { win, draw, loss: Math.min(20, draw), ...(win < 10 && { leftWin: win }) });
  }
  for (const k of Object.keys(TEN.prices)) {
    if (FIRST_UNITS.includes(k)) continue;
    if (has('prices', k)) set('prices', k, ten.prices[k]);
    if (has('opens', k)) set('opens', k, STOP_OF[ten.opens[k] - 1] ?? '');
  }
  if (Object.keys(TEN.points).some((id) => has('points', id))) {
    const at = {};
    for (const [stop, p] of Object.entries(ROAD)) {
      let id = 10;
      while (id > 1 && pointsAt(TEN, id) > p) id--;
      const from = pointsAt(TEN, id), a = pointsAt(ten, id);
      let to = a;
      if (p > from) {
        const b = pointsAt(ten, id + 1);
        to = a + Math.round(((p - from) * (b - a)) / (pointsAt(TEN, id + 1) - from));
        if (NEW_RANKS.includes(stop)) to = Math.max(a + 1, Math.min(b - 1, to));
      }
      at[stop] = Math.max(1, Math.min(MOST, to));
    }
    for (let i = LADDER.length - 2; i >= 0; i--) at[LADDER[i]] = Math.max(1, Math.min(at[LADDER[i]], at[LADDER[i + 1]] - 1));
    for (let i = 1; i < LADDER.length; i++) at[LADDER[i]] = Math.max(at[LADDER[i]], at[LADDER[i - 1]] + 1);
    for (const [stop, p] of Object.entries(ROAD)) if (at[stop] !== p) set('points', stop, at[stop]);
  }
  return out;
}

/** The migration, with `client` in its transaction. */
export async function ranks15(client) {
  const q = async (sql, values) => (await client.query(sql, values)).rows;
  await q(`ALTER TABLE players ADD COLUMN IF NOT EXISTS stops jsonb NOT NULL DEFAULT '[]', ADD COLUMN IF NOT EXISTS loop_at integer NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS road integer NOT NULL DEFAULT -1,
    ADD COLUMN IF NOT EXISTS early jsonb, ADD COLUMN IF NOT EXISTS road_news jsonb, ADD COLUMN IF NOT EXISTS counts jsonb`);
  const [{ done }] = await q("SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'published' AND column_name = 'ten') AS done");
  if (!done) await q('ALTER TABLE published ADD COLUMN ten jsonb');

  // what counted until now: the newest version
  const versions = await q("SELECT id, diff, ten FROM published WHERE kind = 'progress' ORDER BY id");
  const last = versions.at(-1), ten = tenOf(last?.ten ?? last?.diff), road = toRoad(last?.ten ?? last?.diff);

  // 6. what is counted from now on, for the past; not against the computer by choice, and no win by a leaver before 3 minutes
  await q(`WITH real AS (SELECT * FROM plays WHERE vs <> 'computer'),
      fell AS (SELECT player, count(*) AS n FROM real WHERE outcome IN ('win', 'draw') AND reason = 'buildings' GROUP BY player),
      bought AS (SELECT DISTINCT r.player, r.battle, u.kind FROM real r JOIN games g ON g.battle = r.battle
        CROSS JOIN LATERAL (SELECT g.record->'sides'->(r.side::int)->'bought' AS b) x
        CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(x.b) = 'object' THEN x.b ELSE '{}' END) AS u (kind, n)
        WHERE r.outcome = 'win' AND (r.reason IS DISTINCT FROM 'left' OR r.seconds >= 180) AND u.n NOT IN ('0', 'null')),
      won AS (SELECT player, jsonb_object_agg(kind, n) AS w FROM (SELECT player, kind, count(*) AS n FROM bought GROUP BY player, kind) k GROUP BY player)
    UPDATE players p SET counts = jsonb_build_object('hqs', coalesce(fell.n, 0), 'wonWith', coalesce(won.w, '{}'))
      FROM players x LEFT JOIN fell ON fell.player = x.id LEFT JOIN won ON won.player = x.id WHERE x.id = p.id AND p.counts IS NULL`);

  // 1. what was open already
  const rights = LOOKS.map(([what, id, by, need]) => (by === 'rank' ? [what, id, 'rp', pointsAt(ten, need)] : [what, id, by, need]));
  for (const [kind, rank] of Object.entries(ten.opens)) if (rank > 0 && !ten.prices[kind]) rights.push(['unit', kind, 'rp', pointsAt(ten, rank)]);
  rights.push(['unit', 'raider', 'rp', 0]); // the Fox (#429) was free for everybody on the last day of the ten ranks: who is here has it, whatever /admin had made of it
  await q(`WITH fresh AS (
      INSERT INTO owned (player, what, id, since)
        SELECT p.id, r.what, r.id, now() FROM players p JOIN unnest($1::text[], $2::text[], $3::text[], $4::bigint[]) AS r (what, id, by, need)
          ON CASE r.by WHEN 'rp' THEN p.rp WHEN 'battles' THEN p.battles WHEN 'won' THEN p.won ELSE p.destroyed END >= r.need
        WHERE p.early IS NULL
      ON CONFLICT DO NOTHING RETURNING player, what)
    UPDATE players p SET news_loadout = p.news_loadout OR f.unit, news_look = p.news_look OR f.look
      FROM (SELECT player, bool_or(what = 'unit') AS unit, bool_or(what <> 'unit') AS look FROM fresh GROUP BY player) f WHERE p.id = f.player`,
  [0, 1, 2, 3].map((k) => rights.map((r) => r[k])));

  // 3. parts back for a unit that costs less now; not for the first three: whoever began before they had a price got them free
  const cheaper = Object.keys(TEN.prices).filter((k) => !FIRST_UNITS.includes(k)).map((k) => [k, ten.prices[k] - (road.prices?.[k] ?? PRICES[k])]).filter(([, less]) => less > 0);
  await q(`UPDATE players p SET parts = least(p.parts::bigint + b.back, greatest(p.parts, 2000000000)),
      road_news = coalesce(p.road_news, '{"stops": [], "loops": 0, "parts": 0, "units": [], "stickers": [], "camos": []}') || jsonb_build_object('back', b.back)
    FROM (SELECT o.player, sum(c.less) AS back FROM owned o JOIN unnest($1::text[], $2::bigint[]) AS c (kind, less) ON o.what = 'unit' AND o.id = c.kind GROUP BY o.player) b
    WHERE p.id = b.player AND p.early IS NULL`, [cheaper.map(([k]) => k), cheaper.map(([, less]) => less)]);

  // 2. the rights of who is here already; the last of the three, as it says that they were done
  const early = Object.fromEntries(Object.entries(ten.opens).filter(([, rank]) => rank > 0).map(([kind, rank]) => [kind, pointsAt(ten, rank)]).filter(([kind, points]) => points > 0 || ten.prices[kind] > 0));
  await q('UPDATE players SET early = $1 WHERE early IS NULL', [JSON.stringify(early)]);
  if (done) return;

  // 4. ranks that are stored
  const number = (x) => `CASE WHEN jsonb_typeof(${x}) = 'number' AND (${x})::numeric IN (1, 2, 3, 4, 5, 6, 7, 8, 9, 10) THEN to_jsonb(('{${FROM_TEN.join(',')}}'::int[])[(${x})::numeric::int]) ELSE ${x} END`;
  const put = (at, path) => `coalesce(jsonb_set(${at}, '{${path.join(',')}}', ${number(`${path.reduce((x, k) => `${x}->'${k}'`, 'r')}`)}, false), ${at})`;
  await q(`UPDATE computers SET rank = ('{${FROM_TEN.join(',')}}'::int[])[rank] WHERE rank BETWEEN 1 AND 10`);
  // one UPDATE for all of it: every row is written once
  const list = `CASE WHEN jsonb_typeof(r->'ranks') = 'array' THEN (SELECT coalesce(jsonb_agg(${number('e.v')} ORDER BY e.n), '[]') FROM jsonb_array_elements(r->'ranks') WITH ORDINALITY AS e (v, n)) ELSE r->'ranks' END`;
  await q(`UPDATE results SET result = (SELECT ${put('r', ['foe', 'rank'])} FROM (SELECT result AS r) x),
    rewards = CASE WHEN jsonb_typeof(rewards) = 'object' THEN (SELECT coalesce(jsonb_set(o, '{ranks}', l, false), o) FROM (SELECT ${put(put('r', ['before', 'rank']), ['after', 'rank'])} AS o, ${list} AS l FROM (SELECT rewards AS r) x) y) ELSE rewards END`);

  // 5. what /admin published
  for (const v of versions) await q("UPDATE published SET ten = diff, diff = $2 WHERE kind = 'progress' AND id = $1", [v.id, JSON.stringify(toRoad(v.diff))]);
}
