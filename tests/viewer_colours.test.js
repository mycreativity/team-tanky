// You are always blue, your opponent always white (#481): the parts that are DOM, made before the page knows its seat. The rest: tests/sides.test.js (whose
// colour), tank_view (flags, stripes, emblems), drone_view, contact_marks, small_map and unit_symbols.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { OPPONENT, OWN, setViewer } from '../src/ui/sides.js';

/** An element that takes whatever the page's code does to it and keeps its custom properties; every query gives one of its own. */
function element() {
  const css = {}, found = new Map();
  const el = {
    css, dataset: {}, childNodes: [], textContent: '', className: '',
    style: { setProperty(k, v) { css[k] = v; } }, classList: { toggle() {}, add() {}, remove() {}, contains: () => false },
    append() {}, appendChild(c) { return c; }, setAttribute() {}, removeAttribute() {}, toggleAttribute() {}, addEventListener() {}, replaceChildren() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 844, bottom: 390 }),
    querySelector(s) { if (!found.has(s)) found.set(s, element()); return found.get(s); }, querySelectorAll: () => [],
  };
  return el;
}
Object.assign(globalThis, { document: { body: element(), documentElement: element(), createElement: element, createTextNode: element, querySelector: () => null }, addEventListener() {} });
const { createMatchHud } = await import('../src/ui/match_hud.js'), { createEdgeMarkers } = await import('../src/ui/edge_markers.js');
const BLUE = { '--you': OWN.mark, '--enemy': OPPONENT.mark };
const marker = { wx: 1, wz: 1, x: 10, y: 10, kind: 'selected', count: 1 };

test('the bar, the lines, the end card and the edge markers: you blue on both sides of the map, also when the seat comes late and after a rematch', () => {
  const hud = createMatchHud(), edge = createEdgeMarkers({ onTap() {} });
  const shown = (side) => { hud.update({ time: 5, side }); edge.update([marker], 1, side); return [hud.element.css, hud.momentsElement.css, hud.endElement.css, edge.element.css].map((c) => ({ ...c })); };
  const all = (c) => [c, c, c, c];
  try {
    for (const side of [1, 0, 1]) { setViewer(side); assert.deepEqual(shown(side), all(BLUE), `playing side ${side}`); }
    hud.update({ time: 0, side: null }); // the lobby puts the bar away (play_overlay.js): not white for a moment when it comes back
    assert.deepEqual({ ...hud.element.css }, BLUE);
    setViewer(null); // the sandbox, which orders either side
    assert.deepEqual(shown(0), all(BLUE));
    assert.deepEqual(shown(1), all({ '--you': OPPONENT.mark, '--enemy': OWN.mark }));
  } finally { setViewer(null); }
});

test('the online page says whose screen it is: at the welcome when no battle is on screen, else with the new battle; the sandbox never does', () => {
  const src = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8'), online = src('net/online_game.js');
  const body = (name) => { const i = online.indexOf(`    ${name}(msg) {`); assert.ok(i > 0, name); return online.slice(i, online.indexOf('\n    },', i)); };
  const welcome = body('onWelcome'), full = body('onFull');
  assert.match(welcome, /if \(!view\.hasMatch\) setViewer\(side\);/);
  assert.ok(welcome.indexOf('view.clear()') < welcome.indexOf('setViewer'), 'after a battle that is gone was cleared');
  assert.ok(full.indexOf('view.applyFull') < full.indexOf('setViewer(side)'), 'with the new battle, before it is drawn');
  assert.doesNotMatch(src('main.js'), /setViewer/);
});
