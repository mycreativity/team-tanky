// Ranks, parts, rewards and buying units (#270, server/journey/progress.js): the rewards of every kind of end, once; buying with parts,
// also from several processes at once; /admin changes that count from the next battle and take nothing away; and nothing a page sends
// sets points, parts or ownership.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { startServer } from '../server/main.js';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb, testSchema } from './helpers/db.js';
import { createAnswers } from '../server/journey/ask.js';
import { createResults } from '../server/journey/results.js';
import { createProgress } from '../server/journey/progress.js';
import { COUNTDOWN_MS } from '../server/journey/manager.js';
import { PROGRESS, TUNING, battlesFor, catalogOf, checkTuning, progressOf, rewardOf, tuningOf } from '../src/journey/data/progress.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { mulberry32 } from '../src/sim/rng.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'secret_token_of_marten';
const ADMIN = 'a'.repeat(40);

// --- the numbers ---

test('the defaults: the ladder of the wiki, the Bison for parts at Sergeant, the Scorpion at Colonel, rates from the measurement', async () => {
  const stop = (id) => PROGRESS.stops.find((s) => s.id === id);
  assert.deepEqual(PROGRESS.stops.filter((s) => s.rank).map((r) => r.points), [0, 40, 100, 350, 600, 900, 2000, 3500, 4500, 5500, 8000, 10000, 12000, 14500, 17000]);
  assert.deepEqual([stop('rookie').units, stop('gunner').units, stop('sergeant').units, stop('colonel').units], [['buggy', 'light', 'mortar'], ['lynx'], ['heavy'], ['artillery']]);
  assert.deepEqual(PROGRESS.prices, { heavy: 500, howitzer: 600, airdefence: 600, raider: 600, atgm: 600, uav: 600, bomber: 600, radar: 600 }); // the Viper (#262): the Heron's price // the Kestrel (#263)
  assert.deepEqual(PROGRESS.rewards, { win: 50, draw: 30, loss: 20, payFrom: 100, leftWin: 10, leftDamage: 1000, leftSeconds: 180, rpPer: 100, partsPer: 30 });
  const c = catalogOf();
  assert.deepEqual([c.prices, c.opens, c.ranks[12].units], [PROGRESS.prices, { heavy: 4, atgm: 6, airdefence: 7, raider: 8, howitzer: 8, uav: 9, radar: 10, bomber: 11 }, ['artillery']], 'the Heron and the Rhino (#179, #180), the Mantis (#246) the Viper (#262) and the Kestrel (#263) are kinds');
});

test('a diff of the numbers: whole numbers in their limits, the ladder rises, unknown parts refused', async () => {
  assert.deepEqual(checkTuning({ rewards: { partsPer: 40 }, points: { gunner: 40 } }), { diff: { rewards: { partsPer: 40 } }, problems: [] });
  for (const bad of [{ rewards: { partsPer: 0 } }, { rewards: { win: 2.5 } }, { points: { corporal: 40 } }, { points: { 3: 90 } }, { prices: { salvage: 5 } }, { opens: { heavy: 'nowhere' } }, { opens: { heavy: 4 } }, { nope: {} }, { rewards: 5 }, []]) {
    assert.ok(checkTuning(bad).problems.length, JSON.stringify(bad));
  }
  const p = progressOf(tuningOf({ opens: { artillery: 'rookie', heavy: 'marine' }, prices: { artillery: 500 } })), c = catalogOf(p);
  assert.deepEqual([p.prices.artillery, c.opens.heavy, c.opens.artillery, c.ranks[0].units.includes('artillery')], [500, 6, 1, false]);
});

test('about N battles for the parts still missing, from the last five', async () => {
  assert.equal(battlesFor(400, [100, 80, 120]), 4);
  assert.equal(battlesFor(0, [10]), 0);
  assert.equal(battlesFor(10, []), null);
});

// --- the rewards of one battle, on the store ---

let n = 0;
const end = (outcome, reason = 'buildings', damage = 2700, destroyed = 5) => ({
  id: `battle_${++n}`, outcome, reason, seconds: 600, me: { damage, destroyed, lost: 3, shots: 40, hits: 20, buildingsLost: [] },
  foe: { name: 'Kestrel_77', rank: 1, sticker: 'bolt', camo: 'woodland', damage: 100, destroyed: 1, lost: 5, shots: 9, hits: 3, buildingsLost: [] },
});

