// The computer opponent on the game played (issue #298): whole bot-against-bot duels on valley_02 from the game's own start (the HQ,
// 300K, no units), both ways round (the bases as they are and swapped, tools/balance.mjs swapBases), so a lean of the level and a lean of
// the side index both show. The hand-written macro rules (src/sim/bot_macro.js) and the difficulties (RULES.bot).
//
// Measured offline (issue #298, seeds 3001-3500 each way round, 1000 duels, normal against normal): south base 48.3 % / north 51.7 % of the
// decided duels, side index 52.0 / 48.0 %, 85 % ended by an HQ kill, the rest at 10:00; first shot at a median of 1:55. Hard against easy
// (400 duels, hard on either side and either base): hard wins 74 %. The numbers of a larger run are on Forgejo #298.

import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { createBot, createBotDriver } from '../src/sim/bot.js';
import { KINDS } from '../src/sim/kinds.js';
import { extensionSpot } from '../src/sim/structures.js';
import { REAL_HQ_POWER } from './helpers/hq.js';
import { swapBases } from '../tools/balance.mjs';

RULES.power.hq = REAL_HQ_POWER; // helpers/hq.js raises it for its staged tests: these duels are the real game

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let level, swapped, nav, navSwapped;
before(async () => {
  level = await loadLevelFromDisk(ROOT, 'valley_02');
  swapped = swapBases(level);
  nav = buildNavGrid(level); navSwapped = buildNavGrid(swapped);
});

/** One duel on `lvl` with seed `seed`, the difficulties `diffs` by side index. Returns {match, events, drivers, bots, firstShot, buys}. */
function duel(lvl, grid, seed, diffs = ['normal', 'normal']) {
  const match = createMatch(lvl, grid, { mode: 'duel', seed });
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

/** The base ('S' or 'N') side `s` of match `m` starts at. */
const baseName = (m, s) => (baseOf(m.level, s).z > baseOf(m.level, 1 - s).z ? 'S' : 'N');

/** The chance that, with both equally strong, the one with fewer wins gets at most that many of the decided duels (as tests/bot.test.js). */
function evenChance(a, b) {
  const n = a + b, k = Math.min(a, b);
  let term = 0.5 ** n, sum = term;
  for (let i = 1; i <= k; i++) { term *= (n - i + 1) / i; sum += term; }
  return sum;
}

const N = 48; // seeds each way round: 96 duels (about 35 s); the 45 to 55 % band is checked offline on 2000 (see the header): 48 duels a way
// swing by 7 points (seeds 1-24 alone gave the south base 30 of 44)

test(`bot against bot on valley_02, ${N} seeds each way round: every duel ends by an HQ kill or at 10:00, valid orders, no base or side favoured`, () => {
  const byBase = { S: 0, N: 0 }, bySide = [0, 0], reasons = {}, shots = [];
  for (const [lvl, grid] of [[level, nav], [swapped, navSwapped]]) {
    for (let seed = 1; seed <= N; seed++) {
      const { match, drivers, firstShot, buys } = duel(lvl, grid, seed);
      const name = `${lvl === swapped ? 'swapped' : 'as built'} seed ${seed}`;
      assert.ok(match.result, `${name} ends`);
      const { winner, reason } = match.result;
      if (reason === 'base') assert.ok(match.time < RULES.matchTime, `${name}: an HQ kill before 10:00`);
      else assert.ok(['damage', 'draw'].includes(reason) && match.time >= RULES.matchTime - 1e-6, `${name}: else at 10:00 (${reason} at ${match.time})`);
      reasons[reason] = (reasons[reason] ?? 0) + 1;
      if (winner !== null) { bySide[winner]++; byBase[baseName(match, winner)]++; }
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
  console.log(`# valley_02 bot duels: base S / N ${byBase.S} / ${byBase.N}, side index 0 / 1 ${bySide[0]} / ${bySide[1]}, ${JSON.stringify(reasons)}, first shot median ${median.toFixed(1)} s`);
  assert.ok(evenChance(byBase.S, byBase.N) >= 0.01, `neither base wins much more: ${byBase.S} / ${byBase.N}`);
  assert.ok(evenChance(bySide[0], bySide[1]) >= 0.01, `neither side index wins much more: ${bySide[0]} / ${bySide[1]}`);
  assert.ok((reasons.base ?? 0) >= N, `most duels end by an HQ kill: ${reasons.base ?? 0} of ${2 * N}`);
  assert.ok(median >= 90 && median <= 150, `first contact at about 2:00 (median first shot ${median.toFixed(1)} s)`);
});

test('hard beats easy clearly (hard on either side and either base)', () => {
  const wins = { hard: 0, easy: 0 };
  for (const [lvl, grid] of [[level, nav], [swapped, navSwapped]]) {
    for (let seed = 1; seed <= 6; seed++) {
      for (const diffs of [['hard', 'easy'], ['easy', 'hard']]) {
        const { match } = duel(lvl, grid, 100 + seed, diffs);
        if (match.result.winner !== null) wins[diffs[match.result.winner]]++;
      }
    }
  }
  console.log(`# valley_02 hard against easy: ${wins.hard} / ${wins.easy}`);
  assert.ok(wins.hard >= 2 * wins.easy, `hard wins at least two in three: ${wins.hard} / ${wins.easy}`);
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
