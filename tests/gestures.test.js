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
      onBox: (r, done) => log.push(['box', r && { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 }, done]),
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

test('two fingers draw a live box between them, never zoom, and release finishes it once', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 200, 150, 10);
  g.pointerMove(2, 300, 200, 50);
  g.pointerMove(1, 90, 80, 60);
  g.pointerUp(2, 310, 210, 70);
  g.pointerUp(1, 90, 80, 80);
  assert.ok(!log.some((e) => e[0] === 'zoom' || e[0] === 'pan' || e[0] === 'tap'), JSON.stringify(log));
  const boxes = log.filter((e) => e[0] === 'box');
  assert.deepEqual(boxes[0], ['box', { x0: 100, y0: 100, x1: 300, y1: 200 }, false]);
  assert.deepEqual(boxes[1], ['box', { x0: 90, y0: 80, x1: 300, y1: 200 }, false]);
  assert.deepEqual(boxes.at(-1), ['box', { x0: 90, y0: 80, x1: 310, y1: 210 }, true]);
  assert.equal(boxes.filter((e) => e[2]).length, 1, 'finished once');
});

test('a two-finger tap gives no box and no tap', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 400, 300, 10);
  g.pointerMove(2, 403, 302, 30); // inside the slop
  g.pointerUp(1, 100, 100, 60);
  g.pointerUp(2, 403, 302, 70);
  assert.deepEqual(log, []);
});

test('a late second finger after a pan: the pan stops, the box starts from where both are then', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerMove(1, 160, 100, 100);
  assert.ok(log.some((e) => e[0] === 'pan'));
  log.length = 0;
  g.pointerDown(2, 300, 250, 900);
  g.pointerMove(1, 165, 100, 910); // within the slop of where it was when the second came: not armed, no pan
  assert.deepEqual(log, []);
  g.pointerMove(2, 340, 280, 920);
  assert.deepEqual(log, [['box', { x0: 165, y0: 100, x1: 340, y1: 280 }, false]]);
  g.pointerUp(1, 165, 100, 1000);
  assert.deepEqual(log.at(-1), ['box', { x0: 165, y0: 100, x1: 340, y1: 280 }, true]);
});

test('one finger lifting first finishes the box; the other finger then neither pans nor taps', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 120, 120, 5);
  g.pointerMove(2, 220, 220, 20);
  g.pointerUp(1, 100, 100, 30);
  log.length = 0;
  g.pointerMove(2, 300, 260, 40);
  g.pointerUp(2, 300, 260, 50);
  assert.deepEqual(log, []);
  g.pointerDown(3, 50, 50, 1000); // all up: a plain tap again
  g.pointerUp(3, 50, 50, 1050);
  assert.deepEqual(log, [['tap', 50, 50]]);
});

test('a third finger or a cancel drops the box (null), and nothing follows until all are up', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 120, 120, 5);
  g.pointerMove(2, 220, 220, 20);
  g.pointerDown(3, 400, 300, 30);
  assert.deepEqual(log.at(-1), ['box', null, true]);
  log.length = 0;
  g.pointerMove(1, 10, 10, 40);
  g.pointerMove(3, 450, 300, 40);
  g.pointerUp(3, 450, 300, 50);
  g.pointerUp(2, 220, 220, 50);
  g.pointerUp(1, 10, 10, 60);
  assert.deepEqual(log, [], 'no box, pan or tap from a palm');
  g.pointerDown(4, 100, 100, 100);
  g.pointerDown(5, 120, 120, 105);
  g.pointerMove(5, 220, 220, 120);
  log.length = 0;
  g.pointerCancel(4);
  assert.deepEqual(log, [['box', null, true]]);
  g.pointerUp(5, 220, 220, 130);
  assert.equal(log.length, 1);
  g.pointerDown(6, 5, 5, 200);
  g.pointerUp(6, 5, 5, 220);
  assert.deepEqual(log.at(-1), ['tap', 5, 5]);
});

test('a cancel before the box started gives nothing', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 300, 300, 5);
  g.pointerCancel(1);
  g.pointerCancel(2);
  assert.deepEqual(log, []);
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

test('moving a mouse without a button down is a hover, not a pan', () => {
  const hovers = [];
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom() {}, onTap() {}, onHover: (x, y) => hovers.push([x, y]) });
  g.pointerMove(1, 30, 40, 0);
  assert.deepEqual(hovers, [[30, 40]]);
  assert.deepEqual(log, []);
});

test('shift and a mouse drag draw a rectangle, no pan or tap; a plain click is a tap again', () => {
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom: () => {}, onTap: () => log.push('tap'), onHover: () => {},
    onBox: (r, done) => log.push([r && { ...r }, done]) });
  g.pointerDown(2, 10, 10, 0, true);
  g.pointerMove(2, 60, 40, 20);
  g.pointerUp(2, 80, 50, 40);
  assert.ok(!log.includes('pan') && !log.includes('tap'));
  assert.deepEqual(log.at(-1), [{ id: 2, x0: 10, y0: 10, x1: 80, y1: 50 }, true]);
  log.length = 0;
  g.pointerDown(3, 5, 5, 100, true);
  g.pointerCancel(3);
  assert.deepEqual(log.at(-1), [null, true]);
  log.length = 0;
  g.pointerDown(4, 1, 1, 200);
  g.pointerUp(4, 1, 1, 220);
  assert.deepEqual(log, ['tap']);
});

