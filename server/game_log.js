// The game log: one JSON line per finished (or abandoned) match, appended to a file
// (default logs/games.jsonl, env GAME_LOG; 'off' turns it off). A failed write is only logged.
import fs from 'node:fs';
import path from 'node:path';

/** A writer for lobby's `gameLog`: appends `record` as a line to `file` (null: writes nothing). */
export function createGameLog(file, log = console.log) {
  if (!file) return () => {};
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); } catch (err) { log(`game log directory failed: ${err.message}`); }
  return (record) => fs.appendFile(file, JSON.stringify(record) + '\n', (err) => { if (err) log(`game log write failed: ${err.message}`); });
}

/** The log file from env GAME_LOG: unset -> logs/games.jsonl, 'off' -> null. */
export const gameLogPath = (env = process.env) => (env.GAME_LOG === 'off' ? null : env.GAME_LOG || 'logs/games.jsonl');
