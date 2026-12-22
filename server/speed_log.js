// How fast each battle ran on each phone (#384): the table `speeds` (server/db.js), one row per battle and side. The page
// sends it (ask 'battle.speed'); what is kept is decided in src/perf/speed_record.js. No name, token or player id in it.
import { cleanRecord } from '../src/perf/speed_record.js';
import { tokenOk } from './rules_store.js';

export const KEEP_DAYS = 180;
export const SHOWN = 50;

/** The ask of the journey (server/journey/index.js): `played(player, battle)` is that player's {side, level} in it, or null. */
export function speedAsks({ db, played, log = () => {}, now = Date.now }) {
  return {
    async 'battle.speed'(c, { battle, speed }, { allowed }) {
      const seat = played(c.id, battle);
      if (!seat) return { error: 'over' };
      const record = cleanRecord(speed);
      if (!record) return { error: 'bad' };
      if (!allowed(c, 'write')) return { error: 'rate' };
      try {
        await db.transaction(() => db.query(`INSERT INTO speeds (battle, side, at, level, fps, low_fps, under30, boom_fps, record)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (battle, side) DO UPDATE SET at = excluded.at, fps = excluded.fps,
          low_fps = excluded.low_fps, under30 = excluded.under30, boom_fps = excluded.boom_fps, record = excluded.record`,
        [battle, seat.side, new Date(now()), seat.level, record.speed.fps, record.speed.lowFps ?? null, record.speed.under30 ?? null, record.boom?.fps ?? null, JSON.stringify(record)]));
      } catch (err) { log(`battle speed not stored: ${err.message}`); }
      return {};
    },
  };
}

/** Removes the records older than KEEP_DAYS (server start). */
export function pruneSpeeds(db, log = () => {}, now = Date.now()) {
  return db.query('DELETE FROM speeds WHERE at < $1', [new Date(now - KEEP_DAYS * 86400000)]).catch((err) => log(`old battle speeds not removed: ${err.message}`));
}

/** The newest SHOWN records, the newest first. */
export const readSpeeds = async (db) => (db ? (await db.query('SELECT battle, side, at, level, record FROM speeds ORDER BY at DESC, battle, side LIMIT $1', [SHOWN]))
  .map(({ at, record, ...row }) => ({ ...row, time: at.toISOString(), ...record })) : []);

/** GET /admin/api/speeds {speeds: [...]}, Bearer ADMIN_TOKEN like the game log. True when the path is ours. */
export function handleSpeedsRequest(req, res, { db, token }) {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { return false; }
  if (pathname !== '/admin/api/speeds') return false;
  const reply = (status, body) => {
    const out = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(out) });
    res.end(out);
  };
  if (req.method !== 'GET') reply(405, { error: 'GET only' });
  else if (!token) reply(503, { error: 'the speed records are disabled: the server has no ADMIN_TOKEN of at least 32 characters' });
  else if (!tokenOk(req.headers.authorization, token)) reply(401, { error: 'wrong token' });
  else readSpeeds(db).then((speeds) => reply(200, { speeds })).catch(() => { if (!res.headersSent) reply(500, { error: 'the speed records could not be read' }); });
  return true;
}
