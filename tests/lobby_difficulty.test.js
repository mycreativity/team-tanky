// #302: the player's pick of the computer's difficulty (playBot.difficulty) reaches createBot, a rematch keeps it, the auto-bot and
// a leaver's takeover stay normal, and the game log notes it.

import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createBot } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();
const WAIT = 15;

function setup() {
  const env = { t: 0, sent: new Map(), games: [], made: [], shut: { closed: false, computer: false } };
  env.lobby = createLobby({
    createMatch: () => hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 }),
    random: () => 0, now: () => env.t, send: (c, m) => { env.sent.get(c)?.push(m); return true; }, botWait: WAIT,
    createBot: (side, opts) => { env.made.push(opts?.difficulty); return createBot(side, { seed: 1, ...opts }); },
    gameLog: (r) => env.games.push(r), defaultLevel: 'fixture', shut: (computer) => env.shut.closed || (computer && env.shut.computer),
  });
  env.join = (token = null) => {
    const c = {};
    env.sent.set(c, []);
    env.lobby.open(c);
    env.lobby.message(c, { type: 'hello', token });
    return c;
  };
  return env;
}

const ask = (env, c, extra = {}) => env.lobby.message(c, parseClientMessage(JSON.stringify({ type: 'playBot', level: 'fixture', ...extra })));
const finish = (lobby) => { lobby.match.result = { winner: 0, reason: 'eliminated' }; lobby.step(); assert.equal(lobby.state, 'ended'); };

test('the protocol keeps a known difficulty on playBot and drops an unknown one', () => {
  assert.deepEqual(parseClientMessage('{"type":"playBot","difficulty":"hard"}'), { type: 'playBot', difficulty: 'hard' });
  assert.deepEqual(parseClientMessage('{"type":"playBot","difficulty":"brutal"}'), { type: 'playBot' });
  assert.deepEqual(parseClientMessage('{"type":"playBot","difficulty":7}'), { type: 'playBot' });
  assert.deepEqual(parseClientMessage('{"type":"play","difficulty":"hard"}'), { type: 'play' });
});

test('hard, easy and no pick create the bot with hard, easy and normal; an unknown pick is normal', () => {
  for (const [pick, want] of [['hard', 'hard'], ['easy', 'easy'], [undefined, 'normal'], ['brutal', 'normal']]) {
    const env = setup();
    const a = env.join();
    ask(env, a, pick === undefined ? {} : { difficulty: pick });
    assert.deepEqual(env.made, [want], String(pick));
    assert.equal(env.lobby.botSide !== null, true);
  }
});

test('a rematch of a computer match keeps its difficulty; the log notes it', () => {
  const env = setup();
  const a = env.join();
  ask(env, a, { difficulty: 'hard' });
  finish(env.lobby);
  assert.equal(env.games[0].difficulty, 'hard');
  env.lobby.message(a, { type: 'rematch' });
  assert.deepEqual(env.made, ['hard', 'hard']);
  finish(env.lobby);
  assert.equal(env.games.length, 2);
  for (const g of env.games) assert.deepEqual([g.mode, g.difficulty], ['computer', 'hard']);
});

test('a finished computer match logs its difficulty; an online match has none', () => {
  const env = setup();
  const a = env.join();
  ask(env, a, { difficulty: 'easy' });
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  assert.equal(env.games.length, 1);
  assert.deepEqual([env.games[0].mode, env.games[0].difficulty], ['computer', 'easy']);
  const online = setup();
  const x = online.join(), y = online.join();
  online.lobby.message(x, { type: 'play' });
  online.lobby.message(y, { type: 'play' });
  online.lobby.match.result = { winner: 0, reason: 'base' };
  online.lobby.step();
  assert.equal('difficulty' in online.games[0], false);
});

test('the auto-bot after BOT_WAIT is normal, whatever was picked before', () => {
  const env = setup();
  const a = env.join();
  ask(env, a, { difficulty: 'hard' });
  env.lobby.message(a, { type: 'leave' });
  assert.equal(env.lobby.state, 'idle');
  const b = env.join('o2');
  env.lobby.message(b, { type: 'play', level: 'fixture' });
  env.t += WAIT + 1;
  env.lobby.tick();
  assert.equal(env.lobby.botSide !== null, true);
  assert.deepEqual(env.made, ['hard', 'normal']);
  env.games.length = 0;
  env.lobby.match.result = { winner: 0, reason: 'base' };
  env.lobby.step();
  assert.deepEqual([env.games[0].mode, 'difficulty' in env.games[0]], ['auto-bot', false]);
});

test('the takeover bot of a leaver is normal, in the rematch too', () => {
  const env = setup();
  const a = env.join(), b = env.join('o2');
  env.lobby.message(a, { type: 'play', level: 'fixture' });
  env.lobby.message(b, { type: 'play', level: 'fixture' });
  assert.deepEqual(env.made, []);
  env.lobby.message(a, { type: 'leave' });
  env.lobby.message(b, { type: 'rematch' });
  assert.deepEqual(env.made, ['normal']);
});

test('#480: closed, no match begins and one that runs goes on; the computer switched off, only the match by choice does not', () => {
  const env = setup(), shut = env.shut;
  const a = env.join();
  shut.closed = true;
  ask(env, a);
  env.lobby.message(a, { type: 'play', level: 'fixture' });
  assert.equal(env.lobby.state, 'idle');
  Object.assign(shut, { closed: false, computer: true });
  ask(env, a);
  assert.equal(env.lobby.state, 'idle');
  env.lobby.message(a, { type: 'play', level: 'fixture' });
  assert.equal(env.lobby.state, 'waiting');
  shut.closed = true;
  env.t += WAIT; env.lobby.tick();
  assert.equal(env.lobby.state, 'waiting', 'nor by the wait');
  Object.assign(shut, { closed: false, computer: false });
  env.lobby.tick();
  assert.equal(env.lobby.state, 'playing');
  shut.closed = true;
  env.lobby.step(); env.lobby.tick();
  assert.equal(env.lobby.state, 'playing', 'it goes on');
  finish(env.lobby);
  env.lobby.message(a, { type: 'rematch' });
  assert.equal(env.lobby.state, 'ended');
});
