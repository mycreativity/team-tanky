// The computer opponent (src/sim/bot.js): whole seeded duels bot against bot and bot against
// an idle player on valley_01 (the level played) and on the open fixture, the orders it gives, its behaviours
// (salvage buying and auto, the base strike, defence, focus fire, pulling back, dead ends) and its cost.

import './helpers/old_opening.js';
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank, SIM_DT } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { SEEN_FOR, GUARD, DEFEND_FOR, HQ_DEFEND_R, createBot, createBotDriver } from '../src/sim/bot.js';
import { SALVAGE_AFTER, STRIKE_MIN, teacher } from '../tools/ai/teacher.mjs'; // story 12: the rules the model learned from
// Story 12: the scripted macro rules live on as the teacher. Tests of rules in states no duel reaches (no units with 5000K money,
// a raised unitCap) play the teacher as the bot's policy: they test the rules, the mask and act(); bot_brain.test.js checks the model follows it.
const TEACH = { policy: ({ mask, facts }) => teacher(facts, mask) };
import { orderAttack, orderBuild } from '../src/sim/match.js';
import { hqGap, targetOf } from '../src/sim/hq.js';
import { STRUCTURES, damageStructure } from '../src/sim/structures.js';
import { parseClientMessage } from '../src/net/protocol.js';
import { givePlant, giveRepairBay, giveTankWorks, giveWorkshop } from './helpers/workshop.js';
import { KINDS } from '../src/sim/kinds.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { ACTION } from '../src/sim/bot_brain.js';
import { REAL_HQ_POWER, hqMatch, hqOf, orderPlace } from './helpers/hq.js';
import { damagePiece, networkOf, updatePower } from '../src/sim/power.js';

RULES.power.hq = REAL_HQ_POWER; // the game's own power: these duels are the real thing

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let island;
before(async () => { island = await loadLevelFromDisk(ROOT, 'island_01'); });

/** The open fixture, the bases at (90.4, 141) and (389.6, 141). */
const fixture = fixtureLevel();

/**
 * Wraps a bot so every order it returns is checked as it is given: the client message
 * shape (parseClientMessage takes it), only the bot's own live tanks, an attack only on a
 * live enemy. Returns the wrapped bot; `log` collects {time, order}.
 */
function checked(bot, log) {
  return {
    side: bot.side,
    get decisions() { return bot.decisions; },
    get roles() { return bot.roles; },
    report: bot.report,
    think(match) {
      const orders = bot.think(match);
      assert.ok(orders.length <= 3, 'at most three orders a think');
      for (const o of orders) {
        if (o.type === 'buy') {
          assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'buy', kind: o.kind })), { type: 'buy', kind: o.kind }, `a valid buy: ${JSON.stringify(o)}`);
          log.push({ time: match.time, order: o });
          continue;
        }
        if (['continue', 'mend', 'join'].includes(o.type)) { // jobs for any of its Mules
          const m = o.type === 'continue' ? { type: 'continue', id: o.structure } : o.type === 'mend' ? { type: 'mend', piece: o.piece } : { type: 'join', a: o.a, b: o.b };
          assert.deepEqual(parseClientMessage(JSON.stringify(m)), m, `a valid ${o.type}: ${JSON.stringify(o)}`);
          log.push({ time: match.time, order: o });
          continue;
        }
        if (o.type === 'blackout') { // issue #264: the Bat's charge (bot_jammer.js)
          const m = { type: 'blackout', id: o.id, x: o.x, z: o.z };
          assert.deepEqual(parseClientMessage(JSON.stringify(m)), m, `a valid blackout: ${JSON.stringify(o)}`);
          const t = match.tanks.find((k) => k.id === o.id);
          assert.ok(t && t.side === bot.side && t.hp > 0 && t.kind === 'jammer' && o.ids[0] === o.id, `blackout of own live Bat ${o.id}`);
          log.push({ time: match.time, order: o });
          continue;
        }
        if (o.type === 'place' || o.type === 'upgrade') { // story 06: the Workshop
          const m = o.type === 'place' ? { type: 'place', kind: o.kind, x: o.x, z: o.z, dir: o.dir } : { type: 'upgrade' };
          assert.deepEqual(parseClientMessage(JSON.stringify(m)), m, `a valid ${o.type}: ${JSON.stringify(o)}`);
          log.push({ time: match.time, order: o });
          continue;
        }
        if (o.type === 'drone') { // issue #263: a Kestrel's watch or strike
          const m = { type: 'drone', ...(o.target !== undefined ? { target: o.target } : { x: o.x, z: o.z }), ids: o.ids };
          assert.deepEqual(parseClientMessage(JSON.stringify(m)), m, `a valid drone order: ${JSON.stringify(o)}`);
          for (const id of o.ids) assert.equal(match.tanks.find((k) => k.id === id)?.kind, 'uav', 'drone orders only for own Kestrels');
          log.push({ time: match.time, order: o });
          continue;
        }
        const msg = { type: o.type, ids: o.ids, ...(o.type === 'move' ? { x: o.x, z: o.z } : o.type === 'auto' || o.type === 'deploy' ? { on: o.on } : o.type === 'repair' || o.type === 'upgradeMule' ? {} : { target: o.target }) };
        if (o.type === 'attack') assert.ok(o.ids.every((id) => match.tanks.find((k) => k.id === id)?.kind !== 'salvage'), 'attack orders list no salvage ids');
        assert.deepEqual(parseClientMessage(JSON.stringify(msg)), msg, `a valid client message: ${JSON.stringify(o)}`);
        for (const id of o.ids) {
          const t = match.tanks.find((k) => k.id === id);
          assert.ok(t && t.side === bot.side && t.hp > 0, `order for own live tank ${id}`);
        }
        if (o.type === 'attack') {
          const e = targetOf(match, o.target);
          assert.ok(e && e.side !== bot.side && e.hp > 0, 'attack on a live enemy, HQ, building or cable');
          if (o.target >= 200000) assert.ok(e.seen[bot.side], 'one its side has seen');
        }
        log.push({ time: match.time, order: o });
      }
      return orders;
    },
  };
}

/**
 * A whole duel on `level` with bots on `sides` (the other side idles), stepped as the server
 * does: each bot's driver before stepMatch. Returns {match, events, logs, drivers}.
 */
function duel(level, seed, { sides = [0, 1], maxTime = RULES.matchTime + 1, onStep = null, botOpts = {} } = {}) {
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
  const logs = [[], []];
  const drivers = sides.map((s) => createBotDriver(checked(createBot(s, { seed: seed * 31 + s, ...botOpts }), logs[s])));
  const events = [];
  while (!match.result && match.time < maxTime) {
    for (const d of drivers) {
      const ordersBefore = d.stats.orders;
      d.step(match);
      assert.ok(d.stats.orders - ordersBefore <= 1, 'one order a step at most');
    }
    stepMatch(match);
    for (const e of drainEvents(match)) events.push({ time: match.time, ...e });
    onStep?.(match);
  }
  return { match, events, logs, drivers };
}

/** Whole bot duels on `level` for seeds 1..n: checks every duel and returns {wins: [0, 1], reasons, length}. */
function botMatches(level, n, name, botOpts = {}) {
  const wins = [0, 0], reasons = {};
  let length = 0;
  for (let seed = 1; seed <= n; seed++) {
    const { match, events, drivers } = duel(level, seed, { botOpts });
    assert.ok(match.result, `${name} seed ${seed} ends`);
    if (match.result.winner !== null) wins[match.result.winner]++;
    reasons[match.result.reason] = (reasons[match.result.reason] ?? 0) + 1;
    length += match.time;
    assert.ok(events.filter((e) => e.type === 'shot').length > 20, `${name} seed ${seed}: they fight`);
    assert.ok(events.some((e) => e.type === 'destroyed'), `${name} seed ${seed}: tanks are destroyed`);
    for (const d of drivers) {
      assert.equal(d.stats.invalid, 0, `${name} seed ${seed}: no order is ignored as invalid (${JSON.stringify(d.stats.invalidWhy)})`);
      // Issue #147: a tank walled in by wrecks (seed 9 since #138's unitCap 20) drives over them (salvage.js walled), so no order is refused.
      assert.equal(d.stats.refused, 0, `${name}: no move is refused (every goal the bot picks can be reached)`);
      assert.ok(d.stats.orders >= 5, `${name}: the bot gives orders`);
    }
    for (const s of [0, 1]) assert.ok(match.stats[s].bought > 0, `${name} seed ${seed}: side ${s} buys tanks`);
  }
  console.log(`# ${name}: bot against bot, side 0 / side 1 wins ${wins[0]} / ${wins[1]}, ${JSON.stringify(reasons)}, mean length ${(length / n).toFixed(0)} s`);
  return { wins, reasons, length: length / n };
}

/** The chance that, with both sides equally strong, the side with fewer wins gets at most that many of the decided duels. */
function evenChance(a, b) {
  const n = a + b, k = Math.min(a, b);
  let term = 0.5 ** n, sum = term;
  for (let i = 1; i <= k; i++) { term *= (n - i + 1) / i; sum += term; }
  return sum;
}

test('evenChance: the old lean (36 / 12) fails the per-side check, 16 / 32 without draws and 13 / 22 with them pass', () => {
  assert.ok(evenChance(36, 12) < 0.01);
  assert.ok(evenChance(15, 33) < 0.01);
  assert.ok(evenChance(16, 32) >= 0.01);
  assert.ok(evenChance(22, 13) >= 0.01);
});

