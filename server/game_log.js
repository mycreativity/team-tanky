// The game log: one row per finished (or abandoned) match in the table `games` (server/db.js, #333). A failed write is only logged.
import { tokenOk } from './rules_store.js';

/** A writer for lobby's `gameLog`: stores `record` in `db` (null: nowhere). The match does not wait for it. */
export function createGameLog(db, log = console.log) {
  if (!db) return () => {};
  return (record) => { db.query('INSERT INTO games (ended, record) VALUES ($1, $2)', [record.ended ?? null, JSON.stringify(record)]).catch((err) => log(`game log write failed: ${err.message}`)); };
}

export const MAX_GAMES = 5000;

/** The newest MAX_GAMES records, the oldest first. */
export const readGames = async (db) => (db ? (await db.query('SELECT record FROM games ORDER BY id DESC LIMIT $1', [MAX_GAMES])).map((r) => r.record).reverse() : []);

/** GET /admin/api/games {games: [...]}, Bearer ADMIN_TOKEN like publishing (no token configured: 503). True when the path is ours. */
export function handleGamesRequest(req, res, { db, token }) {
  let pathname;
  try { pathname = new URL(req.url, 'http://x').pathname; } catch { return false; }
  if (pathname !== '/admin/api/games') return false;
  const reply = (status, body) => {
    const text = JSON.stringify(body);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(text) });
    res.end(text);
  };
  if (req.method !== 'GET') reply(405, { error: 'GET only' });
  else if (!token) reply(503, { error: 'the game log is disabled: the server has no ADMIN_TOKEN of at least 32 characters' });
  else if (!tokenOk(req.headers.authorization, token)) reply(401, { error: 'wrong token' });
  else readGames(db).then((games) => reply(200, { games })).catch(() => { if (!res.headersSent) reply(500, { error: 'the game log could not be read' }); });
  return true;
}
