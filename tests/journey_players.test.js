// The player store (#268): what it keeps, that nothing gets lost, and what it does with an old, newer, damaged or missing file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openPlayers, MIGRATIONS, KEEP_BACKUPS, KEEP_BEFORE } from '../server/journey/players.js';
import { PROGRESS, catalogOf } from '../src/journey/data/progress.js';

const TOKEN = 'secret_token_of_marten', OTHER = 'secret_token_of_raven_';
const DAY = 24 * 3600e3;

/** A store in a directory of its own; everything opened is closed and removed after the test. */
function place(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-players-'));
  const file = path.join(dir, 'players.db');
  const env = { dir, file, copies: path.join(dir, 'backups'), logs: [], t: Date.parse('2026-12-17T10:00:00Z'), open: [] };
  env.start = async (opts) => { const s = await openPlayers(file, { now: () => env.t, log: (l) => env.logs.push(l), ...opts }); env.open.push(s); return s; };
  t.after(async () => { for (const s of env.open) s.close(); fs.rmSync(dir, { recursive: true, force: true }); });
  return env;
}
const make = (s, token = TOKEN, name = 'Marten') => s.create({ token, name, setup: 'look' }).player;
const same = (files) => files.map((f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'));

test('a new player: the start units in the loadout, six stickers, one camo, nothing new to see', async (t) => {
  const s = await place(t).start();
  const p = make(s);
  assert.equal(s.idOf(TOKEN), p.id);
  assert.equal(s.idOf(OTHER), null);
  assert.deepEqual(p, {
    rev: 1, id: p.id, name: 'Marten', setup: 'look', rp: 0, rank: 1, parts: 0, units: ['buggy', 'mortar', 'lynx', 'light'],
    loadout: ['buggy', 'mortar', 'lynx', 'light', null, null], sticker: 'anchor', camo: 'woodland', stickerColour: null, settings: {},
    stickers: ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'], camos: ['woodland'],
    stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null,
  });
  assert.deepEqual(s.create({ token: TOKEN, name: 'Other', setup: 'look' }), { error: 'exists' });
  assert.deepEqual(s.create({ token: OTHER, name: 'mARTEN', setup: 'look' }), { error: 'taken' });
});

test('a restart keeps every field', async (t) => {
  const env = place(t);
  const a = await env.start();
  const { id } = make(a);
  const { player } = a.change(id, (p) => {
    Object.assign(p, { name: 'Raven_9', setup: 'done', rp: 2215, parts: 1240, sticker: 'bolt', stickerColour: '#f5c400', settings: { music: 0.4 }, account: 'google' });
    p.units.push('heavy');
    p.loadout = ['heavy', null, 'light', null, 'lynx', null];
    p.stats = { battles: 61, won: 33, destroyed: 410, parts: 4100 };
    p.lastParts = [1, 2, 3, 4, 5, 6, 7];
  });
  for (const [k, v] of Object.entries(player)) assert.notDeepEqual(v, undefined, k);
  assert.deepEqual([player.rank, player.rev, player.lastParts], [5, 2, [3, 4, 5, 6, 7]]);
  a.close();
  const b = await env.start();
  assert.deepEqual(b.read(b.idOf(TOKEN)), player);
  assert.equal(b.idByName('raven_9'), id);
  assert.equal(b.idByName('marten'), null, 'the old name is free again');
});

test('a killed server loses nothing it answered (the file as it is while open)', async (t) => {
  const env = place(t);
  const a = await env.start();
  const { id } = make(a);
  a.change(id, (p) => { p.parts = 7; });
  const b = await env.start(); // a second server on the same file, the first never closed
  assert.equal(b.read(id).parts, 7);
});

test('two connections, also two servers during a deploy: no change is lost', async (t) => {
  const env = place(t);
  const a = await env.start(), b = await env.start();
  const { id } = make(a);
  for (let i = 0; i < 25; i++) { a.change(id, (p) => { p.parts += 1; }); b.change(id, (p) => { p.parts += 1; p.stats.battles += 1; }); }
  b.change(id, (p) => { p.sticker = 'star'; });
  a.change(id, (p) => { p.loadout = ['light', null, null, null, null, null]; });
  const p = b.read(id);
  assert.deepEqual([p.parts, p.stats.battles, p.sticker, p.loadout[0], p.rev], [50, 25, 'star', 'light', 53]);
});

test('a change that returns an error, throws, or breaks a rule changes nothing', async (t) => {
  const s = await place(t).start();
  const was = make(s);
  assert.deepEqual(s.change(was.id, (p) => { p.parts = 9; return { error: 'no' }; }), { error: 'no' });
  assert.throws(() => s.change(was.id, (p) => { p.parts = 9; throw new Error('bug'); }), /bug/);
  for (const bad of [
    (p) => { p.parts = -1; }, (p) => { p.parts = 1.5; }, (p) => { p.rp = NaN; }, (p) => { p.sticker = 'dragon'; }, (p) => { p.loadout = Array(6).fill(null); },
    (p) => { p.loadout[4] = 'heavy'; }, (p) => { p.loadout.push('light'); },
  ]) assert.throws(() => s.change(was.id, bad), Error, String(bad));
  assert.throws(() => s.change(was.id, (p) => { p.parts = 5; }, () => { throw new Error('the other table'); }), /other table/);
  assert.deepEqual(s.read(was.id), was);
  assert.deepEqual(s.change(was.id), { player: was, changed: false, was }, 'no change: the same rev');
  assert.deepEqual(s.change('nobody'), { error: 'no-player' });
  s.change(was.id, (p) => { p.rp = 50; p.units.push('heavy'); });
  assert.throws(() => s.change(was.id, (p) => { p.units = p.units.filter((k) => k !== 'heavy'); }), /never loses/);
  assert.throws(() => s.change(was.id, (p) => { p.rp = 49; }), /never go down/);
});

test('ranks and deeds open units and looks once and for good, also when the ladder changes', async (t) => {
  let ranks = PROGRESS;
  const s = await place(t).start({ catalog: () => catalogOf(ranks) });
  const { id } = make(s);
  let { player: p } = s.change(id, (q) => { q.rp = 120; });
  assert.deepEqual([p.rank, p.camos, p.news], [2, ['woodland', 'desert'], { loadout: false, look: true }]);
  ({ player: p } = s.change(id, (q) => { q.rp = 2000; q.news.look = false; }));
  assert.ok(p.units.includes('artillery') && p.stickers.includes('wolf') && p.camos.includes('swamp'));
  assert.deepEqual(p.news, { loadout: true, look: true });
  assert.ok(!p.loadout.includes('artillery'), 'a new unit is not placed by itself');
  ranks = { ...PROGRESS, ranks: PROGRESS.ranks.map((r) => ({ ...r, points: r.points * 10 })) };
  ({ player: p } = s.change(id));
  assert.equal(p.rank, 2);
  assert.ok(p.units.includes('artillery') && p.stickers.includes('wolf'));
});

test('the token is in the file only as a hash', async (t) => {
  const env = place(t);
  const s = await env.start();
  make(s);
  assert.throws(() => s.create({ token: OTHER, name: null, setup: 'look' }));
  s.backup();
  s.close();
  for (const f of fs.readdirSync(env.dir, { recursive: true }).map((n) => path.join(env.dir, n)).filter((f) => fs.statSync(f).isFile())) {
    assert.ok(!fs.readFileSync(f).includes(TOKEN), f);
  }
  assert.ok(!env.logs.join('\n').includes('secret_token'));
});

test('an older schema is brought up to date, after a copy of the file as it was', async (t) => {
  const env = place(t);
  const a = await env.start();
  const was = make(a);
  a.close();
  const next = [...MIGRATIONS, 'ALTER TABLE players ADD COLUMN motto TEXT NOT NULL DEFAULT \'go\'', 'CREATE TABLE battles (id TEXT PRIMARY KEY) STRICT'];
  const b = await env.start({ migrations: next });
  assert.deepEqual(b.read(was.id), was);
  assert.equal(b.db.prepare('SELECT motto FROM players').get().motto, 'go');
  assert.equal(b.db.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length + 2);
  const [copy] = fs.readdirSync(env.copies);
  assert.match(copy, /^players-before-v\d+-.*\.db$/);
  const old = new DatabaseSync(path.join(env.copies, copy), { readOnly: true });
  assert.equal(old.prepare('PRAGMA user_version').get().user_version, MIGRATIONS.length);
  assert.equal(old.prepare('SELECT name FROM players').get().name, 'Marten');
  old.close();
});

test('a migration that fails halfway changes nothing', async (t) => {
  const env = place(t);
  const a = await env.start();
  const was = make(a);
  a.close();
  await assert.rejects(env.start({ migrations: [...MIGRATIONS, 'ALTER TABLE players ADD COLUMN motto TEXT', 'UPDATE players SET parts = 99; SELECT nonsense'] }), { code: 'failed' });
  const b = await env.start();
  assert.deepEqual(b.read(was.id), was);
  assert.ok(!('motto' in b.db.prepare('SELECT * FROM players').get()));
});

test('a file of a newer server is refused and left as it is', async (t) => {
  const env = place(t);
  const a = await env.start({ migrations: [...MIGRATIONS, 'CREATE TABLE later (id TEXT) STRICT'] });
  make(a);
  a.backup();
  a.close();
  const before = same([env.file]);
  await assert.rejects(env.start(), { code: 'newer' });
  assert.deepEqual(same([env.file]), before);
  assert.ok(!fs.readdirSync(env.dir).some((f) => f.includes('broken')));
});

test('a damaged file without a copy: the store does not open and the file stays as it is', async (t) => {
  const env = place(t);
  fs.writeFileSync(env.file, 'this was a database once '.repeat(400));
  const before = same([env.file]);
  await assert.rejects(env.start(), { code: 'broken' });
  assert.deepEqual(same([env.file]), before);
});

for (const [what, harm] of [
  ['damaged', (f) => { const fd = fs.openSync(f, 'r+'); fs.writeSync(fd, Buffer.alloc(8192, 0x5a), 0, 8192, 4096); fs.closeSync(fd); }],
  ['overwritten', (f) => fs.writeFileSync(f, 'not a database '.repeat(600))],
  ['empty', (f) => fs.truncateSync(f, 0)],
  ['gone', (f) => fs.rmSync(f)],
  ['blank', (f) => { fs.rmSync(f); const d = new DatabaseSync(f); d.exec('CREATE TABLE x (a)'); d.close(); }],
]) {
  test(`a file that is ${what}: kept, and the newest good copy takes its place`, async (t) => {
    const env = place(t);
    const a = await env.start();
    const was = make(a);
    a.backup();
    env.t += DAY;
    make(a, OTHER, 'Raven');
    a.backup();
    a.close();
    fs.writeFileSync(path.join(env.copies, 'players-2026-12-18.db'), 'a bad copy'); // the newest is no good: the one before it
    harm(env.file);
    const harmed = what === 'gone' || what === 'blank' ? null : same([env.file]);
    const b = await env.start();
    assert.deepEqual(b.read(was.id), was);
    assert.equal(b.idOf(OTHER), null, 'made after that copy');
    const kept = fs.readdirSync(env.dir).filter((f) => /\.broken-[^-]+-[^-]+-[^-]+-[^-]+-[^-]+-[^-]+$/.test(f));
    assert.equal(kept.length, what === 'gone' ? 0 : 1);
    if (harmed) assert.deepEqual(same([path.join(env.dir, kept[0])]), harmed);
    assert.ok(env.logs.some((l) => l.includes('players-2026-12-17.db is in use now')));
  });
}

test('a copy a day, the last seven kept; each is a whole file of its own, also of what is only in the -wal', async (t) => {
  const env = place(t);
  const s = await env.start();
  const { id } = make(s);
  for (let i = 0; i < KEEP_BACKUPS + 3; i++) {
    s.change(id, (p) => { p.parts = i; });
    assert.ok(s.backup());
    assert.equal(s.backup(), null, 'once a day');
    env.t += DAY;
  }
  const names = fs.readdirSync(env.copies).sort();
  assert.deepEqual(names, Array.from({ length: KEEP_BACKUPS }, (_, i) => `players-2026-12-${20 + i}.db`), 'no -wal, no .tmp');
  const last = new DatabaseSync(path.join(env.copies, names.at(-1)), { readOnly: true });
  assert.equal(last.prepare('SELECT parts FROM players').get().parts, KEEP_BACKUPS + 2);
  last.close();
});

test('a path that cannot be used: an error, not a crash', async (t) => {
  const env = place(t);
  fs.mkdirSync(env.file); // a directory in its place
  await assert.rejects(env.start(), { code: 'failed' });
});

for (const what of ['gone', 'damaged', 'new']) {
  test(`eight servers start at once, the file is ${what}: all of them open the same players`, async (t) => {
    const env = place(t);
    const a = await env.start();
    const { id } = make(a);
    a.backup();
    a.close();
    if (what === 'damaged') fs.writeFileSync(env.file, 'not a database '.repeat(600)); else fs.rmSync(env.file);
    if (what === 'new') fs.rmSync(env.copies, { recursive: true });
    const code = `const { openPlayers } = await import(${JSON.stringify(new URL('../server/journey/players.js', import.meta.url).href)});
      const s = await openPlayers(${JSON.stringify(env.file)}); s.backup(); console.log(s.read(${JSON.stringify(id)})?.name ?? 'nobody'); s.close();`;
    const run = () => new Promise((resolve) => {
      const p = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; });
      p.on('close', () => resolve(out.trim()));
    });
    assert.deepEqual(await Promise.all(Array.from({ length: 8 }, run)), Array(8).fill(what === 'new' ? 'nobody' : 'Marten'));
    const files = fs.readdirSync(env.dir, { recursive: true });
    assert.equal(files.filter((f) => f.includes('.broken-')).length, what === 'damaged' ? 1 : 0, 'what one restored is not moved aside by the next');
    assert.ok(!files.some((f) => f.includes('.tmp')), files.join());
  });
}

test('copies before a schema change: none twice for the same contents, the last three kept', async (t) => {
  const env = place(t);
  const a = await env.start();
  const { id } = make(a);
  a.close();
  const copies = () => fs.readdirSync(env.copies).filter((f) => f.includes('-before-v')).length;
  const fail = async () => { env.t += 1000; await assert.rejects(env.start({ migrations: [...MIGRATIONS, 'SELECT nonsense'] }), { code: 'failed' }); };
  for (let i = 0; i < 4; i++) await fail();
  assert.equal(copies(), 1, 'a server that fails and starts again');
  for (let i = 1; i < 6; i++) {
    const s = await env.start();
    s.change(id, (p) => { p.parts = i; });
    s.close();
    await fail();
    assert.equal(copies(), Math.min(i + 1, KEEP_BEFORE));
  }
  const newest = fs.readdirSync(env.copies).sort().at(-1);
  const db = new DatabaseSync(path.join(env.copies, newest), { readOnly: true });
  assert.equal(db.prepare('SELECT parts FROM players').get().parts, 5);
  db.close();
});
