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
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';

import { fixtureLevel } from '../tools/level_fixture.js';

// A welcome without its `players` (issue #109: both seats' names and avatars, checked in tests/profile.test.js): the standing alone.
const standing = (m) => { const { players, ...rest } = m; return rest; };

const level = fixtureLevel();

function setup({ botWait = 15 } = {}) {
  const env = { t: 0, sent: new Map(), games: [] };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: () => createMatch(level, buildNavGrid(level), { mode: 'duel', opening: false, seed: 1 }),
    random: () => 0, now: () => env.t, send, botWait, createBot: (side) => createBot(side, { seed: 1 }), gameLog: (r) => env.games.push(r), defaultLevel: 'fixture',
    hasLevel: (name) => name === 'fixture' || name === 'other', // a second name for the rematch-level case (createMatch ignores it)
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
  assert.deepEqual(standing(env.last(a)), { type: 'welcome', token: env.last(a).token, side: null, state: 'idle', level: null, protocol: PROTOCOL_VERSION });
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
  assert.deepEqual(standing(toB[0]), { type: 'welcome', token: env.last(b).token, side: sideB, state: 'playing', level: 'fixture', protocol: PROTOCOL_VERSION }, 'the same welcome as before: nothing about a computer');
  assert.equal(env.last(a).side, null);
  assert.equal(env.last(a).state, 'full', 'the leaver watches this match: no Play that would take it back');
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
  assert.equal(env.lobby.nextLevel, null, 'leaving names no rematch island');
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

/** Two players in a match; returns {env, a, b, sideA, tokenA}. */
function duel() {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  return { env, a, b, sideA: env.last(a).side, tokenA: env.last(a).token };
}

test('the leaver cannot return to that match: Play, Play the computer, Rematch and a reconnect keep it out', () => {
  const { env, a, b, sideA, tokenA } = duel();
  const m = env.lobby.match;
  env.leave(a);
  for (const type of ['play', 'playBot', 'rematch']) {
    env.lobby.message(a, { type });
    assert.equal(env.last(a).side, null, type);
    assert.equal(env.last(a).state, 'full', `${type}: still watching`);
    assert.equal(env.lobby.botSide, sideA, `${type}: the computer keeps the side`);
    assert.equal(env.lobby.match, m, 'the same match goes on');
  }
  // the same token on a new connection (a reload): not seated, watching, and its Play changes nothing
  env.lobby.close(a);
  const again = env.join(tokenA);
  assert.equal(env.last(again).side, null);
  assert.equal(env.last(again).state, 'full');
  env.lobby.message(again, { type: 'playBot' });
  assert.equal(env.last(again).side, null);
  assert.equal(env.lobby.botSide, sideA);
  assert.equal(env.last(b).state, 'playing', 'the other player plays on');
});

test('another visitor may still take the computer\'s side over; the leaver may not', () => {
  const { env, a, sideA } = duel();
  const v = env.join();
  env.leave(a);
  assert.equal(env.last(v).state, 'idle', 'the open bot seat, as after the wait');
  env.lobby.message(a, { type: 'play' });
  assert.equal(env.lobby.botSide, sideA);
  env.lobby.message(v, { type: 'play' });
  assert.equal(env.last(v).side, sideA, 'the visitor took it');
  assert.equal(env.lobby.botSide, null);
});

test('once the match ends the leaver gets the normal start screen again', () => {
  const { env, a, b } = duel();
  env.leave(a);
  assert.equal(env.last(a).state, 'full');
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  assert.equal(env.lobby.state, 'ended');
  assert.equal(env.last(a).state, 'idle', 'the match is over: the takeover rule holds for it again');
  assert.equal(env.last(b).state, 'ended');
});

test('a new match clears the leavers: a leave on the end screen, then the rematch', () => {
  const { env, a, b } = duel();
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  env.leave(a);
  assert.equal(env.last(a).state, 'full', 'watching the end screen it left');
  env.lobby.message(b, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.last(a).state, 'idle', 'a new match against the computer: the seat is open to a takeover again');
});

test('a leave on the end screen leaves the rematch island to the other player\'s ask', () => {
  const { env, a, b } = duel();
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  env.leave(a);
  env.lobby.message(b, { type: 'rematch', level: 'other' });
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.level, 'other', 'the person\'s ask named it, not the computer\'s ready flag');
});

test('the game log says how the match started and who left when', () => {
  const { env, a, b, sideA } = duel();
  for (let i = 0; i < 30; i++) env.lobby.step();
  env.leave(a);
  env.lobby.match.result = { winner: 1 - sideA, reason: 'base' };
  env.lobby.step();
  const row = env.games.at(-1);
  assert.equal(row.mode, 'online', 'it started as a match of two people');
  assert.equal(row.sides[sideA].leftAt, 1);
  assert.equal(row.sides[sideA].player, 'bot', 'the computer finished it');
  assert.equal(row.sides[1 - sideA].leftAt, null);
  // both leave: cleared, one line, reason left
  const d = duel();
  const n = d.env.games.length;
  d.env.leave(d.a); d.env.leave(d.b);
  assert.equal(d.env.lobby.state, 'idle');
  assert.equal(d.env.games.length, n + 1);
  assert.equal(d.env.games.at(-1).reason, 'left');
  assert.equal(d.env.games.at(-1).mode, 'online');
  assert.ok(d.env.games.at(-1).sides.every((x) => x.leftAt !== null));
});

test('leave edge cases: before hello, twice, from a second connection of the same token, in the level-change hold', () => {
  const env = setup();
  const c = {};
  env.sent.set(c, []);
  env.lobby.open(c);
  env.leave(c);
  assert.equal(env.sent.get(c).length, 0, 'nothing before hello');
  const { env: e2, a, tokenA } = duel();
  const a2 = e2.join(tokenA);
  assert.equal(e2.last(a2).side, e2.last(a).side);
  e2.leave(a); e2.leave(a); e2.leave(a2);
  assert.equal(e2.lobby.state, 'playing');
  assert.equal(e2.last(a2).side, null);
  assert.equal(e2.last(a2).state, 'full');
  const { env: e3, a: a3, b: b3 } = duel();
  e3.lobby.match.result = { winner: 0, reason: 'base' };
  e3.lobby.step();
  e3.lobby.message(a3, { type: 'rematch' }); e3.lobby.message(b3, { type: 'rematch' });
  e3.leave(a3);
  for (let i = 0; i < 5; i++) e3.lobby.step();
  assert.equal(e3.lobby.state, 'playing');
});

test('stress: random plays, leaves and rematches never seat one token twice or seat a leaver in its match', () => {
  const env = setup();
  const cs = [env.join(), env.join(), env.join()];
  const ops = ['play', 'playBot', 'leave', 'rematch'];
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const c = cs[Math.floor(r() * 3)];
    const m = env.lobby.match;
    const wasLeaver = env.last(c)?.state === 'full' && env.lobby.botSide !== null && !env.lobby.closed;
    env.lobby.message(c, { type: ops[Math.floor(r() * 4)] });
    if (wasLeaver && env.lobby.match === m && m && env.lobby.state === 'playing') assert.equal(env.last(c).side, null);
    if (r() < 0.05 && env.lobby.match && env.lobby.state === 'playing') env.lobby.match.result = { winner: 0, reason: 'base' };
    env.lobby.step(); env.t += 0.5; env.lobby.tick();
    const s = env.lobby.seats;
    if (s[0] && s[1] && !s[0].bot && !s[1].bot) assert.notEqual(s[0].token, s[1].token);
  }
});
