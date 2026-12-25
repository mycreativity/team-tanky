// The lobby and the computer opponent (server/lobby.js with src/sim/bot.js), on an injected
// clock and the open fixture: the wait, the ?bot=now hook, a second player before the wait
// is over, rematch, a second player taking over the bot's side (playing and ended), leaving,
// and that nothing a player receives tells a bot match from a match against a person.

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage, PROTOCOL_VERSION } from '../src/net/protocol.js';
import { RULES } from '../src/sim/rules.js';
import { extensionSpot } from '../src/sim/structures.js';
import { fixtureLevel } from '../tools/level_fixture.js';

import { createTank, SIM_DT } from '../src/sim/drive.js';
import { hqMatch, killHq } from './helpers/hq.js';

// A welcome without its `players` (issue #109: both seats' names and avatars, checked in tests/profile.test.js): the standing alone.
const standing = (m) => { const { players, ...rest } = m; return rest; };

const level = fixtureLevel();
const WAIT = 15;

/** A lobby with the bot after WAIT seconds, on the clock env.t. */
function setup({ botWait = WAIT, makeBot = (side) => createBot(side, { seed: 1 }), newToken, random = () => 0 } = {}) {
  const env = { t: 0, sent: new Map(), logs: [], games: [] };
  const send = (conn, msg) => { env.sent.get(conn)?.push(msg); return true; };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    random, now: () => env.t, send, botWait, createBot: makeBot, log: (text) => env.logs.push(text), gameLog: (r) => env.games.push(r), defaultLevel: 'fixture',
    ...(newToken ? { newToken } : {}),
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
  /** Tank `id`'s route as connection `c` was last told it: a full's `routes`, or a snap's `routesChanged` (only sent on a change, issue #114). */
  env.route = (c, id) => env.sent.get(c).map((m) => (m.type === 'full' ? m.routes : m.routesChanged)?.[id]).filter((r) => r !== undefined).at(-1);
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
  assert.deepEqual(Object.keys(waiting).sort(), ['level', 'players', 'protocol', 'side', 'state', 'token', 'type'], 'the waiting welcome carries nothing about a bot');
  assert.equal(waiting.players[1], null, 'the free seat is empty');
  env.at(1 + WAIT - 0.1);
  assert.equal(env.lobby.state, 'waiting', 'not before the wait is over');
  assert.equal(env.lobby.bot, null);
  env.at(1 + WAIT);
  assert.equal(env.lobby.state, 'playing');
  assert.equal(env.lobby.botSide, 1, 'the bot takes the free side');
  assert.equal(env.lobby.seats[1].bot, true);
  const w = env.last(a);
  assert.deepEqual(standing(w), { type: 'welcome', token: env.token(a), side: 0, state: 'playing', level: 'fixture', protocol: PROTOCOL_VERSION }, 'the same welcome as against a person');
  const full = env.last(a, 'full');
  assert.equal(full.side, 0);
  assert.ok(!('bot' in full), 'the full state says nothing about a bot');
  // The bot plays: after a few seconds its tanks have routes; snaps go to the player alone.
  for (let i = 0; i < 30 * 6; i++) env.lobby.step();
  assert.ok(env.lobby.match.tanks.some((t) => t.side === 1 && (t.dest || t.target !== null)), 'the bot gave orders');
  assert.ok(env.lobby.bot.stats.orders > 0);
  const snap = env.last(a, 'snap');
  const ON_CHANGE = ['scorch', 'routesChanged', 'structures', 'build']; // scorch: only when the list grew (#294); the others only when they changed for this connection (issue #114)
  assert.deepEqual(Object.keys(snap).filter((k) => !ON_CHANGE.includes(k)).sort(), ['events', 'ghosts', 'money', 'rate', 'shells', 'stamps', 't', 'tanks', 'time', 'type']);
  for (const m of env.sent.get(a)) for (const id of Object.keys(m.routes ?? m.routesChanged ?? {})) assert.equal(env.lobby.match.tanks.find((t) => t.id === Number(id)).side, 0, 'own routes only');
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

/** A lobby with player a in a bot match that has run `seconds`, the bot's tanks under way. */
function botMatch(seconds = 8, opts = {}) {
  const env = setup(opts);
  const a = env.join();
  env.lobby.message(a, { type: 'play' });
  env.at(WAIT);
  assert.equal(env.lobby.botSide, 1);
  for (let i = 0; i < Math.round(seconds * 30); i++) env.lobby.step();
  return { env, a };
}

test('takeover during play: a second player\'s Play takes the bot\'s side at once, tanks as they are, orders cleared', () => {
  const { env, a } = botMatch(3.5) // the muster point is near the base now: the tanks are there after about 5 s;
  const m = env.lobby.match;
  const before = new Map(m.tanks.filter((t) => t.side === 1).map((t) => [t.id, { x: t.x, z: t.z }]));
  assert.ok(m.tanks.some((t) => t.side === 1 && (t.path || t.target !== null)), 'the bot\'s tanks had orders');
  const viper = m.tanks.find((t) => t.side === 1), other = m.tanks.find((t) => t.side === 0); viper.mark = { x: 1, z: 1, until: Infinity }; other.mark = { x: 2, z: 2, until: Infinity }; // shots waiting at a contact (radar.js, #401)
  const driver = env.lobby.bot;
  const b = env.join();
  assert.deepEqual(standing(env.last(b)), { type: 'welcome', token: env.token(b), side: null, state: 'idle', level: 'fixture', protocol: PROTOCOL_VERSION }, 'Play is open to a visitor during a bot match');
  const aMsgs = env.sent.get(a).length;
  env.lobby.message(b, { type: 'play' });
  assert.ok(env.lobby.match === m, 'the same match goes on');
  assert.equal(env.lobby.botSide, null);
  assert.equal(env.lobby.bot, null, 'the bot stops');
  assert.equal(viper.mark, null, 'its waiting shot at a contact too'); assert.ok(other.mark, 'not one of the other side'); other.mark = null;
  assert.equal(env.lobby.state, 'playing');
  assert.deepEqual(standing(env.last(b)), { type: 'welcome', token: env.token(b), side: 1, state: 'playing', level: 'fixture', protocol: PROTOCOL_VERSION });
  const full = env.last(b, 'full');
  assert.equal(full.side, 1);
  for (const t of m.tanks.filter((k) => k.side === 1)) {
    const p = before.get(t.id);
    assert.ok(Math.hypot(t.x - p.x, t.z - p.z) < 1e-9, 'tanks where they were');
    assert.ok(t.path === null && t.dest === null && t.target === null, 'orders cleared');
  }
  assert.equal(env.sent.get(a).length, aMsgs, 'the first player is told nothing new');
  // The bot never orders again: its old driver is not stepped; side 1's tanks stay put
  // until b orders them, and b's orders work.
  const orders = driver.stats.orders;
  for (let i = 0; i < 30 * 5; i++) env.lobby.step();
  assert.equal(driver.stats.orders, orders, 'no bot order after the takeover');
  for (const t of m.tanks.filter((k) => k.side === 1 && k.hp > 0)) assert.ok(t.path === null && t.target === null, `tank ${t.id} has no order from a bot`);
  const ids = m.tanks.filter((t) => t.side === 1 && t.hp > 0).map((t) => t.id);
  env.lobby.message(b, { type: 'move', ids: [ids[0]], x: 300, z: 141 });
  env.lobby.step();
  assert.ok(m.tanks.find((t) => t.id === ids[0]).dest, 'the newcomer orders side 1');
  for (let i = 0; i < 4; i++) env.lobby.step();
  assert.ok(env.sent.get(b).filter((x) => x.type === 'snap').some((x) => x.routesChanged?.[ids[0]]?.dest), 'and gets its routes: the ordered one in a snap');
  assert.equal(env.route(b, ids[0]) !== undefined, true);
  // A third visitor now: both seats are players.
  const v = env.join();
  assert.equal(env.last(v).state, 'full');
  env.lobby.message(v, { type: 'play' });
  assert.equal(env.last(v).state, 'full');
});

test('takeover after a bot match ended: Play (or Rematch) replaces the bot, then a rematch needs both', () => {
  for (const how of ['play', 'rematch']) {
    const { env, a } = botMatch(2);
    end(env.lobby, 1);
    const b = env.join();
    assert.equal(env.last(b).state, 'idle');
    env.lobby.message(b, { type: how });
    assert.equal(env.lobby.botSide, null);
    assert.equal(env.lobby.state, 'ended');
    assert.deepEqual(standing(env.last(b)), { type: 'welcome', token: env.token(b), side: 1, state: 'ended', rematch: [false, false], level: 'fixture', nextLevel: null, protocol: PROTOCOL_VERSION });
    assert.ok(env.last(b, 'full').result, 'the full state with the result');
    const m = env.lobby.match;
    env.lobby.message(a, { type: 'rematch' });
    assert.ok(env.lobby.match === m, 'no new match on one ask: the other side is a player now');
    assert.deepEqual(env.last(b).rematch, [true, false]);
    env.lobby.message(b, { type: 'rematch' });
    assert.ok(env.lobby.match !== m);
    assert.equal(env.lobby.state, 'playing');
    assert.equal(env.lobby.botSide, null, 'a match of two players');
    assert.equal(env.lobby.bot, null);
  }
});

test('after a takeover the first player reconnects to its side, and so does the newcomer; leaving needs both gone', () => {
  const { env, a } = botMatch(4);
  const tokenA = env.token(a);
  const b = env.join();
  const tokenB = env.token(b);
  env.lobby.message(b, { type: 'play' });
  env.t = 100;
  env.lobby.close(a);
  env.lobby.close(b);
  const a2 = env.join(tokenA), b2 = env.join(tokenB);
  assert.equal(env.last(a2).side, 0);
  assert.equal(env.last(b2).side, 1);
  assert.equal(env.last(a2, 'full').side, 0);
  assert.equal(env.last(b2, 'full').side, 1);
  env.lobby.close(a2);
  env.at(100 + RULES.abandonTime + 5);
  assert.equal(env.lobby.state, 'playing', 'b is still there');
});

test('a visitor during a bot match gets no state and no hello token can claim the bot\'s seat', () => {
  const { env } = botMatch(1);
  const v = env.join(); // a hello with token null: a fresh token, no side
  assert.ok(env.token(v));
  assert.equal(env.last(v).side, null);
  for (const token of ['nullnull', 'bot-seat-1']) {
    const w = env.join(token);
    assert.equal(env.last(w).side, null);
  }
  // Even a connection whose token came out null (the bot seat's own token) gets no side.
  let made = 0;
  const odd = botMatch(1, { newToken: () => (made++ === 0 ? 'first-player-token' : null) }).env;
  const n = odd.join(null);
  assert.equal(odd.last(n).side, null, 'the bot seat is matched by its flag, never by a token');
  const ids = env.lobby.match.tanks.filter((t) => t.side === 1).map((t) => t.id);
  env.lobby.message(v, { type: 'move', ids, x: 300, z: 141 });
  for (let i = 0; i < 4; i++) env.lobby.step();
  assert.equal(env.sent.get(v).filter((m) => m.type === 'snap' || m.type === 'full').length, 0, 'no match state before taking the seat');
  assert.equal(env.lobby.botSide, 1, 'an order is no Play: the bot keeps its seat');
});

test('a bot that throws is dropped and logged once; the match keeps stepping and snapping, and the seat can be taken', () => {
  let thinks = 0;
  const makeBot = (side) => ({ side, decisions: 0, report() {}, think() { thinks++; throw new Error('bot bug'); } });
  const { env, a } = botMatch(0, { makeBot });
  const m = env.lobby.match;
  const t0 = m.time, snaps0 = env.sent.get(a).filter((x) => x.type === 'snap').length;
  for (let i = 0; i < 90; i++) env.lobby.step();
  assert.equal(thinks, 1, 'thought once, then dropped');
  assert.equal(env.logs.length, 1, 'logged once');
  assert.match(env.logs[0], /bot stopped: .*bot bug/);
  assert.equal(env.lobby.bot, null);
  assert.ok(m.time - t0 > 89 * 1 / 30 - 1e-6, 'the match stepped every time');
  assert.ok(env.sent.get(a).filter((x) => x.type === 'snap').length - snaps0 >= 44, 'and snapped');
  assert.equal(env.lobby.state, 'playing');
  // The seat is still the bot's (idle tanks), open to a second player.
  const b = env.join();
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.last(b).side, 1);
});

