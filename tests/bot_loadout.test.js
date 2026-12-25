// The computer opponent within a loadout (issue #271): bot against bot on the level played with the game's own opening
// (no units, RULES.startMoney) and mixed loadouts, one per side, from botLoadout (src/sim/loadout.js) at ranks 1 to 10 and a few made
// by hand. It never orders a unit outside its loadout (and so the match never has to refuse one), both sides buy and fight, and every
// battle ends.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { createMatch, drainEvents, liveCount, stepMatch } from '../src/sim/match.js';
import { pendingCount } from '../src/sim/build.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { allows, botLoadout } from '../src/sim/loadout.js';
import { maskOf, observe, fallbackPolicy, BUY_KIND, ACTION, ACTIONS } from '../src/sim/bot_brain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let valley;
before(async () => { valley = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL); });

const BATTLES = 20;
// no Jackal; the Jackal with a Bison and the Scorpion; tracks only (one unit); wheels only; the Bison alone; tracks only; wheels without a gun unit:
// a player's loadout can be any of these, and the bot plays it when it takes over a seat (#271)
// and the scout with tracked units only
const BY_HAND = [['buggy', 'mortar', 'lynx'], ['light', 'heavy', 'artillery'], ['lynx'], ['buggy', 'light'], ['heavy'], ['lynx', 'heavy'], ['buggy', 'mortar'],
  ['buggy', 'lynx'], ['buggy', 'heavy'], ['buggy', 'lynx', 'heavy']];
const IDLE = 1e6; // money with which a side that has a free place must buy: stuck bots ended with 1.5 to 2.8 million
// Seconds in a row a side may hold IDLE with a place free. Not judged on the last tick alone: an army at the unit cap saves up, and one that lost two units
// just before the end looked stuck (CI on x86, #433). Over 25 seeds of that battle: at most 28 s in a whole match, with half the money.
const IDLE_FOR = 30;
// Seconds by which each side has a fighting unit (not the scout). Was 240 (#294: up to 221 s with the trained model). #298 (hand-written macro on
// the level played, the first extension the one that makes a kind of its buying mix): at most 28 s measured over these battles.
const FIRST_GUN = 45;

/** The two loadouts of battle `i`: by hand for the first few, else botLoadout at a rank 1..10 from all units, seeded. */
function loadoutsOf(i) {
  if (i < BY_HAND.length) return [BY_HAND[i], BY_HAND[(i + 3) % BY_HAND.length]];
  return [0, 1].map((s) => botLoadout(1 + ((i * 3 + s * 7) % 10), UNIT_KINDS, { seed: i * 2 + s }));
}

/** One battle: {match, buys: [[kind]], refusedLoadout, drivers, events}. */
function battle(level, seed, loadouts) {
  const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed, loadouts });
  const buys = [[], []];
  let refusedLoadout = 0;
  const drivers = [0, 1].map((s) => {
    const bot = createBot(s, { seed: seed * 31 + s });
    const think = bot.think, report = bot.report;
    bot.think = (m) => { const o = think(m); for (const x of o) if (x.type === 'buy') buys[s].push(x.kind); return o; };
    bot.report = (o, r, m) => { if (!r.ok && r.reason === 'loadout') refusedLoadout++; return report(o, r, m); };
    return createBotDriver(bot);
  });
  const events = [], firstGun = [null, null], idleSince = [null, null], idleFor = [0, 0];
  while (!match.result && match.time < RULES.matchTime + 1) {
    for (const d of drivers) d.step(match);
    stepMatch(match);
    for (const e of drainEvents(match)) events.push(e);
    for (const s of [0, 1]) if (firstGun[s] === null && match.tanks.some((t) => t.side === s && t.hp > 0 && t.kind !== 'buggy')) firstGun[s] = match.time;
    for (const s of [0, 1]) {
      if (match.money[s] < IDLE || liveCount(match, s) + pendingCount(match, s) >= RULES.unitCap) idleSince[s] = null;
      else idleFor[s] = Math.max(idleFor[s], match.time - (idleSince[s] ??= match.time));
    }
  }
  return { match, buys, refusedLoadout, drivers, events, firstGun, idleFor };
}

