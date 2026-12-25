// The computer opponent on the game played (issue #298): whole bot-against-bot duels on the level played (src/net/levels.js) from the game's own start (the HQ,
// 300K, no units), both ways round (the bases as they are and swapped, tools/balance.mjs swapBases), so a lean of the level and a lean of
// the side index both show. The hand-written macro rules (src/sim/bot_macro.js) and the difficulties (RULES.bot).
//
// Measured offline on valley_02 (issue #298, seeds 1-500 and 1001-1500 each way round, 2000 duels, normal against normal): south base 48.8 % / north
// 51.2 % of the 1981 decided duels, side index 49.3 / 50.7 %, 84 % ended by an HQ kill, the rest at 10:00; first shot at a median of 1:55.
// Hard against easy (400 duels, hard on either side and either base): hard wins 74 %; normal against easy 67 %, hard against normal 58 %.
// The tables are on Forgejo #298. On valley_03 (#357, 3200 duels): south base 48.2 % / north 51.8 %, side index 49.1 / 50.9 %, 7.3 % ended on the clock, half of them within 5.0 minutes.
// On valley_04 (#388, 6400 duels, half of them with the bases swapped): south base 46.7 % / north 53.3 %, half of them within 4.96 minutes. Its two sides differ on
// purpose and the owner accepted that lean, so the sample below is held against it and not against 50 % (FIRST).
// On valley_05 (#500, 4800 duels): west base 53.5 %, half of them within 5.6 minutes.
// Since #501 with the loadouts a computer gets in a real battle (tools/match_stats.mjs loadoutsOf; before, both had every unit to choose from, which no battle has):
// 1600 battles on each: valley_04 south 50 %, 76 % by an HQ; valley_05 west 52 %, 83 %. Two computers with the same four units hold each other up (34 of 96 by an HQ).

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL, LEVELS } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { extensionSpot } from '../src/sim/structures.js';
import { REAL_HQ_POWER } from './helpers/hq.js';
import { swapBases } from '../tools/balance.mjs';
import { loadoutsOf } from '../tools/match_stats.mjs';

RULES.power.hq = REAL_HQ_POWER; // helpers/hq.js raises it for its staged tests: these duels are the real game

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level, swapped, nav, navSwapped; // of DEFAULT_LEVEL
const grounds = new Map(); // every level of the game: {level, swapped, nav, navSwapped}
before(async () => {
  for (const { name } of LEVELS) {
    const as = await loadLevelFromDisk(ROOT, name), other = swapBases(as);
    grounds.set(name, { level: as, swapped: other, nav: buildNavGrid(as), navSwapped: buildNavGrid(other) });
  }
  ({ level, swapped, nav, navSwapped } = grounds.get(DEFAULT_LEVEL));
});

/** One duel on `lvl` with seed `seed`, the difficulties `diffs` and the `loadouts` by side index, on a copy of `grid` (a match changes its grid: what the last duel built would stand in the way of this one's, #400). Returns {match, events, drivers, bots, firstShot, buys}. */
function duel(lvl, grid, seed, diffs = ['normal', 'normal'], loadouts = undefined) {
  const match = createMatch(lvl, structuredClone(grid), { mode: 'duel', seed, ...(loadouts && { loadouts }) });
  const bots = [0, 1].map((s) => createBot(s, { seed: seed * 31 + s, difficulty: diffs[s] }));
  const drivers = bots.map((b) => createBotDriver(b));
  const events = [], buys = [[], []];
  let firstShot = null;
  while (!match.result && match.time < RULES.matchTime + 1) {
    for (const d of drivers) d.step(match);
    stepMatch(match);
    for (const e of drainEvents(match)) {
      events.push({ time: match.time, ...e });
      if (e.type === 'shot' && firstShot === null) firstShot = match.time;
      if (e.type === 'queued') buys[e.side].push({ time: match.time, kind: e.kind });
    }
  }
  return { match, events, drivers, bots, firstShot, buys };
}

/** Whether side `s` of match `m` starts at the level's first base, the 'bay' of level.json: the south on valley_04, the west on valley_05. */
const atFirst = (m, s) => (s === 0) === (m.level === grounds.get(m.level.name).level);

const FIRST = { valley_04: 0.5, valley_05: 0.52 }; // the share of the decided duels the first base wins, measured offline (see the header); a new level brings its own

