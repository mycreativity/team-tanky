// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch, stepMatch, drainEvents } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { fixtureLevel } from '../tools/level_fixture.js';

// Story 01 merged with main's #90 (rising income) and unit serials: re-recorded, because this branch's bot runs the retrained
// schema-2 model (the Scorpion's actions) where main's record came from the version-1 model; nothing else changed it.
// Merge of feat/smooth-units (story 01, the Scorpion) with main (#32 money x1000, story 16): main's record plus the Scorpion's empty
// counters (boughtBy/lostBy artillery 0, volleys 0, artyDamage 0); every other number exactly main's. Story 16 (Mule reverse pick-up): re-recorded. Story 05 (turrets): stats gained turretKills (the numbers are otherwise as before). Recorded on feat/polish (e5eeaa7), fixture level, seed 7, 400 s; re-recorded for story 04: the bot now also buys scouts (2 buggies each, after its first salvage tank), which changes its buy mix and the fights; story 09 only added the empty building counters (builtBy, structuresLost, structuresDestroyed) to each side's stats, no number changed; re-recorded for story 06: the Bison needs a Workshop, so both bots save for one right after their first salvage tank (300 money, before the scout) instead of buying a Bison and lights, saving holds only while calm, GUARD is 0 and no strike goes for a Workshop, and the fights change; re-recorded for t61: tanks shoot enemy buildings and idle ones chase a seen target within RULES.chaseLeash. Re-recorded for story 12: the macro decisions (buy, build, strike, defend, scout) come from the learned policy ai/rts_bot.onnx, one every 1.5 s, sampled with the bot's own seeded rng. Re-recorded once, on purpose, for issue #32: every money amount x1000, income 2500 a second (+25 %), integer money and repair charges, and the model retrained for it. Re-recorded on purpose for issue #90: income rises from 2500 to 4000 a second over the 15 minutes (money.js incomeAt), so the money, the buys and the fights change.
// Issue #138 (unitCap 8 -> 20): re-recorded, the model reads unit_room (RULES.unitCap) so its buys changed; nothing else did.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":4,"lost":2,"shots":62,"hits":34,"bought":4,"salvaged":35000,"spent":460000,"repairSpent":0,"buildSpent":500000,"boughtBy":{"light":1,"heavy":0,"salvage":2,"buggy":1,"mortar":0,"artillery":0},"lostBy":{"light":2,"heavy":0,"salvage":0,"buggy":0,"mortar":0,"artillery":0},"builtBy":{"workshop":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":201.2,"workshopL2At":316.1,"hqLostAt":null,"volleys":0,"artyDamage":0},{"destroyed":2,"lost":4,"shots":49,"hits":29,"bought":6,"salvaged":112000,"spent":580000,"repairSpent":0,"buildSpent":500000,"boughtBy":{"light":1,"heavy":0,"salvage":2,"buggy":3,"mortar":0,"artillery":0},"lostBy":{"light":2,"heavy":0,"salvage":0,"buggy":2,"mortar":0,"artillery":0},"builtBy":{"workshop":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":201.4,"workshopL2At":310,"hqLostAt":null,"volleys":0,"artyDamage":0}],"hp":[[5,"salvage",110],[6,"salvage",110],[8,"buggy",36],[49,"light",90],[119,"light",110],[121,"salvage",110],[122,"salvage",110],[123,"buggy",50]]};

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
