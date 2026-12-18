// Ranks, parts, rewards and buying units (#270, server/journey/progress.js): the rewards of every kind of end, once; buying with parts,
// also from several processes at once; /admin changes that count from the next battle and take nothing away; and nothing a page sends
// sets points, parts or ownership.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { WebSocket } from 'ws';
import { startServer } from '../server/main.js';
import { createJourney } from '../server/journey/index.js';
import { openPlayers } from '../server/journey/players.js';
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
const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-progress-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };

// --- the numbers ---

test('the defaults: the ladder of the wiki, the Bison for parts, the Scorpion at Commander, rates from the measurement', () => {
  assert.deepEqual(PROGRESS.ranks.map((r) => r.points), [0, 100, 350, 900, 2000, 3500, 5500, 8000, 12000, 17000]);
  assert.deepEqual(PROGRESS.ranks[0].units, ['buggy', 'mortar', 'lynx', 'light']);
  assert.deepEqual(PROGRESS.ranks[4].units, ['artillery', 'breaker']);
  assert.deepEqual(PROGRESS.prices, { heavy: 1000, howitzer: 600, airdefence: 1000, atgm: 600, jammer: 800, uav: 600 }); // the Viper (#262): the Heron's price // the Kestrel (#263)
  assert.deepEqual(PROGRESS.rewards, { win: 20, draw: 10, rpPer: 900, partsPer: 30 });
  const c = catalogOf();
  assert.deepEqual([c.prices, c.opens, c.ranks[4].units], [{ heavy: 1000, howitzer: 600, airdefence: 1000, atgm: 600, uav: 600, jammer: 800 }, { heavy: 1, howitzer: 1, airdefence: 1, atgm: 1, uav: 1, jammer: 1 }, ['artillery', 'breaker']], 'the Heron and the Rhino (#179, #180), the Mantis (#246) the Viper (#262) the Kestrel (#263) and the Bat (#264) are kinds');
});

test('a diff of the numbers: whole numbers in their limits, the ladder rises, unknown parts refused', () => {
  assert.deepEqual(checkTuning({ rewards: { partsPer: 40 }, points: { 2: 100 } }), { diff: { rewards: { partsPer: 40 } }, problems: [] });
  for (const bad of [{ rewards: { partsPer: 0 } }, { rewards: { win: 2.5 } }, { points: { 3: 90 } }, { prices: { salvage: 5 } }, { opens: { heavy: 11 } }, { nope: {} }, { rewards: 5 }, []]) {
    assert.ok(checkTuning(bad).problems.length, JSON.stringify(bad));
  }
  const p = progressOf(tuningOf({ opens: { artillery: 1, heavy: 6 }, prices: { artillery: 500 } }));
  assert.deepEqual([p.prices.artillery, p.opens.heavy, p.ranks[0].units.includes('artillery')], [500, 6, false]);
});

