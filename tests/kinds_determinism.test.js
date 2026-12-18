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
// Issues #179, #180 (the Heron and the Rhino): only their empty counters added (boughtBy, lostBy ... howitzer 0, breaker 0); every other number as before.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":2,"lost":2,"shots":65,"hits":36,"bought":9,"salvaged":35000,"spent":745000,"repairSpent":29500,"buildSpent":400000,"boughtBy":{"light":3,"heavy":0,"salvage":1,"buggy":2,"mortar":2,"lynx":1,"artillery":0,"howitzer":0,"breaker":0},"lostBy":{"light":2,"heavy":0,"salvage":0,"buggy":0,"mortar":0,"lynx":0,"artillery":0,"howitzer":0,"breaker":0},"builtBy":{"hq":1,"workshop":1,"tankWorks":1,"plant":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":33.8,"workshopL2At":null,"hqLostAt":null,"volleys":0,"artyDamage":0},{"destroyed":2,"lost":2,"shots":59,"hits":31,"bought":9,"salvaged":60000,"spent":755000,"repairSpent":47200,"buildSpent":400000,"boughtBy":{"light":4,"heavy":0,"salvage":1,"buggy":2,"mortar":2,"lynx":0,"artillery":0,"howitzer":0,"breaker":0},"lostBy":{"light":2,"heavy":0,"salvage":0,"buggy":0,"mortar":0,"lynx":0,"artillery":0,"howitzer":0,"breaker":0},"builtBy":{"hq":1,"workshop":1,"tankWorks":1,"plant":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"workshopAt":32.8,"workshopL2At":null,"hqLostAt":null,"volleys":0,"artyDamage":0}],"hp":[[1,"salvage",110],[2,"salvage",110],[6,"light",110],[15,"buggy",50],[16,"buggy",40],[44,"light",110],[49,"buggy",32],[51,"buggy",38],[126,"mortar",70],[127,"mortar",70],[128,"mortar",70],[129,"mortar",70],[133,"light",110],[138,"salvage",110],[143,"lynx",90],[144,"salvage",110]]};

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
