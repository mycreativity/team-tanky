// The duel result (src/sim/result.js) and what the rings' removal left behind: no capture or
// score keys in RULES or in a match, a flat income, elimination, the clock, the 'ended' freeze.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { createMatch, orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import { incomeRate } from '../src/sim/money.js';
import { duelResult } from '../src/sim/result.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const duel = () => { const l = fixtureLevel(); return createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 1 }); };
const kill = (m, side) => { for (const t of m.tanks) if (t.side === side) t.hp = 0; };

test('RULES has no capture or score keys', () => {
  for (const k of ['captureTime', 'captureTimeSmall', 'scoreTarget', 'incomePerPoint', 'incomeBonus2']) assert.equal(k in RULES, false, k);
  assert.equal(RULES.income, 2);
});

test('a match has no points, capture, score or scoring', () => {
  const m = duel();
  for (const k of ['points', 'capture', 'score', 'scoring']) assert.equal(k in m, false, k);
});

test('income is RULES.income for both sides, always', () => {
  const m = duel();
  for (let i = 0; i < 30; i++) stepMatch(m);
  assert.deepEqual(m.rate, [2, 2]);
  assert.equal(incomeRate(), 2);
});

test('a side with no tank and too little money is eliminated', () => {
  const m = duel();
  kill(m, 1);
  m.money[1] = RULES.cost.light;
  assert.equal(duelResult(m), null, 'it can still buy');
  m.money[1] = RULES.cost.light - 1;
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'eliminated' });
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'eliminated' });
  assert.equal(drainEvents(m).filter((e) => e.type === 'ended').length, 1);
});

test('both out at once is a draw', () => {
  const m = duel();
  for (const t of m.tanks) t.hp = 0;
  m.money = [0, 0];
  assert.deepEqual(duelResult(m), { winner: null, reason: 'draw' });
});

test('at matchTime more tank hp wins (health), equal hp is a draw', () => {
  const m = duel();
  assert.equal(duelResult(m), null);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'draw' }, 'equal start blocks');
  m.tanks.find((t) => t.side === 1).hp -= 5;
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'health' });
  m.tanks.find((t) => t.side === 0).hp -= 10;
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'health' });
});

test('once result is set a step changes nothing and orders refuse with ended', () => {
  const m = duel();
  kill(m, 1);
  m.money[1] = 0;
  stepMatch(m);
  assert.ok(m.result);
  const time = m.time, money = [...m.money];
  stepMatch(m);
  assert.equal(m.time, time);
  assert.deepEqual(m.money, money);
  const mine = m.tanks.find((t) => t.side === 0);
  assert.deepEqual(orderMove(m, 0, [mine.id], mine.x + 10, mine.z), { ok: false, reason: 'ended' });
});
