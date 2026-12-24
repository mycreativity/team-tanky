// Results kept with the player, and the computer's people (#269, server/journey/results.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlayers } from '../server/journey/players.js';
import { testDb, testSchema } from './helpers/db.js';
import { GROW, KEEP_SEEN, PER_RANK, RELOOK, createComputers, createResults } from '../server/journey/results.js';
import { randomProfile } from '../src/net/profile.js';
import { judge, personaName } from '../server/journey/names.js';
import { mulberry32 } from '../src/sim/rng.js';
import { catalogOf, looksOfRank } from '../src/journey/data/progress.js';

const TOKEN = 'secret_token_of_marten';
const result = (id, foe = 'Kestrel_77') => ({ id, outcome: 'win', reason: 'buildings', seconds: 100, me: { damage: 900 }, foe: { name: foe, damage: 100 } });

async function store(t, db = null, opts = {}) {
  const players = createPlayers(db ?? await testDb(t));
  let at = 0;
  return { players, results: createResults(players, { now: () => ++at * 1000, ...opts }), id: await players.idOf(TOKEN) ?? (await players.create({ token: TOKEN, name: 'Marten', setup: 'done' })).player.id };
}

test('a result stays until it was seen, also after a restart; each player has its own', async (t) => {
  const place = await testSchema(t);
  const a = await store(t, place.open());
  const other = (await a.players.create({ token: 'secret_token_of_raven_', name: 'Raven', setup: 'done' })).player.id;
  await a.results.save({ player: a.id, side: 0, vs: 'person', result: result('battle_1') });
  await a.results.save({ player: other, side: 1, vs: 'person', result: { ...result('battle_1'), outcome: 'loss' } });
  await a.results.save({ player: a.id, side: 0, vs: 'person', result: result('battle_2', 'Raven') });
  await a.players.db.close();
  const b = await store(t, place.open());
  assert.deepEqual(await b.results.unseen(b.id), [result('battle_1'), result('battle_2', 'Raven')]);
  for (let i = 0; i < 2; i++) await b.results.seen(b.id, 'battle_1');
  assert.deepEqual((await b.results.unseen(b.id)).map((r) => r.id), ['battle_2']);
  assert.deepEqual((await b.results.unseen(other)).map((r) => r.outcome), ['loss']);
  assert.equal(await b.results.save({ player: 'nobody', side: 0, vs: 'person', result: result('battle_3') }), null);
});

test('reported twice: one row, one reward, the same answer; a reward that fails leaves nothing behind', async (t) => {
  let bug = false;
  const { players, results, id } = await store(t, null, { reward: (p, r, { vs, side }) => { p.parts += r.me.damage / 100; if (bug) throw new Error('bug'); return { parts: r.me.damage / 100, vs, side }; } });
  const row = { player: id, side: 1, vs: 'stand-in', result: result('battle_1') };
  const want = { ...result('battle_1'), rewards: { parts: 9, vs: 'stand-in', side: 1 } };
  const { player: p, ...first } = await results.save(row);
  assert.deepEqual([first, p.parts], [{ result: want, changed: true }, 9]);
  assert.deepEqual(await results.save(row), { result: want, changed: false });
  assert.equal((await players.read(id)).parts, 9);
  bug = true;
  await assert.rejects(results.save({ ...row, result: result('battle_2') }), /bug/);
  assert.deepEqual([(await players.read(id)).parts, (await results.unseen(id)).length], [9, 1]);
});

test('only results that were seen are ever cleared away', async (t) => {
  const { results, id, players } = await store(t);
  for (let i = 0; i < KEEP_SEEN + 20; i++) { await results.save({ player: id, side: 0, vs: 'person', result: result(`battle_${i}`) }); if (i > 4) await results.seen(id, `battle_${i}`); }
  assert.deepEqual((await results.unseen(id)).map((r) => r.id), [0, 1, 2, 3, 4].map((i) => `battle_${i}`));
  assert.ok(Number((await players.db.query('SELECT count(*) AS n FROM results'))[0].n) <= KEEP_SEEN + 6);
});

