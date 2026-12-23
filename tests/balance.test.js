// The balance between the light and the heavy tank (polish task 19): a small run of
// tools/balance.mjs on the open fixture (fixed seeds, so the numbers are the same every run).
// Since #170 the counters between the kinds are measured by tools/duel_matrix.mjs (tests/duel_matrix.test.js); these cases keep the
// light/heavy pairs of wiki Polish-19-Tank-Balance in their new roles. The full table is `node tools/balance.mjs`.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CASES, DRONE_CASES, droneMeasure, fight, measure } from '../tools/balance.mjs';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { GROUND_SPEED } from '../src/world/level.js';

const arena = { name: 'fixture', level: fixtureLevel(), x: 240, z: 141 };
const SEEDS = 20;
const byName = (name) => CASES.find((c) => c.name.startsWith(name));

test('5 Jackals against 2 Bisons (#170: the Jackal is the anti-armour tank): the Jackals win at every distance, also against Bisons that hold at 70 m', () => {
  // Before #170 this was the even match-up of wiki Polish-19-Tank-Balance (40-60 % at 50 m); #170 gave the Jackal armour-piercing shells
  // (x 1.5 on heavy armour) and the Bison its answer elsewhere: Hares, Beetles and Vipers beat Jackals (tools/duel_matrix.mjs). 2 Bisons are 440K now.
  const at50 = measure(arena, byName('5L v 2H, 50 m'), SEEDS);
  const at25 = measure(arena, byName('5L v 2H, 25 m'), SEEDS);
  const at70 = measure(arena, byName('5L v 2H, 70 m'), SEEDS);
  console.log(`# ${SEEDS} seeds: lights win ${at50.win[0]} % at 50 m, ${at25.win[0]} % at 25 m; holding heavies win ${at70.win[1]} % at 70 m`);
  for (const [d, r] of [[50, at50], [25, at25], [70, at70]]) assert.ok(r.win[0] >= 80, `${d} m: lights win ${r.win[0]} %`);
});

test('RULES.dodgeSpeed is the light tank\'s top speed on open ground: grass speed times its speedFactor (issue #57)', () => {
  assert.equal(RULES.dodgeSpeed, GROUND_SPEED.grass * RULES.light.speedFactor);
  assert.equal(RULES.dodgeSpeed, 9.1, 'the value typed in before');
});

test('time to kill: a light takes 3 heavy hits (#170: AP x 1.25 on the Jackal\'s medium armour); a 1-on-1 of the same kinds lasts 8-20 s, and no tank dies in under 3 s', () => {
  const heavyHit = RULES.heavy.damage * RULES.damageTable.ap.medium; // the Bison's AP on the Jackal's medium armour (#170)
  assert.ok(RULES.light.hp > 2 * heavyHit && RULES.light.hp <= 3 * heavyHit, 'a light survives 2 heavy hits and falls to the third');
  for (const name of ['1L v 1L', '1H v 1H', '1L v 1H']) {
    const r = measure(arena, byName(name), 10);
    console.log(`# ${name}: ${r.time.toFixed(1)} s on average, the quickest kill ${r.firstDeath.toFixed(1)} s`);
    if (name !== '1L v 1H') assert.ok(r.time >= 8 && r.time <= 20, `${name}: ${r.time.toFixed(1)} s`);
    assert.ok(r.firstDeath >= 3, `${name}: a tank died ${r.firstDeath.toFixed(1)} s after the first shot`);
  }
});

test('a fight is deterministic: the same seed gives the same result', () => {
  const c = byName('3L1H');
  assert.deepEqual(fight(arena, c, 4), fight(arena, c, 4));
});

test('balance table has reasons from {base, damage, draw} only and no salvage (#294)', async () => {
  const { botDuels, botTable } = await import('../tools/balance.mjs');
  const rows = await botDuels(2, ['valley_01']);
  assert.equal(rows.length, 1);
  for (const k of Object.keys(rows[0].reasons)) assert.ok(['base', 'damage', 'draw'].includes(k), `reason ${k}`);
  assert.equal('salvaged' in rows[0], false);
  assert.doesNotMatch(botTable(rows), /salvage/);
});