async function store(t, db = null, progress = createProgress()) {
  const players = createPlayers(db ?? await testDb(t), { catalog: progress.catalog });
  const results = createResults(players, { reward: progress.reward, finish: progress.finish });
  const id = await players.idOf(TOKEN) ?? (await players.create({ token: TOKEN, name: 'Marten', setup: 'done' })).player.id;
  const save = async (result, vs = 'person', rates = null) => (await results.save({ player: id, side: 0, vs, result, rates })).result.rewards;
  return { players, results, progress, id, save, read: () => players.read(id), set: (fn) => players.change(id, fn) };
}

test('a win, a defeat and a draw: result points, score points from the damage, parts, stats', async (t) => {
  const s = await store(t);
  assert.deepEqual(await s.save(end('win')), {
    rp: { result: 50, score: 27 }, parts: 90, damage: 2700, before: { rp: 0, rank: 1, parts: 0 }, after: { rp: 77, rank: 2, parts: 190 },
    ranks: [2], stops: ['parts-20', 'gunner', 'chevrons'], loops: 0, roadParts: 100, units: ['lynx'], stickers: ['chevrons'], camos: ['desert'],
  });
  assert.deepEqual((await s.save(end('loss'))).rp, { result: 20, score: 27 });
  const draw = await s.save(end('draw', 'time', 1000));
  assert.deepEqual([draw.rp, draw.parts], [{ result: 30, score: 10 }, 33]);
  const p = await s.read();
  assert.deepEqual([p.rp, p.parts, p.stats, p.lastParts], [164, 213 + 100 + 150, { battles: 3, won: 1, destroyed: 15, parts: 213 + 100 + 150 }, [90, 90, 33]], 'the parts of the road on top; not in those of the battles');
});

test('leaving: no rank points, the parts from the damage stay; the other one wins; the server going down is no defeat', async (t) => {
  const s = await store(t);
  const left = await s.save(end('loss', 'left'));
  assert.deepEqual([left.rp, left.parts], [{ result: 0, score: 0 }, 90]);
  assert.deepEqual((await s.save(end('win', 'left'))).rp, { result: 50, score: 27 }, 'the other one left: a win');
  const down = await s.save(end('draw', 'server'));
  assert.deepEqual([down.rp, down.parts], [{ result: 0, score: 27 }, 90], 'the server went down: parts and score, no draw points');
  assert.equal((await s.read()).stats.battles, 3);
});

test('the computer by choice: parts, no rank points, no deeds; a stand-in is the same as a person', async (t) => {
  const s = await store(t);
  const chosen = await s.save(end('win'), 'computer');
  assert.deepEqual([chosen.less, rewardOf(end('loss'), PROGRESS.rewards, 'computer').less, rewardOf(end('draw'), PROGRESS.rewards, 'computer').less], ['computer', 'computer', 'computer'], 'whatever the outcome');
  assert.deepEqual([chosen.rp, chosen.parts, (await s.read()).stats], [{ result: 0, score: 0 }, 90, { battles: 1, won: 0, destroyed: 0, parts: 90 }]);
  const person = await s.save(end('win'), 'person'), stand = await s.save(end('win'), 'stand-in');
  assert.deepEqual([stand.rp, stand.parts, 'less' in stand, 'less' in person], [person.rp, person.parts, false, false]);
  assert.deepEqual(rewardOf(end('loss'), PROGRESS.rewards, 'stand-in'), rewardOf(end('loss'), PROGRESS.rewards, 'person'));
});

test('a rank passed: the new rank, its camo, and the rank in the rewards; rank points never go down', async (t) => {
  const s = await store(t);
  await s.set((p) => { p.rp = 60; });
  const r = await s.save(end('win', 'buildings', 0));
  assert.deepEqual([r.before.rank, r.after.rank, r.ranks, r.camos, r.after.rp], [2, 3, [3], ['snow'], 110]);
  assert.deepEqual((await s.read()).news.look, true);
  const none = await s.save(end('loss', 'buildings', 0));
  assert.deepEqual([none.rp, none.after.rp, none.parts], [{ result: 0, score: 0 }, 110, 0], 'a defeat without damage');
});

