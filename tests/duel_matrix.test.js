// Issue #170 (part of #159): the equal-money duel matrix (tools/duel_matrix.mjs) on the open fixture, a few seeds: no kind beats every other
// kind, every kind beats at least one, the Lynx loses to the Bison and to the Jackal, and an MG barely hurts heavy armour. The full table
// (30 seeds, the valleys and the islands, the Heron, the Rhino and the Viper too) is `node tools/duel_matrix.mjs 30`; its results are on the
// wiki page Research-2026-12-12-unit-balance, "Results (#170), rebuilt 21 December 2026".
// Issue #345 ("Round 2 (#345)" on the same page): the Heron's and the Rhino's spec lines as checks (roleChecks), every fighting kind beats at
// least two on the fixture (twoWins), equal money for the Heron's pairs (pairBudget), and the Badger trial (badgerTrial).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORE, KINDS_IN, OPEN_LOSERS, beats, badgerTrial, siegeTrial, checks, countFor, duel, fixtureArena, leftOver, matrix, pairBudget, roleChecks, table, twoWins } from '../tools/duel_matrix.mjs';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';

const SEEDS = 6;

test('equal money buys whole units: at most one unit\'s price is left over', () => {
  for (const k of CORE) {
    const n = countFor(k, 900000);
    assert.ok(n * RULES.cost[k] <= 900000 && 900000 - n * RULES.cost[k] < RULES.cost[k], k);
  }
});

test('a duel is deterministic and the sides swap ends on odd seeds', () => {
  const arena = fixtureArena();
  assert.deepEqual(duel(arena, ['light', 'lynx'], 3), duel(arena, ['light', 'lynx'], 3));
  const r = duel(arena, ['light', 'light'], 2);
  assert.ok(r.time > 0 && r.left.length === 2);
});

