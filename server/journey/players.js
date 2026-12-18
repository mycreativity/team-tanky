// The player store (#268): one SQLite file (node:sqlite, part of Node) on the server's volume. It is the only place that changes a player.
//
// Every change is ONE synchronous transaction that reads the player from the file, changes it and writes it back (change()). Nothing
// is remembered between two changes, so two connections of one player, or the old and the new server during a deploy, never overwrite
// each other's work. `BEGIN IMMEDIATE` takes the write lock before reading; a busy file is waited for (BUSY_MS).
//
// The file:
//   - WAL with synchronous = FULL: what was answered to a player is on the disk, also after a power cut.
//   - `PRAGMA user_version` is the schema version, the number of MIGRATIONS applied. Never change a migration that has been live; add one.
//     They run in one transaction, after a copy of the file as it was (backups/<name>-before-v<n>-<time>.db; the last KEEP_BEFORE kept,
//     and no second one of the same contents, so a server that fails and starts again does not fill the disk).
//   - A copy a day in backups/<name>-<date>.db, the last KEEP_BACKUPS kept (backup()). SQLite makes it (VACUUM INTO), it is checked, and
//     only then gets its name. Never copy the open file by hand: its newest changes are in the -wal file next to it. (node:sqlite's own
//     backup() hung or failed in the tests while the same connection was in use.)
//   - Opening: a file that is damaged, or empty or gone while there are copies, is moved aside as <file>.broken-<time> (with its -wal
//     and -shm; never deleted) and the newest good copy takes its place. Without a good copy the store does not open and the file stays
//     as it is. A file of a newer schema (the server was rolled back) or one that cannot be read is left alone too. openPlayers then
//     throws, and the server runs without the journey (server/journey/index.js): never with an empty store over somebody's players.
//   - Opening and copying happen under a lock between processes (<file>.lock, a SQLite lock: it goes with its process), so of several
//     servers that start at once one restores or migrates and the others open what it made. Playing needs no lock but SQLite's own.
//
// A player's token is a secret: only its SHA-256 is in the file, and no error or log line here holds a token.
// What ranks and deeds give is worked out in change() (settle), so a part that adds points (#270) only adds points.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { loadoutError } from '../../src/net/journey_protocol.js';
import { LOADOUT_PLACES, catalogOf, earned, rankOf } from '../../src/journey/data/progress.js';
import { STICKERS, CAMOS } from '../../src/journey/data/looks.js';

export const KEEP_BACKUPS = 7;
export const KEEP_BEFORE = 3;
const BUSY_MS = 3000;
const OPEN_LOCK_MS = 30000; // another server may be restoring or migrating
const LAST_PARTS = 5; // battles whose parts are kept, for "about 5 battles" on J04l

/** Schema version n is the first n of these. */
export const MIGRATIONS = [
  `CREATE TABLE players (
     id TEXT PRIMARY KEY,
     rev INTEGER NOT NULL DEFAULT 1,
     name TEXT NOT NULL,
     name_key TEXT NOT NULL UNIQUE,
     setup TEXT NOT NULL CHECK (setup IN ('name', 'look', 'done')),
     rp INTEGER NOT NULL DEFAULT 0 CHECK (rp >= 0),
     parts INTEGER NOT NULL DEFAULT 0 CHECK (parts >= 0),
     loadout TEXT NOT NULL,
     sticker TEXT NOT NULL,
     camo TEXT NOT NULL,
     sticker_colour TEXT,
     settings TEXT NOT NULL DEFAULT '{}',
     battles INTEGER NOT NULL DEFAULT 0,
     won INTEGER NOT NULL DEFAULT 0,
     destroyed INTEGER NOT NULL DEFAULT 0,
     parts_earned INTEGER NOT NULL DEFAULT 0,
     last_parts TEXT NOT NULL DEFAULT '[]',
     news_loadout INTEGER NOT NULL DEFAULT 0,
     news_look INTEGER NOT NULL DEFAULT 0,
     account TEXT,
     created TEXT NOT NULL,
     changed TEXT NOT NULL
   ) STRICT;
   CREATE TABLE tokens (
     hash TEXT PRIMARY KEY,
     player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     created TEXT NOT NULL,
     seen TEXT NOT NULL
   ) STRICT, WITHOUT ROWID;
   CREATE INDEX tokens_player ON tokens (player);
   CREATE TABLE owned (
     player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     what TEXT NOT NULL CHECK (what IN ('unit', 'sticker', 'camo')),
     id TEXT NOT NULL,
     since TEXT NOT NULL,
     PRIMARY KEY (player, what, id)
   ) STRICT, WITHOUT ROWID;`,
  // #269, both used by results.js. results: one row per player per battle, made once and with the rewards (#270) in the same transaction.
  // computers: the people the computer plays as; their names are taken for good, or a free name would give them away.
  `CREATE TABLE results (
     battle TEXT NOT NULL,
     player TEXT NOT NULL REFERENCES players (id) ON DELETE CASCADE,
     at TEXT NOT NULL,
     vs TEXT NOT NULL CHECK (vs IN ('person', 'stand-in', 'computer')),
     foe TEXT NOT NULL,
     result TEXT NOT NULL,
     rewards TEXT,
     seen TEXT,
     PRIMARY KEY (player, battle)
   ) STRICT, WITHOUT ROWID;
   CREATE TABLE computers (
     name_key TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     rank INTEGER NOT NULL,
     sticker TEXT NOT NULL,
     camo TEXT NOT NULL
   ) STRICT, WITHOUT ROWID;`,
];