test('two ranks in one battle, and Colonel: the units are given once, for good, and not put in the loadout', async (t) => {
  const s = await store(t);
  await s.set((p) => { p.rp = 340; });
  const two = await s.save(end('win'), 'person', { ...PROGRESS.rewards, win: 1000 });
  assert.deepEqual([two.ranks, two.stickers, two.camos], [[4, 5, 6], ['wolf', 'cannons', 'grenade', 'bayonet'], ['fleck', 'city', 'rust', 'shadow', 'drizzle']]);
  await s.set((p) => { p.rp = 11990; p.news.loadout = false; });
  const cmd = await s.save(end('win'));
  assert.deepEqual([cmd.ranks, cmd.units], [[13], ['artillery']]);
  const p = await s.read();
  assert.ok(p.units.includes('artillery') && !p.loadout.includes('artillery'));
  assert.equal(p.news.loadout, true);
  assert.deepEqual((await s.save(end('win'))).units, [], 'once');
});

test('the highest rank: General stays General, the points go on', async (t) => {
  const s = await store(t);
  await s.set((p) => { p.rp = 16990; });
  const top = await s.save(end('win'));
  assert.deepEqual([top.ranks, top.after.rank, top.stickers], [[15], 15, ['goldeagle']]);
  const more = await s.save(end('win'));
  assert.deepEqual([more.ranks, more.after.rank, more.after.rp], [[], 15, 17144]);
});

test('reported twice, or again after a restart: rewards once; the last five battles\' parts are kept', async (t) => {
  const place = await testSchema(t);
  const s = await store(t, place.open());
  const r = end('win');
  const first = await s.save(r);
  assert.deepEqual(await s.save(r), first);
  for (let i = 0; i < 6; i++) await s.save(end('loss', 'buildings', 300 * (i + 1)));
  await s.players.db.close();
  const again = await store(t, place.open());
  assert.deepEqual(await again.save(r), first);
  const p = await again.read();
  assert.deepEqual([p.rp, p.parts, p.stats.battles, p.lastParts], [77 + 6 * 20 + 3 + 6 + 9 + 12 + 15 + 18, 90 + 10 + 20 + 30 + 40 + 50 + 60 + 100 + 150, 7, [20, 30, 40, 50, 60]]);
});

// --- battles on the manager: the rates of the start, the push, the asks ---

const level = fixtureLevel();
const nav = buildNavGrid(level);
const last = (c, type) => c.got.findLast((m) => m.type === type);