test('about N battles for the parts still missing, from the last five', () => {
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

async function store(t, file = ':memory:', progress = createProgress()) {
  const players = await openPlayers(file, { catalog: progress.catalog });
  t.after(() => players.close());
  const results = createResults(players, { reward: progress.reward, finish: progress.finish });
  const id = players.idOf(TOKEN) ?? players.create({ token: TOKEN, name: 'Marten', setup: 'done' }).player.id;
  const save = (result, vs = 'person', rates = null) => results.save({ player: id, side: 0, vs, result, rates }).result.rewards;
  return { players, results, progress, id, save, read: () => players.read(id), set: (fn) => players.change(id, fn) };
}

test('a win, a defeat and a draw: result points, score points from the damage, parts, stats', async (t) => {
  const s = await store(t);
  assert.deepEqual(s.save(end('win')), { rp: { result: 20, score: 3 }, parts: 90, damage: 2700, before: { rp: 0, rank: 1, parts: 0 }, after: { rp: 23, rank: 1, parts: 90 }, ranks: [], units: [], stickers: [], camos: [] });
  assert.deepEqual(s.save(end('loss')).rp, { result: 0, score: 3 });
  const draw = s.save(end('draw', 'time', 1000));
  assert.deepEqual([draw.rp, draw.parts], [{ result: 10, score: 1 }, 33], 'a draw: as a defeat plus half the win points');
  const p = s.read();
  assert.deepEqual([p.rp, p.parts, p.stats, p.lastParts], [37, 213, { battles: 3, won: 1, destroyed: 15, parts: 213 }, [90, 90, 33]]);
});

test('leaving: no rank points, the parts from the damage stay; the other one wins; the server going down is no defeat', async (t) => {
  const s = await store(t);
  const left = s.save(end('loss', 'left'));
  assert.deepEqual([left.rp, left.parts], [{ result: 0, score: 0 }, 90]);
  assert.deepEqual(s.save(end('win', 'left')).rp, { result: 20, score: 3 }, 'the other one left: a win');
  const down = s.save(end('draw', 'server'));
  assert.deepEqual([down.rp, down.parts], [{ result: 0, score: 3 }, 90], 'the server went down: parts and score, no draw points');
  assert.equal(s.read().stats.battles, 3);
});

test('the computer by choice: parts, no rank points, no deeds; a stand-in is the same as a person', async (t) => {
  const s = await store(t);
  const chosen = s.save(end('win'), 'computer');
  assert.deepEqual([chosen.rp, chosen.parts, s.read().stats], [{ result: 0, score: 0 }, 90, { battles: 1, won: 0, destroyed: 0, parts: 90 }]);
  const person = s.save(end('win'), 'person'), stand = s.save(end('win'), 'stand-in');
  assert.deepEqual([stand.rp, stand.parts], [person.rp, person.parts]);
  assert.deepEqual(rewardOf(end('loss'), PROGRESS.rewards, 'stand-in'), rewardOf(end('loss'), PROGRESS.rewards, 'person'));
});

test('a rank passed: the new rank, its camo, and the rank in the rewards; rank points never go down', async (t) => {
  const s = await store(t);
  s.set((p) => { p.rp = 95; });
  const r = s.save(end('win', 'buildings', 0));
  assert.deepEqual([r.before.rank, r.after.rank, r.ranks, r.camos, r.after.rp], [1, 2, [2], ['desert'], 115]);
  assert.deepEqual(s.read().news.look, true);
  const none = s.save(end('loss', 'buildings', 0));
  assert.deepEqual([none.rp, none.after.rp, none.parts], [{ result: 0, score: 0 }, 115, 0]);
});

test('two ranks in one battle, and Commander: the units are given once, for good, and not put in the loadout', async (t) => {
  const s = await store(t);
  s.set((p) => { p.rp = 340; });
  const two = s.save(end('win'), 'person', { ...PROGRESS.rewards, win: 1000 });
  assert.deepEqual([two.ranks, two.stickers, two.camos], [[3, 4], ['wolf'], ['snow', 'swamp']]);
  s.set((p) => { p.rp = 1990; p.news.loadout = false; });
  const cmd = s.save(end('win'));
  assert.deepEqual([cmd.ranks, cmd.units], [[5], ['artillery', 'breaker']]); // the Rhino comes at Commander too (#180)
  const p = s.read();
  assert.ok(p.units.includes('artillery') && !p.loadout.includes('artillery'));
  assert.equal(p.news.loadout, true);
  assert.deepEqual(s.save(end('win')).units, [], 'once');
});

test('the highest rank: General stays General, the points go on', async (t) => {
  const s = await store(t);
  s.set((p) => { p.rp = 16990; });
  const top = s.save(end('win'));
  assert.deepEqual([top.ranks, top.after.rank, top.stickers], [[10], 10, ['crown']]);
  const more = s.save(end('win'));
  assert.deepEqual([more.ranks, more.after.rank, more.after.rp], [[], 10, 17036]);
});

test('reported twice, or again after a restart: rewards once; the last five battles\' parts are kept', async (t) => {
  const file = path.join(tmp(t), 'p.db');
  const s = await store(t, file);
  const r = end('win');
  const first = s.save(r);
  assert.deepEqual(s.save(r), first);
  for (let i = 0; i < 6; i++) s.save(end('loss', 'buildings', 300 * (i + 1)));
  s.players.close();
  const again = await store(t, file);
  assert.deepEqual(again.save(r), first);
  const p = again.read();
  assert.deepEqual([p.rp, p.parts, p.stats.battles, p.lastParts], [23 + 0 + 0 + 1 + 1 + 1 + 2, 90 + 10 + 20 + 30 + 40 + 50 + 60, 7, [20, 30, 40, 50, 60]]);
});

// --- battles on the manager: the rates of the start, the push, the asks ---

const level = fixtureLevel();
const nav = buildNavGrid(level);
const last = (c, type) => c.got.findLast((m) => m.type === type);

async function journey(t, progress = createProgress()) {
  const env = { t: 0, players: await openPlayers(':memory:', { catalog: progress.catalog }), progress };
  t.after(() => env.players.close());
  env.journey = createJourney({
    progress, players: env.players, now: () => env.t, random: mulberry32(3), log: () => {},
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => createMatch(level, structuredClone(nav), { mode: 'duel', opening: false, seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20 },
  });
  env.m = env.journey.battles;
  env.say = (c, m) => env.journey.take(c, JSON.stringify(m), '1.2.3.4');
  let id = 0;
  env.ask = (c, what, args = {}) => { env.say(c, { type: 'ask', id: ++id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = (name) => {
    const c = { got: [], name };
    env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: `secret_token_of_${name}`.padEnd(24, 'x') });
    if (!c.got[0].player) env.ask(c, 'player.create', { name });
    c.id = env.players.idOf(`secret_token_of_${name}`.padEnd(24, 'x'));
    return c;
  };
  env.pass = (seconds) => { const stop = env.t + seconds; while (env.t < stop - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, stop - env.t); if (fast) env.m.step(); env.m.tick(); } };
  env.fight = (a, b) => {
    for (const c of [a, b]) env.ask(c, 'search.start', { vs: 'any' });
    const { battle } = last(a, 'found');
    for (const c of [a, b]) env.ask(c, 'battle.ready', { battle });
    env.pass(COUNTDOWN_MS / 1000 + 0.1);
    return battle;
  };
  env.damage = (battle, side, amount) => { env.m.battles.find((b) => b.id === battle).lobby.match.stats[side].damageDone = amount; };
  env.win = (battle, winner) => { env.m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason: 'base' }; env.m.step(); };
  env.side = (c) => last(c, 'found').side;
  return env;
}

test('a battle: rewards with the result and a player push; giving up keeps the parts; a restart of the server is a draw without points', async (t) => {
  const env = await journey(t);
  const a = env.join('Marten'), b = env.join('Raven');
  let battle = env.fight(a, b);
  env.damage(battle, env.side(a), 1800);
  env.win(battle, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp, last(a, 'result').rewards.parts, last(a, 'player').player.rp], [{ result: 20, score: 2 }, 60, 22]);
  assert.deepEqual(last(b, 'result').rewards.rp, { result: 0, score: 0 });

  battle = env.fight(a, b);
  env.damage(battle, env.side(b), 900);
  env.ask(b, 'battle.giveUp', { battle });
  const gaveUp = last(b, 'result');
  assert.deepEqual([gaveUp.outcome, gaveUp.reason, gaveUp.rewards.rp, gaveUp.rewards.parts], ['loss', 'left', { result: 0, score: 0 }, 30]);
  assert.equal(last(a, 'result').rewards.rp.result, 20);

  battle = env.fight(a, b);
  env.damage(battle, env.side(a), 950);
  env.m.stop();
  const down = last(a, 'result');
  assert.deepEqual([down.outcome, down.reason, down.rewards.rp, down.rewards.parts], ['draw', 'server', { result: 0, score: 1 }, 31]);
});

test('a change in /admin: every page gets the catalog at once; a running battle keeps its rates, the next one has the new', async (t) => {
  const env = await journey(t);
  const a = env.join('Marten'), b = env.join('Raven');
  assert.equal(a.got[0].catalog.rev, 1);
  const battle = env.fight(a, b);
  assert.ok(env.progress.store.publish({ rewards: { win: 50, partsPer: 10 } }).version);
  env.progress.published();
  assert.deepEqual([last(a, 'catalog').catalog.rewards, last(b, 'catalog').catalog.rev], [{ win: 50, draw: 10, rpPer: 900, partsPer: 10 }, 2]);
  env.damage(battle, env.side(a), 300);
  env.win(battle, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp.result, last(a, 'result').rewards.parts], [20, 10], 'the rates of its start');
  const next = env.fight(a, b);
  env.damage(next, env.side(a), 300);
  env.win(next, env.side(a));
  assert.deepEqual([last(a, 'result').rewards.rp.result, last(a, 'result').rewards.parts], [50, 30]);
  const c = env.join('Otter');
  assert.equal(c.got[0].catalog.rev, 2, 'a welcome has the new one too');
});

