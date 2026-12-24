// The server's one database (#333): PostgreSQL, reached with DATABASE_URL. Players, results, the game log and what /admin publishes.
//
//   - Every change is a transaction() that takes ONE lock for the whole schema first. So all writes come after each other, also those of
//     the old and the new server during a deploy, and "look first, then write" (a free name, a result only once) is safe.
//   - A transaction inside another one is part of it: the connection travels along in AsyncLocalStorage.
//   - The first use brings the schema up to date (MIGRATIONS, under the same lock). When the database cannot be reached that use fails and
//     the next one tries again: the server starts and runs without it, and recovers by itself.
//   - The match loop never waits for any of this.
import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { ranks15 } from './ranks_15.js';
import { unitsGiven } from './units_given.js';
import { hitsCounted } from './hits_counted.js';

const LOCK = 333; // pg_advisory_xact_lock(LOCK, the schema)
const POOL = 5; // the database server is shared by every app on jarvis (100 connections)
const CONNECT_MS = 3000;
const STATEMENT_MS = 5000;
const AGAIN_MS = 1000; // after a first use that failed: until then every use fails at once

/** Schema version n is the first n of these, SQL or a function of the client. Never change one that has been live; add one. */
export const MIGRATIONS = [
  `CREATE TABLE players (
     id text PRIMARY KEY,
     rev integer NOT NULL DEFAULT 1,
     name text NOT NULL,
     name_key text NOT NULL UNIQUE,
     setup text NOT NULL CHECK (setup IN ('name', 'look', 'done')),
     rp integer NOT NULL DEFAULT 0 CHECK (rp >= 0),
     parts integer NOT NULL DEFAULT 0 CHECK (parts >= 0),
     loadout jsonb NOT NULL,
     sticker text NOT NULL,
     camo text NOT NULL,
     sticker_colour text,
     settings jsonb NOT NULL DEFAULT '{}',
     battles integer NOT NULL DEFAULT 0,
     won integer NOT NULL DEFAULT 0,
     destroyed integer NOT NULL DEFAULT 0,
     parts_earned integer NOT NULL DEFAULT 0,
     last_parts jsonb NOT NULL DEFAULT '[]',
     news_loadout boolean NOT NULL DEFAULT false,
     news_look boolean NOT NULL DEFAULT false,
     account text,
     created timestamptz NOT NULL,
     changed timestamptz NOT NULL
   );
   CREATE TABLE tokens (
     hash text PRIMARY KEY,
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     created timestamptz NOT NULL,
     seen timestamptz NOT NULL
   );
   CREATE INDEX tokens_player ON tokens (player);
   CREATE TABLE owned (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     what text NOT NULL CHECK (what IN ('unit', 'sticker', 'camo')),
     id text NOT NULL,
     since timestamptz NOT NULL,
     PRIMARY KEY (player, what, id)
   );
   CREATE TABLE results (
     battle text NOT NULL,
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     at timestamptz NOT NULL,
     vs text NOT NULL CHECK (vs IN ('person', 'stand-in', 'computer')),
     foe text NOT NULL,
     result jsonb NOT NULL,
     rewards jsonb,
     seen timestamptz,
     PRIMARY KEY (player, battle)
   );
   CREATE TABLE computers (
     name_key text PRIMARY KEY,
     name text NOT NULL,
     rank integer NOT NULL,
     sticker text NOT NULL,
     camo text NOT NULL
   );
   CREATE TABLE games (
     id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     ended timestamptz,
     record jsonb NOT NULL
   );
   CREATE TABLE published (
     kind text NOT NULL CHECK (kind IN ('rules', 'progress')),
     id integer NOT NULL,
     at timestamptz NOT NULL,
     note text NOT NULL,
     money_scale integer NOT NULL,
     diff jsonb NOT NULL,
     PRIMARY KEY (kind, id)
   );
   CREATE TABLE imports (
     source text PRIMARY KEY,
     at timestamptz NOT NULL DEFAULT now(),
     counts jsonb NOT NULL
   );`,
  // #384: how fast each battle ran on each phone (server/speed_log.js).
  `CREATE TABLE speeds (
     battle text NOT NULL,
     side smallint NOT NULL CHECK (side IN (0, 1)),
     at timestamptz NOT NULL,
     level text NOT NULL,
     fps real NOT NULL,
     low_fps real,
     under30 integer,
     boom_fps real,
     record jsonb NOT NULL,
     PRIMARY KEY (battle, side)
   );
   CREATE INDEX speeds_at ON speeds (at);`,
  // #393: friends by link, and challenges (server/journey/friends.js).
  `ALTER TABLE players ADD COLUMN seen timestamptz;
   CREATE TABLE invites (
     player text PRIMARY KEY REFERENCES players (id) ON DELETE CASCADE,
     code text NOT NULL UNIQUE,
     created timestamptz NOT NULL
   );
   CREATE TABLE friends (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     friend text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     since timestamptz NOT NULL,
     PRIMARY KEY (player, friend)
   );
   CREATE INDEX friends_friend ON friends (friend);
   CREATE TABLE unfriended (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     other text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     PRIMARY KEY (player, other)
   );
   CREATE INDEX unfriended_other ON unfriended (other);
   CREATE TABLE challenges (
     a text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     b text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     by text NOT NULL,
     yes_by text NOT NULL,
     yes_at timestamptz NOT NULL,
     PRIMARY KEY (a, b),
     CHECK (a < b)
   );
   CREATE INDEX challenges_b ON challenges (b);`,
  // #354: the score between a player and each opponent (server/journey/results.js). `foe`: a player's id for a person, the name key for one
  // of the computer's people, 'computer:' and the name key for the computer the player chose (an id has a '-' and a name never has '-' or
  // ':', so none of the three can meet). Filled once from the results that are still
  // there: two people by the two rows of their battle, the computer by the name in them; a battle the server ended does not count, nor one
  // that both lost (both walked away: their two scores could not agree).
  `CREATE TABLE scores (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     foe text NOT NULL,
     won integer NOT NULL DEFAULT 0,
     lost integer NOT NULL DEFAULT 0,
     drawn integer NOT NULL DEFAULT 0,
     PRIMARY KEY (player, foe)
   );
   INSERT INTO scores (player, foe, won, lost, drawn)
     SELECT r.player, coalesce(o.player, CASE r.vs WHEN 'computer' THEN 'computer:' ELSE '' END || lower(r.foe)),
       count(*) FILTER (WHERE r.result->>'outcome' = 'win'),
       count(*) FILTER (WHERE r.result->>'outcome' = 'loss'),
       count(*) FILTER (WHERE r.result->>'outcome' = 'draw')
     FROM results r LEFT JOIN results o ON r.vs = 'person' AND o.battle = r.battle AND o.player <> r.player
     WHERE r.result->>'reason' IS DISTINCT FROM 'server' AND (r.vs <> 'person' OR o.player IS NOT NULL)
       AND NOT coalesce(r.result->>'outcome' = 'loss' AND o.result->>'outcome' = 'loss', false)
     GROUP BY 1, 2;`,
  // #445: how fast the hangar ran on each phone, one row a visit (server/speed_log.js). No battle, no player: nothing to tie it to one.
  `CREATE TABLE hangar_speeds (
     id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     at timestamptz NOT NULL,
     fps real,
     open_fps real,
     record jsonb NOT NULL
   );
   CREATE INDEX hangar_speeds_at ON hangar_speeds (at);`,
  // #460: what the control room (/admin) counts. `plays`: one row per player per battle for as long as the player exists (`results` keeps
  // the last 50; `rp`: the rank points after it, `points`: what it earned), filled once from the results that are still there. `player_days` and `day_counts`: server/tally.js. A battle in `games`
  // now says which one it was and on what release and version of the rules it ran.
  `CREATE TABLE plays (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     battle text NOT NULL,
     at timestamptz NOT NULL,
     side smallint,
     vs text NOT NULL,
     outcome text NOT NULL,
     reason text,
     seconds integer NOT NULL,
     waited integer,
     direct boolean NOT NULL DEFAULT false,
     rp integer,
     points integer,
     PRIMARY KEY (player, battle)
   );
   CREATE INDEX plays_at ON plays (at);
   CREATE INDEX plays_battle ON plays (battle);
   INSERT INTO plays (player, battle, at, vs, outcome, reason, seconds, rp, points)
     SELECT player, battle, at, vs, coalesce(result->>'outcome', 'draw'), result->>'reason', coalesce(round((result->>'seconds')::numeric), 0),
       (rewards->'after'->>'rp')::numeric, (rewards->'after'->>'rp')::numeric - (rewards->'before'->>'rp')::numeric FROM results;
   CREATE TABLE player_days (
     player text NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     day date NOT NULL,
     what text NOT NULL,
     n integer NOT NULL,
     PRIMARY KEY (player, day, what)
   );
   CREATE INDEX player_days_day ON player_days (day);
   CREATE TABLE day_counts (
     day date NOT NULL,
     what text NOT NULL,
     n integer NOT NULL,
     PRIMARY KEY (day, what)
   );
   ALTER TABLE players ADD COLUMN invited_by text REFERENCES players (id) ON DELETE SET NULL;
   CREATE INDEX players_invited_by ON players (invited_by);
   ALTER TABLE games ADD COLUMN battle text, ADD COLUMN release text, ADD COLUMN rules integer;
   CREATE INDEX games_battle ON games (battle);`,
  // #464: the log of the server and the crashes of the app, both of fixed fields without a player (server/log_lines.js, src/perf/crash_record.js)
  // and gone after 30 days (server/log_book.js). `marks`: what the owner called solved, or does not want to hear of for a while.
  // `actions`: the change log, everything done in the control room with its reason (server/admin_act.js); what was published is in `published`.
  `CREATE TABLE logs (
     id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     at timestamptz NOT NULL,
     level text NOT NULL CHECK (level IN ('info', 'warning', 'error')),
     part text NOT NULL,
     what text NOT NULL,
     battle text,
     release text,
     data jsonb NOT NULL
   );
   CREATE INDEX logs_at ON logs (at);
   CREATE INDEX logs_battle ON logs (battle) WHERE battle IS NOT NULL;
   CREATE TABLE crashes (
     id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     at timestamptz NOT NULL,
     cause text NOT NULL,
     battle text,
     release text,
     record jsonb NOT NULL
   );
   CREATE INDEX crashes_at ON crashes (at);
   CREATE TABLE marks (
     subject text PRIMARY KEY,
     state text NOT NULL CHECK (state IN ('solved', 'muted')),
     at timestamptz NOT NULL,
     until timestamptz
   );
   CREATE TABLE actions (
     id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     at timestamptz NOT NULL,
     what text NOT NULL,
     subject text NOT NULL,
     player text,
     reason text NOT NULL,
     data jsonb NOT NULL
   );
   CREATE INDEX actions_at ON actions (at);
   CREATE INDEX actions_player ON actions (player) WHERE player IS NOT NULL;`,
  // #465: what the hourly check found (server/alerts.js), what the owner set in the control room, when each release first ran,
  // and the version its app says (src/perf/page_facts.js).
  `CREATE TABLE alerts (
     id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
     subject text NOT NULL,
     rule text NOT NULL,
     opened timestamptz NOT NULL,
     seen timestamptz NOT NULL,
     closed timestamptz,
     how text CHECK (how IN ('solved', 'gone')),
     data jsonb NOT NULL
   );
   CREATE UNIQUE INDEX alerts_open ON alerts (subject) WHERE closed IS NULL;
   CREATE TABLE settings (
     key text PRIMARY KEY,
     at timestamptz NOT NULL,
     value jsonb NOT NULL
   );
   CREATE TABLE releases (
     id text PRIMARY KEY,
     at timestamptz NOT NULL,
     app text
   );
   CREATE INDEX games_ended ON games (ended);
   INSERT INTO releases (id, at) SELECT release, min(ended) FROM games WHERE release IS NOT NULL AND release <> 'dev' AND ended IS NOT NULL GROUP BY release;`,
  // #466: until when a player is not in battles with people (server/journey/player_acts.js).
  'ALTER TABLE players ADD COLUMN paused_until timestamptz;',
  // #452: fifteen ranks and the rank road.
  ranks15,
  // #487: units are given, not sold; what was paid for them comes back.
  unitsGiven,
  // #496: hits landed and taken per player, from the results that are still there.
  hitsCounted,
  // #484: what each of the computer's people destroyed in its rank and when it last fought {rank, n, at}, as `counts.look` of a player; null: not met since
  // (server/journey/results.js createComputers begins it). Schema 13; back to 12: tools/db/undo_computer_looks.sql.
  'ALTER TABLE computers ADD COLUMN look jsonb;',
];

