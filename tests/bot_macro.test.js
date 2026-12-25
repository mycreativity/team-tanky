// The computer player's hand-written macro rules (issue #298, src/sim/bot_macro.js): one decision from the facts bot.js gathers.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RULES, maxOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { DEFEND_FOR, GROUP_AT, buyChoice, groupAt, levelOf, macroDecide, mixOf } from '../src/sim/bot_macro.js';

const NORMAL = RULES.bot.normal;
/** Facts as bot.js macroFacts gives them: both extensions standing, 1M in hand, nothing owned, calm. */
const facts = (o = {}) => ({
  now: 200, money: 1000000, owed: 0, own: {}, foe: {}, pending: 0, live: 0, combat: 0, fighting: 0, fit: 0, foeGuns: 0,
  ws: { built: 1 }, tankWorks: true, threatAt: -Infinity, raiderNear: false, hqHurtAt: -Infinity, defendUntil: -Infinity,
  striking: false, strikeable: true, buggyAt: -Infinity, idleScouts: 0, noArtillery: false, artyReady: 0, loadout: null, ...o,
});

test('levelOf: the three difficulties of RULES.bot, an unknown one plays normal', () => {
  for (const d of ['easy', 'normal', 'hard']) assert.equal(levelOf(d), RULES.bot[d]);
  assert.equal(levelOf('nightmare'), NORMAL);
});

test('groupAt: the attack group grows from groupFirst to groupLast over GROUP_AT; hard attacks with more than easy', () => {
  assert.equal(groupAt(0, NORMAL), NORMAL.groupFirst);
  assert.equal(groupAt(GROUP_AT[1], NORMAL), NORMAL.groupLast);
  assert.equal(groupAt(10000, NORMAL), NORMAL.groupLast);
  for (const t of [GROUP_AT[0], (GROUP_AT[0] + GROUP_AT[1]) / 2, GROUP_AT[1]]) assert.ok(groupAt(t, RULES.bot.easy) < groupAt(t, RULES.bot.hard), `at ${t} s`);
});

test('the mix: no loadout buys Jackals, Lynxes, Bisons and Beetles; a loadout keeps to its kinds; one with nothing weighted buys what it has', () => {
  assert.deepEqual(mixOf(null).map(([k]) => k).sort(), ['heavy', 'light', 'lynx', 'mortar']);
  assert.deepEqual(mixOf(['light', 'buggy', 'atgm', 'radar']), [['light', RULES.botMix.light], ['buggy', RULES.botMix.buggy], ['atgm', RULES.botMix.atgm]], 'all it can fight or scout with (#501); the Owl has a rule of its own');
  assert.deepEqual(mixOf(['airdefence', 'radar']), [['airdefence', 1], ['radar', 1]], 'nothing weighted: what it has');
  assert.deepEqual(mixOf(['buggy']).map(([k]) => k), ['buggy'], 'only the scout: scouts');
});

test('buying: the kind it has least of for its weight, from a standing extension, saving for it, one at a time, never past the cap', () => {
  assert.equal(buyChoice(facts()), 'lynx', 'a tie of Jackal and Lynx: the cheaper');
  assert.equal(buyChoice(facts({ own: { lynx: 1 } })), 'light');
  assert.equal(buyChoice(facts({ own: { lynx: 2, light: 2 } })), 'heavy', 'a Bison is due');
  assert.equal(buyChoice(facts({ own: { lynx: 2, light: 2 }, money: 200000 })), null, 'it saves for the Bison');
  assert.equal(buyChoice(facts({ own: { lynx: 2, light: 2 }, money: 400000, owed: 200000 })), null, 'what the base keeps back is not there');
  assert.equal(buyChoice(facts({ tankWorks: false })), 'light', 'no tracked extension: wheeled units');
  assert.equal(buyChoice(facts({ ws: null, tankWorks: false })), null, 'no extension: nothing');
  assert.equal(buyChoice(facts({ pending: 1 })), null, 'one in the queue');
  assert.equal(buyChoice(facts({ live: RULES.unitCap })), null, 'the cap');
  assert.equal(buyChoice(facts({ loadout: ['mortar', 'buggy'], own: { buggy: 1 } })), 'mortar', 'within its loadout');
  assert.equal(buyChoice(facts({ foe: { light: 5 }, combat: 3, live: 3, own: { lynx: 1, heavy: 1, light: 1 }, loadout: ['light', 'lynx', 'buggy', 'laser'] })), 'buggy', 'against Jackals it wants Hares (#501)');
  assert.equal(buyChoice(facts({ combat: 5, fighting: 5 })), 'artillery', 'with five fighting units and its price to spare: the Scorpion');
  assert.equal(buyChoice(facts({ combat: 5, money: 400000 })), 'lynx', 'not saved for: the mix goes on');
  assert.notEqual(buyChoice(facts({ combat: 5, noArtillery: true })), 'artillery');
});