test('the checks of #170 on the five kinds of the proposal, open fixture: no kind wins everything, the Lynx loses to the Bison and the Jackal', () => {
  const win = matrix(fixtureArena(), CORE, SEEDS);
  console.log(`# ${SEEDS} seeds, 900K a side\n${table(win, CORE).split('\n').map((l) => `# ${l}`).join('\n')}`);
  assert.deepEqual(checks(win, CORE), []);
  assert.ok(beats(win, 'heavy', 'lynx') && beats(win, 'light', 'lynx'), 'the Lynx loses to the Bison and to the Jackal');
  assert.ok(beats(win, 'buggy', 'light'), 'a Hare swarm beats Jackals');
  assert.ok(beats(win, 'lynx', 'buggy') && beats(win, 'lynx', 'mortar'), 'the Lynx beats Hares and Beetles');
});

test('the checks see a broken table: with the damage table at 1.0 the Lynx wins every match-up again', () => {
  const keep = RULES.damageTable, lynx = { ...RULES.lynx };
  RULES.damageTable = Object.fromEntries(Object.keys(keep).map((w) => [w, { light: 1, medium: 1, heavy: 1, building: 1 }]));
  Object.assign(RULES.lynx, { damage: 20, range: 48 }); // the Lynx before #170
  try {
    const fail = checks(matrix(fixtureArena(), ['light', 'heavy', 'lynx'], 2), ['light', 'heavy', 'lynx']);
    assert.ok(fail.includes('Lynx beats every other kind'), fail.join('; '));
    assert.ok(fail.some((f) => f.startsWith('an MG does')), 'an MG at 1.0 on heavy armour');
  } finally { RULES.damageTable = keep; Object.assign(RULES.lynx, lynx); }
});

test('#345: a pair fights for money both prices fit: the Heron\'s pairs move, every other pair keeps 900K', () => {
  for (let i = 0; i < KINDS_IN.length; i++) for (const b of KINDS_IN.slice(i + 1)) {
    const a = KINDS_IN[i], m = pairBudget(a, b);
    if (a !== 'howitzer' && b !== 'howitzer') assert.equal(m, 900000, `${a} v ${b}`);
    else if (b !== 'heavy' && a !== 'heavy') assert.ok(leftOver(a, m) <= 63000 && leftOver(b, m) <= 63000, `${a} v ${b} at ${m}`);
  }
  assert.deepEqual([pairBudget('howitzer', 'breaker'), countFor('howitzer', 1200000), countFor('breaker', 1200000)], [1200000, 6, 4]);
  assert.equal(pairBudget('light', 'howitzer'), 860000);
});

test('#345: the whole matrix on the open fixture: #170\'s checks, the Heron and Rhino spec checks, every fighting kind beats two', () => {
  const win = matrix(fixtureArena(), KINDS_IN, SEEDS);
  console.log(`# ${SEEDS} seeds\n${table(win, KINDS_IN).split('\n').map((l) => `# ${l}`).join('\n')}`);
  assert.deepEqual(checks(win, KINDS_IN), [], `exempt from "beats at least one": ${OPEN_LOSERS}`);
  assert.deepEqual(roleChecks(win, KINDS_IN), []);
  assert.deepEqual(twoWins(win, KINDS_IN), []);
});

test('#345: the role checks see the values before #345: the Heron beats Beetles, the Rhino beats Hares', () => {
  const keep = { weapon: KINDS.howitzer.weapon, heron: RULES.howitzer.hp, rhino: { ...RULES.breaker }, demo: { ...RULES.damageTable.demo } };
  KINDS.howitzer.weapon = 'he'; RULES.howitzer.hp = 200;
  Object.assign(RULES.breaker, { hp: 600, size: 1, accuracyFalloff: 0.5 }); RULES.damageTable.demo.light = 0.5;
  try {
    const kinds = ['buggy', 'mortar', 'howitzer', 'breaker'], fail = roleChecks(matrix(fixtureArena(), kinds, 2), kinds);
    assert.ok(fail.some((f) => f.startsWith('the Heron wins') && f.includes('Beetle')), fail.join('; '));
    assert.ok(fail.some((f) => f.startsWith('the Rhino does not lose to the Hare')), fail.join('; '));
  } finally { KINDS.howitzer.weapon = keep.weapon; RULES.howitzer.hp = keep.heron; Object.assign(RULES.breaker, keep.rhino); RULES.damageTable.demo = keep.demo; }
});

test('#345: the Badger trial: four powered Badgers beat the same money of Hares; Beetles (beyond their reach) and two Rhinos break them', () => {
  const arena = fixtureArena(), runs = (kind) => [1, 2, 3, 4].map((seed) => badgerTrial(arena, kind, seed));
  assert.ok(runs('buggy').filter((r) => r.winner === 'badger').length >= 2, 'Hares');
  assert.ok(runs('mortar').every((r) => r.winner === 'attack'), 'Beetles');
  assert.ok(runs('breaker').every((r) => r.winner === 'attack'), 'Rhinos');
  assert.equal(badgerTrial(arena, 'buggy', 3).n, 10, '600K, the Badgers and their two Plants, buys 10 Hares');
});

test('#345: the siege trial: two Herons with a Hare break four powered Badgers and most of a holding Bison line (heavy x1.0); two Rhinos break the Badgers', () => {
  const arena = fixtureArena(), runs = (kind, target) => [1, 2, 3, 4].map((seed) => siegeTrial(arena, kind, target, seed));
  assert.equal(siegeTrial(arena, 'howitzer', 'badger', 1).n, 2, '600K less a Hare buys 2 Herons');
  assert.ok(runs('howitzer', 'badger').every((r) => r.cleared), 'Herons v Badgers');
  assert.ok(runs('howitzer', 'bison').filter((r) => r.cleared).length >= 2, 'Herons v a holding Bison line');
  assert.ok(runs('breaker', 'badger').every((r) => r.cleared), 'Rhinos v Badgers');
  assert.ok(RULES.damageTable.howitzer.heavy >= 0.8, 'a Heron shell must hurt a Bison');
});
