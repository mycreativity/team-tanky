// The player store (#268, in PostgreSQL since #333): what it keeps, that nothing gets lost, and the schema.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { MIGRATIONS } from '../server/db.js';
import { createPlayers } from '../server/journey/players.js';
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
    rev: 1, id: p.id, name: 'Marten', setup: 'look', rp: 0, rank: 1, parts: 0, units: ['buggy', 'light', 'mortar'],
    loadout: ['buggy', 'light', 'mortar', null, null, null], sticker: 'anchor', camo: 'woodland', stickerColour: null, settings: {},
    stickers: ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'], camos: ['woodland'], emotes: ['salute'],
    stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null, paused: null,
    stops: ['rookie'], loopAt: 0, road: 0, roadNews: null, counts: { hqs: 0, wonWith: {}, hits: 0, hitsTaken: 0, built: 0, look: { rank: 1, n: 0, at: 0 } },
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
    p.loadout = ['heavy', null, 'light', null, 'mortar', null];
    p.stats = { battles: 61, won: 33, destroyed: 410, parts: 4100 };
    p.lastParts = [1, 2, 3, 4, 5, 6, 7];
  });
  for (const [k, v] of Object.entries(player)) assert.notDeepEqual(v, undefined, k);
  assert.deepEqual([player.rank, player.rev, player.lastParts], [7, 2, [3, 4, 5, 6, 7]]);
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
  assert.deepEqual(await s.change(was.id), { player: was, changed: false, was, got: { stops: [], loops: 0, parts: 0 } }, 'no change: the same rev');
  assert.deepEqual(await s.change('nobody'), { error: 'no-player' });
  await s.change(was.id, (p) => { p.rp = 50; p.units.push('heavy'); });
  await assert.rejects(() => s.change(was.id, (p) => { p.units = p.units.filter((k) => k !== 'heavy'); }), /never loses/);
  await assert.rejects(() => s.change(was.id, (p) => { p.rp = 49; }), /never go down/);
});

test('ranks and deeds open units and looks once and for good, also when the ladder changes', async (t) => {
  let ranks = PROGRESS;
  const s = (await place(t)).start({ catalog: () => catalogOf(ranks) });
  const { id } = await make(s);
  let { player: p } = await s.change(id, (q) => { q.rp = 50; });
  assert.deepEqual([p.rank, p.camos, p.news], [2, ['woodland', 'desert'], { loadout: true, look: true }], 'Gunner: the Lynx and Desert');
  ({ player: p } = await s.change(id, (q) => { q.rp = 2000; q.news.look = false; }));
  assert.ok(p.units.includes('breaker') && p.stickers.includes('wolf') && p.camos.includes('swamp'));
  assert.deepEqual(p.news, { loadout: true, look: true });
  assert.ok(!p.loadout.includes('breaker'), 'a new unit is not placed by itself');
  ranks = { ...PROGRESS, stops: PROGRESS.stops.map((r) => ({ ...r, points: r.points * 10 })) };
  ({ player: p } = await s.change(id));
  assert.equal(p.rank, 3);
  assert.ok(p.units.includes('breaker') && p.stickers.includes('wolf'));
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

test('a change of the schema may take longer than a statement of the game (#452): no limit there, the same limit everywhere else', async (t) => {
  const place = await testSchema(t), db = place.open({ migrations: [...MIGRATIONS, async (client) => { await client.query('SELECT pg_sleep(6.2)'); }] }); // the limits: 5 s in the database, 6 s here
  await db.ready();
  assert.equal((await db.query('SELECT version FROM schema_version'))[0].version, MIGRATIONS.length + 1);
  assert.equal((await db.query('SHOW statement_timeout'))[0].statement_timeout, '5s');
  assert.equal((await db.transaction(() => db.query('SHOW statement_timeout')))[0].statement_timeout, '5s');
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