test('maskOf: a buy outside the loadout and a wheeled extension with nothing to make there are masked, an upgrade always (#295); without a loadout as before', () => {
  const f = {
    now: 300, money: 5e6, owed: 0, hqHp: 1, own: {}, foe: {}, pending: 0, live: 2, combat: 2, fighting: 2, ws: null, turrets: 0, buggyAt: 0,
    placeAt: 0, upgradeAt: 0, placing: false, needsLevel2: true, noArtillery: false, artyReady: 0, mortars: 0, lynxes: 0, idleScouts: 0, strikeable: true,
  };
  const free = maskOf({ ...f, loadout: null });
  const kept = maskOf({ ...f, loadout: ['buggy', 'lynx'] });
  for (const [i, a] of ACTIONS.entries()) {
    if (BUY_KIND[a]) assert.equal(kept[i], free[i] && ['buggy', 'lynx', 'salvage'].includes(BUY_KIND[a]), a);
  }
  // Which building makes what comes from kinds.js (#295: the wheeled or the tracked extension), never typed here.
  const at = (a) => ACTIONS.indexOf(a);
  assert.equal(free[at('place_workshop')], true);
  for (const kind of UNIT_KINDS.filter((k) => KINDS[k].level)) {
    assert.equal(maskOf({ ...f, loadout: [kind] })[at('place_workshop')], KINDS[kind].buyAt === 'extWheeled', `place_workshop with only ${kind}`);
  }
  const ws = { built: 1, level: 1, upgrade: 0 };
  for (const loadout of [null, ['heavy', 'light'], ['artillery']]) assert.equal(maskOf({ ...f, ws, loadout })[at('upgrade_workshop')], false, 'no building levels since #295');
});

test('maskOf and fallbackPolicy: the Scorpion alone with artillery off places no wheeled extension; without a model the bot buys within its loadout', () => {
  const f = {
    now: 300, money: 5e6, owed: 0, hqHp: 1, own: {}, foe: {}, pending: 0, live: 0, combat: 0, fighting: 0, ws: null, turrets: 0, buggyAt: 0,
    placeAt: 0, upgradeAt: 0, placing: false, needsLevel2: true, noArtillery: false, artyReady: 0, mortars: 0, lynxes: 0, idleScouts: 0, strikeable: true,
  };
  const at = (a) => ACTIONS.indexOf(a);
  assert.equal(maskOf({ ...f, loadout: ['artillery'] })[at('place_workshop')], true);
  const off = { ...f, loadout: ['artillery'], noArtillery: true };
  assert.equal(maskOf(off)[at('place_workshop')], false, 'artillery: false: nothing to make there');
  assert.equal(maskOf({ ...off, ws: { built: 1, level: 1, upgrade: 0 } })[at('upgrade_workshop')], false);
  assert.equal(fallbackPolicy(maskOf(off), off), ACTION.wait);
  // No Jackal in the loadout: the first unit of it that it can buy; the facts come along with the mask through observe().
  const hl = { ...f, loadout: ['heavy', 'lynx'] }, mask = maskOf(hl);
  observe(hl, mask);
  const first = ['buy_heavy', 'buy_lynx'].map((a) => ACTION[a]).find((i) => mask[i]); // which the facts let it buy depends on the buildings
  assert.ok(first !== undefined || KINDS.lynx.buyAt !== 'hq', 'on main the HQ makes the Lynx');
  assert.equal(fallbackPolicy(mask), first ?? ACTION.wait);
  // Only a unit made at the wheeled extension, none standing: it places it; only one made at the tracked one: it waits (#298 adds that).
  const wo = { ...f, loadout: ['light'] }, wm = maskOf(wo);
  assert.equal(fallbackPolicy(wm, wo), ACTION.place_workshop);
  const ho = { ...f, loadout: ['heavy'] }, hm = maskOf(ho);
  assert.equal(fallbackPolicy(hm, ho), hm[ACTION.buy_heavy] ? ACTION.buy_heavy : ACTION.wait);
  // Without a loadout it plays as before: a light or nothing.
  const none = { ...f, loadout: null }, nm = maskOf(none);
  assert.equal(fallbackPolicy(nm, none), nm[ACTION.buy_light] ? ACTION.buy_light : ACTION.wait);
  nm[ACTION.buy_light] = false;
  assert.equal(fallbackPolicy(nm, none), ACTION.wait);
});

