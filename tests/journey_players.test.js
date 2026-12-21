// The player store (#268, in PostgreSQL since #333): what it keeps, that nothing gets lost, the schema, and the import of the files from before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '../server/db.js';
import { importFiles } from '../server/import_files.js';
import { readGames } from '../server/game_log.js';
import { createRulesStore } from '../server/rules_store.js';
import { createPlayers } from '../server/journey/players.js';
import { createResults } from '../server/journey/results.js';
import { PROGRESS, catalogOf } from '../src/journey/data/progress.js';
import { testSchema } from './helpers/db.js';

const TOKEN = 'secret_token_of_marten', OTHER = 'secret_token_of_raven_';

/** A schema of its own; start() is a server's store on it. */
async function place(t) {
  const env = { ...await testSchema(t), logs: [], t: Date.parse('2026-12-17T10:00:00Z') };
  env.start = (opts) => createPlayers(env.open({ log: (l) => env.logs.push(l) }), { now: () => env.t, ...opts });
  return env;
}
const make = async (s, token = TOKEN, name = 'Marten') => (await await s.create({ token, name, setup: 'look' })).player;

test('a new player: the start units in the loadout, six stickers, one camo, nothing new to see', async (t) => {
  const s = (await place(t)).start();
  const p = await make(s);
  assert.equal(await s.idOf(TOKEN), p.id);
  assert.equal(await s.idOf(OTHER), null);
  assert.deepEqual(p, {
    rev: 1, id: p.id, name: 'Marten', setup: 'look', rp: 0, rank: 1, parts: 0, units: ['buggy', 'mortar', 'lynx', 'light'],
    loadout: ['buggy', 'mortar', 'lynx', 'light', null, null], sticker: 'anchor', camo: 'woodland', stickerColour: null, settings: {},
    stickers: ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'], camos: ['woodland'],
    stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null,
  });
  assert.deepEqual(await s.create({ token: TOKEN, name: 'Other', setup: 'look' }), { error: 'exists' });
  assert.deepEqual(await s.create({ token: OTHER, name: 'mARTEN', setup: 'look' }), { error: 'taken' });
});

test('a restart keeps every field', async (t) => {
  const env = await place(t);
  const a = env.start();
  const { id } = await make(a);
  const { player } = await a.change(id, (p) => {
    Object.assign(p, { name: 'Raven_9', setup: 'done', rp: 2215, parts: 1240, sticker: 'bolt', stickerColour: '#f5c400', settings: { music: 0.4 }, account: 'google' });
    p.units.push('heavy');
    p.loadout = ['heavy', null, 'light', null, 'lynx', null];
    p.stats = { battles: 61, won: 33, destroyed: 410, parts: 4100 };
    p.lastParts = [1, 2, 3, 4, 5, 6, 7];
  });
  for (const [k, v] of Object.entries(player)) assert.notDeepEqual(v, undefined, k);
  assert.deepEqual([player.rank, player.rev, player.lastParts], [5, 2, [3, 4, 5, 6, 7]]);
  await a.db.close();
  const b = env.start();
  assert.deepEqual(await b.read(await b.idOf(TOKEN)), player);
  assert.equal(await b.idByName('raven_9'), id);
  assert.equal(await b.idByName('marten'), null, 'the old name is free again');
});

test('a killed server loses nothing it answered (the database as it is while open)', async (t) => {
  const env = await place(t);
  const a = env.start();
  const { id } = await make(a);
  await a.change(id, (p) => { p.parts = 7; });
  const b = env.start(); // a second server, the first never closed
  assert.equal((await b.read(id)).parts, 7);
});

test('two connections, also two servers during a deploy: no change is lost', async (t) => {
  const env = await place(t);
  const a = env.start(), b = env.start();
  const { id } = await make(a);
  for (let i = 0; i < 25; i++) { await a.change(id, (p) => { p.parts += 1; }); await b.change(id, (p) => { p.parts += 1; p.stats.battles += 1; }); }
  await b.change(id, (p) => { p.sticker = 'star'; });
  await a.change(id, (p) => { p.loadout = ['light', null, null, null, null, null]; });
  const p = await b.read(id);
  assert.deepEqual([p.parts, p.stats.battles, p.sticker, p.loadout[0], p.rev], [50, 25, 'star', 'light', 53]);
});

