// The migration from ten ranks to fifteen (#452, server/ranks_15.js), on made-up players of every old rank: nobody loses anything, every stored
// rank has its new number, twice does no harm, and the way back. The databases are throwaway ones (helpers/db.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIGRATIONS } from '../server/db.js';
import { FROM_TEN, ranks15, toRoad } from '../server/ranks_15.js';
import { createPlayers } from '../server/journey/players.js';
import { createProgress } from '../server/journey/progress.js';
import { createAnswers, toPlayer } from '../server/journey/ask.js';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { TUNING, catalogOf, checkTuning, progressOf, rankOf, tuningOf, unitFrom } from '../src/journey/data/progress.js';
import { RANKS } from '../src/journey/data/ranks.js';
import { mulberry32 } from '../src/sim/rng.js';
import { testSchema } from './helpers/db.js';

const NINE = MIGRATIONS.indexOf(ranks15); // the schemas before it, with the control room of #464 to #466
const TEN = ['Rookie', 'Corporal', 'Sergeant', 'Marine', 'Commander', 'Lieutenant', 'Captain', 'Spy', 'Colonel', 'General'];
const OLD_POINTS = [0, 100, 350, 900, 2000, 3500, 5500, 8000, 12000, 17000];
const START = ['buggy', 'mortar', 'lynx', 'light', 'laser'], SOLD = ['heavy', 'howitzer', 'airdefence', 'atgm', 'uav', 'bomber', 'radar'];
const SIX = ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield'];
const RANK_LOOKS = { 2: ['chevrons', 'desert'], 3: ['binoculars', 'snow'], 4: ['wolf', 'swamp'], 5: ['scorpion'], 6: ['fist'], 7: ['medal', 'shadow'], 8: ['eagle'], 9: ['lion'], 10: ['crown'] };
const isCamo = (id) => ['desert', 'snow', 'swamp', 'shadow', 'woodland'].includes(id);

/** A database of schema 9 with `rows` [{rp, battles, won, destroyed, parts, units (besides what the rank gives), looks, unsettled}], one player each: p0, p1, ... */
async function before(place, rows, points = OLD_POINTS) {
  const db = place.open({ migrations: MIGRATIONS.slice(0, NINE) });
  for (const [i, r] of rows.entries()) {
    const rank = points.findLastIndex((p) => p <= r.rp) + 1;
    const units = [...START, ...(rank >= 5 ? ['artillery', 'breaker'] : []), ...r.units ?? []];
    const looks = [...SIX, 'woodland', ...Array.from({ length: rank - 1 }, (_, k) => RANK_LOOKS[k + 2]).flat(), ...r.looks ?? []];
    await db.query(`INSERT INTO players (id, name, name_key, setup, rp, parts, loadout, sticker, camo, battles, won, destroyed, parts_earned, created, changed) VALUES ($1, $1, $1, $2, $3, $4, $5, 'anchor', 'woodland', $6, $7, $8, $4, now(), now())`,
      [`p${i}`, r.setup ?? 'done', r.rp, r.parts ?? 0, JSON.stringify([...START, null]), r.battles ?? 0, r.won ?? 0, r.destroyed ?? 0]);
    if (r.unsettled) { await own(db, `p${i}`, ['buggy', 'mortar', 'lynx', 'light', 'anchor', 'woodland', 'laser']); continue; }
    await own(db, `p${i}`, [...units, ...looks]);
  }
  return db;
}
const own = async (db, id, list) => { for (const x of list) await db.query('INSERT INTO owned VALUES ($1, $2, $3, now())', [id, [...START, ...SOLD, 'artillery', 'breaker', 'raider'].includes(x) && !['mortar_look', 'lynx_look'].includes(x) ? 'unit' : isCamo(x) || CAMOS.some((c) => c.id === x) ? 'camo' : 'sticker', x]); };
const owned = async (db, id) => new Set((await db.query('SELECT what, id FROM owned WHERE player = $1', [id])).map((r) => `${r.what} ${r.id}`));
const store = (db, progress = createProgress()) => createPlayers(db, { catalog: progress.catalog });

