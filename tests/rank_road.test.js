// The rank road (#452): the table of stops, what the server pays and when, the rates, the endless part, the older app, and the computer's people.
import { EMOTES } from '../src/journey/data/emotes.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STOPS, stopOfLook } from '../src/journey/data/road.js';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { RANKS } from '../src/journey/data/ranks.js';
import { hallsShown } from '../src/journey/data/halls.js';
import { PROGRESS, TUNING, battlesTo, catalogOf, checkTuning, loopStops, looksOfRank, progressOf, rankOf, rewardOf, tuningOf } from '../src/journey/data/progress.js';
import { SHOWN_KINDS } from '../src/sim/kinds.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { createProgress } from '../server/journey/progress.js';
import { RANK_SPREAD, createComputers, createResults, highest } from '../server/journey/results.js';
import { botUnits } from '../server/journey/manager.js';
import { toPlayer } from '../server/journey/ask.js';
import { catalogFor, forOldApp, oldRank } from '../server/journey/views.js';
import { botHeavyMax } from '../src/sim/loadout.js';
import { KINDS } from '../src/sim/kinds.js';
import { testDb, testSchema } from './helpers/db.js';

const C = catalogOf();
const at = (id) => STOPS.find((s) => s.id === id).points;

// --- the table

test('the road: 15 ranks, each id once, everything on it exists and stands there once', () => {
  assert.deepEqual(C.ranks.map((r) => r.points), [0, 40, 100, 350, 600, 900, 2000, 3500, 4500, 5500, 8000, 10000, 12000, 14500, 17000]);
  assert.deepEqual(RANKS.map((r) => r.name), ['Rookie', 'Gunner', 'Corporal', 'Sergeant', 'Demolisher', 'Marine', 'Commander', 'Lieutenant', 'Ace', 'Captain', 'Spy', 'Major', 'Colonel', 'Brigadier', 'General']);
  const once = (list) => { assert.equal(new Set(list).size, list.length); return [...list].sort(); };
  once(STOPS.map((s) => s.id));
  assert.deepEqual(once(STOPS.flatMap((s) => s.units ?? [])), [...SHOWN_KINDS].sort(), 'every unit');
  assert.deepEqual(once(STOPS.flatMap((s) => s.emotes ?? [])), EMOTES.slice(1).map((e) => e.id).sort(), 'every emote but the first, which is everybody\'s');
  for (const [list, looks] of [['stickers', STICKERS], ['camos', CAMOS]]) {
    assert.deepEqual(once(STOPS.flatMap((s) => s[list] ?? [])), looks.filter((l) => l.get.road || l.get.start).map((l) => l.id).sort(), 'the looks with get.road, and no other');
    for (const l of looks) assert.equal(!!stopOfLook(list, l.id), !!(l.get.road || l.get.start), l.id);
  }
  for (const s of STOPS) assert.ok(s.parts || s.units || s.camos || s.stickers || s.emotes, `${s.id} gives nothing`);
});

test('at General every unit is given, and the stops have paid 2 800 parts', () => {
  assert.deepEqual(C.ranks.flatMap((r) => r.units).sort(), [...SHOWN_KINDS].sort());
  assert.equal(C.stops.reduce((n, s) => n + (s.parts ?? 0), 0), 2800);
});

test('what a new player has, and what each rank opens', () => {
  assert.deepEqual(C.ranks[0].units, ['buggy', 'light', 'mortar']);
  assert.deepEqual([C.ranks[1].units, C.ranks[2].units, C.ranks[4].units, C.ranks[12].units], [['lynx'], ['laser'], ['breaker'], ['artillery']]);
  const rankFor = (k) => C.ranks.find((r) => r.units.includes(k)).id;
  assert.deepEqual(['heavy', 'atgm', 'airdefence', 'raider', 'howitzer', 'uav', 'radar', 'bomber', 'airstrike'].map(rankFor), [4, 6, 7, 8, 8, 9, 10, 11, 12]);
  assert.deepEqual([C.prices, C.opens], [{}, {}], 'nothing is for sale (#487)');
});

