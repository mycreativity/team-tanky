// Units are given, not bought (#487): at its stop, for everyone; parts are for camos only. The migration to schema 11 (server/units_given.js) gives
// back what was paid, once; an older app that still asks to buy pays nothing; the four stops that became looks. On made-up players in the shape of
// the live ones, in throwaway schemas (helpers/db.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIGRATIONS } from '../server/db.js';
import { unitsGiven } from '../server/units_given.js';
import { createPlayers } from '../server/journey/players.js';
import { createProgress } from '../server/journey/progress.js';
import { createAnswers, toPlayer } from '../server/journey/ask.js';
import { catalogOf, earned, lookAt } from '../src/journey/data/progress.js';
import { CAMOS, STICKERS, camoOf, deedOf, lookMet, lookProgress, stickerOf } from '../src/journey/data/looks.js';
import { STOPS, stopOfLook } from '../src/journey/data/road.js';
import { newsView, refundView } from '../src/journey/screens/road/model.js';
import { partsTable } from '../tools/parts_table.mjs';
import { testSchema } from './helpers/db.js';

const TEN = MIGRATIONS.indexOf(unitsGiven); // the schemas before it
const SOLD = ['heavy', 'atgm', 'airdefence', 'raider', 'howitzer', 'uav', 'radar', 'bomber'];
const EARLY = { heavy: 0, atgm: 0, airdefence: 0, howitzer: 0, uav: 0, radar: 0, bomber: 0, artillery: 2000, breaker: 2000 }; // what schema 10 wrote for who was here
const FIRST = ['buggy', 'light', 'mortar', 'lynx', 'laser'];
const NOW = '2026-12-23T12:00:00Z';
/** The parts on J10f as the app of before #487 adds them up (newsView in road/model.js at ab5913b6): it knows `parts` and `back`, and nothing of `refund`. */
const partsInOldApp = (news) => (news.parts ?? 0) + (news.back ?? 0);
const UNDO = fs.readFileSync(new URL('../tools/db/undo_units_given.sql', import.meta.url), 'utf8');

