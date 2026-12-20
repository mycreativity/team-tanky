// The side of the camera island (#324).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { islandSide, followIsland } from '../src/ui/island.js';

test('an iPhone: the rotation tells the side, the edges are the same', () => {
  assert.equal(islandSide({ left: 59, right: 59, angle: 90 }), 'left');
  assert.equal(islandSide({ left: 59, right: 59, angle: -90 }), 'right');
  assert.equal(islandSide({ left: 47, right: 47, angle: 270 }), 'right');
  assert.equal(islandSide({ left: 59, right: 59, angle: 0 }), null);
});
test('an edge on one side only is the side', () => {
  assert.equal(islandSide({ left: 32, right: 0, angle: 270 }), 'left');
  assert.equal(islandSide({ left: 0, right: 32, angle: 90 }), 'right');
});
test('no island: no side, however it is turned', () => {
  for (const angle of [0, 90, -90, 270, undefined]) assert.equal(islandSide({ left: 0, right: 0, angle }), null);
});

function page(search, edge) {
  const on = {};
  const html = { dataset: {} };
  const win = { orientation: 90, location: { search }, screen: {}, getComputedStyle: () => ({ paddingLeft: edge, paddingRight: edge }),
    addEventListener: (type, fn) => { on[type] = fn; }, document: { documentElement: html, body: { append() {} }, createElement: () => ({ style: {} }) } };
  return { win, on, html };
}
test('half a turn moves it to the other side', () => {
  const { win, on, html } = page('', '59px');
  followIsland(win);
  assert.equal(html.dataset.island, 'left');
  win.orientation = -90; on.orientationchange();
  assert.equal(html.dataset.island, 'right');
});
test('&island= fixes it; a page without an island has none', () => {
  const fixed = page('?island=right', '0px'); followIsland(fixed.win);
  assert.equal(fixed.html.dataset.island, 'right');
  const none = page('', '0px'); followIsland(none.win);
  assert.equal('island' in none.html.dataset, false);
});