test('a stop, a look or a unit is added by data alone: a unit on a small stop counts for the rank after it', () => {
  const values = progressOf(tuningOf({ opens: { atgm: 'swamp', lynx: 'parts-150' } })), c = catalogOf(values);
  assert.deepEqual([c.ranks[3].units, c.stops.find((s) => s.id === 'swamp').units], [['lynx', 'atgm', 'heavy'], ['atgm']]);
  const future = catalogOf({ ...values, stops: [...values.stops, { id: 'x', points: 260, rank: null, units: ['no_such_kind'], stickers: [], camos: [], parts: 5 }] });
  assert.deepEqual(future.stops.at(-1), { id: 'x', points: 260, parts: 5 }, 'a kind that does not exist yet stays out');
});

test('the numbers of /admin: stops by id, the ranks rise, a small stop may stand anywhere', () => {
  assert.deepEqual(checkTuning({ points: { 'parts-20': 900 }, parts: { swamp: 40 }, loop: { step: 100 }, opens: { uav: 'gunner', bomber: '' } }).problems, []);
  for (const bad of [{ points: { gunner: 100 } }, { points: { rookie: 5 } }, { points: { nope: 5 } }, { opens: { uav: 'nope' } }, { opens: { uav: 5 } }, { parts: { swamp: -1 } }, { loop: { step: 0 } }, { rewards: { loss: 31 } }, { opens: { buggy: '', light: '', mortar: '' } }]) assert.ok(checkTuning(bad).problems.length, JSON.stringify(bad));
  assert.equal(Object.keys(TUNING.points).length, STOPS.length - 1, 'all but the start');
});

// --- the rates

test('a battle: 50, 30 and 20, a point for every 100 damage; a draw and a defeat pay their 30 and 20 from 100 damage on', () => {
  const rp = (outcome, damage, reason = 'buildings', vs = 'person') => { const r = rewardOf({ outcome, reason, me: { damage } }, C.rewards, vs).rp; return [r.result, r.score]; };
  assert.deepEqual([rp('win', 3200), rp('draw', 250), rp('draw', 100), rp('draw', 99), rp('draw', 0), rp('loss', 1000), rp('loss', 100), rp('loss', 99), rp('loss', 0)], [[50, 32], [30, 2], [30, 1], [0, 0], [0, 0], [20, 10], [20, 1], [0, 0], [0, 0]]);
  assert.deepEqual(rp('loss', 5000, 'left'), [0, 0], 'gave up: nothing');
  const at = (outcome, damage, rates) => rewardOf({ outcome, reason: 'time', me: { damage } }, { ...C.rewards, ...rates }, 'person').rp;
  assert.deepEqual([at('draw', 60, { payFrom: 200, rpPer: 50 }), at('draw', 60, { payFrom: 50 }).result, at('loss', 60, { payFrom: 50 }).result], [{ result: 0, score: 1 }, 30, 20], 'under it only the score; one number of /admin for both');
  assert.deepEqual([rp('win', 5000, 'buildings', 'computer'), rp('loss', 5000, 'buildings', 'computer')], [[0, 0], [0, 0]]);
  assert.deepEqual(rp('draw', 500, 'server'), [0, 5]);
  const pace = [0.3, 0.5, 0.7].map((share) => battlesTo(17000, C.rewards, share));
  assert.ok(Math.abs(pace[0] - 379) < 12 && Math.abs(pace[1] - 307) < 10 && Math.abs(pace[2] - 258) < 10, `General after ${pace}`);
});

