// Rematch and the score between two players (#354, server/journey/manager.js and results.js): the score counted once and only for battles
// that were finished, the two yeses, everything that ends the offer, the stand-in that answers as a person does, and the migration that fills
// the score from the results that were there. With a clock of our own, as journey_battles.test.js.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { createProgress } from '../server/journey/progress.js';
import { MIGRATIONS } from '../server/db.js';
import { cable, testDb, testSchema } from './helpers/db.js';
import { AWAY, COUNTDOWN_MS, DIRECT_GRACE, REMATCH_KEEP, REMATCH_S, STAND_IN } from '../server/journey/manager.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { SIM_DT } from '../src/sim/drive.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel(), nav = buildNavGrid(level);
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const REWARD = (p) => { const before = { rp: p.rp, rank: p.rank, parts: p.parts }; p.rp += 25; p.parts += 124; return { rp: { result: 20, score: 5 }, parts: 124, damage: 0, before, after: { rp: p.rp, rank: p.rank, parts: p.parts }, ranks: [], units: [], stickers: [], camos: [] }; };

async function setup(t, { db = null, seed = 1, progress = null, ...more } = {}) {
  const base = mulberry32(seed);
  const env = { t: 0, roll: null, logs: [], players: createPlayers(db ?? await testDb(t)) };
  env.journey = createJourney({
    players: env.players, log: (l) => env.logs.push(l), now: () => env.t, random: () => env.roll ?? base(), ...(progress ? { progress } : { reward: REWARD }),
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20, ...more },
  });
  env.m = env.journey.battles;
  let id = 0;
  env.send = (c, what, args = {}) => { env.journey.take(c, JSON.stringify({ type: 'ask', id: ++id, do: what, ...args }), '1.2.3.4'); return id; };
  env.ask = async (c, what, args = {}) => { const n = env.send(c, what, args); await env.journey.settled(); return c.got.find((m) => m.type === 'answer' && m.id === n); };
  env.join = async (name, { front = true, keep = false } = {}) => {
    const c = { got: [], name };
    env.journey.take(c, JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, ranks: 15, token: tokenOf(name) }), '1.2.3.4');
    await env.journey.settled();
    if (!c.got[0].player) await env.ask(c, 'player.create', { name });
    if (front) await env.ask(c, 'app.front', { front: true }); // as every page of today does
    if (!keep) c.got.length = 0;
    c.id = await env.players.idOf(tokenOf(name));
    return c;
  };
  env.drop = (c) => env.journey.close(c);
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.win = async (battle, winner, reason = 'base') => { env.m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason }; env.m.step(); await env.journey.settled(); };
  /** From `found` to the running battle. */
  env.start = async (...cs) => {
    const { battle } = last(cs[0], 'found');
    for (const c of cs) await env.ask(c, 'battle.ready', { battle });
    for (let i = 0; i < 200 && !cs.every((c) => last(c, 'full')?.match === battle); i++) await env.pass(0.25);
    for (const c of cs) assert.equal(last(c, 'full')?.match, battle);
    return battle;
  };
  env.fight = async (a, b) => { await env.ask(a, 'search.start', { vs: 'any' }); await env.ask(b, 'search.start', { vs: 'any' }); return env.start(a, b); };
  env.solo = async (a, vs = 'computer', difficulty = undefined) => { await env.ask(a, 'search.start', { vs, ...(difficulty && { difficulty }) }); if (vs === 'any') await env.pass(26); return env.start(a); };
  /** `a` wins battle `battle`, `b` loses it (without `b`: the computer). */
  env.beat = async (battle, a, won = true) => { const { side } = last(a, 'full'); await env.win(battle, won ? side : 1 - side); };
  return env;
}
const last = (c, type) => c.got.findLast((m) => m.type === type);
const all = (c, type) => c.got.filter((m) => m.type === type);
const states = (c) => all(c, 'rematch').map((m) => m.state);
/** Two players whose battle has just ended: {env, a, b, battle}; `a` won. */
async function ended(t, opts) {
  const env = await setup(t, opts);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  await env.beat(battle, a);
  return { env, a, b, battle };
}
const inBattle = (env) => env.m.battles.length;
const searching = (env) => env.m.size.searches;

