// The game log: one row per finished (or abandoned) match in the table `games` (server/db.js, #333). A failed write is only logged.
import zlib from 'node:zlib';
import { tokenOk } from './rules_store.js';

/** A writer for lobby's `gameLog`: stores `record` in `db` (null: nowhere). The match does not wait for it. `battle` and `rules` (the published
 * version, 0: the defaults) in it, and the server's `release`, get columns of their own (#460). */
export function createGameLog(db, log = console.log, { release = null } = {}) {
  if (!db) return () => {};
  return ({ battle = null, rules = null, ...record }) => { db.query('INSERT INTO games (ended, record, battle, release, rules) VALUES ($1, $2, $3, $4, $5)', [record.ended ?? null, JSON.stringify(record), battle, release, rules]).catch((err) => log(`game log write failed: ${err.message}`, 'battle.log', { err, battle })); };
}

export const MAX_GAMES = 5000;

/** The newest MAX_GAMES records, the oldest first. */
export const readGames = async (db) => (db ? (await db.query('SELECT record FROM games ORDER BY id DESC LIMIT $1', [MAX_GAMES])).map((r) => r.record).reverse() : []);

/** `object`, only the `keys` it has. */
export const pick = (object, keys) => (object && typeof object === 'object' ? Object.fromEntries(keys.filter((k) => object[k] !== undefined).map((k) => [k, object[k]])) : object);
const GAME = ['ended', 'level', 'mode', 'duration', 'winner', 'reason', 'moneyScale'];
const SIDE = ['player', 'bought', 'lost', 'built', 'spent', 'buildSpent', 'extensionAt', 'turretKills', 'structuresLost'];
/** Of a record what the Dashboard reads (#448), src/admin/insights.js. */
export const slimGame = (g) => ({ ...pick(g, GAME), ...(Array.isArray(g?.sides) && { sides: g.sides.map((s) => pick(s, SIDE)) }) });

/** The JSON answer of an admin request, gzipped for a browser that takes it. */
export function replyJson(req, res, status, body) {
  const text = JSON.stringify(body);
  const send = (out, extra) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(out), ...extra });
    res.end(out);
  };
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] ?? '') || text.length < 2048) return send(text);
  zlib.gzip(text, { level: 6 }, (err, zipped) => (err ? send(text) : send(zipped, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' })));
}

/** GET /admin/api/games {games: [...]} (?dash: the fields of slimGame), Bearer ADMIN_TOKEN like publishing (no token configured: 503). True when the path is ours. */
export function handleGamesRequest(req, res, { db, token }) {
  let url;
  try { url = new URL(req.url, 'http://x'); } catch { return false; }
  if (url.pathname !== '/admin/api/games') return false;
  const reply = (status, body) => replyJson(req, res, status, body);
  if (req.method !== 'GET') reply(405, { error: 'GET only' });
  else if (!token) reply(503, { error: 'the game log is disabled: the server has no ADMIN_TOKEN of at least 32 characters' });
  else if (!tokenOk(req.headers.authorization, token)) reply(401, { error: 'wrong token' });
  else readGames(db).then((games) => reply(200, { games: url.searchParams.has('dash') ? games.map(slimGame) : games })).catch(() => { if (!res.headersSent) reply(500, { error: 'the game log could not be read' }); });
  return true;
}