test('bot against bot on valley_01 (the level played): duels end, no side favoured', async (t) => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  const N = 48;
  // Story 12 (coordinator, 8 December 2026): 48 seeds, the bar from the old rule bot (before the learned policy) on seeds 1-48:
  // OLD_BASE destruction wins. The learned model then must reach OLD_BASE - SLACK, and not fall more than SLACK behind its
  // teacher (tools/ai/teacher.mjs, the same rules) on the same seeds. Stored results (a live teacher run doubles the time:
  // BOT_TEACHER=1 runs it and checks the stored number is still right).
  // Story 17 (t68): island_03 favoured the bay base (side 0) since story 11, because the bot's Workshop sites were not twins; the
  // level now gives both bases a twin Workshop room (levels/island_03/build.py BAY_ROOM, BAY_TOR). Measured on the new level, seeds
  // 1-48, old opening: the old rule bot (12c2501) 20 / 28 with 7 base wins (18 on the old level, 17 of them side 0's: most of
  // the old bar came from the bias), the teacher 21 / 27 with 9, the model 22 / 26 with 9. Bot against bot on 1000 seeds each way
  // round (live opening, wiki Stories-Units-Buildings-17-Island-Fairness): side 0 50.2 %, bases swapped 53.9 %.
  // The per-side check: on an even level a side does this badly less than 1 time in 100 (evenChance). Until #221 it asked for 16 wins of
  // the 48, which is that 1 in 100 without draws; with the draws on valley_01 (about a quarter) an even level failed it 4 times in 10.
  // 48 duels only catch a strong lean: evenness of a level is judged on 288 (valley_01: 114 west, 107 east, 67 draws; issue #227).
  // On the old level the model won 36 / 12 here, which fails it.
  // Issue #32 (money x1000, income 2500, the model retrained): the teacher 19 / 29 with 9 (TEACHER_BASE unchanged, BOT_TEACHER=1), the model 18 / 30 with 8.
  // Before #145: OLD_BASE 7, SLACK 3; the old rule bot on seeds 1-48 (old opening, the story 17 level): wins 20 / 28, 7 by destruction
  // Issue #90 (income rising from 2.5K/s to 4K/s over the 15 minutes; the model not retrained, it reads money and time as before):
  // the teacher 19 / 29 with 13 base wins (TEACHER_BASE raised from 9), the model 19 / 29 with 12. With the game's opening (not this
  // test's), seeds 1-144: the model 66 / 78 with 38 base wins (before: 66 / 78 with 27), the teacher 61 / 82 with 42 (61 / 83 with 27).
  // Story 01 (the Scorpion, merged with #90): the teacher with the Scorpion 17 / 31 with 7 base wins, without it 19 / 29 with 14; the
  // retrained schema-2 model 21 / 27 with 10. Owner (10 December 2026): two values, the bar unchanged. TEACHER_BASE is what the
  // teacher measures now (BOT_TEACHER=1 checks it); MODEL_BASE_BAR keeps #90's bar (its teacher 13, minus SLACK) so the bar is not
  // lowered by the teacher's drop.
  // Issue #139 (#145, schema version 3, the Beetle): the teacher with the Beetle (tools/ai/teacher.mjs, bot.js beetleStep) gets 1 base
  // win (47 by damage; without the Beetle, the same code, 8); the retrained model 1 as well. The Beetles shell every raid on the base
  // and the Mules' escorts, so strikes rarely end a base.
  // Fix round 1 (F2 the first Beetle after the Workshop saving, F3 siege only Badgers): the teacher still 1, the model 1; even one Beetle a
  // side (KINDS.mortar.max 1) leaves the teacher at 2 / 1 base wins on seeds 1-48 / 49-96 (without Beetles 8 / 10).
  // Issue #140 (#152, schema version 4, the Lynx: the teacher buys it as the Mule's escort and against a seen Badger with no Beetle at
  // hand, bot.js holds it 46-47 m from a seen Badger): the teacher 18 / 30 with 2 base wins on the arm64 laptop (18 / 29 with 1 in the x86
  // CI image; before the Lynx it measured 20 / 28 with 2 here, the stored 1 was stale), seeds 49-96 28 / 20 with 2.
  const TEACHER_BASE = 2; // the teacher on seeds 1-48 (old opening, the story 17 level, #90's income, with the Scorpion, the Beetle and the Lynx): 2 by destruction, measured on arm64; x86 measures 1 (checked only under BOT_TEACHER=1, a local run)
  // Owner (10 December 2026, issue #93): the same model and seeds give 10 base wins on the arm64 laptop but 9 on the x86 CI
  // runner (22 / 26), so the bar is 9 for now; #93 retrains for margin on both platforms and restores 13 - SLACK.
  // Issue #138 (unitCap 20): the model, trained at a cap of 8 (it reads unit_room), now gets 8 base wins on the arm64 laptop (10 before); x86 CI reads about one lower, so the bar is 7 until #93 retrains it at the new cap.
  // Before #145: MODEL_BASE_BAR = 13 - SLACK - 3: #90's teacher (13 base wins, without the Scorpion) minus SLACK, minus 3 until #93
  // Owner decision (11 December 2026, option 1 on #145): with the Beetle the game is more defensive, so the bar is re-baselined to what
  // the shipped schema-3 model measures: 1 base kill of 48 on the arm64 laptop (19 / 29) and 1 in the x86 CI image (20 / 28). The old
  // OLD_BASE - SLACK check (4) is dropped with it. The fairness check below stays.
  // Issue #140 (#152, schema version 4, the Lynx; same ruling: the measured minimum of both platforms, at least 1): the retrained
  // schema-4 model gets 2 base kills of 48 on the arm64 laptop (22 / 26) and 2 in the x86 CI image (24 / 24).
  // #221 (valley_01 is the level played, 17 December 2026): the model on seeds 1-48 there, old opening: 22 / 13 (13 draws) with 2 base kills
  // by destruction, 46 by damage; the bar stayed 2 (measured on arm64).
  // #230 (the same valley 384 m wide, 17 December 2026): 26 / 14 (8 draws) with 1 base kill, on arm64 and in the x86 CI image; the bar is the
  // measured minimum of both platforms, at least 1 (the ruling of #145 and #140). Over 864 duels: 2.7 % base kills (4.9 % on the narrow
  // valley) and 57 / 43 for the west side, which this check on 48 seeds does not catch. #237 measures the sides again with the
  // base-building rules, #251 retrains the model and raises this bar.
  // #237 (the base, the opening and the strikes by rule; the Beetles shell the strike's goal): 20 / 26 (2 draws) with 3 base kills on arm64 and
  // in the x86 CI image, so the bar goes from 1 to 2, the least the issue asks. Over 864 duels from the game's own start: 7.5 % base kills, 47 / 53.
  // #242 / #246 (the repair bay, the upgraded Mule for turrets, the Mantis; the model is not retrained): 17 / 31 with 1 base kill, 47 by
  // damage, mean 896 s on arm64 (no stall); by the ruling of #145 and #140 the bar is the measured minimum, at least 1, until #251 retrains.
  const MODEL_BASE_BAR = 1;
  const model = botMatches(level, N, 'valley_01 model');
  const base = (r) => r.reasons.base ?? 0;
  // #232 (the HQ is placed, the start is one Mule; the model is not retrained): 17 / 16 with 1 base kill, 47 by damage, on arm64.
  await t.test('the model ends as many duels by a base kill as the bar', () => assert.ok(base(model) >= MODEL_BASE_BAR, `the model no worse than the bar: ${base(model)} vs ${MODEL_BASE_BAR} (teacher now ${TEACHER_BASE})`));
  // Draws decide nothing about the sides, so the check is on the decided duels, at the same 1 in 100 per side.
  assert.ok(evenChance(model.wins[0], model.wins[1]) >= 0.01, `neither side wins much more than the other: ${model.wins[0]} / ${model.wins[1]}`);
  if (process.env.BOT_TEACHER) assert.equal(base(botMatches(level, N, 'valley_01 teacher', TEACH)), TEACHER_BASE, 'the stored teacher result is current');
});

test('the Workshop (story 06): the bot places one behind its HQ on valley_01, buys a Bison (or a Scorpion) only after it; it upgrades only from minute 4 (the mask); without the Scorpion (`artillery: false`) never', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  // Issue #138 (unitCap 20): seed 3 now gives side 1 eleven lights and no Bison (unit_room reads the cap, the model was trained at 8); seed 4 buys both kinds.
  // #221 (valley_01): seeds 1-3 and 4-5 leave a side without a Bison or Scorpion in 800 s; seed 6 (as 7 and 8) gives both sides both, so the same checks hold on it.
  // #257 (wrecks give way): seed 6 leaves side 1 without one; over seeds 1-16 28 of 32 sides buy one (26 before), seed 8 both.
  const { match, events, logs } = duel(level, 8, { maxTime: 800 });
  for (const side of [0, 1]) {
    const placed = events.find((e) => e.type === 'placed' && e.side === side && e.kind === 'workshop');
    const finished = events.find((e) => e.type === 'finished' && e.side === side && e.kind === 'workshop');
    assert.ok(placed && placed.time <= 210, `side ${side} places its Workshop as soon as the economy allows (${placed?.time} s; 196 s with the old opening's empty purse)`);
    const own = hqOf(match, side), foe = hqOf(match, 1 - side);
    assert.ok(Math.hypot(placed.x - foe.x, placed.z - foe.z) > Math.hypot(own.x - foe.x, own.z - foe.z), 'behind its HQ, away from the enemy');
    const heavies = logs[side].filter((l) => l.order.type === 'buy' && l.order.kind === 'heavy');
    assert.ok(heavies.every((l) => l.time >= finished.time), 'no Bison before the Workshop stands');
    // Owner decision on #35 (10 December 2026): after the Workshop upgrade a Scorpion counts as well as a Bison (the teacher buys the
    // Scorpion instead of its next Bison; on this seed side 1, losing, upgrades at about 420 s and buys a Scorpion, no Bison).
    const heavyBuys = logs[side].filter((l) => l.order.type === 'buy' && (l.order.kind === 'heavy' || l.order.kind === 'artillery'));
    assert.ok(heavyBuys.length > 0, `side ${side} buys a Bison (or, after the upgrade, a Scorpion) after it`);
    for (const up of logs[side].filter((l) => l.order.type === 'upgrade')) assert.ok(up.time >= 240, `side ${side} upgrades only from minute 4 (${up.time})`);
  }
  // Issue #140 (schema version 4): the model still buys the Beetle, and the Lynx.
  for (const kind of ['mortar', 'lynx']) assert.ok(logs.flat().some((l) => l.order.type === 'buy' && l.order.kind === kind), `the model buys a ${kind}`);
  // Without the Scorpion overlay the bot is the model alone: no model kind needs level 2, so it never upgrades (the 200K would buy nothing).
  const { logs: plain } = duel(level, 8, { maxTime: 800, botOpts: { artillery: false } });
  assert.ok(!plain.flat().some((l) => l.order.type === 'upgrade'), 'without the Scorpion it never upgrades');
});