test('buying with parts: missing parts, locked, owned, unknown; a unit bought or given stays when /admin changes the ladder', async (t) => {
  const env = await journey(t);
  const a = env.join('Marten');
  let r = env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.ok, r.error, r.missing, r.price], [false, 'parts', 1000, 1000]);
  assert.deepEqual([env.ask(a, 'unit.buy', { kind: 'artillery' }).error, env.ask(a, 'unit.buy', { kind: 'artillery' }).rank], ['locked', 5]);
  assert.equal(env.ask(a, 'unit.buy', { kind: 'mantis' }).error, 'unknown', 'not a kind yet');
  assert.equal(env.ask(a, 'unit.buy', { kind: 'salvage' }).error, 'unknown');
  assert.equal(env.ask(a, 'unit.buy', { kind: 'light' }).error, 'owned');
  env.players.change(a.id, (p) => { p.parts = 1500; });
  r = env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.ok, r.player.parts, r.player.units.includes('heavy'), r.player.loadout.includes('heavy')], [true, 500, true, false]);
  r = env.ask(a, 'unit.buy', { kind: 'heavy' });
  assert.deepEqual([r.error, r.player.parts], ['owned', 500], 'a second tap pays nothing');

  env.progress.store.publish({ opens: { heavy: 6, artillery: 1 } });
  env.progress.published();
  let p = env.ask(a, 'player.get').player;
  assert.ok(p.units.includes('heavy') && p.units.includes('artillery'), 'bought stays; opened earlier: given');
  env.progress.store.publish({});
  env.progress.published();
  p = env.ask(a, 'player.get').player;
  assert.ok(p.units.includes('heavy') && p.units.includes('artillery'), 'given stays when it moves back');
  env.progress.store.publish({ opens: { heavy: 3 } });
  env.progress.published();
  const b = env.join('Raven');
  env.players.change(b.id, (q) => { q.parts = 5000; });
  assert.deepEqual([env.ask(b, 'unit.buy', { kind: 'heavy' }).error, env.ask(b, 'unit.buy', { kind: 'heavy' }).rank], ['locked', 3]);
});