test('a win because the other one left: full from 1 000 damage or 3 minutes on, else 10 and a word why; the fallen HQ and the clock pay as before', () => {
  const won = (damage, seconds, reason = 'left', vs = 'person', rates = C.rewards) => rewardOf({ outcome: 'win', reason, seconds, me: { damage } }, rates, vs);
  const of = (...a) => { const r = won(...a); return [r.rp.result, r.rp.score, r.parts, r.less]; };
  assert.deepEqual([of(0, 5), of(999, 179)], [[10, 0, 0, 'left'], [10, 9, 33, 'left']]);
  assert.deepEqual([of(1000, 5), of(0, 180)], [[50, 10, 33, undefined], [50, 0, 0, undefined]]);
  assert.deepEqual([of(0, 5, 'buildings'), of(0, 5, 'time')], [[50, 0, 0, undefined], [50, 0, 0, undefined]]);
  assert.deepEqual([of(300, 5, 'left', 'computer'), of(300, 5, 'left', 'stand-in')], [[0, 0, 10, 'computer'], [10, 3, 10, 'left']], 'the computer by choice gives no points at all');
  assert.deepEqual(of(0, 5, 'left', 'person', { ...C.rewards, leftWin: 25, leftSeconds: 4 }), [50, 0, 0, undefined], 'the numbers of /admin');
  assert.ok(checkTuning({ rewards: { leftWin: 51 } }).problems.length);
});

// --- paid once

let n = 0;
const end = (outcome = 'win', damage = 0, reason = 'buildings') => ({ id: `b${++n}`, outcome, reason, seconds: 600, me: { damage, destroyed: 0, lost: 0, shots: 0, hits: 0, buildingsLost: [] }, foe: { name: 'Raven', rank: 1, sticker: 'bolt', camo: 'woodland' } });
async function store(db, progress = createProgress()) {
  const players = createPlayers(db, { catalog: progress.catalog }), results = createResults(players, { reward: progress.reward, finish: progress.finish });
  const id = await players.idOf('t'.repeat(24)) ?? (await players.create({ token: 't'.repeat(24), name: 'Marten', setup: 'done' })).player.id;
  return { players, progress, id, save: async (r, rates = null) => (await results.save({ player: id, side: 0, vs: 'person', result: r, rates })).result.rewards, read: () => players.read(id), go: (rp) => players.change(id, (p) => { p.rp = rp; }) };
}

test('the first battle already gives a stop, also a lost one; a rank passed has its stop, its unit and its camo', async (t) => {
  const s = await store(await testDb(t));
  const lost = await s.save(end('loss', 300));
  assert.deepEqual([lost.rp, lost.stops, lost.roadParts, lost.parts, lost.before.parts, lost.after.parts], [{ result: 20, score: 3 }, ['parts-20'], 100, 10, 0, 110]);
  const won = await s.save(end('win', 1000));
  assert.deepEqual([won.stops, won.ranks, won.units, won.stickers, won.camos, won.roadParts, won.loops], [['gunner', 'chevrons'], [2], ['lynx'], ['chevrons'], ['desert'], 0, 0]);
  const p = await s.read();
  assert.deepEqual([p.roadNews, p.stats.parts, p.lastParts], [null, 143, [10, 33]], 'a battle tells its own; the mean of the last battles is without the road');
});

test('two results at the same moment on two servers, and the same one twice: every stop once', async (t) => {
  const place = await testSchema(t), one = await store(place.open()), two = await store(place.open());
  await one.go(19);
  const a = end(), b = end();
  const got = await Promise.all([one.save(a), two.save(b), two.save(a), one.save(b)]);
  const p = await one.read();
  assert.equal(p.rp, 119);
  assert.equal(p.parts, 100);
  assert.deepEqual([got[0].stops, got[1].stops].flat().sort(), ['chevrons', 'corporal', 'gunner', 'parts-20'], 'each in one of the two battles');
  assert.deepEqual([got[2], got[3]], [got[0], got[1]]);
  const later = await store(place.open()); // a restart
  assert.deepEqual(await later.save(a), got[0]);
  assert.equal((await later.read()).parts, 100);
});

