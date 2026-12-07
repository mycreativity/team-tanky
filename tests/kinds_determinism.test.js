// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// Recorded on feat/polish (e5eeaa7), fixture level, seed 7, 400 s.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":5,"lost":2,"shots":68,"hits":50,"bought":5,"salvaged":50,"spent":750,"repairSpent":0,"boughtBy":{"light":2,"heavy":1,"salvage":2},"lostBy":{"light":2,"heavy":0,"salvage":0}},{"destroyed":2,"lost":5,"shots":60,"hits":31,"bought":5,"salvaged":25,"spent":700,"repairSpent":0,"boughtBy":{"light":3,"heavy":1,"salvage":1},"lostBy":{"light":4,"heavy":1,"salvage":0}}],"hp":[[3,"light",10],[5,"salvage",110],[6,"salvage",20],[8,"heavy",40],[90,"light",110],[127,"light",90],[133,"salvage",110]]};

test('a seeded bot-vs-bot match gives the numbers recorded before the kinds table', () => {
  const level = fixtureLevel();
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: 7 * 31 + s })));
  while (!match.result && match.time < 400) {
    for (const d of drivers) d.step(match);
    stepMatch(match);
    drainEvents(match);
  }
  const got = { time: match.time, stats: match.stats, hp: match.tanks.map((t) => [t.id, t.kind, Math.round(t.hp * 1000) / 1000]) };
  if (process.env.PRINT_RECORD) console.log('RECORD ' + JSON.stringify(got));
  assert.deepEqual(JSON.parse(JSON.stringify(got)), RECORDED);
});