test('takeover while the first player is away: the newcomer takes the bot\'s side, the first comes back to its own', () => {
  const { env, a } = botMatch(3);
  const tokenA = env.token(a);
  env.t = 50;
  env.lobby.close(a); // a locked phone
  const m = env.lobby.match;
  const b = env.join();
  assert.equal(env.last(b).state, 'idle');
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.last(b).side, 1, 'the takeover does not wait for the first player');
  assert.equal(env.lobby.botSide, null);
  for (let i = 0; i < 60; i++) env.lobby.step();
  const a2 = env.join(tokenA);
  assert.deepEqual(standing(env.last(a2)), { type: 'welcome', token: tokenA, side: 0, state: 'playing', level: 'fixture', protocol: PROTOCOL_VERSION });
  assert.ok(env.lobby.match === m, 'back into the same match, now against the newcomer');
  assert.equal(env.last(a2, 'full').side, 0);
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

test('both players and a page reconnecting at the end read the same statistics with the result', () => {
  const env = setup();
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  assert.equal(env.lobby.state, 'playing');
  const m = env.lobby.match;
  m.stats[0].shots = 7; m.stats[0].hits = 3; m.stats[1].shots = 5; // as if they had fought
  m.time = RULES.matchTime - 0.05; // the clock runs out within a few steps
  for (let i = 0; i < 5 && env.lobby.state === 'playing'; i++) env.lobby.step();
  assert.equal(env.lobby.state, 'ended');
  const endedOf = (c) => env.sent.get(c).filter((msg) => msg.type === 'snap').flatMap((s) => s.events).find((e) => e.type === 'ended');
  const sa = endedOf(a).stats, sb = endedOf(b).stats;
  assert.ok(sa && sa[0].shots === 7 && sa[0].hits === 3 && sa[1].shots === 5, JSON.stringify(sa));
  assert.deepEqual(sb, sa, 'the same numbers for both players');
  const a2 = env.join(env.token(a)); // a reconnect on the end screen
  assert.deepEqual(env.last(a2, 'full').stats, sa);
});

test('random side: first player by random(), second the other, bot the free side, reconnect keeps it', () => {
  for (const [r, first] of [[0.49, 0], [0.5, 1]]) {
    const env = setup({ random: () => r });
    const a = env.join();
    env.lobby.message(a, { type: 'play' });
    assert.equal(env.last(a).side, first);
    const b = env.join();
    env.lobby.message(b, { type: 'play' });
    assert.equal(env.lobby.state, 'playing');
    assert.equal(env.last(a).side, first);
    assert.equal(env.last(b).side, 1 - first);
    env.lobby.close(a);
    const a2 = env.join(env.token(a));
    assert.equal(env.last(a2).side, first, 'a reconnect keeps its side');
    assert.equal(env.last(a2, 'full').side, first);
  }
  for (const [r, first] of [[0.1, 0], [0.9, 1]]) {
    const env = setup({ random: () => r });
    const a = env.join();
    env.lobby.message(a, { type: 'play' });
    env.at(WAIT);
    assert.equal(env.lobby.state, 'playing');
    assert.equal(env.lobby.botSide, 1 - first);
    assert.equal(env.last(a).side, first);
    assert.deepEqual(env.lobby.seats.map((x) => !!x), [true, true]);
  }
});

test('a bot match on fixtureLevel reaches a result within matchTime + 1 s without errors', () => {
  const env = setup();
  const a = env.join();
  env.at(0);
  env.lobby.message(a, { type: 'play' });
  env.at(WAIT);
  assert.equal(env.lobby.state, 'playing');
  const m = env.lobby.match;
  for (let i = 0; i < Math.round((RULES.matchTime + 1) * 30) && env.lobby.state === 'playing'; i++) env.lobby.step();
  assert.equal(env.lobby.state, 'ended', 'the match has a result by the clock');
  assert.ok(m.time <= RULES.matchTime + 1);
  assert.deepEqual(env.logs, [], 'the bot did not throw');
  assert.ok(m.stats[env.lobby.botSide].bought > 0, 'the bot bought units');
});

test('closed computer match (playBot): visitor is told full, Play/playBot/rematch never take the seat, the owner returns', () => {
  const env = setup({ botWait: null });
  const a = env.join('owner');
  env.lobby.message(a, { type: 'playBot' });
  assert.equal(env.lobby.state, 'playing');
  const v = env.join();
  assert.equal(env.last(v).state, 'full', 'a visitor is told full, not idle');
  for (const type of ['play', 'playBot', 'rematch']) {
    env.lobby.message(v, { type });
    assert.equal(env.lobby.botSide, 1, `${type} leaves the bot's seat`);
    assert.equal(env.last(v).side, null);
    assert.equal(env.last(v).state, 'full');
  }
  end(env.lobby);
  assert.equal(env.last(v).state, 'full', 'also on the end screen');
  for (const type of ['play', 'playBot', 'rematch']) {
    env.lobby.message(v, { type });
    assert.equal(env.lobby.botSide, 1);
    assert.equal(env.last(v).side, null);
  }
  env.lobby.message(a, { type: 'rematch' });
  assert.equal(env.lobby.state, 'playing', 'the owner\'s rematch is still a computer match');
  assert.equal(env.lobby.botSide, 1);
  env.lobby.message(v, { type: 'play' });
  assert.equal(env.lobby.botSide, 1, 'still closed after the rematch');
  const back = env.join('owner');
  assert.equal(env.last(back).side, 0, 'the owner reconnects to its side');
  assert.equal(env.last(back).state, 'playing');
});

test('closed flag resets: an auto-bot match after a cleared closed one is open to takeover', () => {
  const env = setup();
  const a = env.join('o1');
  env.lobby.message(a, { type: 'playBot' });
  env.lobby.close(a);
  env.at(RULES.abandonTime + 1);
  assert.equal(env.lobby.state, 'idle');
  const b = env.join('o2');
  env.lobby.message(b, { type: 'play' });
  env.at(env.t + WAIT);
  assert.equal(env.lobby.botSide !== null, true);
  const v = env.join();
  assert.equal(env.last(v).state, 'idle');
  env.lobby.message(v, { type: 'play' });
  assert.equal(env.lobby.botSide, null, 'the auto-bot seat is taken over');
  assert.equal(env.last(v).side, 1 - env.last(b).side);
});

test('a finished match calls the game log once with its shape; an abandoned one logs reason abandoned', () => {
  const env = setup();
  const a = env.join();
  env.lobby.message(a, { type: 'playBot', level: 'fixture' });
  env.lobby.match.stats[0].boughtBy.light = 2;
  env.lobby.match.stats[0].spent = 200;
  killHq(env.lobby.match, 1); // before the result: after it no HQ takes damage any more (#355)
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  assert.equal(env.games.length, 1);
  const g = env.games[0];
  assert.equal(g.mode, 'computer');
  assert.deepEqual([g.level, g.seed, g.winner, g.reason, g.sides[1].hq], ['fixture', 1, 0, 'base', 0]);
  assert.deepEqual(g.sides.map((s) => s.hqState), ['standing', 'fallen']);
  assert.deepEqual(g.sides.map((s) => s.player), ['human', 'bot']);
  assert.deepEqual(g.sides[0].bought, { light: 2, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, airdefence: 0, atgm: 0, uav: 0, laser: 0, bomber: 0, radar: 0, raider: 0, picket: 0, superheavy: 0 });
  assert.equal(g.sides[0].spent, 200);
  assert.ok(!Number.isNaN(Date.parse(g.ended)));
  env.lobby.close(a);
  env.games.length = 0;
  env.at(1000);
  assert.equal(env.games.length, 0, 'an ended match is not logged again');
  const b = env.join();
  env.lobby.message(b, { type: 'playBot', level: 'fixture' });
  env.lobby.close(b);
  env.at(2000 + RULES.abandonTime + 1);
  assert.equal(env.games.length, 1);
  assert.deepEqual([env.games[0].reason, env.games[0].winner], ['abandoned', null]);
});

test('fog of war: each player is sent only its own tanks and what its side sees, in snaps and in a reconnect full state', () => {
  const env = setup({ botWait: null });
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  const m = env.lobby.match;
  const side = (c) => env.last(c).side;
  const idsOf = (msg) => msg.tanks.map((t) => t[0]).sort((p, q) => p - q);
  const mine = (s) => m.tanks.filter((t) => t.side === s).map((t) => t.id).sort((p, q) => p - q);
  env.lobby.step(); env.lobby.step();
  assert.deepEqual(idsOf(env.last(a, 'snap')), mine(side(a)), 'a sees only its own');
  assert.deepEqual(idsOf(env.last(b, 'snap')), mine(side(b)));
  assert.deepEqual(idsOf(env.last(env.join(env.token(a)), 'full')), mine(side(a)), 'a reconnect is filtered too');
  // one of b's tanks drives up to a's: now a is sent it
  const enemy = m.tanks.find((t) => t.side !== side(a));
  const own = m.tanks.find((t) => t.side === side(a));
  Object.assign(enemy, { x: own.x + 20, z: own.z, prevX: own.x + 20, prevZ: own.z });
  env.lobby.step(); env.lobby.step();
  assert.ok(idsOf(env.last(a, 'snap')).includes(enemy.id), 'seen: sent');
  assert.ok(idsOf(env.last(b, 'snap')).includes(own.id), 'and the other way round');
});

test('fog of war: an attack order on a tank the side cannot see is refused', () => {
  const env = setup({ botWait: null });
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  const m = env.lobby.match;
  const sa = env.last(a).side;
  const own = m.tanks.find((t) => t.side === sa);
  const enemy = m.tanks.find((t) => t.side !== sa);
  Object.assign(enemy, { x: own.x + 900, z: own.z, prevX: own.x + 900, prevZ: own.z });
  env.lobby.message(a, { type: 'attack', ids: [own.id], target: enemy.id });
  env.lobby.step(); env.lobby.step();
  assert.equal(own.target ?? null, null, 'refused'); // a hidden target's route: tests/vision.test.js
});

test('the Scorpion over the lobby (story 01, issue #231): deploy is carried out, it fires by itself at a seen enemy, the enemy is sent the launcher only for the reveal, reload and wait in own routes only, the fire order is gone', () => {
  const env = setup({ botWait: null });
  const a = env.join(), b = env.join();
  env.lobby.message(a, parseClientMessage(JSON.stringify({ type: 'play' })));
  env.lobby.message(b, parseClientMessage(JSON.stringify({ type: 'play' })));
  const m = env.lobby.match, sa = env.last(a).side, sb = env.last(b).side;
  m.tanks = m.tanks.filter((t) => t.side === sb); // the enemy keeps its tanks at its base, far from the launcher
  const s = createTank({ id: m.nextId++, side: sa, kind: 'artillery', x: 240, z: 60 });
  m.tanks.push(s);
  const tuples = (c) => env.last(c, 'snap').tanks.filter((t) => t[0] === s.id);
  const say = (c, o) => env.lobby.message(c, parseClientMessage(JSON.stringify(o)));
  say(a, { type: 'deploy', ids: [s.id], on: true });
  for (let i = 0; i < Math.round((RULES.artillery.deployTime + 0.5) / SIM_DT); i++) env.lobby.step();
  assert.equal(s.deploy, 2, 'deployed over the wire');
  assert.equal(tuples(a)[0][10], 2, 'its own side sees deploy 2');
  assert.equal(tuples(b).length, 0, 'the enemy is not sent it');
  const own = env.route(a, s.id);
  assert.ok(own && 'reload' in own && 'wait' in own && !('fire' in own), 'reload and wait in own routes');
  assert.ok(!env.route(b, s.id), 'never in the enemy\'s');
  assert.equal(parseClientMessage(JSON.stringify({ type: 'fire', ids: [s.id], x: 340, z: 60 })), null, 'the fire order is gone');
  m.tanks.push(createTank({ id: m.nextId++, side: sa, kind: 'buggy', x: 310, z: 60 })); // a Hare spots the target
  const foe = createTank({ id: m.nextId++, side: sb, kind: 'heavy', x: 320, z: 60 });
  m.tanks.push(foe); // standing 80 m away
  let seen = false;
  for (let i = 0; i < 400 && !seen; i++) { env.lobby.step(); seen = tuples(b).length > 0; }
  assert.ok(seen && m.stats[sa].volleys === 1, 'its own volley reveals it to the enemy');
  assert.equal(tuples(b)[0][10], 2);
  for (let i = 0; i < Math.round((RULES.artillery.revealTime + 0.5) / SIM_DT); i++) env.lobby.step();
  assert.equal(tuples(b).length, 0, 'hidden again after the reveal');
});

test('#294 over the lobby: a place order starts the building at once and pays it, it rises by itself; an HQ or another side\'s money never', () => {
  const env = setup({ botWait: null });
  const a = env.join(), b = env.join();
  env.lobby.message(a, { type: 'play' });
  env.lobby.message(b, { type: 'play' });
  const m = env.lobby.match, side = env.last(a).side, hq = m.structures.find((k) => k.side === side && k.kind === 'hq'), to = side ? -1 : 1;
  assert.ok(hq && hq.built === 1, 'the HQ stands from the start');
  m.combat = false; m.money = [1e6, 1e6];
  env.lobby.message(a, parseClientMessage(JSON.stringify({ type: 'place', kind: 'hq', x: hq.x + to * 60, z: hq.z, dir: side * 2 })));
  const far = { kind: 'extWheeled', x: hq.x + to * 60, z: hq.z + 20, dir: side * 2 }, free = { kind: 'extWheeled', x: hq.x - to * 18, z: hq.z, dir: (side * 2 + 2) % 4 }; // behind it, its door away from it
  env.lobby.message(a, { type: 'place', ...far });
  env.lobby.step(); env.lobby.step(); // orders are carried out in a step
  assert.deepEqual(env.last(a, 'refused'), { type: 'refused', reason: 'far', place: 'extWheeled', x: far.x, z: far.z, dir: far.dir }, 'too far from its HQ (#400): the page gets its outline back there');
  assert.equal(m.money[1 - side], m.money[side], 'a refusal takes no money');
  assert.equal(m.structures.some((k) => k.kind === 'extWheeled'), false);
  env.sent.get(a).length = 0;
  env.lobby.message(a, parseClientMessage(JSON.stringify({ type: 'place', ...free })));
  env.lobby.step(); env.lobby.step();
  assert.equal(env.last(a, 'refused'), undefined);
  const ws = m.structures.find((k) => k.kind === 'extWheeled');
  assert.ok(ws && ws.side === side && ws.built < 1, 'started at once, no Mule');
  assert.ok(Math.abs(ws.x - free.x) <= 1 && Math.abs(ws.z - free.z) <= 1 && ws.dir === free.dir, `where the message said, on whole squares: (${ws.x}, ${ws.z})`);
  assert.equal(m.money[1 - side] - m.money[side], RULES.structure.extWheeled.cost, 'paid by its side alone (both earned the same meanwhile)');
  const at = extensionSpot(hq, 'extTracked');
  env.lobby.message(a, { type: 'place', kind: 'extTracked', ...at }); // as a page from before #400 sends it
  env.lobby.step(); env.lobby.step();
  const tw = m.structures.find((k) => k.kind === 'extTracked');
  assert.deepEqual([tw?.x, tw?.z, tw?.dir], [at.x, at.z, at.dir], 'against its HQ');
  assert.equal(m.structures.filter((k) => k.kind === 'hq').length, 2, 'no second HQ');
  for (let i = 0; i < Math.ceil((RULES.structure.extWheeled.buildTime + 1) * 30); i++) env.lobby.step();
  assert.equal(ws.built, 1, 'risen by itself');
});
