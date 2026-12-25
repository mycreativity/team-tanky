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
// Issue #170: re-recorded, the balance values (damage table, per-kind accuracy, motion, splash, ranks, prices) change every fight.
// Issue #294: re-recorded, no Mule, salvage, cables or repair; both HQs stand from the start, no start units, buildings rise by themselves.
// Issue #295: re-recorded, the HQ extensions replace the Workshop and the Tank Works (other prices and power), the Plant and turrets stand by
// the HQ, no upgrades; the stats count extensionAt instead of workshopAt.
// Issue #297: re-recorded, the tempo values (start money, income, build times, unit cap, the Scorpion's range).
// Issue #298: re-recorded, the bot's macro is hand-written rules (bot_macro.js) instead of the model; the Plant and turrets build faster.
// Issues #350 and #351: re-recorded, wheels have a turning circle and every unit's route its own bends, so routes and fights change.
// Issue #349: re-recorded, the bot of side 0 buys three Geckos once it has seen two light units (bot_laser.js).
// Issue #362: re-recorded, a building placed while a new unit drives out no longer sends that unit back to its hall (drive.js leaveBlocked); without that fix
// the numbers were the same: orders to a unit in the hall change nothing for the computer, which gives none.
// Issue #385: re-recorded, the base is one target with one health (HQ 2000), so the computer's strikes and its defence go another way.
// Issue #375: plus the Condor's empty counters (bomber 0).
// Issue #390: plus the Owl's (radar 0).
// Issue #403: re-recorded, side 1 buys an Owl once it has five fighting units, in place of a Lynx and a Beetle; with the Owl out of the loadout the numbers are those before.
// Issue #429: re-recorded, a side with three other fighting units that has seen a Bison or a Viper buys two Foxes and drives them away while they reload (bot_raider.js).
// Issue #431: only the Armadillo's empty counters added (picket 0); every other number as before (neither side buys one in this match).
// Issue #433: likewise the Bear's.
// Issue #501: re-recorded, the balance of all units and prices, and the computer's new way of buying; again: who fires gives itself away.
const RECORDED = {"time":400.0000000001026,"stats":[{"destroyed":10,"lost":15,"shots":238,"hits":127,"bought":20,"spent":1890000,"buildSpent":500000,"boughtBy":{"light":5,"heavy":1,"buggy":0,"mortar":1,"lynx":9,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"laser":0,"bomber":0,"radar":0,"raider":3,"picket":1,"superheavy":0},"lostBy":{"light":4,"heavy":1,"buggy":0,"mortar":1,"lynx":7,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"laser":0,"bomber":0,"radar":0,"raider":1,"picket":1,"superheavy":0},"builtBy":{"extWheeled":1,"extTracked":1,"plant":1,"gunTurret":2},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"extensionAt":7.3,"hqLostAt":null,"volleys":0,"artyDamage":0,"stopped":0},{"destroyed":15,"lost":10,"shots":259,"hits":135,"bought":19,"spent":2190000,"buildSpent":260000,"boughtBy":{"light":7,"heavy":1,"buggy":0,"mortar":0,"lynx":4,"artillery":0,"howitzer":0,"breaker":0,"airdefence":1,"atgm":2,"uav":0,"laser":0,"bomber":1,"radar":1,"raider":2,"picket":0,"superheavy":0},"lostBy":{"light":5,"heavy":1,"buggy":0,"mortar":0,"lynx":2,"artillery":0,"howitzer":0,"breaker":0,"airdefence":0,"atgm":0,"uav":0,"laser":0,"bomber":0,"radar":0,"raider":2,"picket":0,"superheavy":0},"builtBy":{"extWheeled":1,"extTracked":1,"plant":1},"structuresLost":0,"structuresDestroyed":0,"turretKills":0,"extensionAt":7,"hqLostAt":null,"volleys":0,"artyDamage":0,"stopped":0}],"hp":[[307,"airdefence",100],[346,"lynx",17],[383,"radar",70],[436,"atgm",60],[467,"atgm",60],[480,"light",93.644],[513,"lynx",90],[529,"light",130],[531,"lynx",90],[532,"light",130],[533,"raider",60],[534,"lynx",90],[535,"raider",60]]};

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
