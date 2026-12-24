// #466: what the owner does for one player: every action has a reason and a line, gives and never takes, and a deleted player is gone.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AsyncResource } from 'node:async_hooks';
import { createActs } from '../server/admin_act.js';
import { createJourney } from '../server/journey/index.js';
import { GONE_NAME, createPlayerActs } from '../server/journey/player_acts.js';
import { createPlayers } from '../server/journey/players.js';
import { PROTOCOL_VERSION } from '../src/net/protocol.js';
import { createBot } from '../src/sim/bot.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { testDb } from './helpers/db.js';
import { hqMatch } from './helpers/hq.js';

const TOKEN = 'x'.repeat(40), level = fixtureLevel(), nav = buildNavGrid(level);
async function setup(t) {
  const db = await testDb(t), players = createPlayers(db), env = { t: 0, db, players };
  const journey = env.journey = createJourney({ players, log: () => {}, now: () => env.t, random: () => 0.5, send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01' } });
  const act = createActs({ db, token: TOKEN, doers: createPlayerActs({ players, journey: () => journey }) });
  env.act = (body) => new Promise((resolve) => {
    const on = {}, req = { method: 'POST', url: '/admin/api/act', headers: { authorization: `Bearer ${TOKEN}` }, on: (k, f) => { on[k] = f; } }; let status = 0;
    act(req, { headersSent: false, writeHead(s) { status = s; }, end(text) { resolve({ status, ...JSON.parse(text) }); }, setHeader() {} });
    on.data(Buffer.from(JSON.stringify(body))); on.end();
  });
  let n = 0;
  env.say = async (c, m) => { journey.take(c, JSON.stringify(m), c.address); await journey.settled(); };
  env.ask = async (c, what, args = {}) => { const id = ++n; await env.say(c, { type: 'ask', id, do: what, ...args }); return c.got.find((m) => m.type === 'answer' && m.id === id); };
  env.join = async (name) => { const c = { got: [], address: `10.0.0.${++n}`, token: `secret_token_of_${name}_`.padEnd(24, 'x') }; await env.say(c, { type: 'hello', v: PROTOCOL_VERSION, journey: 1, ranks: 15, token: c.token }); await env.ask(c, 'player.create', { name }); await env.ask(c, 'setup.done', { what: 'look' }); c.id = await players.idOf(c.token); await env.ask(c, 'app.front', { front: true }); c.got.length = 0; return c; };
  env.lines = () => db.query('SELECT what, player, reason, data FROM actions ORDER BY id');
  env.pass = async (s) => { for (const end = env.t + s; env.t < end;) { env.t += 0.25; journey.battles.tick(); await journey.settled(); } };
  return env;
}
const last = (c, type) => c.got.findLast((m) => m.type === type);

test('a correction gives and never takes; the page of the player shows it at once', async (t) => {
  const env = await setup(t), ann = await env.join('Annika');
  const points = async (rp, parts, reason = 'lost by a restart') => { const p = await env.players.read(ann.id); return env.act({ do: 'player.points', player: ann.id, rp, parts, was: { rp: p.rp, parts: p.parts }, reason }); };
  assert.equal((await points(500, 40, '')).status, 400, 'no reason');
  assert.equal((await points(500, 40)).status, 200);
  await env.journey.settled();
  const p = last(ann, 'player').player;
  assert.deepEqual([p.rp, p.parts, p.rank, 'paused' in p], [500, 440, 4, false], 'and the 400 parts of the stops it passes');
  for (const [rp, parts] of [[499, 440], [500, 439], [500, 440], [1.5, 440], [2e9, 440], [17501, 440], [500, 1000001]]) assert.equal((await points(rp, parts)).status, 409, `${rp} ${parts}`);
  assert.deepEqual(await env.lines(), [{ what: 'player.points', player: ann.id, reason: 'lost by a restart', data: { rp: { from: 0, to: 500 }, parts: { from: 0, to: 40 }, road: { from: 0, to: 400 } } }]);
  assert.equal((await env.act({ do: 'player.points', player: 'nobody', rp: 1, parts: 1, was: { rp: 0, parts: 0 }, reason: 'x' })).status, 409);
});

test('a correction from a page that is behind is refused: what the player paid since does not come back', async (t) => {
  const env = await setup(t), ann = await env.join('Annika');
  await env.players.change(ann.id, (p) => { p.rp = 400; p.parts = 1000; });
  const { rp, parts } = await env.players.read(ann.id), was = { rp, parts }, correct = (more) => env.act({ do: 'player.points', player: ann.id, rp, parts: parts + 50, was, reason: 'r', ...more });
  assert.equal((await correct({ was: undefined })).error, 'this page is an old one: load it again');
  await env.players.change(ann.id, (p) => { p.parts -= 400; p.camos.push('drybed'); });
  const no = await correct();
  assert.deepEqual([no.status, no.error], [409, "The player's parts changed meanwhile: look again"]);
  assert.equal((await env.players.read(ann.id)).parts, parts - 400);
  await env.players.change(ann.id, (p) => { p.parts += 400; p.rp += 5; });
  assert.equal((await correct({ rp: rp + 100 })).error, "The player's points changed meanwhile: look again");
  assert.equal((await correct({ rp: rp + 100, was: { rp: rp + 5, parts: parts - 1 } })).error, "The player's parts changed meanwhile: look again");
  assert.equal((await correct({ rp: rp + 5, was: { rp: rp + 5, parts } })).status, 200);
});

test('points that are corrected and the rank road (#452): up pays the stops as a battle does and tells the page; what was paid is never paid again, also when points went down', async (t) => {
  const env = await setup(t), ann = await env.join('Annika');
  const points = async (rp, parts) => { const { status } = await env.act({ do: 'player.points', player: ann.id, rp, parts, was: await env.players.read(ann.id).then((p) => ({ rp: p.rp, parts: p.parts })), reason: 'r' }); await env.journey.settled(); assert.equal(status, 200); return env.players.read(ann.id); };
  let p = await points(100, 0);
  assert.deepEqual([p.parts, p.stops, p.road, p.units.includes('lynx'), p.camos.includes('snow')], [100, ['rookie', 'parts-20', 'gunner', 'chevrons', 'corporal'], 100, true, true]);
  assert.deepEqual([p.roadNews.parts, p.roadNews.stops, p.roadNews.units], [100, ['parts-20', 'gunner', 'chevrons', 'corporal'], ['lynx', 'laser']]);
  assert.deepEqual(last(ann, 'player').player.roadNews, p.roadNews, 'the page shows it once, as what came outside a battle');
  p = await points(100, 150);
  assert.deepEqual([p.parts, p.roadNews.parts], [150, 100], 'parts alone: no stop');
  p = await points(17000, 150); p = await points(17650, p.parts);
  assert.deepEqual([p.rank, p.loopAt, p.road, p.parts], [15, 17600, 17650, 150 + 3300 - 100 + 200], 'to General and on: every stop, and two without end');
  await env.db.query('UPDATE players SET rp = 90 WHERE id = $1', [ann.id]); // the control room does not take; by hand in the database it can be done
  const low = (await env.players.change(ann.id)).player;
  assert.deepEqual([low.rank, low.parts, low.units, low.camos, low.stickers, low.stops, low.road, low.loopAt], [2, p.parts, p.units, p.camos, p.stickers, p.stops, 17650, 17600], 'only the rank follows');
  assert.ok(low.paidAhead.includes('parts-150'), 'the road shows them as had');
  p = await points(17000, low.parts); p = await points(17650, low.parts);
  assert.equal(p.parts, low.parts, 'up again: not a part more');
  assert.equal((await points(17900, low.parts)).parts, low.parts + 100, 'only what is new');
});

test('a call sign is changed by the rules of names', async (t) => {
  const env = await setup(t), ann = await env.join('Annika'); await env.join('Bobby');
  for (const name of ['bobby', 'x', 'admin', 'a b', '']) assert.equal((await env.act({ do: 'player.name', player: ann.id, name, reason: 'r' })).status, 409, name);
  assert.equal((await env.act({ do: 'player.name', player: ann.id, name: 'Anna', reason: 'r' })).status, 200);
  await env.journey.settled();
  assert.equal(last(ann, 'player').player.name, 'Anna');
});

test('paused: two who search do not meet, friends have no battle, and after it they do', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  const { code } = await env.ask(ann, 'invite.link');
  await env.ask(bob, 'invite.open', { code });
  await env.ask(ann, 'search.start', { vs: 'any' });
  assert.equal((await env.act({ do: 'player.pause', player: ann.id, days: 3, reason: 'r' })).status, 200);
  await env.ask(bob, 'search.start', { vs: 'any' });
  await env.pass(12);
  assert.ok(!last(ann, 'found') && !last(bob, 'found'), 'they do not meet, also not from a search that ran already');
  await env.ask(ann, 'search.stop'); await env.ask(bob, 'search.stop');
  await env.ask(ann, 'challenge.answer', { friend: bob.id, yes: true });
  await env.ask(bob, 'challenge.send', { friend: ann.id });
  assert.ok(!last(ann, 'found'), 'nor as friends');
  assert.equal((await env.act({ do: 'player.pause', player: ann.id, days: null, reason: 'r' })).status, 200);
  await env.ask(ann, 'search.start', { vs: 'any' }); await env.ask(bob, 'search.start', { vs: 'any' });
  await env.pass(1);
  assert.equal(last(ann, 'found').foe.name, 'Bobby');
  assert.equal((await env.act({ do: 'player.delete', player: ann.id, reason: 'r' })).status, 409, 'not while a battle is there');
  for (const days of [0, 366, 1.5, 'x', undefined]) assert.equal((await env.act({ do: 'player.pause', player: ann.id, days, reason: 'r' })).status, 409);
});

/** A battle of `a` and `b` that is over, with everything that is kept of it. */
async function fought(env, a, b, names) {
  for (const [me, foe, side, name] of [[a, b, 0, names[1]], [b, a, 1, names[0]]]) {
    await env.db.query("INSERT INTO results (battle, player, at, vs, foe, result) VALUES ('battle1', $1, now(), 'person', $2, $3)", [me.id, name, JSON.stringify({ id: 'battle1', outcome: side ? 'loss' : 'win', foe: { name, rank: 1 }, score: { me: 1, foe: 0 } })]);
    await env.db.query("INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds, direct) VALUES ($1, 'battle1', now(), $2, 'person', 'win', 'buildings', 100, false)", [me.id, side]);
    await env.db.query("INSERT INTO scores (player, foe, won) VALUES ($1, $2, 1)", [me.id, foe.id]);
    await env.db.query("INSERT INTO speeds (battle, side, at, level, fps, record) VALUES ('battle1', $1, now(), 'x', 50, $2)", [side, JSON.stringify({ device: { model: `phone of side ${side}` } })]);
  }
}

test('the download holds all that is kept of the player, and nothing of others', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  await env.ask(bob, 'invite.open', { code: (await env.ask(ann, 'invite.link')).code });
  await fought(env, ann, bob, ['Annika', 'Bobby']);
  const { file } = await env.act({ do: 'player.download', player: ann.id, reason: 'asked for it' }), text = JSON.stringify(file);
  assert.deepEqual([file.player.name, file.friends.length, file.battles.length, file.results.length, file.speed.length, file.scores.length, file.devices.length], ['Annika', 1, 1, 1, 1, 1, 1]);
  assert.ok(file.owned.length > 3);
  assert.deepEqual([file.player.road, file.player.stops, file.player.loop_at, 'counts' in file.player], [0, ['rookie'], 0, true], 'the rank road too (#452)');
  for (const other of ['Bobby', bob.id, 'phone of side 1']) assert.ok(!text.includes(other), other);
  const hash = (await env.db.query('SELECT hash FROM tokens WHERE player = $1', [ann.id]))[0].hash;
  assert.ok(!text.includes(hash) && !text.includes(ann.token), 'no secret');
  // every table that points at a player is in the file: a new one must be added to it, and to this list
  const tables = (await env.db.query("SELECT DISTINCT c.conrelid::regclass::text AS t FROM pg_constraint c WHERE c.contype = 'f' AND c.confrelid = 'players'::regclass ORDER BY 1")).map((r) => r.t);
  assert.deepEqual(tables, ['challenges', 'friends', 'invites', 'owned', 'player_days', 'players', 'plays', 'results', 'scores', 'tokens', 'unfriended']);
});

