// The force count (src/ui/force_count.js): right at the start, after each loss, and after a
// reconnect in the middle of a match (the online view's full state, src/net/online_view.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forceCountInto, forceCount } from '../src/ui/force_count.js';
import { createOnlineView } from '../src/net/online_view.js';
import { RULES } from '../src/sim/rules.js';
import { STAMP_FLOATS } from '../src/sim/drive.js';

const u = (id, side, kind, hp = 100) => ({ id, side, kind, hp, x: 0, z: 0 });

test('live tanks per kind from either side', () => {
  const units = [u(1, 0, 'light'), u(2, 0, 'heavy'), u(3, 1, 'light'), u(4, 1, 'light'), u(5, 0, 'light', 0)];
  assert.deepEqual(forceCountInto(units, 0, forceCount()), { you: { light: 1, heavy: 1, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 }, enemy: { light: 2, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 } });
  assert.deepEqual(forceCountInto(units, 1, forceCount()), { you: { light: 2, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 }, enemy: { light: 1, heavy: 1, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 } });
});

test('a side\'s start force is counted, and a loss takes one off', () => {
  const start = { light: 2, heavy: 1 }; // a duel's start force (RULES.duelStart is none: the game starts by buying)
  const units = [
    ...Array.from({ length: start.light }, (_, i) => u(i, 0, 'light')), ...Array.from({ length: start.heavy }, (_, i) => u(10 + i, 0, 'heavy')),
    ...Array.from({ length: start.light }, (_, i) => u(20 + i, 1, 'light')), ...Array.from({ length: start.heavy }, (_, i) => u(30 + i, 1, 'heavy')),
  ];
  const c = forceCountInto(units, 0, forceCount());
  assert.deepEqual(c.you, { ...start, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 });
  assert.deepEqual(c.enemy, { ...start, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 });
  const victim = units.find((t) => t.side === 1 && t.kind === 'light');
  victim.hp = 0;
  assert.deepEqual(forceCountInto(units, 0, forceCount()).enemy, { light: start.light - 1, heavy: start.heavy, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 });
});

test('after a reconnect mid-match the count comes from the full state', () => {
  const T = (id, side, kind, x) => [id, side, kind, x, 10, 0, 0, 100, 0];
  const view = createOnlineView();
  view.applyFull({
    type: 'full', side: 1, state: 'playing', mode: 'duel', t: 120, time: 480,
    tanks: [T(1, 0, 'light', 10), T(2, 0, 'heavy', 20), T(6, 1, 'light', 50)],
    routes: {}, wrecks: [[3, 0, 'light', 30, 30, 1, 1.5], [7, 1, 'heavy', 60, 60, 0, 0]], shells: [], craters: [], soot: [],
    result: null, stamps: { from: 0, stride: STAMP_FLOATS, data: [] },
  }, 0);
  const f = view.frame(1);
  assert.deepEqual(forceCountInto(f.units, f.side, forceCount()), { you: { light: 1, heavy: 0, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 }, enemy: { light: 1, heavy: 1, buggy: 0, mortar: 0, lynx: 0, artillery: 0, howitzer: 0, breaker: 0, atgm: 0, laser: 0, raider: 0 } });
});