// --- the score ---

test('three wins and two defeats: one phone shows 3-2 and the other 2-3; a draw stands apart; nothing on a first battle', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const wins = [true, true, false, true, false];
  for (const [i, won] of wins.entries()) {
    const battle = await env.fight(a, b);
    if (i === 0) for (const c of [a, b]) assert.ok(!('score' in last(c, 'found')));
    await env.beat(battle, a, won);
  }
  assert.deepEqual(last(a, 'result').score, { me: 3, foe: 2, draws: 0 });
  assert.deepEqual(last(b, 'result').score, { me: 2, foe: 3, draws: 0 });
  const battle = await env.fight(a, b);
  assert.deepEqual([last(a, 'found').score, last(b, 'found').score], [{ me: 3, foe: 2, draws: 0 }, { me: 2, foe: 3, draws: 0 }]);
  await env.win(battle, null, 'draw');
  assert.deepEqual(last(a, 'result').score, { me: 3, foe: 2, draws: 1 });
  // the page that comes back gets the same numbers with its unseen result
  env.drop(a);
  const again = await env.join('Marten');
  assert.ok(again);
  assert.deepEqual((await env.players.db.query('SELECT won, lost, drawn FROM scores WHERE player = $1', [a.id]))[0], { won: 3, lost: 2, drawn: 1 });
});

test('a battle the server ended changes nothing; one that a player left counts, and offers no rematch', async (t) => {
  const { env, a, b } = await ended(t);
  const before = () => env.players.db.query('SELECT player, won, lost, drawn FROM scores ORDER BY player');
  const had = await before();
  let battle = await env.fight(a, b);
  env.m.battles[0].lobby.match.result = null;
  Object.defineProperty(env.m.battles[0].lobby, 'step', { value: () => { throw new Error('broken'); } });
  env.m.step();
  await env.journey.settled();
  assert.deepEqual([last(a, 'result').id, last(a, 'result').reason], [battle, 'server']);
  assert.deepEqual(await before(), had);
  assert.deepEqual(last(a, 'result').score, { me: 1, foe: 0, draws: 0 }, 'the card shows it as it is');
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over');
  battle = await env.fight(a, b);
  await env.ask(b, 'battle.giveUp', { battle });
  assert.deepEqual(last(a, 'result').score, { me: 2, foe: 0, draws: 0 });
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over');
});

test('a store that fails once: the battle is counted once, and the rematch still comes', async (t) => {
  const schema = await testSchema(t), wire = await cable(t, schema.url);
  const env = await setup(t, { db: schema.open({}) }); // for the store: a wire of its own
  const through = await setup(t, { db: (await import('../server/db.js')).openDb(wire.url) });
  t.after(() => through.players.db.close());
  const a = await through.join('Marten'), b = await through.join('Raven');
  const battle = await through.fight(a, b);
  await wire.cut();
  await through.beat(battle, a);
  assert.equal(last(a, 'result'), undefined);
  await wire.mend();
  await through.pass(3);
  assert.deepEqual([last(a, 'result').score, last(b, 'result').score], [{ me: 1, foe: 0, draws: 0 }, { me: 0, foe: 1, draws: 0 }]);
  assert.deepEqual(await env.players.db.query('SELECT won, lost, drawn FROM scores ORDER BY won'), [{ won: 0, lost: 1, drawn: 0 }, { won: 1, lost: 0, drawn: 0 }]);
  for (const c of [a, b]) await through.ask(c, 'rematch.want', { battle });
  assert.equal(through.m.battles.length, 1);
});

