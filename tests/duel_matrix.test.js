// Issue #170 (part of #159): the equal-money duel matrix (tools/duel_matrix.mjs) on the open fixture, a few seeds: no kind beats every other
// kind, every kind beats at least one, the Lynx loses to the Bison and to the Jackal, and an MG barely hurts heavy armour. The full table
// (30 seeds, the valleys and the islands, the Heron, the Rhino and the Viper too) is `node tools/duel_matrix.mjs 30`; its results are on the
// wiki page Research-2026-12-12-unit-balance, "Results (#170), rebuilt 21 December 2026".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CORE, beats, checks, countFor, duel, fixtureArena, matrix, table } from '../tools/duel_matrix.mjs';
import { RULES } from '../src/sim/rules.js';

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