/** The chance of at most `k` wins in `n` duels when each is won with chance `p`. */
function atMost(k, n, p) {
  let term = (1 - p) ** n, sum = term;
  for (let i = 1; i <= k; i++) { term *= ((n - i + 1) / i) * (p / (1 - p)); sum += term; }
  return sum;
}
/** The chance of a sample as lopsided as `a` against `b`, or more, on its own side, when `a` wins with chance `p`. */
const chanceOf = (a, b, p = 0.5) => Math.min(atMost(a, a + b, p), atMost(b, a + b, 1 - p));

const ALL = [...UNIT_KINDS, 'airstrike']; // what a loadout may hold
const N = 48; // seeds each way round: 96 duels (about 35 s); the 45 to 55 % band is checked offline on 2000 (see the header): 48 duels a way
// swing by 7 points (seeds 1-24 alone gave the south base 30 of 44)

for (const { name: played } of LEVELS) test(`bot against bot on ${played}, ${N} seeds each way round: every duel ends by an HQ kill or at 10:00, valid orders, no base or side favoured`, () => {
  const { level, swapped, nav, navSwapped } = grounds.get(played);
  const byBase = [0, 0], bySide = [0, 0], reasons = {}, shots = [];
  for (const [lvl, grid] of [[level, nav], [swapped, navSwapped]]) {
    for (let seed = 1 + (lvl === swapped ? 1000 : 0), last = seed + N; seed < last; seed++) { // other seeds the second way: the same loadouts and draws twice are no 96 duels but 48 (#501: 36 / 60 on valley_05 and 40 / 56 on valley_04 by side index, 1159 / 1241 over 2400)
      const { match, drivers, firstShot, buys } = duel(lvl, grid, seed, undefined, loadoutsOf(seed, ALL));
      const name = `${lvl === swapped ? 'swapped' : 'as built'} seed ${seed}`;
      assert.ok(match.result, `${name} ends`);
      const { winner, reason } = match.result;
      const early = match.time < RULES.matchTime - 1e-6;
      assert.ok(early ? reason === 'base' || reason === 'draw' : reason === 'damage', `${name}: an HQ kill (or both at once, a draw) before 10:00, else the damage at 10:00 (${reason} at ${match.time})`);
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      if (winner !== null) { bySide[winner]++; byBase[atFirst(match, winner) ? 0 : 1]++; }
      if (firstShot !== null) shots.push(firstShot);
      for (const d of drivers) {
        assert.equal(d.stats.invalid, 0, `${name}: no order ignored as invalid (${JSON.stringify(d.stats.invalidWhy)})`);
        assert.ok(d.stats.refused <= 1, `${name}: hardly a move refused (${d.stats.refused})`);
      }
      for (const s of [0, 1]) assert.ok(buys[s].length >= 5, `${name}: side ${s} buys units`);
    }
  }
  shots.sort((a, b) => a - b);
  const median = shots[Math.floor(shots.length / 2)];
  console.log(`# ${played} bot duels: first / second base ${byBase.join(' / ')}, side index 0 / 1 ${bySide[0]} / ${bySide[1]}, ${JSON.stringify(reasons)}, first shot median ${median.toFixed(1)} s`);
  assert.ok(chanceOf(byBase[0], byBase[1], FIRST[played]) >= 0.01, `neither base wins much more than measured offline: ${byBase.join(' / ')}`);
  assert.ok(chanceOf(bySide[0], bySide[1]) >= 0.01, `neither side index wins much more: ${bySide[0]} / ${bySide[1]}`);
  assert.ok((reasons.base ?? 0) >= N, `most duels end by an HQ kill: ${reasons.base ?? 0} of ${2 * N}`);
  // valley_02 had 116 s; on valley_03 the road runs straight through the village: 86 s (#357), on valley_04 90 s
  assert.ok(median >= 75 && median <= 150, `first contact between 1:15 and 2:30 (median first shot ${median.toFixed(1)} s)`);
});

test('hard beats easy clearly (hard on either side and either base, 48 duels)', () => {
  const wins = { hard: 0, easy: 0 };
  for (const [lvl, grid] of [[level, nav], [swapped, navSwapped]]) {
    for (let seed = 1; seed <= 12; seed++) {
      for (const diffs of [['hard', 'easy'], ['easy', 'hard']]) {
        const { match } = duel(lvl, grid, 100 + seed, diffs);
        if (match.result.winner !== null) wins[diffs[match.result.winner]]++;
      }
    }
  }
  console.log(`# ${DEFAULT_LEVEL} hard against easy: ${wins.hard} / ${wins.easy}`);
  assert.ok(wins.hard >= 1.5 * wins.easy, `hard wins at least three in five: ${wins.hard} / ${wins.easy} (74 % over 400 offline)`);
});