/** A database of schema 10 with `rows` {rp, parts, earned, units: {kind: since} | [kind], camos, early, stops, road, news, loadout}: p0, p1, ... */
async function before(place, rows) {
  const db = place.open({ migrations: MIGRATIONS.slice(0, TEN) });
  for (const [i, r] of rows.entries()) {
    const id = `p${i}`, units = Array.isArray(r.units ?? []) ? Object.fromEntries((r.units ?? []).map((k) => [k, NOW])) : r.units;
    await db.query(`INSERT INTO players (id, name, name_key, setup, rp, parts, parts_earned, loadout, sticker, camo, created, changed, early, stops, road, road_news)
      VALUES ($1, $1, $1, 'done', $2, $3, $4, $5, 'anchor', 'woodland', now(), now(), $6, $7, $8, $9)`,
    [id, r.rp, r.parts ?? 0, r.earned ?? r.parts ?? 0, JSON.stringify(r.loadout ?? ['buggy', 'light', 'mortar', null, null, null]), r.early === undefined ? EARLY : r.early, JSON.stringify(r.stops ?? []), r.road ?? -1, r.news ?? null]);
    const own = (what, thing, at = NOW) => db.query('INSERT INTO owned VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [id, what, thing, at]);
    for (const k of r.first ?? FIRST) await own('unit', k);
    for (const [k, at] of Object.entries(units)) await own('unit', k, at);
    for (const x of ['anchor', 'mountain', 'bolt', 'star', 'crosshair', 'shield', ...r.stickers ?? []]) await own('sticker', x);
    for (const x of ['woodland', ...r.camos ?? []]) await own('camo', x);
  }
  return db;
}
const row = async (db, id) => (await db.query('SELECT * FROM players WHERE id = $1', [id]))[0];
const again = (db) => db.transaction(() => unitsGiven({ query: async (sql, values) => ({ rows: await db.query(sql, values) }) }));
const answers = (db, progress = createProgress()) => {
  const players = createPlayers(db, { catalog: progress.catalog });
  const answer = createAnswers({ players, now: () => 0, more: progress.asks, limits: { create: {}, name: {}, write: {} } });
  return { players, progress, ask: (id, what, args) => answer({ id, token: 'x', address: '' }, { do: what, args }) };
};

test('the live ones: 0, 162 and 179 points with bought units, looks and a full loadout: every unit stays, the parts are back, and nothing more is given', async (t) => {
  const place = await testSchema(t);
  const row6 = ['heavy', 'atgm', 'buggy', 'lynx', 'laser', 'raider'];
  await before(place, [
    { rp: 0 },
    { rp: 162, earned: 1900, parts: 800, units: ['heavy', 'atgm', 'raider'], camos: ['desert', 'ocean'], stickers: ['helmet'], loadout: row6, news: { stops: [], loops: 0, parts: 0, units: [], stickers: [], camos: [], back: 500 } }, // 1000 + 600 - 500 back
    { rp: 179, earned: 700, parts: 100, units: ['uav', 'raider'] },
  ]);
  const { players } = answers(place.open()), got = [];
  for (const id of ['p0', 'p1', 'p2']) got.push((await players.change(id)).player); // the hello
  assert.deepEqual(got.map((p) => p.parts), [0, 800 + 1100 + 250, 100 + 600 + 250], 'the refund, and the parts of the stops passed');
  assert.deepEqual(got.map((p) => SOLD.filter((k) => p.units.includes(k))), [[], ['heavy', 'atgm', 'raider'], ['raider', 'uav']], 'what is theirs stays, at any rank; the right to buy early gives nothing');
  assert.ok(got.every((p) => !p.units.includes('artillery') && !p.units.includes('breaker')));
  assert.deepEqual([got[1].loadout, got[1].camos.includes('ocean'), got[1].stickers.includes('helmet')], [row6, true, true]);
  const news = toPlayer(got[1]).roadNews;
  assert.deepEqual([news.back, news.refund, news.parts], [500 + 1100, { parts: 1100, units: ['atgm', 'heavy'] }, 250], 'what waited to be told is still told');
  assert.equal(got[0].roadNews, null);
  assert.equal(partsInOldApp(news), 1850, 'an app of before shows all of it on its one screen');
  assert.deepEqual([refundView(news).parts, newsView(news).parts], [1600, 250], 'this one shows the same parts, on two');
});

test('the refund comes once: two servers at once, the migration again, the game opened again, and the news gone after it was seen', async (t) => {
  const place = await testSchema(t);
  await (await before(place, [{ rp: 179, earned: 1000, parts: 400, units: ['howitzer'], road: 179, stops: ['rookie', 'parts-20', 'gunner', 'chevrons', 'corporal', 'parts-150'] }])).close();
  const db = place.open(), other = place.open();
  await Promise.all([db.ready(), other.ready()]);
  const { players, ask } = answers(db);
  assert.equal((await players.change('p0')).player.parts, 1000);
  await again(db);
  assert.equal((await players.change('p0')).player.parts, 1000);
  assert.equal((await row(db, 'p0')).parts_earned, 1000, 'it is no income');
  assert.equal((await ask('p0', 'news.seen', { what: 'road' })).player.roadNews, undefined);
  await again(db);
  assert.equal((await players.change('p0')).player.roadNews, null);
  // what is given from now on is never taken for bought
  await players.change('p0', (p) => { p.rp = 17000; });
  const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  await players.change(fresh.id, (p) => { p.rp = 900; });
  const had = [(await row(db, 'p0')).parts, (await row(db, fresh.id)).parts];
  await again(db);
  assert.deepEqual([(await row(db, 'p0')).parts, (await row(db, fresh.id)).parts], had);
});

test('how much: the price of then, or what the player\'s parts say it paid when that is more; never for what was given', async (t) => {
  const place = await testSchema(t), then = '2026-12-20T12:00:00Z';
  const old = await before(place, [
    { rp: 10, earned: 1000, parts: 0, units: { airdefence: then } }, // 0: the Mantis at its first price
    { rp: 10, earned: 1000, parts: 400, units: ['airdefence'] }, // 1: and at the later one
    { rp: 10, earned: 0, parts: 9000, units: { airdefence: then, heavy: then } }, // 2: parts put in by hand: the sums say nothing, the price does
    { rp: 3000, earned: 3000, parts: 2400, units: ['raider'], early: null }, // 3: a Fox that was bought
    { rp: 3000, earned: 3000, parts: 2400, units: ['raider'], camos: ['patchwork'] }, // 4: a Fox that was given, and a camo
    { rp: 700, earned: 2000, parts: 500, units: ['heavy'], camos: ['burnt', 'drybed'] }, // 5: 500 for the Bison; the camos stay paid
    { rp: 40, earned: 700, parts: 1700, units: ['uav'] }, // 6: corrected in /admin: + 1 600, and 600 paid
    { rp: 40, earned: 900, parts: 200, units: ['radar'] }, // 7: bought for 700, as was published
    { rp: 40, earned: 900, parts: 900, units: { bomber: '2026-12-23T18:00:00Z' } }, // 8: free for a while: given
    { rp: 12000, earned: 50, parts: 50, units: ['artillery', 'breaker'] }, // 9: given
    { rp: 0, earned: 9, parts: 2147483000, units: ['uav'] }, // 10: a full purse
  ]);
  await old.query("INSERT INTO actions (at, what, subject, player, reason, data) VALUES (now(), 'player.points', 'player', 'p6', 'why', $1)", [{ rp: { from: 40, to: 40 }, parts: { from: 100, to: 1700 } }]);
  await old.query("INSERT INTO published VALUES ('progress', 1, '2026-12-23T10:00:00Z', '', 1000, $1), ('progress', 2, '2026-12-23T17:00:00Z', '', 1000, $2)", [{ prices: { radar: 700 } }, { prices: { bomber: 0 } }]);
  const parts = (db) => db.query('SELECT id, parts::int AS parts FROM players').then((l) => Object.fromEntries(l.map((r) => [r.id, r.parts])));
  const had = await parts(old), now = await parts(place.open());
  assert.deepEqual(Object.keys(had).sort((a, b) => a.slice(1) - b.slice(1)).map((id) => now[id] - had[id]), [1000, 600, 1500, 600, 0, 500, 600, 700, 0, 0, 0]);
});

test('and back to schema 10: nobody loses anything, and the way forward pays only for what was bought in between', async (t) => {
  assert.equal(TEN, 10, 'a schema that came in between: the numbers in tools/db/undo_units_given.sql too');
  const place = await testSchema(t);
  await (await before(place, [{ rp: 400, earned: 1500, parts: 900, units: ['uav'] }])).close();
  const eleven = MIGRATIONS.slice(0, TEN + 1); // the server of schema 11: a later one goes back with its own script first
  const db = place.open({ migrations: eleven }), { players } = answers(db);
  const { player: p } = await players.change('p0');
  assert.ok(p.units.includes('heavy'), 'given at Sergeant');
  const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  await players.change(fresh.id, (q) => { q.rp = 350; });
  await db.transaction(() => db.query(UNDO));
  const ten = place.open({ migrations: MIGRATIONS.slice(0, TEN) });
  assert.equal((await ten.query('SELECT version FROM schema_version'))[0].version, 10);
  assert.deepEqual([(await row(ten, 'p0')).parts, (await ten.query("SELECT 1 FROM owned WHERE player = 'p0' AND id IN ('uav', 'heavy')")).length, (await row(ten, 'p0')).early], [p.parts, 2, EARLY]);
  await ten.query("UPDATE players SET parts = parts - 600 WHERE id = 'p0'"); // the old server sells a Viper
  await ten.query("INSERT INTO owned VALUES ('p0', 'unit', 'atgm', now())");
  const had = (await row(ten, fresh.id)).parts, forward = place.open({ migrations: eleven });
  assert.deepEqual([(await row(forward, 'p0')).parts, (await row(forward, fresh.id)).parts], [p.parts, had]);
  assert.deepEqual((await row(forward, 'p0')).road_news.refund, { parts: 1200, units: ['uav', 'atgm'] });
});

test('every unit is given at its stop, for everyone, and may go in the loadout at once; there is no price', async (t) => {
  const place = await testSchema(t);
  await before(place, [{ rp: 0 }]);
  const { players, ask } = answers(place.open()), c = catalogOf();
  assert.deepEqual([c.prices, c.opens], [{}, {}], 'still there for an app that reads them');
  const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  for (const id of ['p0', fresh.id]) for (const s of c.stops.filter((x) => x.units && x.points)) {
    const less = (await players.change(id, (p) => { p.rp = s.points - 1; })).player, { player, got } = await players.change(id, (p) => { p.rp = s.points; });
    for (const k of s.units) assert.deepEqual([less.units.includes(k) && !FIRST.includes(k), player.units.includes(k), less.units.includes(k) || player.news.loadout], [false, true, true], `${k} for ${id}`);
    assert.equal(player.parts - less.parts, got.parts);
    assert.equal((await ask(id, 'loadout.set', { loadout: [s.units[0], 'buggy', null, null, null, null] })).error, undefined, s.id);
  }
});

test('an older app that asks to buy a unit: a clean answer, and it pays nothing', async (t) => {
  const place = await testSchema(t);
  await before(place, [{ rp: 162, parts: 5000 }]);
  const { players, ask } = answers(place.open());
  const buy = (kind) => ask('p0', 'unit.buy', { kind });
  assert.deepEqual([await buy('heavy'), await buy('raider'), await buy('nope')], [{ error: 'locked', rank: 4 }, { error: 'locked', rank: 8 }, { error: 'unknown' }]);
  const owned = await buy('light');
  assert.deepEqual([owned.error, owned.player.parts], ['owned', 5250]);
  await players.db.query("UPDATE players SET rp = 350 WHERE id = 'p0'"); // past its stop, and not given yet: the ask itself finds it
  const now = await buy('heavy');
  assert.deepEqual([now.error, now.player.units.includes('heavy'), now.player.parts], ['owned', true, 5250]);
  assert.ok((await players.read('p0')).units.includes('heavy'), 'and it is stored');
});

test('a camo never costs an older app more than the price it shows; a page of now says its price', async (t) => {
  const place = await testSchema(t);
  await before(place, [{ rp: 12000, parts: 10000 }]);
  const { players, ask } = answers(place.open());
  const paid = async (camo, price) => { const a = (await players.change('p0')).player.parts, out = await ask('p0', 'look.buy', { camo, ...(price && { price }) }); return out.error ?? a - out.player.parts; };
  assert.equal(await paid('jade'), 1200, 'it says 1 200');
  assert.equal(await paid('drybed'), 150, 'cheaper now');
  assert.equal(await paid('harlequin', 1500), 'bad', 'another price than that of now: nothing is paid');
  assert.equal(await paid('harlequin', 2100), 2100);
  assert.deepEqual(await ask('p0', 'look.buy', { camo: 'hotrod' }), { error: 'locked', rank: 14 });
});

test('the camos for sale: prices and ranks of #487, 28 750 parts together', () => {
  const sale = Object.fromEntries(CAMOS.filter((c) => c.get.price).map((c) => [c.id, [c.get.price, c.get.from]]));
  assert.deepEqual(sale, { drybed: [150, 3], patchwork: [300, 4], burnt: [450, 5], rattler: [650, 6], patina: [900, 7], giraffe: [1100, 8], regatta: [1300, 9], nightfall: [1500, 10], jade: [1800, 11], harlequin: [2100, 11],
    peacock: [2400, 12], koi: [2800, 13], galaxy: [3300, 13], hotrod: [4000, 14], wyvern: [6000, 15] });
  assert.equal(Object.values(sale).reduce((n, [p]) => n + p, 0), 28750);
});

const FOUR = [['stickers', 'owl', 6800, { battles: 180 }], ['camos', 'toxic', 9550, { won: 125 }], ['camos', 'leopard', 12400, { battles: 330 }], ['camos', 'dazzle', 14050, { battles: 400 }]];

test('the four looks with two sources: the stop or the deed, whichever comes first', () => {
  const c = catalogOf();
  assert.deepEqual([...STICKERS, ...CAMOS].filter((l) => l.get.road && deedOf(l)).map((l) => l.id), FOUR.map(([, id]) => id));
  for (const [list, id, points, deed] of FOUR) {
    const look = stickerOf(id) ?? camoOf(id), [[what, need]] = Object.entries(deed);
    assert.deepEqual([look.get, stopOfLook(list, id).points, deedOf(look)], [{ road: true, ...deed }, points, deed]);
    const has = (rp, n) => earned({ rp, stats: { [what]: n }, counts: {} }, c)[list].includes(id);
    assert.deepEqual([has(points - 1, need - 1), has(points, 0), has(0, need), has(points, need)], [false, true, true, true], id);
    assert.deepEqual([lookMet(look, { rp: 0, stats: { [what]: need } }), lookMet(look, { rp: points, stats: {} }), lookMet(look, { rp: 0, stats: {} })], [true, true, false]);
    assert.deepEqual(lookProgress(look, { rp: 5, stats: { [what]: 7 } }), { what: 'road', have: 5, need: points, or: { what, have: 7, need } });
    assert.ok(lookAt(look, c) <= need * (what === 'won' ? 2 : 1));
  }
  assert.equal(deedOf(stickerOf('wolf')), null);
});

test('who passed the changed stops already: nobody pays back, a paid stop pays no second time, and the four looks come once', async (t) => {
  const place = await testSchema(t), passed = (rp, ids) => STOPS.filter((s) => s.points <= rp && !['owl', 'toxic', 'leopard', 'dazzle'].includes(s.id)).map((s) => s.id).concat(ids);
  const four = ['parts-7200', 'parts-9550', 'parts-12400', 'parts-14050'], start = { units: ['heavy', 'raider'], earned: 7000, parts: 6500 };
  await before(place, [
    { ...start, rp: 15000, road: 15000, stops: passed(15000, four) }, // paid by the road of before
    { ...start, rp: 15000 }, // nothing paid yet: -1
    { ...start, rp: 15000, road: 15000, stops: passed(15000, four), stickers: ['owl'], camos: ['toxic', 'leopard', 'dazzle'] }, // has them by their deeds
  ]);
  const { players } = answers(place.open()), [a, b, c] = await Promise.all(['p0', 'p1', 'p2'].map(async (id) => (await players.change(id)).player));
  const all = (p) => [p.stickers.includes('owl'), ...['toxic', 'leopard', 'dazzle'].map((x) => p.camos.includes(x))];
  assert.deepEqual([all(a), all(b), all(c)], Array(3).fill([true, true, true, true]));
  assert.equal(a.parts, 6500 + 500, 'the Bison comes back; not one part for a stop');
  assert.equal(b.parts, 6500 + 500 + STOPS.filter((s) => s.points <= 15000).reduce((n, s) => n + (s.parts ?? 0), 0));
  assert.ok(a.roadNews.stickers.includes('owl') && a.roadNews.camos.includes('dazzle'), 'it is told');
  assert.ok(!c.roadNews.stickers.includes('owl') && !c.roadNews.camos.includes('toxic'), 'nothing new for who had them');
  for (const p of [a, b, c]) assert.deepEqual((await players.change(p.id)).player, p, 'once');
  // the deed first, the stop later: it counts as passed and gives nothing
  const { player: fresh } = await players.create({ token: 'x'.repeat(24), name: 'Fresh', setup: 'done' });
  const deed = (await players.change(fresh.id, (p) => { p.rp = 6700; p.stats.battles = 180; })).player;
  const stop = await players.change(fresh.id, (p) => { p.rp = 6800; });
  assert.deepEqual([deed.stickers.includes('owl'), stop.got, stop.player.stickers.length - deed.stickers.length], [true, { stops: ['owl'], loops: 0, parts: 0 }, 0]);
});

test('the part stops: 750 at Brigadier, 1 000 at General, then 100 every 300 points', () => {
  const c = catalogOf(), parts = (id) => c.stops.find((s) => s.id === id).parts;
  assert.deepEqual([parts('brigadier'), parts('general'), c.loop], [750, 1000, { from: 17000, step: 300, parts: 100 }]);
});

test('parts earned against camos for sale, for who wins half: from Corporal on one can be bought, and at General not all of them', () => {
  const rows = partsTable();
  assert.equal(rows.length, 15);
  assert.deepEqual([rows.at(-1).open, rows.at(-1).price], [15, 28750]);
  assert.ok(rows.at(-1).earned > 24000 && rows.at(-1).earned < rows.at(-1).price, `${rows.at(-1).earned} at General`);
  for (const r of rows.filter((x) => x.open)) assert.ok(r.earned >= Math.min(...CAMOS.filter((c) => c.get.price).map((c) => c.get.price)), `${r.rank}: one can be bought`);
});

test('who passed Major while it paid 500 parts gets the Vulture at the next hello (#437), keeps the parts, and can put it in the loadout', async (t) => {
  const db = (await testSchema(t)).open(), { players, ask } = answers(db);
  const { player: { id } } = await players.create({ token: 'x', name: 'Tester', setup: 'done' });
  const { player: past } = await players.change(id, (p) => { p.rp = 12000; });
  await db.query("DELETE FROM owned WHERE player = $1 AND id = 'airstrike'", [id]); // as before #437: the stop is in `stops`, its parts are paid
  assert.ok(past.stops.includes('major'));
  const { player } = await players.change(id);
  assert.ok(player.units.includes('airstrike'));
  assert.equal(player.parts, past.parts);
  const loadout = ['airstrike', 'light', null, null, null, null], out = await ask(id, 'loadout.set', { loadout });
  assert.equal(out.error, undefined);
  assert.deepEqual((await players.change(id)).player.loadout, loadout);
});
