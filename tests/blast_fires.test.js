// What goes on burning after an explosion (#359, src/render/blast_fires.js): how long, how many at once, and what becomes of the ones that have to make room.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createFires } from '../src/render/blast_fires.js';
import { createFilms, stepFilms } from '../src/render/blast_film.js';
import { FIRE_MAX, PLUME } from '../src/render/combat_fx.js';

const dice = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function setup() {
  const pool = createFilms(), out = [], fires = createFires(pool, (f) => out.push(f.x), dice(9));
  const alive = (x) => { let n = 0; for (let i = 0; i < pool.max; i++) if (pool.live[i] && (x === undefined || Math.abs(pool.x[i] - x) < 5)) n++; return n; };
  const run = (seconds, each = () => {}) => { for (let f = 0; f < Math.round(seconds * 30); f++) { fires.step(1 / 30); stepFilms(pool, 1 / 30); each(); } };
  return { fires, out, alive, run };
}
const spot = (s, x, wait = 0) => s.fires.light(x, 0, 0, 1, { spot: true, wait });

test('a fire waits, burns and goes out, once; a ruin too', () => {
  for (const how of [{ spot: true, wait: 1 }, { wait: 1 }]) {
    const s = setup();
    s.fires.light(50, 0, 0, 1, how);
    s.run(0.9);
    assert.equal(s.alive(), 0, 'it waits');
    s.run(0.2);
    assert.ok(s.alive() > 0, 'the first flame at once');
    s.run(PLUME.burn - 0.2);
    assert.deepEqual(s.out, [], 'it burns');
    s.run(0.2);
    assert.deepEqual([s.out, s.fires.list.length], [[50], 0], 'it is out, and says so once');
    s.run(4);
    assert.deepEqual([s.out, s.alive()], [[50], 0], 'and its last pictures fade');
  }
});

test('more than FIRE_MAX burn: the one that has burnt longest goes out at once, every time', () => {
  const s = setup(), all = [];
  for (let k = 0; k < 12; k++) {
    spot(s, k * 20); all.push(k * 20);
    s.run(0.4);
    assert.ok(s.fires.list.length <= FIRE_MAX);
  }
  assert.deepEqual(s.out, all.slice(0, -FIRE_MAX), 'each once, the oldest first');
  assert.deepEqual(s.fires.list.map((f) => f.x), all.slice(-FIRE_MAX), 'the youngest burn on');
  s.run(3);
  assert.equal(s.alive(all.at(-FIRE_MAX - 1)), 0, 'nothing burns where one was put out');
  assert.ok(s.alive(all.at(-1)) > 5);
});

test('a fire that still waits puts nothing out: however fast they die, FIRE_MAX of them burn', () => {
  const s = setup();
  let n = 0, t = 0, most = 0;
  s.run(12, () => {
    for (t += 1 / 30; n < t * 5; n++) spot(s, n * 20, 1.4); // five a second, each waits for the smoke of its explosion: seven wait at any time
    const burning = s.fires.list.filter((f) => f.age > 0).length;
    most = Math.max(most, s.alive());
    if (t > 2.4) assert.equal(burning, FIRE_MAX, `at ${t.toFixed(1)} s`);
  });
  assert.ok(most <= 5 * 12, `${most} pictures of the 96 there is room for`);
});

test('five die in one moment: one of them has to make room before its first flame', () => {
  const s = setup();
  for (let k = 0; k <= FIRE_MAX; k++) spot(s, k * 20, 1.2);
  s.run(1.1);
  assert.deepEqual([s.alive(), s.out], [0, []], 'no flames in the middle of their explosions');
  s.run(1.5, () => assert.equal(s.alive(0), 0));
  assert.deepEqual(s.out, [0]);
  for (let k = 1; k <= FIRE_MAX; k++) assert.ok(s.alive(k * 20) > 3, `fire ${k}`);
});

test('the ruin of an HQ burns on, however many units die round it, and takes no spot\'s place', () => {
  const s = setup();
  s.fires.light(500, 4, 0, 1.9); s.fires.light(540, 4, 0, 1.35);
  for (let k = 0; k < 10; k++) { spot(s, k * 20); s.run(0.3); }
  assert.deepEqual(s.fires.list.filter((f) => !f.spot).map((f) => f.x), [500, 540]);
  assert.equal(s.fires.list.filter((f) => f.spot).length, FIRE_MAX);
});

test('a new match: nothing burns', () => {
  const s = setup();
  spot(s, 0); spot(s, 40, 2);
  s.fires.clear();
  s.run(4);
  assert.deepEqual([s.alive(), s.out], [0, []]);
});
