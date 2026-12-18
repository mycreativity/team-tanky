// The kinds refactor (story 08) changed no behaviour: a seeded bot-vs-bot match reproduces the stats and
// the final hp list recorded on feat/polish before it.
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
// Issue #139 (#145, schema version 3): re-recorded, the retrained model buys Beetles (bot.js drives them) and the bots' buys and fights changed. Re-recorded again for the fix round (F2: the first Beetle after the Workshop saving; F3: siege only Badgers; input enemy_badger_seen; model retrained).
// Issue #140 (#152, schema version 4): re-recorded once, the retrained model buys Lynxes (bot.js holds them off a seen Badger) and the bots' buys and fights changed.
// Issue #232: re-recorded, each side starts with one Mule and 150K and places its HQ itself.
// Issue #233: re-recorded, Mules build, the Workshop comes right after the HQ and every unit is made at its own building.
// Issue #234: re-recorded, buildings need power: the Mules lay cable, and each side builds a Plant once its power is used up.
// Issue #257: re-recorded, units push aside the wrecks they are strong enough for, so routes and fights change.
// Issue #237: re-recorded, the computer builds its base, opens and strikes by rule (bot_base.js).
// Issues #179, #180 merged with #242/#246: main's record plus the Heron's and the Rhino's empty counters (howitzer 0, breaker 0); every other number main's.
// Issues #242 and #246: re-recorded, units are mended only at a repair bay (both sides build one after the Tank Works and its Plant), the repair rate is 8 hp/s, the stats count `stopped` and the Mantis's columns.
// Issue #262 (the Viper): only its empty counters added (boughtBy, lostBy ... atgm 0); every other number as before.
// Issue #263: main's record plus the Kestrel's empty counters (uav 0); every other number main's (the bots buy no Kestrel in this match).
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":1,"lost":0,"shots":33,"hits":21,"bought":8,"salvaged":0,"spent":670000,"repairSpent":53100,"buildSpent":500000,"boughtBy":{"light":3,"heavy":0,"salvage":0,"buggy":2,"mortar":2,"lynx":1,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"jammer":0},"lostBy":{"light":0,"heavy":0,"salvage":0,"buggy":0,"mortar":0,"lynx":0,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"jammer":0},"builtBy":{"hq":1,"workshop":1,"tankWorks":1,"plant":1,"repairBay":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":33,"workshopL2At":null,"hqLostAt":null,"volleys":0,"artyDamage":0,"stopped":0},{"destroyed":0,"lost":1,"shots":44,"hits":22,"bought":7,"salvaged":35000,"spent":760000,"repairSpent":0,"buildSpent":500000,"boughtBy":{"light":2,"heavy":1,"salvage":0,"buggy":1,"mortar":2,"lynx":1,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"jammer":0},"lostBy":{"light":1,"heavy":0,"salvage":0,"buggy":0,"mortar":0,"lynx":0,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"jammer":0},"builtBy":{"hq":1,"workshop":1,"tankWorks":1,"plant":1,"repairBay":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":32.8,"workshopL2At":null,"hqLostAt":null,"volleys":0,"artyDamage":0,"stopped":0}],"hp":[[1,"salvage",110],[2,"salvage",110],[3,"light",110],[5,"light",90],[6,"light",94],[9,"buggy",10],[16,"buggy",26],[52,"buggy",2],[53,"mortar",70],[54,"lynx",90],[55,"mortar",70],[64,"lynx",90],[65,"mortar",70],[84,"mortar",70]]};
// Issue #264 (the Bat): the same (jammer 0).

test('a seeded bot-vs-bot match gives the numbers recorded before the kinds table', () => {
  const level = fixtureLevel();
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: 7 * 31 + s })));
  while (!match.result && match.time < 400) {
    for (const d of drivers) d.step(match);
    stepMatch(match);
    drainEvents(match);
  }
  for (const s of match.stats) { assert.ok(s.damageDone > 0); delete s.damageDone; } // a count added by #269; the match itself is as recorded
  const got = { time: match.time, stats: match.stats, hp: match.tanks.map((t) => [t.id, t.kind, Math.round(t.hp * 1000) / 1000]) };
  if (process.env.PRINT_RECORD) console.log('RECORD ' + JSON.stringify(got));
  assert.deepEqual(JSON.parse(JSON.stringify(got)), RECORDED);
});
