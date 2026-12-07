// The game log: one JSON line per finished (or abandoned) match, appended to a file
// (default logs/games.jsonl, env GAME_LOG; 'off' turns it off). A failed write is only logged.
import fs from 'node:fs';
import path from 'node:path';
import { tokenOk } from './rules_store.js';

/** A writer for lobby's `gameLog`: appends `record` as a line to `file` (null: writes nothing). */
export function createGameLog(file, log = console.log) {
  if (!file) return () => {};
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (err) { log(`game log directory failed: ${err.message}`); }
  return (record) => fs.appendFile(file, JSON.stringify(record) + '\n', (err) => { if (err) log(`game log write failed: ${err.message}`); });
}

/** The log file from env GAME_LOG: unset -> logs/games.jsonl, 'off' -> null. */
export const gameLogPath = (env = process.env) => (env.GAME_LOG === 'off' ? null : env.GAME_LOG || 'logs/games.jsonl');

export const MAX_GAMES = 5000;
const TAIL_BYTES = 8 * 1024 * 1024; // shortcut: only the file's last 8 MiB is read, enough for 5000 records

/** The newest MAX_GAMES parsed records of `file` (unparsable lines skipped, a missing file gives []). */
export async function readGames(file) {
  if (!file) return [];
  let fh;
  try {
    fh = await fs.promises.open(file, 'r');
    const { size } = await fh.stat();
    const len = Math.min(size, TAIL_BYTES), buf = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buf, 0, len, size - len);
    const games = [];
    for (const line of buf.toString('utf8', 0, bytesRead).split('\n')) {
      if (!line.trim()) continue;
      try { const g = JSON.parse(line); if (g && typeof g === 'object' && !Array.isArray(g)) games.push(g); } catch { /* torn or foreign line */ }
    }
    return games.slice(-MAX_GAMES);
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  } finally { await fh?.close(); }
}

/** GET /admin/api/games {games: [...]}, Bearer ADMIN_TOKEN like publishing (no token configured: 503). True when the path is ours. */
export function handleGamesRequest(req, res, { file, token }) {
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
  else readGames(file).then((games) => reply(200, { games })).catch(() => { if (!res.headersSent) reply(500, { error: 'the game log could not be read' }); });
  return true;
}