test('a table changed in /admin: a stop that moves up behind a player is not paid again, one that comes down past him pays him nothing', async (t) => {
  const s = await store(await testDb(t));
  await s.go(160); // parts-20 and parts-150: 250
  const publish = async (diff) => { assert.ok((await s.progress.store.publish(diff)).version, JSON.stringify(diff)); return (await s.players.change(s.id)).player; };
  assert.equal((await publish({ points: { 'parts-150': 170 } })).parts, 250);
  let now = await s.read();
  assert.deepEqual([now.rp, now.paidAhead], [160, ['parts-150']], 'paid, but above the points now: the page is told');
  assert.deepEqual(toPlayer(now).paidAhead, ['parts-150']);
  assert.equal((await s.save(end())).roadParts, 0, 'passed a second time');
  now = await s.read();
  assert.ok(!('paidAhead' in now), 'normally absent');
  assert.equal((await publish({})).parts, 250);
  let p = await publish({ points: { 'parts-530': 205 } }); // he has 210
  assert.deepEqual([p.parts, p.roadNews, p.stops.includes('parts-530')], [250, null, false], 'the parts are for who passes it');
  p = await publish({ points: { 'parts-530': 230 } });
  assert.equal((await s.save(end())).roadParts, 200, 'moved up again and passed: paid');
  p = await publish({});
  assert.equal(p.parts, 450);
  assert.equal((await publish({ parts: { 'parts-20': 5000 } })).parts, 450, 'a bigger prize is for who comes after');
  assert.equal((await publish({ opens: { breaker: 'gunner' } })).roadNews.units.at(-1), 'breaker');
});

test('a release that adds stops and mixes the list: found by id; who is past a new one gets its look, not its parts', async (t) => {
  const progress = createProgress();
  let c = progress.catalog();
  const players = createPlayers(await testDb(t), { catalog: () => c });
  const { player: { id } } = await players.create({ token: 't'.repeat(24), name: 'Marten', setup: 'done' });
  const before = (await players.change(id, (p) => { p.rp = 500; })).player;
  const values = progressOf(), add = (sid, points, more) => ({ id: sid, points, rank: null, units: [], stickers: [], camos: [], parts: 0, ...more });
  c = catalogOf({ ...values, stops: [add('new-look', 110, { camos: ['gold'], parts: 70 }), add('new-parts', 120, { parts: 900 }), ...values.stops.toReversed(), add('new-ahead', 505, { parts: 30, stickers: ['goldeagle'] })] });
  assert.deepEqual(c.ranks, progress.catalog().ranks, 'the order of the list says nothing');
  const { player: p, was } = await players.change(id);
  assert.deepEqual([p.parts, p.stops, p.camos.includes('gold'), p.stickers.includes('goldeagle'), was.rank], [before.parts, before.stops, true, false, before.rank]);
  assert.deepEqual(p.roadNews.camos.at(-1), 'gold');
  const { got, player } = await players.change(id, (q) => { q.rp = 510; });
  assert.deepEqual([got.stops, got.parts, player.stickers.includes('goldeagle')], [['new-ahead'], 30, true]);
  c = catalogOf({ ...values, stops: [...values.stops, add('new-parts', 520, { parts: 900 })] });
  assert.equal((await players.change(id, (q) => { q.rp = 525; })).got.parts, 900, 'moved up, and now passed');
});

test('the Armadillo (#431) came later: who is past its stop has it at the next visit, is told so, and may put it in his loadout', async (t) => {
  let c = catalogOf({ ...progressOf(), stops: progressOf().stops.filter((s) => s.id !== 'armadillo') });
  const players = createPlayers(await testDb(t), { catalog: () => c });
  const { player: { id } } = await players.create({ token: 't'.repeat(24), name: 'Marten', setup: 'done' });
  await players.change(id, (p) => { p.rp = 2100; });
  const { player: before } = await players.change(id, (p) => { p.roadNews = null; });
  assert.ok(!before.units.includes('picket'));
  c = catalogOf();
  const { player } = await players.change(id);
  assert.deepEqual([player.units.includes('picket'), player.roadNews.units, player.parts], [true, ['picket'], before.parts]);
  const put = await players.change(id, (p) => { p.loadout = ['light', 'picket', ...p.loadout.slice(2).map(() => null)]; });
  assert.equal(put.player.loadout[1], 'picket');
});

