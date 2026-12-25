// Many battles at once (#269, server/journey/manager.js): the search, found to start, the races round it, coming back, giving up, results,
// the cap, the server going down, rules per room, and that nothing tells a person from the computer. With a clock of our own; the real
// server and the page's link are in journey_rooms.test.js.
import './helpers/old_opening.js'; // tanks from the start, so there is something to see
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { testDb } from './helpers/db.js';
import { SNAP_EVERY } from '../server/lobby.js';
import { ABANDONED, ANY_RANK, AWAY, COUNTDOWN_MS, GRACE, MAX_RESULTS, avatarOf, botReady, createLoad } from '../server/journey/manager.js';
import { createProgress } from '../server/journey/progress.js';
import { DEFAULTS } from '../server/rules_store.js';
import { RULES } from '../src/sim/rules.js';
import { setRules } from '../src/sim/rules_diff.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createMatch, orderMove } from '../src/sim/match.js';
import { createBot, standInDifficulty } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { CAMOS } from '../src/journey/data/looks.js';
import { AFTERMATH } from '../src/sim/aftermath.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const SNAPS = 30 / SNAP_EVERY; // a second

const level = fixtureLevel();
const nav = buildNavGrid(level);
const copyNav = () => structuredClone(nav);
const NAMES = ['Marten', 'Raven', 'Otter', 'Puma', 'Wren', 'Stoat', 'Badger', 'Viper'];
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');

async function setup(t, { db = null, seed = 1, reward, random = mulberry32(seed), progress = null, ...battles } = {}) {
  const env = { t: 0, logs: [], games: [], all: [], players: createPlayers(db ?? await testDb(t)), refuse: false };
  env.journey = createJourney({
    players: env.players, log: (l) => env.logs.push(l), now: () => env.t, random, reward: reward ?? progress?.reward, progress,
    send: (c, m) => { const copy = JSON.parse(JSON.stringify(m)); c.got.push(copy); env.all.push([c, copy]); return true; },
    battles: { createMatch: () => hqMatch(level, copyNav(), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', gameLog: (g) => env.games.push(g), cap: 20, ...battles },
  });
  env.m = env.journey.battles;
  env.say = async (c, m) => { env.journey.take(c, JSON.stringify(m), '1.2.3.4'); await env.journey.settled(); };
  env.join = async (name, resume, knows = {}) => {
    const c = { got: [], name };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf(name), ...knows, ...(resume && { resume }) });
    c.welcome = c.got[0];
    if (!c.welcome.player) { await env.ask(c, 'player.create', { name }); c.got.length = 0; }
    c.id = await env.players.idOf(tokenOf(name));
    return c;
  };
  env.joinAll = async (names) => { const out = []; for (const n of names) out.push(await env.join(n)); return out; };
  let id = 0;
  env.ask = async (c, what, args = {}) => { await env.say(c, { type: 'ask', id: ++id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.drop = (c) => env.journey.close(c);
  env.search = async (c, vs = 'any') => await env.ask(c, 'search.start', { vs });
  /** Seconds go by, ticked as the loop does it: at SIM_DT while something runs, else every 0.25 s. */
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.rank = (c, rp) => env.players.change(c.id, (p) => { p.rp = rp; });
  /** Two players in a running battle: its id. */
  env.fight = async (a, b) => { await env.search(a); await env.search(b); const { battle } = last(a, 'found'); for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle }); await env.pass(COUNTDOWN_MS / 1000 + 0.1); assert.ok(last(a, 'full') && last(b, 'full')); return battle; };
  env.solo = async (a, vs = 'computer') => { await env.search(a, vs); if (vs === 'any') await env.pass(26); const { battle } = last(a, 'found'); await env.ask(a, 'battle.ready', { battle }); await env.pass(13); assert.equal(last(a, 'full').match, battle); return battle; };
  env.win = async (battle, winner, reason = 'base') => { env.m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason }; env.m.step(); await env.journey.settled(); };
  return env;
}
const last = (c, type) => c.got.findLast((m) => m.type === type);
const count = (c, type) => c.got.filter((m) => m.type === type).length;
const nothing = { searches: 0, battles: 0, players: 0, rooms: 0, unsaved: 0 };
const size = (env) => { const { conns, ...rest } = env.m.size; return rest; };

// --- the level of a battle (#500) ---

const BOTH = ['valley_04', 'valley_05'];
const turns = (t, more = {}) => setup(t, { level: 'valley_04', levels: BOTH, ...more });

test('the level: a page keeps the one it has built; an app that starts again gets the other one; found, the room, the welcome and the log name the same (#500)', async (t) => {
  const env = await turns(t), a = await env.join('Marten', null, { levels: BOTH }), went = [];
  for (let i = 0; i < 3; i++) {
    const { battle, level: at } = last(await env.solo(a).then(() => a), 'found');
    went.push(at);
    assert.deepEqual([last(a, 'welcome').level, last(a, 'full').level, env.m.played(a.id, battle).level], [at, at, at]);
    await env.win(battle, 0);
    await env.pass(10);
  }
  assert.equal(new Set(went).size, 1, `one page, one level: ${went}`);
  assert.equal(env.games.at(-1).level, went[0]);
  env.drop(a);
  const again = await env.join('Marten', null, { levels: BOTH });
  await env.solo(again);
  assert.equal(last(again, 'found').level, BOTH.find((l) => l !== went[0]), 'the app was closed: the other valley');
  const other = await env.join('Raven', null, { levels: BOTH, level: 'valley_05' }); // its hello says what it built before the connection broke
  await env.solo(other);
  assert.equal(last(other, 'found').level, 'valley_05');
});

test('the level: an app from before valley_05 plays valley_04, also when the other one has both; two pages with different levels meet on one of them (#500)', async (t) => {
  const env = await turns(t), old = await env.join('Marten'), b = await env.join('Raven', null, { levels: BOTH, level: 'valley_05' });
  await env.fight(old, b);
  assert.deepEqual([last(old, 'found').level, last(b, 'found').level], ['valley_04', 'valley_04']);
  const c = await env.join('Otter', null, { levels: BOTH, level: 'valley_04' }), d = await env.join('Puma', null, { levels: BOTH, level: 'valley_05' });
  await env.fight(c, d);
  assert.equal(last(c, 'found').level, last(d, 'found').level);
  assert.ok(BOTH.includes(last(c, 'found').level));
  const e = await env.join('Wren', null, { levels: ['nowhere', 'island_03'] });
  await env.solo(e);
  assert.equal(last(e, 'found').level, 'valley_04', 'names the server does not play count for nothing');
});

test('the level: a rematch stays where the battle was (#500)', async (t) => {
  const env = await turns(t), a = await env.join('Marten', null, { levels: BOTH }), b = await env.join('Raven', null, { levels: BOTH });
  for (const c of [a, b]) await env.ask(c, 'app.front', { front: true });
  await env.fight(a, b);
  const { battle, level: at } = last(a, 'found');
  await env.win(battle, 0);
  await env.pass(9);
  for (const c of [a, b]) await env.ask(c, 'rematch.want', { battle });
  await env.pass(1);
  const next = last(a, 'found');
  assert.notEqual(next.battle, battle);
  assert.equal(next.level, at);
});

// --- the looks of #472 and pages that do not know them ---

const NOW = { ranks: 15, camos: 70, insignia: 117 };
const wear = (env, c, sticker, camo) => env.players.change(c.id, (p) => { p.stickers.push(sticker); p.camos.push(camo); p.sticker = sticker; p.camo = camo; });
const looksIn = (c) => [last(c, 'found').looks, last(c, 'full').looks];

test('the insignia of the Fox (#486) is the Anchor in a battle with an app of 116 insignia', async (t) => {
  for (const [insignia, want] of [[117, 'foxfire'], [116, 'anchor']]) {
    const env = await setup(t), a = await env.join('Marten', null, NOW), b = await env.join('Raven', null, { ...NOW, insignia });
    await wear(env, a, 'foxfire', 'galaxy');
    await env.fight(a, b);
    for (const looks of [...looksIn(a), ...looksIn(b)]) assert.deepEqual(looks[last(a, 'found').side], { sticker: want, camo: 'galaxy' });
  }
});