test('two fingers over the map: lifting a finger selects the own tanks in the box, a two-finger tap selects nothing', async () => {
  const { createSelection } = await import('../src/input/selection.js');
  const units = [
    { id: 1, side: 0, kind: 'light', hp: 50, x: 150, y: 150 },
    { id: 2, side: 0, kind: 'heavy', hp: 50, x: 250, y: 200 },
    { id: 3, side: 1, kind: 'light', hp: 50, x: 200, y: 180 }, // an enemy inside: never selected
    { id: 4, side: 0, kind: 'light', hp: 50, x: 500, y: 300 }, // own, outside
  ];
  const sel = createSelection();
  const g = createGestures({ onPan() {}, onZoom() {}, onTap() {}, onHover() {},
    onBox: (r, done) => { if (done && r) sel.box({ ...r, units, side: 0, screenOf: (u) => ({ x: u.x, y: u.y }) }); } });
  g.pointerDown(1, 120, 120, 0);
  g.pointerDown(2, 200, 200, 5);
  g.pointerMove(2, 280, 230, 20);
  assert.deepEqual(sel.ids(), [], 'nothing while the fingers move');
  g.pointerUp(1, 120, 120, 40);
  assert.deepEqual(sel.ids(), [1, 2]);
  g.pointerUp(2, 280, 230, 50);
  g.pointerDown(3, 100, 100, 1000);
  g.pointerDown(4, 600, 400, 1005);
  g.pointerUp(3, 100, 100, 1050);
  g.pointerUp(4, 600, 400, 1060);
  assert.deepEqual(sel.ids(), [1, 2], 'a two-finger tap leaves the selection');
});

test('reset after a missed pointerup: no ghost pointer, a box being dragged is dropped, the next touch is fresh', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0); // its pointerup never comes (a native sheet took it)
  g.reset();
  g.pointerDown(2, 300, 300, 1000);
  g.pointerUp(2, 300, 300, 1050);
  assert.deepEqual(log, [['tap', 300, 300]], 'a tap, not a box with the ghost');
  log.length = 0;
  g.pointerDown(3, 100, 100, 2000);
  g.pointerDown(4, 120, 120, 2005);
  g.pointerMove(4, 220, 220, 2020);
  g.reset(); // the window lost focus mid-box
  assert.deepEqual(log.at(-1), ['box', null, true]);
  log.length = 0;
  g.pointerMove(3, 10, 10, 2030);
  g.pointerUp(4, 220, 220, 2040);
  assert.deepEqual(log, [], 'the old pointers are gone');
  g.pointerDown(5, 1, 1, 0, true); // a shift box too
  g.reset();
  assert.deepEqual(log.at(-1), ['box', null, true]);
  g.reset();
  assert.equal(log.filter((e) => e[2] === true).length, 1, 'nothing to drop twice');
});

test('a new finger beside the one left over from a box starts a new box', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 120, 120, 5);
  g.pointerMove(2, 220, 220, 20);
  g.pointerUp(2, 220, 220, 30); // finished; finger 1 still down
  log.length = 0;
  g.pointerDown(3, 400, 300, 100);
  g.pointerMove(3, 450, 330, 120);
  assert.deepEqual(log, [['box', { x0: 100, y0: 100, x1: 450, y1: 330 }, false]]);
  g.pointerUp(1, 100, 100, 130);
  assert.deepEqual(log.at(-1), ['box', { x0: 100, y0: 100, x1: 450, y1: 330 }, true]);
  g.pointerUp(3, 450, 330, 140);
  assert.ok(!log.some((e) => e[0] === 'tap' || e[0] === 'pan'));
});

test('a mouse hover while two fingers are down is a hover and leaves the box alone', () => {
  const hovers = [];
  const log = [];
  const g = createGestures({ onPan: () => log.push('pan'), onZoom() {}, onTap() {}, onHover: (x, y) => hovers.push([x, y]), onBox: (r, done) => log.push([r && { ...r }, done]) });
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 120, 120, 5);
  g.pointerMove(9, 500, 50, 10); // not down
  assert.deepEqual(hovers, [[500, 50]]);
  g.pointerMove(2, 220, 220, 20);
  g.pointerUp(1, 100, 100, 30);
  assert.deepEqual(log.at(-1), [{ x0: 100, y0: 100, x1: 220, y1: 220 }, true]);
});

test('a third finger before the box armed, then lifts: nothing at all', () => {
  const { log, g } = rec();
  g.pointerDown(1, 100, 100, 0);
  g.pointerDown(2, 200, 200, 5);
  g.pointerDown(3, 300, 300, 10);
  g.pointerMove(1, 150, 100, 20);
  g.pointerUp(3, 300, 300, 30);
  g.pointerMove(2, 260, 260, 40);
  g.pointerUp(2, 260, 260, 50);
  g.pointerUp(1, 150, 100, 60);
  assert.deepEqual(log, []);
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