test('turrets (story 05): only once its HQ was hit (story 01: with an enemy seen near it lately, not by a far Scorpion\'s volleys), a gun turret on the enemy-facing side of its HQ, a rocket turret after it saw a Bison, never beyond turretCap', async () => {
  const level = await loadLevelFromDisk(ROOT, 'valley_01');
  const m = hqMatch(level, buildNavGrid(level), { mode: 'duel', seed: 4 });
  const bot = createBot(0, { seed: 5, ...TEACH }); // story 12: the teacher's rule (the model places a gun turret ~30% of the time in this unit-less, 5000K-money state)
  m.tanks = [];
  giveWorkshop(m, 0);
  { const hq0 = hqOf(m, 0); m.tanks.push(Object.assign(createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: hq0.x, z: hq0.z + 12 }), { upgraded: true })); } // #242: only an upgraded Mule builds a turret
  m.money[0] = 5000000; m.time = 100;
  /** The turret placement of the next decisions (up to `n` thinks), or null. */
  const place = (n = 4) => {
    for (let d = 0; d < n; d++) {
      const before = bot.decisions;
      for (let i = 0; i < 400 && bot.decisions === before; i++) {
        const o = bot.think(m).find((k) => k.type === 'place' && /Turret$/.test(k.kind));
        if (o) return o;
        m.time += SIM_DT;
      }
    }
    return null;
  };
  /** An enemy light seen 30 m from its HQ for one think, then gone; 21 s later all is calm again (THREAT_FOR). */
  const raid = () => {
    const hq = hqOf(m, 0), foe = hqOf(m, 1), d = Math.hypot(foe.x - hq.x, foe.z - hq.z);
    const e = createTank({ id: m.nextId++, side: 1, kind: 'light', x: hq.x + (foe.x - hq.x) / d * 30, z: hq.z + (foe.z - hq.z) / d * 30 });
    m.tanks.push(e);
    const before = bot.decisions;
    for (let i = 0; i < 400 && bot.decisions === before; i++) { bot.think(m); m.time += SIM_DT; }
    m.tanks.splice(m.tanks.indexOf(e), 1);
    m.time += 21;
  };
  assert.equal(place(), null, 'no turret while its HQ is not hit');
  damageStructure(m, hqOf(m, 0), 10, hqOf(m, 1).id);
  assert.equal(place(), null, 'hit with no enemy seen near (a Scorpion\'s volley from afar): no turret');
  raid();
  damageStructure(m, hqOf(m, 0), 10, hqOf(m, 1).id);
  const gun = place();
  assert.equal(gun?.kind, 'gunTurret');
  const hq = hqOf(m, 0), foe = hqOf(m, 1);
  assert.ok(Math.hypot(gun.x - foe.x, gun.z - foe.z) < Math.hypot(hq.x - foe.x, hq.z - foe.z), 'on the side facing the enemy');
  assert.ok(orderPlace(m, 0, gun.kind, gun.x, gun.z).ok, 'a site the match accepts');
  // a Bison in sight, outside the 60 m threat radius: the next one is a rocket turret
  const dx = (foe.x - hq.x) / Math.hypot(foe.x - hq.x, foe.z - hq.z), dz = (foe.z - hq.z) / Math.hypot(foe.x - hq.x, foe.z - hq.z);
  raid();
  m.tanks.push(createTank({ id: m.nextId++, side: 1, kind: 'heavy', x: hq.x + dx * 72, z: hq.z + dz * 72 }));
  damageStructure(m, hqOf(m, 0), 10, hqOf(m, 1).id);
  m.time += 25;
  const rocket = place(6);
  assert.equal(rocket?.kind, 'rocketTurret');
  m.money[0] = 5000000;
  for (let i = 0; i < 3; i++) { const o = place(6); if (!o) break; assert.ok(orderPlace(m, 0, o.kind, o.x, o.z).ok, 'accepted'); raid(); damageStructure(m, hqOf(m, 0), 1, hqOf(m, 1).id); m.time += 25; }
  assert.ok((m.structures ?? []).filter((k) => /Turret$/.test(k.kind) && !k.ruin).length <= RULES.turretCap);
});

test('bot against bot on the open fixture: seeded duels end with valid orders', () => {
  for (let seed = 1; seed <= 4; seed++) {
    const { match, events } = duel(fixture, seed);
    assert.ok(match.result, `seed ${seed} ends`);
    assert.ok(events.some((e) => e.type === 'destroyed'), `seed ${seed}: tanks are destroyed`);
  }
});

test('the bot is deterministic: the same seeds give the same match', () => {
  const a = duel(island, 5), b = duel(island, 5);
  assert.deepEqual(a.match.result, b.match.result);
  assert.equal(a.match.time, b.match.time);
  assert.deepEqual(a.logs, b.logs);
});

/** A match on the fixture with only `specs` ({side, kind, x, z, hp?}) on it, combat on; each side has seen the other's HQ. */
function staged(specs, seed = 1) {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed });
  m.tanks = specs.map(({ hp, ...s }) => {
    const t = createTank({ id: m.nextId++, heading: 0, ...s });
    if (hp !== undefined) t.hp = hp;
    return t;
  });
  for (const s of m.structures) s.seen = [true, true];
  m.money = [0, 0]; // nothing to buy in the first 20 s: the staged tanks are all there is
  return m;
}

/** Steps a staged match with the bot for `seconds`; returns the driver. */
function runBot(m, bot, seconds, onStep = null) {
  const d = createBotDriver(bot);
  const end = m.time + seconds;
  while (m.time < end && !m.result) { d.step(m); stepMatch(m); drainEvents(m); onStep?.(m); }
  return d;
}

test('focus fire: the bot\'s tanks in range all attack the weakest enemy in range', () => {
  // Bot side 0 around x 200; two enemy heavies 40 m east, one badly hurt (not the nearest).
  let focused = 0;
  for (let seed = 1; seed <= 5; seed++) {
    const m = staged([
      { side: 0, kind: 'heavy', x: 200, z: 135 }, { side: 0, kind: 'heavy', x: 200, z: 147 }, { side: 0, kind: 'light', x: 210, z: 141 },
      { side: 1, kind: 'heavy', x: 238, z: 138, hp: 260 }, { side: 1, kind: 'heavy', x: 245, z: 160, hp: 70 },
    ], seed);
    const weak = m.tanks[4].id;
    let best = 0;
    runBot(m, createBot(0, { seed }), 6, (mm) => {
      best = Math.max(best, mm.tanks.filter((t) => t.side === 0 && t.target === weak).length);
    });
    if (best >= 2) focused++;
  }
  // It picks another target now and then (FOCUS_SLOPPY), but mostly the weak one.
  assert.ok(focused >= 4, `focused on the weak enemy in ${focused} of 5`);
});

test('retreat: a badly damaged tank pulls back towards its own base, the others fight on', () => {
  const home = baseOf(fixture, 0);
  let pulled = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const m = staged([
      { side: 0, kind: 'heavy', x: 230, z: 141, hp: 40 }, { side: 0, kind: 'heavy', x: 225, z: 130 }, { side: 0, kind: 'light', x: 225, z: 152 },
      { side: 1, kind: 'light', x: 380, z: 100 },
    ], seed);
    const hurt = m.tanks[0];
    const bot = createBot(0, { seed });
    const from = Math.hypot(hurt.x - home.x, hurt.z - home.z);
    runBot(m, bot, 8);
    if (bot.roles.get(hurt.id) === 'retreat' && hurt.dest && Math.hypot(hurt.dest.x - home.x, hurt.dest.z - home.z) < from - 50) pulled++;
    assert.notEqual(bot.roles.get(m.tanks[1].id), 'retreat', 'a healthy tank does not pull back');
  }
  assert.equal(pulled, 4, `the hurt tank pulled back in ${pulled} of 4`);
});

test('last stand: when no healthy tank is left fighting, the reserve goes back to the muster point and stays there', () => {
  const [b0, b1] = [baseOf(fixture, 0), baseOf(fixture, 1)];
  const site = { x: b0.x + (b1.x - b0.x) / Math.hypot(b1.x - b0.x, b1.z - b0.z) * 40, z: b0.z }; // the muster point, 40 m in front of the base
  const m = staged([
    { side: 0, kind: 'heavy', x: 230, z: 141, hp: 40 }, { side: 0, kind: 'light', x: 225, z: 152, hp: 20 }, { side: 0, kind: 'heavy', x: 225, z: 130 },
    { side: 1, kind: 'light', x: 380, z: 100 },
  ], 2);
  const [a, b, healthy] = m.tanks;
  const bot = createBot(0, { seed: 2 });
  const d = createBotDriver(bot);
  const run = (seconds) => { const end = m.time + seconds; while (m.time < end) { d.step(m); stepMatch(m); drainEvents(m); } };
  run(10);
  assert.equal(bot.roles.get(a.id), 'retreat');
  assert.notEqual(bot.roles.get(healthy.id), 'retreat');
  healthy.hp = 0; // the last fighter is gone
  m.tanks = m.tanks.filter((t) => t.hp > 0);
  run(8);
  for (const t of [a, b]) {
    assert.notEqual(bot.roles.get(t.id), 'retreat', `tank ${t.id} does not pull back again`);
    assert.ok(t.dest && Math.hypot(t.dest.x - site.x, t.dest.z - site.z) < 20, `tank ${t.id} heads for the muster point`);
  }
});