test('a new camo and insignia go only to a battle in which every page knows them; a page that says no numbers is an old one', async (t) => {
  for (const [knows, second, want] of [
    [NOW, null, ['roadhare', 'galaxy']],
    [{ ranks: 15 }, null, ['anchor', 'old']], // the other player's app is from before #472
    [{ ranks: 15 }, NOW, ['anchor', 'old']], // on two devices: the one that came last does not speak for the other
    [NOW, { ranks: 15 }, ['anchor', 'old']],
    [{ ...NOW, insignia: 100 }, null, ['anchor', 'galaxy']],
  ]) {
    const env = await setup(t), a = await env.join('Marten', null, NOW), b = await env.join('Raven', null, knows);
    if (second) await env.join('Raven', null, second);
    await wear(env, a, 'roadhare', 'galaxy');
    await env.fight(a, b);
    const why = JSON.stringify([knows, second]), side = last(a, 'found').side;
    for (const looks of [...looksIn(a), ...looksIn(b)]) {
      const { sticker, camo } = looks[side];
      assert.deepEqual([sticker, CAMOS.findIndex((x) => x.id === camo) < 45 ? 'old' : camo], want, why);
    }
  }
});

test('only the units a player built count for their insignia: a win with two kinds is a win for two', async (t) => {
  const env = await setup(t, { progress: createProgress() }), [a, b] = await env.joinAll(['Marten', 'Raven']);
  const battle = await env.fight(a, b), { match } = env.m.battles.find((x) => x.id === battle).lobby, { side } = last(a, 'found');
  Object.assign(match.stats[side].boughtBy, { light: 2, lynx: 1 });
  Object.assign(match.stats[side], { bought: 3, hits: 12 }); match.stats[1 - side].hits = 5;
  await env.win(battle, side);
  const figures = async (c) => { const { hits, hitsTaken, built } = (await env.players.read(c.id)).counts; return [hits, hitsTaken, built]; }; // #496
  assert.deepEqual([await figures(a), await figures(b)], [[12, 5, 3], [5, 12, 0]]);
  assert.deepEqual([(await env.players.read(a.id)).counts.wonWith, (await env.players.read(b.id)).counts.wonWith], [{ light: 1, lynx: 1 }, {}]);
});

test('a result that turns out to be stored already, with a rank up: it still goes out, and the rematch is offered (#496)', async (t) => {
  const env = await setup(t, { progress: createProgress() }), [a, b] = await env.joinAll(['Marten', 'Raven']);
  await env.rank(a, 39); await env.rank(b, 39); // one win or draw from Gunner
  const battle = await env.fight(a, b), { side } = last(a, 'found'), tx = env.players.transaction;
  env.players.transaction = async (fn) => { env.players.transaction = tx; await tx(fn); throw Object.assign(new Error('the answer was lost'), { code: '08006' }); }; // stored, and the word of it did not come
  await env.win(battle, side);
  assert.ok((await env.players.read(a.id)).rank > 1, 'a rank up, or this tests nothing');
  assert.deepEqual([count(a, 'result'), count(b, 'result'), env.logs.filter((l) => l.startsWith('after a result'))], [1, 1, []]);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).ok, true);
});

test('a result that cannot be stored as the server stops is in the log with all it takes to put it back, units built too (#496)', async (t) => {
  const env = await setup(t, { progress: createProgress(), seal: (text) => text }), [a, b] = await env.joinAll(['Marten', 'Raven']);
  const battle = await env.fight(a, b), { match } = env.m.battles.find((x) => x.id === battle).lobby, { side } = last(a, 'found');
  Object.assign(match.stats[side], { bought: 3 });
  env.players.transaction = async () => { throw Object.assign(new Error('the database is gone'), { code: '08006' }); };
  env.m.stop();
  await env.journey.settled();
  const kept = env.logs.filter((l) => l.startsWith('lost unless')).flatMap((l) => JSON.parse(l.slice(l.indexOf('): ') + 3)));
  assert.equal(kept.find((e) => e.player === a.id)?.play.built, 3);
});

// --- several battles ---

test('six players, three battles at once: no message of one battle reaches another', async (t) => {
  const env = await setup(t);
  const c = await env.joinAll(NAMES.slice(0, 6));
  const ids = [await env.fight(c[0], c[1]), await env.fight(c[2], c[3]), await env.fight(c[4], c[5])];
  assert.equal(new Set(ids).size, 3);
  for (const k of c) k.got.length = 0;
  const units = env.m.battles.map((b) => b.lobby.match.tanks);
  const tank = units[1].find((k) => k.side === last2(env, c[2]));
  await env.say(c[2], { type: 'move', ids: [tank.id], x: tank.x + 15, z: tank.z });
  await env.pass(2);
  c.forEach((k, i) => {
    assert.ok(count(k, 'snap') >= 28, `${k.name}: ${count(k, 'snap')} snaps`);
    assert.deepEqual([...new Set(k.got.map((m) => m.type))], ['snap']);
    assert.equal(env.m.battles[i >> 1].seats.some((s) => s.player === k.id), true);
  });
  const moved = (list) => list.some((k) => k.path || k.dest);
  assert.deepEqual(units.map(moved), [false, true, false], 'an order reaches its own battle only');
  await env.win(ids[1], 0);
  assert.deepEqual(c.map((k) => count(k, 'result')), [0, 0, 1, 1, 0, 0]);
  await env.pass(1);
  assert.deepEqual(env.m.battles.map((b) => b.id), [ids[0], ids[2]]);
  for (const [k, m] of env.all) {
    const text = JSON.stringify(m);
    for (const b of env.m.battles) for (const s of b.seats) assert.ok(!text.includes(s.token), 'a seat token stays on the server');
    for (const n of NAMES) if (n !== k.name) assert.ok(!text.includes(tokenOf(n)));
    if (m.type === 'welcome' && m.state !== 'hub') assert.ok(!('token' in m), 'the page would keep it in place of its own');
  }
});
const last2 = (env, c) => env.m.battles.flatMap((b) => b.seats).find((s) => s.player === c.id).side;

test('50 battles after each other leave no rooms, timers or connections behind', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  for (let i = 0; i < 50; i++) {
    const id = i % 2 ? await env.solo(a) : await env.fight(a, b);
    if (i % 3 === 0) await env.ask(a, 'battle.giveUp', { battle: id }); else await env.win(id, 0);
    for (const c of [a, b]) { for (const r of c.got.filter((m) => m.type === 'result')) await env.ask(c, 'result.seen', { battle: r.id }); c.got.length = 0; }
    env.all.length = 0;
    assert.deepEqual(size(env), nothing);
  }
  for (const c of [a, b]) env.drop(c);
  assert.equal(env.m.size.conns, 0);
  assert.equal(env.m.state, 'idle');
  assert.deepEqual(env.logs, []);
});

// --- the search ---

test('two who search meet at once; the same side and id from found to the match', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  assert.equal((await env.search(a)).ok, true);
  assert.deepEqual(last(a, 'search'), { type: 'search', state: 'searching', elapsed: 0 });
  await env.pass(2);
  await env.search(b);
  const [fa, fb] = [last(a, 'found'), last(b, 'found')];
  assert.deepEqual(fa, { type: 'found', battle: fb.battle, level: 'valley_01', side: 1 - fb.side, me: fb.foe, foe: fb.me, looks: fb.looks }); // looks: tests/journey_looks.test.js
  assert.deepEqual(fa.foe, { name: 'Raven', rank: 1, sticker: 'anchor', camo: 'woodland', figure: { look: 1, ago: 604800 } }); // #484
  await env.ask(a, 'battle.ready', { battle: fa.battle });
  await env.pass(2);
  assert.equal(count(a, 'countdown'), 0, 'one is not enough');
  await env.ask(b, 'battle.ready', { battle: fa.battle });
  for (const c of [a, b]) assert.deepEqual(last(c, 'countdown'), { type: 'countdown', battle: fa.battle, ms: 3000 });
  await env.pass(2.9);
  assert.equal(count(a, 'full'), 0);
  await env.pass(0.2);
  for (const c of [a, b]) {
    const full = last(c, 'full');
    assert.deepEqual([full.match, full.side, last(c, 'welcome').side, full.t], [fa.battle, last(c, 'found').side, full.side, 0]);
    assert.deepEqual(last(c, 'welcome').players.map((p) => p.name).sort(), ['Marten', 'Raven']);
  }
});