test('every old rank, on and beside each threshold: nobody falls in rank or loses a point, a part, a unit or a look; what was passed comes at once, one time', async (t) => {
  const place = await testSchema(t);
  const rps = [...new Set([...OLD_POINTS.flatMap((p) => [p - 1, p, p + 1]), 40, 600, 1500, 4500, 10000, 14500, 5600, 1e6, 2e9])].filter((p) => p >= 0);
  const rows = rps.map((rp, i) => ({ rp, parts: rp === 5500 ? 2147483000 : 100 + i, units: i % 2 ? ['heavy'] : [], setup: rp === 1 ? 'look' : 'done' }));
  const old = await before(place, rows), had = [];
  for (const i of rows.keys()) had.push(await owned(old, `p${i}`));
  const db = place.open(), players = store(db), catalog = catalogOf();
  for (const [i, r] of rows.entries()) {
    const oldRank = OLD_POINTS.findLastIndex((p) => p <= r.rp) + 1;
    const { player: p, was } = await players.change(`p${i}`); // the hello
    assert.equal(p.rp, r.rp);
    assert.ok(p.rank >= FROM_TEN[oldRank - 1], `${r.rp}: ${p.rank}`);
    assert.equal(RANKS[FROM_TEN[oldRank - 1] - 1].name, TEN[oldRank - 1]);
    const now = await owned(db, `p${i}`);
    for (const x of had[i]) assert.ok(now.has(x), `${r.rp} lost ${x}`);
    const passed = catalog.stops.filter((s) => s.points <= r.rp), loops = Math.max(0, Math.floor((r.rp - 17000) / 300)), back = r.units.length ? 500 : 0;
    const due = passed.reduce((n, s) => n + (s.parts ?? 0), 0) + loops * 200;
    assert.equal(p.parts, Math.max(r.parts, Math.min(2e9, r.parts + due + back)), `parts at ${r.rp}`);
    for (const s of passed) for (const [list, all] of [['stickers', p.stickers], ['camos', p.camos]]) for (const id of s[list] ?? []) assert.ok(all.includes(id), `${r.rp}: ${id}`);
    if (r.rp >= 600) assert.ok(p.units.includes('breaker'), 'the Rhino comes with the Demolisher');
    assert.equal(p.units.includes('artillery'), r.rp >= 2000, 'the Scorpion at 2 000 for who was here');
    for (const k of SOLD) assert.equal(unitFrom(k, catalog, p.early), 0, 'still for sale');
    if (r.rp >= 20 && r.parts < 2e9) assert.equal(p.roadNews.parts, Math.min(due, 2e9 - r.parts - back));
    assert.equal(p.roadNews?.back ?? 0, back);
    const again = await players.change(`p${i}`);
    assert.deepEqual([again.changed, again.player], [false, p], 'once');
    assert.equal(was.rp, r.rp);
  }
});

test('who was away: a deed or a rank look that was earned under the old rules and is on the road now is not lost', async (t) => {
  const place = await testSchema(t);
  const old = await before(place, [{ rp: 30, battles: 120, won: 80, destroyed: 100, unsettled: true }, { rp: 2100, unsettled: true }]);
  await old.close();
  const players = store(place.open()), { player: a } = await players.change('p0'), { player: b } = await players.change('p1');
  for (const id of ['fleck', 'dune', 'city', 'arctic']) assert.ok(a.camos.includes(id), id);
  assert.ok(a.stickers.includes('cannons') && a.stickers.includes('shell') && !a.stickers.includes('bayonet') && !a.camos.includes('rust'));
  assert.ok(b.units.includes('artillery') && b.units.includes('breaker') && b.stickers.includes('scorpion'));
  assert.equal(b.news.loadout, true);
});

test('two real ones: 162 points after 29 battles, and 5 600 points', async (t) => {
  const place = await testSchema(t);
  await before(place, [{ rp: 162, battles: 29, won: 9, destroyed: 210, parts: 340, looks: ['helmet', 'flame', 'skull', 'dogtags', 'fleck', 'ocean'] }, { rp: 5600, battles: 200, won: 110, destroyed: 3400, parts: 900, units: ['heavy', 'atgm'], looks: ['rust', 'splinter'] }]);
  const players = store(place.open()), one = toPlayer((await players.change('p0')).player), two = toPlayer((await players.change('p1')).player);
  assert.deepEqual([one.rank, one.parts, one.roadNews], [3, 340 + 250, { stops: ['rookie', 'parts-20', 'gunner', 'chevrons', 'corporal', 'parts-150'], loops: 0, parts: 250, units: [], stickers: [], camos: ['snow'] }]);
  assert.deepEqual([two.rank, two.parts, two.roadNews.back, two.roadNews.parts, two.roadNews.units], [10, 900 + 1050 + 500, 500, 1050, []]);
  assert.ok(!('early' in one) && !('stops' in one), 'the server\'s own');
});

