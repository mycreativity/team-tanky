// The seconds after the result (issue #355, src/sim/aftermath.js): the battle plays on for the eye, and nothing of it counts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, stepMatch, drainEvents, orderMove, orderBuy } from '../src/sim/match.js';
import { AFTERMATH, aftermathBusy, shownTime, stepAftermath, told } from '../src/sim/aftermath.js';
import { encodeSnap } from '../src/net/protocol.js';
import { unitAt } from '../src/sim/air_trial.js';
import { damageStructure, hqOf } from '../src/sim/structures.js';
import { keepStepping } from '../src/sim/stepping.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const DT = 1 / 30;
const steps = (s) => Math.round(s / DT);
const run = (m, s) => { for (let i = 0; i < steps(s); i++) stepAftermath(m); };

/** A duel with a fight round side 1's HQ: three tanks of each side in range of each other, side 0's in range of the HQ. */
function fight(seed = 3) {
  const level = fixtureLevel(), m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed });
  m.tanks.length = 0;
  const hq = hqOf(m, 1), c = Math.cos(hq.heading), n = Math.sin(hq.heading);
  const at = (ahead, across) => [hq.x + c * ahead - n * across, hq.z + n * ahead + c * across];
  for (const across of [-9, 0, 9]) {
    unitAt(m, 0, 'heavy', ...at(44, across), hq.heading + Math.PI);
    unitAt(m, 1, 'lynx', ...at(20, across), hq.heading);
  }
  drainEvents(m);
  for (let i = 0; i < 30; i++) stepMatch(m);
  return m;
}
const topple = (m, side) => { damageStructure(m, hqOf(m, side), 1e9, null); stepMatch(m); };
const pose = (m) => m.tanks.map((t) => [t.id, t.x, t.z, t.heading, t.turret, t.hp]);
const counted = (m) => structuredClone({ result: m.result, stats: m.stats, vitalDamage: m.vitalDamage, money: m.money, rate: m.rate, hq: [0, 1].map((s) => { const h = m.structures.find((k) => k.kind === 'hq' && k.side === s); return [h.hp, h.ruin]; }) });

test('after the result the field plays on: units drive, shots are fired and shells land, while stepMatch does nothing', () => {
  const m = fight();
  const own = hqOf(m, 0), mover = unitAt(m, 0, 'light', own.x + 30, own.z, 0); // far from the fight
  assert.equal(orderMove(m, 0, [mover.id], own.x + 90, own.z).ok, true);
  topple(m, 1);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  const before = pose(m), t = m.time;
  stepMatch(m);
  assert.deepEqual(pose(m), before);
  assert.equal(m.time, t);
  drainEvents(m);
  const [x, z] = [mover.x, mover.z];
  run(m, 3);
  assert.ok(Math.hypot(mover.x - x, mover.z - z) > 10, 'the mover drove on');
  const kinds = new Set(drainEvents(m).map((e) => e.type));
  assert.ok(kinds.has('shot') && (kinds.has('hit') || kinds.has('miss')), [...kinds].join());
  assert.ok(Math.abs(m.time - t - 3) < 1e-6, 'the field\'s own time runs on: shells fly by it');
});

test('nothing of it counts: the result, the statistics, the damage, the money and both HQs stay as they were', () => {
  const m = fight();
  topple(m, 1);
  const was = counted(m), tanks = m.tanks.length;
  run(m, AFTERMATH.seconds);
  assert.deepEqual(counted(m), was);
  assert.ok(m.tanks.length < tanks, 'units did go down in it');
});

test('the HQ that stands when the match is decided cannot fall any more', () => {
  const m = fight();
  topple(m, 0); // side 1 wins, its own HQ is under fire
  const hq = hqOf(m, 1);
  hq.hp = 1;
  run(m, AFTERMATH.seconds);
  assert.deepEqual([hq.hp, hq.ruin], [1, false]);
});