test('the migration fills the scores once from the results that are there, under the same rules', async (t) => {
  const schema = await testSchema(t);
  const old = schema.open({ migrations: MIGRATIONS.slice(0, 3) });
  await old.ready();
  const at = new Date();
  for (const id of ['p-a', 'p-b']) await old.query("INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed) VALUES ($1, $1, $1, 'done', '[]', 'x', 'y', $2, $2)", [id, at]);
  const row = (battle, player, vs, foe, outcome, reason = 'buildings') => old.query('INSERT INTO results (battle, player, at, vs, foe, result) VALUES ($1, $2, $3, $4, $5, $6)', [battle, player, at, vs, foe, JSON.stringify({ outcome, reason })]);
  for (const [n, x, y, reason] of [['1', 'win', 'loss'], ['2', 'win', 'loss', 'left'], ['3', 'loss', 'win'], ['4', 'draw', 'draw'], ['5', 'draw', 'draw', 'server'], ['6', 'loss', 'loss', 'left']]) {
    await row(n, 'p-a', 'person', 'p-b', x, reason);
    await row(n, 'p-b', 'person', 'p-a', y, reason);
  }
  await row('7', 'p-a', 'person', 'p-b', 'win'); // the other row is gone: who it was cannot be said
  await row('8', 'p-a', 'stand-in', 'Wren_9', 'win');
  await row('9', 'p-a', 'computer', 'wren_9', 'loss'); // the chosen computer: not the same score as the stand-in of that name
  await row('10', 'p-a', 'computer', 'Otter', 'draw', 'server');
  const scores = async (db) => db.query('SELECT player, foe, won, lost, drawn FROM scores ORDER BY player, foe');
  const want = [{ player: 'p-a', foe: 'computer:wren_9', won: 0, lost: 1, drawn: 0 }, { player: 'p-a', foe: 'p-b', won: 2, lost: 1, drawn: 1 }, { player: 'p-a', foe: 'wren_9', won: 1, lost: 0, drawn: 0 }, { player: 'p-b', foe: 'p-a', won: 1, lost: 2, drawn: 1 }];
  assert.deepEqual(await scores(schema.open()), want);
  assert.deepEqual(await scores(schema.open()), want, 'once');
});

// --- the rematch ---

test('both tap Rematch: a new battle between the same two at once, without a search, with the score and what the last one gave', async (t) => {
  const { env, a, b, battle } = await ended(t);
  const one = await env.ask(a, 'rematch.want', { battle });
  assert.deepEqual([one.ok, one.ms], [true, REMATCH_S * 1000]);
  assert.deepEqual([states(a), states(b)], [[], ['wants']]);
  assert.deepEqual(last(b, 'rematch'), { type: 'rematch', battle, state: 'wants' });
  await env.pass(5);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).ms, 15000, 'a double tap: the same yes, the same clock');
  assert.deepEqual(states(b), ['wants']);
  assert.equal((await env.ask(b, 'rematch.want', { battle })).ok, true);
  const [fa, fb] = [last(a, 'found'), last(b, 'found')];
  assert.notEqual(fa.battle, battle);
  assert.equal(fa.battle, fb.battle);
  assert.deepEqual([fa.foe.name, fb.foe.name, searching(env), inBattle(env)], ['Raven', 'Marten', 0, 1]);
  assert.deepEqual([fa.score, fb.score], [{ me: 1, foe: 0, draws: 0 }, { me: 0, foe: 1, draws: 0 }]);
  assert.deepEqual(fa.rematch, { battle, rp: 25, parts: 124 });
  await env.start(a, b);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over', 'late: it is on');
});

test('both yes in the same moment: one battle, and the offer is gone with it', async (t) => {
  const { env, a, b, battle } = await ended(t);
  env.send(a, 'rematch.want', { battle });
  env.send(b, 'rematch.want', { battle });
  env.send(a, 'rematch.want', { battle });
  await env.journey.settled();
  assert.deepEqual([all(a, 'found').length, all(b, 'found').length, inBattle(env)], [2, 2, 1]); // one before, one now
  assert.deepEqual(env.m.rematches, { offers: 0, open: 0, closed: 0 });
  await env.pass(REMATCH_S + 1); // an offer left behind would now say 'gone' or 'silent'
  for (const c of [a, b]) assert.ok(!states(c).some((x) => x !== 'wants'), c.name);
});

