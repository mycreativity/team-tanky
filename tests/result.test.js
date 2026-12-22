// The duel result (src/sim/result.js) and what the rings' removal left behind: no capture or
// score keys in RULES or in a match, a flat income, the base kill, the clock, the 'ended' freeze.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { orderMove, stepMatch, drainEvents } from '../src/sim/match.js';
import { incomeAt, incomeRate } from '../src/sim/money.js';
import { duelResult } from '../src/sim/result.js';
import { damageStructure } from '../src/sim/structures.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch, hqOf, killHq } from './helpers/hq.js';

const duel = () => { const l = fixtureLevel(); return hqMatch(l, buildNavGrid(l), { mode: 'duel', seed: 1 }); };
const kill = (m, side) => { for (const t of m.tanks) if (t.side === side) t.hp = 0; };

test('RULES has no capture or score keys', () => {
  for (const k of ['captureTime', 'captureTimeSmall', 'scoreTarget', 'incomePerPoint', 'incomeBonus2']) assert.equal(k in RULES, false, k);
  assert.equal(RULES.income, 4000);
});

test('a match has no points, capture, score or scoring', () => {
  const m = duel();
  for (const k of ['points', 'capture', 'score', 'scoring']) assert.equal(k in m, false, k);
});

test('income is the same for both sides, always: RULES.income at the start, rising with the clock (issue #90)', () => {
  const m = duel();
  for (let i = 0; i < 30; i++) stepMatch(m);
  assert.deepEqual(m.rate, [incomeAt(m.time), incomeAt(m.time)]);
  assert.equal(m.rate[0], 4003, 'one second in: 4000 + 2000 / 600, rounded down');
  assert.equal(incomeRate(), 4000);
});

test('a side with no tank and no money is not eliminated: the HQ is the life', () => {
  const m = duel();
  kill(m, 1);
  m.money = [0, 0];
  assert.equal(duelResult(m), null);
  for (let i = 0; i < 30; i++) stepMatch(m);
  assert.equal(m.result, null);
});

test('a fallen HQ with nothing else standing loses (base), both at once is a draw, and the "ended" event comes once', () => {
  const m = duel();
  killHq(m, 1);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'base' });
  stepMatch(m);
  assert.deepEqual(m.result, { winner: 0, reason: 'base' });
  assert.equal(drainEvents(m).filter((e) => e.type === 'ended').length, 1);
  const both = duel();
  killHq(both, 0); killHq(both, 1);
  assert.deepEqual(duelResult(both), { winner: null, reason: 'draw' });
});

test('at matchTime the side that took more damage loses (damage), equal damage is a draw; the HQ kill wins over the clock', () => {
  const m = duel();
  assert.equal(duelResult(m), null);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'equal start: a draw on the clock');
  damageStructure(m, hqOf(m, 1), 5, null);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'damage' });
  damageStructure(m, hqOf(m, 0), 10, null);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' });
  killHq(m, 1);
  assert.deepEqual(duelResult(m), { winner: 0, reason: 'base' });
});

test('once result is set a step changes nothing and orders refuse with ended', () => {
  const m = duel();
  killHq(m, 1);
  stepMatch(m);
  assert.ok(m.result);
  const time = m.time, money = [...m.money];
  stepMatch(m);
  assert.equal(m.time, time);
  assert.deepEqual(m.money, money);
  const mine = m.tanks.find((t) => t.side === 0);
  assert.deepEqual(orderMove(m, 0, [mine.id], mine.x + 10, mine.z), { ok: false, reason: 'ended' });
});

// Issue #294: the HQ is the only thing that counts. It stands from the start (match.js placeStartHq) and is never rebuilt.
import { createMatch } from '../src/sim/match.js';
import { giveBuilding } from './helpers/hq.js';

const startDuel = () => { const l = fixtureLevel(); return createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 1 }); };

test('#294: a destroyed HQ loses even with both HQ extensions standing; losing those alone loses nothing', () => {
  const m = startDuel();
  const ws = giveBuilding(m, 1, 'extWheeled', hqOf(m, 1).x - 30, hqOf(m, 1).z + 30);
  const tw = giveBuilding(m, 1, 'extTracked', hqOf(m, 1).x - 30, hqOf(m, 1).z - 30);
  damageStructure(m, ws, ws.hp, null);
  damageStructure(m, tw, tw.hp, null);
  assert.equal(duelResult(m), null, 'the factories do not keep a side in the match');
  const keep = startDuel();
  giveBuilding(keep, 1, 'extWheeled', hqOf(keep, 1).x - 30, hqOf(keep, 1).z + 30);
  killHq(keep, 1);
  assert.deepEqual(duelResult(keep), { winner: 0, reason: 'base' }, 'the HQ alone decides');
});

test('#294: no Mule rule: a side with no unit at all and its HQ standing stays in; both HQs down in one step is a draw', () => {
  const m = startDuel();
  m.tanks = []; // this file's opening gives each side two Jackals (helpers/old_opening.js)
  for (let i = 0; i < 30; i++) stepMatch(m);
  assert.equal(m.result, null);
  killHq(m, 0); killHq(m, 1);
  stepMatch(m);
  assert.deepEqual(m.result, { winner: null, reason: 'draw' });
});

test('#294: at matchTime the side whose HQ lost more hp (absolute) loses; damage to other buildings does not count; equal is a draw', () => {
  const m = startDuel();
  const plant = giveBuilding(m, 0, 'plant', hqOf(m, 0).x + 30, hqOf(m, 0).z + 30), hall = giveBuilding(m, 0, 'extWheeled', hqOf(m, 0).x + 30, hqOf(m, 0).z - 30);
  damageStructure(m, plant, 400, null);
  m.time = RULES.matchTime;
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'damage to a Plant is no HQ damage');
  damageStructure(m, hall, 60, null);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' }, 'on an extension it is: the base is one whole (#385)');
  damageStructure(m, hqOf(m, 0), 40, null);
  damageStructure(m, hqOf(m, 1), 99, null);
  assert.deepEqual(duelResult(m), { winner: 1, reason: 'damage' }, 'side 0 lost 1 hp more');
  damageStructure(m, hqOf(m, 1), 1, null);
  assert.deepEqual(duelResult(m), { winner: null, reason: 'damage' }, 'equal: a draw');
  stepMatch(m);
  assert.deepEqual(m.result, { winner: null, reason: 'damage' });
});
