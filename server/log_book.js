// The log of the control room (#464): what happened on the server, as lines of fixed fields (log_lines.js) in the table `logs`.
//
// HARD RULE of the owner: logging never touches the game. note() makes a small object and puts it in a list in memory; every EVERY_MS the
// list goes to the database in one statement, on the side and without the schema's lock. MAX lines wait at most: what comes on top is
// dropped, and only how many is noted. When the database is away, the lines wait there and the game notices nothing. An error that comes
// again and again (a step that fails 30 times a second) is one line with a number. The lines are gone after KEEP_DAYS.
import { lineOf } from './log_lines.js';

export const KEEP_DAYS = 30;
const EVERY_MS = 5000;
const MAX = 2000;
const DAY = 86400000;

export function createLogBook(db, { release = null, now = Date.now, log = () => {}, every = EVERY_MS, max = MAX } = {}) {
  let lines = [], again = new Map(), dropped = 0, busy = null, on = true, pruned = 0, said = false;

  function note(what, more) {
    if (!db || !on) return;
    if (lines.length >= max) { dropped++; return; }
    const line = lineOf(what, more);
    if (!line) return;
    if (line.level === 'error') {
      const key = `${what}|${line.battle}|${line.data.place}`, was = again.get(key);
      if (was) { was.data.times = (was.data.times ?? 1) + 1; return; }
      again.set(key, line);
    }
    line.at = now();
    lines.push(line);
  }

  async function flush() {
    if (!db) return;
    if (busy) await busy;
    if (!lines.length && !dropped) return;
    const batch = lines, lost = dropped;
    lines = []; again = new Map(); dropped = 0;
    if (lost) batch.push({ ...lineOf('logs.dropped', { n: lost }), at: now() });
    busy = (async () => {
      const col = (f) => batch.map(f);
      try {
        await db.query(`INSERT INTO logs (at, level, part, what, battle, release, data) SELECT to_timestamp(a / 1000.0), l, p, w, b, $7, d::jsonb
          FROM unnest($1::float8[], $2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS x (a, l, p, w, b, d)`,
        [col((l) => l.at), col((l) => l.level), col((l) => l.part), col((l) => l.what), col((l) => l.battle), col((l) => JSON.stringify(l.data)), release]);
        said = false;
      } catch (err) {
        const own = lost ? batch.slice(0, -1) : batch, room = Math.max(0, max - lines.length);
        lines = [...own.slice(0, room), ...lines];
        dropped += lost + Math.max(0, own.length - room);
        if (!said) log(`log lines not stored yet: ${err.code ?? 'no connection'}`); // once, until it works again
        said = true;
      }
    })();
    try { await busy; } finally { busy = null; }
  }

  /** Removes what is older than KEEP_DAYS, once a day: the lines and the crash reports. */
  async function prune() {
    pruned = now();
    for (const table of ['logs', 'crashes']) {
      try { await db.query(`DELETE FROM ${table} WHERE at < $1`, [new Date(now() - KEEP_DAYS * DAY)]); } catch (err) { log(`old ${table} not removed: ${err.code ?? 'no connection'}`); note('database.prune', { err }); }
    }
  }

  const timer = db && setInterval(() => { if (busy) return; flush(); if (now() - pruned >= DAY) prune(); }, every);
  timer?.unref();
  return {
    note, flush, prune,
    /** Off: nothing is noted, crash reports are not taken (Controls, #467). */
    set on(v) { on = !!v; }, get on() { return on; },
    async close() { clearInterval(timer); await flush(); },
  };
}
