// Friends by link, challenges and the battle between two friends (#393, server/journey/friends.js and manager.js direct()), with a clock of
// our own. The rules: wiki Spec-2026-12-22-friends-and-challenges-design. On the real server: journey_friends_rooms.test.js.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { AWAY, CHALLENGE_HOURS, MAX_FRIENDS, YES } from '../server/journey/friends.js';
import { COUNTDOWN_MS, DIRECT_GRACE, GRACE } from '../server/journey/manager.js';
import { testDb, testSchema } from './helpers/db.js';
import { SIM_DT } from '../src/sim/drive.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel(), nav = buildNavGrid(level);
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const START = Date.UTC(2026, 11, 22, 20, 0, 0);

async function setup(t, { db = null, t0 = 0, limits, levels } = {}) {
  const env = { t: t0, logs: [], all: [] };
  const wall = () => START + env.t * 1000;
  env.db = db ?? await testDb(t);
  env.players = createPlayers(env.db, { now: wall });
  env.journey = createJourney({
    players: env.players, log: (l) => env.logs.push(l), now: () => env.t, wall, random: mulberry32(1), limits,
    send: (c, m) => { const copy = JSON.parse(JSON.stringify(m)); c.got.push(copy); env.all.push([c, copy]); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', cap: 20, ...(levels && { levels }) },
  });
  env.m = env.journey.battles;
  env.say = async (c, m) => { env.journey.take(c, JSON.stringify(m), c.address); await env.journey.settled(); };
  let id = 0;
  env.ask = async (c, what, args = {}) => { const n = ++id; await env.say(c, { type: 'ask', id: n, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === n); };
  /** A phone of `name`: a player with a look, in the hangar, with the app in front. */
  env.join = async (name, { front = true, done = true, hello = {} } = {}) => {
    const c = { got: [], name, address: `10.0.0.${name.length}` };
    await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf(name), ...hello });
    if (!c.got[0].player) { await env.ask(c, 'player.create', { name }); if (done) await env.ask(c, 'setup.done', { what: 'look' }); }
    c.id = await env.players.idOf(tokenOf(name));
    if (front) await env.ask(c, 'app.front', { front: true });
    c.got.length = 0;
    return c;
  };
  env.drop = async (c) => { env.journey.close(c); await env.journey.settled(); };
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } await env.journey.settled(); };
  env.friends = async (c) => (await env.ask(c, 'friends.get')).friends;
  env.code = async (c) => (await env.ask(c, 'invite.link')).code;
  /** a and b are friends, without a challenge. */
  env.pair = async (a, b) => { await env.ask(b, 'invite.open', { code: await env.code(a) }); await env.ask(b, 'challenge.answer', { friend: a.id, yes: false }); a.got.length = b.got.length = 0; };
  env.start = async (a, b) => { const { battle } = last(a, 'found'); for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle }); await env.pass(COUNTDOWN_MS / 1000 + 0.1); return battle; };
  env.size = () => { const { searches, battles } = env.m.size; return { searches, battles }; };
  return env;
}
const last = (c, type) => c.got.findLast((m) => m.type === type);
const count = (c, type) => c.got.filter((m) => m.type === type).length;
const error = (a) => a.error ?? null;

// --- 1. links and friends ---

test('a link makes two players friends, both ways, and challenges the one who sent it', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const code = await env.code(a);
  assert.match(code, /^[A-Za-z0-9]{12}$/);
  assert.equal(await env.code(a), code, 'the same link every time');
  const out = await env.ask(b, 'invite.open', { code });
  assert.deepEqual([out.ok, out.friend, out.fresh, out.state], [true, { id: a.id, name: 'Marten', rank: 1 }, true, 'asked']);
  assert.deepEqual(await env.friends(a), [{ id: b.id, name: 'Raven', rank: 1, state: 'hangar', seen: 0, challenge: { state: 'ask', first: true, now: true, ago: 0 } }]);
  assert.deepEqual(await env.friends(b), [{ id: a.id, name: 'Marten', rank: 1, state: 'hangar', seen: 0, challenge: { state: 'waiting', first: false, now: true, ago: 0 } }]);
  assert.deepEqual(last(a, 'friend').friend.challenge.state, 'ask', 'the sender hears it at once');
  assert.equal((await env.ask(b, 'invite.open', { code })).fresh, false, 'again: friends already, a challenge all the same');
  assert.equal((await env.friends(a)).length, 1);
});