test('the closest ranks first; any rank after 10 seconds', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), c = await env.join('Otter');
  await env.rank(b, 5500);
  await env.rank(c, 900);
  await env.search(a);
  await env.search(b);
  await env.pass(6);
  assert.equal(count(a, 'found') + count(b, 'found'), 0);
  await env.search(c); // rank 4: 3 from a (who waits 6 s), 3 from b
  assert.equal(last(c, 'found')?.foe.name ?? last(a, 'found')?.foe.name, 'Marten');
  await env.pass(ANY_RANK - 6);
  const d = await env.join('Puma');
  await env.search(d);
  assert.equal(last(b, 'found').foe.name, 'Puma', 'rank 7 and rank 1');
});

test('alone: the computer steps in between 15 and 25 seconds, not always at the same moment', async (t) => {
  const times = [];
  for (let seed = 1; seed <= 12; seed++) {
    const env = await setup(t, { seed });
    const a = await env.join('Marten');
    await env.search(a);
    while (!last(a, 'found')) { await env.pass(0.25); assert.ok(env.t < 26); }
    times.push(env.t);
  }
  assert.ok(Math.min(...times) >= 15 && Math.max(...times) <= 25.25, times.join(' '));
  assert.ok(Math.max(...times) - Math.min(...times) > 4, times.join(' '));
});

test('nothing tells the computer from a person: the same messages with the same fields, a free name, a human pace', async (t) => {
  const shape = (v) => (Array.isArray(v) ? ['list'] : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : v === null ? null : typeof v);
  const story = (c) => {
    const out = [];
    for (const m of c.got) {
      if (m.type === 'answer' || m.type === 'snap') continue;
      const s = m.type === 'full' ? { type: 'full', keys: Object.keys(m).sort() } : shape({ ...m, rewards: undefined });
      out.push([m.type, m.type === 'welcome' ? m.state : '', s]);
    }
    return out;
  };
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), solo = await env.join('Otter');
  const one = await env.fight(a, b);
  await env.win(one, last(a, 'found').side);
  const two = await env.solo(solo, 'any');
  await env.win(two, last(solo, 'found').side);
  assert.deepEqual(story(solo), story(a));
  const { foe } = last(solo, 'found');
  const avatar = last(solo, 'welcome').players[1 - last(solo, 'found').side];
  assert.deepEqual(avatar, { name: foe.name, avatar: avatarOf(foe.name) });
  for (const [c, m] of env.all) if (c === solo) assert.ok(!/bot|computer|stand.?in|\bai\b/i.test(JSON.stringify(m)), JSON.stringify(m).slice(0, 200));
  assert.equal((await env.ask(a, 'name.check', { name: foe.name })).error, 'taken', 'also after the battle: a free name would tell');
  // ready: after a while, as with a phone that loads: from half a second on, never the same
  const waits = [];
  for (let i = 0; i < 10; i++) {
    solo.got.length = 0;
    await env.search(solo);
    await env.pass(0.01);
    while (!last(solo, 'found')) await env.pass(0.25);
    const { battle } = last(solo, 'found');
    const t0 = env.t;
    await env.ask(solo, 'battle.ready', { battle });
    while (!last(solo, 'countdown')) await env.pass(0.05);
    waits.push(env.t - t0);
    await env.pass(3.1);
    await env.ask(solo, 'battle.giveUp', { battle });
  }
  assert.ok(Math.min(...waits) >= 0.5 && Math.max(...waits) < GRACE && Math.max(...waits) - Math.min(...waits) > 1, waits.join(' '));
  const random = mulberry32(3), times = Array.from({ length: 4000 }, () => botReady(random)).sort((x, y) => x - y);
  const at = (q) => times[Math.floor(q * times.length)];
  assert.ok(times[0] >= 0.5 && times.at(-1) < GRACE - 1, `${times[0]} ${times.at(-1)}`);
  assert.ok(at(0.1) < 1 && at(0.5) > 1.2 && at(0.5) < 4 && at(0.9) > 6, [0.1, 0.5, 0.9].map(at).join(' '));
  assert.deepEqual(env.games.map((g) => g.mode).slice(0, 2), ['online', 'auto-bot'], 'the server\'s own log knows');
});

test('Fight the AI by choice: at once, also while others search', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a, 'computer');
  assert.ok(last(a, 'found'));
  await env.search(b);
  assert.equal(count(b, 'found'), 0);
  await env.ask(a, 'battle.ready', { battle: last(a, 'found').battle });
  assert.equal(count(a, 'countdown'), 1, 'nothing to wait for');
  await env.pass(3.1);
  assert.equal(env.m.battles[0].vs, 'computer');
  assert.equal(env.games.length, 0);
});

// --- races ---

test('cancel while searching, and in the second in which an opponent is found: the other searches on with its time', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a);
  assert.equal((await env.ask(a, 'search.stop')).ok, true);
  assert.equal((await env.ask(a, 'search.stop')).ok, true, 'twice');
  await env.search(b);
  await env.pass(4);
  assert.equal(count(b, 'found'), 0);
  await env.search(a);
  assert.ok(last(a, 'found'));
  const { battle } = last(a, 'found');
  await env.ask(b, 'battle.ready', { battle });
  assert.equal((await env.ask(a, 'search.stop')).ok, true);
  assert.deepEqual(last(b, 'search'), { type: 'search', state: 'searching', elapsed: 4 });
  assert.deepEqual(size(env), { ...nothing, searches: 1 });
  assert.equal((await env.ask(b, 'battle.ready', { battle })).error, 'over');
  await env.pass(30);
  assert.equal(count(a, 'countdown') + count(a, 'full'), 0);
  assert.ok(count(b, 'found') === 2, 'b got another one');
});

test('both cancel while found: nobody is in a battle, nobody searches', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  for (const c of [a, b]) assert.equal((await env.ask(c, 'search.stop')).ok, true);
  assert.deepEqual(size(env), nothing);
  await env.pass(40);
  assert.equal(count(a, 'full') + count(b, 'full'), 0);
});

test('once the countdown runs the battle comes: cancel is refused', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle: last(a, 'found').battle });
  assert.equal((await env.ask(a, 'search.stop')).error, 'started');
  env.drop(b); // too late as well: it has a seat
  await env.pass(3.1);
  assert.equal(count(a, 'full'), 1);
  assert.equal((await env.join('Raven')).welcome.battle.id, last(a, 'found').battle);
});

test('somebody who drops after found: back in time it goes on, away at the end of the grace the other searches on', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  const { battle } = last(a, 'found');
  await env.ask(a, 'battle.ready', { battle });
  env.drop(b);
  await env.pass(5);
  const b2 = await env.join('Raven');
  assert.deepEqual([b2.welcome.battle, b2.got[1]], [null, last(b, 'found')], 'it hears of it again');
  await env.ask(b2, 'battle.ready', { battle });
  await env.pass(1);
  env.drop(b2);
  const b3 = await env.join('Raven', { match: battle, log: 's0', count: 0 });
  assert.ok(last(b3, 'countdown').ms < 2100, 'and how long it still takes');
  await env.pass(2.2);
  for (const c of [a, b3]) assert.equal(count(c, 'full'), 1);
  await env.win(battle, 0);

  await env.search(a); await env.search(b3);
  await env.ask(a, 'battle.ready', { battle: last(a, 'found').battle });
  env.drop(b3);
  a.got.length = 0;
  await env.pass(GRACE + 0.3);
  assert.equal(last(a, 'search').state, 'searching');
  assert.equal(count(a, 'countdown'), 0);
  assert.equal((await env.join('Raven')).got.some((m) => m.type === 'found'), false);
});