test('the computer\'s people: about the rank as a person found after a while, looks of that rank, they come back, and their names are taken for good', async (t) => {
  const { players } = await store(t), random = mulberry32(269); // the same people every time: a run without another look is 1 in some hundreds
  const computers = createComputers(players, { random });
  const seen = new Map(), ranks = [0, 0, 0, 0, 0];
  let up = 0, relook = 0;
  for (let i = 0; i < 400; i++) {
    const p = await computers.pick({ rank: 1, not: ['Marten'] });
    assert.ok(p.rank >= 1 && p.rank <= 2, `rank ${p.rank}`);
    ranks[p.rank]++;
    const before = seen.get(p.name);
    if (before) {
      assert.ok(p.rank === before.rank || p.rank === before.rank + 1, 'the same one, now and then a rank up');
      up += p.rank - before.rank;
      relook += p.sticker !== before.sticker || p.camo !== before.camo;
    }
    seen.set(p.name, p);
    for (const [look, all] of [[p.sticker, 'stickers'], [p.camo, 'camos']]) { assert.ok(looksOfRank(all, p.rank, catalogOf()).includes(look), look); }
  }
  assert.ok(ranks[1] > 160 && ranks[2] > 40, `mostly near, never 2 away from a new player (#452): ${ranks}`);
  assert.ok(seen.size >= 2 * PER_RANK && seen.size <= 6 * PER_RANK, `${seen.size}`);
  assert.ok(up > 3 && up < 400 * GROW * 2, `ranks up: ${up}`);
  assert.ok(relook > 0 && relook < 400 * RELOOK * 3, `other looks: ${relook}`);
  const again = await createComputers(players, { random }).pick({ rank: 1, not: ['Marten'] });
  assert.ok(!seen.has(again.name) || again.rank >= seen.get(again.name).rank, 'kept in the store');
  const [name] = seen.keys();
  assert.equal(await players.idByName(name.toUpperCase()), 'computer');
  assert.deepEqual(await players.create({ token: 'secret_token_of_raven_', name, setup: 'look' }), { error: 'taken' });
  const not = [...seen.keys()];
  assert.ok(!not.includes((await computers.pick({ rank: 1, not })).name), 'all met or busy: a new one');
  for (let i = 0; i < 100; i++) { const { rank } = await computers.pick({ rank: 15 }); assert.ok(rank >= 12 && rank <= 15, `rank ${rank}`); }
  const around = new Map();
  for (let i = 0; i < 2000; i++) { const d = (await computers.pick({ rank: 5 })).rank - 5; around.set(d, (around.get(d) ?? 0) + 1); }
  assert.deepEqual([...around.keys()].sort((x, y) => x - y), [-3, -2, -1, 0, 1, 2, 3]);
  assert.ok(around.get(0) > 600 && around.get(3) + around.get(-3) < 250, JSON.stringify([...around]));
});

test('a stand-in never has a name a person could not take, also when many are taken (#482)', async (t) => {
  const players = createPlayers(await testDb(t)), rest = mulberry32(3), asked = [];
  let draws = [];
  const busy = { ...players, idByName: async (name) => {
    asked.push(name);
    if (asked.length > 21) return null;
    if (asked.length === 21) draws = [0.9, 0.01, 0.01, 2.5 / 17, 0.75, 0, 0.000175]; // Kestrel_7 and 17 more: 717 reads as a refused word
    return 'taken';
  } };
  const p = await createComputers(busy, { random: () => draws.shift() ?? rest() }).pick({ rank: 1 });
  assert.equal(draws.length, 0);
  for (const n of [...asked, p.name]) assert.equal(judge(n).name, n, n);
  for (let i = 0; i < 1000; i++) { // each single word, which is also the last resort of personaName
    let n = 0;
    const name = personaName(() => [0.9, i / 1000, 0, 0][n++] ?? 0.5);
    assert.deepEqual([judge(name).name, n], [name, 4], 'taken at the first try');
  }
});

test('the names of the computer\'s people come in the forms people use, and every one is a name a person may take', async () => {
  const random = mulberry32(7), names = Array.from({ length: 2000 }, () => personaName(random));
  for (const n of names) assert.equal(judge(n).name, n, n);
  assert.ok(!names.some((n) => /[ -]/.test(n)), 'a journey name has no space or -');
  const r = mulberry32(1), signs = new Set(Array.from({ length: 2000 }, () => randomProfile(r).name.split('_')[0]));
  const kept = names.filter((n) => /^[A-Za-z]+_\d\d$/.test(n) && signs.has(n.split('_')[0]));
  assert.ok(kept.length / names.length > 0.55 && kept.length / names.length < 0.72, `the game's call sign mostly: ${kept.length}`);
  assert.deepEqual(new Set(kept.map((n) => n.split('_')[0])), signs, 'with every word of profile.js');
  const rest = names.filter((n) => !kept.includes(n));
  const share = (re) => rest.filter((n) => re.test(n)).length / rest.length;
  assert.ok(share(/_/) > 0.15 && share(/_/) < 0.6, 'with and without _');
  assert.ok(share(/\d/) > 0.15 && share(/\d/) < 0.7, 'with and without digits');
  assert.ok(share(/^[a-z_\d]+$/) > 0.1 && share(/^[A-Z\d_]+$/) > 0.03 && share(/^[A-Z][a-z]+[A-Z]/) > 0.05, 'lower case, capitals, both');
  assert.ok(share(/\d{4}$/) > 0.02 && share(/^[A-Za-z]+$/) > 0.15, 'years, plain words');
  assert.ok(new Set(names).size > 1200, 'hardly the same twice');
});