test('a wrong, replaced or own code, and a player without a look, change nothing', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), young = await env.join('Otter', { done: false });
  const old = await env.code(a);
  assert.equal(error(await env.ask(b, 'invite.open', { code: 'nothing' })), 'no-invite');
  assert.equal(error(await env.ask(a, 'invite.open', { code: old })), 'own');
  assert.equal(error(await env.ask(young, 'invite.open', { code: old })), 'setup');
  const { code } = await env.ask(a, 'invite.renew');
  assert.notEqual(code, old);
  assert.equal(error(await env.ask(b, 'invite.open', { code: old })), 'no-invite');
  for (const c of [a, b, young]) assert.deepEqual(await env.friends(c), []);
  assert.equal(count(a, 'friend'), 0);
  assert.equal((await env.ask(b, 'invite.open', { code })).ok, true);
  await env.ask(a, 'invite.renew');
  assert.equal((await env.friends(a)).length, 1, 'a new link keeps the friends');
});

test('a removed friend is gone on both sides and cannot come back through the link, until the other one opens theirs', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  assert.equal((await env.ask(a, 'friend.remove', { friend: b.id })).ok, true);
  assert.deepEqual([last(a, 'friend').gone, last(b, 'friend').gone], [b.id, a.id]);
  assert.deepEqual([await env.friends(a), await env.friends(b)], [[], []]);
  const blocked = await env.ask(b, 'invite.open', { code: await env.code(a) });
  assert.equal(blocked.error, 'no-invite', 'the same as for a wrong code');
  assert.equal(error(await env.ask(b, 'challenge.send', { friend: a.id })), 'no-friend');
  assert.equal((await env.ask(a, 'invite.open', { code: await env.code(b) })).ok, true);
  assert.equal((await env.friends(b)).length, 1);
  assert.equal((await env.ask(b, 'invite.open', { code: await env.code(a) })).ok, true);
});

test('no more than MAX_FRIENDS, on either side', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.db.query(`INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed)
    SELECT 'p' || n, 'P' || n, 'p' || n, 'done', '[]', 'anchor', 'woodland', now(), now() FROM generate_series(1, $1::int) n`, [MAX_FRIENDS]);
  await env.db.query("INSERT INTO friends (player, friend, since) SELECT $1, 'p' || n, now() FROM generate_series(1, $2::int) n", [a.id, MAX_FRIENDS]);
  assert.equal(error(await env.ask(b, 'invite.open', { code: await env.code(a) })), 'full');
  assert.equal(error(await env.ask(a, 'invite.open', { code: await env.code(b) })), 'full');
  assert.equal((await env.friends(a)).length, MAX_FRIENDS);
});

test('trying codes and challenging have a limit', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten');
  let n = 0;
  while (n < 100 && error(await env.ask(a, 'invite.open', { code: `wrong${n}` })) !== 'rate') n++;
  assert.ok(n >= 5 && n < 40, `${n} tries`);
  const b = await env.join('Raven'), c = await env.join('Heron');
  await env.pair(b, c);
  // Counted per player: another connection brings no new ones.
  const phones = [b, await env.join('Raven'), await env.join('Raven')];
  n = 0;
  while (n < 100 && error(await env.ask(phones[n % 3], 'challenge.send', { friend: c.id })) !== 'rate') n++;
  assert.ok(n >= 5 && n < 20, `${n} challenges`);
});

// --- 2. who is there ---