test('nothing a page sends sets points, parts or ownership', async (t) => {
  const env = await journey(t);
  const a = env.join('Marten'), b = env.join('Raven');
  const before = env.ask(a, 'player.get').player;
  for (const [what, args] of [
    ['unit.buy', { kind: 'heavy', parts: 99999 }], ['unit.buy', { kind: 'heavy', price: 0 }], ['player.get', { rp: 5000 }], ['loadout.set', { loadout: ['heavy', null, null, null, null, null] }],
    ['look.set', { sticker: 'crown' }], ['result.seen', { battle: 'x', rewards: { parts: 5 } }], ['news.seen', { what: 'loadout', units: ['heavy'] }], ['player.create', { name: 'Marten', parts: 9 }],
  ]) assert.equal(env.ask(a, what, args).ok, false, what);
  for (const m of [{ type: 'player', player: { ...before, parts: 9999, rp: 9999, units: ['heavy'] } }, { type: 'result', id: 'b', rewards: { parts: 500 } }, { type: 'catalog', catalog: { prices: { heavy: 0 } } }, { type: 'reward', parts: 5 }]) env.say(a, m);
  const battle = env.fight(a, b); // in a battle too: the room's orders change no player
  for (const m of [{ type: 'result', winner: env.side(a) }, { type: 'stats', damageDone: 1e6 }, { type: 'ask', id: 999, do: 'unit.buy', kind: 'heavy' }]) env.say(a, m);
  env.ask(a, 'battle.giveUp', { battle });
  const after = env.ask(a, 'player.get').player;
  assert.deepEqual([after.rp, after.parts, after.units], [before.rp, before.parts, before.units]);
  assert.equal(env.progress.catalog().prices.heavy, 1000);
});

// --- two buys at once, from several worker threads, each with its own SQLite connection to one file (as two server processes would be) ---

const WORKER = `
const { workerData, parentPort } = require('node:worker_threads');
(async () => {
  const { openPlayers } = await import(workerData.players);
  const { createProgress } = await import(workerData.progress);
  const { createAnswers } = await import(workerData.ask);
  const players = await openPlayers(workerData.file);
  const progress = createProgress();
  const answer = createAnswers({ players, now: () => 0, more: progress.asks, limits: { create: {}, name: {}, write: { conn: { burst: 1e9, per: 1 } } } });
  const go = new Int32Array(workerData.go);
  Atomics.add(go, 1, 1);
  Atomics.wait(go, 0, 0);
  const out = answer({ id: workerData.id, token: 'x', address: '' }, { do: 'unit.buy', args: { kind: workerData.kind } });
  players.close();
  parentPort.postMessage({ ok: !out.error, error: out.error ?? null, missing: out.missing ?? null });
})().catch((err) => parentPort.postMessage({ crash: err.message }));
`;