test('two who sit on their card: the offer goes after REMATCH_KEEP, both hear gone, and nothing is kept', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.pass(REMATCH_KEEP - 1);
  assert.deepEqual([states(a), states(b), env.m.rematches], [[], [], { offers: 1, open: 2, closed: 0 }]);
  await env.pass(2);
  assert.deepEqual([states(a), states(b), env.m.rematches], [['gone'], ['gone'], { offers: 0, open: 0, closed: 0 }]);
  const late = await env.ask(a, 'rematch.want', { battle });
  assert.deepEqual([late.error, late.state], ['over', undefined]);
});

test('what a rematch came to is kept one for each player, until a search, a new offer or REMATCH_KEEP', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle });
  await env.pass(REMATCH_S + 1);
  assert.deepEqual(env.m.rematches, { offers: 0, open: 0, closed: 2 });
  const over = async (c) => (await env.ask(c, 'rematch.want', { battle })).state;
  assert.deepEqual([await over(a), await over(b)], ['silent', 'off'], 'who asked, and who said nothing');
  assert.equal((await env.ask(a, 'rematch.want', { battle: 'another' })).state, undefined);
  await env.ask(a, 'search.start', { vs: 'any' });
  assert.deepEqual([env.m.rematches.closed, await over(a)], [1, undefined]);
  await env.ask(a, 'search.stop');
  await env.pass(REMATCH_KEEP);
  assert.equal(env.m.rematches.closed, 0);
  // many battles, never more than one for each
  for (let i = 0; i < 3; i++) {
    const next = await env.fight(a, b);
    await env.beat(next, a);
    await env.ask(a, 'rematch.leave', { battle: next });
    assert.deepEqual(env.m.rematches, { offers: 0, open: 0, closed: 2 });
  }
});

test('Continue on one device dims the card of the other; a player who was away reads nothing untrue', async (t) => {
  const { env, a, b, battle } = await ended(t);
  const a2 = await env.join('Marten');
  await env.ask(a, 'rematch.leave', { battle });
  assert.deepEqual([states(a), states(a2), states(b)], [[], ['off'], ['gone']]);
  const over = await env.ask(a2, 'rematch.want', { battle });
  assert.deepEqual([over.error, over.state], ['over', 'off']);

  // away for longer than AWAY after asking, the connection gone: told at the hello
  let next = await env.fight(a, b);
  await env.beat(next, a);
  await env.ask(b, 'rematch.want', { battle: next });
  env.drop(b);
  env.drop(a2);
  await env.pass(AWAY + 1);
  assert.equal(states(a).at(-1), 'gone');
  const b2 = await env.join('Raven', { keep: true });
  assert.deepEqual(all(b2, 'rematch'), [{ type: 'rematch', battle: next, state: 'off' }], 'once, not at the hello and again at app.front');

  // the app behind the lock screen, its connection alive: the push went to it
  next = await env.fight(a, b2);
  await env.beat(next, a);
  await env.ask(b2, 'rematch.want', { battle: next });
  await env.ask(b2, 'app.front', { front: false });
  await env.pass(AWAY + 1);
  assert.deepEqual([all(b2, 'rematch').at(-1).state, states(a).at(-1)], ['off', 'gone']);
  // a connection that had no player at its hello hears it when it comes to the front
  const had = all(b2, 'rematch').length;
  await env.ask(b2, 'app.front', { front: true });
  assert.equal(all(b2, 'rematch').length, had, 'it heard it already');
});

test('a second device whose card is open is done when the rematch starts on the first', async (t) => {
  const { env, a, b, battle } = await ended(t);
  const a2 = await env.join('Marten');
  await env.ask(a, 'rematch.want', { battle });
  await env.ask(b, 'rematch.want', { battle });
  assert.deepEqual([states(a2), states(a)], [['off'], []]);
});


test('one taps and the other goes to the hangar: a line, and no battle', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle });
  await env.ask(b, 'rematch.leave', { battle });
  assert.deepEqual([states(a), states(b)], [['gone'], ['wants']]); // the device it left on hears nothing
  assert.equal((await env.ask(b, 'rematch.want', { battle })).error, 'over');
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over');
  await env.pass(30);
  assert.deepEqual([inBattle(env), all(a, 'found').length, states(a)], [0, 1, ['gone']]);
});