test('dead ends: a refused or halted move gets a different goal, never the same point again and again', () => {
  const m = hqMatch(island, buildNavGrid(island), { mode: 'duel', seed: 2 });
  const bot = createBot(1, { seed: 9, policy: () => ACTION.wait });
  const firstMove = () => {
    for (let i = 0; i < 200; i++) {
      const orders = bot.think(m);
      const o = orders.find((k) => k.type === 'move');
      if (o) return o;
      m.time += SIM_DT;
    }
    return null;
  };
  // Refused: the point is marked bad and the next order for that tank goes elsewhere.
  const a = firstMove();
  assert.ok(a);
  bot.report(a, { ok: false, reason: 'unreachable' }, m);
  let b = null;
  // 10 s: since task 20's start the first move is the lone light's, to a small point, whose ring
  // slots all lie near the refused one (a bad goal covers 6 m): the jitter takes a few thinks
  // to find one outside it (island_01 seed 2: 7.6 s)
  for (let i = 0; i < 300 && !b; i++) {
    m.time += SIM_DT;
    b = bot.think(m).find((k) => k.type === 'move' && k.ids[0] === a.ids[0]);
  }
  assert.ok(b, 'the tank gets another order');
  assert.ok(Math.hypot(b.x - a.x, b.z - a.z) > 5, 'to another point');
  // Halted again and again away from its goal: each new goal differs from the last.
  const t = m.tanks.find((k) => k.id === b.ids[0]);
  let last = b;
  const points = [];
  for (let k = 0; k < 5; k++) {
    bot.report(last, { ok: true, dests: { [t.id]: { x: last.x, z: last.z } } }, m);
    t.path = null; t.dest = null; t.haltedAt = m.time + SIM_DT; t.x = last.x + 30; t.z = last.z; // gave up far from the goal (the muster point is close to the bases now)
    let next = null;
    for (let i = 0; i < 300 && !next; i++) {
      m.time += SIM_DT;
      next = bot.think(m).find((o) => o.type === 'move' && o.ids[0] === t.id);
    }
    assert.ok(next, `a new goal after halt ${k + 1}`);
    assert.ok(Math.hypot(next.x - last.x, next.z - last.z) > 2, 'a varied goal');
    points.push(next);
    last = next;
  }
});

test('the driver: never in a busy step, the bot\'s own side only, with a player\'s credit', () => {
  const m = hqMatch(island, buildNavGrid(island), { mode: 'duel', seed: 4 });
  const d = createBotDriver(createBot(1, { seed: 4 }));
  // Busy steps (a player's order carried out): no thinking and no orders.
  for (let i = 0; i < 300; i++) { d.step(m, { busy: true }); stepMatch(m); }
  assert.equal(d.stats.thinks, 0);
  assert.equal(d.stats.orders, 0);
  // Free steps: orders come, at most ORDER_BURST + time / 10 steps.
  let steps = 0;
  for (let i = 0; i < 300; i++) { d.step(m); stepMatch(m); steps++; }
  assert.ok(d.stats.orders > 0);
  assert.ok(d.stats.orders <= 4 + steps / 10, `credit: ${d.stats.orders} orders in ${steps} steps`);
  for (const t of m.tanks) if (t.side === 0) assert.equal(t.path, null, 'the other side was never ordered');
});

test('cost: think() decides in well under 1 ms on average on island_01', () => {
  let thinks = 0, ms = 0, max = 0;
  for (let seed = 1; seed <= 3; seed++) {
    const { drivers } = duel(island, seed);
    for (const d of drivers) { thinks += d.stats.thinks; ms += d.stats.thinkMs; max = Math.max(max, d.stats.thinkMaxMs); }
  }
  const avg = ms / thinks;
  assert.ok(avg < 0.5, `average think ${avg.toFixed(3)} ms (longest ${max.toFixed(2)} ms, not asserted: a GC pause on a busy runner)`);
});

test('buying: about two lights for each heavy, saving for the heavy, a reserve after the first minute, and the wiped side buys', () => {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 4 });
  const bot = createBot(0, { seed: 5, ...TEACH }); // story 12: the teacher's buying rules (the test raises unitCap: a state the model never saw)
  m.tanks = m.tanks.filter((t) => t.side === 1); // the old start of 1 light + 1 heavy is set up below
  giveWorkshop(m, 0); giveTankWorks(m, 0); givePlant(m, 0); giveRepairBay(m, 0); // lights from the one, heavies from the other; nothing left that the base rules save for (issues #237, #242)
  /** The buy of the thinks up to the third macro decision from now (story 12: one action a tick, the strike may take one), or null. */
  const nextBuy = () => {
    const before = bot.macros;
    for (let i = 0; i < 1000 && bot.macros < before + 3; i++) {
      const o = bot.think(m).find((k) => k.type === 'buy');
      if (o) return o;
      m.time += SIM_DT;
    }
    return null;
  };
  const add = (kind) => m.tanks.push(createTank({ id: m.nextId++, side: 0, kind, x: 120, z: 141 + 10 * m.nextId }));
  add('light'); add('heavy'); add('salvage'); // the first purchase would be a salvage tank (tested below)
  add('buggy'); add('buggy'); RULES.unitCap += 2; // BUGGY_MAX scouts stand already (the buggy buy is tested below); room for them under the cap
  m.money[0] = RULES.cost.light; // 1 light + 1 heavy (the start): a light first
  assert.equal(nextBuy()?.kind, 'light');
  add('light'); // 2 light + 1 heavy: a light again
  assert.equal(nextBuy()?.kind, 'light');
  add('light'); m.money[0] = 200000; // 3 light + 1 heavy: it wants a heavy and saves for it
  assert.equal(nextBuy(), null);
  m.money[0] = 260000;
  assert.equal(nextBuy()?.kind, 'heavy');
  add('heavy'); // 3 + 2: a light; after the first minute 50 stay back
  m.time = 61; m.money[0] = 140000;
  assert.equal(nextBuy(), null);
  m.money[0] = 151000;
  assert.equal(nextBuy()?.kind, 'light');
  // Losing the fight (own health well below the enemy's): a heavy for each light.
  for (const t of m.tanks) if (t.side === 1) { t.x = 150; t.z = 141; } // the enemy in sight: its health counts only when seen (t44)
  for (const t of m.tanks) if (t.side === 0) t.hp = t.kind === 'heavy' ? 30 : 10;
  m.money[0] = 1000000;
  assert.equal(nextBuy()?.kind, 'heavy');
  // No tank left: no reserve, and a light when the heavy is out of reach.
  for (const t of m.tanks) if (t.side === 0 && t.kind !== 'salvage') t.hp = 0; // without a Mule that comes first (tested below)
  m.money[0] = 110000;
  assert.equal(nextBuy()?.kind, 'light');
  // At the cap: nothing.
  m.tanks = m.tanks.filter((t) => t.hp > 0);
  for (let i = 0; i < RULES.unitCap; i++) add('light');
  m.money[0] = 1000000;
  assert.equal(nextBuy(), null);
  RULES.unitCap -= 2;
});

/** The orders of the next think of `bot` that decides (the clock moves on to it). */
function nextThink(m, bot) {
  // Story 12: up to and including the next think with a macro decision (every MACRO_EVERY s), the orders of all those thinks.
  const before = bot.macros, out = [];
  for (let i = 0; i < 400 && bot.macros === before; i++) {
    const d = bot.decisions, orders = bot.think(m);
    if (bot.decisions !== d) out.push(...orders);
    if (bot.macros !== before) return out;
    m.time += SIM_DT;
  }
  return out;
}

/** Carries out the bot's orders as the driver does, without the credit. */
function carryOut(m, orders) {
  for (const o of orders) if (o.type === 'attack') orderAttack(m, 0, o.ids, o.target);
}

test('salvage: with no Mule left it buys one first, before anything that fights (issue #233), and it is set to auto at the next think', () => {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 3 });
  const bot = createBot(0, { seed: 3 });
  giveWorkshop(m, 0);
  m.money[0] = 1000000;
  const buy = nextThink(m, bot).find((o) => o.type === 'buy');
  assert.equal(buy?.kind, 'salvage');
  const t = createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: 120, z: 141 });
  m.tanks.push(t);
  const auto = nextThink(m, bot).find((o) => o.type === 'auto');
  assert.deepEqual({ ids: auto?.ids, on: auto?.on }, { ids: [t.id], on: true });
  t.auto = true;
  assert.equal(nextThink(m, bot).find((o) => o.type === 'auto'), undefined, 'no repeat once it is on');
});

/** A side that would buy its second Mule now (the teacher's rules): one Mule, a Workshop and 3 wrecks; and one enemy light more than at the start, far off. */
function secondMule() {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 3 });
  m.money[0] = 1000000; m.time = 100;
  giveWorkshop(m, 0); giveTankWorks(m, 0);
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: 120, z: 160, auto: true }), createTank({ id: m.nextId++, side: 1, kind: 'light', x: 380, z: 141 }));
  for (let i = 0; i < 3; i++) m.wrecks.push({ id: m.nextId++, side: 1, kind: 'light', x: 200 + 10 * i, z: 200, heading: 0, turret: 0 });
  return { m, bot: createBot(0, { seed: 3, ...TEACH }), near: (dx) => { for (const t of m.tanks) if (t.side === 1 && t.kind === 'light') t.x += dx; }, buys: (bot) => { for (let i = 0; i < 4; i++) { const o = nextThink(m, bot).find((k) => k.type === 'buy'); if (o) return o.kind; } return null; } };
}