test('the Bear (#433) came to a stop that was there already, Brigadier: who is past it has it at the next visit and is told so', async (t) => {
  const old = progressOf().stops.map((s) => (s.units.includes('superheavy') ? { ...s, units: [] } : s));
  let c = catalogOf({ ...progressOf(), stops: old });
  const players = createPlayers(await testDb(t), { catalog: () => c });
  const { player: { id } } = await players.create({ token: 't'.repeat(24), name: 'Marten', setup: 'done' });
  await players.change(id, (p) => { p.rp = 15_000; });
  const { player: before } = await players.change(id, (p) => { p.roadNews = null; });
  assert.ok(!before.units.includes('superheavy'));
  c = catalogOf();
  const { player } = await players.change(id);
  assert.deepEqual([player.units.includes('superheavy'), player.roadNews?.units, player.parts], [true, ['superheavy'], before.parts]);
});

test('what is counted for the deeds to come: fallen HQs and the units bought in a won battle; not the computer by choice, not a win that paid less; no page gets them', async (t) => {
  const db = await testDb(t), s = await store(db), results = createResults(s.players, { reward: s.progress.reward, finish: s.progress.finish });
  const save = (outcome, reason, more = {}, vs = 'person', units = ['light', 'buggy']) => { const r = end(outcome, 0, reason); return results.save({ player: s.id, side: 0, vs, play: { units }, result: { ...r, ...more, foe: { ...r.foe, ...more.foe } } }); };
  const hq = { foe: { buildingsLost: ['hq', 'extWheeled'] } };
  await save('win', 'buildings', hq); await save('win', 'time', {}, 'stand-in', ['light']); await save('draw', 'buildings', hq);
  await save('loss', 'buildings'); await save('win', 'left', { seconds: 20 }); await save('win', 'buildings', hq, 'computer');
  const p = await s.read();
  const { look, ...deeds } = p.counts; // `look`: the rank figure (#484), rank_looks.test.js
  assert.deepEqual([deeds, look.rank], [{ hqs: 2, wonWith: { light: 2, buggy: 1 }, hits: 0, hitsTaken: 0, built: 0 }, p.rank]);
  const { look: told, ...page } = toPlayer(p).counts;
  assert.deepEqual([page, told.n], [deeds, look.n], 'the look screen says how far a deed is (#472)');
});

test('what waits from before is not the reward of the next battle', async (t) => {
  const s = await store(await testDb(t));
  await s.go(500);
  await s.progress.store.publish({ points: { 'parts-1650': 300 } }); // published while the player was away or in a battle
  await s.progress.store.publish({ opens: { breaker: 'swamp' } });
  const r = await s.save(end('win', 0));
  assert.deepEqual([r.stops, r.roadParts, r.after.parts - r.before.parts, r.units], [['parts-530'], 200, 200, []]);
  assert.equal((await s.read()).roadNews.units.at(-1), 'breaker');
});