test('a slow player holds the other up for the grace at most', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  await env.ask(a, 'battle.ready', { battle: last(a, 'found').battle });
  await env.pass(GRACE - 0.3);
  assert.equal(count(a, 'countdown'), 0);
  await env.pass(0.6);
  assert.deepEqual([count(a, 'countdown'), count(b, 'countdown')], [1, 1]);
});

test('a searcher without a connection meets nobody; back in time it has its place, later it is forgotten', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a);
  await env.pass(3);
  env.drop(a);
  await env.search(b);
  await env.pass(2);
  assert.equal(count(b, 'found'), 0);
  await env.ask(b, 'search.stop');
  const a2 = await env.join('Marten');
  assert.equal(count(a2, 'search'), 0, 'it has to ask: this may be another device');
  await env.search(a2);
  assert.equal(last(a2, 'search').elapsed, 5);
  env.drop(a2);
  await env.pass(AWAY + 0.3);
  assert.deepEqual(size(env), nothing);
});

test('one player, two devices: the search is on the one that asked last, and never against itself', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), a2 = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a);
  await env.search(a2);
  assert.equal(last(a, 'search').state, 'stopped');
  await env.pass(5);
  assert.equal(count(a2, 'found'), 0);
  env.drop(a);
  await env.search(b);
  assert.deepEqual([count(a, 'found'), count(a2, 'found')], [0, 1]);
  const a3 = await env.join('Marten');
  assert.deepEqual(last(a3, 'found'), last(a2, 'found'), 'a reload or another device is never left behind');
  await env.search(a3);
  assert.deepEqual([last(a3, 'found'), last(a2, 'search')?.state], [last(a2, 'found'), 'stopped']);
  const { battle } = last(a3, 'found');
  for (const c of [a3, b]) await env.ask(c, 'battle.ready', { battle });
  await env.pass(3.1);
  assert.deepEqual([count(a2, 'full'), count(a3, 'full')], [0, 1]);
  // a battle runs: no second one
  const no = await env.search(a2);
  assert.deepEqual([no.error, no.battle.id, no.battle.foe.name], ['in-battle', battle, 'Raven']);
  assert.equal((await env.ask(a2, 'battle.back', { battle })).ok, true);
  assert.equal(last(a2, 'full').side, last(a3, 'full').side);
  await env.ask(a2, 'battle.back', { battle });
  await env.pass(0.1);
  assert.equal(count(a2, 'full'), 2, 'twice (a page that left while connected, #279): the room\'s full again');
  assert.equal(last(a2, 'welcome').state, 'playing');
  assert.equal(last(a2, 'full').side, last(a3, 'full').side, 'the same seat');
  await env.win(battle, 0);
  assert.deepEqual([count(a2, 'result'), count(a3, 'result')], [1, 1]);
});

// --- coming back ---

test('dropped for 90 seconds, and the app closed: the same side of the same battle, which went on', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  const { side } = last(a, 'full');
  await env.pass(1);
  env.drop(a);
  await env.pass(90);
  assert.ok(count(b, 'snap') > 1300, 'the other one played on');
  const back = await env.join('Marten', { match: battle, log: `s${side}`, count: 0 });
  assert.equal(back.welcome.battle.id, battle, 'and the page still knows');
  assert.deepEqual([last(back, 'welcome').state, last(back, 'full').side, last(back, 'full').match], ['playing', side, battle]);
  assert.ok(last(back, 'full').t > 90);
  env.drop(back);
  env.drop(b); // nobody is there: it goes on all the same, longer than RULES.abandonTime
  await env.pass(RULES.abandonTime + 5);
  const app = await env.join('Marten');
  assert.deepEqual(app.welcome.battle, { id: battle, level: 'valley_01', side, foe: last(a, 'found').foe, looks: last(a, 'found').looks, elapsed: app.welcome.battle.elapsed });
  assert.ok(app.welcome.battle.elapsed > 210);
  assert.equal(count(app, 'full'), 0, 'a new page is asked first');
  assert.equal((await env.ask(app, 'battle.back', { battle: 'another_one' })).error, 'over');
  assert.equal((await env.ask(app, 'battle.back', { battle })).ok, true);
  assert.equal(last(app, 'full').side, side);
  assert.ok(app.got.findIndex((m) => m.type === 'answer' && m.ok) < app.got.findIndex((m) => m.type === 'full'));
});

test('over while away: the result comes with every welcome until it was seen; in the hangar it comes at once', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  const { side } = last(a, 'full');
  env.drop(a);
  await env.win(battle, 1 - side);
  assert.equal(count(b, 'result'), 1);
  for (let i = 0; i < 2; i++) {
    const w = (await env.join('Marten')).welcome;
    assert.deepEqual([w.battle, w.results.length, w.results[0].id, w.results[0].outcome, w.results[0].foe.name], [null, 1, battle, 'loss', 'Raven']);
  }
  const a2 = await env.join('Marten', { match: battle, log: 's0', count: 0 });
  assert.equal(a2.got.length, 1, 'nothing of the old room');
  assert.equal((await env.ask(a2, 'battle.back', { battle })).error, 'over');
  await env.ask(a2, 'result.seen', { battle });
  assert.deepEqual((await env.join('Marten')).welcome.results, []);
  assert.equal((await env.join('Raven')).welcome.results.length, 1, 'each for itself');

  const next = await env.fight(a2, b);
  env.drop(a2);
  const hangar = await env.join('Marten');
  await env.win(next, side, 'damage');
  assert.deepEqual([last(hangar, 'result').id, last(hangar, 'result').reason], [next, 'time']);
});

// --- the end ---

test('the result: outcome, reason and the numbers of both sides; a page that loses its room gets an end', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const score = [0, 0, 0];
  for (const [result, outcome, reason] of [[(s) => ({ winner: s, reason: 'base' }), 'win', 'buildings'], [(s) => ({ winner: 1 - s, reason: 'damage' }), 'loss', 'time'],
    [() => ({ winner: null, reason: 'draw' }), 'draw', 'buildings'], [() => ({ winner: null, reason: 'damage' }), 'draw', 'time']]) {
    const battle = await env.fight(a, b);
    const { side } = last(a, 'full');
    const { match } = env.m.battles[0].lobby;
    Object.assign(match.stats[side], { damageDone: 1234.4, destroyed: 5, lost: 2, shots: 30, hits: 20 });
    Object.assign(match.structures.find((x) => x.kind === 'hq' && x.side === 1 - side), { hp: 0, ruin: true }); // the HQ is a building (#232)
    const { winner, reason: why } = result(side);
    await env.win(battle, winner, why);
    const r = last(a, 'result');
    assert.deepEqual(r, {
      type: 'result', id: battle, outcome, reason, ...(reason === 'time' && { why: 'damage' }), seconds: r.seconds,
      me: { damage: 1234, destroyed: 5, lost: 2, shots: 30, hits: 20, buildingsLost: [], hq: true },
      foe: { name: 'Raven', rank: 1, sticker: 'anchor', camo: 'woodland', figure: { look: 1, ago: 604800 }, damage: 0, destroyed: 0, lost: 0, shots: 0, hits: 0, buildingsLost: ['hq'], hq: true },
      score: { me: score[0] += outcome === 'win', foe: score[1] += outcome === 'loss', draws: score[2] += outcome === 'draw' }, // #354
    });
    assert.equal(last(b, 'result').outcome, { win: 'loss', loss: 'win', draw: 'draw' }[outcome]);
    assert.equal(last(a, 'welcome').state, 'ended');
    await env.say(a, { type: 'rematch' });
    await env.say(a, { type: 'play' });
    assert.deepEqual(size(env), nothing);
  }
  // on time, a side that never built an HQ loses to one that did (src/sim/result.js): why 'hq', so the page says that and not the damage
  const battle = await env.fight(a, b);
  const { side } = last(a, 'full');
  const { match } = env.m.battles[0].lobby;
  match.structures = match.structures.filter((x) => !(x.kind === 'hq' && x.side === side));
  await env.win(battle, 1 - side, 'damage');
  const r = last(a, 'result');
  assert.deepEqual([r.outcome, r.reason, r.why, r.me.hq, r.foe.hq], ['loss', 'time', 'hq', false, true]);
});

