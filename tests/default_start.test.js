// The real default start (no test helper): 200K money a side and no tanks. The computer buys at once,
// the bought tank drives out of its base, and a lobby match starts in that state without errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { createLobby } from '../server/lobby.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel();
const newMatch = () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });

test('a duel starts with 200K money a side and no tanks', () => {
  const m = newMatch();
  assert.deepEqual(m.money, [200000, 200000]);
  assert.deepEqual(m.tanks, []);
  assert.equal(m.result, null);
});

test('bot against bot: the first think (1-3 s in) buys a light, it is built and drives out, a tank appears', () => {
  const m = newMatch();
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: s + 1 })));
  const run = (until) => { for (let i = 0; i < 90 / SIM_DT && !until(); i++) { drivers.forEach((d) => d.step(m)); stepMatch(m); drainEvents(m); } };
  run(() => m.stats.every((s) => s.bought >= 1));
  assert.ok(m.time <= 4, `bought by ${m.time} s`);
  assert.deepEqual(m.stats.map((s) => s.boughtBy.light), [1, 1]);
  run(() => [0, 1].every((s) => m.tanks.some((t) => t.side === s && t.kind === 'light')));
  assert.ok([0, 1].every((s) => m.tanks.some((t) => t.side === s && t.kind === 'light')), 'a light tank on each side');
  assert.equal(m.result, null, 'no side loses for lacking tanks');
});

test('a lobby match starts with 200K money and no tanks and steps without errors', () => {
  const t = { now: 0 };
  const lobby = createLobby({
    createMatch: newMatch, random: () => 0, now: () => t.now, send: () => true, botWait: 15,
    createBot: (side) => createBot(side, { seed: 1 }), log: () => {}, gameLog: () => {}, defaultLevel: 'fixture',
  });
  const c = {};
  lobby.open(c);
  lobby.message(c, { type: 'hello', token: null });
  lobby.message(c, { type: 'play' });
  t.now = 15; lobby.tick();
  assert.equal(lobby.state, 'playing');
  assert.deepEqual(lobby.match.money.map((x) => Math.round(x)), [200000, 200000]);
  assert.deepEqual(lobby.match.tanks, []);
  for (let i = 0; i < 30; i++) lobby.step();
  assert.equal(lobby.match.result, null);
  assert.ok(RULES.startMoney === 200000);
});