test('early rights: the units of before are for sale at the first rank and the Scorpion is free at 2 000; not for a new player', async (t) => {
  const place = await testSchema(t);
  await before(place, [{ rp: 5, parts: 5000 }, { rp: 1999 }]);
  const db = place.open(), progress = createProgress(), players = store(db, progress);
  const answer = createAnswers({ players, now: () => 0, more: progress.asks, limits: { create: {}, name: {}, write: {} } });
  const buy = (id, kind) => answer({ id, token: 'x', address: '' }, { do: 'unit.buy', args: { kind } });
  for (const kind of SOLD) assert.equal((await buy('p0', kind)).error, undefined, kind);
  assert.equal((await players.read('p0')).parts, 5000 - 500 - 6 * 600);
  assert.ok((await players.change('p1', (p) => { p.rp += 1; })).player.units.includes('artillery'));
  const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  await players.change(fresh.id, (p) => { p.parts = 5000; p.rp = 2000; });
  assert.deepEqual([(await buy(fresh.id, 'uav')).error, (await buy(fresh.id, 'uav')).rank, (await buy(fresh.id, 'artillery')).rank], ['locked', 9, 13]);
  assert.equal((await buy(fresh.id, 'airdefence')).error, undefined);
});

test('the Fox (#429): free for everybody under the ten ranks, so each player of then has it, once and for good; a new one finds it on the road', async (t) => {
  for (const diff of [null, { prices: { raider: 700 } }, { opens: { raider: 0 } }]) {
    const place = await testSchema(t), old = await before(place, [{ rp: 0, unsettled: true }, { rp: 2900, units: ['raider'] }, { rp: 17000 }]);
    const picked = ['raider', 'buggy', null, null, null, null];
    await old.query("UPDATE players SET loadout = $1 WHERE id = 'p1'", [JSON.stringify(picked)]);
    if (diff) await old.query("INSERT INTO published VALUES ('progress', 1, now(), '', 1000, $1)", [diff]);
    const db = place.open(), players = store(db);
    for (const id of ['p0', 'p1', 'p2']) assert.ok((await players.change(id)).player.units.includes('raider'), `${id} ${JSON.stringify(diff)}`);
    assert.deepEqual((await players.read('p1')).loadout, picked);
    const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
    assert.ok(!fresh.units.includes('raider') && !fresh.loadout.includes('raider'));
    await db.transaction(() => db.query(fs.readFileSync(new URL('../tools/db/undo_ranks_15.sql', import.meta.url), 'utf8')));
    const back = place.open({ migrations: MIGRATIONS.slice(0, NINE) });
    assert.deepEqual((await back.query("SELECT player FROM owned WHERE id = 'raider' ORDER BY player")).map((r) => r.player), ['p0', 'p1', 'p2'], 'the way back takes it from nobody');
    assert.deepEqual((await back.query("SELECT loadout FROM players WHERE id = 'p1'"))[0].loadout, picked);
  }
});

const PUBLISHED = { rewards: { win: 25, partsPer: 25 }, points: { 4: 1000, 10: 20000 }, opens: { atgm: 3, uav: 0, heavy: 2 }, prices: { heavy: 800, atgm: 400 } };

