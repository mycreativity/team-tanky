// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// Recorded on feat/polish (e5eeaa7), fixture level, seed 7, 400 s; re-recorded for story 04: the bot now also buys scouts (2 buggies each, after its first salvage tank), which changes its buy mix and the fights; story 09 only added the empty building counters (builtBy, structuresLost, structuresDestroyed) to each side's stats, no number changed.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":1,"lost":1,"shots":38,"hits":26,"bought":5,"salvaged":0,"spent":620,"repairSpent":0,"buildSpent":0,"boughtBy":{"light":1,"heavy":1,"salvage":1,"buggy":2},"lostBy":{"light":0,"heavy":1,"salvage":0,"buggy":0},"builtBy":{},"structuresLost":0,"structuresDestroyed":0},{"destroyed":1,"lost":1,"shots":43,"hits":27,"bought":6,"salvaged":0,"spent":720,"repairSpent":0,"buildSpent":0,"boughtBy":{"light":2,"heavy":1,"salvage":1,"buggy":2},"lostBy":{"light":1,"heavy":0,"salvage":0,"buggy":0},"builtBy":{},"structuresLost":0,"structuresDestroyed":0}],"hp":[[1,"light",10],[3,"light",10],[4,"light",10],[5,"salvage",110],[6,"salvage",110],[7,"buggy",46],[8,"buggy",42],[40,"heavy",50],[41,"buggy",46],[42,"buggy",50],[79,"light",110],[80,"light",110],[95,"light",110]]};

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
