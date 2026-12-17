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
import { hqMatch } from './helpers/hq.js';

// A welcome without its `players` (issue #109: both seats' names and avatars, checked in tests/profile.test.js): the standing alone.
const standing = (m) => { const { players, ...rest } = m; return rest; };

const level = fixtureLevel();

function setup({ botWait = 15, ...more } = {}) {
  const env = { t: 0, sent: new Map(), games: [] };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    random: () => 0, now: () => env.t, send, botWait, createBot: (side) => createBot(side, { seed: 1 }), gameLog: (r) => env.games.push(r), defaultLevel: 'fixture',
    hasLevel: (name) => name === 'fixture' || name === 'other', // a second name for the rematch-level case (createMatch ignores it)
    ...more,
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

test('against a person while playing: a loss for the leaver, the other side wins with reason left and gets the end screen (#176)', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.lobby.state, 'playing');
  const sideA = env.last(a).side, sideB = env.last(b).side;
  const tokenA = env.last(a).token;
  for (let i = 0; i < 30; i++) env.lobby.step();
  const before = env.sent.get(b).length;
  env.leave(a);
  assert.equal(env.lobby.state, 'ended', 'the match is over at once');
  assert.deepEqual(env.lobby.match.result, { winner: sideB, reason: 'left' });
  const toB = env.sent.get(b).slice(before);
  const snap = toB.find((m) => m.type === 'snap');
  assert.ok(snap, 'the other player is sent the result');
  assert.ok(snap.events.some((e) => e.type === 'ended' && e.winner === sideB && e.reason === 'left'));
  assert.equal(env.last(b).state, 'ended');
  assert.equal(env.last(b).side, sideB);
  assert.equal(env.lobby.botSide, sideA, 'the computer takes the empty seat, ready for the rematch');
  assert.equal(env.last(a).side, null);
  assert.equal(env.last(a).state, 'full', 'the leaver watches the end screen, never its seat back');
  const again = env.join(tokenA);
  assert.equal(env.last(again).side, null);
  env.lobby.message(a, { type: 'rematch' });
  assert.equal(env.lobby.state, 'ended', 'the leaver cannot start a rematch');
  env.lobby.message(b, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing', 'the other player\'s ask starts it against the computer');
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

/** A duel on its end screen (result set by the rules), for the leave cases that need a match that goes on. */
function endedDuel() {
  const d = duel();
  d.env.lobby.match.result = { winner: 0, reason: 'base' };
  d.env.lobby.step();
  return d;
}

test('the leaver cannot return to that match: Play, Play the computer, Rematch and a reconnect keep it out', () => {
  const { env, a, b, sideA, tokenA } = endedDuel();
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
  assert.equal(env.last(b).state, 'ended', 'the other player keeps the end screen');
});

test('another visitor may still take the computer\'s side over from the end screen; the leaver may not', () => {
  const { env, a, sideA } = endedDuel();
  const v = env.join();
  env.leave(a);
  env.lobby.message(a, { type: 'rematch' });
  assert.equal(env.lobby.botSide, sideA);
  env.lobby.message(v, { type: 'rematch' });
  assert.equal(env.last(v).side, sideA, 'the visitor took it');
  assert.equal(env.lobby.botSide, null);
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

test('the game log says how the match started and who left when, and that the leaver lost', () => {
  const { env, a, sideA } = duel();
  for (let i = 0; i < 30; i++) env.lobby.step();
  env.leave(a);
  const row = env.games.at(-1);
  assert.equal(row.mode, 'online', 'it started as a match of two people');
  assert.equal(row.reason, 'left');
  assert.equal(row.winner, 1 - sideA);
  assert.equal(row.sides[sideA].leftAt, 1);
  assert.equal(row.sides[1 - sideA].leftAt, null);
  assert.equal(row.sides[sideA].player, 'human', 'a person played it to the end of the log line');
  assert.equal(env.games.length, 1, 'one line, not again when the rematch or the end follows');
  // both leave: the first ends it, the second (end screen) clears the lobby with no second line
  const d = duel();
  d.env.leave(d.a); d.env.leave(d.b);
  assert.equal(d.env.lobby.state, 'idle');
  assert.equal(d.env.games.length, 1);
  assert.equal(d.env.games.at(-1).reason, 'left');
  assert.equal(d.env.games.at(-1).mode, 'online');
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
  assert.equal(e2.lobby.state, 'ended');
  assert.equal(e2.last(a2).side, null);
  assert.equal(e2.last(a2).state, 'full');
  const { env: e3, a: a3, b: b3 } = duel();
  e3.lobby.match.result = { winner: 0, reason: 'base' };
  e3.lobby.step();
  e3.lobby.message(a3, { type: 'rematch' }); e3.lobby.message(b3, { type: 'rematch' });
  e3.leave(a3);
  for (let i = 0; i < 5; i++) e3.lobby.step();
  assert.equal(e3.lobby.state, 'ended', 'a leave in the hold ends the new match as a loss, too');
  assert.equal(e3.lobby.held, false, 'and ends the hold');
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

// --- what a room of the player journey asks of a lobby (#269, server/journey/manager.js) ---

test('onEnd once per match, after everybody was told: a result, a leave against a person, a leave against the computer, abandoned', () => {
  const ends = [];
  const env = setup({ onEnd: (e) => ends.push([e.result, e.left, e.match.stats.length, env.lobby.state]) });
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.leave(a); // only waiting: no match
  assert.deepEqual(ends, []);
  for (const c of [a, b]) env.lobby.message(c, { type: 'play' });
  env.leave(b);
  assert.deepEqual(ends, [[{ winner: 0, reason: 'left' }, 1, 2, 'ended']]);
  env.leave(a); // on the end screen: over already
  assert.equal(ends.length, 1);
  env.lobby.message(a, { type: 'playBot' });
  env.leave(a);
  assert.deepEqual(ends[1], [null, 0, 2, 'idle']);
  env.lobby.message(a, { type: 'playBot' });
  env.lobby.match.result = { winner: 1, reason: 'base' };
  env.lobby.step();
  env.lobby.step();
  assert.deepEqual(ends[2], [{ winner: 1, reason: 'base' }, null, 2, 'ended']);
  const alone = setup({ abandonTime: 5, onEnd: (e) => ends.push([e.result, e.left]) });
  const c = alone.join();
  alone.lobby.message(c, { type: 'playBot' });
  alone.lobby.close(c);
  alone.t = 6;
  alone.lobby.tick();
  assert.deepEqual(ends[3], [null, null]);
  assert.equal(ends.length, 4);
});

test('abandonTime null: the match goes on without its players; botProfile is the name the other side shows', () => {
  const env = setup({ abandonTime: null, botProfile: { name: 'Kestrel_77', avatar: 3 } });
  const a = env.join();
  env.lobby.message(a, { type: 'playBot' });
  assert.deepEqual(env.last(a).players[1], { name: 'Kestrel_77', avatar: 3 });
  env.lobby.close(a);
  env.t = 1e6;
  env.lobby.tick();
  assert.equal(env.lobby.state, 'playing');
});
