// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// Recorded on feat/polish (e5eeaa7), fixture level, seed 7, 400 s; re-recorded for story 04: the bot now also buys scouts (2 buggies each, after its first salvage tank), which changes its buy mix and the fights.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":2,"lost":2,"shots":59,"hits":35,"bought":6,"salvaged":0,"spent":770,"repairSpent":0,"boughtBy":{"light":1,"heavy":1,"salvage":2,"buggy":2},"lostBy":{"light":1,"heavy":1,"salvage":0,"buggy":0}},{"destroyed":2,"lost":2,"shots":57,"hits":28,"bought":6,"salvaged":0,"spent":770,"repairSpent":0,"boughtBy":{"light":1,"heavy":1,"salvage":2,"buggy":2},"lostBy":{"light":1,"heavy":0,"salvage":0,"buggy":1}}],"hp":[[2,"light",16],[3,"light",20],[5,"salvage",110],[6,"salvage",110],[7,"buggy",42],[10,"buggy",30],[11,"buggy",42],[66,"heavy",84],[101,"light",110],[102,"light",110],[129,"salvage",110],[130,"salvage",110]]};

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