test('salvage: facing more enemy combat tanks, the bot buys a light before its next salvage tank; with none of them seen the salvage tank', () => {
  const { m, bot, near, buys } = secondMule();
  assert.equal(buys(bot), 'salvage', 'nothing in sight');
  near(-220); // in sight of its start tanks: unseen ones do not count (t44)
  nextThink(m, bot); // the bot sees the enemy a think late
  assert.equal(buys(bot), 'light', 'outnumbered: a light first');
});

test('building by rule (issue #233): the Workshop right after the HQ, then the Tank Works, an unfinished building goes on', () => {
  const setup = (money) => {
    const m = staged([{ side: 0, kind: 'light', x: 120, z: 141 }, { side: 0, kind: 'salvage', x: 110, z: 160 }, { side: 1, kind: 'light', x: 385, z: 141 }], 4);
    m.money[0] = money;
    return { m, bot: createBot(0, { seed: 4 }) };
  };
  const next = (m, bot, n = 1) => { const out = []; for (let i = 0; i < n; i++) out.push(...nextThink(m, bot).filter((o) => ['buy', 'place', 'continue'].includes(o.type))); return out; };
  { // the Workshop before anything else, once the money is there
    const { m, bot } = setup(RULES.structure.workshop.cost - 1000);
    assert.deepEqual(next(m, bot), []);
    m.money[0] = RULES.structure.workshop.cost;
    assert.equal(next(m, bot)[0]?.kind, 'workshop');
  }
  { // the Tank Works only with a finished Workshop and its price in hand
    const { m, bot } = setup(0);
    const ws = giveWorkshop(m, 0), price = RULES.structure.tankWorks.cost;
    assert.ok(!next(m, bot, 3).some((o) => o.kind === 'tankWorks'));
    m.money[0] = price; ws.built = 0.5;
    assert.deepEqual(next(m, bot)[0], { type: 'continue', structure: ws.id, why: 'continue' }, 'nobody works on it: a Mule goes on');
    ws.built = 1;
    assert.ok(next(m, bot, 2).some((o) => o.type === 'place' && o.kind === 'tankWorks'));
  }
  { // a wall-to-wall Workshop: no site, and the bot thinks on
    const { m, bot } = setup(320000), { width } = STRUCTURES.workshop;
    STRUCTURES.workshop.width = 2 * fixture.width;
    try { assert.ok(!next(m, bot, 3).some((o) => o.type === 'place')); } finally { STRUCTURES.workshop.width = width; }
  }
});

test('power by rule (issue #234): a Plant beside its buildings once its power is used up, no turret before it, and a cut cable is mended', () => {
  const m = staged([{ side: 0, kind: 'light', x: 120, z: 141 }, { side: 0, kind: 'salvage', x: 110, z: 160 }, { side: 1, kind: 'light', x: 385, z: 141 }], 4), bot = createBot(0, { seed: 4 });
  giveWorkshop(m, 0); giveTankWorks(m, 0);
  m.money[0] = 1e6;
  const next = (n) => { const out = []; for (let i = 0; i < n; i++) out.push(...nextThink(m, bot).filter((o) => ['place', 'mend'].includes(o.type))); return out; };
  const first = next(8);
  assert.deepEqual([...new Set(first.map((o) => o.kind))], ['plant'], 'both the HQ makes are used: nothing else is placed');
  const o = first[0], r = orderBuild(m, 0, null, o.kind, o.x, o.z, o.dir);
  assert.ok(r.ok, r.reason);
  for (let i = 0; i < 90 / SIM_DT && !m.structures.some((s) => s.kind === 'plant' && s.built === 1); i++) { stepMatch(m); drainEvents(m); }
  const plant = m.structures.find((s) => s.kind === 'plant');
  stepMatch(m);
  assert.deepEqual(networkOf(m, plant), { made: 8, used: 2 }, 'joined by itself');
  const p = m.cables[0].pieces[0];
  damagePiece(m, p, 1e3);
  assert.deepEqual(next(3).find((k) => k.type === 'mend'), { type: 'mend', piece: p.id, why: 'mend' });
});

test('saving for the Tank Works never starves the defence: an enemy near its base or a missing site end it; a lost Workshop is saved for and stands again', () => {
  const setup = (money) => {
    const m = staged([{ side: 0, kind: 'light', x: 120, z: 141 }, { side: 0, kind: 'light', x: 120, z: 150 }, { side: 0, kind: 'salvage', x: 110, z: 160 }, { side: 1, kind: 'light', x: 385, z: 141 }], 4);
    m.tanks.push(...[0, 1].map((i) => createTank({ id: m.nextId++, side: 0, kind: 'buggy', x: 100, z: 160 + 10 * i }))); // the scouts stand already
    m.time = 61;
    const ws = giveWorkshop(m, 0), bot = createBot(0, { seed: 4, ...TEACH });
    nextThink(m, bot); m.time += 60; m.money[0] = money; // a minute of saving: 100K and more of these are kept back
    return { m, ws, bot };
  };
  const buy = (m, bot, n = 1) => { for (let i = 0; i < n; i++) { const o = nextThink(m, bot).find((k) => k.type === 'buy' || k.type === 'place'); if (o) return o; } return undefined; };
  { // calm: it saves
    const { m, bot } = setup(190000);
    assert.equal(buy(m, bot), undefined, 'calm: saving, no light');
  }
  { // an enemy near its HQ: it buys a light at once
    const { m, bot } = setup(190000), foe = m.tanks.find((t) => t.side === 1);
    foe.x = hqOf(m, 0).x + 40; foe.z = hqOf(m, 0).z;
    assert.equal(buy(m, bot, 2)?.kind, 'light', 'threat: the light comes first');
  }
  { // no site anywhere: it stops saving after the failed try
    const { m, bot } = setup(RULES.structure.tankWorks.cost), { width } = STRUCTURES.tankWorks;
    STRUCTURES.tankWorks.width = 2 * fixture.width; // wider than the level: no ground fits
    try {
      assert.notEqual(buy(m, bot, 3)?.type, 'place');
      m.money[0] = 190000;
      assert.equal(buy(m, bot, 3)?.type, 'buy', 'no site: it buys again');
    } finally { STRUCTURES.tankWorks.width = width; }
  }
  { // a lost Workshop: nothing that fights can be bought, its price is saved and it is ordered as soon as that is there
    const { m, ws, bot } = setup(90000);
    ws.ruin = true; ws.hp = 0;
    assert.equal(buy(m, bot, 2), undefined, 'saving for a new one');
    m.money[0] = RULES.structure.workshop.cost;
    assert.equal(buy(m, bot, 2)?.kind, 'workshop');
  }
});

test('salvage: it never buys a second salvage tank with fewer than 3 wrecks lying', () => {
  const m = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 3 });
  const bot = createBot(0, { seed: 3 });
  m.time = 250; // past the opening, in which the Jackals come first
  m.money[0] = 1000000;
  giveWorkshop(m, 0); // story 06: without a Workshop the second salvage tank waits for it
  m.tanks.push(createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: 120, z: 141, auto: true }));
  for (let i = 0; i < 2; i++) m.wrecks.push({ id: m.nextId++, side: 1, kind: 'light', x: 200 + 10 * i, z: 141, heading: 0, turret: 0 });
  for (let i = 0; i < 5; i++) assert.notEqual(nextThink(m, bot).find((o) => o.type === 'buy')?.kind, 'salvage');
  m.wrecks.push({ id: m.nextId++, side: 1, kind: 'light', x: 230, z: 141, heading: 0, turret: 0 });
  assert.equal(nextThink(m, bot).find((o) => o.type === 'buy')?.kind, 'salvage', 'with 3 wrecks a second one');
});

const STRAIGHT = 3; // a seed whose strikes take the straight road first (issue #237: two in three go round; tests/bot_base.test.js)
/** A staged match with `n` lights of side 0 near its base and one enemy light far off. */
function strikeMatch(n, seed = 1) {
  return staged([
    ...Array.from({ length: n }, (_, i) => ({ side: 0, kind: 'light', x: 110 + 4 * i, z: 120 + 12 * i })),
    { side: 1, kind: 'light', x: 380, z: 141 },
  ], seed);
}

test('strike: with STRIKE_MIN combat tanks it orders an attack on the enemy HQ from all but GUARD tanks, and does not re-order a tank that has it', () => {
  const m = strikeMatch(STRIKE_MIN);
  const bot = createBot(0, { seed: STRAIGHT });
  let strike = null;
  for (let i = 0; i < 5 && !strike; i++) strike = nextThink(m, bot).find((o) => o.type === 'attack' && o.target === hqOf(m, 1).id);
  assert.ok(strike, 'an attack on the enemy HQ');
  assert.equal(strike.ids.length, STRIKE_MIN - GUARD);
  const home = hqOf(m, 0);
  const nearest = [...m.tanks.filter((t) => t.side === 0)].sort((a, b) => Math.hypot(a.x - home.x, a.z - home.z) - Math.hypot(b.x - home.x, b.z - home.z)).slice(0, GUARD).map((t) => t.id);
  for (const id of nearest) assert.ok(!strike.ids.includes(id), 'the GUARD nearest its HQ stay home');
  carryOut(m, [strike]);
  for (let i = 0; i < 4; i++) {
    const again = nextThink(m, bot).find((o) => o.type === 'attack' && o.target === hqOf(m, 1).id);
    assert.equal(again, undefined, 'tanks that already have the HQ as target are not re-ordered');
  }
});

test('strike: an enemy HQ its side has not found yet (#232): the strike drives to the enemy start point, and attacks the HQ once it is seen', () => {
  const m = strikeMatch(STRIKE_MIN);
  const foeHq = hqOf(m, 1), start = baseOf(fixture, 1);
  foeHq.seen = [false, true];
  const bot = createBot(0, { seed: STRAIGHT });
  let move = null;
  for (let i = 0; i < 5 && !move; i++) {
    const orders = nextThink(m, bot);
    assert.equal(orders.find((o) => o.target === foeHq.id), undefined, 'no order names the hidden HQ');
    move = orders.find((o) => o.type === 'move' && o.why === 'strike');
  }
  assert.equal(move?.ids.length, STRIKE_MIN - GUARD);
  assert.ok(Math.hypot(move.x - start.x, move.z - start.z) <= 20, 'to the enemy start point');
  foeHq.seen = [true, true];
  let strike = null;
  for (let i = 0; i < 5 && !strike; i++) strike = nextThink(m, bot).find((o) => o.type === 'attack' && o.target === foeHq.id);
  assert.ok(strike, 'found: an attack on it');
});