test('a yes that crosses a no, and a no before any yes: the other one hears that they are in the hangar', async (t) => {
  const { env, a, b, battle } = await ended(t);
  env.send(b, 'rematch.leave', { battle });
  env.send(a, 'rematch.want', { battle });
  await env.journey.settled();
  assert.deepEqual([states(a), states(b), inBattle(env)], [['gone'], [], 0]);
});

test('no answer in 20 seconds: over, for both', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle });
  await env.pass(REMATCH_S - 0.5);
  assert.deepEqual(states(a), []);
  await env.pass(1);
  assert.deepEqual([states(a), states(b)], [['silent'], ['wants', 'silent']]);
  assert.equal((await env.ask(b, 'rematch.want', { battle })).error, 'over');
  assert.equal(inBattle(env), 0);
});

test('who searches, gets into another battle, closes the app or has it behind the lock screen is gone; an old app leaves with result.seen', async (t) => {
  for (const how of ['search', 'computer', 'seen', 'close', 'lock']) {
    const { env, a, b, battle } = await ended(t);
    await env.ask(a, 'rematch.want', { battle });
    if (how === 'search') await env.ask(b, 'search.start', { vs: 'any' });
    if (how === 'computer') await env.ask(b, 'search.start', { vs: 'computer' });
    if (how === 'seen') await env.ask(b, 'result.seen', { battle });
    if (how === 'close') env.drop(b);
    if (how === 'lock') { await env.ask(b, 'app.front', { front: false }); await env.ask(b, 'rematch.want', { battle }); }
    if (how === 'close') await env.pass(AWAY + 1);
    assert.equal(states(a).at(-1), 'gone', how);
    if (how !== 'close') assert.equal((await env.ask(b, 'rematch.want', { battle })).error, 'over', how);
    assert.equal(all(a, 'found').length, 1, how);
  }
});

test('a short break is not gone, and the one who comes back hears the question again', async (t) => {
  const { env, a, b, battle } = await ended(t);
  env.drop(b);
  await env.ask(a, 'rematch.want', { battle });
  await env.pass(AWAY - 3);
  const b2 = await env.join('Raven', { keep: true });
  assert.deepEqual(states(b2), ['wants']);
  await env.pass(5);
  assert.equal((await env.ask(b2, 'rematch.want', { battle })).ok, true);
  assert.equal(inBattle(env), 1);
});

test('a second device of the same player: its Continue does not take back the yes of the first, and the battle goes to the one that asked', async (t) => {
  const { env, a, b, battle } = await ended(t);
  const a2 = await env.join('Marten');
  await env.ask(a, 'rematch.want', { battle });
  await env.ask(a2, 'rematch.leave', { battle });
  await env.ask(a2, 'result.seen', { battle });
  assert.deepEqual(states(b), ['wants']);
  await env.ask(b, 'rematch.want', { battle });
  assert.deepEqual([all(a, 'found').length, all(a2, 'found').length, inBattle(env)], [2, 0, 1]);
});

test('a battle that does not start: neither searches on, both hear stopped, and it is no news about a friend', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle });
  await env.ask(b, 'rematch.want', { battle });
  const next = last(a, 'found').battle;
  await env.ask(a, 'battle.ready', { battle: next });
  await env.pass(DIRECT_GRACE + 1); // b never loads it
  assert.deepEqual([inBattle(env), searching(env)], [0, 0]);
  for (const c of [a, b]) assert.equal(last(c, 'search').state, 'stopped');
  for (const c of [a, b]) assert.equal(all(c, 'friend.news').length, 0);
});

test('the server goes down with a yes open: nothing starts, and nothing is stuck', async (t) => {
  const { env, a, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle });
  env.m.stop();
  await env.journey.settled();
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over');
  await env.pass(30);
  assert.equal(inBattle(env), 0);
});

// --- the computer ---