test('giving up, from the battle and from the hangar, against a person and against the computer: a defeat, the damage stays', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  let battle = await env.fight(a, b);
  env.m.battles[0].lobby.match.stats[last(a, 'full').side].damageDone = 400;
  await env.say(a, { type: 'leave' });
  assert.deepEqual([last(a, 'result').outcome, last(a, 'result').reason, last(a, 'result').me.damage, last(a, 'welcome').state], ['loss', 'left', 400, 'ended']);
  assert.deepEqual([last(b, 'result').outcome, last(b, 'result').reason], ['win', 'left']);
  battle = await env.fight(a, b);
  env.drop(a);
  const hangar = await env.join('Marten');
  assert.equal((await env.ask(hangar, 'battle.giveUp', { battle })).ok, true);
  assert.deepEqual([last(hangar, 'result').id, last(hangar, 'result').outcome, last(b, 'result').id], [battle, 'loss', battle]);
  assert.equal((await env.ask(hangar, 'battle.giveUp', { battle })).error, 'over');
  for (const vs of ['computer', 'any']) {
    battle = await env.solo(hangar, vs);
    await env.ask(hangar, 'battle.giveUp', { battle });
    assert.deepEqual([last(hangar, 'result').id, last(hangar, 'result').outcome, last(hangar, 'result').reason], [battle, 'loss', 'left'], vs);
  }
  assert.deepEqual(size(env), nothing);
});

test('the rewards of #270 are in the same step as the result, once, and the player hears of both', async (t) => {
  const seen = [];
  const env = await setup(t, { reward: (p, r, how) => { seen.push([p.name, r.outcome, how.vs]); p.parts += 7; return { parts: 7 }; } });
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.win(await env.fight(a, b), last(a, 'found').side);
  assert.deepEqual(seen.sort(), [['Marten', 'win', 'person'], ['Raven', 'loss', 'person']]);
  assert.deepEqual([last(a, 'result').rewards, last(a, 'player').player.parts], [{ parts: 7, ranks: [] }, 7]);
  await env.win(await env.solo(a), 0);
  await env.win(await env.solo(a, 'any'), 0);
  assert.deepEqual(seen.slice(2).map((s) => s[2]), ['computer', 'stand-in']);
});

test('a store that fails: the result is stored and sent later, once', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  await env.players.db.query('ALTER TABLE results RENAME TO away');
  await env.win(battle, 0);
  await env.pass(3);
  assert.equal(count(a, 'result'), 0);
  assert.ok(env.logs.some((l) => l.includes('NOT STORED')) && !env.logs.join().includes('secret_token'));
  await env.players.db.query('ALTER TABLE away RENAME TO results');
  await env.pass(1.5);
  for (const c of [a, b]) assert.equal(count(c, 'result'), 1);
  assert.deepEqual(size(env), nothing);
});

test('a store that fails while an opponent is looked for: the ask is still ours, and the search goes on when it works again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  await env.players.db.query('ALTER TABLE computers RENAME TO away');
  await env.search(a, 'computer'); // say() must not throw: server/main.js would then hand the message to today's lobby
  assert.equal(count(a, 'found'), 0);
  assert.ok(env.logs.length > 0);
  await env.players.db.query('ALTER TABLE away RENAME TO computers');
  await env.pass(1.3);
  assert.equal(count(a, 'found'), 1);
});

test('a battle that breaks ends without a defeat, and the others go on', async (t) => {
  const env = await setup(t);
  const [a, b, c, d] = await env.joinAll(NAMES);
  await env.fight(a, b);
  const other = await env.fight(c, d);
  env.m.battles[0].lobby.match.tanks = null;
  await env.pass(0.5);
  assert.deepEqual([last(a, 'result').outcome, last(a, 'result').reason, last(b, 'result').outcome], ['draw', 'server', 'draw']);
  assert.deepEqual(env.m.battles.map((x) => x.id), [other]);
  assert.equal(count(c, 'result'), 0);
});

test('the server goes down: no defeat, the damage so far counts, the results are stored; who searches is told', async (t) => {
  const env = await setup(t);
  const [a, b, c, d, e, f] = await env.joinAll(NAMES);
  const battle = await env.fight(a, b);
  env.m.battles[0].lobby.match.stats[last(a, 'full').side].damageDone = 250;
  const away = await env.solo(c);
  env.drop(c);
  await env.search(d); await env.search(e); // found
  await env.search(f);
  env.m.stop();
  env.m.stop();
  await env.journey.settled();
  const r = last(a, 'result');
  assert.deepEqual([r.id, r.outcome, r.reason, r.me.damage, last(b, 'result').outcome], [battle, 'draw', 'server', 250, 'draw']);
  for (const k of [d, e, f]) assert.equal(last(k, 'search').state, 'stopped');
  assert.equal((await env.search(a)).error, 'restarting');
  assert.deepEqual(size(env), nothing);
  assert.deepEqual((await env.join('Otter')).welcome.results.map((x) => [x.id, x.reason]), [[away, 'server']]);
});

// --- the seconds after the end (#355) ---

const { seconds: AFTER } = AFTERMATH;
/** The snapshots connection `c` got since message number `from`. */
const snapsOf = (c, from = 0) => c.got.slice(from).filter((m) => m.type === 'snap');
/** How often an HQ of `side` was told to go up since message number `from`. */
const fallsOf = (c, side, from = 0) => snapsOf(c, from).flatMap((s) => s.events).filter((e) => e.type === 'destroyed' && e.kind === 'hq' && e.side === side).length;

test('after the end who is in the battle keeps getting it for 8 seconds, against anybody; the result, the log and the reward are those of the decision, once', async (t) => {
  const rewards = [];
  const env = await setup(t, { reward: (p, r) => { rewards.push([p.name, r.outcome]); return null; } });
  const [a, b] = await env.joinAll(NAMES);
  for (const vs of ['person', 'computer', 'any']) {
    const battle = vs === 'person' ? await env.fight(a, b) : await env.solo(a, vs), { side } = last(a, 'full'), here = vs === 'person' ? [a, b] : [a];
    await env.win(battle, side, 'damage');
    const told = JSON.stringify([env.games, rewards, here.map((c) => c.got.filter((m) => m.type === 'result'))]), from = here.map((c) => c.got.length), { t: end } = last(a, 'snap');
    assert.deepEqual([env.m.lingering, env.m.state, size(env)], [1, 'playing', nothing], 'over for everything that counts, and the loop goes on for it');
    await env.pass(AFTER + 1);
    here.forEach((c, i) => {
      const snaps = snapsOf(c, from[i]);
      assert.deepEqual([...new Set(c.got.slice(from[i]).map((m) => m.type))].filter((type) => type !== 'rematch'), ['snap'], vs); // a stand-in may ask for one by then
      assert.ok(Math.abs(snaps.length - AFTER * SNAPS) <= 1, `${snaps.length} snapshots`);
      assert.ok(Math.abs(snaps.at(-1).t - end - AFTER) < 0.04, `until ${snaps.at(-1).t - end} s after it`);
      assert.equal(fallsOf(c, 1 - side, from[i]), 1, 'the HQ of who lost goes up');
      assert.deepEqual([last(c, 'result').id, last(c, 'result').me.buildingsLost, last(c, 'result').foe.buildingsLost], [battle, [], []], 'and that is in no figure');
    });
    assert.equal(JSON.stringify([env.games, rewards, here.map((c) => c.got.filter((m) => m.type === 'result'))]), told, vs);
    assert.deepEqual([env.m.lingering, env.m.state, size(env)], [0, 'idle', nothing], 'nothing is left of it');
  }
  const { results } = (await env.join('Marten')).welcome;
  assert.deepEqual(results.map((r) => ({ type: 'result', ...r })), a.got.filter((m) => m.type === 'result'), 'stored as told');
  assert.deepEqual(env.logs, []);
});

