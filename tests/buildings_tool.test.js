// tools/buildings.mjs (issue #366): how a run is told what to play, and whether its figures say what its lines hold.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { RULES } from '../src/sim/rules.js';
import { botOptions, figuresOf, loadoutsOf, marginOf, pairsOf, playDuel, setPairs, tableOf } from '../tools/buildings.mjs';

test('pairs: numbers as numbers, the rest as text; what is no option of the computer itself is its plan', () => {
  assert.deepEqual(pairsOf('late=25,first=extTracked,turret=never'), { late: 25, first: 'extTracked', turret: 'never' });
  assert.deepEqual(pairsOf(null), {});
  assert.deepEqual(botOptions({ difficulty: 'easy', artillery: 0, plant: 45, loadout: 'light+lynx' }), { difficulty: 'easy', artillery: false, heronRhino: true, plan: { plant: 45 } });
});

test('a rule that does not exist and a value /admin refuses stop a run; a good one is set', () => {
  assert.throws(() => setPairs({ 'build.nothing': 1 }), /no rule build\.nothing/);
  assert.throws(() => setPairs({ 'build.firstExtension': 9 }), /build\.firstExtension/);
  const before = RULES.power.hq;
  try { setPairs({ 'power.hq': 3 }); assert.equal(RULES.power.hq, 3); } finally { RULES.power.hq = before; }
});

test('loadouts: every unit, those of a new player, those of a rank (the same for both sides in number, repeatable), or the kinds by name', () => {
  assert.equal(loadoutsOf('all', 1), null);
  const [a, b] = loadoutsOf('start', 1);
  assert.deepEqual(a, b);
  assert.deepEqual(loadoutsOf('rank', 7), loadoutsOf('rank', 7));
  assert.deepEqual(loadoutsOf('light+lynx', 1), [['light', 'lynx'], ['light', 'lynx']]);
  assert.throws(() => loadoutsOf('nothing', 1), /no loadout/);
});

/** A made-up line of a duel: side 0 wins at `t`; `plants` and `turrets` per side as playDuel writes them. */
const line = (t, plants, { win = 0, why = 'base', bay = true, paid = [0, 0], turrets = [[], []], kills = [0, 0] } = {}) => ({
  s: 1, swap: 0, win, why, t, shot: 100, sides: [0, 1].map((s) => ({
    bay: bay === (s === 0), ext: [['extWheeled', 1, 7, null]], plants: plants[s], turrets: turrets[s], unit: 14, lost: 0, paid: paid[s], dark: 0, army: [1, 2, 3], spent: 1000, built: 1000, turretKills: kills[s], hq: 0,
  })),
});

test('the figures: who wins with a Plant or a turret the other has not, who loses with a Plant that fell, what it earned, length and clock', () => {
  const plant = ['plant', 45, 54, null], fell = ['plant', 45, 54, 90], half = ['plant', 45, null, null];
  const f = new Map(figuresOf([
    line(200, [[plant], []], { paid: [150000, 0] }), line(240, [[plant], [fell]], { paid: [90000, 20000], bay: false }),
    line(260, [[], [plant]], { turrets: [[['gunTurret', 100, 110, null]], []], kills: [2, 0] }), line(600, [[half], []], { why: 'damage' }),
  ], { cost: 100000 }));
  assert.equal(f.get('duels'), '4');
  assert.match(f.get('south wins'), /^75\.0 %/);
  assert.match(f.get('decided on the clock'), /^25\.0 %/);
  assert.match(f.get('only one side a Plant: it wins'), /^50\.0 %.*\(2 duels\)$/, 'one that never was finished does not count');
  assert.match(f.get('only one side lost a Plant: it wins'), /^0\.0 %.*\(1 duels\)$/);
  assert.match(f.get('only one side a turret: it wins'), /^100\.0 %.*\(1 duels\)$/);
  assert.match(f.get('a Plant has paid itself back'), /^33\.3 %.*earned 87K/);
  assert.equal(f.get('kills per turret'), '2.00');
  assert.equal(new Map(figuresOf([line(200, [[], []])])).get('a Plant has paid itself back'), '-', 'nothing to say without one that pays');
  assert.match(tableOf([{ name: 'a', rows: [line(200, [[], []])] }]), /^\| \| a \|\n\|---\|---\|\n\| duels \| 1 \|/);
});

test('how sure a share is: 10 points with 100 duels, 3 with 1000, never sure of nothing or of all', () => {
  assert.equal(Math.round(marginOf(0.5, 100)), 10);
  assert.equal(Math.round(marginOf(0.5, 1000)), 3);
  assert.ok(marginOf(1, 100) > 0);
});

test('a duel: the Plant that has to fall falls when it is told to, a rule changed on the way is put back, and the same seed gives the same duel', async () => {
  const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_02');
  const how = { seed: 3, bots: [{}, { plant: 1 }], lose: { side: 1, after: 10 }, then: { at: 30, pairs: { 'structure.plant.income': 1000, money: 50000 } } };
  const r = playDuel(level, how), [, placed, finished, lost] = r.sides[1].plants[0];
  assert.ok(placed < 30 && finished > placed && Math.abs(lost - finished - 10) < 0.2, `placed ${placed}, finished ${finished}, lost ${lost}`);
  assert.equal(RULES.structure.plant.income, 0);
  assert.ok(r.why !== 'none' && r.t <= RULES.matchTime + 1);
  assert.deepEqual(playDuel(level, how), r);
});
