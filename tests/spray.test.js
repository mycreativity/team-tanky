import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPRAY_MAX, KINDS, createSprayPool, emitSpray, stepSpray, sprayAlive, sprayKind, sprayAlpha } from '../src/render/spray.js';

/** A seeded stand-in for Math.random. */
function seeded(seed = 1) {
  let s = seed;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const track = () => ({ back: 2.7, gauge: 1.2 });
const mud = () => ({ kind: 'mud', y: 3 });
const dust = () => ({ kind: 'dust', y: 0 });

test('nothing is thrown by a tank standing still or dead', () => {
  const pool = createSprayPool();
  emitSpray(pool, [{ id: 1, hp: 100, x: 0, z: 0, heading: 0, speed: 0 }, { id: 2, hp: 0, x: 9, z: 0, heading: 0, speed: 6 }], 1, mud, track, seeded());
  assert.equal(sprayAlive(pool), 0);
});

test('the amount follows the speed; mud throws clods and drops, dry earth dust', () => {
  const count = (speed, ground) => {
    const pool = createSprayPool(1000), rand = seeded(11);
    for (let f = 0; f < 60; f++) emitSpray(pool, [{ id: 1, hp: 100, x: 0, z: 0, heading: 0, speed }], 0.016, ground, track, rand);
    return pool;
  };
  const slow = sprayAlive(count(2, mud)), fast = sprayAlive(count(6, mud));
  assert.ok(slow > 0 && fast > 2 * slow, `${slow} slow, ${fast} fast`);
  const m = count(6, mud), kindsMud = new Set([...m.kind].filter((k) => k >= 0).map((k) => KINDS[k]));
  assert.ok(kindsMud.has('clod') && kindsMud.has('drop') && !kindsMud.has('dust'));
  const d = count(6, dust), kindsDust = new Set([...d.kind].filter((k) => k >= 0).map((k) => KINDS[k]));
  assert.deepEqual([...kindsDust], ['dust']);
});

test('spray starts behind the tank, at both tracks, and flies backwards', () => {
  const pool = createSprayPool();
  emitSpray(pool, [{ id: 1, hp: 100, x: 10, z: 5, heading: 0, speed: 8 }], 0.5, mud, track, seeded(3));
  let left = 0, right = 0;
  for (let i = 0; i < pool.max; i++) {
    if (pool.kind[i] < 0) continue;
    assert.ok(pool.x[i] < 10 - 2.2, 'behind');
    assert.ok(pool.vx[i] < 0, 'backwards');
    assert.ok(pool.y[i] > 3, 'above the ground');
    if (pool.z[i] < 5) left++; else right++;
  }
  assert.ok(left > 0 && right > 0);
});

test('a unit that backs up throws it from its nose: the sim marks `reverse` (#350), online the speed is negative', () => {
  for (const back of [{ speed: 4, reverse: true }, { speed: -4 }]) {
    const pool = createSprayPool();
    emitSpray(pool, [{ id: 1, hp: 100, x: 10, z: 5, heading: 0, ...back }], 0.5, mud, track, seeded(3));
    let n = 0;
    for (let i = 0; i < pool.max; i++) if (pool.kind[i] >= 0) { n++; assert.ok(pool.x[i] > 11, `${pool.x[i]}`); assert.ok(pool.vx[i] > 0); }
    assert.ok(n > 0);
  }
});

test(`never more than ${SPRAY_MAX} particles, and they die`, () => {
  const pool = createSprayPool();
  const tanks = Array.from({ length: 10 }, (_, i) => ({ id: i, hp: 100, x: i * 10, z: 0, heading: 0, speed: 9 }));
  const rand = seeded(5);
  for (let f = 0; f < 120; f++) { emitSpray(pool, tanks, 1 / 30, dust, track, rand); stepSpray(pool, 1 / 30); }
  assert.equal(pool.max, SPRAY_MAX);
  assert.ok(sprayAlive(pool) <= SPRAY_MAX);
  assert.ok(sprayAlive(pool) > SPRAY_MAX / 2);
  for (let f = 0; f < 90; f++) stepSpray(pool, 1 / 30); // three seconds without a moving tank
  assert.equal(sprayAlive(pool), 0);
});

test('clods fall back and are gone when they land', () => {
  const pool = createSprayPool();
  emitSpray(pool, [{ id: 1, hp: 100, x: 0, z: 0, heading: 1, speed: 5 }], 0.4, mud, track, seeded(7));
  const n = sprayAlive(pool);
  assert.ok(n > 0);
  for (let f = 0; f < 30; f++) stepSpray(pool, 1 / 30);
  assert.equal(sprayAlive(pool), 0, 'all landed within a second');
  assert.equal(sprayAlpha(pool, 0), 0);
});

test('the ground decides the spray', () => {
  const w = (o) => Object.assign([0, 0, 0, 0, 0, 0, 0, 0], o);
  assert.equal(sprayKind(true, w({ 0: 255 })), 'mud');
  assert.equal(sprayKind(false, w({ 2: 200, 0: 55 })), 'dust');
  assert.equal(sprayKind(false, w({ 3: 255 })), 'dust');
  assert.equal(sprayKind(false, w({ 0: 255 })), 'puff');
  assert.equal(sprayKind(false, w({ 7: 255 })), null);
});