/** Whether `err` is a unique value that exists already. */
export const isTaken = (err) => err?.code === '23505';

/**
 * The database at `url`; nothing is connected yet.
 * {query(text, values) -> rows, transaction(fn), ready(), settled(), close()}.
 */
export function openDb(url, { log = () => {}, migrations = MIGRATIONS } = {}) {
  const pool = new pg.Pool({
    connectionString: url, max: POOL, connectionTimeoutMillis: CONNECT_MS, idleTimeoutMillis: 30000, keepAlive: true, application_name: 'wolfram-valley',
    statement_timeout: STATEMENT_MS, query_timeout: STATEMENT_MS + 1000, idle_in_transaction_session_timeout: 10000,
  });
  let say = log;
  pool.on('error', (err) => say(`database: a connection was lost: ${err.message}`, 'database.lost', { err }));
  pool.on('connect', (client) => client.on('error', () => {})); // lost while in use: its query fails, the process must not
  const inside = new AsyncLocalStorage();
  const work = new Set();
  let opening = null, closed = false;

  function track(promise) {
    work.add(promise);
    const done = () => work.delete(promise);
    promise.then(done, done);
    return promise;
  }

  async function run(fn, client = null) {
    const own = client; // the caller's: it ends it
    client ??= await pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1, hashtext(current_schema()))', [LOCK]);
      const out = await inside.run(client, fn);
      await client.query('COMMIT');
      return out;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { broken = true; }
      throw err;
    } finally { if (!own) client.release(broken); }
  }

  /**
   * On a connection of its own, without the limits on a statement: a change to every row takes as long as it takes (#452). A pool's client
   * cannot do it: `query_timeout` is fixed when it is made.
   */
  async function migrate() {
    const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: CONNECT_MS, keepAlive: true, application_name: 'wolfram-valley' });
    client.on('error', () => {}); // its query fails, the process must not
    try { await client.connect(); await schema(client); } finally { await client.end().catch(() => {}); }
  }

  async function schema(client) {
    await run(async () => {
      await client.query('CREATE TABLE IF NOT EXISTS schema_version (version integer NOT NULL)');
      const from = (await client.query('SELECT version FROM schema_version')).rows[0]?.version ?? 0, to = migrations.length;
      if (from > to) throw new Error(`the database has schema ${from}, this server knows ${to}: a newer server made it`);
      if (from < to) {
        for (let v = from; v < to; v++) await (typeof migrations[v] === 'function' ? migrations[v](client) : client.query(migrations[v]));
        await client.query('DELETE FROM schema_version');
        await client.query('INSERT INTO schema_version VALUES ($1)', [to]);
        say(`database: schema ${from} -> ${to}`, 'database.schema', { from, to });
      }
    }, client);
  }

  /** Resolves when the schema is up to date; a failure is tried again by the first caller after AGAIN_MS. */
  function ready() {
    if (closed) return Promise.reject(new Error('the database is closed'));
    opening ??= migrate().catch((err) => { setTimeout(() => { opening = null; }, AGAIN_MS).unref(); throw err; });
    return opening;
  }

  return {
    ready, url,
    /** From now on `fn` hears what the database has to say (the log of the server, #464). */
    tell(fn) { say = fn; },
    async query(text, values) {
      const client = inside.getStore();
      if (client) return (await client.query(text, values)).rows;
      return track((async () => { await ready(); return (await pool.query(text, values)).rows; })());
    },
    /** `fn` in one transaction, alone with its writes; a throw undoes all of it. */
    transaction: (fn) => (inside.getStore() ? fn() : track((async () => { await ready(); return run(fn); })())),
    /** When everything asked so far is done, well or not. */
    async settled() { while (work.size) await Promise.allSettled([...work]); },
    async close() { if (closed) return; closed = true; await opening?.catch(() => {}); await pool.end(); },
  };
}
