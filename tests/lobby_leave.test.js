// Leave match (polish task 13, server/lobby.js leave): what the leaver and the other player get
// in every case: alone while waiting, against the computer (closed and open), against a person
// while playing and on the end screen. Also: the leaver is never seated again by its token.

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();

function setup({ botWait = 15 } = {}) {
  const env = { t: 0, sent: new Map(), games: [] };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 }),
    random: () => 0, now: () => env.t, send, botWait, createBot: (side) => createBot(side, { seed: 1 }), gameLog: (r) => env.games.push(r), defaultLevel: 'fixture',
  });
  env.join = (token = null) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, { type: 'hello', token });
    return c;
  };
  env.last = (c, type = 'welcome') => env.sent.get(c).filter((m) => m.type === type).at(-1);
  env.leave = (c) => env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'leave' })));
  return env;
}

test('the protocol carries leave with no fields', () => {
  assert.deepEqual(parseClientMessage('{"type":"leave","side":1}'), { type: 'leave' });
});

test('alone while waiting: the lobby is open again at once', () => {
  const env = setup();
  const a = env.join();
  env.lobby.message(a, { type: 'play' });
  assert.equal(env.lobby.state, 'waiting');
  env.leave(a);
  assert.equal(env.lobby.state, 'idle');
  assert.deepEqual(env.lobby.seats, [null, null]);
  assert.deepEqual(env.last(a), { type: 'welcome', token: env.last(a).token, side: null, state: 'idle', level: null });
});

test('against the computer (Play the computer): the match is cleared and logged as left', () => {
  const env = setup();
  const a = env.join();
  env.lobby.message(a, { type: 'playBot' });
  assert.equal(env.lobby.state, 'playing');
  const watcher = env.join();
  assert.equal(env.last(watcher).state, 'full');
  env.leave(a);
  assert.equal(env.lobby.state, 'idle');
  assert.equal(env.lobby.match, null);
  assert.equal(env.games.at(-1).reason, 'left');
  assert.equal(env.last(a).state, 'idle');
  assert.equal(env.last(watcher).state, 'idle', 'the arena is free for anyone');
});

test('against a person while playing: the computer takes the side over, the other plays on and is told nothing', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.lobby.state, 'playing');
  const sideA = env.last(a).side, sideB = env.last(b).side;
  const tokenA = env.last(a).token;
  const before = env.sent.get(b).length;
  env.leave(a);
  assert.equal(env.lobby.state, 'playing', 'the match goes on');
  assert.equal(env.lobby.botSide, sideA);
  assert.ok(env.lobby.bot, 'the computer plays that side');
  const toB = env.sent.get(b).slice(before);
  assert.deepEqual(toB.map((m) => m.type), ['welcome'], 'only its standing again');
  assert.deepEqual(toB[0], { type: 'welcome', token: env.last(b).token, side: sideB, state: 'playing', level: 'fixture' }, 'the same welcome as before: nothing about a computer');
  assert.equal(env.last(a).side, null);
  assert.equal(env.last(a).state, 'idle', 'the leaver is back on the start screen (an open bot match: Play is open)');
  // the leaver's token is not seated again by a new connection
  const again = env.join(tokenA);
  assert.equal(env.last(again).side, null);
  for (let i = 0; i < 30 * 5; i++) env.lobby.step();
  assert.ok(env.lobby.match.tanks.some((t) => t.side === sideA && (t.dest || t.target !== null)), 'the computer gives orders');
});

test('against a person on the end screen: the computer is ready for the rematch; one that was asked starts', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  assert.equal(env.lobby.state, 'ended');
  env.leave(a);
  assert.equal(env.lobby.state, 'ended');
  assert.equal(env.last(b).state, 'ended');
  const sideB = env.last(b).side;
  assert.deepEqual(env.last(b).rematch.filter((x, i) => i !== sideB), [true], 'the other side shows as ready, as a person who asked');
  env.lobby.message(b, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing', 'the rematch starts against the computer');
  assert.equal(env.last(b).state, 'playing');

  // the other player had asked already: leaving starts the rematch at once
  const env2 = setup();
  const c = env2.join(), d = env2.join();
  env2.lobby.message(c, { type: 'play' });
  env2.lobby.message(d, { type: 'play' });
  env2.lobby.match.result = { winner: 0, reason: 'base' };
  env2.lobby.step();
  env2.lobby.message(d, { type: 'rematch' });
  env2.leave(c);
  assert.equal(env2.lobby.state, 'playing');
  assert.equal(env2.last(c).side, null);
});

test('a visitor\'s leave changes nothing', () => {
  const env = setup();
  const a = env.join(), b = env.join(), v = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  env.leave(v);
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, null);
  assert.equal(env.last(v).state, 'full');
});