test('hangar, battle and away, told to friends who are there; a page that never says app.front is not there', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), stranger = await env.join('Otter');
  await env.pair(a, b);
  const seen = async () => { const [f] = await env.friends(a); return [f.state, Math.round(f.seen)]; };
  assert.deepEqual(await seen(), ['hangar', 0]);
  await env.ask(b, 'app.front', { front: false });
  await env.pass(AWAY - 1);
  assert.deepEqual(await seen(), ['hangar', 0], 'a look at another app is not away');
  await env.pass(1.5);
  assert.equal((await seen())[0], 'away');
  assert.equal(last(a, 'friend').friend.state, 'away');
  await env.pass(3600);
  assert.ok(Math.abs((await seen())[1] - 3601) < 15, `${await seen()}`);
  await env.ask(b, 'app.front', { front: true });
  assert.equal(last(a, 'friend').friend.state, 'hangar');
  await env.ask(b, 'search.start', { vs: 'computer' });
  assert.deepEqual([last(a, 'friend').friend.state, (await seen())[0]], ['battle', 'battle']);
  assert.equal(count(stranger, 'friend'), 0, 'nobody else hears anything');
  await env.drop(b);
  await env.join('Raven', { front: false });
  await env.pass(AWAY + GRACE + 30);
  assert.notEqual((await seen())[0], 'hangar', 'an old page has a connection, but nobody can challenge it into a battle');
});

test('a connection that goes while its app.front waits leaves nobody behind; last seen survives a restart', async (t) => {
  const schema = await testSchema(t);
  const env = await setup(t, { db: schema.open() });
  const a = await env.join('Marten'), b = await env.join('Raven', { front: false });
  await env.pair(a, b);
  env.journey.take(b, JSON.stringify({ type: 'ask', id: 900, do: 'app.front', front: true }), b.address);
  await env.drop(b);
  assert.equal((await env.friends(a))[0].state, 'away');
  await env.pass(300);
  await env.join('Raven');
  const next = await setup(t, { db: schema.open(), t0: env.t + 60 });
  const [f] = await next.friends(await next.join('Marten'));
  assert.deepEqual([f.state, Math.round(f.seen / 10)], ['away', 6]);
});

// --- 3. the challenge ---

test('play now within two minutes: straight to a battle, whatever the ranks, and the challenge is over', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.players.change(b.id, (p) => { p.rp = 17000; });
  assert.equal((await env.ask(a, 'challenge.send', { friend: b.id })).state, 'asked');
  await env.pass(YES - 5);
  assert.equal(count(b, 'found'), 0, 'nothing begins by itself');
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'battle');
  const [fa, fb] = [last(a, 'found'), last(b, 'found')];
  assert.deepEqual(fa, { type: 'found', battle: fb.battle, level: 'valley_01', side: 1 - fb.side, me: fb.foe, foe: fb.me, looks: fb.looks }, 'as after a search');
  const id = await env.start(a, b);
  assert.deepEqual([last(a, 'full').match, last(b, 'full').match], [id, id]);
  assert.equal((await env.friends(a))[0].challenge, null);
  assert.equal(env.m.battles[0].vs, 'person');
  env.m.battles[0].lobby.match.result = { winner: 0, reason: 'base' }; env.m.step(); await env.journey.settled();
  for (const c of [a, b]) assert.equal(count(c, 'result'), 1);
  assert.equal(last(a, 'friend').friend.state, 'hangar', 'free again');
  for (const c of [a, b]) await env.ask(c, 'rematch.want', { battle: id });
  const again = await env.start(a, b);
  assert.notEqual(again, id);
  env.m.battles[0].lobby.match.result = { winner: 1, reason: 'base' }; env.m.step(); await env.journey.settled();
  assert.deepEqual((await env.db.query('SELECT count(*)::int AS n, bool_and(direct) AS direct FROM plays'))[0], { n: 4, direct: true }, 'their rematch is of friends too (#461)');
});