async function journey(t, progress = createProgress()) {
  const env = { t: 0, players: createPlayers(await testDb(t), { catalog: progress.catalog }), progress };
  env.journey = createJourney({
    progress, players: env.players, now: () => env.t, random: mulberry32(3), log: () => {},
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => createMatch(level, structuredClone(nav), { mode: 'duel', opening: false, seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20 },
  });
  env.m = env.journey.battles;
  env.say = async (c, m) => { env.journey.take(c, JSON.stringify(m), '1.2.3.4'); await env.journey.settled(); };
  let id = 0;
  env.ask = async (c, what, args = {}) => { await env.say(c, { type: 'ask', id: ++id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = async (name) => {
    const c = { got: [], name };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: `secret_token_of_${name}`.padEnd(24, 'x') });
    if (!c.got[0].player) await env.ask(c, 'player.create', { name });
    c.id = await env.players.idOf(`secret_token_of_${name}`.padEnd(24, 'x'));
    return c;
  };
  env.pass = async (seconds) => { const stop = env.t + seconds; while (env.t < stop - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, stop - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.fight = async (a, b) => {
    for (const c of [a, b]) await env.ask(c, 'search.start', { vs: 'any' });
    const { battle } = last(a, 'found');
    for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle });
    await env.pass(COUNTDOWN_MS / 1000 + 0.1);
    return battle;
  };
  env.damage = (battle, side, amount) => { env.m.battles.find((b) => b.id === battle).lobby.match.stats[side].damageDone = amount; };
  env.win = async (battle, winner) => { env.m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason: 'base' }; env.m.step(); await env.journey.settled(); };
  env.side = (c) => last(c, 'found').side;
  return env;
}

test('a battle: rewards with the result and a player push; giving up keeps the parts; a restart of the server is a draw without points', async (t) => {
  const env = await journey(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  let battle = await env.fight(a, b);
  env.damage(battle, env.side(a), 1800);
  await env.win(battle, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp, last(a, 'result').rewards.parts, last(a, 'player').player.rp], [{ result: 50, score: 18 }, 60, 68]);
  assert.deepEqual(last(b, 'result').rewards.rp, { result: 0, score: 0 });

  battle = await env.fight(a, b);
  env.damage(battle, env.side(b), 900);
  await env.ask(b, 'battle.giveUp', { battle });
  const gaveUp = last(b, 'result');
  assert.deepEqual([gaveUp.outcome, gaveUp.reason, gaveUp.rewards.rp, gaveUp.rewards.parts], ['loss', 'left', { result: 0, score: 0 }, 30]);
  assert.deepEqual([last(a, 'result').rewards.rp.result, last(a, 'result').rewards.less], [10, 'left'], 'he left at once: no full win');

  battle = await env.fight(a, b);
  env.damage(battle, env.side(a), 950);
  env.m.stop();
  await env.journey.settled();
  const down = last(a, 'result');
  assert.deepEqual([down.outcome, down.reason, down.rewards.rp, down.rewards.parts], ['draw', 'server', { result: 0, score: 9 }, 31]);
});

test('a change in /admin: every page gets the catalog at once; a running battle keeps its rates, the next one has the new', async (t) => {
  const env = await journey(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  assert.equal(a.got[0].catalog.rev, 1);
  const battle = await env.fight(a, b);
  assert.ok((await env.progress.store.publish({ rewards: { win: 70, partsPer: 10 } })).version);
  env.progress.published(); await env.journey.settled();
  assert.deepEqual([last(a, 'catalog').catalog.rewards, last(b, 'catalog').catalog.rev], [{ win: 70, draw: 30, loss: 20, payFrom: 100, leftWin: 10, leftDamage: 1000, leftSeconds: 180, rpPer: 100, partsPer: 10 }, 2]);
  env.damage(battle, env.side(a), 300);
  await env.win(battle, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp.result, last(a, 'result').rewards.parts], [50, 10], 'the rates of its start');
  const next = await env.fight(a, b);
  env.damage(next, env.side(a), 300);
  await env.win(next, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp.result, last(a, 'result').rewards.parts], [70, 30]);
  const c = await env.join('Otter');
  assert.equal(c.got[0].catalog.rev, 2, 'a welcome has the new one too');
});

test('buying with parts: missing parts, locked, owned, unknown; a unit bought or given stays when /admin changes the ladder', async (t) => {
  const env = await journey(t);
  const a = await env.join('Marten');
  assert.deepEqual([(await env.ask(a, 'unit.buy', { kind: 'heavy' })).error, (await env.ask(a, 'unit.buy', { kind: 'heavy' })).rank], ['locked', 3], 'for sale from Sergeant on: the third of the ten ranks an app of before #452 knows');
  await env.players.change(a.id, (p) => { p.rp = 350; });
  await env.players.change(a.id, (p) => { p.parts = 0; });
  let r = await env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.ok, r.error, r.missing, r.price], [false, 'parts', 500, 500]);
  assert.deepEqual([(await env.ask(a, 'unit.buy', { kind: 'artillery' })).error, (await env.ask(a, 'unit.buy', { kind: 'artillery' })).rank], ['locked', 9]);
  assert.equal((await env.ask(a, 'unit.buy', { kind: 'mantis' })).error, 'unknown', 'not a kind yet');
  assert.equal((await env.ask(a, 'unit.buy', { kind: 'salvage' })).error, 'unknown');
  assert.equal((await env.ask(a, 'unit.buy', { kind: 'light' })).error, 'owned');
  await env.players.change(a.id, (p) => { p.parts = 1000; });
  r = await env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.ok, r.player.parts, r.player.units.includes('heavy'), r.player.loadout.includes('heavy')], [true, 500, true, false]);
  r = await env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.error, r.player.parts], ['owned', 500], 'a second tap pays nothing');

  await env.progress.store.publish({ opens: { heavy: 'captain', artillery: 'rookie' } });
  env.progress.published(); await env.journey.settled();
  let p = (await env.ask(a, 'player.get')).player;
  assert.ok(p.units.includes('heavy') && p.units.includes('artillery'), 'bought stays; opened earlier: given');
  await env.progress.store.publish({});
  env.progress.published(); await env.journey.settled();
  p = (await env.ask(a, 'player.get')).player;
  assert.ok(p.units.includes('heavy') && p.units.includes('artillery'), 'given stays when it moves back');
  await env.progress.store.publish({ opens: { heavy: 'corporal' } });
  env.progress.published(); await env.journey.settled();
  const b = await env.join('Raven');
  await env.players.change(b.id, (q) => { q.parts = 5000; });
  assert.deepEqual([(await env.ask(b, 'unit.buy', { kind: 'heavy' })).error, (await env.ask(b, 'unit.buy', { kind: 'heavy' })).rank], ['locked', 2]);
});

