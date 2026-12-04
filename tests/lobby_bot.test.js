// The lobby and the computer opponent (server/lobby.js with src/sim/bot.js), on an injected
// clock and the open fixture: the wait, the ?bot=now hook, a second player before the wait
// is over, rematch, a visitor, leaving, and that nothing a player receives tells a bot
// match from a match against a person.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel({ sites: [{ kind: 'capture', x: 240, z: 141, r: 12.5 }] });
const WAIT = 15;

/** A lobby with the bot after WAIT seconds, on the clock env.t. */
function setup({ botWait = WAIT } = {}) {
  const env = { t: 0, sent: new Map() };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    now: () => env.t, send, botWait, createBot: (side) => createBot(side, { seed: 1 }),
  });
  env.join = (token = null) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, { type: 'hello', token });
    return c;
  };
  env.last = (c, type = 'welcome') => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.token = (c) => env.last(c).token;
  env.at = (t) => { env.t = t; env.lobby.tick(); };
  return env;
}

/** Ends the running match by setting its result, then one step (as the server tests do). */
function end(lobby, winner = 0) {
  lobby.match.result = { winner, reason: 'eliminated' };
  lobby.step();
  assert.equal(lobby.state, 'ended');
}

test('the wait: a lone player plays the computer after 15 s, not before, and is not told', () => {
  const env = setup();
  const a = env.join();
  env.at(1);
  env.lobby.message(a, { type: 'play' });
  assert.equal(env.lobby.state, 'waiting');
  const waiting = env.last(a);
  assert.deepEqual(Object.keys(waiting).sort(), ['side', 'state', 'token', 'type'], 'the waiting welcome carries nothing about a bot');
  env.at(1 + WAIT - 0.1);
  assert.equal(env.lobby.state, 'waiting', 'not before the wait is over');
  assert.equal(env.lobby.bot, null);
  env.at(1 + WAIT);
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, 1, 'the bot takes the free side');
  assert.equal(env.lobby.seats[1].bot, true);
  const w = env.last(a);
  assert.deepEqual(w, { type: 'welcome', token: env.token(a), side: 0, state: 'playing' }, 'the same welcome as against a person');
  const full = env.last(a, 'full');
  assert.equal(full.side, 0);
  assert.ok(!('bot' in full), 'the full state says nothing about a bot');
  // The bot plays: after a few seconds its tanks have routes; snaps go to the player alone.
  for (let i = 0; i < 30 * 6; i++) env.lobby.step();
  assert.ok(env.lobby.match.tanks.some((t) => t.side === 1 && (t.dest || t.target !== null)), 'the bot gave orders');
  assert.ok(env.lobby.bot.stats.orders > 0);
  const snap = env.last(a, 'snap');
  assert.deepEqual(Object.keys(snap).sort(), ['capture', 'events', 'routes', 'shells', 'stamps', 't', 'tanks', 'time', 'type']);
  for (const id of Object.keys(snap.routes)) assert.equal(env.lobby.match.tanks.find((t) => t.id === Number(id)).side, 0, 'own routes only');
});

test('the wait needs the player there: one who left gets the bot match when back', () => {
  const env = setup();
  const a = env.join();
  const token = env.token(a);
  env.lobby.message(a, { type: 'play' });
  env.lobby.close(a);
  env.at(WAIT + 5);
  assert.equal(env.lobby.state, 'waiting', 'no match for a player who is not there');
  const a2 = env.join(token);
  assert.equal(env.last(a2).side, 0);
  env.at(WAIT + 6);
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, 1);
  assert.equal(env.last(a2, 'full').side, 0);
});