test('play now later than two minutes: the challenger is asked first', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.pass(YES + 1);
  assert.equal(last(b, 'friend').friend.challenge.now, false);
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'asked');
  assert.equal(count(a, 'found') + count(b, 'found'), 0);
  const { challenge } = last(a, 'friend').friend;
  assert.deepEqual([challenge.state, challenge.first, challenge.now], ['ask', false, true], "'Ready to play', not 'You are challenged'");
  assert.equal((await env.ask(a, 'challenge.answer', { friend: b.id, yes: true })).state, 'battle');
  assert.equal(count(b, 'found'), 1);
});

test('the challenger in a battle is not disturbed and is asked after it', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(a, 'search.start', { vs: 'computer' });
  assert.equal(count(a, 'found'), 1);
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'busy');
  assert.equal(count(b, 'found'), 0);
  await env.ask(a, 'search.stop');
  await env.pass(1);
  assert.equal(count(b, 'found'), 0, 'the end of a battle starts no other one');
  assert.equal((await env.friends(a))[0].challenge.state, 'ask');
  assert.equal((await env.ask(a, 'challenge.answer', { friend: b.id, yes: true })).state, 'battle');
});

test('the challenger is gone: told, and asked with the time when the app opens again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.drop(a);
  await env.pass(AWAY + 1);
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'told');
  await env.pass(600);
  const a2 = await env.join('Marten');
  const [f] = await env.friends(a2);
  assert.deepEqual([f.challenge.state, f.challenge.now, Math.round(f.challenge.ago / 60)], ['ask', false, 10]);
});

test('not now ends it, and the challenger hears it; taking it back is silent', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: false })).ok, true);
  assert.deepEqual(last(a, 'friend.news'), { type: 'friend.news', what: 'no', name: 'Raven' });
  assert.equal(last(a, 'friend').friend.challenge, null);
  assert.equal(error(await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })), 'over');
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(a, 'challenge.answer', { friend: b.id, yes: false });
  assert.equal(count(b, 'friend.news'), 0);
  assert.equal(error(await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })), 'over', 'too late: no battle');
  assert.deepEqual(env.size(), { searches: 0, battles: 0 });
});

test('two who challenge each other play', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  assert.equal((await env.ask(b, 'challenge.send', { friend: a.id })).state, 'battle');
});

test('both say yes in the same moment: one battle', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  env.journey.take(a, JSON.stringify({ type: 'ask', id: 901, do: 'challenge.send', friend: b.id }), a.address);
  env.journey.take(b, JSON.stringify({ type: 'ask', id: 902, do: 'challenge.send', friend: a.id }), b.address);
  await env.journey.settled();
  assert.deepEqual([count(a, 'found'), count(b, 'found'), env.size().battles], [1, 1, 1]);
});

test('a restart keeps friends and challenges, and no yes', async (t) => {
  const schema = await testSchema(t);
  const env = await setup(t, { db: schema.open() });
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  const code = await env.code(a);
  await env.ask(a, 'challenge.send', { friend: b.id });
  const next = await setup(t, { db: schema.open(), t0: env.t + 5 });
  const a2 = await next.join('Marten'), b2 = await next.join('Raven');
  assert.equal(await next.code(a2), code);
  const [f] = await next.friends(b2);
  assert.deepEqual([f.name, f.challenge.state, f.challenge.now], ['Marten', 'ask', false]);
  assert.equal((await next.ask(b2, 'challenge.answer', { friend: a2.id, yes: true })).state, 'asked');
  assert.equal((await next.ask(a2, 'challenge.answer', { friend: b2.id, yes: true })).state, 'battle');
});

test('a challenge ends a day after the last yes', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  env.t += CHALLENGE_HOURS * 3600 - 60;
  assert.equal((await env.friends(b))[0].challenge.state, 'ask');
  env.t += 120;
  assert.equal((await env.friends(b))[0].challenge, null);
  assert.equal(error(await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })), 'over');
  await env.ask(b, 'challenge.send', { friend: a.id });
  assert.equal((await env.friends(a))[0].challenge.first, true, 'a new one: Raven began');
});