test('every stored rank gets its new number, what was published is translated, and running it twice changes nothing', async (t) => {
  const place = await testSchema(t), old = await before(place, [{ rp: 1000, units: ['heavy'], parts: 7 }, { rp: 999 }]);
  for (let r = 1; r <= 10; r++) await old.query('INSERT INTO computers VALUES ($1, $1, $2, $3, $4)', [`c${r}`, r, 'anchor', 'woodland']);
  const result = (rank) => ({ id: `b${rank}`, outcome: 'win', foe: { name: 'x', rank, damage: 3 } });
  for (let r = 1; r <= 10; r++) await old.query("INSERT INTO results VALUES ($1, 'p0', now(), 'person', 'x', $2, $3)", [`b${r}`, result(r), r === 1 ? null : { rp: { result: 20, score: 1 }, before: { rp: 1, rank: r - 1 }, after: { rp: 2, rank: r }, ranks: r % 2 ? [r] : [r - 1, r] }]);
  await old.query("INSERT INTO results VALUES ('odd', 'p0', now(), 'person', 'x', '{\"id\": \"odd\"}', '{\"parts\": 3}')");
  await old.query("INSERT INTO published VALUES ('rules', 1, now(), '', 1000, $1), ('progress', 1, now(), 'first', 1000, '{}'), ('progress', 2, now(), 'second', 1000, $2)", [{ rank: { at: { 1: 3 } } }, PUBLISHED]);
  const all = async (db) => JSON.stringify([await db.query('SELECT name, rank FROM computers ORDER BY name'), await db.query('SELECT battle, result, rewards FROM results ORDER BY battle'), await db.query('SELECT kind, id, diff FROM published ORDER BY kind, id'),
    await db.query('SELECT id, rp, parts FROM players ORDER BY id'), await db.query('SELECT player, what, id FROM owned ORDER BY 1, 2, 3')]);
  const then = await all(old);
  await old.close();

  const [db, other] = [place.open(), place.open()];
  await Promise.all([db.ready(), other.ready()]); // two servers at once
  for (let r = 1; r <= 10; r++) {
    assert.equal((await db.query('SELECT rank FROM computers WHERE name = $1', [`c${r}`]))[0].rank, FROM_TEN[r - 1]);
    const [row] = await db.query('SELECT result, rewards FROM results WHERE battle = $1', [`b${r}`]);
    assert.deepEqual(row.result, result(FROM_TEN[r - 1]) && { ...result(r), foe: { ...result(r).foe, rank: FROM_TEN[r - 1] } });
    if (r > 1) assert.deepEqual([row.rewards.before.rank, row.rewards.after.rank, row.rewards.ranks], [FROM_TEN[r - 2], FROM_TEN[r - 1], (r % 2 ? [r] : [r - 1, r]).map((x) => FROM_TEN[x - 1])]);
  }
  assert.deepEqual((await db.query("SELECT result, rewards FROM results WHERE battle = 'odd'"))[0], { result: { id: 'odd' }, rewards: { parts: 3 } });
  assert.deepEqual((await db.query("SELECT diff FROM published WHERE kind = 'rules'"))[0].diff, { rank: { at: { 1: 3 } } }, 'the ranks of units are something else');

  const progress = createProgress({ db });
  assert.ok(await progress.store.load());
  assert.deepEqual([progress.store.versions().length, progress.store.current().note], [2, 'second']);
  const c = progress.catalog(), at = (id) => c.stops.find((s) => s.id === id).points;
  assert.deepEqual([at('corporal'), at('marine'), at('commander'), at('general'), c.loop.from], [100, 1000, 2000, 20000, 20000]);
  assert.ok(at('demolisher') > 350 && at('demolisher') < 1000 && at('brigadier') > 12000 && at('brigadier') < 20000);
  assert.deepEqual([c.rewards.win, c.rewards.partsPer, c.prices.heavy, c.prices.atgm, c.opens.heavy, c.opens.atgm, c.opens.uav], [63, 25, 800, 400, 3, 4, undefined]);
  const p = (await createPlayers(db, { catalog: progress.catalog }).change('p0')).player;
  assert.deepEqual([p.rank, p.early.atgm, p.early.heavy, p.early.uav, p.roadNews.back], [6, 350, 100, undefined, undefined], 'the rights of what was published; the Bison still costs the 800 it was sold for');

  const once = await all(db);
  await db.transaction(async () => { await ranks15({ query: async (sql, values) => ({ rows: await db.query(sql, values) }) }); });
  assert.equal(await all(db), once, 'again: nothing');

  // and back to schema 9
  const sql = fs.readFileSync(new URL('../tools/db/undo_ranks_15.sql', import.meta.url), 'utf8');
  await db.query("INSERT INTO published VALUES ('progress', 3, now(), 'on the road', 1000, '{}')");
  await db.transaction(() => db.query(sql));
  const strip = (s) => JSON.parse(s).slice(0, 3);
  const nine = place.open({ migrations: MIGRATIONS.slice(0, NINE) });
  assert.deepEqual(strip(await all(nine)), strip(then));
  const parts = (await nine.query("SELECT parts FROM players WHERE id = 'p0'"))[0].parts;
  assert.equal(parts, p.parts, 'what was paid stays');
  await nine.query("UPDATE players SET parts = 1 WHERE id = 'p1'");
  const again = place.open();
  await createPlayers(again, { catalog: progress.catalog }).change('p0');
  assert.equal((await again.query("SELECT parts FROM players WHERE id = 'p0'"))[0].parts, parts, 'forward again: nobody is paid twice');
});