test('?bot=now: playBot starts the match against the computer at once, from idle or while waiting', () => {
  assert.deepEqual(parseClientMessage('{"type":"playBot"}'), { type: 'playBot' });
  const env = setup({ botWait: null }); // even with the wait off
  const a = env.join();
  env.lobby.message(a, { type: 'playBot' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, 1);
  assert.equal(env.last(a).side, 0);

  const env2 = setup();
  const b = env2.join();
  env2.lobby.message(b, { type: 'play' });
  env2.at(3);
  env2.lobby.message(b, { type: 'playBot' });
  assert.equal(env2.lobby.state, 'playing');
  assert.equal(env2.lobby.botSide, 1);
});

test('a second player before the wait is over: a normal match, and no bot later', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.at(WAIT - 1);
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, null);
  assert.equal(env.lobby.bot, null);
  assert.equal(env.last(b).side, 1);
  const m = env.lobby.match;
  env.at(WAIT + 30);
  for (let i = 0; i < 60; i++) env.lobby.step();
  assert.ok(env.lobby.match === m, 'the same match');
  assert.equal(env.lobby.botSide, null);
  // A playBot from a seated player in a match of two changes nothing.
  env.lobby.message(a, { type: 'playBot' });
  assert.ok(env.lobby.match === m);
  assert.equal(env.lobby.botSide, null);
});

test('rematch in a bot match starts the next one at once; the lobby stays a bot lobby', () => {
  const env = setup();
  const a = env.join();
  env.lobby.message(a, { type: 'playBot' });
  const first = env.lobby.match, firstBot = env.lobby.bot;
  end(env.lobby, 1);
  assert.equal(env.last(a).state, 'ended');
  assert.deepEqual(env.last(a).rematch, [false, false], 'the end screen as in any match');
  env.lobby.message(a, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing', 'no waiting');
  assert.ok(env.lobby.match !== first, 'a new match');
  assert.ok(env.lobby.bot !== firstBot, 'a new bot');
  assert.equal(env.lobby.botSide, 1);
  assert.equal(env.last(a).state, 'playing');
  assert.equal(env.last(a, 'full').result, null);
});

test('a visitor during a bot match is told full, cannot take the bot\'s seat, and gets no state', () => {
  const env = setup();
  const a = env.join();
  env.lobby.message(a, { type: 'play' });
  env.at(WAIT);
  assert.equal(env.lobby.botSide, 1);
  const v = env.join();
  assert.deepEqual(env.last(v), { type: 'welcome', token: env.token(v), side: null, state: 'full' });
  env.lobby.message(v, { type: 'play' });
  env.lobby.message(v, { type: 'playBot' });
  assert.equal(env.last(v).state, 'full');
  assert.equal(env.lobby.seats[1].bot, true, 'the bot keeps its seat');
  // No token can claim the bot's seat (it has none; a hello's token is a string).
  for (const token of ['nullnull', 'bot-seat-1']) {
    const w = env.join(token);
    assert.equal(env.last(w).side, null);
  }
  const ids = env.lobby.match.tanks.filter((t) => t.side === 1).map((t) => t.id);
  env.lobby.message(v, { type: 'move', ids, x: 300, z: 141 });
  for (let i = 0; i < 4; i++) env.lobby.step();
  assert.equal(env.sent.get(v).filter((m) => m.type === 'snap' || m.type === 'full').length, 0, 'no match state for a visitor');
});

test('the player gone 120 s ends a bot match as today (not at 119 s); reconnecting before keeps it', () => {
  const env = setup();
  const a = env.join();
  const token = env.token(a);
  env.lobby.message(a, { type: 'playBot' });
  env.t = 100;
  env.lobby.close(a);
  env.at(100 + RULES.abandonTime - 1);
  assert.equal(env.lobby.state, 'playing', 'the bot does not count as present');
  const a2 = env.join(token);
  assert.equal(env.last(a2).side, 0, 'back to its side');
  assert.equal(env.last(a2, 'full').side, 0);
  env.t = 300;
  env.lobby.close(a2);
  env.at(300 + RULES.abandonTime - 1);
  assert.equal(env.lobby.state, 'playing');
  const v = env.join();
  env.at(300 + RULES.abandonTime);
  assert.equal(env.lobby.state, 'idle');
  assert.equal(env.lobby.botSide, null);
  assert.equal(env.lobby.bot, null);
  assert.equal(env.last(v).state, 'idle', 'the lobby is open again');
  env.lobby.message(v, { type: 'play' });
  assert.equal(env.last(v).side, 0);
  assert.equal(env.lobby.state, 'waiting');
});
