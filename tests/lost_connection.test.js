// J08j (#280): the connection lost in the battle. The view is pure; the dialog needs a DOM, so the timing is tested with a fake one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lostView, clock, LOST_TEXT, SHOW_AFTER_MS, LIMIT_MS, createLostConnection } from '../src/ui/lost_connection.js';

test('a short loss shows nothing; then the seconds left count down from 60; after 60 s it is over', () => {
  assert.deepEqual(lostView(null), { visible: false, left: 0, over: false });
  assert.equal(lostView(SHOW_AFTER_MS - 1).visible, false);
  assert.deepEqual(lostView(SHOW_AFTER_MS), { visible: true, left: 57, over: false });
  assert.equal(lostView(12000).left, 48, 'as in the picture: 0:48 left');
  assert.deepEqual(lostView(LIMIT_MS - 1), { visible: true, left: 1, over: false });
  assert.deepEqual(lostView(LIMIT_MS), { visible: true, left: 0, over: true });
  assert.equal(clock(48), '0:48');
  assert.equal(clock(60), '1:00');
  assert.equal(clock(5), '0:05');
  assert.equal(LOST_TEXT.back('0:48'), 'Getting you back in, 0:48 left. Your units keep fighting.');
});

// A DOM of the smallest kind: what the dialog needs, nothing more.
function fakeDom() {
  const nodes = [];
  const make = () => {
    const n = { children: [], classList: { add() {} }, hidden: false, textContent: '', dataset: {}, className: '', id: '', style: {},
      append(...c) { this.children.push(...c); }, remove() { n.removed = true; }, setAttribute() {}, addEventListener() {}, focus() {}, removeEventListener() {} };
    nodes.push(n);
    return n;
  };
  globalThis.document = { createElement: make, body: make(), addEventListener() {}, removeEventListener() {} };
  return nodes;
}

test('the question appears after 3 s, goes away when the connection returns, and sends the player to the hangar after 60 s, once', () => {
  fakeDom();
  let t = 0, tick = null, hangar = 0;
  const c = createLostConnection({ toHangar: () => hangar++, hangar: true, now: () => t, every: (fn) => { tick = fn; return 1; }, stop: () => { tick = null; } });
  c.set(false);
  t = 2000; tick(); assert.equal(c.visible, false);
  t = 3000; tick(); assert.equal(c.visible, true);
  c.set(true);
  assert.equal(c.visible, false, 'back by itself, no tap');
  assert.equal(tick, null);
  t = 10000; c.set(false);
  t = 10000 + 59000; tick(); assert.equal(hangar, 0);
  t = 10000 + 60000; tick(); assert.equal(hangar, 1);
  assert.equal(c.visible, false);
  assert.equal(tick, null, 'the clock stops');
});

import { backAction } from '../src/ui/battle_back.js';
test('#280: back or Escape in a battle opens the question, again closes it; not in a battle, nothing; a sheet open blocks Escape only', () => {
  assert.equal(backAction({ running: true, asking: false }), 'ask');
  assert.equal(backAction({ running: true, asking: true }), 'stay');
  assert.equal(backAction({ running: false, asking: false }), null);
  assert.equal(backAction({ running: true, asking: false, blocked: true }), null);
  assert.equal(backAction({ running: true, asking: false, modal: true }), null, 'the lost-connection question: never the leave question over it');
  assert.equal(backAction({ running: true, asking: true, modal: true }), null);
});