test('the tables of the control room stay as they are, there and back; the numbers of the schemas', async (t) => {
  assert.deepEqual([NINE, MIGRATIONS.length], [9, 10], 'a schema that came in between: the numbers in tools/db/undo_ranks_15.sql too');
  const place = await testSchema(t), db = await before(place, [{ rp: 500 }]);
  await db.query("UPDATE players SET paused_until = '2030-01-01'");
  await db.query("INSERT INTO logs (at, level, part, what, release, data) VALUES (now(), 'info', 'player', 'player.rank', 'abc', '{\"rank\": 4}')");
  await db.query("INSERT INTO crashes (at, cause, record) VALUES (now(), 'gpu', '{\"n\": 1}')");
  await db.query("INSERT INTO marks VALUES ('crash:gpu', 'solved', now(), null)");
  await db.query("INSERT INTO actions (at, what, subject, player, reason, data) VALUES (now(), 'player.points', 'player', 'p0', 'why', '{\"rp\": {\"from\": 4, \"to\": 500}}')");
  await db.query("INSERT INTO alerts (subject, rule, opened, seen, data) VALUES ('alert:x', 'x', now(), now(), '{}')");
  await db.query("INSERT INTO settings VALUES ('controls', now(), '{\"rank\": 4}')");
  await db.query("INSERT INTO releases VALUES ('abc', now(), '1.0')");
  const room = async (x) => JSON.stringify([await x.query('SELECT paused_until FROM players'), ...await Promise.all(['logs', 'crashes', 'marks', 'actions', 'alerts', 'settings', 'releases'].map((n) => x.query(`SELECT * FROM ${n}`)))]);
  const had = await room(db), now = place.open();
  assert.equal(await room(now), had);
  assert.equal((await now.query('SELECT version FROM schema_version'))[0].version, 10);
  await now.transaction(() => now.query(fs.readFileSync(new URL('../tools/db/undo_ranks_15.sql', import.meta.url), 'utf8')));
  const back = place.open({ migrations: MIGRATIONS.slice(0, NINE) });
  assert.equal(await room(back), had);
  assert.equal((await back.query('SELECT version FROM schema_version'))[0].version, 9);
});

test('the way back: each of the fifteen ranks becomes one of the ten, a new one that below it; forward again gives nothing back twice', async (t) => {
  const place = await testSchema(t), old = await before(place, [{ rp: 500, units: ['heavy'], parts: 7 }]);
  const db = place.open();
  assert.equal((await db.query('SELECT parts FROM players'))[0].parts, 507, 'the Bison costs 500 less');
  for (let r = 1; r <= 15; r++) {
    await db.query("INSERT INTO computers VALUES ($1, $1, $2, 'anchor', 'woodland')", [`c${r}`, r]);
    await db.query("INSERT INTO results VALUES ($1, 'p0', now(), 'person', 'x', $2, $3)", [`b${r}`, { foe: { rank: r } }, { before: { rank: r }, after: { rank: r }, ranks: [r] }]);
  }
  await db.transaction(() => db.query(fs.readFileSync(new URL('../tools/db/undo_ranks_15.sql', import.meta.url), 'utf8')));
  const TEN_OF = [1, 1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 8, 9, 9, 10], fresh = [2, 5, 9, 12, 14];
  for (let r = 1; r <= 15; r++) {
    const want = TEN_OF[r - 1];
    assert.equal((await old.query('SELECT rank FROM computers WHERE name = $1', [`c${r}`]))[0].rank, want, `rank ${r}`);
    const [{ result, rewards }] = await old.query('SELECT result, rewards FROM results WHERE battle = $1', [`b${r}`]);
    assert.deepEqual([result, rewards], [{ foe: { rank: want } }, { before: { rank: want }, after: { rank: want }, ranks: fresh.includes(r) ? [] : [want] }], `rank ${r}`);
  }
  const again = place.open();
  assert.equal((await again.query('SELECT parts FROM players'))[0].parts, 507, 'once');
});