/** One player whose battle against the stand-in has just ended, the stand-in's choice forced by `plan` (STAND_IN). */
async function against(t, plan, vs = 'any') {
  const env = await setup(t);
  const a = await env.join('Marten');
  const battle = await env.solo(a, vs, vs === 'computer' ? 'hard' : undefined);
  env.roll = plan;
  await env.beat(battle, a);
  return { env, a, battle, foe: last(a, 'found').foe };
}

test('the stand-in: sometimes gone before you ask', async (t) => {
  const { env, a, battle } = await against(t, STAND_IN.leaves / 2);
  env.roll = null;
  await env.pass(STAND_IN.leavesAt[0] - 0.5);
  assert.deepEqual(states(a), []);
  await env.pass(STAND_IN.leavesAt[1]);
  assert.deepEqual(states(a), ['gone']);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).error, 'over');
});

test('the stand-in: sometimes asks first, and your yes starts it at once against the same person', async (t) => {
  const { env, a, battle, foe } = await against(t, STAND_IN.leaves + STAND_IN.asks / 2);
  env.roll = null;
  await env.pass(STAND_IN.asksAt[1] + 0.3);
  assert.deepEqual(states(a), ['wants']);
  assert.equal((await env.ask(a, 'rematch.want', { battle })).ok, true);
  const found = last(a, 'found');
  assert.notEqual(found.battle, battle);
  assert.deepEqual([found.foe.name, found.foe.rank >= foe.rank, found.foe.sticker], [foe.name, true, foe.sticker]);
  assert.deepEqual([found.score, found.rematch], [{ me: 1, foe: 0, draws: 0 }, { battle, rp: 25, parts: 124 }]);
  await env.start(a);
  assert.equal(env.m.battles[0].vs, 'stand-in');
});

test('the stand-in: asks and hears nothing: over after 20 seconds', async (t) => {
  const { env, a } = await against(t, STAND_IN.leaves + STAND_IN.asks / 2);
  env.roll = null;
  await env.pass(STAND_IN.asksAt[1] + REMATCH_S + 0.5);
  assert.deepEqual(states(a), ['wants', 'silent']);
});

test('the stand-in: asked, it mostly says yes after 1.5 to 6 seconds, and now and then no', async (t) => {
  const silent = 1 - STAND_IN.silent;
  for (const [roll, how] of [[0.05, 'yes'], [0.5, 'yes'], [STAND_IN.yes + 0.01, 'no'], [silent - 0.01, 'no'], [silent + 0.01, 'silent'], [0.99, 'silent']]) {
    const { env, a, battle } = await against(t, 0.8); // it waits
    env.roll = roll;
    await env.ask(a, 'rematch.want', { battle });
    env.roll = null;
    await env.pass(STAND_IN.answers[0] - 0.3);
    assert.deepEqual([all(a, 'found').length, states(a)], [1, []], `${roll}: not at once`);
    await env.pass(STAND_IN.answers[1]);
    assert.deepEqual([all(a, 'found').length, states(a)], how === 'yes' ? [2, []] : how === 'no' ? [1, ['gone']] : [1, []], `${roll}`);
    if (how !== 'silent') continue;
    await env.pass(REMATCH_S); // nothing from it: "No answer from ...", as from a person
    assert.deepEqual(states(a), ['silent'], `${roll}`);
  }
});

test('the stand-in is ready for a rematch about as fast as a page that has the battle loaded', async (t) => {
  for (const roll of [0.01, 0.99]) {
    const { env, a, battle } = await against(t, 0.8);
    env.roll = 0.5;
    await env.ask(a, 'rematch.want', { battle });
    await env.pass(STAND_IN.answers[1]);
    const next = env.m.battles[0];
    env.roll = roll;
    const bot = next.seats.find((s) => s.player === null);
    assert.ok(bot.readyAt - next.foundAt <= STAND_IN.ready[1] + 1e-9, `${bot.readyAt} ${next.foundAt}`);
    env.roll = null;
    await env.ask(a, 'battle.ready', { battle: next.id });
    await env.pass(0.5);
    assert.notEqual(next.stage, 'found', 'the countdown runs');
  }
});

test('the stand-in that waits goes in the end, as a person does', async (t) => {
  const { env, a } = await against(t, 0.8);
  env.roll = null;
  await env.pass(STAND_IN.waits[1] + 0.5);
  assert.deepEqual(states(a), ['gone']);
});