test('eleven seconds in the background end a yes, also when the player is back', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(a, 'app.front', { front: false });
  await env.pass(AWAY + 1);
  await env.ask(a, 'app.front', { front: true });
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'asked');
  assert.equal(count(a, 'found'), 0);
});

test('a short break keeps a yes: the battle comes when the player is back', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.drop(a);
  await env.pass(3);
  assert.notEqual((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'battle', 'there is no phone to show it on');
  const a2 = await env.join('Marten', { front: false });
  await env.ask(a2, 'app.front', { front: true });
  assert.deepEqual([count(a2, 'found'), count(b, 'found')], [1, 1]);
});

test('a database that fails gives an error and leaves nothing half done', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  const { transaction } = env.players.db;
  env.players.db.transaction = () => Promise.reject(new Error('gone'));
  assert.equal(error(await env.ask(a, 'challenge.send', { friend: b.id })), 'server');
  env.players.db.transaction = transaction;
  assert.equal((await env.friends(b))[0].challenge, null);
  assert.equal((await env.ask(b, 'challenge.send', { friend: a.id })).state, 'asked', 'the failed one was no yes');
});

// --- 4. the battle between two friends ---

test('an accepted challenge ends the searches of both; no stand-in comes', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.players.change(b.id, (p) => { p.rp = 17000; });
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(a, 'search.start', { vs: 'any' });
  await env.ask(b, 'search.start', { vs: 'any' });
  await env.pass(5);
  assert.equal(env.size().searches, 2);
  await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
  assert.deepEqual(env.size(), { searches: 0, battles: 1 });
  assert.deepEqual([last(a, 'found').foe.name, last(b, 'found').foe.name], ['Raven', 'Marten']);
  await env.start(a, b);
  await env.pass(30);
  assert.deepEqual([count(a, 'found'), count(b, 'found')], [1, 1]);
});

for (const [name, how] of [
  ['one leaves', (env, a) => env.ask(a, 'search.stop')],
  ['one goes to the background', (env, a) => env.ask(a, 'app.front', { front: false })],
  ['one loses the connection', (env, a) => env.drop(a)],
]) {
  test(`a battle that falls through (${name}): both in the hangar, the challenge open, nobody in a search`, async (t) => {
    const env = await setup(t);
    const a = await env.join('Marten'), b = await env.join('Raven');
    await env.pair(a, b);
    await env.ask(a, 'challenge.send', { friend: b.id });
    await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
    await env.ask(b, 'battle.ready', { battle: last(b, 'found').battle });
    await how(env, a);
    await env.pass(AWAY + 1);
    assert.deepEqual(env.size(), { searches: 0, battles: 0 });
    assert.equal(last(b, 'search').state, 'stopped');
    assert.deepEqual(last(b, 'friend.news'), { type: 'friend.news', what: 'fell', name: 'Marten', battle: last(b, 'found').battle });
    assert.ok((await env.friends(b))[0].challenge, 'still open');
    await env.pass(60);
    assert.deepEqual([count(b, 'found'), count(b, 'full')], [1, 0]);
    await env.ask(b, 'challenge.send', { friend: a.id });
    assert.equal(count(b, 'found'), 1, 'the yes of the other one is gone');
  });
}

test('a player on two phones: the one that said yes gets the battle', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), tablet = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
  assert.deepEqual([count(a, 'found'), count(tablet, 'found'), count(b, 'found')], [1, 0, 1]);
});

test('no challenge from within a battle, and none through a link', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven'), c = await env.join('Otter');
  await env.pair(a, b);
  const code = await env.code(c);
  await env.ask(a, 'search.start', { vs: 'computer' });
  assert.equal(error(await env.ask(a, 'challenge.send', { friend: b.id })), 'in-battle');
  assert.equal(error(await env.ask(a, 'invite.open', { code })), 'in-battle');
  assert.equal((await env.friends(a)).length, 1);
});