test('what the deeds to come count is filled for the past: fallen HQs from the battles, units from the logs that name their battle', async (t) => {
  const place = await testSchema(t), old = await before(place, [{ rp: 500 }, { rp: 10 }]);
  const play = (battle, side, vs, outcome, reason, seconds = 400) => old.query("INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds) VALUES ('p0', $1, now(), $2, $3, $4, $5, $6)", [battle, side, vs, outcome, reason, seconds]);
  const game = (battle, record) => old.query('INSERT INTO games (ended, record, battle) VALUES (now(), $1, $2)', [JSON.stringify(record), battle]);
  const sides = [{ bought: { light: 3, heavy: 0 } }, { bought: { lynx: 1, light: 1 } }];
  await play('a', 0, 'person', 'win', 'buildings'); await game('a', { sides });
  await play('b', 1, 'stand-in', 'win', 'time'); await game('b', { sides });
  await play('c', 0, 'person', 'draw', 'buildings'); await game('c', { sides });
  await play('d', 0, 'computer', 'win', 'buildings'); await game('d', { sides });
  await play('e', 0, 'person', 'win', 'left', 20); await game('e', { sides });
  await play('f', null, 'person', 'win', 'buildings'); // before #460: no side, no log that names it
  await play('g', 0, 'person', 'win', 'left'); await game('g', { sides: 'odd' }); await game(null, {});
  const db = place.open(), players = store(db);
  assert.deepEqual((await players.read('p0')).counts, { hqs: 3, wonWith: { light: 2, lynx: 1 } });
  assert.deepEqual((await players.read('p1')).counts, { hqs: 0, wonWith: {} });
});

test('a change that fails half way leaves schema 9 as it was', async (t) => {
  const place = await testSchema(t), old = await before(place, [{ rp: 500 }]);
  await old.query("INSERT INTO computers VALUES ('c', 'c', 4, 'anchor', 'woodland')");
  const broken = place.open({ migrations: [...MIGRATIONS.slice(0, NINE), async (client) => { await ranks15(client); throw new Error('cut'); }] });
  await assert.rejects(broken.ready(), /cut/);
  assert.equal((await old.query('SELECT rank FROM computers'))[0].rank, 4);
  assert.equal((await old.query('SELECT version FROM schema_version'))[0].version, NINE);
});

test('published numbers in the words of the road: nothing published is nothing, odd ones do no harm, and the result is one /admin takes', () => {
  assert.deepEqual(toRoad({}), {});
  assert.deepEqual(toRoad({ points: { 2: 100 }, rewards: { win: 20 }, nope: 3 }), {}, 'the defaults of then are no change');
  for (const diff of [PUBLISHED, { points: { 2: 50, 3: 60, 4: 70, 5: 80, 6: 90, 7: 100, 8: 110, 9: 120, 10: 130 } }, { rewards: { win: 1000, draw: 1000 } }, { rewards: { draw: 20 } }, { rewards: { win: 0, draw: 0 } }, { points: { 10: 9e6 } }, { opens: { light: 4 }, prices: { mortar: 50 } }]) {
    const road = toRoad(diff), checked = checkTuning(road);
    assert.deepEqual(checked.problems, [], JSON.stringify(diff));
    const old = { 1: 0, 2: 100, 3: 350, 4: 900, 5: 2000, 6: 3500, 7: 5500, 8: 8000, 9: 12000, 10: 17000, ...diff.points }, { ranks } = catalogOf(progressOf(tuningOf(checked.diff)));
    for (let r = 1; r <= 10; r++) assert.equal(rankOf(old[r], ranks), FROM_TEN[r - 1], `rank ${r} keeps its points`);
  }
  assert.equal(TUNING.prices.heavy, 500);
});