test('after General: 100 parts every 300 points, without end, once, also when the step changes', async (t) => {
  const s = await store(await testDb(t));
  await s.go(16990);
  const base = (await s.read()).parts, top = await s.save(end());
  assert.deepEqual([top.stops, top.loops, top.roadParts, top.camos, top.stickers], [['general'], 0, 1000, ['gold'], ['goldeagle']]);
  await s.go(17280);
  const loop = await s.save(end());
  assert.deepEqual([loop.stops, loop.loops, loop.roadParts], [[], 1, 100]);
  assert.equal((await s.read()).loopAt, 17300);
  await s.go(1_000_000);
  const p = await s.read();
  assert.equal(p.parts, base + 1000 + Math.floor((1_000_000 - 17000) / 300) * 100);
  assert.equal(p.rank, 15);
  await s.progress.store.publish({ loop: { step: 100 } });
  const now = (await s.players.change(s.id)).player;
  assert.ok(now.parts - p.parts <= 200, 'a smaller step counts from the last stop, not from General');
  await s.progress.store.publish({ points: { general: 16000 } });
  assert.equal((await s.players.change(s.id)).player.parts, now.parts);
  assert.deepEqual([loopStops(17000, 0, C.loop), loopStops(16000, 0, C.loop), loopStops(17900, 17300, C.loop)], [{ n: 0, loopAt: 0 }, { n: 0, loopAt: 0 }, { n: 2, loopAt: 17900 }]);
});

test('General lowered in /admin: who is past it already gets nothing for the points he had, and every 300 points from then on', async (t) => {
  const s = await store(await testDb(t));
  await s.go(16950);
  const { parts } = await s.read();
  await s.progress.store.publish({ points: Object.fromEntries(['captain', 'spy', 'major', 'colonel', 'brigadier', 'general'].map((id, i) => [id, 5500 + i * 1400])) }); // General at 12 500
  const now = (await s.players.change(s.id)).player;
  assert.deepEqual([now.rank, now.parts, now.loopAt], [15, parts, 16700], 'was 14 stops');
  const one = await s.save(end()); // 17 000: the next stop, at 12 500 + 15 x 300
  assert.deepEqual([one.loops, one.roadParts], [1, 100]);
  assert.deepEqual([await s.save(end()), await s.save(end())].map((r) => r.loops), [0, 0]);
  await s.go(17300);
  assert.equal((await s.read()).parts, parts + 200);
  const every = []; // one battle at a time past General: each stop once, none lost
  for (let rp = 17000, at = 0, road = 17000; rp < 18000; rp += 50) { const l = loopStops(rp, at, C.loop, road); if (l.n) every.push(rp); at = l.loopAt; road = rp; }
  assert.deepEqual(every, [17300, 17600, 17900]);
});

// --- what a page gets

const hello = (name, over = {}) => ({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, ranks: 15, emotes: EMOTES.length, token: `secret_token_of_${name}`.padEnd(24, 'x'), ...over });
async function hangar(t) {
  const progress = createProgress(), players = createPlayers(await testDb(t), { catalog: progress.catalog });
  const journey = createJourney({ progress, players, now: () => 0, send: (c, m) => { c.push(JSON.parse(JSON.stringify(m))); return true; } });
  const say = async (c, m) => { journey.take(c, JSON.stringify(m), '1.2.3.4'); await journey.settled(); return c.at(-1); };
  return { progress, players, journey, say };
}

test('the page: the road in the catalog, one message for what came outside a battle, gone when the page says seen', async (t) => {
  const { players, say } = await hangar(t), c = [];
  await say(c, hello('Marten'));
  assert.deepEqual([c[0].catalog.stops.length, c[0].catalog.loop, c[0].catalog.ranks.length], [STOPS.length, { from: 17000, step: 300, parts: 100 }, 15]);
  const { player } = await say(c, { type: 'ask', id: 1, do: 'player.create', name: 'Marten' });
  assert.deepEqual([player.units, player.loadout, player.loopAt, 'roadNews' in player], [['buggy', 'light', 'mortar'], ['buggy', 'light', 'mortar', null, null, null], 0, false]);
  await players.db.query("UPDATE players SET rp = 45, stops = '[]', road = -1"); // as a player of before the road
  const d = [];
  const news = (await say(d, hello('Marten'))).player.roadNews;
  assert.deepEqual(news, { stops: ['rookie', 'parts-20', 'gunner'], loops: 0, parts: 100, units: ['lynx'], stickers: [], camos: ['desert'], emotes: [] });
  const e = [];
  assert.deepEqual((await say(e, hello('Marten'))).player.roadNews, news, 'the connection was lost before it was seen: again, and paid once');
  assert.equal(e[0].player.parts, 100);
  assert.equal((await say(e, { type: 'ask', id: 2, do: 'news.seen', what: 'road' })).player.roadNews, undefined);
});

