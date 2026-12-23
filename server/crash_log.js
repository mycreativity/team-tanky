// Crash reports of the app (#464): the table `crashes`, one row a report, gone after 30 days (server/log_book.js). What is kept is decided in
// src/perf/crash_record.js: no name, token or player id. The code of a battle only when the player was in it.
import { causeOf, cleanCrash } from '../src/perf/crash_record.js';

/** The asks of the journey. `played(player, battle)`: that player's {side, level} in it, or null; `taken()`: whether reports are kept now; `count(what)`: tally.js. */
export function crashAsks({ db, played, count = () => {}, taken = () => true, log = () => {}, now = Date.now }) {
  return {
    async 'app.open'(c, args, { allowed }) { if (!allowed(c, 'crash')) return { error: 'rate' }; count('app.open'); return {}; },
    async 'app.crash'(c, { crash, battle }, { allowed }) {
      const record = cleanCrash(crash);
      if (!record) return { error: 'bad' };
      if (!allowed(c, 'crash')) return { error: 'rate' };
      if (!taken()) return {};
      const seat = battle ? played(c.id, battle) : null;
      try {
        await db.query('INSERT INTO crashes (at, cause, battle, release, record) VALUES ($1, $2, $3, $4, $5)',
          [new Date(now()), causeOf(record), seat ? battle : null, record.v ?? null, JSON.stringify({ ...record, ...(seat && { level: seat.level }) })]);
      } catch (err) { log(`a crash report is not stored: ${err.code ?? err.name}`, 'crash.lost', { err }); }
      return {};
    },
  };
}