test('a bot whose loadout has no Jackal buys its units on the level played (it never idles all match)', () => {
  const match = createMatch(valley, buildNavGrid(valley), { mode: 'duel', seed: 7, loadouts: [['buggy', 'mortar', 'lynx'], ['heavy', 'buggy']] });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: 11 + s })));
  while (!match.result && match.time < 300) { for (const d of drivers) d.step(match); stepMatch(match); drainEvents(match); }
  for (const s of [0, 1]) {
    const by = Object.entries(match.stats[s].boughtBy).filter(([k, n]) => n);
    assert.ok(by.length > 0, `side ${s} buys units in 5 minutes: ${JSON.stringify(match.stats[s].boughtBy)}`);
    for (const [k] of by) assert.ok(allows(match.loadouts[s], k), `side ${s}: ${k} in its loadout`);
    assert.equal(drivers[s].stats.invalid, 0, JSON.stringify(drivers[s].stats.invalidWhy));
  }
});

test(`${BATTLES} bot-against-bot battles on the level played with mixed loadouts: no buy outside the loadout, both sides buy and fight, every battle ends`, () => {
  const wins = [0, 0, 0], reasons = {};
  let worstGun = 0, mostLeft = 0;
  let length = 0, stalls = 0;
  for (let i = 0; i < BATTLES; i++) {
    const seed = 101 + i, loadouts = loadoutsOf(i);
    const { match, buys, refusedLoadout, drivers, events, firstGun, idleFor } = battle(valley, seed, loadouts);
    const name = `battle ${i} (seed ${seed}, ${loadouts.map((l) => l.join('+')).join(' vs ')})`;
    assert.ok(match.result, `${name}: ends`);
    const stalled = match.stats.every((x) => !(x.shots > 0));
    if (stalled) stalls++;
    for (const s of [0, 1]) {
      for (const k of buys[s]) assert.ok(allows(match.loadouts[s], k), `${name}: side ${s} orders ${k} outside its loadout`);
      assert.ok(match.stats[s].bought > 0, `${name}: side ${s} buys`);
      for (const [k, n] of Object.entries(match.stats[s].boughtBy)) if (n) assert.ok(allows(match.loadouts[s], k), `${name}: side ${s} got ${k}`);
      assert.equal(drivers[s].stats.invalid, 0, `${name}: side ${s}: no invalid order ${JSON.stringify(drivers[s].stats.invalidWhy)}`);
      assert.ok(drivers[s].stats.orders >= 5, `${name}: side ${s} gives orders`);
      assert.equal(drivers[s].stats.refused, 0, `${name}: side ${s}: no move refused`);
      assert.ok(stalled || match.stats[s].shots > 0, `${name}: side ${s} fires`);
      assert.ok(firstGun[s] !== null && firstGun[s] <= FIRST_GUN, `${name}: side ${s} has a fighting unit by ${FIRST_GUN} s (${firstGun[s]?.toFixed(0)})`);
      worstGun = Math.max(worstGun, firstGun[s] ?? Infinity);
      if (liveCount(match, s) + pendingCount(match, s) < RULES.unitCap) mostLeft = Math.max(mostLeft, match.money[s]);
      assert.ok(idleFor[s] < IDLE_FOR, `${name}: side ${s} spends its money (${idleFor[s].toFixed(0)} s in a row with ${IDLE} or more and a place free)`);
    }
    assert.equal(refusedLoadout, 0, `${name}: the match never had to refuse a buy for the loadout`);
    assert.ok(stalled || events.some((e) => e.type === 'destroyed'), `${name}: units are destroyed`);
    wins[match.result.winner ?? 2]++;
    reasons[match.result.reason] = (reasons[match.result.reason] ?? 0) + 1;
    length += match.time;
  }
  assert.equal(stalls, 0, `${stalls} battles where nobody fired`);
  console.log(`# loadout battles:  side 0 / side 1 / draw ${wins.join(' / ')}, ${JSON.stringify(reasons)}, mean length ${(length / BATTLES).toFixed(0)} s, latest first fighting unit ${worstGun.toFixed(0)} s (at most ${FIRST_GUN}), most money left below the unit cap ${Math.round(mostLeft)} (under ${IDLE})`);
});