test('#257: through a field of wrecks the heavy units go first; the lighter ones wait until those will be there before them, and not for ever', () => {
  const stage = (wrecks, kinds = ['heavy', 'light', 'light']) => {
    const m = staged([...kinds.map((kind, i) => ({ side: 0, kind, x: 110 + 4 * i, z: 130 + 12 * i })), { side: 1, kind: 'light', x: 380, z: 141 }], 1);
    const hq = hqOf(m, 1);
    for (let i = 0; i < wrecks; i++) m.wrecks.push({ id: 800 + i, side: 0, kind: 'heavy', x: hq.x - 40 + 7 * (i % 2), z: hq.z - 18 + 7 * i, heading: 0, turret: 0 });
    return m;
  };
  const strikes = (m, bot) => nextThink(m, bot).filter((o) => o.type === 'attack' && o.target === hqOf(m, 1).id);
  const first = (m, bot) => { for (let i = 0; i < 6; i++) { const o = strikes(m, bot); if (o.length) return o[0]; } return null; };
  { // no wrecks: all together, as before
    const m = stage(0); assert.equal(first(m, createBot(0, { seed: STRAIGHT })).ids.length, 3);
  }
  { // only equals: nobody waits
    const m = stage(6, ['light', 'light', 'light']); assert.equal(first(m, createBot(0, { seed: STRAIGHT })).ids.length, 3);
  }
  const m = stage(6), bot = createBot(0, { seed: STRAIGHT }), [bison, a, b] = m.tanks;
  const o = first(m, bot);
  assert.deepEqual(o.ids, [bison.id], 'the Bison goes first'); carryOut(m, [o]);
  assert.deepEqual(strikes(m, bot), [], 'the Jackals wait');
  bison.x = 300; // well on its way: it will be at the wrecks before them
  assert.deepEqual(strikes(m, bot)[0]?.ids, [a.id, b.id], 'now the Jackals follow');
  { // a Bison that does not get on: they go after a while all the same
    const n = stage(6), slow = createBot(0, { seed: STRAIGHT }), t0 = first(n, slow); carryOut(n, [t0]);
    let at = null; const from = n.time;
    for (let i = 0; i < 120 && at === null; i++) if (strikes(n, slow).some((k) => k.ids.includes(n.tanks[1].id))) at = n.time - from;
    assert.ok(at !== null && at > 5 && at <= 45, `after ${at} s`);
  }
});

/** A finished Workshop of `side` 20 m behind its HQ on the open fixture (no placement site there): only what the bot reads. */
function fakeWorkshop(m, side) {
  const base = baseOf(m.level, side), back = side === 0 ? -36 : 36; // 20 m behind where hqMatch puts the HQ, which may have fallen
  const s = { id: 200000 + side, side, kind: 'workshop', x: base.x + back, z: base.z, heading: side * Math.PI, length: 14, width: 12, height: 5, hp: 900, built: 1, level: 1, upgrade: 0, ruin: false, seen: [side === 0, side === 1], hitAt: -Infinity };
  m.structures.push(s);
  return s;
}

test('story 11: with the enemy HQ down its Workshop is the strike goal; with its own HQ down the bot buys only at its Workshop', () => {
  const m = strikeMatch(STRIKE_MIN);
  const ws = fakeWorkshop(m, 1);
  damageStructure(m, hqOf(m, 1), 1e9, null);
  while (m.time < 1) stepMatch(m);
  assert.equal(ws.seen[0], true, 'the enemy is shown the Workshop when the HQ falls');
  const bot = createBot(0, { seed: STRAIGHT });
  let strike = null;
  for (let i = 0; i < 5 && !strike; i++) strike = nextThink(m, bot).find((o) => o.type === 'attack' && o.why === 'strike');
  assert.equal(strike?.target, ws.id);
  const own = hqMatch(fixture, buildNavGrid(fixture), { mode: 'duel', seed: 3 });
  own.money[0] = 1000000;
  own.time = SALVAGE_AFTER + 1;
  damageStructure(own, hqOf(own, 0), 1e9, null);
  const b0 = createBot(0, { seed: 3 });
  assert.equal(nextThink(own, b0).find((o) => o.type === 'buy'), undefined, 'no HQ, no Workshop: nothing to buy');
  fakeWorkshop(own, 0);
  const b1 = createBot(0, { seed: 3, ...TEACH });
  let bought = null;
  for (let i = 0; i < 5 && !bought; i++) bought = nextThink(own, b1).find((o) => o.type === 'buy');
  assert.equal(KINDS[bought?.kind]?.buyAt, 'workshop');
});

test('defence: when its HQ loses hp the combat tanks go for the nearest enemy tank within HQ_DEFEND_R, then back to the base attack after DEFEND_FOR', () => {
  const m = strikeMatch(STRIKE_MIN + 1);
  const raider = m.tanks.at(-1);
  raider.x = hqOf(m, 0).x + HQ_DEFEND_R - 15; raider.z = 141; // inside the radius, out of the lights' range
  const bot = createBot(0, { seed: STRAIGHT });
  let o = null;
  for (let i = 0; i < 5 && !o; i++) { const r = nextThink(m, bot).find((k) => k.type === 'attack' && k.target === hqOf(m, 1).id); if (r) { o = r; carryOut(m, [r]); } }
  assert.ok(o, 'the strike is on');
  hqOf(m, 0).hp -= 50;
  const def = nextThink(m, bot).find((k) => k.type === 'attack' && k.target === raider.id);
  assert.ok(def, 'an attack on the raider');
  assert.ok(def.ids.length > STRIKE_MIN - GUARD, 'the strike group is called back too');
  carryOut(m, [def]);
  m.time += DEFEND_FOR + 2;
  const back = [];
  for (let i = 0; i < 3; i++) back.push(...nextThink(m, bot).filter((k) => k.type === 'attack' && k.target === hqOf(m, 1).id));
  assert.ok(back.length, 'back to the base attack');
});

test('gunless tanks: attack orders never list a salvage tank, and a side of only salvage tanks gives no attack order', () => {
  const m = staged([
    { side: 0, kind: 'light', x: 110, z: 141 }, { side: 0, kind: 'light', x: 114, z: 150 }, { side: 0, kind: 'light', x: 118, z: 132 },
    { side: 0, kind: 'salvage', x: 105, z: 141 }, { side: 1, kind: 'light', x: 380, z: 141 },
  ]);
  const log = [];
  runBot(m, checked(createBot(0, { seed: 2 }), log), 30);
  assert.ok(log.some((l) => l.order.type === 'attack'), 'it attacked');
  const only = staged([{ side: 0, kind: 'salvage', x: 105, z: 141 }, { side: 1, kind: 'light', x: 380, z: 141 }]);
  const log2 = [];
  runBot(only, checked(createBot(0, { seed: 2 }), log2), 30);
  assert.ok(!log2.some((l) => l.order.type === 'attack' || l.order.type === 'move'), 'no combat order for a gunless-only side');
});

test('repair: a retreated tank below the auto level goes to the repair bay when no enemy is near; not while one is, not again for a while; never without a bay', () => {
  const setupRepair = (foe, bay = true) => {
    const m = staged([
      { side: 0, kind: 'heavy', x: 150, z: 141, hp: 50 }, { side: 0, kind: 'light', x: 150, z: 160 }, { side: 0, kind: 'light', x: 150, z: 120 },
      { side: 1, kind: 'light', ...foe },
    ], 2);
    giveWorkshop(m, 0); giveTankWorks(m, 0);
    if (bay) { givePlant(m, 0); giveRepairBay(m, 0); } // issue #242: units are mended only there, and the HQ's power is used by the two shops
    updatePower(m);
    m.money[0] = 500000; // enough for a full repair plus the reserve
    return { m, bot: createBot(0, { seed: 2 }) };
  };
  const none = setupRepair({ x: 385, z: 141 }, false);
  for (let i = 0; i < 6; i++) assert.equal(nextThink(none.m, none.bot).find((k) => k.type === 'repair'), undefined, 'no repair bay');
  const far = setupRepair({ x: 385, z: 141 });
  let o = null;
  for (let i = 0; i < 6 && !o; i++) o = nextThink(far.m, far.bot).find((k) => k.type === 'repair');
  assert.ok(o, 'a repair order');
  assert.deepEqual(o.ids, [far.m.tanks[0].id]);
  assert.equal(nextThink(far.m, far.bot).find((k) => k.type === 'repair'), undefined, 'not again at once');
  const poor = setupRepair({ x: 385, z: 141 });
  poor.m.money[0] = 10000; // a full repair of the hurt heavy costs ~122K: it stays out
  for (let i = 0; i < 6; i++) assert.equal(nextThink(poor.m, poor.bot).find((k) => k.type === 'repair'), undefined, 'cannot pay');
  const near = setupRepair({ x: 170, z: 141 });
  for (let i = 0; i < 6; i++) assert.equal(nextThink(near.m, near.bot).find((k) => k.type === 'repair'), undefined, 'an enemy is near');
});