test('a change that returns an error, throws, or breaks a rule changes nothing', async (t) => {
  const s = (await place(t)).start();
  const was = await make(s);
  assert.deepEqual(await s.change(was.id, (p) => { p.parts = 9; return { error: 'no' }; }), { error: 'no' });
  await assert.rejects(() => s.change(was.id, (p) => { p.parts = 9; throw new Error('bug'); }), /bug/);
  for (const bad of [
    (p) => { p.parts = -1; }, (p) => { p.parts = 1.5; }, (p) => { p.rp = NaN; }, (p) => { p.sticker = 'dragon'; }, (p) => { p.loadout = Array(6).fill(null); },
    (p) => { p.loadout[4] = 'heavy'; }, (p) => { p.loadout.push('light'); },
  ]) await assert.rejects(() => s.change(was.id, bad), Error, String(bad));
  assert.deepEqual(await s.read(was.id), was);
  assert.deepEqual(await s.change(was.id), { player: was, changed: false, was }, 'no change: the same rev');
  assert.deepEqual(await s.change('nobody'), { error: 'no-player' });
  await s.change(was.id, (p) => { p.rp = 50; p.units.push('heavy'); });
  await assert.rejects(() => s.change(was.id, (p) => { p.units = p.units.filter((k) => k !== 'heavy'); }), /never loses/);
  await assert.rejects(() => s.change(was.id, (p) => { p.rp = 49; }), /never go down/);
});

test('ranks and deeds open units and looks once and for good, also when the ladder changes', async (t) => {
  let ranks = PROGRESS;
  const s = (await place(t)).start({ catalog: () => catalogOf(ranks) });
  const { id } = await make(s);
  let { player: p } = await s.change(id, (q) => { q.rp = 120; });
  assert.deepEqual([p.rank, p.camos, p.news], [2, ['woodland', 'desert'], { loadout: false, look: true }]);
  ({ player: p } = await s.change(id, (q) => { q.rp = 2000; q.news.look = false; }));
  assert.ok(p.units.includes('artillery') && p.stickers.includes('wolf') && p.camos.includes('swamp'));
  assert.deepEqual(p.news, { loadout: true, look: true });
  assert.ok(!p.loadout.includes('artillery'), 'a new unit is not placed by itself');
  ranks = { ...PROGRESS, ranks: PROGRESS.ranks.map((r) => ({ ...r, points: r.points * 10 })) };
  ({ player: p } = await s.change(id));
  assert.equal(p.rank, 2);
  assert.ok(p.units.includes('artillery') && p.stickers.includes('wolf'));
});

test('the token is stored only as a hash', async (t) => {
  const env = await place(t);
  const s = env.start();
  await make(s);
  await assert.rejects(s.create({ token: OTHER, name: null, setup: 'look' }));
  const [row] = await s.db.query('SELECT json_agg(t) AS all FROM tokens t');
  assert.equal(row.all[0].hash, crypto.createHash('sha256').update(TOKEN).digest('hex'));
  assert.ok(!JSON.stringify(row).includes('secret_token') && !env.logs.join().includes('secret_token'));
});

test('a name or a token asked for by many at the same moment is given once', async (t) => {
  const env = await place(t), stores = Array.from({ length: 4 }, () => env.start());
  const names = await Promise.all(stores.map((s, i) => s.create({ token: `secret_token_number_${i}`, name: ['Raven', 'rAVEN'][i % 2], setup: 'look' })));
  assert.deepEqual(names.map((n) => n.error ?? 'made').sort(), ['made', 'taken', 'taken', 'taken']);
  const tokens = await Promise.all(stores.map((s, i) => s.create({ token: TOKEN, name: `Otter_${i}`, setup: 'look' })));
  assert.deepEqual(tokens.map((n) => n.error ?? 'made').sort(), ['exists', 'exists', 'exists', 'made']);
});

// --- the schema ---

test('eight servers start at once on an empty database: the schema is made once', async (t) => {
  const env = await place(t);
  assert.deepEqual(await Promise.all(Array.from({ length: 8 }, () => env.start().read('nobody'))), Array(8).fill(null));
  assert.equal(env.logs.length, 1);
});

test('an older schema is brought up to date; a migration that fails changes nothing; a newer one is refused', async (t) => {
  const env = await place(t);
  const was = await make(env.start());
  const bad = env.open({ migrations: [...MIGRATIONS, 'ALTER TABLE players ADD COLUMN motto text', 'UPDATE players SET parts = 99; SELECT nonsense'] });
  await assert.rejects(bad.query('SELECT 1'), /nonsense/);
  assert.deepEqual(await env.start().read(was.id), was);
  const next = env.open({ migrations: [...MIGRATIONS, "ALTER TABLE players ADD COLUMN motto text NOT NULL DEFAULT 'go'"] });
  assert.equal((await next.query('SELECT motto FROM players'))[0].motto, 'go');
  await assert.rejects(env.start().read(was.id), /a newer server made it/);
});

// --- the files from before (server/import_files.js) ---