test('an older app: ten ranks in all it is told, no road, everything it earns', async (t) => {
  const { progress, players, journey, say } = await hangar(t), old = [], page = [];
  await say(old, hello('Marten', { ranks: undefined }));
  assert.equal(old[0].state, 'hub', 'not in maintenance');
  await say(old, { type: 'ask', id: 1, do: 'player.create', name: 'Marten' });
  const id = await players.idOf(hello('Marten').token);
  await players.change(id, (p) => { p.rp = 10000; }); // a Major, rank 12
  await say(old, { type: 'ask', id: 2, do: 'player.get' });
  assert.equal(old.at(-1).player.rank, 8, 'a Spy to it');
  assert.equal((await say(old, { type: 'ask', id: 3, do: 'unit.buy', kind: 'artillery' })).rank, 9, 'Colonel, in its numbers');
  const c = old[0].catalog;
  assert.deepEqual([c.ranks.map((r) => r.id), c.ranks.map((r) => r.points), c.stops, c.loop], [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [0, 100, 350, 900, 2000, 3500, 5500, 8000, 12000, 17000], undefined, undefined]);
  assert.deepEqual([c.ranks[1].units, c.ranks[2].units, c.ranks[3].units, c.ranks[6].units, c.opens, c.prices], [['lynx', 'laser'], ['heavy'], ['breaker', 'atgm'], ['uav', 'radar'], {}, {}]);
  await say(page, hello('Marten'));
  assert.equal(page[0].player.rank, 12);
  await progress.store.publish({ opens: { uav: 'gunner' } });
  progress.published(); await journey.settled();
  const last = (l) => l.findLast((m) => m.type === 'catalog').catalog;
  assert.deepEqual([last(old).ranks.length, last(old).ranks[1].units.includes('uav'), last(page).ranks.length], [10, true, 15]);
});

test('the Fox: locked for a new player until 2 850 points, on the page and in an older app; then it is his, and not in the loadout by itself', async (t) => {
  const { players, say } = await hangar(t), old = [], page = [];
  await say(old, hello('Marten', { ranks: undefined })); await say(old, { type: 'ask', id: 1, do: 'player.create', name: 'Marten' });
  assert.ok(old[0].catalog.ranks[5].units.includes('raider'), 'Lieutenant in its numbers');
  await say(page, hello('Marten'));
  const id = await players.idOf(hello('Marten').token), at = (rp) => players.change(id, (p) => { p.rp = rp; });
  const buy = async (c, n) => (await say(c, { type: 'ask', id: n, do: 'unit.buy', kind: 'raider' }));
  await at(2849);
  assert.deepEqual([await buy(old, 2), await buy(page, 2)].map((a) => [a.error, a.rank]), [['locked', 6], ['locked', 8]]);
  const { player } = await at(2850);
  assert.deepEqual([player.units.includes('raider'), player.loadout.includes('raider')], [true, false], 'given (#487), and not put in the loadout');
  const late = await buy(old, 3);
  assert.deepEqual([late.error, late.player.parts], ['owned', player.parts]);
});

