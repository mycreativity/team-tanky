// Two friends on the real server (#393) with the page's own link: from the invite link to the running battle over two sockets, and what a
// long list of friends costs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { startServer } from '../server/main.js';
import { createLink } from '../src/journey/link.js';
import { testDb } from './helpers/db.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { MAX_FRIENDS } from '../server/journey/friends.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const level = fixtureLevel();

function page(port) {
  const heard = [], ears = new Set(), m = new Map();
  const link = createLink({ url: `ws://127.0.0.1:${port}/ws`, WebSocket, storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }, document: null, navigator: null, window: null });
  const note = (type) => (msg) => { heard.push({ type, m: msg }); for (const e of [...ears]) e(); };
  for (const type of ['welcome', 'conn', 'found', 'countdown', 'friend', 'friend.news', 'result']) link.on(type, note(type));
  const next = (type, pred = () => true, ms = 8000) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { ears.delete(look); reject(new Error(`no ${type}; heard ${heard.map((h) => h.type)}`)); }, ms);
    const look = () => { const i = heard.findIndex((h) => h.type === type && pred(h.m)); if (i < 0) return; ears.delete(look); clearTimeout(timer); resolve(heard.splice(i, 1)[0].m); };
    ears.add(look); look();
  });
  return { link, next, battle: () => link.connect({ level: DEFAULT_LEVEL, onWelcome() {}, onFull: note('full'), onSnap() {} }) };
}

test('from the link to the battle, over two real connections', async (t) => {
  const db = await testDb(t);
  const server = await startServer({ port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: DEFAULT_LEVEL, seed: 1, log: () => {}, db });
  const [a, b] = [page(server.port), page(server.port)];
  t.after(async () => { for (const p of [a, b]) p.link.close(); await server.close(); });
  for (const [i, p] of [a, b].entries()) {
    await p.next('conn', (c) => c === 'online');
    assert.equal((await p.link.ask('player.create', { name: ['Marten', 'Raven'][i] })).ok, true);
    assert.equal((await p.link.ask('setup.done', { what: 'look' })).ok, true);
    assert.equal((await p.link.ask('app.front', { front: true })).ok, true);
  }
  const { code } = await a.link.ask('invite.link');
  const opened = await b.link.ask('invite.open', { code });
  assert.deepEqual([opened.friend.name, opened.fresh, opened.state], ['Marten', true, 'asked']);
  const { friend } = await a.next('friend', (m) => m.friend?.challenge?.state === 'ask');
  assert.equal(friend.name, 'Raven');
  assert.equal((await a.link.ask('challenge.answer', { friend: friend.id, yes: true })).state, 'battle');
  const [fa, fb] = [await a.next('found'), await b.next('found')];
  assert.equal(fa.battle, fb.battle);
  for (const p of [a, b]) { p.battle(); assert.equal((await p.link.ask('battle.ready', { battle: fa.battle })).ok, true); }
  for (const p of [a, b]) assert.equal((await p.next('full')).match, fa.battle);

  // A long list: one message, small enough for a phone, and quick.
  await db.query(`INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed)
    SELECT 'p' || n, 'Sixteen_chars' || n, 'sixteen_chars' || n, 'done', '[]', 'anchor', 'woodland', now(), now() FROM generate_series(1, $1::int) n`, [MAX_FRIENDS - 1]);
  await db.query("INSERT INTO friends (player, friend, since) SELECT p.id, 'p' || n, now() FROM players p, generate_series(1, $1::int) n WHERE p.name = 'Marten'", [MAX_FRIENDS - 1]);
  const t0 = performance.now(), list = await a.link.ask('friends.get'), ms = performance.now() - t0, bytes = JSON.stringify(list).length;
  assert.equal(list.friends.length, MAX_FRIENDS);
  assert.ok(bytes < 40000, `${bytes} bytes`);
  t.diagnostic(`${MAX_FRIENDS} friends: ${bytes} bytes, ${ms.toFixed(1)} ms; one friend: ${JSON.stringify({ type: 'friend', friend }).length} bytes`);
});