/** The files as the server before #333 left them: two players, a result, a computer opponent, games with a torn line, one version. */
function files(t, { players = 2 } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-import-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = new DatabaseSync(path.join(dir, 'players.db')), at = '2026-12-17T10:00:00.000Z';
  old.exec(`CREATE TABLE players (id, rev, name, name_key, setup, rp, parts, loadout, sticker, camo, sticker_colour, settings, battles, won, destroyed, parts_earned, last_parts, news_loadout, news_look, account, created, changed);
    CREATE TABLE tokens (hash, player, created, seen); CREATE TABLE owned (player, what, id, since); CREATE TABLE results (battle, player, at, vs, foe, result, rewards, seen); CREATE TABLE computers (name_key, name, rank, sticker, camo)`);
  for (const [i, name] of ['Marten', 'Raven'].slice(0, players).entries()) {
    old.prepare(`INSERT INTO players VALUES (${Array(22).fill('?').join()})`).run(`id_${i}`, 7, name, name.toLowerCase(), 'done', 120 + i, 40, '["light",null,null,null,null,null]', 'anchor', 'woodland', null, '{}', 3, 2, 9, 140, '[50,90]', 1, 0, null, at, at);
    old.prepare('INSERT INTO tokens VALUES (?, ?, ?, ?)').run(crypto.createHash('sha256').update([TOKEN, OTHER][i]).digest('hex'), `id_${i}`, at, at);
    for (const [what, id] of [['unit', 'light'], ['sticker', 'anchor'], ['camo', 'woodland']]) old.prepare('INSERT INTO owned VALUES (?, ?, ?, ?)').run(`id_${i}`, what, id, at);
  }
  old.prepare('INSERT INTO results VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run('battle_1', 'id_0', at, 'person', 'Raven', '{"id":"battle_1","outcome":"win"}', '{"parts":90}', null);
  old.exec("INSERT INTO computers VALUES ('kestrel_77', 'Kestrel_77', 3, 'bolt', 'woodland')");
  old.close();
  fs.writeFileSync(path.join(dir, 'games.jsonl'), `{"ended":"${at}","level":"a","winner":0}\n{"torn":\n[1]\n\n{"level":"b","winner":null}\n`);
  fs.mkdirSync(path.join(dir, 'rules'));
  fs.writeFileSync(path.join(dir, 'rules', 'history.json'), JSON.stringify([{ id: 4, time: at, note: 'more hp', diff: { light: { hp: 150 } }, moneyScale: 1000 }]));
  return dir;
}

test('the files from before are imported once: the same token, player, result, games and rules; and only read', async (t) => {
  const env = await place(t), dir = files(t);
  const sums = () => fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile()).sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex')]);
  const before = sums();
  const start = () => env.open({ onNew: importFiles(dir, (l) => env.logs.push(l)) });
  const db = start(), s = createPlayers(db);
  const p = await s.read(await s.idOf(TOKEN));
  assert.deepEqual([p.id, p.rev, p.name, p.rp, p.rank, p.parts, p.loadout[0], p.units, p.stats, p.lastParts, p.news], ['id_0', 7, 'Marten', 120, 2, 40, 'light', ['light'], { battles: 3, won: 2, destroyed: 9, parts: 140 }, [50, 90], { loadout: true, look: false }]);
  assert.equal(await s.idOf(OTHER), 'id_1');
  assert.equal(await s.idByName('KESTREL_77'), 'computer');
  assert.deepEqual(await createResults(s).unseen('id_0'), [{ id: 'battle_1', outcome: 'win', rewards: { parts: 90 } }]);
  assert.deepEqual((await readGames(db)).map((g) => g.level), ['a', 'b']);
  const rules = createRulesStore({ db });
  await rules.load();
  assert.deepEqual([rules.current().id, rules.current().note, rules.current().diff], [4, 'more hp', { light: { hp: 150 } }]);
  await s.change('id_0', (q) => { q.parts = 41; });
  await db.close();
  const again = start();
  assert.equal((await createPlayers(again).read('id_0')).parts, 41, 'a restart does not import again');
  assert.equal((await readGames(again)).length, 2);
  assert.deepEqual(sums(), before);
});

test('an import that cannot be right changes nothing: a file that is broken, or players that are there already', async (t) => {
  const env = await place(t), dir = files(t);
  fs.writeFileSync(path.join(dir, 'rules', 'history.json'), '{broken');
  await assert.rejects(env.open({ onNew: importFiles(dir) }).query('SELECT 1'));
  const s = env.start();
  assert.equal(await s.idOf(TOKEN), null, 'not even the part before it');
  await make(s);
  await assert.rejects(env.open({ onNew: importFiles(files(t)) }).query('SELECT 1'), /has players already/);
  assert.equal((await s.db.query('SELECT 1 FROM players')).length, 1);
});