test('a stand-in never carries the score of the chosen computer of the same name, nor the other way round', async (t) => {
  for (const [first, then] of [['computer', 'any'], ['any', 'computer']]) {
    const env = await setup(t);
    const a = await env.join('Marten');
    /** A battle whose computer has the same name each time: the pick with the same dice and nobody known yet. */
    const meet = async (vs) => {
      await env.players.db.query('DELETE FROM computers');
      env.roll = 0.3;
      const battle = await env.solo(a, vs);
      env.roll = null;
      return battle;
    };
    await env.beat(await meet(first), a);
    const { name } = last(a, 'found').foe;
    const other = await meet(then);
    assert.equal(last(a, 'found').foe.name, name);
    assert.ok(!('score' in last(a, 'found')), `${first} then ${then}`);
    await env.beat(other, a);
    await meet(first);
    assert.deepEqual([last(a, 'found').foe.name, last(a, 'found').score], [name, { me: 1, foe: 0, draws: 0 }], `${first}: its own series goes on`);
  }
});

test('the computer you chose says yes within a second, never asks first, stays, and plays the same difficulty', async (t) => {
  const { env, a, battle, foe } = await against(t, null, 'computer');
  await env.pass(60);
  assert.deepEqual(states(a), []);
  await env.ask(a, 'rematch.want', { battle });
  await env.pass(1.1);
  const found = last(a, 'found');
  const { figure, ...rest } = found.foe, { figure: before, ...was } = foe; // #484: what it destroyed counts, and it comes out of a battle
  assert.ok(figure.look >= before.look && (figure.look === 1 || figure.ago < 120), JSON.stringify([before, figure]));
  assert.deepEqual([rest, found.rematch.computer, found.rematch.difficulty, found.score], [was, true, 'hard', { me: 1, foe: 0, draws: 0 }]);
  await env.start(a);
  assert.deepEqual([env.m.battles[0].vs, env.m.battles[0].difficulty], ['computer', 'hard']);
});

test('nothing tells the stand-in from a person in a rematch: the same messages with the same fields', async (t) => {
  const shape = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shape(x)])) : v === null ? null : typeof v);
  const story = (c, from) => c.got.slice(from).filter((m) => !['answer', 'snap', 'full', 'welcome', 'player', 'result'].includes(m.type)).map((m) => shape(m));
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), solo = await env.join('Otter');
  const one = await env.fight(a, b), two = await env.solo(solo, 'any');
  env.roll = 0.8; // the stand-in waits, and says yes
  await env.beat(one, a);
  await env.beat(two, solo);
  env.roll = null;
  const from = [a.got.length, solo.got.length];
  await env.ask(b, 'rematch.want', { battle: one }); // a is asked
  await env.ask(a, 'rematch.want', { battle: one });
  await env.ask(solo, 'rematch.want', { battle: two });
  env.roll = 0.5;
  await env.pass(COUNTDOWN_MS / 1000 + 4);
  env.roll = null;
  const [person, computer] = [story(a, from[0]), story(solo, from[1])];
  assert.deepEqual(computer, person.slice(1), 'all but the question the other one asked first');
  for (const m of solo.got) assert.ok(!/"(bot|computer)"|stand.?in/i.test(JSON.stringify(m)));
});

