import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createFx, emitShot, emitBlast, startPlume, stepFx, fxActive, fxAlpha, poolAlive, clearFx, tracerAt,
  captureArc, plumeStrength, LANES, PLUME, PLUME_MAX, K, spawn,
} from '../src/render/combat_fx.js';
import { mulberry32 } from '../src/sim/rng.js';

const laneCount = (pool, name) => {
  const l = pool.lanes[name];
  let n = 0;
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] >= 0) n++;
  return n;
};

test('pools have a fixed size per lane and start empty', () => {
  const fx = createFx();
  for (const [pool, lanes] of [[fx.glow, LANES.glow], [fx.matte, LANES.matte]]) {
    assert.equal(pool.max, lanes.reduce((n, [, s]) => n + s, 0));
    assert.equal(poolAlive(pool), 0);
  }
  assert.equal(fxActive(fx), false);
});

test('a shot makes a flash along the gun and a smoke puff, both gone within two seconds', () => {
  const fx = createFx(), rand = mulberry32(1);
  emitShot(fx, 10, 2, 20, 1, 0, false, 0, rand);
  assert.equal(laneCount(fx.glow, 'flash'), 3);
  assert.equal(laneCount(fx.matte, 'muzzle'), 3);
  // The flash lies ahead of the muzzle along +x.
  const l = fx.glow.lanes.flash;
  for (let i = l.start; i < l.start + 3; i++) { assert.ok(fx.glow.x[i] > 10); assert.equal(fx.glow.z[i], 20); }
  stepFx(fx, 0.15, rand);
  assert.equal(laneCount(fx.glow, 'flash'), 0, 'the flash is short');
  for (let t = 0; t < 2; t += 0.1) stepFx(fx, 0.1, rand);
  assert.equal(fxActive(fx), false);
});

test('dirt falls back to the ground and is gone there, without bouncing', () => {
  const fx = createFx(), rand = mulberry32(2);
  emitBlast(fx, 'ground', 0, 5.2, 0, 5, rand);
  const pool = fx.matte, l = pool.lanes.debris;
  const dirt = [];
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] === K.dirt) dirt.push(i);
  assert.equal(dirt.length, 16);
  let wentUp = false;
  for (let s = 0; s < 40; s++) {
    stepFx(fx, 1 / 30, rand);
    for (const i of dirt) {
      if (pool.kind[i] !== K.dirt) continue;
      if (pool.y[i] > 6) wentUp = true;
      assert.ok(pool.y[i] >= 5 - 0.5, 'never far below the ground');
    }
  }
  assert.ok(wentUp, 'thrown up');
  for (let s = 0; s < 60; s++) stepFx(fx, 1 / 30, rand);
  for (const i of dirt) assert.notEqual(pool.kind[i], K.dirt, 'landed and gone');
});

test('a full lane reuses its own oldest slots and never takes another lane', () => {
  const fx = createFx(), rand = mulberry32(3);
  const [, plumeSize] = LANES.matte.find(([n]) => n === 'plume');
  for (let k = 0; k < plumeSize + 50; k++) spawn(fx, 'plume', 0, 0, 0, 0, 1, 0, 0, rand);
  assert.equal(laneCount(fx.matte, 'plume'), plumeSize);
  emitBlast(fx, 'ground', 0, 1, 0, 0, rand);
  assert.equal(laneCount(fx.matte, 'smoke'), 6, 'explosion smoke has its own room');
  assert.equal(laneCount(fx.matte, 'plume'), plumeSize, 'the plumes keep theirs');
});

test('a wreck smokes thinner and thinner and stops after PLUME.life', () => {
  const fx = createFx(), rand = mulberry32(4);
  startPlume(fx, 50, 3, 60, 0);
  assert.equal(plumeStrength(0), 1);
  assert.ok(plumeStrength(PLUME.life / 2) < 0.5);
  assert.equal(plumeStrength(PLUME.life), 0);
  const counts = [];
  for (let s = 0; s < 30 * (PLUME.life + 8); s++) {
    stepFx(fx, 1 / 30, rand);
    if (s % (30 * 5) === 0) counts.push(laneCount(fx.matte, 'plume'));
  }
  assert.ok(counts[1] > counts[counts.length - 3], `thins out: ${counts}`);
  assert.equal(fx.plumes.live[0], 0);
  assert.equal(fxActive(fx), false, 'then the wreck stands cold and the page may sleep');
});