test('an older app: opponents, friends and results in ten ranks; the points of a defeat are no victory; the ranks of units are left alone', () => {
  assert.deepEqual(RANKS.map((r) => oldRank(r.id)), [1, 1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 8, 9, 9, 10]);
  assert.equal(forOldApp({ type: 'found', me: { rank: 15 }, foe: { rank: 5 } }).foe.rank, 3);
  assert.deepEqual(forOldApp({ type: 'friend', friend: { id: 'x', rank: 14 } }).friend, { id: 'x', rank: 9 }, 'a friend that changed');
  assert.deepEqual(forOldApp({ type: 'answer', friends: [{ id: 'x', rank: 14 }] }).friends, [{ id: 'x', rank: 9 }]);
  const rewards = { rp: { result: 20, score: 7 }, parts: 20, before: { rank: 1 }, after: { rank: 3 }, ranks: [2, 3], units: ['lynx'], stops: ['gunner'], loops: 0, roadParts: 100 };
  const out = forOldApp({ type: 'result', id: 'b', outcome: 'loss', foe: { rank: 12 }, rewards });
  assert.deepEqual([out.foe.rank, out.rewards], [8, { rp: { result: 0, score: 27 }, parts: 20, before: { rank: 1 }, after: { rank: 2 }, ranks: [2], units: ['lynx'] }]);
  const welcome = forOldApp({ type: 'welcome', results: [{ outcome: 'win', foe: { rank: 6 }, rewards }], rules: { diff: { x: { rank: 7 } } } });
  assert.deepEqual([welcome.results[0].foe.rank, welcome.results[0].rewards.rp.result, welcome.rules.diff.x.rank], [4, 20, 7]);
  const snap = { type: 'snap', events: [{ type: 'rank', rank: 3 }] };
  assert.equal(forOldApp(snap), snap);
});

// --- the computer's people, and the halls

test('the computer: its units and heavy ones by rank; a Rookie and a Gunner never meet a tank of 220K from it', async (t) => {
  assert.deepEqual([1, 2, 3, 4].map((r) => botUnits(C, r).length), [3, 4, 5, 6]);
  assert.deepEqual(botUnits(C, 15).sort(), [...SHOWN_KINDS].sort());
  assert.deepEqual(RANKS.map((r) => botHeavyMax(r.id)), [0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
  assert.deepEqual([1, 2, 3, 13, 15].map(highest), [2, 3, 6, 15, 15]);
  assert.equal(Math.max(...RANK_SPREAD.map(([d]) => d)), 3);
  const players = createPlayers(await testDb(t));
  let seed = 7;
  const computers = createComputers(players, { random: () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; } });
  for (const rank of [1, 2, 8, 15]) for (let i = 0; i < (rank === 2 ? 150 : 40); i++) {
    const p = await computers.pick({ rank });
    assert.ok(p.rank >= 1 && p.rank <= highest(rank) && Math.abs(p.rank - rank) <= 3, `${rank}: ${p.rank}`);
    if (rank <= 2) assert.ok(botUnits(C, p.rank).every((k) => KINDS[k].level !== 'heavy'));
    assert.ok(looksOfRank('stickers', p.rank, C).includes(p.sticker) && looksOfRank('camos', p.rank, C).includes(p.camo));
  }
});

test('the HQ menu: only the halls that make something of the loadout, and those that stand', () => {
  assert.deepEqual(hallsShown(['buggy', 'light', 'mortar']), ['extWheeled']);
  assert.deepEqual(hallsShown(['buggy', 'lynx']), ['extWheeled', 'extTracked']);
  assert.deepEqual(hallsShown(['heavy']), ['extTracked']);
  assert.deepEqual([hallsShown(['raider']), hallsShown(['heavy', 'raider'])], [['extWheeled'], ['extWheeled', 'extTracked']], 'the Fox (#429) comes from the wheeled hall');
  assert.deepEqual(hallsShown(['buggy'], ['extTracked']), ['extWheeled', 'extTracked']);
  assert.deepEqual(hallsShown(null), ['extWheeled', 'extTracked']);
  assert.equal(rankOf(at('general'), C.ranks), RANKS.length);
  assert.equal(PROGRESS.stops.length, STOPS.length);
});