// #452: with the real rewards. Only who the other one is may differ.
test('the result of a win against a stand-in is that of a win against a person: the same fields with the same values', async (t) => {
  const env = await setup(t, { progress: createProgress() });
  const a = await env.join('Marten'), solo = await env.join('Otter');
  const same = ({ id, foe: { name, rank, sticker, camo, figure, ...foe }, ...m }) => {
    assert.ok([id, name, rank, sticker, camo, figure].every((v) => v !== undefined));
    assert.deepEqual(Object.keys(figure), ['look', 'ago']);
    return { ...m, foe };
  };
  for (const [i, [reason, damage, less]] of [['base', 1500, undefined], ['left', 0, 'left'], ['left', 1500, undefined]].entries()) {
    const got = [], b = await env.join(['Raven', 'Puma', 'Heron'][i]); // somebody new each time, as the stand-in is: the score starts at 1-0
    for (const [c, begin] of [[a, () => env.fight(a, b)], [solo, () => env.solo(solo, 'any')]]) {
      const battle = await begin(), { side } = last(c, 'full'), { match } = env.m.battles.find((x) => x.id === battle).lobby;
      match.time = 100;
      match.stats[side].damageDone = damage;
      await env.win(battle, side, reason);
      assert.equal(last(c, 'result').id, battle);
      got.push(same(last(c, 'result')));
    }
    assert.deepEqual(got[1], got[0], `${reason} ${damage}`);
    assert.deepEqual(Object.keys(got[1].rewards), Object.keys(got[0].rewards));
    assert.deepEqual([got[0].rewards.less, got[0].rewards.rp], [less, { result: less ? 10 : 50, score: damage / 100 }]);
  }
  const battle = await env.solo(solo, 'computer', 'hard');
  await env.beat(battle, solo);
  assert.equal(last(solo, 'result').rewards.less, 'computer', 'the computer by choice says so');
});

// The page: what it shows when the server says how a rematch closed, or does not know.
test('the page: over without a state is a dimmed Rematch without a line, never "back in the hangar"', async () => {
  const { createStore, followLink } = await import('../src/journey/store.js');
  const { createActions } = await import('../src/journey/actions.js');
  const { rematchView } = await import('../src/journey/screens/result/model.js');
  const r = { id: 'b1', foe: { name: 'Raven' } };
  for (const [answer, line] of [[{ ok: false, error: 'over' }, ''], [{ ok: false, error: 'over', state: 'off' }, ''], [{ ok: false, error: 'over', state: 'gone' }, 'Raven is back in the hangar'], [{ ok: false, error: 'over', state: 'silent' }, 'No answer from Raven']]) {
    const store = createStore();
    store.set({ conn: 'online' });
    await createActions({ store, link: { ask: async () => answer }, now: () => 0, setTimeout: () => {} }).rematch('b1');
    const v = rematchView(r, store.get().rematch);
    assert.deepEqual([v.disabled, v.line], [true, line], JSON.stringify(answer));
  }
  const on = {}, store = createStore();
  followLink(store, { on: (type, fn) => { on[type] = fn; return () => {}; } });
  for (const [was, push, line] of [['asked', 'off', ''], ['silent', 'silent', 'No answer from Raven'], ['wants', 'silent', ''], ['asked', 'silent', 'No answer from Raven']]) {
    store.set({ rematch: { battle: 'b1', state: was } });
    on.rematch({ battle: 'b1', state: push });
    assert.equal(rematchView(r, store.get().rematch).line, line, `${was} then ${push}`);
  }
});

// The page (store.js): the card's "asked" or "wants" must not still stand when the battle of the rematch ends and its card is built.
test('a rematch that is found closes the offer on the page', async () => {
  const { createStore, followLink } = await import('../src/journey/store.js');
  const on = {};
  const store = createStore({ initial: { rematch: { battle: 'b1', state: 'asked' } } });
  followLink(store, { on: (type, fn) => { on[type] = fn; return () => {}; } });
  on.found({ type: 'found', battle: 'b2' }); // any other battle leaves it
  assert.equal(store.get().rematch.state, 'asked');
  on.found({ type: 'found', battle: 'b2', rematch: true });
  assert.equal(store.get().rematch, null);
});

test('a rematch is no battle of friends, unless the first one was (#461)', async (t) => {
  const { env, a, b, battle } = await ended(t);
  await env.ask(a, 'rematch.want', { battle }); await env.ask(b, 'rematch.want', { battle });
  const next = await env.start(a, b);
  await env.beat(next, a);
  const direct = async () => (await env.players.db.query('SELECT battle, direct FROM plays WHERE player = $1 ORDER BY at, battle', [a.id])).map((r) => [r.battle, r.direct]);
  assert.deepEqual(new Map(await direct()), new Map([[battle, false], [next, false]]));
});