test('a deleted player is gone: nowhere its id or its names, the phone begins again, and the friend loses it from the list', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  await env.ask(bob, 'invite.open', { code: (await env.ask(ann, 'invite.link')).code });
  await fought(env, ann, bob, ['Annika', 'Bobby']);
  await env.act({ do: 'player.name', player: ann.id, name: 'Anna', reason: 'Annika was not nice, ANNIKA' });
  await env.db.query("INSERT INTO alerts (subject, rule, opened, seen, data) VALUES ($1, 'fast', now(), now(), '{}')", [`alert:fast:${ann.id}`]);
  await env.db.query("INSERT INTO actions (at, what, subject, reason, data) VALUES (now(), 'mark', $1, 'Annika is fine', '{}')", [`alert:fast:${ann.id}`]);
  await env.journey.settled(); ann.got.length = bob.got.length = 0;
  assert.equal((await env.act({ do: 'player.delete', player: ann.id, reason: 'Anna asked for it' })).status, 200);
  await env.journey.settled();
  assert.equal(last(ann, 'welcome').player, null);
  assert.equal(last(bob, 'friend').gone, ann.id);
  for (const { table_name: table } of await env.db.query("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()")) {
    const text = JSON.stringify(await env.db.query(`SELECT * FROM ${table}`));
    for (const word of [ann.id, 'Annika', 'Anna', 'annika']) assert.ok(!text.toLowerCase().includes(word.toLowerCase()), `${table} holds ${word}`);
  }
  assert.equal((await env.db.query('SELECT foe FROM results WHERE player = $1', [bob.id]))[0].foe, GONE_NAME);
  assert.deepEqual((await env.lines()).map((l) => [l.what, l.player]), [['player.name', null], ['mark', null], ['player.delete', null]]);
  assert.equal((await env.ask(ann, 'player.create', { name: 'Annika' })).ok, true, 'the name is free again');
});

