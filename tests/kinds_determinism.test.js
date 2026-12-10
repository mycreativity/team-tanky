// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from './helpers/level_fixture.js';

// Story 01 again (owner decision on #35: fire only at seen ground, one a side, 450; the teacher upgrades from minute 7 and the model was retrained): re-recorded. Story 01 (schema version 2, the retrained model: side 0 now upgrades its Workshop within the 400 s, buildSpent 300 to 500): re-recorded. Story 16 (Mule reverse pick-up): re-recorded. Story 05 (turrets): stats gained turretKills (the numbers are otherwise as before). Recorded on feat/polish (e5eeaa7), fixture level, seed 7, 400 s; re-recorded for story 04: the bot now also buys scouts (2 buggies each, after its first salvage tank), which changes its buy mix and the fights; story 09 only added the empty building counters (builtBy, structuresLost, structuresDestroyed) to each side's stats, no number changed; re-recorded for story 06: the Bison needs a Workshop, so both bots save for one right after their first salvage tank (300 money, before the scout) instead of buying a Bison and lights, saving holds only while calm, GUARD is 0 and no strike goes for a Workshop, and the fights change; re-recorded for t61: tanks shoot enemy buildings and idle ones chase a seen target within RULES.chaseLeash. Re-recorded for story 12: the macro decisions (buy, build, strike, defend, scout) come from the learned policy ai/rts_bot.onnx, one every 1.5 s, sampled with the bot's own seeded rng. Story 01 (the Scorpion) only added empty counters (volleys, artyDamage, boughtBy/lostBy artillery); no number changed.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":1,"lost":1,"shots":25,"hits":16,"bought":2,"salvaged":0,"spent":210,"repairSpent":0,"buildSpent":500,"boughtBy":{"light":0,"heavy":0,"salvage":1,"buggy":1,"artillery":0},"lostBy":{"light":1,"heavy":0,"salvage":0,"buggy":0,"artillery":0},"builtBy":{"workshop":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":255.8,"workshopL2At":383.4,"hqLostAt":null,"volleys":0,"artyDamage":0},{"destroyed":1,"lost":1,"shots":20,"hits":14,"bought":2,"salvaged":35,"spent":210,"repairSpent":0,"buildSpent":500,"boughtBy":{"light":0,"heavy":0,"salvage":1,"buggy":1,"artillery":0},"lostBy":{"light":1,"heavy":0,"salvage":0,"buggy":0,"artillery":0},"builtBy":{"workshop":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":255.3,"workshopL2At":376.3,"hqLostAt":null,"volleys":0,"artyDamage":0}],"hp":[[1,"light",110],[2,"light",90],[5,"salvage",110],[6,"salvage",110],[33,"buggy",38],[34,"buggy",38]]};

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