test('decided on the clock, the loser\'s HQ goes up a moment later, once, and it counts for nobody', () => {
  const m = fight();
  m.stats[0].damageDone += 100; // side 0 did more damage
  m.time = RULES.matchTime;
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'damage' });
  const stats = structuredClone(m.stats), damage = [...m.vitalDamage];
  drainEvents(m);
  run(m, AFTERMATH.fall - 2 * DT);
  assert.ok(hqOf(m, 1), 'still standing');
  run(m, AFTERMATH.seconds);
  const falls = drainEvents(m).filter((e) => e.type === 'destroyed' && e.kind === 'hq');
  assert.deepEqual(falls.map((e) => [e.side, e.by]), [[1, null]]);
  assert.ok(!hqOf(m, 1) && hqOf(m, 0), 'the loser\'s is a ruin, the winner\'s stands');
  assert.deepEqual([m.stats, m.vitalDamage], [stats, damage]);
});

test('a side that left loses its HQ too; a draw on the clock fells none', () => {
  const left = fight();
  left.result = { winner: 1, reason: 'left' };
  run(left, AFTERMATH.seconds);
  assert.ok(!hqOf(left, 0) && hqOf(left, 1));
  const draw = fight();
  draw.stats[0].damageDone = draw.stats[1].damageDone = 50;
  draw.result = { winner: null, reason: 'damage' };
  run(draw, AFTERMATH.seconds);
  assert.ok(hqOf(draw, 0) && hqOf(draw, 1));
});

test('it tells of what is seen and heard only: no rank, no unit or building finished, no order dropped', () => {
  const m = fight();
  for (const t of m.tanks) t.killValue = 1e9; // the next kill raises a rank
  assert.equal(orderBuy(m, 0, 'lynx').ok, false); // no extension here: nothing in a queue
  topple(m, 1);
  drainEvents(m);
  run(m, AFTERMATH.seconds);
  const events = drainEvents(m), types = new Set(events.map((e) => e.type));
  for (const type of ['rank', 'finished', 'built', 'queued', 'placed', 'halted', 'ended']) assert.equal(types.has(type), false, type);
  assert.ok(types.has('destroyed') && types.has('exploded'));
});

test('what happens after the result says so, also over the wire: told() leaves it out; the match time to show stands still', () => {
  const m = fight();
  drainEvents(m);
  topple(m, 1);
  const deciding = m.events.slice(), at = m.time;
  assert.ok(deciding.some((e) => e.type === 'ended') && deciding.every((e) => !e.after));
  assert.equal(told(deciding), deciding, 'nothing to leave out: the same list');
  assert.equal(shownTime(m), at);
  run(m, 4);
  const later = m.events.slice(deciding.length);
  assert.ok(later.length > 3 && later.every((e) => e.after === true));
  assert.deepEqual(told(m.events), deciding);
  assert.equal(shownTime(m), at);
  assert.ok(m.time > at + 3.9);
  for (const side of [0, 1, null]) {
    const sent = encodeSnap(m, later, 0, side).events;
    assert.equal(sent.length, later.length, 'the fog is off: everybody gets everything');
    assert.ok(sent.every((e) => e.after === true));
  }
});

test('it ends by itself after AFTERMATH.seconds, and before a result there is none', () => {
  const m = fight(), t = m.time;
  stepAftermath(m);
  assert.equal(m.time, t);
  assert.equal(aftermathBusy(m), false);
  topple(m, 1);
  assert.equal(aftermathBusy(m), true);
  run(m, AFTERMATH.seconds + 2);
  assert.equal(aftermathBusy(m), false);
  const end = m.time, still = pose(m);
  run(m, 1);
  assert.equal(m.time, end);
  assert.deepEqual(pose(m), still);
});

test('the same match has the same aftermath, and the page keeps stepping through it', () => {
  const play = () => { const m = fight(9); topple(m, 1); drainEvents(m); run(m, 4); return [pose(m), drainEvents(m)]; };
  assert.deepEqual(play(), play());
  const m = fight();
  topple(m, 1);
  assert.equal(keepStepping(m, { since: 0 }), true);
  run(m, AFTERMATH.seconds);
  assert.equal(keepStepping(m, { since: 0 }), false);
});