/** Why the store did not open; `code`: 'newer' | 'broken' | 'failed'. */
export class StoreError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');
const keyOf = (name) => name.toLowerCase();
const stamp = (ms) => new Date(ms).toISOString().replace(/[:.]/g, '-');
const isDamage = (err) => err?.code === 'ERR_SQLITE_ERROR' && [11, 26].includes(err.errcode & 0xff); // SQLITE_CORRUPT, SQLITE_NOTADB
const size = (file) => { try { return fs.statSync(file).size; } catch (err) { if (err.code === 'ENOENT') return -1; throw err; } };

/** `fn` in one transaction; inside another one it is part of that. A throw undoes all of it. */
function transaction(db, fn) {
  if (db.isTransaction) return fn();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}

/** Throws when the database is damaged. */
function check(db) {
  const [row] = db.prepare('PRAGMA quick_check(1)').all();
  if (row?.quick_check !== 'ok') throw Object.assign(new Error(`quick_check: ${row?.quick_check}`), { code: 'ERR_SQLITE_ERROR', errcode: 11 });
}

const versionOf = (db) => db.prepare('PRAGMA user_version').get().user_version;

/** Makes the copy at `tmp` a single file (no -wal next to it), checks it, and gives it the name `file`. */
function finishCopy(sqlite, tmp, file) {
  const db = new sqlite.DatabaseSync(tmp);
  try {
    db.exec('PRAGMA journal_mode = DELETE');
    check(db);
    if (versionOf(db) < 1) throw new Error('the copy is empty');
  } finally { db.close(); }
  const fd = fs.openSync(tmp, 'r+');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
}

/**
 * Opens the store in `file` (':memory:' for a test) and brings it up to date; throws a StoreError when it cannot (see the header).
 * `catalog()` gives the ranks that count now (src/journey/data/progress.js), `now()` the time in ms.
 */