test('nothing a page sends sets points, parts or ownership', async (t) => {
  const env = await journey(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const before = (await env.ask(a, 'player.get')).player;
  for (const [what, args] of [
    ['unit.buy', { kind: 'heavy', parts: 99999 }], ['unit.buy', { kind: 'heavy', price: 0 }], ['player.get', { rp: 5000 }], ['loadout.set', { loadout: ['heavy', null, null, null, null, null] }],
    ['look.set', { sticker: 'crown' }], ['result.seen', { battle: 'x', rewards: { parts: 5 } }], ['news.seen', { what: 'loadout', units: ['heavy'] }], ['player.create', { name: 'Marten', parts: 9 }],
  ]) assert.equal((await env.ask(a, what, args)).ok, false, what);
  for (const m of [{ type: 'player', player: { ...before, parts: 9999, rp: 9999, units: ['heavy'] } }, { type: 'result', id: 'b', rewards: { parts: 500 } }, { type: 'catalog', catalog: { prices: { heavy: 0 } } }, { type: 'reward', parts: 5 }]) await env.say(a, m);
  const battle = await env.fight(a, b); // in a battle too: the room's orders change no player
  for (const m of [{ type: 'result', winner: env.side(a) }, { type: 'stats', damageDone: 1e6 }, { type: 'ask', id: 999, do: 'unit.buy', kind: 'heavy' }]) await env.say(a, m);
  await env.ask(a, 'battle.giveUp', { battle });
  const after = (await env.ask(a, 'player.get')).player;
  assert.deepEqual([after.rp, after.parts, after.units], [before.rp, before.parts, before.units]);
  assert.equal(env.progress.catalog().prices.heavy, 500);
});

// --- two buys at once, each on a database connection of its own (as two server processes would be) ---

const buyer = (db, progress = createProgress()) => createAnswers({ players: createPlayers(db, { catalog: progress.catalog }), now: () => 0, more: progress.asks, limits: { create: {}, name: {}, write: { conn: { burst: 1e9, per: 1 } } } });
const buy = (answer, id, kind) => answer({ id, token: 'x', address: '' }, { do: 'unit.buy', args: { kind } });

test('buys at the same moment from separate servers: one unit for the parts of one, paid once, never below zero', async (t) => {
  const place = await testSchema(t), players = createPlayers(place.open());
  const servers = Array.from({ length: 4 }, () => buyer(place.open()));
  for (let round = 0; round < 12; round++) {
    const { id } = (await players.create({ token: `secret_token_round_${round}`.padEnd(24, 'x'), name: `Buyer_${round}`, setup: 'done' })).player;
    await players.change(id, (p) => { p.rp = 350; });
    await players.change(id, (p) => { p.parts = 500; });
    const got = await Promise.all([...servers, ...servers].map((s) => buy(s, id, 'heavy')));
    assert.equal(got.filter((g) => !g.error).length, 1, JSON.stringify(got));
    assert.ok(got.filter((g) => g.error).every((g) => g.error === 'owned'), JSON.stringify(got));
    const p = await players.read(id);
    assert.deepEqual([p.parts, p.units.filter((k) => k === 'heavy').length], [0, 1]);
  }
  // Two different units for the parts of one: one bought, the other told how many it misses.
  const progress = createProgress();
  await progress.store.publish({ opens: { artillery: 'rookie', heavy: 'rookie' }, prices: { artillery: 500 } });
  const { id } = (await players.create({ token: 'secret_token_two_units_x', name: 'Buyer_two', setup: 'done' })).player;
  await players.change(id, (p) => { p.parts = 500; });
  const got = await Promise.all(['heavy', 'artillery'].map((kind) => buy(buyer(place.open(), progress), id, kind)));
  assert.deepEqual(got.map((g) => g.error ?? 'ok').sort(), ['ok', 'parts']);
  assert.equal(got.find((g) => g.error).missing, 500);
  assert.equal((await players.read(id)).parts, 0);
});

test('look.buy (#472): from its rank on, with enough parts, not owned, worn at once; paid once from separate servers', async (t) => {
  const place = await testSchema(t), players = createPlayers(place.open()), servers = Array.from({ length: 3 }, () => buyer(place.open()));
  const { id } = (await players.create({ token: 'secret_token_camo_buyer_', name: 'Painter', setup: 'done' })).player;
  const ask = (camo, s = servers[0]) => s({ id, token: 'x', address: '' }, { do: 'look.buy', args: { camo } });
  const set = (fn) => players.change(id, fn);
  assert.deepEqual(await ask('patchwork'), { error: 'locked', rank: 7 });
  assert.deepEqual([await ask('zebra'), await ask('drizzle'), await ask('nope')], [{ error: 'locked' }, { error: 'locked' }, { error: 'unknown' }], 'a deed and a look of the road are never sold');
  assert.equal((await ask('woodland')).error, 'owned');
  await set((p) => { p.rp = 2000; });
  await set((p) => { p.parts = 599; });
  assert.deepEqual(await ask('patchwork'), { error: 'parts', missing: 1, price: 600 });
  await set((p) => { p.parts = 1240; });
  const got = await Promise.all([...servers, ...servers, ...servers].map((s) => ask('patchwork', s)));
  assert.equal(got.filter((g) => !g.error).length, 1, JSON.stringify(got.map((g) => g.error)));
  assert.ok(got.filter((g) => g.error).every((g) => g.error === 'owned' && g.player.parts === 640));
  const p = await players.read(id);
  assert.deepEqual([p.parts, p.camo, p.camos.filter((c) => c === 'patchwork').length, p.stats.parts >= 0], [640, 'patchwork', 1, true]);
  await set((q) => { q.camo = 'woodland'; });
  assert.equal((await ask('patchwork')).player.camo, 'woodland', 'an ask that comes again changes nothing');
  await set((q) => { q.parts = 700; });
  assert.deepEqual((await Promise.all(['burnt', 'drybed'].map((c, k) => ask(c, servers[k])))).map((g) => g.error ?? 'ok').sort(), ['ok', 'parts'], 'two camos for the parts of one');
});

test('the insignia of #472 come with their battle: a fifth win with the Hare, the tenth HQ; a chosen computer does not count', async (t) => {
  const s = await store(t);
  await s.set((p) => { p.counts = { hqs: 9, wonWith: { buggy: 4 } }; });
  const won = () => ({ ...end('win'), foe: { ...end('win').foe, buildingsLost: ['hq'] } });
  const save = async (result, vs) => (await s.results.save({ player: s.id, side: 0, vs, result, rates: null, play: { units: ['buggy'] } })).result.rewards;
  assert.deepEqual((await save(won(), 'computer')).stickers.filter((x) => ['roadhare', 'hqdown'].includes(x)), []);
  assert.deepEqual((await save(won(), 'person')).stickers.filter((x) => ['roadhare', 'hqdown'].includes(x)).sort(), ['hqdown', 'roadhare']);
});

test('one result stored by two servers at the same moment: the rewards once', async (t) => {
  const place = await testSchema(t), one = await store(t, place.open()), two = await store(t, place.open());
  for (let i = 1; i <= 10; i++) {
    const r = end('win');
    const [x, y] = await Promise.all([one.save(r), two.save(r)]);
    assert.deepEqual(x, y);
    const p = await one.read();
    assert.deepEqual([p.stats.battles, p.rp, p.parts], [i, 77 * i, 90 * i + [100, 250, 250, 250, 250, 400, 600, 600, 600, 600][i - 1]]);
  }
});

// --- the real server: /admin, the push, two devices ---

function request(port, method, at, body, token) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method, path: at, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...(data && { 'Content-Length': Buffer.byteLength(data) }) } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null }));
    });
    req.on('error', reject);
    req.end(data);
  });
}