/** Both found each other -> their battle runs. */
async function play(env, a, b) {
  await env.ask(a, 'search.start', { vs: 'any' }); await env.ask(b, 'search.start', { vs: 'any' }); await env.pass(1);
  const { battle } = last(a, 'found');
  await env.ask(a, 'battle.ready', { battle }); await env.ask(b, 'battle.ready', { battle }); await env.pass(4);
  assert.equal(env.journey.battles.battles[0].stage, 'running');
  return battle;
}
async function over(env) { env.journey.battles.battles[0].lobby.match.result = { winner: 0, reason: 'base' }; env.journey.battles.step(); await env.journey.settled(); }

test('review of #466: who is being deleted meets nobody meanwhile, and searches on when it was refused', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  await env.ask(ann, 'search.start', { vs: 'any' });
  const { query } = env.db; let done = false;
  const outside = AsyncResource.bind(async () => { env.journey.take(bob, JSON.stringify({ type: 'ask', id: 999, do: 'search.start', vs: 'any' }), bob.address); await new Promise((r) => setTimeout(r, 150)); });
  env.db.query = async (sql, v) => { if (!done && sql.startsWith('DELETE FROM players')) { done = true; await outside(); throw new Error('the database went'); } return query.call(env.db, sql, v); };
  assert.equal((await env.act({ do: 'player.delete', player: ann.id, reason: 'r' })).status, 500);
  await env.journey.settled();
  assert.ok(!last(bob, 'found') && last(bob, 'search') !== null);
  await env.ask(ann, 'search.start', { vs: 'any' }); await env.pass(1);
  assert.equal(last(bob, 'found').foe.name, 'Annika', 'not done after all: she plays on');
});