test('the road the migration writes to is the one it comes with: every stop of it, in the same order, also when the ranks were moved (#472)', () => {
  const order = (c) => c.stops.toSorted((a, b) => a.points - b.points).map((x) => x.id), stops = catalogOf(progressOf(TUNING)).stops;
  const points = { 2: 200, 3: 700, 4: 1800, 5: 4000, 6: 7000, 7: 11000, 8: 16000, 9: 24000, 10: 34000 }; // everything twice as far
  const road = toRoad({ points }), c = catalogOf(progressOf(tuningOf(road)));
  assert.deepEqual(Object.keys(road.points).sort(), stops.map((x) => x.id).filter((id) => id !== 'rookie').sort(), 'no stop is forgotten and none is unknown');
  for (const x of stops) assert.equal(c.stops.find((y) => y.id === x.id).points, 2 * x.points, x.id);
  const near = catalogOf(progressOf(tuningOf(toRoad({ points: { 5: 2600, 6: 3000, 10: 20000 } }))));
  assert.deepEqual(order(near), order({ stops }), 'Dune stays above the parts before it');
});

test('whatever was published on the ten ranks becomes a road that /admin takes, with the three first units free at the first stop, and nobody falls', () => {
  const random = mulberry32(452), upTo = (n) => Math.floor(random() * n), junk = [null, -1, 1.5, 'x', 1e12, {}, 99];
  const check = (diff) => {
    const road = toRoad(diff), { problems } = checkTuning(road), c = catalogOf(progressOf(tuningOf(road))), what = JSON.stringify(diff);
    assert.deepEqual(problems, [], what);
    for (const k of ['buggy', 'light', 'mortar']) assert.ok(c.stops.find((s) => s.id === 'rookie').units.includes(k) && !c.prices[k], `${k}: ${what}`);
    return c.ranks;
  };
  check({ opens: { buggy: 4, light: 0, mortar: 2 } });
  check({ prices: { buggy: 10, light: 20, mortar: 30 }, opens: { lynx: 0 } });
  for (const bad of [null, 5, [], 'x', { points: null }, { opens: { heavy: 99 } }, { points: { 10: 1e7 } }]) check(bad);
  const close = check({ points: { 2: 100, 3: 101, 4: 102, 5: 103, 6: 104, 7: 105, 8: 106, 9: 107, 10: 108 } });
  assert.deepEqual([0, 100, 101, 102, 103, 104, 105, 106, 107, 108].map((rp, i) => rankOf(rp, close) >= FROM_TEN[i]), Array(10).fill(true), 'one point apart: nobody falls');
  check({ points: { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 7: 6, 8: 7, 9: 8, 10: 9 } }); // no room below: only that it is a road
  for (let i = 0; i < 3000; i++) {
    let p = 14; // room for the five new ones below
    const gap = [2, 5, 400, 1e5][i % 4], points = Object.fromEntries([2, 3, 4, 5, 6, 7, 8, 9, 10].map((r) => [r, p += 1 + upTo(gap)])), diff = { points, rewards: {}, prices: {}, opens: {} };
    for (const k of ['win', 'draw', 'rpPer', 'partsPer']) if (random() < 0.4) diff.rewards[k] = upTo(1001);
    for (const k of [...START, ...SOLD, 'artillery', 'breaker', 'raider']) { if (random() < 0.3) diff.prices[k] = upTo(2000); if (random() < 0.3) diff.opens[k] = upTo(11); }
    const ranks = check(diff);
    for (const [r, at] of Object.entries(points)) assert.ok(rankOf(at, ranks) >= FROM_TEN[r - 1], `rank ${r}: ${JSON.stringify(points)}`);
    if (i % 5 === 0) { for (const of of Object.values(diff)) for (const k of Object.keys(of)) if (random() < 0.3) of[k] = junk[upTo(junk.length)]; check(diff); }
  }
});

test('published with a price on the first units: after the change a new player can be made', async (t) => {
  const place = await testSchema(t), old = await before(place, [{ rp: 10, parts: 5 }]);
  await old.query("INSERT INTO published VALUES ('progress', 1, now(), '', 1000, $1)", [{ prices: { buggy: 10, light: 20, mortar: 30 } }]);
  const db = place.open(), progress = createProgress({ db });
  assert.ok(await progress.store.load());
  const players = store(db, progress), { player } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  assert.deepEqual(player.units, ['buggy', 'light', 'mortar']);
  assert.equal((await db.query("SELECT parts FROM players WHERE id = 'p0'"))[0].parts, 5, 'and nothing back for what everybody got free');
});
