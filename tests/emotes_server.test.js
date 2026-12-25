// The emotes on the server (#503, server/journey/manager.js): who has which, how often, both players of that battle and nobody else, after the battle too,
// a connection that comes back, an app that knows none, and a computer that answers as a person would. With a clock of our own, as journey_rematch.test.js.
import './helpers/old_opening.js';
import { hqMatch } from './helpers/hq.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJourney } from '../server/journey/index.js';
import { createPlayers } from '../server/journey/players.js';
import { BOT_EMOTES } from '../server/journey/manager.js';
import { testDb } from './helpers/db.js';
import { createBot } from '../src/sim/bot.js';
import { mulberry32 } from '../src/sim/rng.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { PROTOCOL_VERSION, parseClientMessage } from '../src/net/protocol.js';
import { EMOTES, EMOTE_EVERY, emotesOf } from '../src/journey/data/emotes.js';
import { STOPS } from '../src/journey/data/road.js';
import { SIM_DT } from '../src/sim/drive.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel(), nav = buildNavGrid(level);
const tokenOf = (name) => `secret_token_of_${name.toLowerCase()}_`.padEnd(24, 'x');
const last = (c, type) => c.got.findLast((m) => m.type === type);
const emotes = (c) => c.got.filter((m) => m.type === 'emote').map(({ mine, id }) => `${mine ? 'me' : 'foe'} ${id}`);

async function setup(t, { db = null } = {}) {
  const base = mulberry32(1), env = { t: 0, roll: null, notes: [], games: [], db: db ?? await testDb(t) };
  env.players = createPlayers(env.db);
  env.journey = createJourney({
    players: env.players, now: () => env.t, random: () => env.roll ?? base(), note: (...a) => env.notes.push(a),
    send: (c, m) => { c.got.push(JSON.parse(JSON.stringify(m))); return true; },
    battles: { createMatch: () => hqMatch(level, structuredClone(nav), { mode: 'duel', seed: 1 }), createBot: (side) => createBot(side, { seed: 1 }), level: 'valley_01', gameLog: (g) => env.games.push(g) },
  });
  env.m = env.journey.battles;
  let id = 0;
  env.ask = async (c, what, args = {}) => { const n = ++id; env.journey.take(c, JSON.stringify({ type: 'ask', id: n, do: what, ...args }), '1.2.3.4'); await env.journey.settled(); return c.got.find((m) => m.type === 'answer' && m.id === n); };
  env.emote = (c, what) => env.journey.take(c, JSON.stringify({ type: 'emote', id: what }), '1.2.3.4');
  env.join = async (name, { rp = null, knows = EMOTES.length, resume = null } = {}) => {
    const c = { got: [], name };
    env.journey.take(c, JSON.stringify({ type: 'hello', v: PROTOCOL_VERSION, journey: 1, ranks: 15, ...(knows && { emotes: knows }), token: tokenOf(name), ...(resume && { resume }) }), '1.2.3.4');
    await env.journey.settled();
    if (!c.got[0].player) await env.ask(c, 'player.create', { name });
    if (rp !== null) await env.players.change(await env.players.idOf(tokenOf(name)), (p) => { p.rp = rp; });
    await env.ask(c, 'app.front', { front: true });
    return c;
  };
  env.pass = async (seconds) => { const end = env.t + seconds; while (env.t < end - 1e-9) { const fast = env.m.state === 'playing'; env.t += fast ? SIM_DT : Math.min(0.25, end - env.t); if (fast) env.m.step(); env.m.tick(); if (env.m.busy) await env.journey.settled(); } };
  env.start = async (...cs) => {
    const { battle } = last(cs[0], 'found');
    for (const c of cs) await env.ask(c, 'battle.ready', { battle });
    for (let i = 0; i < 200 && !cs.every((c) => last(c, 'full')?.match === battle); i++) await env.pass(0.25);
    return battle;
  };
  env.fight = async (a, b) => { await env.ask(a, 'search.start', { vs: 'any' }); await env.ask(b, 'search.start', { vs: 'any' }); await env.pass(11); return env.start(a, b); };
  env.solo = async (a, vs = 'any') => { await env.ask(a, 'search.start', { vs }); if (vs === 'any') await env.pass(26); return env.start(a); };
  env.win = async (battle, winner) => { env.m.battles.find((b) => b.id === battle).lobby.match.result = { winner, reason: 'base' }; env.m.step(); await env.journey.settled(); };
  return env;
}

