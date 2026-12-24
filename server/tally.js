// What the control room counts (#460): the days a player was here and what it did with links and challenges (`player_days`), and counts of
// nobody in particular (`day_counts`). The battles themselves are in `plays`, written with the result (server/journey/results.js).
//
// Counting never touches the game: a count is a number in memory, and every EVERY_MS all of them go to the database in one statement each,
// on the side and without the schema's lock (db.query, no transaction). When the database is away they wait, MAX of them at most; what
// comes on top is dropped and only the number of drops is logged. No name, no address.
const EVERY_MS = 10000;
const MAX = 5000; // counts that wait, of each kind
const AGAIN_MS = 30 * 60000; // back within half an hour (a locked phone, a lost connection): the same visit

const format = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam', year: 'numeric', month: '2-digit', day: '2-digit' });
/** The day of `ms` as the owner lives it: '2026-12-23'. */
export const dayOf = (ms) => format.format(ms);

/** Without a database (`db` null) nothing is counted. `now()` in ms. */
export function createTally(db, { now = Date.now, log = () => {}, every = EVERY_MS, max = MAX } = {}) {
  let mine = new Map(), all = new Map(); // key -> {player, day, what, n}
  let dropped = 0, busy = null;
  const last = new Map(); // player -> {at, day}: when it was last seen here, the longest ago first

  function add(map, key, row) {
    const was = map.get(key);
    if (was) was.n += row.n;
    else if (map.size < max) map.set(key, row);
    else dropped += row.n;
  }
  const note = (player, what, n = 1) => { if (db && player) { const day = dayOf(now()); add(mine, `${player}|${day}|${what}`, { player, day, what, n }); } };
  const count = (what, n = 1) => { if (db) { const day = dayOf(now()); add(all, `${day}|${what}`, { day, what, n }); } };

  /** Writes `rows` with `sql`; what fails goes back to wait. The same order everywhere: two servers during a deploy do not lock each other. */
  async function write(map, sql, columns, back) {
    if (!map.size) return;
    const rows = [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
    try { await db.query(sql, columns.map((c) => rows.map(([, r]) => r[c]))); } catch (err) {
      for (const [key, row] of rows) add(back(), key, row);
      log(`counts not stored yet: ${err.code ?? 'no connection'}`, 'counts.waits', { err });
    }
  }

  async function flush() {
    if (!db) return;
    if (busy) { await busy; }
    const a = mine, b = all;
    mine = new Map(); all = new Map();
    busy = (async () => {
      await write(a, `INSERT INTO player_days (player, day, what, n)
        SELECT k.player, k.day, k.what, k.n FROM unnest($1::text[], $2::date[], $3::text[], $4::int[]) AS k (player, day, what, n) JOIN players p ON p.id = k.player
        ON CONFLICT (player, day, what) DO UPDATE SET n = player_days.n + excluded.n`, ['player', 'day', 'what', 'n'], () => mine);
      await write(b, `INSERT INTO day_counts (day, what, n) SELECT * FROM unnest($1::date[], $2::text[], $3::int[])
        ON CONFLICT (day, what) DO UPDATE SET n = day_counts.n + excluded.n`, ['day', 'what', 'n'], () => all);
      if (dropped) { log(`${dropped} counts dropped: too many were waiting`, 'counts.dropped', { n: dropped }); dropped = 0; }
    })();
    try { await busy; } finally { busy = null; }
  }

  const timer = db && setInterval(() => { if (!busy) flush(); }, every);
  timer?.unref();

  return {
    note,
    count,
    /** `player` opened the game or came back to it. */
    visit(player) {
      if (!db || !player) return;
      const at = now(), day = dayOf(at), was = last.get(player);
      if (!was || at - was.at >= AGAIN_MS || was.day !== day) note(player, 'visit');
      last.delete(player);
      last.set(player, { at, day });
      if (last.size > max) last.delete(last.keys().next().value);
    },
    flush,
    async close() { clearInterval(timer); await flush(); },
  };
}
/** Counts nothing: the tests' default. */
export const NO_TALLY = Object.freeze({ note() {}, count() {}, visit() {}, async flush() {}, async close() {} });