test('the decision: defend a raided base first, then attack with a full group from firstStrike on, then the Scorpion, a buy, a scout', () => {
  const raided = { hqHurtAt: 195, raiderNear: true, fighting: 3, fit: 3 };
  assert.deepEqual(macroDecide(facts(raided), NORMAL), { act: 'defend' });
  assert.notDeepEqual(macroDecide(facts({ ...raided, defendUntil: 210 }), NORMAL), { act: 'defend' }, 'not while defending');
  assert.notDeepEqual(macroDecide(facts({ ...raided, now: 195 + DEFEND_FOR + 1 }), NORMAL), { act: 'defend' }, 'an old hit');
  const n = groupAt(200, NORMAL);
  assert.deepEqual(macroDecide(facts({ fighting: n, fit: n }), NORMAL), { act: 'attack' });
  assert.notDeepEqual(macroDecide(facts({ fighting: n - 1, fit: n - 1 }), NORMAL), { act: 'attack' }, 'one short');
  assert.notDeepEqual(macroDecide(facts({ fighting: 9, fit: 9, now: NORMAL.firstStrike - 1 }), NORMAL), { act: 'attack' }, 'not before firstStrike');
  assert.notDeepEqual(macroDecide(facts({ fighting: 9, fit: 9, striking: true }), NORMAL), { act: 'attack' }, 'not while striking');
  assert.deepEqual(macroDecide(facts({ artyReady: 1 }), NORMAL), { act: 'volley' });
  assert.deepEqual(macroDecide(facts(), NORMAL), { act: 'buy', kind: 'lynx' });
  assert.deepEqual(macroDecide(facts({ money: 0, idleScouts: 1 }), NORMAL), { act: 'scout' });
  assert.equal(macroDecide(facts({ money: 0 }), NORMAL), null);
});

test('guard (hard): an enemy seen near its HQ is answered before any hit; normal waits for the hit', () => {
  const threat = { threatAt: 200, raiderNear: true, fighting: 2, fit: 2 };
  assert.deepEqual(macroDecide(facts(threat), RULES.bot.hard), { act: 'defend' });
  assert.notDeepEqual(macroDecide(facts(threat), NORMAL), { act: 'defend' });
});

test('#356: behind on the score in the final phase it attacks with its first group size, not the late one; a raid at home still comes first', () => {
  const late = { now: 500, fighting: NORMAL.groupFirst, fit: NORMAL.groupFirst, money: 0 };
  assert.ok(NORMAL.groupFirst < groupAt(500, NORMAL));
  assert.equal(macroDecide(facts({ ...late, behind: false }), NORMAL), null, 'ahead or even: it waits for the big group');
  assert.deepEqual(macroDecide(facts({ ...late, behind: true }), NORMAL), { act: 'attack' });
  assert.equal(macroDecide(facts({ ...late, behind: true, fit: 1 }), NORMAL), null, 'never a single unit');
  assert.deepEqual(macroDecide(facts({ ...late, behind: true, raiderNear: true, hqHurtAt: 495 }), NORMAL), { act: 'defend' });
});

const LOADABLE = UNIT_KINDS.filter((k) => KINDS[k].level), armed = (k) => RULES[k].range > 0;
const PAIRS = LOADABLE.flatMap((a, i) => LOADABLE.slice(i).map((b) => (a === b ? [a] : [a, b])));

test('no loadout leaves it without buying: every pair of kinds with a gun gets a unit with a gun (#501)', () => {
  for (const pair of PAIRS) {
    if (!pair.some((k) => armed(k) && !KINDS[k].needs)) continue; // the Bear has its own rule (bot_bear.js; the battles below)
    const own = {}, bought = [];
    for (let i = 0; i < 6; i++) {
      const live = bought.length, combat = bought.filter((k) => armed(k) && k !== 'buggy').length, kind = buyChoice(facts({ loadout: pair, own, live, combat }));
      if (!kind) break;
      assert.ok(pair.includes(kind) && (own[kind] ?? 0) < maxOf(kind), `${pair}: ${kind}`);
      own[kind] = (own[kind] ?? 0) + 1; bought.push(kind);
    }
    assert.ok(bought.some(armed), `${pair}: ${bought}`);
  }
});
test('in a battle too: with a Rhino, a Fox, a Scorpion or a Bear and nothing else for the line it buys what fights (#501)', () => {
  const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) }), nav = buildNavGrid(level);
  for (const loadout of [['breaker', 'mortar'], ['breaker', 'buggy'], ['breaker', 'uav'], ['breaker', 'raider'], ['breaker'], ['uav', 'raider'], ['artillery', 'uav'], ['superheavy', 'radar']]) {
    const m = createMatch(level, structuredClone(nav), { mode: 'duel', seed: 7, loadouts: [loadout, ['light']] }), driver = createBotDriver(createBot(0, { seed: 7 })), bought = [];
    while (!m.result && m.time < 240 && !bought.some(armed)) { driver.step(m); stepMatch(m); for (const e of drainEvents(m)) if (e.type === 'queued' && e.side === 0) bought.push(e.kind); }
    assert.ok(bought.some(armed), `${loadout}: ${bought}, ${Math.round(m.money[0] / 1000)}K left`);
  }
});