test('plume smoke rises and drifts with the wind; at most PLUME_MAX wrecks smoke', () => {
  const fx = createFx(), rand = mulberry32(5);
  for (let k = 0; k < PLUME_MAX + 3; k++) startPlume(fx, k * 10, 0, 0, 0);
  assert.equal(fx.plumes.live.reduce((a, b) => a + b, 0), PLUME_MAX);
  for (let s = 0; s < 90; s++) stepFx(fx, 1 / 30, rand);
  const pool = fx.matte, l = pool.lanes.plume;
  let n = 0, y = 0;
  for (let i = l.start; i < l.start + l.size; i++) if (pool.kind[i] === K.plume) { n++; y += pool.y[i]; }
  assert.ok(n > 0 && y / n > PLUME.height + 0.5, 'risen above the deck');
});

test('opacity fades in and out and is 0 for a free slot', () => {
  const fx = createFx(), rand = mulberry32(6);
  const i = spawn(fx, 'smoke', 0, 0, 0, 0, 0, 0, 0, rand);
  assert.ok(fxAlpha(fx.matte, i) < 0.05);
  stepFx(fx, 0.2, rand);
  const mid = fxAlpha(fx.matte, i);
  assert.ok(mid > 0.3);
  stepFx(fx, 1.8, rand);
  assert.ok(fxAlpha(fx.matte, i) < mid);
  assert.equal(fxAlpha(fx.matte, fx.matte.max - 1), 0);
});

test('water: drops thrown up from the surface, no fire', () => {
  const fx = createFx(), rand = mulberry32(7);
  emitBlast(fx, 'water', 0, 0, 0, 0, rand);
  assert.equal(poolAlive(fx.glow), 0);
  assert.equal(laneCount(fx.matte, 'water'), 23);
});

test('clearFx empties everything', () => {
  const fx = createFx(), rand = mulberry32(8);
  emitBlast(fx, 'destroyed', 0, 1, 0, 0, rand);
  startPlume(fx, 0, 0, 0);
  assert.ok(fxActive(fx));
  clearFx(fx);
  assert.equal(fxActive(fx), false);
});

test('a shell is drawn along its line, with a trail that never reaches behind the muzzle', () => {
  const shell = { from: { x: 0, y: 2, z: 0 }, to: { x: 50, y: 1.3, z: 0 }, t0: 10, flight: 0.5 };
  const out = {};
  assert.equal(tracerAt(shell, 9.98, 6, out), true, 'before t0: at the muzzle');
  assert.equal(out.hx, 0);
  assert.equal(out.tx, 0);
  assert.equal(tracerAt(shell, 10.05, 6, out), true);
  assert.ok(Math.abs(out.hx - 5) < 1e-9);
  assert.ok(Math.abs(out.tx - 0) < 1e-9, 'trail clipped at the muzzle');
  assert.equal(tracerAt(shell, 10.25, 6, out), true);
  assert.ok(Math.abs(out.hx - 25) < 1e-9);
  assert.ok(Math.abs(out.hx - out.tx - 6) < 0.01);
  assert.equal(tracerAt(shell, 10.5, 6, out), false, 'landed');
});

test('captureArc: base ring by owner, arc by the side the bar leans to', () => {
  assert.deepEqual(captureArc({ owner: null, progress: 0 }), { owner: null, side: null, fraction: 0 });
  assert.deepEqual(captureArc({ owner: null, progress: 0.25 }), { owner: null, side: 0, fraction: 0.25 });
  assert.deepEqual(captureArc({ owner: null, progress: -0.5 }), { owner: null, side: 1, fraction: 0.5 });
  assert.deepEqual(captureArc({ owner: 1, progress: -1 }), { owner: 1, side: 1, fraction: 1 });
  assert.deepEqual(captureArc({ owner: 0, progress: 0.4 }), { owner: 0, side: 0, fraction: 0.4 }, 'draining, still held');
  assert.deepEqual(captureArc(null), { owner: null, side: null, fraction: 0 });
  assert.deepEqual(captureArc({ owner: 3, progress: 7 }), { owner: null, side: 0, fraction: 1 });
});