test('somebody who leaves: the other one gets those seconds, the leaver nothing; who gives up against the computer leaves nothing behind', async (t) => {
  const env = await setup(t);
  const [a, b] = await env.joinAll(NAMES);
  for (const how of ['leave', 'giveUp']) {
    const battle = await env.fight(a, b), { side } = last(a, 'full');
    if (how === 'leave') await env.say(a, { type: 'leave' }); else await env.ask(a, 'battle.giveUp', { battle });
    const from = [a, b].map((c) => c.got.length);
    await env.pass(AFTER + 1);
    assert.deepEqual(a.got.slice(from[0]), [], how);
    assert.ok(snapsOf(b, from[1]).length >= AFTER * 15 - 1, how);
    assert.equal(fallsOf(b, side, from[1]), 1);
    assert.deepEqual([count(b, 'result'), last(b, 'result').reason, env.m.lingering], [how === 'leave' ? 1 : 2, 'left', 0]);
  }
  await env.ask(a, 'battle.giveUp', { battle: await env.solo(a) });
  assert.deepEqual([env.m.lingering, env.m.state], [0, 'idle']);
  assert.equal(env.games.length, 3);
});

test('who goes on gets nothing more of the old battle, on none of its devices, and the new one alone; the other one still watches', async (t) => {
  const env = await setup(t);
  const [a, b, c] = await env.joinAll(NAMES);
  for (const next of ['computer', 'person']) {
    const battle = await env.fight(a, b), a2 = await env.join('Marten');
    await env.ask(a2, 'battle.back', { battle });
    await env.pass(30);
    await env.win(battle, 0);
    await env.pass(0.5);
    const mine = [a, a2].map((k) => k.got.length), from = b.got.length;
    if (next === 'computer') await env.search(a, 'computer'); else { await env.search(a); await env.search(c); }
    for (const k of [a, c]) await env.ask(k, 'battle.ready', { battle: last(a, 'found').battle });
    await env.pass(AFTER - 1);
    const fresh = a.got.slice(mine[0]).filter((m) => 't' in m);
    assert.equal(fresh[0].type, 'full');
    assert.ok(fresh.length > 40 && fresh.every((m) => m.t < AFTER), 'the time of the new battle only');
    assert.deepEqual(a2.got.slice(mine[1]).filter((m) => 't' in m), [], next);
    assert.ok(snapsOf(b, from).length > 100 && snapsOf(b, from).every((m) => m.t > 30), 'the old one to its end');
    await env.ask(a, 'battle.giveUp', { battle: last(a, 'found').battle });
    await env.pass(AFTER + 1);
    env.drop(a2);
  }
  assert.deepEqual([env.m.lingering, size(env)], [0, nothing]);
});

test('a page that closes or comes back in those seconds: the hub and the result as after any battle; when nobody watches any more the old battle is gone at once', async (t) => {
  const env = await setup(t);
  const [a, b] = await env.joinAll(NAMES);
  const battle = await env.fight(a, b), { side } = last(a, 'full');
  await env.win(battle, side);
  await env.pass(1);
  env.drop(a);
  const a2 = await env.join('Marten', { match: battle, log: 'all', count: 0 });
  assert.deepEqual([a2.got.length, a2.welcome.state, a2.welcome.battle, a2.welcome.results.map((r) => r.id)], [1, 'hub', null, [battle]]);
  assert.equal((await env.ask(a2, 'battle.back', { battle })).error, 'over');
  const from = b.got.length;
  await env.pass(1);
  assert.deepEqual([count(a2, 'snap'), snapsOf(b, from).length, env.m.lingering], [0, SNAPS, 1]);
  env.drop(b);
  assert.deepEqual([env.m.lingering, env.m.state], [0, 'idle']);
  const next = await env.solo(a2);
  env.drop(a2);
  await env.win(next, 0); // nobody is there: decided all the same, and nobody to play on for
  assert.deepEqual([env.m.lingering, env.m.state, size(env)], [0, 'idle', nothing]);
});

test('a battle that breaks in those seconds is let go, told once: its result stands and the others go on; one that breaks as it is decided has none of them', async (t) => {
  const env = await setup(t);
  const [a, b, c, d] = await env.joinAll(NAMES);
  let battle = await env.fight(a, b);
  const { side } = last(a, 'full'), other = await env.fight(c, d), { match } = env.m.battles[0].lobby;
  await env.win(battle, side);
  match.tanks = null;
  await env.pass(1);
  assert.deepEqual([env.logs.length, env.m.lingering, env.m.battles.map((x) => x.id)], [1, 0, [other]]);
  assert.ok(env.logs[0].includes(battle), env.logs[0]);
  for (const [k, outcome] of [[a, 'win'], [b, 'loss']]) assert.deepEqual([count(k, 'result'), last(k, 'result').outcome], [1, outcome]);
  const got = count(c, 'snap');
  await env.pass(1);
  assert.equal(count(c, 'snap'), got + SNAPS);

  battle = await env.fight(a, b);
  a.got.push = (m) => { if (m.type !== 'welcome') return Array.prototype.push.call(a.got, m); delete a.got.push; throw new Error('this one'); }; // its 'ended'
  await env.win(battle, side);
  assert.deepEqual([last(a, 'result').id, last(a, 'result').reason, env.m.lingering], [battle, 'server', 0]);
});

test('the server goes down in those seconds: nothing to store any more, and it does not wait for them', async (t) => {
  const env = await setup(t);
  const [a, b] = await env.joinAll(NAMES);
  const battle = await env.fight(a, b);
  await env.win(battle, last(a, 'full').side);
  await env.pass(1);
  const from = [a, b].map((c) => c.got.length);
  env.m.stop();
  assert.deepEqual([env.m.busy, env.m.lingering, env.m.state], [false, 0, 'idle']);
  env.m.step();
  assert.deepEqual([a, b].map((c) => c.got.length), from);
  assert.deepEqual((await env.join('Raven')).welcome.results.map((r) => [r.id, r.outcome]), [[battle, 'loss']]);
});

test('those seconds go by the rules of their battle, and the battles that run keep theirs', async (t) => {
  t.after(() => setRules(RULES, DEFAULTS, {}));
  const diffs = { 'x.1': {}, 'x.2': { light: { speedFactor: RULES.light.speedFactor * 1.5 } } };
  let version, inUse = null;
  const rules = { current: () => ({ version, diff: diffs[version] }), use(v) { if (v.version !== inUse) { setRules(RULES, DEFAULTS, v.diff); inUse = v.version; } } };
  /** Battles against the computer, one after the other begun on `versions`, the first (with `decide`) decided 40 s in, its units on their way: where everything is 47 s into each. */
  const play = async (versions, decide = true) => {
    const env = await setup(t, { rules, random: () => 0.1 }), list = [], out = [];
    for (const [i, v] of versions.entries()) {
      version = v;
      await env.solo(await env.join(NAMES[i]));
      list.push(env.m.battles.at(-1).lobby.match);
    }
    let both = 0;
    for (let i = 0; i < 50 / SIM_DT; i++) {
      env.t += SIM_DT;
      env.m.step();
      const [m] = list, own = m.tanks.filter((k) => k.side === 0);
      if (decide && !m.result && m.time >= 40) {
        rules.use({ version: versions[0], diff: diffs[versions[0]] });
        assert.ok(orderMove(m, 0, own.map((k) => k.id), own[0].x + 100, own[0].z).ok);
        m.result = { winner: 0, reason: 'damage' };
      }
      if (env.m.lingering && env.m.battles.length) both++;
      list.forEach((k, j) => { if (k.time >= 47) out[j] ??= JSON.stringify([k.time, k.tanks.map((x) => [x.id, x.kind, x.x, x.z, x.hp, x.heading])]); });
    }
    return { out, both };
  };
  const [over, runs] = [(await play(['x.2'])).out[0], (await play(['x.1'], false)).out[0]];
  assert.notEqual((await play(['x.1'])).out[0], over, 'the version shows');
  const { out, both } = await play(['x.2', 'x.1']);
  assert.ok(both > 200, `${both} steps with one of each`);
  assert.deepEqual(out, [over, runs]);
});

