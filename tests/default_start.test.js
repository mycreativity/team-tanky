// The real default start (no test helper): one Mule, 150K money and no building a side. The computer orders its HQ at
// once and a Workshop after it, the bought tank drives out of that, and a lobby match starts in that state without errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { endJobs } from '../src/sim/jobs.js';
import { createLobby } from '../server/lobby.js';
import { SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const newMatch = () => createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1 });

test('a duel starts with 150K money and one Mule a side, and no building', () => {
  const m = newMatch();
  assert.deepEqual(m.money, [150000, 150000]);
  assert.deepEqual(m.tanks.map((t) => [t.side, t.kind, t.auto]), [[0, 'salvage', true], [1, 'salvage', true]]);
  assert.deepEqual(m.structures, []);
  assert.equal(m.result, null);
});

test('bot against bot: the HQ, then a Workshop, then a unit that fights; it drives out', () => {
  const m = newMatch();
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: s + 1 })));
  const run = (until) => { for (let i = 0; i < 120 / SIM_DT && !until(); i++) { drivers.forEach((d) => d.step(m)); stepMatch(m); drainEvents(m); } };
  run(() => m.stats.every((s) => s.bought >= 1));
  assert.ok(m.time <= 60, `bought by ${m.time} s`);
  assert.deepEqual(m.stats.map((s) => [s.builtBy.hq, s.builtBy.workshop]), [[1, 1], [1, 1]]);
  const fights = (s) => m.tanks.some((t) => t.side === s && t.kind !== 'salvage');
  run(() => fights(0) && fights(1));
  assert.ok(fights(0) && fights(1), 'one on each side');
  assert.equal(m.result, null, 'no side loses for lacking tanks');
});

test('a bot whose job ends without a building takes another place for the next try (what stopped it may be unseen)', () => {
  const m = newMatch();
  m.money[0] = 1e7;
  const d = createBotDriver(createBot(0, { seed: 1 })), mule = m.tanks.find((t) => t.side === 0), places = [];
  for (let i = 0; i < 120 / SIM_DT && places.length < 5; i++) {
    d.step(m); stepMatch(m); drainEvents(m);
    const job = mule.jobs[0];
    if (job?.kind === 'workshop') { places.push(`${job.x},${job.z}`); endJobs(m, mule); }
  }
  assert.equal(places.length, 5);
  assert.equal(new Set(places).size, 5, places.join(' | '));
});

test('a lobby match starts with 150K money and a Mule a side and steps without errors', () => {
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
  assert.deepEqual(lobby.match.money.map((x) => Math.round(x)), [150000, 150000]);
  assert.deepEqual(lobby.match.tanks.map((k) => k.kind), ['salvage', 'salvage']);
  for (let i = 0; i < 30; i++) lobby.step();
  assert.equal(lobby.match.result, null);
  assert.ok(RULES.startMoney === 150000);
});