test('the wire takes one short word and nothing else', () => {
  const parse = (m) => parseClientMessage(JSON.stringify(m));
  assert.deepEqual(parse({ type: 'emote', id: 'salute', battle: 'x', parts: 5 }), { type: 'emote', id: 'salute' });
  for (const id of [undefined, null, 5, '', 'Salute', 'a b', 'x'.repeat(25), ['salute'], '__proto__']) assert.equal(parse({ type: 'emote', id }), null, JSON.stringify(id));
});

test('every emote but the first stands on the road once, and who passed its stop has it', () => {
  assert.deepEqual(STOPS.flatMap((s) => s.emotes ?? []).sort(), EMOTES.slice(1).map((e) => e.id).sort());
  assert.deepEqual(emotesOf([]), ['salute']);
  assert.deepEqual(emotesOf(STOPS.map((s) => s.id)), EMOTES.map((e) => e.id));
  const at = (id) => STOPS.find((s) => s.emotes?.includes(id)).points;
  assert.ok(at('locked') < 200 && at('locked') < at('crushed') && at('crushed') < at('skull'), 'the first of the three early');
});

test('both players of the battle see it and nobody else; one the player has not, or too soon, is dropped without a word', async (t) => {
  const env = await setup(t), a = await env.join('Marten', { rp: 200 }), b = await env.join('Raven'), other = await env.join('Wren');
  await env.fight(a, b);
  const quiet = [env.notes.length, env.games.length];
  const [{ n }] = await env.db.query('SELECT sum(rev)::int AS n FROM players');
  env.emote(a, 'locked');
  assert.deepEqual([emotes(a), emotes(b), emotes(other)], [['me locked'], ['foe locked'], []]);
  const got = a.got.length;
  env.emote(b, 'locked'); // Raven has the salute alone
  env.emote(b, 'nothing');
  env.emote(a, 'salute'); // too soon
  await env.pass(EMOTE_EVERY - 0.1);
  env.emote(a, 'salute');
  assert.deepEqual([emotes(a), emotes(b), a.got.slice(got).filter((m) => m.type !== 'snap')], [['me locked'], ['foe locked'], []]);
  env.emote(b, 'salute'); // each his own clock
  await env.pass(0.2);
  env.emote(a, 'skull');
  env.emote(a, 'salute');
  assert.deepEqual([emotes(a), emotes(b)], [['me locked', 'foe salute', 'me salute'], ['foe locked', 'me salute', 'foe salute']]);
  env.emote(other, 'salute');
  assert.deepEqual(emotes(other), [], 'in no battle: to nobody');
  assert.deepEqual([env.notes.length, env.games.length], quiet, 'nothing is logged');
  assert.equal((await env.db.query('SELECT sum(rev)::int AS n FROM players'))[0].n, n, 'nothing is written');
});

test('a connection that comes back sends and hears again, and has no new clock', async (t) => {
  const env = await setup(t), a = await env.join('Marten'), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  env.emote(a, 'salute');
  env.journey.close(a);
  await env.pass(1);
  env.emote(b, 'salute');
  const again = await env.join('Marten', { resume: { match: battle, log: 's0', count: 0 } });
  assert.equal(last(again, 'full')?.match, battle);
  env.emote(again, 'salute');
  assert.deepEqual(emotes(again), [], 'what it missed is over, and it is still too soon');
  await env.pass(3.2);
  env.emote(again, 'salute');
  assert.deepEqual([emotes(again), emotes(b)], [['me salute'], ['foe salute', 'me salute', 'foe salute']]);
});

test('after the battle for as long as both are at their card; the clock goes on over the end', async (t) => {
  const env = await setup(t), a = await env.join('Marten', { rp: 5000 }), b = await env.join('Raven');
  const battle = await env.fight(a, b);
  env.emote(a, 'skull');
  await env.win(battle, last(a, 'full').side);
  env.emote(a, 'crushed');
  assert.deepEqual(emotes(b), ['foe skull']);
  await env.pass(EMOTE_EVERY + 0.1);
  env.emote(a, 'crushed');
  env.emote(b, 'salute');
  assert.deepEqual([emotes(a), emotes(b)], [['me skull', 'me crushed', 'foe salute'], ['foe skull', 'foe crushed', 'me salute']]);
  await env.ask(b, 'rematch.leave', { battle });
  await env.pass(EMOTE_EVERY + 0.1);
  env.emote(a, 'crushed');
  assert.equal(emotes(a).length, 3, 'the other one has gone');
});

