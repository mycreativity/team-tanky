// Hits landed, hits taken and units built per player (#496): counted with the result of a battle, and hits filled in once from the results that
// were stored before (server/hits_counted.js, schema 12). On made-up players, in throwaway schemas (helpers/db.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIGRATIONS } from '../server/db.js';
import { hitsCounted } from '../server/hits_counted.js';
import { createPlayers } from '../server/journey/players.js';
import { createResults } from '../server/journey/results.js';
import { createProgress } from '../server/journey/progress.js';
import { createStats, tallyStep } from '../src/sim/stats.js';
import { testSchema } from './helpers/db.js';

const ELEVEN = MIGRATIONS.indexOf(hitsCounted); // the schemas before it
const UNDO = fs.readFileSync(new URL('../tools/db/undo_hits_counted.sql', import.meta.url), 'utf8');

const side = (hits) => ({ damage: 100, destroyed: 1, lost: 1, shots: 99, hits, buildingsLost: [] });
/** Ann's battles: [vs, hits landed, hits taken]. */
const BATTLES = [['person', 30, 11], ['stand-in', 7, 5], ['computer', 1000, 2000], ['person', 0, 4]];
const resultOf = (n, mine, theirs) => ({ id: `battle_${n}`, outcome: 'win', reason: 'buildings', seconds: 300, me: side(mine), foe: { name: 'Raven', rank: 1, ...side(theirs) } });

async function world(db) {
  const progress = createProgress(), players = createPlayers(db, { catalog: progress.catalog });
  const results = createResults(players, { reward: progress.reward });
  const make = async (name) => (await players.create({ token: name.repeat(24), name, setup: 'done' })).player.id;
  const ann = await make('Ann'), bob = await make('Bob');
  const counts = async (id) => { const { hits, hitsTaken, built } = (await players.read(id)).counts; return [hits, hitsTaken, built]; };
  return { players, results, ann, bob, counts };
}

test('after a battle the totals rise by what the result says; the same result twice counts once; not against the computer by choice', async (t) => {
  const { results, ann, bob, counts } = await world((await testSchema(t)).open());
  const save = (player, vs, result, built) => results.save({ player, side: 0, vs, result, play: { units: ['light'], built } });
  await save(ann, 'person', resultOf(1, 30, 11), 6);
  await save(bob, 'person', resultOf(1, 11, 30), 4); // the other side of the same battle
  assert.deepEqual([await counts(ann), await counts(bob)], [[30, 11, 6], [11, 30, 4]]);
  await save(ann, 'person', resultOf(1, 30, 11), 6);
  assert.deepEqual(await counts(ann), [30, 11, 6]);
  await save(ann, 'stand-in', resultOf(2, 7, 5), 2);
  await save(ann, 'computer', resultOf(3, 1000, 2000), 50);
  assert.deepEqual(await counts(ann), [37, 16, 8]);
});

test('the fill-in gives the sum of the stored results, as the live count does, and nothing the second time', async (t) => {
  const live = await world((await testSchema(t)).open());
  for (const [n, [vs, mine, theirs]] of BATTLES.entries()) await live.results.save({ player: live.ann, side: 0, vs, result: resultOf(n, mine, theirs) });

  // as it is live: schema 11, the results stored, nothing counted; a player without a battle, and one whose `counts` was never written
  const place = await testSchema(t), old = place.open({ migrations: MIGRATIONS.slice(0, ELEVEN) }), then = await world(old);
  await old.query("UPDATE players SET counts = '{\"hqs\": 2, \"wonWith\": {\"light\": 3}}' WHERE id = $1", [then.ann]);
  await old.query('UPDATE players SET counts = NULL WHERE id = $1', [then.bob]);
  const put = (n, vs, result) => old.query('INSERT INTO results (battle, player, at, vs, foe, result) VALUES ($1, $2, now(), $3, $4, $5)', [`battle_${n}`, then.ann, vs, 'Raven', result]);
  for (const [n, [vs, mine, theirs]] of BATTLES.entries()) await put(n, vs, resultOf(n, mine, theirs));
  await put(9, 'person', { id: 'battle_9', outcome: 'draw', me: {}, foe: { name: 'Raven' } }); // a result without figures

  const twelve = { migrations: MIGRATIONS.slice(0, ELEVEN + 1) }, db = place.open(twelve), players = createPlayers(db);
  const counts = async (id) => { const { look, ...c } = (await players.read(id)).counts; return c; }; // look: #484
  assert.deepEqual(await counts(then.ann), { hqs: 2, wonWith: { light: 3 }, hits: 37, hitsTaken: 20, built: 0 });
  assert.deepEqual(await counts(then.bob), { hqs: 0, wonWith: {}, hits: 0, hitsTaken: 0, built: 0 });
  assert.deepEqual([37, 20, 0], await live.counts(live.ann));
  const again = () => db.transaction(() => hitsCounted({ query: async (sql, values) => ({ rows: await db.query(sql, values) }) }));
  await db.query("UPDATE players SET counts = counts || '{\"hits\": 41, \"built\": 9}' WHERE id = $1", [then.ann]); // battles since
  await again();
  assert.deepEqual(await counts(then.ann), { hqs: 2, wonWith: { light: 3 }, hits: 41, hitsTaken: 20, built: 9 });

  // back to schema 11 and forward again: the numbers stay
  await db.transaction(() => db.query(UNDO));
  const back = place.open({ migrations: MIGRATIONS.slice(0, ELEVEN) });
  assert.equal((await back.query('SELECT version FROM schema_version'))[0].version, 11);
  assert.equal((await place.open(twelve).query("SELECT counts->>'hits' AS hits FROM players WHERE id = $1", [then.ann]))[0].hits, '41');
});

test('what a hit is: a shell or missile that strikes its target, on a unit or a building; a blast round it is none', () => {
  const match = { stats: createStats(), time: 0, tanks: [{ id: 1, side: 0 }, { id: 2, side: 1 }], structures: [{ id: -1, side: 1 }], events: [
    { type: 'hit', id: 2, damage: 10 }, { type: 'hit', id: -1, side: 1, kind: 'hq', damage: 10 }, { type: 'hit', id: 2, damage: 0 }, // the last: its target was gone already
    { type: 'hit', id: 2, damage: 5, splash: true }, { type: 'hit', id: 2, damage: 5, beam: true }, // a beam counts itself, once (laser.js)
  ] };
  tallyStep(match, 0);
  assert.deepEqual([match.stats[0].hits, match.stats[1].hits], [3, 0]);
});
