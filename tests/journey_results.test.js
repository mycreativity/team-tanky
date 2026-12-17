// Results kept with the player, and the computer's people (#269, server/journey/results.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openPlayers } from '../server/journey/players.js';
import { KEEP_SEEN, PER_RANK, createComputers, createResults } from '../server/journey/results.js';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';

const TOKEN = 'secret_token_of_marten';
const result = (id, foe = 'Kestrel_77') => ({ id, outcome: 'win', reason: 'buildings', seconds: 100, me: { damage: 900 }, foe: { name: foe, damage: 100 } });

async function store(t, file = ':memory:', opts = {}) {
  const players = await openPlayers(file);
  t.after(() => players.close());
  let at = 0;
  return { players, results: createResults(players, { now: () => ++at * 1000, ...opts }), id: players.idOf(TOKEN) ?? players.create({ token: TOKEN, name: 'Marten', setup: 'done' }).player.id };
}

test('a result stays until it was seen, also after a restart; each player has its own', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-results-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = await store(t, path.join(dir, 'p.db'));
  const other = a.players.create({ token: 'secret_token_of_raven_', name: 'Raven', setup: 'done' }).player.id;
  a.results.save({ player: a.id, side: 0, vs: 'person', result: result('battle_1') });
  a.results.save({ player: other, side: 1, vs: 'person', result: { ...result('battle_1'), outcome: 'loss' } });
  a.results.save({ player: a.id, side: 0, vs: 'person', result: result('battle_2', 'Raven') });
  a.players.close();
  const b = await store(t, path.join(dir, 'p.db'));
  assert.deepEqual(b.results.unseen(b.id), [result('battle_1'), result('battle_2', 'Raven')]);
  for (let i = 0; i < 2; i++) b.results.seen(b.id, 'battle_1');
  assert.deepEqual(b.results.unseen(b.id).map((r) => r.id), ['battle_2']);
  assert.deepEqual(b.results.unseen(other).map((r) => r.outcome), ['loss']);
  assert.deepEqual(b.results.lastFoes(b.id), ['Raven', 'Kestrel_77']);
  assert.equal(b.results.save({ player: 'nobody', side: 0, vs: 'person', result: result('battle_3') }), null);
});

test('reported twice: one row, one reward, the same answer; a reward that fails leaves nothing behind', async (t) => {
  let bug = false;
  const { players, results, id } = await store(t, ':memory:', { reward: (p, r, { vs, side }) => { p.parts += r.me.damage / 100; if (bug) throw new Error('bug'); return { parts: r.me.damage / 100, vs, side }; } });
  const row = { player: id, side: 1, vs: 'stand-in', result: result('battle_1') };
  const want = { ...result('battle_1'), rewards: { parts: 9, vs: 'stand-in', side: 1 } };
  assert.deepEqual(results.save(row), { result: want, changed: true });
  assert.deepEqual(results.save(row), { result: want, changed: false });
  assert.equal(players.read(id).parts, 9);
  bug = true;
  assert.throws(() => results.save({ ...row, result: result('battle_2') }), /bug/);
  assert.deepEqual([players.read(id).parts, results.unseen(id).length], [9, 1]);
});

test('only results that were seen are ever cleared away', async (t) => {
  const { results, id, players } = await store(t);
  for (let i = 0; i < KEEP_SEEN + 20; i++) { results.save({ player: id, side: 0, vs: 'person', result: result(`battle_${i}`) }); if (i > 4) results.seen(id, `battle_${i}`); }
  assert.deepEqual(results.unseen(id).map((r) => r.id), [0, 1, 2, 3, 4].map((i) => `battle_${i}`));
  assert.ok(players.db.prepare('SELECT count(*) n FROM results').get().n <= KEEP_SEEN + 6);
});

test('the computer\'s people: near the rank, looks of that rank, they come back, and their names are taken for good', async (t) => {
  const { players } = await store(t);
  const computers = createComputers(players);
  const seen = new Map();
  for (let i = 0; i < 400; i++) {
    const p = computers.pick({ rank: 1, not: ['Marten'] });
    assert.ok(p.rank === 1 || p.rank === 2);
    if (seen.has(p.name)) assert.deepEqual(p, seen.get(p.name), 'the same one as before');
    seen.set(p.name, p);
    for (const [look, all] of [[p.sticker, STICKERS], [p.camo, CAMOS]]) { const { get } = all.find((l) => l.id === look); assert.ok(get.start || get.rank <= p.rank, look); }
  }
  assert.equal(seen.size, 2 * PER_RANK);
  const [name] = seen.keys();
  assert.equal(players.idByName(name.toUpperCase()), 'computer');
  assert.deepEqual(players.create({ token: 'secret_token_of_raven_', name, setup: 'look' }), { error: 'taken' });
  const not = [...seen.keys()];
  assert.ok(!not.includes(computers.pick({ rank: 1, not }).name), 'all met or busy: a new one');
  assert.equal(computers.pick({ rank: 10 }).rank >= 9, true);
});