test('deterministic on the level played: the same seeds give the same match (300 s)', () => {
  const run = () => {
    const match = createMatch(level, structuredClone(nav), { mode: 'duel', seed: 5 });
    const bots = [0, 1].map((s) => createBot(s, { seed: 5 * 31 + s })), drivers = bots.map((b) => createBotDriver(b)), acts = [];
    while (!match.result && match.time < 300) {
      for (const d of drivers) d.step(match);
      stepMatch(match); drainEvents(match);
      for (const b of bots) if (b.lastAction && b.lastAction !== 'wait') acts.push(`${match.time.toFixed(2)}:${b.side}:${b.lastAction}`);
    }
    return { acts: acts.join(','), tanks: match.tanks.map((t) => `${t.id}:${t.x.toFixed(4)}:${t.z.toFixed(4)}:${t.hp}`).join(','), money: match.money.join(',') };
  };
  const a = run(), b = run();
  assert.ok(a.acts.includes('buy_') && a.acts.includes('attack'), 'it buys and attacks');
  assert.deepEqual(a, b);
});

test('a loadout whose buying mix is made only by the tracked extension opens with it at once (#298)', () => {
  const match = createMatch(level, structuredClone(nav), { mode: 'duel', seed: 2, loadouts: [['lynx', 'atgm'], ['heavy', 'uav']] });
  const drivers = [0, 1].map((s) => createBotDriver(createBot(s, { seed: 2 * 31 + s })));
  const first = [null, null], placed = [[], []];
  while (match.time < 60) {
    for (const d of drivers) d.step(match);
    stepMatch(match);
    for (const e of drainEvents(match)) { if (e.type === 'queued') first[e.side] ??= { kind: e.kind, at: match.time }; if (e.type === 'placed' && e.kind !== 'hq') placed[e.side].push(e.kind); }
  }
  assert.deepEqual(placed.map((p) => p[0]), ['extTracked', 'extTracked'], 'the tracked extension first');
  assert.ok(first[0]?.kind === 'lynx' && first[0].at <= 20, `a Lynx at once (${JSON.stringify(first[0])})`);
  assert.ok(first[1]?.kind === 'heavy' && first[1].at <= 30, `a Bison at once (${JSON.stringify(first[1])})`);
});

test('the difficulties differ visibly: easy thinks and decides less often and attacks in smaller groups than hard', () => {
  const { bots, events, match } = duel(level, nav, 3, ['easy', 'hard']);
  const [easy, hard] = bots, t = match.time;
  assert.ok(easy.decisions / t < 0.6 * hard.decisions / t, `thinks per second: easy ${(easy.decisions / t).toFixed(2)}, hard ${(hard.decisions / t).toFixed(2)}`);
  assert.ok(easy.macros < 0.5 * hard.macros, `macro decisions: easy ${easy.macros}, hard ${hard.macros}`);
  assert.ok(RULES.bot.easy.groupLast < RULES.bot.normal.groupLast && RULES.bot.normal.groupLast < RULES.bot.hard.groupLast, 'attack groups: easy < normal < hard');
  assert.ok(RULES.bot.easy.sloppy > RULES.bot.hard.sloppy && RULES.bot.easy.notice < RULES.bot.hard.notice, 'focus fire and pulling back: easy sloppier');
  assert.ok(events.some((e) => e.type === 'ended'));
});

test('the HQ extensions (#295, #298): the wheeled one at once at its spot, tracked units only once the tracked one stands, no upgrades', () => {
  const { match, events, buys } = duel(level, nav, 8);
  for (const side of [0, 1]) {
    const placed = events.find((e) => e.type === 'placed' && e.side === side && e.kind === 'extWheeled');
    assert.ok(placed && placed.time <= 5, `side ${side} buys its wheeled extension at the start (${placed?.time} s)`);
    const spot = extensionSpot(match.structures.find((k) => k.side === side && k.kind === 'hq'), 'extWheeled'); // also as a ruin: a duel may end by its fall
    assert.deepEqual([placed.x, placed.z], [spot.x, spot.z], 'at its spot on the HQ');
    const tracked = events.find((e) => e.type === 'finished' && e.side === side && e.kind === 'extTracked');
    const tracks = buys[side].filter((b) => KINDS[b.kind].buyAt === 'extTracked');
    assert.ok(tracks.length > 0, `side ${side} buys a unit the tracked extension makes`);
    assert.ok(tracks.every((b) => tracked && b.time >= tracked.time), 'none before the tracked extension stands');
    assert.ok(buys[side].some((b) => b.kind === 'light'), 'and Jackals from the wheeled one');
  }
});
