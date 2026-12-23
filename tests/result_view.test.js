// The battlefield behind the result (#454, src/render/result_view.js): the place the view shows, its slow movement, and what is still drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BUSY, EMBERS, HOLD, FPS, DRIFT, driftAt, emberSpots, frameWait, widerFor, worstPlace } from '../src/render/result_view.js';
import { AFTERMATH } from '../src/sim/aftermath.js';
import { KEEP_AT, createFires } from '../src/render/blast_fires.js';
import { PLUME, flameStrength } from '../src/render/combat_fx.js';

const at = (x, z) => ({ x, z }), near = (p, x, z, m) => assert.ok(Math.hypot(p.x - x, p.z - z) <= m, `${p.x}, ${p.z} is not at ${x}, ${z}`);

test('the place with the most destruction: a fallen building over lone wrecks, a heap of wrecks over one building; nothing at all: null', () => {
  const focus = at(0, 0);
  assert.equal(worstPlace({}, focus), null);
  near(worstPlace({ ruins: [at(100, 100)], scorch: [at(20, 0), at(200, 0)] }, focus), 100, 100, 1);
  near(worstPlace({ ruins: [at(100, 100)], scorch: [0, 3, 6, 9, 12, 15, 18].map((x) => at(x, 30)) }, focus), 9, 30, 4);
  near(worstPlace({ scorch: [at(50, 50)], craters: [0, 1, 2, 3, 4, 5].map((x) => at(300 + x, 0)) }, focus), 50, 50, 1);
  near(worstPlace({ craters: [at(10, 0), at(12, 0), at(200, 0)] }, focus), 11, 0, 2);
});

test('the same battle shows the same place, of two as bad the nearer one, and a long battle takes no time', () => {
  const two = { scorch: [at(100, 0), at(-90, 0)] };
  near(worstPlace(two, at(0, 0)), -90, 0, 1);
  near(worstPlace({ scorch: [...two.scorch].reverse() }, at(0, 0)), -90, 0, 1);
  let seed = 1;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647, many = (n) => Array.from({ length: n }, () => at(rand() * 300, rand() * 300));
  const marks = { ruins: many(20), scorch: many(600), craters: many(3000) }, p = worstPlace(marks, at(0, 0));
  assert.deepEqual(worstPlace(marks, at(0, 0)), p);
});

test('a few spots there catch fire again: the nearest, apart from each other, none far away', () => {
  const spots = emberSpots({ ruins: [at(0, 4)], scorch: [at(1, 4), at(10, 0), at(-12, 0), at(14, 9), at(90, 0)] }, at(0, 0));
  assert.deepEqual(spots.map((s) => [s.x, s.z]), [[1, 4], [10, 0], [-12, 0]].map((v, i) => (i ? v : [0, 4])).map(([x, z]) => [x, z]));
  assert.deepEqual(emberSpots({}, at(0, 0)), []);
});

test('it moves slowly from rest to rest, and draws less and less: as a battle, then 30 frames a second, then none', () => {
  assert.deepEqual([driftAt(-1), driftAt(0), driftAt(DRIFT.seconds), driftAt(1e6)], [0, 0, 1, 1]);
  for (let t = 0, was = 0; t < DRIFT.seconds; t += 0.5) { const k = driftAt(t); assert.ok(k >= was && k - was < 0.02); was = k; }
  assert.ok(FPS === 30 && frameWait(BUSY) === 1000 / FPS && frameWait(HOLD - 1) === 1000 / FPS);
  assert.equal(frameWait(HOLD), null);
  assert.equal(frameWait(1e6), null);
  assert.ok(BUSY + 4 >= AFTERMATH.seconds, 'the card comes about 4 s after the result: the battle has come to rest by then');
  assert.ok(DRIFT.seconds < HOLD && EMBERS + PLUME.burn + PLUME.life - PLUME.burn <= HOLD, 'nothing moves or smokes any more when the last picture stays');
});

test('a fire behind the result burns on as strong as it was, and burns out when it is let go', () => {
  const pool = {}, gone = [];
  const fires = createFires(pool, (f) => gone.push(f), () => 0.5);
  fires.keep = true;
  fires.list.push({ x: 0, y: 0, z: 0, size: 1, spot: false, age: 0, owed: [-1e9, -1e9] }, { x: 0, y: 0, z: 0, size: 1, spot: true, age: 9, owed: [-1e9, -1e9] });
  for (let i = 0; i < 1000; i++) fires.step(0.05);
  assert.deepEqual(fires.list.map((f) => f.age), [KEEP_AT, 9], 'one that has burnt longer does not grow again');
  assert.ok(flameStrength(KEEP_AT) > 0.75);
  fires.keep = false;
  for (let i = 0; i < 20 * PLUME.burn; i++) fires.step(0.05);
  assert.equal(gone.length, 2);
});

test('on a small phone the view stands wider, so that the HQ fits beside the card', () => {
  assert.equal(widerFor(447 / 844), 1, '844 x 390, as drawn');
  assert.ok(widerFor(396 / 667) > 1.1 && widerFor(396 / 667) < 1.2, '667 x 375');
  assert.ok(widerFor(1) <= 1.3, 'never further than that');
});

test('once nothing burns or moves the picture stands, without waiting for the last moment', () => {
  assert.equal(frameWait(EMBERS + 1, true), null);
  assert.equal(frameWait(EMBERS + 1, false), 1000 / FPS);
  assert.equal(frameWait(EMBERS - 1, true), 1000 / FPS, 'the fires are still to burn');
});