// --- the cap ---

test('no cap unless one is given (#367): every player gets a battle at once and nobody stands in line', async (t) => {
  const env = await setup(t, { cap: undefined, others: () => 1 });
  const all = await env.joinAll(NAMES);
  for (const c of all) await env.search(c, 'computer');
  await env.pass(0.3);
  assert.equal(env.m.battles.length, NAMES.length);
  for (const c of all) { assert.equal(count(c, 'found'), 1, c.name); assert.ok(!c.got.some((m) => m.state === 'busy'), c.name); }
  assert.equal(env.m.load().cap, null, 'JSON has no Infinity');
});

test('all battlefields are busy: a line, first in first out, today\'s lobby counts too', async (t) => {
  let others = 1;
  const env = await setup(t, { cap: 2, others: () => others });
  const [a, b, c, d, e] = await env.joinAll(NAMES);
  const battle = await env.solo(a);
  await env.search(b, 'computer');
  assert.deepEqual(last(b, 'search'), { type: 'search', state: 'busy', elapsed: 0, place: 1 });
  await env.pass(1);
  await env.search(c); await env.search(d);
  assert.deepEqual([last(c, 'search').place, last(d, 'search').place], [2, 3]);
  await env.pass(30);
  assert.equal(count(b, 'found') + count(c, 'found'), 0);
  assert.equal(count(c, 'search'), 2, 'no word without news');
  await env.win(battle, 0);
  await env.pass(0.3);
  assert.equal(count(b, 'found'), 1);
  assert.deepEqual([last(c, 'search').place, last(d, 'search').place], [1, 2]);
  await env.ask(c, 'search.stop');
  await env.pass(0.3);
  assert.equal(last(d, 'search').place, 1);
  await env.search(e);
  others = 0;
  await env.pass(0.3);
  assert.deepEqual([last(d, 'found').foe.name, last(e, 'found').foe.name], ['Puma', 'Stoat'].map((n) => ({ Puma: e.name, Stoat: d.name })[n]));
  assert.equal(env.m.battles.length, 2);
});

// --- the rules ---

test('each room on the rules it started with: two versions side by side give what each gives alone', async (t) => {
  t.after(() => setRules(RULES, DEFAULTS, {}));
  const diffs = { 'x.1': {}, 'x.2': { light: { hp: RULES.light.hp + 20 }, income: RULES.income * 2 } };
  let version, inUse = null, swaps = 0;
  const rules = {
    current: () => ({ version, diff: diffs[version] }),
    use(v) { if (v.version !== inUse) { setRules(RULES, DEFAULTS, v.diff); inUse = v.version; swaps++; } },
  };
  /** What each battle looks like after 90 s, one after the other begun on `versions`. */
  const play = async (versions) => {
    const env = await setup(t, { rules, random: () => 0.1 }); // the player always on the same side
    const rooms = [];
    for (const [i, v] of versions.entries()) {
      version = v;
      const c = await env.join(NAMES[i]);
      await env.solo(c);
      for (const type of ['full', 'welcome']) assert.equal(last(c, type).rules.version, v);
      rooms.push(env.m.battles.at(-1));
    }
    version = 'x.1'; // published while they play: nothing changes for them
    const out = new Map();
    while (out.size < rooms.length) {
      env.t += SIM_DT;
      env.m.step();
      for (const b of rooms) { const m = b.lobby.match; if (!out.has(b) && m.time >= 90) out.set(b, JSON.stringify([m.time, m.money, m.stats, m.tanks.map((k) => [k.id, k.kind, k.x, k.z, k.hp, k.heading])])); }
    }
    return rooms.map((b) => out.get(b));
  };
  const alone = [...await play(['x.1']), ...await play(['x.2'])];
  assert.notEqual(alone[0], alone[1]);
  assert.ok(JSON.parse(alone[0])[2][1].spent > 0, 'the computer did something');
  swaps = 0;
  assert.deepEqual(await play(['x.1', 'x.2']), alone);
  assert.ok(swaps > 4000, `${swaps} swaps`);
});

test('a battle nobody of its own has been connected to for 2 minutes gives up its place, but only to somebody in line: the longest empty first, a defeat for who walked away', async (t) => {
  const lines = [], env = await setup(t, { cap: 2, gameLog: (g) => lines.push(g) });
  const [a, b, c, d, e] = await env.joinAll(NAMES);
  // The 10-minute tempo of #297 lets the computer finish an idle HQ inside this test's minutes: give the HQs health that outlasts them.
  const hqHp = RULES.structure.hq.hp;
  RULES.structure.hq.hp = 1e7;
  t.after(() => { RULES.structure.hq.hp = hqHp; });
  const pvp = await env.fight(a, b), solo = await env.solo(c);
  env.drop(a); env.drop(b);
  await env.pass(ABANDONED + 5);
  assert.equal(env.m.battles.length, 2, 'nobody waits: the seats stay free until the battle ends');
  await env.search(d, 'computer');
  await env.pass(0.5);
  assert.ok(last(d, 'found'), 'a place for the one in line');
  assert.deepEqual(env.m.battles.map((x) => x.id).sort(), [solo, last(d, 'found').battle].sort());
  for (const name of ['Marten', 'Raven']) {
    const [r] = (await env.join(name)).welcome.results;
    assert.deepEqual([r.id, r.outcome, r.reason], [pvp, 'loss', 'left'], name);
  }
  assert.deepEqual(lines.map((g) => [g.battle, g.reason, g.winner]), [[pvp, 'abandoned', null]], 'in the game log too (#461)');
  await env.search(e, 'computer');
  await env.pass(ABANDONED + 5);
  assert.equal(last(e, 'search').state, 'busy', 'somebody is still in it: it stays');
  assert.equal(count(e, 'found'), 0);
  env.drop(c);
  await env.pass(ABANDONED - 5);
  assert.equal(count(e, 'found'), 0, 'not before 2 minutes');
  await env.pass(10);
  assert.equal(count(e, 'found'), 1);
  const [r] = (await env.join('Otter')).welcome.results;
  assert.deepEqual([r.id, r.outcome, r.reason], [solo, 'loss', 'left']);
});

test('the longest empty battle goes first, and one comes back in time: its battle stays', async (t) => {
  const env = await setup(t, { cap: 3 });
  const [a, b, c, d] = await env.joinAll(NAMES);
  const first = await env.solo(a);
  const second = await env.solo(b);
  const third = await env.solo(c);
  env.drop(b);
  await env.pass(10);
  env.drop(a);
  await env.pass(ABANDONED + 1);
  const a2 = await env.join('Marten', { match: first, log: 's0', count: 0 });
  await env.ask(a2, 'battle.back', { battle: first });
  await env.search(d, 'computer');
  await env.pass(0.5);
  assert.ok(last(d, 'found'));
  assert.deepEqual(env.m.battles.map((x) => x.id).sort(), [first, third, last(d, 'found').battle].sort(), 'the empty one went, not the one somebody came back to');
  assert.ok(!env.m.battles.some((x) => x.id === second));
});

test('a reload in found or in the countdown gets found again after its welcome, and the time that is left', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  const found = last(a, 'found');
  env.drop(a);
  const a2 = await env.join('Marten');
  assert.deepEqual(a2.got.map((m) => m.type), ['welcome', 'found']);
  assert.deepEqual(last(a2, 'found'), found);
  for (const c of [a2, b]) await env.ask(c, 'battle.ready', { battle: found.battle });
  await env.pass(1);
  env.drop(a2);
  const a3 = await env.join('Marten');
  assert.deepEqual(a3.got.map((m) => m.type), ['welcome', 'found', 'countdown']);
  const { ms } = last(a3, 'countdown');
  assert.ok(ms > COUNTDOWN_MS - 1100 && ms < COUNTDOWN_MS - 900, `${ms}`);
});

