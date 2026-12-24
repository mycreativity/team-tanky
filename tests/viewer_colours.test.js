// You are always blue, your opponent always white (#481): the parts that are DOM, made before the page knows its seat. The rest: tests/sides.test.js (whose
// colour), tank_view (flags, stripes, emblems), drone_view, contact_marks, small_map and unit_symbols.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { register } from 'node:module';
import { RULES } from '../src/sim/rules.js';
import { fixtureLevel } from '../tools/level_fixture.js';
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
Object.assign(globalThis, { document: { body: element(), documentElement: element(), createElement: element, createElementNS: element, createTextNode: element, querySelector: () => null }, addEventListener() {} });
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

test('a change of lead is a line of the family, with a dot in the colour of whoever takes it, and goes after 2.5 s (#498)', () => {
  const made = [], make = document.createElement;
  document.createElement = () => { const el = element(); made.push(el); return el; };
  try {
    const hud = createMatchHud(), line = made.find((el) => el.className === 'msg msg-is-line'), words = () => made.find((el) => el.className === 'msg-text').textContent;
    const on = new Set(); line.classList.add = (c) => on.add(c); line.classList.remove = (c) => on.delete(c);
    const start = RULES.matchTime - RULES.finalPhase.seconds + 20, at = (time, more) => hud.update({ time, side: 0, players: [{ name: 'Marten', avatar: 1 }, { name: 'Kestrel_77', avatar: 2 }], ...more });
    at(start); at(start + 0.1, { lead: 0, score: [30, 20] });
    assert.deepEqual([line.dataset.tone, words(), on.has('on')], ['you', 'You take the lead', true]);
    at(start + 2.7, { score: [30, 20] });
    assert.equal(on.has('on'), false);
    at(start + 8, { lead: 1, score: [30, 40] });
    assert.deepEqual([line.dataset.tone, words(), on.has('on')], ['enemy', 'Kestrel_77 takes the lead', true]);
    at(start + 11, { score: [30, 40] });
  } finally { document.createElement = make; }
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

test('the edge markers of a page that starts on either side: you blue, the opponent white (a marker keeps its colours, so each side has a new one)', () => {
  const first = (side) => { const edge = createEdgeMarkers({ onTap() {} }); edge.update([marker], 1, side); return { ...edge.element.css }; };
  try {
    for (const side of [0, 1]) { setViewer(side); assert.deepEqual(first(side), BLUE, `playing side ${side}`); }
    setViewer(null); // the sandbox, which orders either side
    assert.deepEqual(first(0), BLUE);
    assert.deepEqual(first(1), { '--you': OPPONENT.mark, '--enemy': OWN.mark });
  } finally { setViewer(null); }
});

test('the outline of a building that is being placed has the colour of its player: blue on both sides of the map', async () => {
  register('./helpers/three_loader.mjs', import.meta.url);
  const { createStructureView } = await import('../src/render/structure_view.js');
  const view = createStructureView(fixtureLevel(), null, { uniforms: {} }, { loadModel: () => new Promise(() => {}) }), spot = { x: 100, z: 100, heading: 0, length: 12, width: 8, height: 4 };
  const seen = () => { const list = []; view.group.traverseVisible((o) => { if (o.isMesh) list.push(o); }); return list; };
  const before = new Set(seen());
  const colour = (side) => { view.setGhost(spot, side); const [ghost, ...more] = seen().filter((o) => !before.has(o)); assert.ok(ghost && !more.length, 'one mesh: the outline'); return `#${ghost.material.color.getHexString()}`; };
  try {
    for (const side of [0, 1, 0]) { setViewer(side); assert.equal(colour(side), OWN.mark, `playing side ${side}`); assert.equal(colour(1 - side), OPPONENT.mark, `the other one, playing side ${side}`); }
    setViewer(null); // the sandbox, which orders either side
    assert.deepEqual([colour(0), colour(1)], [OWN.mark, OPPONENT.mark]);
  } finally { setViewer(null); }
});

// main.js and online_game.js need the whole page (WebGL, a server), so these two read the source.
const source = (f) => fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('source text only: the online page updates the bar only while the colours are those of its seat, not over the last battle when the seat is the next one\'s', () => {
  const online = source('net/online_game.js'), at = online.indexOf('hudArgs.side = side;');
  assert.ok(at > 0 && online.indexOf('hudArgs.side = side;', at + 1) < 0, 'one place fills the bar');
  const gate = online.slice(0, at).match(/\n\s*if \(hud && [^\n]*/g)?.at(-1) ?? '';
  assert.match(gate, /^\s*if \(hud && inMatch\(\) && view\.hasMatch && viewerSide\(\) === side\) \{/);
});

test('source text only: the box that selects units has the colour of the side that is played', () => {
  const set = source('main.js').match(/[^\n]*'--box-color'[^\n]*/g);
  assert.equal(set?.length, 1, 'one place sets it');
  assert.match(set[0], /^\s*boxEl\.style\.setProperty\('--box-color', colourOf\(play\.side \?\? 0\)\.mark\);/);
});
