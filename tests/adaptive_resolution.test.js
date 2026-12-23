import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ratioSteps, createResolutionController, WINDOW, SETTLE, HOLD_MS, FLAP_MS, LOWER_MS,
} from '../src/render/adaptive_resolution.js';
import { msaaSamples } from '../src/render/effects_maps.js';

const feed = (c, ms, n) => { const changes = []; for (let i = 0; i < n; i++) { const r = c.frame(ms); if (r !== null) changes.push(r); } return changes; };

test('ratio steps run from min(dpr, cap) down to 1 in quarter steps', () => {
  assert.deepEqual(ratioSteps(3, 2), [2, 1.75, 1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(3, 1.5), [1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(2.625, 3), [2.625, 2.5, 2.25, 2, 1.75, 1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(1.6, 2), [1.6, 1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(3, 1), [1]);
  assert.deepEqual(ratioSteps(1, 2), [1]);
  assert.deepEqual(ratioSteps(0.5, 2), [1]); // never below one pixel per CSS pixel
  assert.deepEqual(ratioSteps(undefined, 2), [1]);
});

test('steps that only turn MSAA on are skipped (effects target samples by ratio)', () => {
  assert.deepEqual(ratioSteps(3, 2, msaaSamples), [2, 1.5, 1.25, 1]); // 1.75 would add 2x MSAA to no MSAA
  assert.deepEqual(ratioSteps(3, 1.5, msaaSamples), [1.5, 1.25, 1]); // 2x to 4x measured cheaper: kept
  assert.deepEqual(ratioSteps(2.625, 3, msaaSamples), [2.625, 2.5, 2.25, 2, 1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(1.6, 2, msaaSamples), [1.6, 1.5, 1.25, 1]);
  assert.deepEqual(ratioSteps(3, 2, () => 0), [2, 1.75, 1.5, 1.25, 1]); // effects off: canvas MSAA is fixed
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2, samplesAt: msaaSamples });
  assert.deepEqual(feed(c, 50, WINDOW), [1.5]);
});

test('starts at the cap and holds while the frames make 30 fps', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  assert.equal(c.ratio, 2);
  assert.deepEqual(feed(c, 1000 / 30, 500), []); // vsync-quantised 30 fps is not a miss
  assert.deepEqual(feed(c, 34.5, 500), []); // jitter around it neither
  assert.equal(c.ratio, 2);
});

test('starts at the step given (#444), and goes up and down from there as before', () => {
  const at = (start, devicePixelRatio = 3, cap = 2) => createResolutionController({ devicePixelRatio, cap, start });
  assert.equal(at(1.5).ratio, 1.5);
  assert.equal(at(1.5).max, 2, 'the cap stays: the sizes on the screen are taken from it');
  assert.equal(at(1.6).ratio, 1.5, 'never above what was asked');
  assert.equal(at(3).ratio, 2, 'never above the cap');
  assert.equal(at(1.5, 1).ratio, 1, 'a screen with fewer pixels');
  assert.equal(at(undefined).ratio, 2, 'without one: the cap');
  const slow = at(1.5);
  for (let i = 0; i < WINDOW; i++) slow.frame(40);
  assert.equal(slow.ratio, 1.25);
  const fast = at(1.5);
  for (let i = 0; i < 2 * HOLD_MS / 8; i++) fast.frame(8);
  assert.ok(fast.ratio > 1.5, 'a phone that would draw 60 frames a second at the next step gets it');
  const held = at(1.5);
  for (let i = 0; i < 2000; i++) held.frame(13.7); // the iPhone 16 in the speed log
  assert.equal(held.ratio, 1.5);
});

test('lowers one step per window when 30 fps is missed, and never below 1', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  assert.deepEqual(feed(c, 50, WINDOW - 1), []);
  assert.equal(c.frame(50), 1.75); // the first full window decides
  assert.deepEqual(feed(c, 50, SETTLE + WINDOW - 1), []); // settle frames, then a fresh window
  assert.equal(c.frame(50), 1.5);
  assert.deepEqual(feed(c, 50, 1000), [1.25, 1]);
  assert.equal(c.ratio, 1);
});

test('a single hitch does not step the ratio down, a real miss does', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  assert.deepEqual(feed(c, 1000 / 30, 60), []);
  assert.equal(c.frame(200), null); // a shader compile or a shadow-map redraw at 30 fps
  assert.deepEqual(feed(c, 1000 / 30, 40), []); // the hitch leaves the window
  for (let i = 0; i < 3; i++) assert.equal(c.frame(150), null); // three in one window neither
  assert.deepEqual(feed(c, 1000 / 30, 60), []);
  assert.equal(c.ratio, 2);
  // Alternating 33 / 50 ms frames are 24 fps: that is a miss.
  const changes = [];
  for (let i = 0; i < 40; i++) { const r = c.frame(i % 2 ? 50 : 1000 / 30); if (r !== null) changes.push(r); }
  assert.deepEqual(changes, [1.75]);
});