test('a welcome holds the 10 newest results that were not seen; the older ones count as seen', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  const ids = [];
  for (let i = 0; i < MAX_RESULTS + 3; i++) { const battle = await env.solo(a); await env.win(battle, 1 - last(a, 'full').side); ids.push(battle); }
  const w = (await env.join('Marten')).welcome;
  assert.deepEqual(w.results.map((r) => r.id), ids.slice(-MAX_RESULTS));
  assert.deepEqual((await env.join('Marten')).welcome.results.map((r) => r.id), ids.slice(-MAX_RESULTS));
  await env.ask(a, 'result.seen', { battle: ids.at(-1) });
  assert.equal((await env.join('Marten')).welcome.results.length, MAX_RESULTS - 1, 'the older ones do not come back');
});

test('the result goes to every device of the player that is online', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  const other = await env.join('Marten'), gone = await env.join('Marten');
  env.drop(gone);
  gone.got.length = 0;
  await env.win(battle, last(a, 'full').side);
  assert.deepEqual([count(a, 'result'), count(other, 'result'), count(gone, 'result'), count(b, 'result')], [1, 1, 0, 1]);
  assert.equal(last(other, 'result').id, battle);
});

test('step times by the number of battles: kept in a ring of a fixed size, and only figures', async (t) => {
  const load = createLoad(5, 60);
  for (const [n, ms] of [[1, 1], [1, 3], [2, 4], [1, 2], [2, 6], [2, 8], [3, 9]]) load.add(n, ms, 10); // the first two fall out
  assert.deepEqual(load.report(70), [
    { battles: 1, steps: 1, meanMs: 2, p99Ms: 2, maxMs: 2 },
    { battles: 2, steps: 3, meanMs: 6, p99Ms: 8, maxMs: 8 },
    { battles: 3, steps: 1, meanMs: 9, p99Ms: 9, maxMs: 9 },
  ]);
  load.add(1, 5, 69);
  assert.deepEqual(load.report(71), [{ battles: 1, steps: 1, meanMs: 5, p99Ms: 5, maxMs: 5 }], 'only the last minutes');
  assert.deepEqual(load.report(200), []);
  let clock = 0;
  const env = await setup(t, { clock: () => (clock += 0.5) });
  assert.deepEqual(env.m.load(), { cap: 20, rooms: 0, windowSeconds: 300, byBattles: [] });
  const [a, b, c] = await env.joinAll(NAMES);
  await env.fight(a, b);
  await env.solo(c);
  await env.pass(1);
  const figures = env.m.load();
  assert.equal(figures.rooms, 2);
  assert.deepEqual(figures.byBattles.map((x) => [x.battles, x.meanMs, x.maxMs]), [[1, 0.5, 0.5], [2, 0.5, 0.5]]);
  assert.ok(figures.byBattles[1].steps >= 29);
  await env.win(last(a, 'full').match, 0);
  await env.pass(301 + AFTERMATH.seconds); // it plays on for those first (#355)
  assert.deepEqual(env.m.load().byBattles.map((x) => x.battles), [1], 'the steps of more than 5 minutes ago are gone');
});

test('two devices on one seat when the battle starts: both in the room on the same side; one drops, the seat is still there', async (t) => {
  const env = await setup(t, { cap: 1 });
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.search(a); await env.search(b);
  const a2 = await env.join('Marten');
  const { battle, side } = last(a, 'found');
  assert.equal(last(a2, 'found').battle, battle);
  for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle });
  await env.pass(COUNTDOWN_MS / 1000 + 0.1);
  assert.deepEqual([last(a, 'full')?.side, last(a2, 'full')?.side, last(b, 'full')?.side], [side, side, 1 - side]);
  env.drop(a);
  await env.pass(ABANDONED + 5);
  const c = await env.join('Otter');
  await env.search(c, 'computer');
  await env.pass(0.5);
  assert.equal(last(c, 'search').state, 'busy', 'a2 is still there: the battle keeps its place');
  assert.equal(env.m.battles[0].id, battle);
});

test('away means no connection at all: a player in the hangar keeps the battle; places only as the line needs them', async (t) => {
  const env = await setup(t, { cap: 2 });
  const [a, b, c, d, e, f] = await env.joinAll(NAMES);
  const pvp = await env.fight(a, b), solo = await env.solo(c);
  env.drop(a); env.drop(b);
  const hangar = await env.join('Marten'); // in the hangar, not in the battle
  await env.pass(10);
  env.drop(c);
  await env.pass(ABANDONED + 5);
  await env.search(d);
  await env.pass(5);
  assert.equal(env.m.battles.length, 2, 'one alone, still in its wait for the computer: no place needed yet');
  await env.search(e);
  await env.pass(0.5);
  assert.equal(last(d, 'found').foe.name, 'Wren', 'the two meet each other');
  assert.deepEqual(env.m.battles.map((x) => x.id).filter((id) => id === pvp || id === solo), [pvp], 'one place for the two; Marten is in the hangar, so the other went');
  env.drop(hangar);
  await env.search(f);
  await env.pass(ABANDONED - 1);
  assert.equal(count(f, 'found'), 0, 'away only from the moment the hangar closed');
  await env.pass(30);
  assert.equal(count(f, 'found'), 1);
  const [r] = (await env.join('Raven')).welcome.results;
  assert.deepEqual([r.id, r.outcome, r.reason], [pvp, 'loss', 'left']);
});

test('#279: a page that left its battle while connected (J08j in the hangar) and taps Back to battle gets the room\'s playing and full again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  const { side } = last(a, 'full');
  await env.pass(2);
  const [welcomes, fulls] = [count(a, 'welcome'), count(a, 'full')];
  assert.equal((await env.ask(a, 'battle.back', { battle })).ok, true); // the same connection, still in the room on the server
  await env.pass(0.1);
  assert.equal(count(a, 'welcome'), welcomes + 1);
  assert.equal(last(a, 'welcome').state, 'playing');
  assert.equal(count(a, 'full'), fulls + 1);
  assert.deepEqual([last(a, 'full').side, last(a, 'full').match], [side, battle]);
  await env.pass(1);
  assert.ok(last(a, 'snap'), 'and the battle goes on for it');
  await env.win(battle, side);
  assert.equal(count(a, 'result'), 1, 'one result: not seated twice');
});

// #302: the pick of Fight the AI reaches the bot of a computer battle; a stand-in stays normal.
test('Fight the AI: the difficulty picked reaches createBot and the game log; no pick is normal; a stand-in follows the rank of the player (#501)', async (t) => {
  const made = [];
  const env = await setup(t, { createBot: (side, o) => { made.push(o?.difficulty); return createBot(side, { seed: 1, ...o }); } });
  const run = async (c, args, vs = 'computer') => {
    await env.ask(c, 'search.start', { vs, ...args });
    if (vs === 'any') await env.pass(26);
    const { battle } = last(c, 'found');
    await env.ask(c, 'battle.ready', { battle });
    await env.pass(13);
    await env.win(battle, 0);
    return battle;
  };
  await run(await env.join('Marten'), { difficulty: 'hard' });
  await run(await env.join('Raven'), { difficulty: 'easy' });
  await run(await env.join('Otter'), {});
  await run(await env.join('Puma'), { difficulty: 'hard' }, 'any'); // a stand-in: whatever was asked, easy for a new player
  await run(await env.join('Wren'), { difficulty: 'bogus' });
  assert.deepEqual(made, ['hard', 'easy', 'normal', 'easy', 'normal']);
  assert.deepEqual([1, 3, 4, 9, 10, 15].map(standInDifficulty), ['easy', 'easy', 'normal', 'normal', 'hard', 'hard']);
  assert.deepEqual(env.games.map((g) => g.difficulty), ['hard', 'easy', 'normal', undefined, 'normal'], 'a computer battle notes it; a stand-in does not');
  assert.deepEqual(env.games.map((g) => g.mode), ['computer', 'computer', 'computer', 'auto-bot', 'computer']);
});