test('fog of war: the bot does not go for an enemy tank its side cannot see, and does once it is in sight', () => {
  // A raider inside HQ_DEFEND_R but out of the vision of the HQ (80 m) and of the lights (70 m).
  const m = staged([
    { side: 0, kind: 'light', x: 98, z: 131 }, { side: 0, kind: 'light', x: 98, z: 151 },
    { side: 1, kind: 'light', x: m0x() + 85, z: 141 },
  ]);
  const raider = m.tanks[2];
  const bot = createBot(0, { seed: 1 });
  nextThink(m, bot);
  hqOf(m, 0).hp -= 50; // hit (by a hidden shooter): the defence is on, but there is nobody in sight to answer
  for (let i = 0; i < 3; i++) {
    assert.equal(nextThink(m, bot).find((o) => o.type === 'attack' && o.target === raider.id), undefined, 'no attack on an unseen tank');
  }
  raider.x = m0x() + 60; // now in sight of the HQ: the control, the same hit answered once the raider is seen
  let def = null;
  for (let i = 0; i < 3 && !def; i++) def = nextThink(m, bot).find((o) => o.type === 'attack' && o.target === raider.id);
  assert.ok(def, 'an attack on the raider once it is seen');
});

function m0x() { return baseOf(fixture, 0).x; }

test('fog of war: no attack on a tank that left sight since the previous think (the control: it is attacked while seen)', () => {
  const m = staged([{ side: 0, kind: 'light', x: 200, z: 135 }, { side: 0, kind: 'light', x: 200, z: 147 }, { side: 1, kind: 'light', x: 222, z: 141 }]);
  const foe = m.tanks[2];
  const bot = createBot(0, { seed: 1 });
  assert.ok(nextThink(m, bot).find((o) => o.type === 'attack' && o.target === foe.id), 'in sight and in range: attacked');
  foe.x = 300; // out of the lights' 70 m (and the HQ's)
  for (let i = 0; i < 3; i++) assert.equal(nextThink(m, bot).find((o) => o.type === 'attack' && o.target === foe.id), undefined);
});

test('fog of war: an enemy that left sight still counts for buying, until SEEN_FOR', () => {
  const { m, bot, near, buys } = secondMule();
  near(-220); // three enemy guns in sight of its two lights
  nextThink(m, bot);
  near(220); // gone back into the fog
  assert.equal(buys(bot), 'light', 'remembered: still outnumbered');
  m.time += SEEN_FOR + 1;
  assert.equal(buys(bot), 'salvage', 'forgotten: the salvage tank again');
});

test('fog of war: the driver drops a queued attack whose target left sight before it was carried out', () => {
  const m = staged([{ side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 222, z: 141 }]);
  const [mine, foe] = m.tanks;
  let decisions = 0;
  const fake = { side: 0, get decisions() { return decisions; }, think: () => (decisions ? [] : (decisions = 1, [{ type: 'attack', ids: [mine.id], target: foe.id, why: 'focus' }])), report() {} }; // one think only, so the queue is kept
  const d = createBotDriver(fake);
  m.plans.queue.push({}); // a chase waiting: the order is held back this step
  assert.equal(d.step(m), null);
  m.plans.queue.length = 0;
  foe.x = 300; // out of sight now
  for (let i = 0; i < 20; i++) d.step(m);
  assert.equal(d.stats.orders, 0, 'not carried out');
  assert.equal(mine.target, null);
});

test('repair money: what the tank in the repair bay still costs stays out of the buy money', () => {
  const think = (repairing) => {
    const m = staged([{ side: 0, kind: 'light', x: 150, z: 141, hp: 10 }, { side: 0, kind: 'light', x: 150, z: 150 }, { side: 0, kind: 'heavy', x: 150, z: 130 },
      { side: 0, kind: 'salvage', x: 150, z: 160 }, { side: 0, kind: 'buggy', x: 140, z: 160 }, { side: 0, kind: 'buggy', x: 140, z: 170 }, { side: 1, kind: 'light', x: 385, z: 141 }], 2);
    giveWorkshop(m, 0); // story 06: not saving up for one
    m.money[0] = 160000; // a light is 100K and RESERVE 50K: it fits; the repair of the hurt light (about 53K) does not
    m.time = 61; // past RESERVE_AFTER (60)
    if (repairing) m.tanks[0].repair = { seq: 0, phase: 'fix', k: 0, at: 0, building: null }; // on a repair bay (issue #242)
    return nextThink(m, createBot(0, { seed: 2, ...TEACH })).find((o) => o.type === 'buy'); // story 12: the teacher (the mask keeps the owed money out for the model too)
  };
  assert.equal(think(false)?.kind, 'light', 'control: it buys with 160');
  assert.equal(think(true), undefined, 'the repair is owed first');
});

/** For the rest of test `t` a match starts as in the game, not as in old_opening.js: with the Workshop, the Tank Works and their units to pay, the old one (no money, two Jackals) is too poor for the times asked here. */
function gameStart(t) {
  const old = { duelStart: RULES.duelStart, startMoney: RULES.startMoney };
  Object.assign(RULES, { duelStart: { salvage: 1, light: 0, heavy: 0 }, startMoney: 150000 });
  t.after(() => Object.assign(RULES, old));
}

// Issue #139 (the Beetle, schema version 3): the teacher buys it to guard its Mules, and bot.js drives it (the model has no driving).
test('Beetle: a teacher run on the fixture with a Mule out buys a Beetle, the first only after its Workshop is placed (F2, no Badger seen)', async (t) => {
  // The fixture has no neutral scrap: a scrapyard in the middle, so the Mule has something to fetch ("scrap left on the island").
  const yard = { ...fixture, scrap: [['heap', 240, 130], ['car', 236, 152], ['bars', 246, 141]].map(([kind, x, z]) => ({ kind, x, z, heading: 0 })) };
  gameStart(t);
  for (const seed of [1, 2]) {
    const muleAt = [Infinity, Infinity];
    const { logs, events } = duel(yard, seed, { maxTime: 400, botOpts: TEACH, onStep: (m) => {
      for (const t of m.tanks) if (t.kind === 'salvage' && t.hp > 0 && !(t.exit && !t.exit.arrived)) muleAt[t.side] = Math.min(muleAt[t.side], m.time);
    } });
    for (const s of [0, 1]) {
      const buy = logs[s].find((l) => l.order.type === 'buy' && l.order.kind === 'mortar');
      assert.ok(muleAt[s] < 180, `seed ${seed} side ${s}: a Mule is out`);
      const ws = events.find((e) => e.type === 'placed' && e.side === s && e.kind === 'workshop');
      console.log(`# seed ${seed} side ${s}: Mule out ${muleAt[s].toFixed(0)} s, Workshop placed ${ws?.time.toFixed(0)} s, first Beetle ${buy?.time.toFixed(0)} s`);
      assert.ok(buy && buy.time > muleAt[s], `seed ${seed} side ${s}: a Beetle bought after its Mule came out`);
      assert.ok(ws && buy.time > ws.time, `seed ${seed} side ${s}: the first Beetle after the Workshop saving`);
      await t.test(`seed ${seed} side ${s}: within 120 s of it`, () => assert.ok(buy.time <= ws.time + 120));
    }
  }
});

test('Beetle: a bot Beetle near an enemy Hare at 10 m drives away (never holds inside its minRange)', () => {
  for (let seed = 1; seed <= 3; seed++) {
    const m = staged([{ side: 0, kind: 'mortar', x: 200, z: 141 }, { side: 1, kind: 'buggy', x: 210, z: 141 }], seed);
    const [beetle, hare] = m.tanks;
    const from = { x: hare.x, z: hare.z };
    const d = runBot(m, createBot(0, { seed }), 8);
    assert.ok(d.stats.why['beetle-flee'] >= 1, `seed ${seed}: a flee order (${JSON.stringify(d.stats.why)})`);
    const away = Math.hypot(beetle.x - from.x, beetle.z - from.z);
    assert.ok(beetle.hp <= 0 || away > 10 + 8, `seed ${seed}: the Beetle drove away from the Hare (${away.toFixed(1)} m from where it was)`);
  }
});

test('Beetle: with a Mule out it escorts it, holding 15 to 25 m behind it', () => {
  const m = staged([{ side: 0, kind: 'mortar', x: 120, z: 141 }, { side: 0, kind: 'salvage', x: 200, z: 141 }, { side: 1, kind: 'light', x: 380, z: 100 }]);
  const [beetle, mule] = m.tanks;
  const d = runBot(m, createBot(0, { seed: 2 }), 25, (mm) => { mule.path = null; mule.auto = false; }); // the Mule stands still
  const gap = Math.hypot(beetle.x - mule.x, beetle.z - mule.z);
  assert.ok(d.stats.why['beetle-escort'] >= 1, JSON.stringify(d.stats.why));
  assert.ok(gap >= 15 - 3 && gap <= 25 + 3, `the Beetle holds ${gap.toFixed(1)} m from the Mule`);
  assert.ok(beetle.x < mule.x, 'on the Mule\'s home side (behind it)');
});