test('ignores stalls and nonsense frame times', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  for (const ms of [0, -5, NaN, undefined, 5000]) for (let i = 0; i < WINDOW * 2; i++) assert.equal(c.frame(ms), null);
  assert.equal(c.ratio, 2);
  feed(c, 16, WINDOW - 1);
  c.reset(); // continuous rendering stopped: the partial window is forgotten
  assert.equal(c.frame(80), null);
});

test('raises again with headroom, after the hold, one step at a time', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  while (c.ratio > 1) c.frame(50); // stop right at the last lowering
  // Fast frames: no raise until HOLD_MS of sampled time has passed since the last lowering.
  let t = 0, first = null;
  while (first === null && t < HOLD_MS * 3) { first = c.frame(10); t += 10; } // 10 ms: a 90 or 120 Hz screen
  assert.equal(first, 1.25);
  assert.ok(t >= HOLD_MS - WINDOW * 10, `raised after ${t} ms`);
  assert.deepEqual(feed(c, 10, 2000), [1.5, 1.75, 2]);
  assert.equal(c.ratio, 2);
});

test('raises only when the next step predicts about 60 fps; between the thresholds it holds', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  feed(c, 50, 40); // 2 -> 1.75
  feed(c, 50, 40); // -> 1.5
  assert.equal(c.ratio, 1.5);
  // A 60 Hz phone at 60 fps (16.7 ms) predicts 16.7 * (1.75 / 1.5)^2 = 22.7 ms at 1.75: it is
  // never pushed towards 30 fps for sharpness.
  assert.deepEqual(feed(c, 1000 / 60, 5000), []);
  assert.deepEqual(feed(c, 25, 5000), []); // 40 fps: no miss, no headroom, hold
  assert.equal(c.ratio, 1.5);
  // 12 ms (a faster screen) predicts 16.3 ms: raise.
  assert.deepEqual(feed(c, 12, WINDOW), [1.75]);
});

test('a raise undone quickly doubles the hold (no flapping)', () => {
  const c = createResolutionController({ devicePixelRatio: 3, cap: 2 });
  feed(c, 50, 40);
  assert.equal(c.ratio, 1.75);
  const timeToRaise = () => { let t = 0; while (c.frame(10) === null) { t += 10; if (t > 1e6) throw new Error('never raised'); } return t; };
  const first = timeToRaise();
  assert.equal(c.ratio, 2);
  feed(c, 50, SETTLE + WINDOW); // the raise was too much: back down within FLAP_MS
  assert.equal(c.ratio, 1.75);
  const second = timeToRaise();
  assert.ok(second > first * 1.6, `hold grew: ${first} -> ${second}`);
  // A raise that survives FLAP_MS resets the hold.
  feed(c, 30, Math.ceil(FLAP_MS / 30) + 10);
  assert.equal(c.ratio, 2);
  feed(c, LOWER_MS + 10, SETTLE + WINDOW);
  assert.equal(c.ratio, 1.75);
  const third = timeToRaise();
  assert.ok(third < second, `hold reset: ${second} -> ${third}`);
});

test('a screen at DPR 1 or a cap of 1 has nothing to adapt', () => {
  for (const opts of [{ devicePixelRatio: 1, cap: 2 }, { devicePixelRatio: 3, cap: 1 }]) {
    const c = createResolutionController(opts);
    assert.deepEqual(feed(c, 80, 500), []);
    assert.deepEqual(feed(c, 8, 50000), []);
    assert.equal(c.ratio, 1);
  }
});