test('two buys at the same moment from separate threads, each with its own connection to the file, with parts for one: one unit, paid once, never below zero', async (t) => {
  const file = path.join(tmp(t), 'p.db');
  const players = await openPlayers(file);
  const progress = createProgress({ dir: null });
  const url = (f) => pathToFileURL(path.join(ROOT, f)).href;
  for (let round = 0; round < 6; round++) {
    const id = players.create({ token: `secret_token_round_${round}`.padEnd(24, 'x'), name: `Buyer_${round}`, setup: 'done' }).player.id;
    players.change(id, (p) => { p.parts = 1000; });
    const go = new SharedArrayBuffer(8), flag = new Int32Array(go);
    // Four threads ask for the same unit at once (two taps on two devices, two servers during a deploy).
    const workers = Array.from({ length: 4 }, () => new Worker(WORKER, { eval: true, workerData: { file, go, id, kind: 'heavy', players: url('server/journey/players.js'), progress: url('server/journey/progress.js'), ask: url('server/journey/ask.js') } }));
    const answers = workers.map((w) => new Promise((resolve) => w.once('message', resolve)));
    while (Atomics.load(flag, 1) < workers.length) await new Promise((r) => setTimeout(r, 5));
    Atomics.store(flag, 0, 1);
    Atomics.notify(flag, 0);
    const got = await Promise.all(answers);
    await Promise.all(workers.map((w) => w.terminate()));
    assert.ok(got.every((g) => !g.crash), JSON.stringify(got));
    assert.equal(got.filter((g) => g.ok).length, 1, JSON.stringify(got));
    assert.ok(got.filter((g) => !g.ok).every((g) => g.error === 'owned'), JSON.stringify(got));
    const p = players.read(id);
    assert.deepEqual([p.parts, p.units.filter((k) => k === 'heavy').length], [0, 1]);
    assert.equal(players.db.prepare("SELECT count(*) n FROM owned WHERE player = ? AND id = 'heavy'").get(id).n, 1);
  }
  // Two different units for the parts of one: one bought, the other told how many it misses.
  const tuning = { opens: { artillery: 1 }, prices: { artillery: 1000 } };
  const id = players.create({ token: 'secret_token_two_units_x', name: 'Buyer_two', setup: 'done' }).player.id;
  players.change(id, (p) => { p.parts = 1000; });
  players.close();
  const run = (kind, go) => new Worker(WORKER.replace('createProgress();', `createProgress(); progress.store.publish(${JSON.stringify(tuning)});`), { eval: true, workerData: { file, go, id, kind, players: url('server/journey/players.js'), progress: url('server/journey/progress.js'), ask: url('server/journey/ask.js') } });
  const go = new SharedArrayBuffer(8), flag = new Int32Array(go);
  const workers = [run('heavy', go), run('artillery', go)];
  const answers = workers.map((w) => new Promise((resolve) => w.once('message', resolve)));
  while (Atomics.load(flag, 1) < 2) await new Promise((r) => setTimeout(r, 5));
  Atomics.store(flag, 0, 1);
  Atomics.notify(flag, 0);
  const got = await Promise.all(answers);
  await Promise.all(workers.map((w) => w.terminate()));
  assert.deepEqual(got.map((g) => g.ok).sort(), [false, true], JSON.stringify(got));
  assert.deepEqual(got.find((g) => !g.ok), { ok: false, error: 'parts', missing: 1000 });
  const again = await openPlayers(file);
  t.after(() => again.close());
  const p = again.read(id);
  assert.equal(p.parts, 0);
  assert.equal(['heavy', 'artillery'].filter((k) => p.units.includes(k)).length, 1);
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

test('the real server: /admin/api/progress publishes with the token, kept on disk; pages get the catalog; two devices buy at once', async (t) => {
  const dir = tmp(t);
  const opts = { port: 0, opening: false, host: '127.0.0.1', root: ROOT, level, levelName: 'valley_01', seed: 1, log: () => {}, botWait: null, random: () => 0, rulesDir: path.join(dir, 'rules'), adminToken: ADMIN, playersFile: path.join(dir, 'players.db') };
  const logs = [];
  let server = await startServer({ ...opts, log: (l) => logs.push(l) });
  t.after(() => server.close().catch(() => {}));
  const a = await client(server.port), b = await client(server.port);
  const token = 'secret_token_of_marten_x';
  assert.equal((await a.hello(token)).catalog.rev, 1);
  const { player } = await a.ask('player.create', { name: 'Marten' });
  await b.hello(token);

  assert.equal((await request(server.port, 'POST', '/admin/api/progress', { diff: { rewards: { partsPer: 20 } } })).status, 401);
  assert.equal((await request(server.port, 'POST', '/admin/api/progress', { diff: { points: { 3: 50 } } }, ADMIN)).status, 400);
  const ok = await request(server.port, 'POST', '/admin/api/progress', { diff: { opens: { artillery: 1 }, prices: { artillery: 1000 } }, note: 'a Scorpion for parts' }, ADMIN);
  assert.equal(ok.status, 200);
  const pushed = await b.next((m) => m.type === 'catalog');
  assert.deepEqual([pushed.catalog.rev, pushed.catalog.prices], [2, { heavy: 1000, howitzer: 600, artillery: 1000, airdefence: 1000, atgm: 600, jammer: 800, uav: 600 }]);
  assert.equal((await request(server.port, 'GET', '/admin/api/progress')).json.current.note, 'a Scorpion for parts');
  assert.ok(logs.some((l) => /^progress published: version 1 at \S+ from 127\.0\.0\.1: .*artillery.*a Scorpion for parts/.test(l)), logs.join('\n'));
  assert.ok(!logs.join('\n').includes(ADMIN), 'never the token');
  assert.equal((await request(server.port, 'GET', '/admin/api/rules')).json.history.length, 0, 'the battle rules are apart');

  server.journey.players.change(player.id, (p) => { p.parts = 1000; });
  const [x, y] = await Promise.all([a.ask('unit.buy', { kind: 'heavy' }), b.ask('unit.buy', { kind: 'artillery' })]);
  assert.deepEqual([x.ok, y.ok].sort(), [false, true]);
  assert.equal([x, y].find((r) => !r.ok).missing, 1000);

  await server.close();
  server = await startServer(opts);
  const c = await client(server.port);
  const back = await c.hello(token);
  assert.deepEqual([back.catalog.rev, back.catalog.prices.artillery, back.player.parts], [2, 1000, 0]);
  assert.deepEqual(TUNING.rewards, PROGRESS.rewards);
});

test('/admin Progress: a row for every number with its default and limits; the form makes a checked diff', async () => {
  const { fieldsOf, diffOf } = await import('../src/admin/progress_section.js');
  const groups = fieldsOf({ rewards: { partsPer: 25 } });
  assert.deepEqual(groups.map((g) => g.group), ['rewards', 'points', 'opens', 'prices']);
  const parts = groups[0].rows.find((r) => r.key === 'rewards.partsPer');
  assert.deepEqual([parts.value, parts.def, parts.min], [25, 30, 1]);
  assert.equal(groups[1].rows[3].label, 'Commander (rank 5)');
  assert.ok(groups[2].rows.some((r) => r.key === 'opens.breaker') && groups[2].rows.every((r) => !r.later), 'every unit is a kind now (#179, #180, #246): none waits as later');
  assert.deepEqual(diffOf({ 'rewards.partsPer': 25, 'rewards.win': 20 }), { diff: { rewards: { partsPer: 25 } }, problems: [] });
  assert.ok(diffOf({ 'points.3': 50 }).problems.length);
});

test('a publish that would leave a new player without units, or a draw worth more than a win, is refused', () => {
  const none = checkTuning({ opens: { buggy: 0, mortar: 0, lynx: 0, light: 0 } });
  assert.match(none.problems.join(), /rank 1 must give at least one unit/);
  assert.match(checkTuning({ opens: { buggy: 0, mortar: 0, lynx: 0, light: 0, mantis: 1 } }).problems.join(), /rank 1/, 'a unit that is no kind yet does not count');
  assert.match(checkTuning({ opens: { buggy: 2, mortar: 2, lynx: 2 }, prices: { light: 100 } }).problems.join(), /rank 1/, 'one for sale is no loadout');
  assert.deepEqual(checkTuning({ opens: { buggy: 0, mortar: 0, lynx: 0 } }).problems, []);
  assert.match(checkTuning({ rewards: { draw: 30 } }).problems.join(), /draw must be at most/);
  const store = createProgress();
  assert.match(store.store.publish({ opens: { buggy: 0, mortar: 0, lynx: 0, light: 0 } }).error, /rank 1/);
});

test('damage that is no sane number gives nothing and never breaks the save', async (t) => {
  const s = await store(t);
  for (const bad of [NaN, Infinity, -5, null, '9000']) {
    const r = s.save(end('win', 'buildings', bad, bad));
    assert.deepEqual([r.damage, r.parts, r.rp.score], [0, 0, 0], String(bad));
  }
  const huge = s.save(end('win', 'buildings', 1e300, 1e300));
  assert.equal(huge.damage, 1e7);
  assert.ok(Number.isSafeInteger(s.read().rp) && Number.isSafeInteger(s.read().stats.destroyed));
});

test('/admin Progress asks before a publish that moves a unit to another rank, and says it is never taken back', async () => {
  const { opensMoved, OPENS_WARNING } = await import('../src/admin/progress_section.js');
  assert.deepEqual(opensMoved({}, { rewards: { win: 30 } }), []);
  const moved = opensMoved({ opens: { artillery: 3 } }, { opens: { artillery: 1, heavy: 0 } });
  assert.deepEqual(moved, ['Scorpion: rank 3 -> 1', 'Bison: rank 1 -> none']);
  assert.match(OPENS_WARNING(moved), /NEVER takes a unit back/);
});

const CHILD = `
import fs from 'node:fs';
const [file, id, kind, go, players, progress, ask] = process.argv.slice(2);
const { openPlayers } = await import(players);
const { createProgress } = await import(progress);
const { createAnswers } = await import(ask);
const store = await openPlayers(file);
const answer = createAnswers({ players: store, now: () => 0, more: createProgress().asks, limits: { create: {}, name: {}, write: { conn: { burst: 1e9, per: 1 } } } });
process.stdout.write('ready\\n');
while (!fs.existsSync(go)) { /* spin: all start in the same millisecond */ }
const out = answer({ id, token: 'x', address: '' }, { do: 'unit.buy', args: { kind } });
store.close();
process.stdout.write(JSON.stringify({ ok: !out.error, error: out.error ?? null }) + '\\n');
`;

test('two buys at the same moment from separate OS processes on one file: one unit, paid once', async (t) => {
  const { spawn } = await import('node:child_process');
  const dir = tmp(t), file = path.join(dir, 'p.db'), go = path.join(dir, 'go'), script = path.join(dir, 'buy.mjs');
  fs.writeFileSync(script, CHILD);
  const players = await openPlayers(file);
  const id = players.create({ token: 'secret_token_processes_x', name: 'Buyer_os', setup: 'done' }).player.id;
  players.change(id, (p) => { p.parts = 1000; });
  players.close();
  const url = (f) => pathToFileURL(path.join(ROOT, f)).href;
  const kids = Array.from({ length: 3 }, () => spawn(process.execPath, [script, file, id, 'heavy', go, url('server/journey/players.js'), url('server/journey/progress.js'), url('server/journey/ask.js')], { stdio: ['ignore', 'pipe', 'inherit'] }));
  const lines = kids.map((k) => { const got = []; let text = ''; k.stdout.on('data', (d) => { text += d; got.splice(0, got.length, ...text.trim().split('\n')); }); return got; });
  const done = kids.map((k) => new Promise((resolve) => k.once('exit', resolve)));
  t.after(() => { for (const k of kids) k.kill(); });
  while (!lines.every((l) => l[0] === 'ready')) await new Promise((r) => setTimeout(r, 5));
  fs.writeFileSync(go, '');
  await Promise.all(done);
  const got = lines.map((l) => JSON.parse(l[1]));
  assert.equal(got.filter((g) => g.ok).length, 1, JSON.stringify(got));
  assert.ok(got.filter((g) => !g.ok).every((g) => g.error === 'owned'), JSON.stringify(got));
  const again = await openPlayers(file);
  t.after(() => again.close());
  assert.deepEqual([again.read(id).parts, again.db.prepare("SELECT count(*) n FROM owned WHERE player = ? AND id = 'heavy'").get(id).n], [0, 1]);
});