test('no secret leaves the server, and nobody but friends gets an id', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
  await env.start(a, b);
  for (const [k, m] of env.all) for (const n of ['Marten', 'Raven']) if (n !== k.name) assert.ok(!JSON.stringify(m).includes(tokenOf(n)));
  assert.ok(!JSON.stringify(last(a, 'found')).includes(b.id));
  assert.deepEqual(env.logs, []);
});

// --- 5. from the review ---

/** Two friends whose battle is found; `before`: the name of one who has another device open already. */
async function foundBattle(t, before = null) {
  const env = await setup(t);
  const tablet = before && await env.join(before);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: true })).state, 'battle');
  return { env, a, b, tablet, battle: last(a, 'found').battle };
}

test('a phone that locks after it loaded holds the countdown, and gets no battle while it is locked', async (t) => {
  const { env, a, b, battle } = await foundBattle(t);
  await env.ask(a, 'battle.ready', { battle });
  await env.ask(a, 'app.front', { front: false });
  await env.ask(b, 'battle.ready', { battle });
  await env.pass(AWAY - 2);
  assert.equal(count(a, 'countdown'), 0);
  await env.ask(a, 'app.front', { front: true });
  await env.pass(COUNTDOWN_MS / 1000 + 0.5);
  assert.deepEqual([count(a, 'countdown'), count(a, 'full'), count(b, 'full')], [1, 1, 1], 'back in time: it starts');
});

test('a tablet in front does not stand in for the locked phone that has the battle', async (t) => {
  const { env, a, b, tablet, battle } = await foundBattle(t, 'Marten');
  await env.ask(a, 'battle.ready', { battle });
  await env.ask(a, 'app.front', { front: false });
  await env.ask(b, 'battle.ready', { battle });
  await env.pass(DIRECT_GRACE + 1);
  assert.deepEqual([count(a, 'countdown'), count(a, 'full'), count(tablet, 'full'), count(b, 'full')], [0, 0, 0, 0]);
  assert.deepEqual(env.size(), { searches: 0, battles: 0 });
  assert.equal(last(b, 'friend.news').what, 'fell');
});

test('a phone that does not load ends it: no battle, the challenge open', async (t) => {
  const { env, a, b, battle } = await foundBattle(t);
  await env.ask(b, 'battle.ready', { battle });
  await env.pass(DIRECT_GRACE - 1);
  assert.equal(env.size().battles, 1, 'a slow phone has some time');
  await env.pass(2);
  assert.deepEqual([env.size().battles, count(a, 'full'), count(b, 'full')], [0, 0, 0]);
  assert.ok((await env.friends(a))[0].challenge);
});

test('two friends whose pages have built different levels (#500): the one that reloads has as long as a phone that loads slowly', async (t) => {
  const levels = ['valley_04', 'valley_05'], env = await setup(t, { levels });
  const [a, b] = [await env.join('Marten', { hello: { levels, level: 'valley_04' } }), await env.join('Raven', { hello: { levels, level: 'valley_05' } })];
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
  const { battle, level: at } = last(a, 'found'), [goes, stays] = at === 'valley_04' ? [b, a] : [a, b];
  await env.ask(stays, 'battle.ready', { battle });
  await env.drop(goes);
  await env.pass(AWAY + 8);
  assert.equal(env.size().battles, 1, 'still held');
  const c = { got: [], name: goes.name, address: goes.address };
  await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf(goes.name), levels });
  await env.ask(c, 'app.front', { front: true });
  await env.ask(c, 'battle.ready', { battle });
  await env.pass(COUNTDOWN_MS / 1000 + 0.5);
  assert.deepEqual([count(c, 'full'), count(stays, 'full')], [1, 1]);
});

test('a player whose connection dropped hears that the battle did not start when it is back', async (t) => {
  const { env, a, battle } = await foundBattle(t);
  await env.drop(a);
  await env.pass(AWAY + 1);
  const c = { got: [], name: 'Marten', address: a.address };
  await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf('Marten') });
  for (const front of [true, false, true]) await env.ask(c, 'app.front', { front });
  assert.deepEqual(c.got.filter((m) => m.type === 'friend.news'), [{ type: 'friend.news', what: 'fell', name: 'Raven', battle }], 'once');
});

