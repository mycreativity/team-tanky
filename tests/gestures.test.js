import test from 'node:test';
import assert from 'node:assert/strict';
import { createGestures } from '../src/input/gestures.js';

function rec() {
  const log = [];
  return {
    log,
    g: createGestures({
      onPan: (dx, dy) => log.push(['pan', dx, dy]),
      onZoom: (f) => log.push(['zoom', f]),
      onTap: (x, y) => log.push(['tap', x, y]),
      onHover: () => {},
    }),
  };
}

test('a short touch without movement is a tap', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerUp(1, 102, 101, 120);
  assert.deepEqual(log, [['tap', 102, 101]]);
});

test('dragging pans and is never a tap', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerMove(1, 140, 100, 50);
  g.pointerUp(1, 140, 100, 90);
  assert.ok(log.some((e) => e[0] === 'pan'));
  assert.ok(!log.some((e) => e[0] === 'tap'));
});

test('a long press is not a tap', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerUp(1, 100, 100, 800);
  assert.deepEqual(log, []);
});

test('a pinch zooms and gives no tap afterwards', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 200, 100, 10);
  g.pointerMove(2, 300, 100, 50);
  g.pointerUp(2, 300, 100, 60);
  g.pointerUp(1, 100, 100, 70);
  const z = log.filter((e) => e[0] === 'zoom');
  assert.ok(z.length > 0 && z.every((e) => e[1] > 1));
  assert.ok(!log.some((e) => e[0] === 'tap'));
});

test('a cancelled touch leaves no state behind', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerCancel(1);
  g.pointerDown(2, 50, 50, 1000);
  g.pointerUp(2, 50, 50, 1100);
  assert.deepEqual(log, [['tap', 50, 50]]);
});

// Extra cases beyond the plan, guarding the rules in the header of gestures.js.

test('the wheel zooms in when scrolled up and out when scrolled down', () => {
  const log = [];
  const g = createGestures({ onPan() {}, onZoom: (f, x, y) => log.push([f, x, y]), onTap() {}, onHover() {} });
  g.wheel(-100, 10, 20);
  g.wheel(100, 10, 20);
  assert.equal(log.length, 2);
  assert.ok(log[0][0] > 1 && log[1][0] < 1);
  assert.deepEqual(log[0].slice(1), [10, 20]);
});

test('lifting one finger of a pinch does not make the other one jump', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 200, 100, 10);
  g.pointerMove(2, 260, 100, 40);
  g.pointerUp(2, 260, 100, 50);
  log.length = 0;
  g.pointerMove(1, 105, 100, 60);
  assert.deepEqual(log, [['pan', 5, 0]]);
});

test('moving a mouse without a button down is a hover, not a pan', () => {
  const hovers = [];
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom() {}, onTap() {}, onHover: (x, y) => hovers.push([x, y]) });
  g.pointerMove(1, 30, 40, 0);
  assert.deepEqual(hovers, [[30, 40]]);
  assert.deepEqual(log, []);
});