test('bot duels on swapped bases and from a later seed: swapBases changes only who starts where', async () => {
  const { botDuels, botTable, swapBases } = await import('../tools/balance.mjs');
  const { loadLevelFromDisk } = await import('../server/level_fs.js');
  const { baseOf } = await import('../src/sim/match.js');
  const level = await loadLevelFromDisk(new URL('..', import.meta.url).pathname, 'valley_01'), other = swapBases(level);
  for (const s of [0, 1]) {
    const a = baseOf(level, 1 - s), b = baseOf(other, s);
    assert.deepEqual([b.x, b.z], [a.x, a.z]);
  }
  assert.equal(swapBases(other).bases[0].kind, level.bases[0].kind);
  assert.equal(other.props, level.props);
  const [row] = await botDuels(1, ['valley_01'], { swap: true, from: 7 });
  assert.equal(row.wins[0] + row.wins[1] + row.draws, 1);
  assert.match(botTable([row]), /valley_01 \(bases swapped\)/);
});

test('the Hare (buggy) against the Jackal: one Jackal beats one Hare, two Hares beat one Jackal (#170: the MG swarm against medium armour)', () => {
  const one = measure(arena, byName('1B v 1L'), SEEDS), two = measure(arena, byName('2B v 1L'), SEEDS);
  console.log(`# light wins ${one.win[1]} % against one buggy, ${two.win[1]} % against two`);
  assert.ok(one.win[1] >= 70, `1 buggy v 1 light: the light wins ${one.win[1]} %`);
  assert.ok(two.win[0] >= 70, `2 buggies v 1 light: the buggies win ${two.win[0]} %`);
});

test('every unit that can shoot is in a field fight (issue #256), and a Scorpion fight ends with the Scorpion having fired', async () => {
  const { UNIT_KINDS, KINDS } = await import('../src/sim/kinds.js');
  const shooters = UNIT_KINDS.filter((k) => RULES[k].range > 0 && KINDS[k].gun);
  const fought = new Set(CASES.flatMap((c) => c.sides.flat()));
  for (const k of shooters) assert.ok(fought.has(k), `${k} shoots but has no field fight`);
  const c = byName('1 Scorpion + Hare v 1L');
  assert.deepEqual(c.still, ['buggy']);
  const wins = measure(arena, c, 10).win[0];
  assert.ok(wins > 0, 'with its spotter the Scorpion wins some fights (alone it is blind, vision 30 m under its minRange)');
  assert.deepEqual(fight(arena, c, 3), fight(arena, c, 3));
});

test('the Viper (issue #262): four in ambush beat 2 Bisons, and at equal money they lose at least 9 in 10 against Lynxes and Hares and 3 in 4 against Jackals (#387)', () => {
  const heavy = measure(arena, byName('4 Vipers v 2H, ambush'), SEEDS).win[0];
  assert.ok(heavy >= 80, `4 Vipers in ambush v 2 Bisons: the Vipers win ${heavy} %`);
  for (const [name, most] of [['4 Vipers v 5L, ambush', 25], ['4 Vipers v 5 Lynx, ambush', 10], ['4 Vipers v 8B, ambush', 10]]) { // Jackals: 15 % over 100 seeds since #387 (its missile hits better), was 1 %
    const win = measure(arena, byName(name), SEEDS).win[0];
    assert.ok(win <= most, `${name}: the Vipers win ${win} %`);
  }
});

test('the Kestrel (issue #263): two drones for a Beetle, three for a Kestrel or a Scorpion; two Hares or a Mantis beside a Kestrel stop one rack, and bought racks cost more than it is worth (#294, #396: the Kestrel truck stands in for the Mule as the gunless target)', () => {
  const at = (name, money) => droneMeasure(arena, DRONE_CASES.find((c) => c.name.startsWith(name)), 12, money);
  const beetle = at('Kestrel v Beetle'), truck = at('Kestrel v Kestrel, 110 m'), scorpion = at('Kestrel v Scorpion');
  for (const [name, r] of [['a Beetle', beetle], ['a Kestrel', truck], ['a Scorpion', scorpion]]) assert.ok(r.destroyed === 100 && r.strikes <= 4 && r.time < 10, `${name}: one rack of four drones destroys it (${r.destroyed} %, ${r.time.toFixed(0)} s)`); // the trial sends all four at once (#338); how many are needed: tests/uav.test.js
  // Drones are bought since #396, so a raid goes on as long as the money does: what the escort does shows in one rack, and in what the raid costs.
  for (const [name, most] of [['Kestrel v Kestrel with 2 Hares', 25], ['Kestrel v Kestrel under a Mantis', 25]]) {
    const one = at(name, 0), on = at(name);
    assert.ok(one.destroyed <= most, `${name}, one rack: it falls in ${one.destroyed} %`);
    assert.ok(on.strikes * RULES.uav.droneCost > RULES.cost.uav && on.down >= 5, `${name}, buying on: ${on.strikes.toFixed(1)} strikes, ${on.down.toFixed(1)} shot down`);
  }
});