test('the news on a socket that was dead comes again on the next connection, and not on one that lives', async (t) => {
  const { env, a, b, battle } = await foundBattle(t);
  await env.pass(DIRECT_GRACE + 1);
  assert.deepEqual([count(a, 'friend.news'), count(b, 'friend.news')], [1, 1]);
  await env.ask(b, 'app.front', { front: true });
  assert.equal(count(b, 'friend.news'), 1, 'heard already');
  const c = { got: [], name: 'Marten', address: a.address }; // a never closed
  await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, token: tokenOf('Marten') });
  await env.ask(c, 'app.front', { front: true });
  assert.deepEqual(last(c, 'friend.news'), { type: 'friend.news', what: 'fell', name: 'Raven', battle });
});

test('a phone that locks during the countdown gets no battle; back in time, it is counted again', async (t) => {
  const { env, a, b, battle } = await foundBattle(t);
  for (const c of [a, b]) await env.ask(c, 'battle.ready', { battle });
  await env.pass(1);
  assert.equal(count(a, 'countdown'), 1);
  await env.ask(a, 'app.front', { front: false });
  await env.pass(COUNTDOWN_MS / 1000 + 1);
  assert.deepEqual([count(a, 'full'), count(b, 'full')], [0, 0]);
  await env.ask(a, 'app.front', { front: true });
  await env.pass(COUNTDOWN_MS / 1000 + 0.5);
  assert.deepEqual([count(a, 'countdown'), count(a, 'full'), count(b, 'full')], [2, 1, 1]);
});

test('no removing a friend from a battle with that friend', async (t) => {
  const { env, a, b } = await foundBattle(t);
  assert.equal((await env.ask(a, 'friend.remove', { friend: b.id })).error, 'in-battle');
  assert.equal((await env.friends(a)).length, 1);
});

test('the lists do not wait for each other, and a removal meanwhile comes after the list', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  const real = env.db.query;
  let under = 0, most = 0, read, release;
  const reading = new Promise((r) => { read = r; }), gate = new Promise((r) => { release = r; });
  env.db.query = async (text, values) => {
    const out = await real(text, values);
    if (text.includes('ORDER BY p.name_key')) { most = Math.max(most, ++under); if (under === 2) read(); await gate; under--; } // read, and the answer slow to arrive
    return out;
  };
  const say = (c, id, what, args = {}) => env.journey.take(c, JSON.stringify({ type: 'ask', id, do: what, ...args }), c.address);
  say(a, 900, 'friends.get'); say(b, 901, 'friends.get');
  await reading;
  say(b, 902, 'friend.remove', { friend: a.id });
  for (let i = 0; i < 200 && (await real('SELECT 1 FROM friends', [])).length; i++) await new Promise((r) => setTimeout(r, 5));
  release();
  await env.journey.settled();
  assert.equal(most, 2);
  assert.deepEqual(a.got.map((m) => m.type), ['answer', 'friend']);
  assert.deepEqual([a.got[0].friends.length, a.got[1].gone], [1, b.id]);
});

test('Not now that cannot be read changes nothing: the challenge stays and can be answered again', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  const { read } = env.players;
  env.players.read = () => Promise.reject(new Error('gone'));
  assert.ok((await env.ask(b, 'challenge.answer', { friend: a.id, yes: false })).error);
  env.players.read = read;
  assert.equal((await env.friends(b))[0].challenge.state, 'ask');
  assert.equal((await env.ask(b, 'challenge.answer', { friend: a.id, yes: false })).ok, true);
  assert.equal(last(a, 'friend.news').what, 'no');
});

test('a reading that fails after the yes was kept: it stands as said, and the other one is asked', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  const { read } = env.players;
  env.players.read = () => Promise.reject(new Error('gone'));
  const out = await env.ask(a, 'challenge.send', { friend: b.id });
  env.players.read = read;
  assert.deepEqual([out.ok, out.state], [true, 'asked']);
  assert.equal(last(b, 'friend').friend.challenge.state, 'ask');
});

