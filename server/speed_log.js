// How fast each battle ran on each phone (#384): the table `speeds` (server/db.js), one row per battle and side. The page
// sends it (ask 'battle.speed'); what is kept is decided in src/perf/speed_record.js. No name, token or player id in it.
// The same for a visit to the hangar (#445): ask 'hangar.speed', the table `hangar_speeds`, one row per visit.
import { cleanHangarRecord, cleanRecord } from '../src/perf/speed_record.js';
import { pick, replyJson } from './game_log.js';
import { tokenOk } from './rules_store.js';

export const KEEP_DAYS = 180;
export const SHOWN = 50;
export const SUMMED = 5000; // of each table, for the numbers of the Dashboard (?all, #448)

/** The ask of the journey (server/journey/index.js): `played(player, battle)` is that player's {side, level} in it, or null. */
export function speedAsks({ db, played, log = () => {}, note = () => {}, now = Date.now }) {
  return {
    async 'battle.speed'(c, { battle, speed }, { allowed }) {
      const seat = played(c.id, battle);
      if (!seat) return { error: 'over' };
      const record = cleanRecord(speed);
      if (!record) return { error: 'bad' };
      if (!allowed(c, 'write')) return { error: 'rate' };
      const worst = record.slow?.[0]; // #464: a line of the log
      if (record.speed.under30 > 0) note('battle.slow', { battle, seconds: record.speed.under30, fps: worst?.fps, units: worst?.units });
      try {
        await db.transaction(() => db.query(`INSERT INTO speeds (battle, side, at, level, fps, low_fps, under30, boom_fps, record)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (battle, side) DO UPDATE SET at = excluded.at, fps = excluded.fps,
          low_fps = excluded.low_fps, under30 = excluded.under30, boom_fps = excluded.boom_fps, record = excluded.record`,
        [battle, seat.side, new Date(now()), seat.level, record.speed.fps, record.speed.lowFps ?? null, record.speed.under30 ?? null, record.boom?.fps ?? null, JSON.stringify(record)]));
      } catch (err) { log(`battle speed not stored: ${err.message}`, 'speed.lost', { err, battle, sort: 'battle' }); }
      return {};
    },
    async 'hangar.speed'(c, { speed }, { allowed }) {
      const record = cleanHangarRecord(speed);
      if (!record) return { error: 'bad' };
      if (!allowed(c, 'hangar')) return { error: 'rate' };
      try {
        await db.transaction(() => db.query('INSERT INTO hangar_speeds (at, fps, open_fps, record) VALUES ($1, $2, $3, $4)',
          [new Date(now()), record.speed?.fps ?? null, record.open?.fps ?? null, JSON.stringify(record)]));
      } catch (err) { log(`hangar speed not stored: ${err.message}`, 'speed.lost', { err, sort: 'hangar' }); }
      return {};
    },
  };
}

/** Removes the records older than KEEP_DAYS (server start). */
export function pruneSpeeds(db, log = () => {}, now = Date.now()) {
  const old = [new Date(now - KEEP_DAYS * 86400000)];
  return Promise.all(['speeds', 'hangar_speeds'].map((table) => db.query(`DELETE FROM ${table} WHERE at < $1`, old).catch((err) => log(`old ${table} not removed: ${err.message}`, 'database.prune', { err }))));
}

/** The newest SHOWN records, the newest first. */
export const readSpeeds = async (db) => (db ? (await db.query('SELECT battle, side, at, level, record FROM speeds ORDER BY at DESC, battle, side LIMIT $1', [SHOWN]))
  .map(({ at, record, ...row }) => ({ ...row, time: at.toISOString(), ...record })) : []);

/** The newest SHOWN visits to the hangar, the newest first. */
export const readHangarSpeeds = async (db) => (db ? (await db.query('SELECT at, record FROM hangar_speeds ORDER BY at DESC, id DESC LIMIT $1', [SHOWN]))
  .map(({ at, record }) => ({ time: at.toISOString(), ...record })) : []);

export const slimSpeed = ({ at, level, record }) => ({
  time: at.toISOString(), ...(level !== undefined && { level }), ...pick(record, ['v']),
  device: pick(record.device, ['system', 'version', 'browser', 'model', 'screenW', 'screenH', 'dpr']),
  speed: pick(record.speed, ['fps', 'secs', 'lowFps', 'under30']),
  ...(record.boom && { boom: pick(record.boom, ['fps']) }),
  ...(Array.isArray(record.slow) && { slow: record.slow.map((x) => pick(x, ['fps', 'work', 'card', 'behind'])) }),
});

/** The newest SUMMED records of both tables with only what the Dashboard's numbers read (#448): {all, allHangar}. */
export async function readSummed(db) {
  if (!db) return { all: [], allHangar: [] };
  const [all, allHangar] = await Promise.all([
    db.query('SELECT at, level, record FROM speeds ORDER BY at DESC, battle, side LIMIT $1', [SUMMED]),
    db.query('SELECT at, record FROM hangar_speeds ORDER BY at DESC, id DESC LIMIT $1', [SUMMED]),
  ]);
  return { all: all.map(slimSpeed), allHangar: allHangar.map(slimSpeed) };
}

/** GET /admin/api/speeds {speeds: [...], hangar: [...]} (?all: also {all, allHangar}), Bearer ADMIN_TOKEN like the game log. True when the path is ours. */
export function handleSpeedsRequest(req, res, { db, token }) {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return false; }
  if (url.pathname !== '/admin/api/speeds') return false;
  const reply = (status, body) => replyJson(req, res, status, body);
  if (req.method !== 'GET') reply(405, { error: 'GET only' });
  else if (!token) reply(503, { error: 'the speed records are disabled: the server has no ADMIN_TOKEN of at least 32 characters' });
  else if (!tokenOk(req.headers.authorization, token)) reply(401, { error: 'wrong token' });
  else Promise.all([readSpeeds(db), readHangarSpeeds(db), url.searchParams.has('all') ? readSummed(db) : {}]).then(([speeds, hangar, summed]) => reply(200, { speeds, hangar, ...summed })).catch(() => { if (!res.headersSent) reply(500, { error: 'the speed records could not be read' }); });
  return true;
}