test('an app that knows no emotes: no message, no stop, no news, and it takes none away from a newer one', async (t) => {
  const env = await setup(t), a = await env.join('Marten'), old = await env.join('Raven', { knows: 0 });
  assert.equal(old.got[0].state, 'hub', 'not in maintenance');
  assert.ok(old.got[0].catalog.stops.every((s) => !s.emotes && !['locked-on', 'crushed', 'iron-skull'].includes(s.id)));
  assert.equal(a.got[0].catalog.stops.length, old.got[0].catalog.stops.length + 3);
  await env.fight(a, old);
  env.emote(a, 'salute');
  assert.deepEqual([emotes(a), emotes(old)], [['me salute'], []]);
  // past two of the new stops already, as everybody who played before: told once
  const raven = await env.players.idOf(tokenOf('Raven'));
  await env.players.change(raven, (p) => { p.rp = 1200; });
  await env.db.query('UPDATE players SET stops = $1 WHERE id = $2', [JSON.stringify(STOPS.filter((s) => s.points <= 1200 && !s.emotes).map((s) => s.id)), raven]);
  const still = await env.join('Raven', { knows: 0 });
  assert.equal(still.got[0].player.roadNews, undefined, 'nothing it could show');
  await env.ask(still, 'news.seen', { what: 'road' });
  const fresh = await env.join('Raven');
  assert.deepEqual([fresh.got[0].player.roadNews.emotes, fresh.got[0].player.emotes], [['locked', 'crushed'], ['salute', 'locked', 'crushed']]);
  const seen = await env.ask(fresh, 'news.seen', { what: 'road' });
  assert.deepEqual([seen.player.roadNews, seen.player.emotes], [undefined, ['salute', 'locked', 'crushed']]);
  assert.equal((await env.join('Raven')).got[0].player.roadNews, undefined, 'once');
});

test('the computer answers now and then, after a moment, within the same clock and with what its rank has; its message is that of a person', async (t) => {
  const env = await setup(t), a = await env.join('Marten'), b = await env.join('Raven');
  await env.fight(a, b);
  env.emote(b, 'salute');
  const person = last(a, 'emote');
  await env.ask(a, 'battle.giveUp', { battle: person.battle });
  await env.solo(a);
  const from = a.got.length;
  let when = [], sent = 0;
  for (let i = 0; i < 30; i++) {
    env.emote(a, 'salute');
    sent++;
    for (let k = 0; k < 90; k++) { const n = a.got.length; await env.pass(0.1); for (const m of a.got.slice(n)) if (m.type === 'emote' && !m.mine) when.push([env.t, k * 0.1, m]); }
  }
  assert.ok(when.length > sent * 0.15 && when.length < sent * 0.6, `${when.length} answers to ${sent}`);
  for (const [, after] of when) assert.ok(after >= BOT_EMOTES.answersIn[0] - 0.2, `after ${after} s`);
  for (let i = 1; i < when.length; i++) assert.ok(when[i][0] - when[i - 1][0] >= EMOTE_EVERY - 0.11);
  const { rank } = last(a, 'found').foe, points = a.got[0].catalog.ranks.find((r) => r.id === rank).points, has = emotesOf(STOPS.filter((s) => s.points <= points).map((s) => s.id));
  for (const [,, m] of when) { assert.deepEqual(Object.keys(m), Object.keys(person)); assert.ok(has.includes(m.id), m.id); }
  assert.ok(a.got.slice(from).every((m) => m.type !== 'answer'));
});

test('after a battle the computer sends one now and then, never once it has gone', async (t) => {
  const env = await setup(t), a = await env.join('Marten');
  let some = 0;
  for (let i = 0; i < 12; i++) {
    const battle = await env.solo(a), n = emotes(a).length;
    await env.win(battle, i % 2);
    await env.pass(60);
    const gone = a.got.findIndex((m) => m.type === 'rematch' && m.battle === battle && m.state === 'gone');
    assert.ok(a.got.slice(gone).every((m) => m.type !== 'emote' || m.battle !== battle));
    some += emotes(a).length > n;
    await env.ask(a, 'rematch.leave', { battle });
  }
  assert.ok(some > 0 && some < 12, `${some} of 12`);
});