test('a link whose challenge cannot be written makes no friends either', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  const code = await env.code(a), { query } = env.db;
  env.db.query = (text, values) => (text.includes('INSERT INTO challenges') ? Promise.reject(new Error('gone')) : query(text, values));
  assert.equal(error(await env.ask(b, 'invite.open', { code })), 'server');
  env.db.query = query;
  assert.deepEqual([await env.friends(a), await env.friends(b)], [[], []]);
});

for (const [held, first] of [['DELETE FROM challenges', 'no'], ['INSERT INTO challenges', 'yes']]) {
  test(`Not now and Play now at the same time (the ${first} waits on the database): never both`, async (t) => {
    const env = await setup(t);
    const a = await env.join('Marten'), b = await env.join('Raven');
    await env.pair(a, b);
    await env.ask(a, 'challenge.send', { friend: b.id });
    const { query } = env.db;
    let reached, go;
    const there = new Promise((r) => { reached = r; }), gate = new Promise((r) => { go = r; });
    env.db.query = async (text, values) => { if (text.includes(held)) { reached(); await gate; } return query(text, values); };
    const no = () => env.journey.take(a, JSON.stringify({ type: 'ask', id: 901, do: 'challenge.answer', friend: b.id, yes: false }), a.address);
    const yes = () => env.journey.take(b, JSON.stringify({ type: 'ask', id: 902, do: 'challenge.answer', friend: a.id, yes: true }), b.address);
    if (first === 'no') no(); else yes();
    await there;
    if (first === 'no') yes(); else no();
    await new Promise((r) => { setTimeout(r, 50); });
    go();
    await env.journey.settled();
    env.db.query = query;
    assert.equal(a.got.find((m) => m.id === 901).ok, true);
    assert.deepEqual([count(a, 'found'), count(b, 'found')], [0, 0]);
    assert.equal((await env.friends(a))[0].challenge, null);
    assert.equal((await env.friends(b))[0].challenge, null);
    const told = b.got.find((m) => m.id === 902);
    if (first === 'no') assert.equal(told.error, 'over'); else assert.equal(last(b, 'friend.news').what, 'no');
    await env.ask(a, 'challenge.send', { friend: b.id });
    assert.equal(count(a, 'found'), 0, 'no yes was left behind');
  });
}

test('asked during a running battle: the question is there when it is over, and nothing starts by itself', async (t) => {
  const env = await setup(t);
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'search.start', { vs: 'computer' });
  await env.ask(a, 'battle.ready', { battle: last(a, 'found').battle });
  await env.pass(COUNTDOWN_MS / 1000 + 3);
  assert.equal(count(a, 'full'), 1);
  assert.equal((await env.ask(b, 'challenge.send', { friend: a.id })).state, 'busy');
  await env.say(a, { type: 'leave' });
  await env.pass(2);
  assert.equal(count(b, 'found'), 0);
  const [f] = await env.friends(a);
  assert.deepEqual([f.challenge.state, f.challenge.now], ['ask', true]);
  assert.equal((await env.ask(a, 'challenge.answer', { friend: b.id, yes: true })).state, 'battle');
});

test('a restart with a found battle of two friends: no battle, the challenge open', async (t) => {
  const schema = await testSchema(t);
  const env = await setup(t, { db: schema.open() });
  const a = await env.join('Marten'), b = await env.join('Raven');
  await env.pair(a, b);
  await env.ask(a, 'challenge.send', { friend: b.id });
  await env.ask(b, 'challenge.answer', { friend: a.id, yes: true });
  assert.equal(env.size().battles, 1);
  const next = await setup(t, { db: schema.open(), t0: env.t + 5 });
  const a2 = await next.join('Marten'), b2 = await next.join('Raven');
  assert.equal((await next.friends(a2))[0].challenge.state, 'ask');
  assert.equal((await next.ask(a2, 'challenge.answer', { friend: b2.id, yes: true })).state, 'asked');
});