async function client(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const msgs = [], waiting = new Set();
  ws.on('message', (d) => { msgs.push(JSON.parse(d)); for (const w of waiting) w(); });
  ws.on('error', () => {});
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  const next = (pred) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out; got ${msgs.map((m) => m.type)}`)), 5000);
    const look = () => { const i = msgs.findIndex(pred); if (i < 0) return; clearTimeout(timer); waiting.delete(look); resolve(msgs.splice(i, 1)[0]); };
    waiting.add(look);
    look();
  });
  let id = 0;
  return {
    ws, next,
    hello(token) { ws.send(JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, token })); return next((m) => m.type === 'welcome'); },
    ask(what, args) { const k = ++id; ws.send(JSON.stringify({ type: 'ask', id: k, do: what, ...args })); return next((m) => m.type === 'answer' && m.id === k); },
  };
}

test('the real server: /admin/api/progress publishes with the token, kept in the database; pages get the catalog; two devices buy at once', async (t) => {
  const place = await testSchema(t);
  const opts = { port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, botWait: null, random: () => 0, adminToken: ADMIN };
  const logs = [];
  let server = await startServer({ ...opts, db: place.open(), log: (l) => logs.push(l) });
  t.after(() => server.close().catch(() => {}));
  const a = await client(server.port), b = await client(server.port);
  const token = 'secret_token_of_marten_x';
  assert.equal((await a.hello(token)).catalog.rev, 1);
  const { player } = await a.ask('player.create', { name: 'Marten' });
  await b.hello(token);

  assert.equal((await request(server.port, 'POST', '/admin/api/progress', { diff: { rewards: { partsPer: 20 } } })).status, 401);
  assert.equal((await request(server.port, 'POST', '/admin/api/progress', { diff: { points: { corporal: 30 } } }, ADMIN)).status, 400);
  const ok = await request(server.port, 'POST', '/admin/api/progress', { diff: { opens: { artillery: 'rookie', heavy: 'rookie' }, prices: { artillery: 500 } }, note: 'a Scorpion for parts' }, ADMIN);
  assert.equal(ok.status, 200);
  const pushed = await b.next((m) => m.type === 'catalog');
  assert.deepEqual([pushed.catalog.rev, pushed.catalog.prices], [2, { heavy: 500, howitzer: 600, artillery: 500, airdefence: 600, raider: 600, atgm: 600, uav: 600, bomber: 600, radar: 600 }]);
  assert.equal((await request(server.port, 'GET', '/admin/api/progress')).json.current.note, 'a Scorpion for parts');
  assert.ok(logs.some((l) => /^progress published: version 1 at \S+: .*artillery.*a Scorpion for parts/.test(l)), logs.join('\n'));
  assert.ok(!logs.join('\n').includes(ADMIN), 'never the token');
  assert.equal((await request(server.port, 'GET', '/admin/api/rules')).json.history.length, 0, 'the battle rules are apart');

  await server.journey.players.change(player.id, (p) => { p.parts = 500; });
  const [x, y] = await Promise.all([a.ask('unit.buy', { kind: 'heavy' }), b.ask('unit.buy', { kind: 'artillery' })]);
  assert.deepEqual([x.ok, y.ok].sort(), [false, true]);
  assert.equal([x, y].find((r) => !r.ok).missing, 500);

  await server.close();
  server = await startServer({ ...opts, db: place.open() });
  const c = await client(server.port);
  const back = await c.hello(token);
  assert.deepEqual([back.catalog.rev, back.catalog.prices.artillery, back.player.parts], [2, 500, 0]);
  assert.deepEqual(TUNING.rewards, PROGRESS.rewards);
});

test('/admin Progress: every number has a name, a value and limits; the form makes a checked diff', async () => {
  const { between, diffOf, flatTuning, limitsOf, nameOf, paceOf, stopName } = await import('../src/admin/progress_values.js');
  const all = flatTuning({ rewards: { partsPer: 25 } });
  assert.deepEqual([all['rewards.partsPer'], flatTuning()['rewards.partsPer'], limitsOf('rewards.partsPer')[0]], [25, 30, 1]);
  for (const k of Object.keys(all)) assert.ok((k.startsWith('opens.') ? stopName(all[k]) !== 'not opened' : Number.isFinite(all[k]) && limitsOf(k).length === 2) && !/undefined/.test(nameOf(k)), k);
  assert.deepEqual([nameOf('points.commander'), nameOf('parts.parts-2250'), nameOf('points.swamp'), nameOf('opens.breaker'), nameOf('prices.breaker')], ['Commander: points', 'Parts at 2 250: parts', 'Swamp camo: points', 'Rhino: stop', 'Rhino: price']);
  assert.deepEqual(diffOf({ 'rewards.partsPer': 25, 'rewards.win': 50 }), { diff: { rewards: { partsPer: 25 } }, problems: [] });
  assert.ok(diffOf({ 'points.corporal': 30 }).problems.length);
  assert.deepEqual(diffOf(flatTuning()), { diff: {}, problems: [] });
  assert.match(paceOf(2000, flatTuning()), /^\d+ \/ 36 \/ \d+$/);
  const counts = [{ rank: 1, n: 5 }, { rank: 2, n: 4 }, { rank: 3, n: 3 }, { rank: 15, n: 1 }];
  assert.deepEqual([between('gunner', '', all, counts), between('gunner', 'corporal', all, counts), between('swamp', '', all, counts)], [{ n: 8, exact: true }, { n: 4, exact: true }, { n: 4, exact: false }]);
});

test('a publish that would leave a new player without units, or a draw worth more than a win, is refused', async () => {
  const none = checkTuning({ opens: { buggy: '', mortar: '', light: '' } });
  assert.match(none.problems.join(), /the first stop must give at least one unit/);
  assert.match(checkTuning({ opens: { buggy: 'gunner', mortar: 'gunner' }, prices: { light: 100 } }).problems.join(), /the first stop/, 'one for sale is no loadout');
  assert.deepEqual(checkTuning({ opens: { buggy: '', mortar: '', lynx: '' } }).problems, []);
  assert.match(checkTuning({ rewards: { draw: 60 } }).problems.join(), /draw must be at most/);
  const store = createProgress();
  assert.match((await store.store.publish({ opens: { buggy: '', mortar: '', light: '' } })).error, /the first stop/);
});

test('damage that is no sane number gives nothing and never breaks the save', async (t) => {
  const s = await store(t);
  for (const bad of [NaN, Infinity, -5, null, '9000']) {
    const r = await s.save(end('win', 'buildings', bad, bad));
    assert.deepEqual([r.damage, r.parts, r.rp.score], [0, 0, 0], String(bad));
  }
  const huge = await s.save(end('win', 'buildings', 1e300, 1e300));
  assert.equal(huge.damage, 1e7);
  assert.ok(Number.isSafeInteger((await s.read()).rp) && Number.isSafeInteger((await s.read()).stats.destroyed));
});

test('/admin Progress knows which units a publish moves to another rank', async () => {
  const { opensMoved } = await import('../src/admin/progress_values.js');
  assert.deepEqual(opensMoved({}, { rewards: { win: 30 } }), []);
  assert.deepEqual(opensMoved({ opens: { artillery: 'corporal' } }, { opens: { artillery: 'rookie', heavy: '' } }), [{ kind: 'heavy', from: 'sergeant', to: '' }, { kind: 'artillery', from: 'corporal', to: 'rookie' }]);
});