export async function openPlayers(file, { now = Date.now, log = () => {}, catalog = () => catalogOf(), migrations = MIGRATIONS } = {}) {
  let sqlite;
  try { sqlite = await import('node:sqlite'); } catch (err) { throw new StoreError('failed', `node:sqlite is not there: ${err.message}`); }
  const inMemory = file === ':memory:';
  const base = path.basename(file, path.extname(file));
  const dir = path.join(path.dirname(file), 'backups');
  const daily = () => list(dir, /\.db$/).filter((f) => f.startsWith(`${base}-`) && /^\d{4}-\d\d-\d\d\.db$/.test(f.slice(base.length + 1))).sort();

  const list = (where, pattern) => { try { return fs.readdirSync(where).filter((f) => pattern.test(f)); } catch (err) { if (err.code === 'ENOENT') return []; throw err; } };
  const unique = () => `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;

  /** `fn` while no other process opens or copies this store (see the header). What a killed one left half made is removed first. */
  function locked(ms, fn) {
    if (inMemory) return fn();
    const lock = new sqlite.DatabaseSync(`${file}.lock`);
    try {
      lock.exec(`PRAGMA busy_timeout = ${ms}; BEGIN EXCLUSIVE`);
      const mine = path.basename(file);
      for (const [where, start] of [[path.dirname(file), `${mine}.restore-`], [dir, `${base}-`]]) {
        for (const f of list(where, /\.tmp(-journal|-wal|-shm)?$/)) if (f.startsWith(start)) fs.rmSync(path.join(where, f), { force: true });
      }
      return fn();
    } finally { lock.close(); }
  }

  function open() {
    const db = new sqlite.DatabaseSync(file);
    try {
      db.exec(`PRAGMA busy_timeout = ${BUSY_MS}`);
      check(db);
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON');
      return db;
    } catch (err) { db.close(); throw err; }
  }

  /** Puts the newest good daily copy in the place of the file, which is moved aside. False without a good one. */
  function restore(why) {
    for (const name of daily().reverse()) {
      const id = unique(), tmp = `${file}.restore-${id}.tmp`, good = `${file}.restore-${id}-good.tmp`;
      try {
        fs.copyFileSync(path.join(dir, name), tmp);
        const aside = `${file}.broken-${stamp(now())}`;
        // The check comes first: nothing is moved for a copy that is no good. finishCopy's rename then fills the empty place.
        finishCopy(sqlite, tmp, good);
        for (const end of ['', '-wal', '-shm']) if (size(file + end) >= 0) fs.renameSync(file + end, aside + end);
        fs.renameSync(good, file);
        log(`player store: ${why}. The copy ${name} is in use now; the file as it was: ${aside}`);
        return true;
      } catch (err) {
        for (const f of [tmp, good]) fs.rmSync(f, { force: true });
        log(`player store: the copy ${name} cannot be used: ${err.message}`);
      }
    }
    return false;
  }

  let db;
  try {
    if (!inMemory) fs.mkdirSync(path.dirname(file), { recursive: true });
    locked(OPEN_LOCK_MS, start);
  } catch (err) {
    try { db?.close(); } catch { /* it never opened well */ }
    throw err instanceof StoreError ? err : new StoreError('failed', `${file}: ${err.message}`);
  }

  function start() {
    if (!inMemory) {
      const bytes = size(file);
      if (bytes <= 0 && daily().length && !restore(bytes < 0 ? 'the file is gone' : 'the file is empty')) {
        throw new StoreError('broken', `${file} is empty or gone and no copy in ${dir} is good`);
      }
    }
    try { db = open(); } catch (err) {
      if (!isDamage(err)) throw err;
      if (inMemory || !restore(`the file is damaged (${err.message})`)) throw new StoreError('broken', `${file} is damaged (${err.message}) and there is no good copy in ${dir}; it was left as it is`);
      db = open();
    }
    if (!inMemory && versionOf(db) === 0 && daily().length) { // a database without our tables where there have been players
      db.close();
      if (!restore('the file holds no players')) throw new StoreError('broken', `${file} holds no players and no copy in ${dir} is good`);
      db = open();
    }
    migrate();
  }

  /** A checked copy of the open database in `copy`. */
  function copyTo(copy) {
    const tmp = `${copy.slice(0, -3)}-${unique()}.tmp`;
    fs.mkdirSync(dir, { recursive: true });
    try {
      db.prepare('VACUUM INTO ?').run(tmp);
      finishCopy(sqlite, tmp, copy);
    } catch (err) { fs.rmSync(tmp, { force: true }); throw err; }
  }

  /** The copy before a change of schema; not when the newest one for that version already has the same contents. */
  function copyBefore(to) {
    const time = (f) => f.slice(f.indexOf('-', `${base}-before-v`.length) + 1);
    const copies = () => list(dir, /\.db$/).filter((f) => f.startsWith(`${base}-before-v`)).sort((a, b) => (time(a) < time(b) ? -1 : 1));
    const last = copies().filter((f) => f.startsWith(`${base}-before-v${to}-`)).at(-1);
    const copy = path.join(dir, `${base}-before-v${to}-${stamp(now())}.db`);
    copyTo(copy);
    if (last && path.join(dir, last) !== copy && fs.readFileSync(path.join(dir, last)).equals(fs.readFileSync(copy))) fs.rmSync(copy);
    for (const old of copies().slice(0, -KEEP_BEFORE)) fs.rmSync(path.join(dir, old));
  }

  function migrate() {
    const from = versionOf(db), to = migrations.length;
    if (from > to) throw new StoreError('newer', `${file} has schema ${from}, this server knows ${to}: a newer server made it; it was left as it is`);
    if (from === to) return;
    if (from > 0 && !inMemory) {
      copyBefore(to);
    }
    transaction(db, () => {
      for (let v = versionOf(db); v < to; v++) db.exec(migrations[v]); // read again: another server may have been first
      db.exec(`PRAGMA user_version = ${to}`);
    });
    log(`player store: schema ${from} -> ${to}`);
  }

  // --- one player ---

  const sql = Object.fromEntries(Object.entries({
    player: 'SELECT * FROM players WHERE id = ?',
    owned: 'SELECT what, id FROM owned WHERE player = ?',
    token: 'SELECT player, seen FROM tokens WHERE hash = ?',
    seen: 'UPDATE tokens SET seen = ? WHERE hash = ?',
    name: "SELECT id FROM players WHERE name_key = ?1 UNION ALL SELECT 'computer' FROM computers WHERE name_key = ?1",
    addPlayer: `INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed)
      VALUES (:id, :name, :name_key, :setup, :loadout, :sticker, :camo, :at, :at)`,
    addToken: 'INSERT INTO tokens (hash, player, created, seen) VALUES (?, ?, ?, ?)',
    addOwned: 'INSERT INTO owned (player, what, id, since) VALUES (?, ?, ?, ?)',
    save: `UPDATE players SET rev = rev + 1, name = :name, name_key = :name_key, setup = :setup, rp = :rp, parts = :parts, loadout = :loadout,
      sticker = :sticker, camo = :camo, sticker_colour = :sticker_colour, settings = :settings, battles = :battles, won = :won,
      destroyed = :destroyed, parts_earned = :parts_earned, last_parts = :last_parts, news_loadout = :news_loadout, news_look = :news_look,
      account = :account, changed = :changed WHERE id = :id`,
  }).map(([k, text]) => [k, db.prepare(text)]));

  /** The order of the catalog, so a list does not jump about; what it does not know comes last. */
  const order = (ids, all) => all.filter((id) => ids.includes(id)).concat(ids.filter((id) => !all.includes(id)));

  function read(id) {
    const r = sql.player.get(id);
    if (!r) return null;
    const own = { unit: [], sticker: [], camo: [] };
    for (const o of sql.owned.all(id)) own[o.what].push(o.id);
    const c = catalog();
    return {
      rev: r.rev, id: r.id, name: r.name, setup: r.setup, rp: r.rp, rank: rankOf(r.rp, c.ranks), parts: r.parts,
      units: order(own.unit, [...c.ranks.flatMap((k) => k.units), ...Object.keys(c.prices)]), loadout: JSON.parse(r.loadout),
      sticker: r.sticker, camo: r.camo, stickerColour: r.sticker_colour, settings: JSON.parse(r.settings),
      stickers: order(own.sticker, STICKERS.map((l) => l.id)), camos: order(own.camo, CAMOS.map((l) => l.id)),
      stats: { battles: r.battles, won: r.won, destroyed: r.destroyed, parts: r.parts_earned },
      lastParts: JSON.parse(r.last_parts), news: { loadout: !!r.news_loadout, look: !!r.news_look }, account: r.account,
    };
  }

  /** Gives `p` what its points and deeds open and it does not have yet. Nothing is ever taken away. */
  function settle(p, { news = true } = {}) {
    const right = earned(p, catalog().ranks);
    p.rank = right.rank;
    const add = (list) => { const fresh = right[list].filter((id) => !p[list].includes(id)); p[list].push(...fresh); return fresh.length > 0; };
    const units = add('units'), stickers = add('stickers'), camos = add('camos');
    if (news && units) p.news.loadout = true;
    if (news && (stickers || camos)) p.news.look = true;
  }

  /** A mistake in the server's own code must not reach the file: throws, and the transaction is rolled back. */
  function demand(p, was) {
    const whole = (n) => Number.isSafeInteger(n) && n >= 0;
    if (![p.rp, p.parts, p.stats.battles, p.stats.won, p.stats.destroyed, p.stats.parts, ...p.lastParts].every(whole)) throw new Error('a number of the player is not a whole number from 0');
    if (was && p.rp < was.rp) throw new Error('rank points never go down');
    if (was && ['units', 'stickers', 'camos'].some((l) => was[l].some((id) => !p[l].includes(id)))) throw new Error('a player never loses what it has');
    const row = p.loadout.length === LOADOUT_PLACES ? loadoutError(p.loadout, p.units) : 'length';
    if (row && (!was || JSON.stringify(was.loadout) !== JSON.stringify(p.loadout))) throw new Error(`the loadout is wrong: ${row}`);
    if (!p.stickers.includes(p.sticker) || !p.camos.includes(p.camo)) throw new Error('the look is not open');
  }

  function write(p, was) {
    const at = new Date(now()).toISOString();
    sql.save.run({
      id: p.id, name: p.name, name_key: keyOf(p.name), setup: p.setup, rp: p.rp, parts: p.parts, loadout: JSON.stringify(p.loadout),
      sticker: p.sticker, camo: p.camo, sticker_colour: p.stickerColour, settings: JSON.stringify(p.settings), battles: p.stats.battles,
      won: p.stats.won, destroyed: p.stats.destroyed, parts_earned: p.stats.parts, last_parts: JSON.stringify(p.lastParts),
      news_loadout: +p.news.loadout, news_look: +p.news.look, account: p.account, changed: at,
    });
    for (const [what, list] of [['unit', 'units'], ['sticker', 'stickers'], ['camo', 'camos']]) {
      for (const id of p[list]) if (!was[list].includes(id)) sql.addOwned.run(p.id, what, id, at);
    }
  }

  /**
   * The one way to change a player. `fn(p)` gets the player as it is in the file now and changes it in place, synchronously; when it
   * returns {error: ...} (or anything with `error`) nothing is written and that is the answer. Then ranks and deeds open what they give (settle) and
   * all of it is written at once. Returns {player, changed, was}, {error} or {error: 'no-player'}; throws when the store fails, and
   * then nothing has changed. `also(p)` runs in the same transaction after the write, for a row of another table (#269, #270).
   */
  function change(id, fn = () => {}, also = null) {
    return transaction(db, () => {
      const was = read(id);
      if (!was) return { error: 'no-player' };
      const p = structuredClone(was);
      const answer = fn(p);
      if (answer?.error) return answer;
      settle(p);
      p.lastParts = p.lastParts.slice(-LAST_PARTS);
      demand(p, was);
      const changed = JSON.stringify(p) !== JSON.stringify(was);
      if (changed) write(p, was);
      also?.(p);
      return { player: changed ? read(id) : was, changed, was };
    });
  }

  /** A new player for `token`: {player}, or {error: 'exists' | 'taken'}. The name has been checked (names.js). */
  function create({ token, name, setup }) {
    return transaction(db, () => {
      const hash = hashOf(token);
      if (sql.token.get(hash)) return { error: 'exists' };
      if (sql.name.get(keyOf(name))) return { error: 'taken' };
      const at = new Date(now()).toISOString();
      const p = { rp: 0, parts: 0, units: [], stickers: [], camos: [], news: {}, lastParts: [], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 } };
      settle(p, { news: false });
      p.loadout = Array.from({ length: LOADOUT_PLACES }, (_, i) => p.units[i] ?? null);
      [p.sticker] = p.stickers;
      [p.camo] = p.camos;
      demand(p, null);
      const id = crypto.randomUUID();
      sql.addPlayer.run({ id, name, name_key: keyOf(name), setup, loadout: JSON.stringify(p.loadout), sticker: p.sticker, camo: p.camo, at });
      sql.addToken.run(hash, id, at, at);
      for (const [what, list] of [['unit', p.units], ['sticker', p.stickers], ['camo', p.camos]]) for (const o of list) sql.addOwned.run(id, what, o, at);
      return { player: read(id) };
    });
  }

  function copyToday() {
    const name = `${base}-${new Date(now()).toISOString().slice(0, 10)}.db`;
    if (inMemory || daily().includes(name)) return null;
    copyTo(path.join(dir, name));
    for (const old of daily().slice(0, -KEEP_BACKUPS)) fs.rmSync(path.join(dir, old));
    return path.join(dir, name);
  }

  return {
    read,
    change,
    create,
    /** The id of the player with this token, or null. Notes that it was here (once an hour at most). */
    idOf(token) {
      const row = sql.token.get(hashOf(token));
      if (!row) return null;
      if (now() - Date.parse(row.seen) > 3600e3) sql.seen.run(new Date(now()).toISOString(), hashOf(token));
      return row.player;
    },
    /** The id of the player with this name, whatever its capitals; 'computer' for a name of results.js createComputers; or null. */
    idByName: (name) => sql.name.get(keyOf(name))?.id ?? null,
    /** Makes today's copy when it is not there yet: its path, or null. Throws when it failed (the old ones stay). */
    backup: () => locked(BUSY_MS, copyToday),
    /** For a part with a table of its own (#269, #270): `db` and a transaction on it. Not for the tables above. */
    db,
    transaction: (fn) => transaction(db, fn),
    close() { if (db.isOpen) db.close(); },
  };
}
