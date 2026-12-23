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

test('box mode: a drag draws a rectangle, no pan or tap; ending box mode mid-drag finishes it', () => {
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom: () => {}, onTap: () => log.push('tap'), onHover: () => {},
    onBox: (r, done) => log.push([r && { ...r }, done]) });
  g.setBoxHeld(true);
  g.pointerDown(2, 10, 10, 0);
  g.pointerMove(2, 60, 40, 20);
  g.pointerUp(2, 80, 50, 40);
  assert.ok(!log.includes('pan') && !log.includes('tap'));
  assert.deepEqual(log.at(-1), [{ id: 2, x0: 10, y0: 10, x1: 80, y1: 50 }, true]);
  log.length = 0;
  g.pointerDown(3, 5, 5, 100);
  g.pointerMove(3, 9, 9, 110);
  g.setBoxHeld(false);
  assert.equal(log.at(-1)[1], true);
  g.pointerUp(3, 20, 20, 120);
  assert.equal(log.filter((e) => e[1] === true).length, 1, 'finished once');
  log.length = 0;
  g.pointerDown(4, 1, 1, 200); // not held: a plain tap again
  g.pointerUp(4, 1, 1, 220);
  assert.deepEqual(log, ['tap']);
  g.pointerDown(5, 3, 3, 300, true); // shift
  g.pointerUp(5, 30, 30, 320);
  assert.equal(log.at(-1)[1], true);
});

test('box starting while a pan finger is down leaves no stuck pointer or phantom pinch', () => {
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom: () => log.push('zoom'), onTap: () => log.push('tap'), onHover: () => {}, onBox: () => {} });
  g.pointerDown(1, 100, 100, 0);
  g.setBoxHeld(true);
  g.pointerDown(2, 10, 10, 10);
  g.pointerUp(1, 100, 100, 20);
  g.pointerUp(2, 50, 50, 30);
  g.setBoxHeld(false);
  g.pointerDown(3, 200, 200, 100);
  g.pointerMove(3, 230, 200, 110);
  g.pointerUp(3, 230, 200, 120);
  assert.ok(log.includes('pan') && !log.includes('zoom'), 'a single finger pans, no pinch');
  log.length = 0;
  g.pointerDown(4, 5, 5, 200);
  g.pointerUp(4, 5, 5, 220);
  assert.deepEqual(log, ['tap'], 'multi is not stuck');
});

test('onTap runs synchronously inside pointerUp (iOS grants audio only inside the gesture; #148)', () => {
  let inside = false, seen = false;
  const g = createGestures({ onPan() {}, onZoom() {}, onHover() {}, onTap: () => { seen = inside; } });
  g.pointerDown(1, 10, 10, 0);
  inside = true;
  g.pointerUp(1, 10, 10, 50);
  inside = false;
  assert.equal(seen, true);
});

test('a claimed pointer (the placing outline) never pans, taps or pinches, and keeps the claim to its end', () => {
  const log = [];
  let claimNext = true;
  const g = createGestures({
    onPan: (dx, dy) => log.push(['pan', dx, dy]), onZoom: () => log.push(['zoom']), onTap: () => log.push(['tap']), onHover: () => {},
    claim: (x, y, type) => { log.push(['claim', x, y, type]); return claimNext; },
    onClaim: (phase, x, y) => log.push([phase, x, y]),
  });
  g.pointerDown(1, 5, 380, 0, false, 'touch'); // at the very edge of the screen
  assert.deepEqual(log.shift(), ['claim', 5, 380, 'touch']);
  claimNext = false; // a later test would fail: the claim is decided once, at the down
  g.pointerMove(1, 600, 20, 30);
  g.pointerMove(1, 851, 392, 60);
  g.pointerDown(2, 300, 300, 70); // another finger: ignored while the outline is held
  g.pointerMove(2, 320, 300, 80);
  g.pointerUp(2, 320, 300, 90);
  g.pointerUp(1, 851, 392, 100);
  assert.deepEqual(log, [['move', 600, 20], ['move', 851, 392], ['end', 851, 392]]);
  g.pointerDown(3, 10, 10, 200);
  g.pointerUp(3, 10, 10, 220);
  assert.equal(log.at(-1)[0], 'tap', 'unclaimed again: a tap');
});

test('a second finger is never claimed: a pinch while planning stays a pinch, wherever it lands', () => {
  const log = [];
  const g = createGestures({
    onPan: () => {}, onZoom: (k) => log.push(['zoom', k > 1]), onTap: () => log.push(['tap']), onHover: () => {},
    claim: (x) => { log.push(['claim', x]); return x > 200; }, onClaim: (phase) => log.push([phase]),
  });
  g.pointerDown(1, 100, 100, 0, false, 'touch');
  g.pointerDown(2, 300, 100, 20, false, 'touch'); // on the line
  g.pointerMove(2, 340, 100, 40);
  g.pointerUp(2, 340, 100, 60);
  g.pointerUp(1, 100, 100, 70);
  assert.deepEqual(log, [['claim', 100], ['zoom', true]]);
  g.pointerDown(3, 300, 100, 200, false, 'touch');
  assert.deepEqual(log.at(-1), ['claim', 300], 'alone again: asked');
  g.pointerUp(3, 300, 100, 220);
  assert.deepEqual(log.at(-1), ['end']);
});

test("a claim that yields (a Condor's route): a second finger takes it back and the two pinch", () => {
  const log = [];
  const g = createGestures({
    onPan: () => {}, onZoom: (k) => log.push(['zoom', k > 1]), onTap: () => log.push(['tap']), onHover: () => {},
    claim: () => { log.push(['claim']); return 'yield'; }, onClaim: (phase) => log.push([phase]),
  });
  g.pointerDown(1, 100, 100, 0, false, 'touch');
  g.pointerMove(1, 120, 100, 20);
  g.pointerDown(2, 300, 100, 40, false, 'touch');
  g.pointerMove(2, 340, 100, 60);
  g.pointerUp(2, 340, 100, 80);
  g.pointerUp(1, 120, 100, 90);
  assert.deepEqual(log, [['claim'], ['move'], ['cancel'], ['zoom', true]]);
});