test('review of #466: the name goes from an old result of the other one too, also when her own is gone', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  await fought(env, ann, bob, ['Annika', 'Bobby']);
  await env.db.query('DELETE FROM results WHERE player = $1', [ann.id]);
  await env.db.query("INSERT INTO actions (at, what, subject, reason, data) VALUES (now(), 'control', 'controls', 'slow since Annika came, not Annika_2', '{}')");
  assert.equal((await env.act({ do: 'player.delete', player: ann.id, reason: 'r' })).status, 200);
  assert.equal((await env.db.query('SELECT foe FROM results WHERE player = $1', [bob.id]))[0].foe, GONE_NAME);
  assert.equal((await env.lines())[0].reason, 'slow since (deleted player) came, not Annika_2');
});

test('review of #466: paused in a battle: no rematch; paused when found and the other one stops: no other person', async (t) => {
  const env = await setup(t), [ann, bob, cas] = [await env.join('Annika'), await env.join('Bobby'), await env.join('Carla')], battle = await play(env, ann, bob);
  await env.act({ do: 'player.pause', player: ann.id, days: 3, reason: 'r' });
  assert.equal(env.journey.battles.battles[0].stage, 'running', 'the battle goes on');
  await over(env); ann.got.length = bob.got.length = 0;
  await env.ask(ann, 'rematch.want', { battle }); await env.ask(bob, 'rematch.want', { battle });
  assert.ok(!last(ann, 'found') && !last(bob, 'found'));
  await env.act({ do: 'player.pause', player: ann.id, days: null, reason: 'r' });
  await env.ask(ann, 'search.start', { vs: 'any' }); await env.ask(bob, 'search.start', { vs: 'any' }); await env.pass(0.5);
  assert.ok(last(ann, 'found'));
  await env.act({ do: 'player.pause', player: ann.id, days: 3, reason: 'r' });
  ann.got.length = 0;
  await env.ask(bob, 'search.stop'); await env.ask(cas, 'search.start', { vs: 'any' }); await env.pass(1);
  assert.ok(!last(ann, 'found') && !last(cas, 'found'));
});

test('review of #466: another call sign during a battle is in the result that the other one gets', async (t) => {
  const env = await setup(t), [ann, bob] = [await env.join('Annika'), await env.join('Bobby')];
  await play(env, ann, bob);
  assert.equal((await env.act({ do: 'player.name', player: ann.id, name: 'Anna', reason: 'r' })).status, 200);
  await env.journey.settled(); await over(env);
  assert.equal(last(bob, 'result').foe.name, 'Anna');
  assert.equal((await env.db.query('SELECT foe FROM results WHERE player = $1', [bob.id]))[0].foe, 'Anna');
});
