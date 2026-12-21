// Once (#333): the files the server kept before PostgreSQL (players.db, games.jsonl, rules/*.json in `dir`) into the database, in the
// transaction that makes the tables: all of it or nothing. The files are only read. The row in `imports` says that it was done.
// shortcut: delete this file and its use in main.js when the owner lets the old volume go.
import fs from 'node:fs';
import path from 'node:path';

const TABLES = {
  players: ['id', 'rev', 'name', 'name_key', 'setup', 'rp', 'parts', 'loadout', 'sticker', 'camo', 'sticker_colour', 'settings', 'battles', 'won', 'destroyed', 'parts_earned', 'last_parts',
    'news_loadout', 'news_look', 'account', 'created', 'changed'],
  tokens: ['hash', 'player', 'created', 'seen'],
  owned: ['player', 'what', 'id', 'since'],
  results: ['battle', 'player', 'at', 'vs', 'foe', 'result', 'rewards', 'seen'],
  computers: ['name_key', 'name', 'rank', 'sticker', 'camo'],
};
const FLAGS = new Set(['news_loadout', 'news_look']);
const SUMS = 'SELECT count(*) AS n, coalesce(sum(rp), 0) AS rp, coalesce(sum(parts), 0) AS parts, coalesce(sum(battles), 0) AS battles, coalesce(sum(won), 0) AS won FROM players';
const numbers = (row) => JSON.stringify(Object.entries(row).map(([k, v]) => [k, Number(v)]).sort());

/** openDb's `onNew`: imports `dir` when it has a players.db and that was not done before. Throws (nothing changes) when anything differs. */
export const importFiles = (dir, log = () => {}) => async (query) => {
  const file = path.join(dir, 'players.db');
  if (!fs.existsSync(file) || (await query('SELECT 1 FROM imports WHERE source = $1', ['files'])).length) return;
  if ((await query('SELECT 1 FROM players LIMIT 1')).length) throw new Error(`${file} was never imported, but the database has players already`);
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(file, { readOnly: true });
  const counts = {};
  try {
    for (const [table, columns] of Object.entries(TABLES)) {
      const rows = old.prepare(`SELECT ${columns.join(', ')} FROM ${table}`).all();
      for (const row of rows) await query(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map((_, i) => `$${i + 1}`).join(', ')})`, columns.map((c) => (FLAGS.has(c) ? !!row[c] : row[c])));
      counts[table] = rows.length;
      const [{ n }] = await query(`SELECT count(*) AS n FROM ${table}`);
      if (Number(n) !== rows.length) throw new Error(`import: ${table} has ${n} rows, the file ${rows.length}`);
    }
    const [now] = await query(SUMS), was = numbers(old.prepare(SUMS).get());
    if (numbers(now) !== was) throw new Error(`import: the totals of the players differ: ${numbers(now)}, the file ${was}`);
  } finally { old.close(); }

  counts.games = 0;
  counts.skipped = 0; // lines that are no record: torn, or not ours; the old server skipped them too
  const text = fs.existsSync(path.join(dir, 'games.jsonl')) ? fs.readFileSync(path.join(dir, 'games.jsonl'), 'utf8') : '';
  for (const line of text.split('\n').filter((l) => l.trim())) {
    let record = null;
    try { record = JSON.parse(line); } catch { /* torn */ }
    if (!record || typeof record !== 'object' || Array.isArray(record)) { counts.skipped++; continue; }
    await query('INSERT INTO games (ended, record) VALUES ($1, $2)', [record.ended ?? null, JSON.stringify(record)]);
    counts.games++;
  }

  for (const [kind, name] of [['rules', 'history.json'], ['progress', 'progress.json']]) {
    const history = path.join(dir, 'rules', name);
    const versions = fs.existsSync(history) ? JSON.parse(fs.readFileSync(history, 'utf8')) : [];
    for (const v of versions.filter((x) => Number.isInteger(x?.id))) await query('INSERT INTO published (kind, id, at, note, money_scale, diff) VALUES ($1, $2, $3, $4, $5, $6)', [kind, v.id, v.time, v.note ?? '', v.moneyScale ?? 1, JSON.stringify(v.diff)]);
    counts[kind] = versions.length;
  }
  await query('INSERT INTO imports (source, counts) VALUES ($1, $2)', ['files', JSON.stringify(counts)]);
  log(`database: imported the files in ${dir}: ${JSON.stringify(counts)}`);
};