test('Beetle (F3): it besieges a seen Badger from 50 to 58 m, but never holds where a seen Hornet reaches (range plus the full height bonus)', async () => {
  const { pickSite } = await import('../src/sim/bot_build.js');
  const { structureMaxHp } = await import('../src/sim/structures.js');
  const place = (m, kind, prefer = 'front') => {
    m.money[1] = 1e6;
    const o = pickSite(m, 1, kind, prefer);
    const r = orderPlace(m, 1, kind, o.x, o.z);
    assert.ok(r.ok, `${kind} placed: ${r.reason}`);
    const s = m.structures.find((k) => k.id === r.id);
    s.built = 1; s.hp = structureMaxHp(s); s.seen = [true, true];
    m.money[1] = 0;
    return s;
  };
  const setup = () => staged([{ side: 0, kind: 'mortar', x: 150, z: 141 }, { side: 0, kind: 'light', x: 200, z: 141 }, { side: 1, kind: 'light', x: 430, z: 141 }]);
  // A Badger alone: the Beetle holds 50 to 58 m from it.
  const m = setup(), beetle = m.tanks[0];
  const badger = place(m, 'gunTurret');
  const d = runBot(m, createBot(0, { seed: 4 }), 30, (mm) => { mm.tanks[1].path = null; }); // the spotter stands
  const gap = Math.hypot(beetle.x - badger.x, beetle.z - badger.z);
  assert.ok(d.stats.why['beetle-siege'] >= 1, JSON.stringify(d.stats.why));
  assert.ok(gap >= 50 - 4 && gap <= 58 + 4, `${gap.toFixed(1)} m from the Badger`);
  // A Hornet beside it: no siege hold within its reach.
  const m2 = setup(), b2 = m2.tanks[0];
  place(m2, 'gunTurret');
  const hornet = place(m2, 'rocketTurret');
  const reach = RULES.structure.rocketTurret.range * (1 + RULES.heightBonusMax);
  let closest = Infinity;
  const d2 = runBot(m2, createBot(0, { seed: 4 }), 30, (mm) => { mm.tanks[1].path = null; closest = Math.min(closest, Math.hypot(b2.x - hornet.x, b2.z - hornet.z)); });
  assert.ok(!(d2.stats.why['beetle-siege'] > 0), `no siege inside a Hornet's reach: ${JSON.stringify(d2.stats.why)}`);
  assert.ok(closest > reach, `${JSON.stringify(d2.stats.why)} ${JSON.stringify(m2.structures.map((k) => [k.kind, Math.round(k.x), Math.round(k.z)]))} the Beetle kept ${closest.toFixed(1)} m from the Hornet (reach ${reach.toFixed(1)} m)`);
});

// Issue #140 (the Lynx, schema version 4): the teacher buys it as the Mule's escort and against a seen Badger; bot.js holds it outside a Badger's reach.
test('Lynx: a teacher run on the fixture with a Mule out buys a Lynx (and still a Beetle), the first only after its Workshop is placed, within 250 s of it', (t) => {
  const yard = { ...fixture, scrap: [['heap', 240, 130], ['car', 236, 152], ['bars', 246, 141]].map(([kind, x, z]) => ({ kind, x, z, heading: 0 })) };
  gameStart(t);
  for (const seed of [1, 2]) {
    const { logs, events } = duel(yard, seed, { maxTime: 400, botOpts: TEACH });
    for (const s of [0, 1]) {
      const buys = logs[s].filter((l) => l.order.type === 'buy');
      const lynx = buys.find((l) => l.order.kind === 'lynx'), beetle = buys.find((l) => l.order.kind === 'mortar');
      const ws = events.find((e) => e.type === 'placed' && e.side === s && e.kind === 'workshop');
      assert.ok(beetle, `seed ${seed} side ${s}: a Beetle bought (${buys.map((l) => l.order.kind).join(' ')})`);
      assert.ok(lynx, `seed ${seed} side ${s}: a Lynx bought (${buys.map((l) => l.order.kind).join(' ')})`);
      console.log(`# seed ${seed} side ${s}: Workshop placed ${ws?.time.toFixed(0)} s, first Beetle ${beetle.time.toFixed(0)} s, first Lynx ${lynx.time.toFixed(0)} s`);
      assert.ok(ws && lynx.time > ws.time && lynx.time <= ws.time + 250, `seed ${seed} side ${s}: the first Lynx after the Workshop, within 250 s of it: the Tank Works and the Plant come first, and once a Jackal (150 s before the base building)`);
    }
  }
});

test('Lynx: against a seen enemy Badger it holds 46 to 47 m from its footprint (outside its 45 m), kills it and takes no hit there', () => {
  for (const [x, seed] of [[185, 1], [205, 2], [225, 3]]) { // 53 m out, 33 m in, 13 m in
    const m = staged([{ side: 0, kind: 'lynx', x, z: 141 }], seed);
    const badger = { id: 200050, side: 1, kind: 'gunTurret', x: 240, z: 141, heading: 0, length: 4, width: 4, height: 3, hp: RULES.structure.gunTurret.hp, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null, turret: Math.PI, reload: 0, lock: null };
    m.structures.push(badger);
    const lynx = m.tanks[0];
    let held = null, killedAt = null; // the Lynx's hp when it first stood in the band; its gap when the Badger fell
    const d = runBot(m, createBot(0, { seed }), 60, () => {
      const g = hqGap(badger, lynx.x, lynx.z);
      if (held === null && !lynx.path && g >= 46 && g <= 47) held = lynx.hp;
      if (killedAt === null && (badger.hp <= 0 || badger.ruin)) killedAt = g;
    });
    assert.ok(d.stats.why['lynx-hold'] >= 1, `seed ${seed}: a hold order (${JSON.stringify(d.stats.why)})`);
    assert.ok(held !== null, `seed ${seed}: the Lynx stood 46 to 47 m from the Badger`);
    assert.ok(badger.hp <= 0 || badger.ruin, `seed ${seed}: the Badger is destroyed (${badger.hp} hp left)`);
    assert.equal(lynx.hp, held, `seed ${seed}: no hit taken once it held (${held} -> ${lynx.hp})`);
    assert.ok(killedAt >= 46 && killedAt <= 47, `seed ${seed}: it fired from the band to the end (${killedAt?.toFixed(2)} m)`);
  }
});

test('Lynx: sent at a Badger again (an attack order: a chase to 0.8 of its range) after a hold, it turns back to the band before the Badger reaches it', () => {
  for (const seed of [1, 2, 3]) {
    const m = staged([{ side: 0, kind: 'lynx', x: 185, z: 141 }], seed);
    const badger = { id: 200050, side: 1, kind: 'gunTurret', x: 240, z: 141, heading: 0, length: 4, width: 4, height: 3, hp: 1e6, built: 1, level: 1, upgrade: 0, ruin: false, seen: [true, true], hitAt: null, turret: Math.PI, reload: 0, lock: null };
    m.structures.push(badger);
    const lynx = m.tanks[0], bot = createBot(0, { seed });
    runBot(m, bot, 15);
    const g = hqGap(badger, lynx.x, lynx.z);
    assert.ok(g >= 46 && g <= 47, `seed ${seed}: it holds (${g.toFixed(2)} m)`);
    Object.assign(lynx, { x: 185, z: 141, path: null, dest: null, speed: 0, target: null, hp: RULES.lynx.hp }); // back out, the same bearing
    assert.ok(orderAttack(m, 0, [lynx.id], badger.id).ok);
    let min = Infinity;
    runBot(m, bot, 25, () => { min = Math.min(min, hqGap(badger, lynx.x, lynx.z)); });
    assert.ok(min > RULES.structure.gunTurret.range, `seed ${seed}: never within the Badger's reach (${min.toFixed(2)} m)`);
    assert.equal(lynx.hp, RULES.lynx.hp, `seed ${seed}: no hit`);
  }
});

// Issue #286: the computer reads only the wrecks its side has seen (structures.js wreckKnown).
{
  const policyFacts = () => { const seen = []; return { seen, policy: ({ facts }) => { seen.push(facts); return ACTION.wait; } }; };
  const lastFacts = (m, p, bot) => { const n = p.seen.length; nextThink(m, bot); assert.ok(p.seen.length > n, 'a macro decision'); return p.seen.at(-1); };

  test('#286: the wrecks input counts a wreck only once the side has seen it', () => {
    const m = staged([{ side: 0, kind: 'light', x: 110, z: 130 }, { side: 1, kind: 'light', x: 380, z: 141 }], 1);
    const w = { id: 800, side: 1, kind: 'light', x: 200, z: 141, heading: 0, turret: 0, seen: [false, false] };
    m.wrecks.push(w);
    const p = policyFacts(), bot = createBot(0, { seed: 1, policy: p.policy });
    assert.equal(lastFacts(m, p, bot).wrecks, 0, 'unseen');
    w.seen = [false, true];
    assert.equal(lastFacts(m, p, bot).wrecks, 0, 'seen by the other side only');
    w.seen = [true, false];
    assert.equal(lastFacts(m, p, bot).wrecks, 1, 'seen');
  });

  test('#286: an enemy tank stays in the memory when its wreck is not seen, and goes when it is', () => {
    const stage = (seen) => {
      const m = staged([{ side: 0, kind: 'light', x: 110, z: 130 }, { side: 1, kind: 'light', x: 150, z: 130 }], 1);
      const p = policyFacts(), bot = createBot(0, { seed: 1, policy: p.policy });
      assert.equal(lastFacts(m, p, bot).foeGuns, 1, 'in sight');
      const foe = m.tanks.find((t) => t.side === 1);
      m.tanks = m.tanks.filter((t) => t !== foe);
      m.wrecks.push({ id: foe.id, side: 1, kind: 'light', x: foe.x, z: foe.z, heading: 0, turret: 0, seen });
      return lastFacts(m, p, bot).foeGuns;
    };
    assert.equal(stage([false, false]), 1, 'its wreck is not seen: remembered where it was');
    assert.equal(stage([true, false]), 0, 'its wreck is seen: gone');
  });

  test('#286: five wrecks on the strike line that the side has not seen make the lighter units wait for nothing', () => {
    const run = (seen) => {
      const m = staged([...['heavy', 'light', 'light'].map((kind, i) => ({ side: 0, kind, x: 110 + 4 * i, z: 130 + 12 * i })), { side: 1, kind: 'light', x: 380, z: 141 }], 1);
      const hq = hqOf(m, 1);
      for (let i = 0; i < 6; i++) m.wrecks.push({ id: 800 + i, side: 0, kind: 'heavy', x: hq.x - 40 + 7 * (i % 2), z: hq.z - 18 + 7 * i, heading: 0, turret: 0, seen });
      const bot = createBot(0, { seed: STRAIGHT });
      for (let i = 0; i < 6; i++) { const o = nextThink(m, bot).find((k) => k.type === 'attack' && k.target === hq.id); if (o) return o.ids.length; }
      return null;
    };
    assert.equal(run([false, false]), 3, 'unseen: all go together');
    assert.equal(run([true, false]), 1, 'seen: the Bison goes first');
  });
}
