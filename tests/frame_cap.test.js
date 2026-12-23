// The frame cap on high-refresh screens (src/render/frame_cap.js, #117).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFrameCap, divisorFor, shouldDraw, parseFramesParam, MIN_SAMPLES, WINDOW } from '../src/render/frame_cap.js';

test('divisorFor: 60 Hz and slower unchanged, 120 Hz halved, never under 58 fps', () => {
  for (const hz of [0, NaN, -5, Infinity, 24, 30, 48, 50, 59.94, 60, 61, 75, 90, 100, 110]) assert.equal(divisorFor(hz), 1, `${hz} Hz`);
  assert.equal(divisorFor(116), 2, 'a 120 Hz screen measured a little slow');
  assert.equal(divisorFor(120), 2);
  assert.equal(divisorFor(124), 2);
  assert.equal(divisorFor(144), 2, '72 fps');
  assert.equal(divisorFor(165), 2, '82.5 fps; 3 would be 55');
  assert.equal(divisorFor(180), 3);
  assert.equal(divisorFor(240), 4);
  for (let hz = 1; hz <= 300; hz += 0.5) {
    const d = divisorFor(hz);
    assert.ok(Number.isInteger(d) && d >= 1);
    if (d > 1) assert.ok(hz / d >= 58, `${hz} Hz / ${d}`);
    assert.ok(hz / (d + 1) < 58, `${hz} Hz: ${d} is the largest`);
  }
});

test('shouldDraw: every callback at divisor 1, every second at 2, a late frame draws at once', () => {
  const iv = 1000 / 120;
  assert.equal(shouldDraw(100, 0, 2, iv), true, 'no frame drawn before');
  assert.equal(shouldDraw(100 + iv, 100, 1, iv), true);
  assert.equal(shouldDraw(100 + iv, 100, 2, iv), false);
  assert.equal(shouldDraw(100 + 2 * iv, 100, 2, iv), true);
  assert.equal(shouldDraw(100 + 3 * iv, 100, 2, iv), true, 'a missed refresh is not followed by a skip');
  assert.equal(shouldDraw(100 + 2 * iv - 1.5, 100, 2, iv), true, 'jitter of a millisecond and a half still draws');
  assert.equal(shouldDraw(100 + iv + 1.5, 100, 2, iv), false, 'nor does it draw early');
});

/** Callback timestamps of a `hz` screen with `jitter` ms of noise, run through the cap as main.js does; the drawn times. */
function simulate(hz, seconds, { jitter = 0.6, cost = () => 0, force = null, seed = 1 } = {}) {
  const cap = createFrameCap({ force });
  const iv = 1000 / hz;
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; };
  let vsync = 0, prev = 0, lastDraw = 0;
  const drawn = [];
  while (vsync * iv < seconds * 1000) {
    const now = vsync * iv + rnd() * 2 * jitter;
    if (prev) cap.interval(now - prev);
    prev = now;
    if (cap.draw(now, lastDraw)) {
      drawn.push(now); lastDraw = now;
      vsync += Math.max(1, Math.ceil(cost(drawn.length) / iv)); // a frame longer than a refresh misses the next callbacks
    } else vsync += 1;
  }
  return { cap, drawn };
}
const rate = (drawn, from = 1) => { const d = drawn.filter((t) => t >= from * 1000); return (d.length - 1) / ((d.at(-1) - d[0]) / 1000); };

test('a 120 Hz screen with jitter draws at 60 fps after the first samples; 60 Hz unchanged', () => {
  const a = simulate(120, 4);
  assert.equal(a.cap.divisor, 2);
  assert.ok(Math.abs(a.cap.hz - 120) < 3, `measured ${a.cap.hz} Hz`);
  assert.ok(Math.abs(rate(a.drawn) - 60) < 1, `drawn ${rate(a.drawn)} fps`);
  const gaps = a.drawn.slice(MIN_SAMPLES + 10).map((t, i, d) => (i ? t - d[i - 1] : null)).filter((g) => g !== null);
  assert.ok(gaps.every((g) => g > 14 && g < 19), 'even pacing: every drawn frame two refreshes after the last');
  const b = simulate(60, 4);
  assert.equal(b.cap.divisor, 1);
  assert.ok(Math.abs(rate(b.drawn) - 60) < 1);
  const c = simulate(90, 4);
  assert.equal(c.cap.divisor, 1, '90 Hz is not capped to 45');
  assert.ok(Math.abs(rate(c.drawn) - 90) < 1.5);
  const d = simulate(144, 4);
  assert.equal(d.cap.divisor, 2);
  assert.ok(Math.abs(rate(d.drawn) - 72) < 1.5);
});

test('no cap until enough samples; a slow GPU is not read as a slow screen', () => {
  const cap = createFrameCap();
  for (let i = 0; i < MIN_SAMPLES - 1; i++) cap.interval(1000 / 120);
  assert.equal(cap.divisor, 1, 'unsure: no cap');
  // On 120 Hz, frames that take 1 to 3 refreshes (a heavy scene): the fast cluster is still 8.3 ms.
  const heavy = simulate(120, 4, { cost: (n) => (n % 3 === 0 ? 20 : 5) });
  assert.equal(heavy.cap.divisor, 2);
  // A GPU that never makes a refresh (every frame 2.5 refreshes long): ~48 fps, nothing to cap.
  const slow = simulate(120, 4, { cost: () => 20 });
  assert.equal(slow.cap.divisor, 1);
  assert.ok(rate(slow.drawn) > 38, 'drawn as fast as it can');
});

test("the screen's own rate stays what it was while the GPU cannot keep up (#384: a battle's record is sent in the middle of the HQ's explosion)", () => {
  for (const [hz, slowMs] of [[60, 26.5], [120, 26.5], [90, 30]]) { // 26.5 ms: the blast on the iPhone of the first record, which then said "38 Hz"
    const { cap } = simulate(hz, 180);
    for (let i = 0; i < 2 * WINDOW; i++) cap.interval(slowMs);
    assert.ok(Math.abs(cap.hz - 1000 / slowMs) < 1, 'the estimate itself follows what is drawn');
    assert.ok(Math.abs(cap.screenHz - hz) < 3, `${hz} Hz read as ${cap.screenHz}`);
  }
  assert.equal(createFrameCap().screenHz, 0, 'not measured yet');
});

test('gaps of a hidden tab or two callbacks in one task are ignored', () => {
  const cap = createFrameCap();
  for (let i = 0; i < 40; i++) { cap.interval(1000 / 120); cap.interval(5000); cap.interval(0.1); }
  assert.ok(Math.abs(cap.hz - 120) < 1e-6);
  assert.equal(cap.divisor, 2);
});

test('?frames=: full draws every frame, a number forces the divisor, anything else measures', () => {
  assert.equal(parseFramesParam('full'), 1);
  assert.equal(parseFramesParam('2'), 2);
  assert.equal(parseFramesParam('1'), 1);
  for (const v of [null, '', 'cap', '0', '9', '1.5', '-2', 'x']) assert.equal(parseFramesParam(v), null, String(v));
  const forced = simulate(60, 3, { force: 2 });
  assert.equal(forced.cap.divisor, 2);
  assert.ok(Math.abs(rate(forced.drawn) - 30) < 1, 'a forced 2 on 60 Hz draws 30 fps');
  const full = simulate(120, 3, { force: 1 });
  assert.equal(full.cap.divisor, 1);
  assert.ok(Math.abs(rate(full.drawn) - 120) < 2);
});
