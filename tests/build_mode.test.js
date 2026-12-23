// The page's side of placing a building (ui/build_mode.js; design J08b, issue #400): the bar with [Turn] [Cancel] [Build] at the bottom right, the
// name and what to do at the bottom left, the reason beside the outline; no [Turn] for a turret, [Build] grey where it does not fit, a double tap on a
// tile presses nothing of the bar that comes up under it, and the page is written to only when something changes. The model: tests/placing.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBuildMode } from '../src/ui/build_mode.js';
import { BAR } from '../src/ui/placing.js';
import { hallOffered } from '../src/journey/data/halls.js';
import { tileName } from '../src/ui/names.js';

let writes = 0; // every write to the stand-in page
function fakeElement(tag) {
  const listeners = {}, attrs = {}, counted = (target) => new Proxy(target, { set(o, k, v) { writes++; o[k] = v; return true; } });
  const el = counted({
    tag, hidden: false, textContent: '', innerHTML: '', className: '', id: '', type: '', children: [], offsetWidth: 131, offsetHeight: 26,
    dataset: counted({}), style: counted({ setProperty(k, v) { this[k] = v; } }),
    setAttribute(k, v) { writes++; attrs[k] = v; }, getAttribute: (k) => attrs[k], removeAttribute(k) { writes++; delete attrs[k]; },
    append(...c) { el.children.push(...c); }, appendChild(c) { el.children.push(c); return c; }, querySelector: () => fakeElement('span'),
    addEventListener(type, fn) { listeners[type] = fn; }, fire(type) { listeners[type]?.({ stopPropagation() {} }); },
  });
  return el;
}
function page() {
  globalThis.document = { createElement: fakeElement, body: fakeElement('body'), getElementById: () => null, addEventListener() {} };
  const menu = fakeElement('div'), layer = fakeElement('div'), log = [];
  let now = 1000;
  const mode = createBuildMode(menu, layer, { onPick: (k) => log.push(k), onConfirm: () => log.push('build'), onCancel: () => log.push('cancel'), onTurn: () => log.push('turn'), onBar: (on) => log.push(on ? 'bar' : 'no bar'), clock: () => now });
  const find = (list, id) => { for (const e of list) { if (e.id === id || e.className.split(' ').includes(id)) return e; const f = find(e.children, id); if (f) return f; } return null; };
  return { mode, log, get: (id) => find(layer.children, id), at: (t) => { now = t; } };
}
const words = (e) => (e.textContent + e.innerHTML.replace(/<[^>]*>/g, ' ') + e.children.map(words).join(' ')).replace(/\s+/g, ' ').trim();

test('J08b: nothing shows until something is placed; then the name and what to do, and Turn, Cancel, Build in that order; and it goes again', () => {
  const p = page();
  assert.deepEqual([p.get('build-bar').hidden, p.get('build-title').hidden, p.get('build-reason').hidden], [true, true, true]);
  p.mode.setPlacement('extWheeled', true);
  assert.deepEqual([p.get('build-bar').hidden, p.get('build-title').hidden], [false, false]);
  assert.deepEqual(p.get('build-bar').children.map((b) => [b.tag, b.type, b.hidden, words(b)]), [['button', 'button', false, 'Turn 90°'], ['button', 'button', false, 'Cancel'], ['button', 'button', false, 'Build']]);
  for (const b of p.get('build-bar').children) { assert.ok(b.getAttribute('aria-label'), 'a name for the screen reader'); assert.match(b.children.map((c) => c.innerHTML).join('') + b.innerHTML, /<svg /, 'and a picture'); }
  assert.equal(words(p.get('build-title')), 'Wheeled extension Drag it, or tap a spot. Units drive out at the arrow.');
  assert.deepEqual(p.log, ['bar'], 'the edge markers keep clear of it');
  p.mode.setPlacement('plant', true);
  assert.equal(words(p.get('build-title')), 'Plant Drag it, or tap a spot.');
  p.mode.setPlacement(null);
  assert.deepEqual([p.get('build-bar').hidden, p.get('build-title').hidden, p.log.at(-1)], [true, true, 'no bar']);
});

test('a turret has no Turn; the sizes of the bar are the ones the page reckons with', () => {
  const p = page();
  p.mode.setPlacement('gunTurret', true);
  assert.equal(p.get('build-turn').hidden, true);
  assert.equal(p.get('build-cancel').hidden || p.get('build-ok').hidden, false);
  p.mode.setPlacement('extTracked', true);
  assert.equal(p.get('build-turn').hidden, false);
  assert.deepEqual([p.get('build-bar').style['--place-side'], p.get('build-bar').style['--place-build']], [`${BAR.side}px`, `${BAR.build}px`]);
  Object.assign(p.get('build-bar'), { offsetWidth: 299, offsetHeight: 95 });
  assert.deepEqual(p.mode.barSize(), { w: 299, h: 95 }, 'as it lies on the screen, with the phone\'s safe edges in it');
});

test('where it does not fit Build is grey, and a tap on it still answers (the refused cue)', () => {
  const p = page();
  p.mode.setPlacement('plant', false);
  assert.deepEqual([p.get('build-ok').getAttribute('aria-disabled'), p.get('build-ok').dataset.state], ['true', 'refused']);
  p.at(5000);
  p.get('build-ok').fire('click');
  assert.equal(p.log.at(-1), 'build');
  p.mode.setPlacement('plant', true);
  assert.deepEqual([p.get('build-ok').getAttribute('aria-disabled'), p.get('build-ok').dataset.state], ['false', 'ready']);
});

test('the bar comes up where the tiles were: the second tap of a double tap on a tile presses nothing', () => {
  const p = page(), press = () => { for (const id of ['build-turn', 'build-cancel', 'build-ok']) p.get(id).fire('click'); };
  p.at(1000);
  p.mode.setPlacement('extTracked', true);
  p.at(1200); press();
  assert.deepEqual(p.log, ['bar'], '200 ms after the tile');
  p.at(1400); press();
  assert.deepEqual(p.log, ['bar', 'turn', 'cancel', 'build'], '400 ms after it');
  p.mode.setPlacement(null);
  p.at(9000);
  p.mode.setPlacement('plant', true);
  p.at(9100); press();
  assert.deepEqual(p.log.slice(4), ['no bar', 'bar'], 'each time it comes up');
});

test('the reason: a chip at the place it is given, its size known before it is placed, gone with an empty text', () => {
  const p = page();
  p.mode.setPlacement('plant', false);
  assert.deepEqual(p.mode.reasonSize('Too steep'), { w: 131, h: 26 });
  p.mode.setReason({ x: 200.4, y: 99.6 }, 'Too steep', 'refused');
  const chip = p.get('build-reason');
  assert.deepEqual([chip.hidden, chip.textContent, chip.dataset.tone, chip.style.transform], [false, 'Too steep', 'refused', 'translate(200px, 100px)']);
  p.mode.setReason(null);
  assert.equal(chip.hidden, true);
});

test('a frame in which nothing changes writes nothing to the page', () => {
  const p = page(), at = { x: 10, y: 20 };
  const frame = () => { p.mode.setPlacement('plant', false); p.mode.reasonSize('Too steep'); p.mode.setReason(at, 'Too steep', 'refused'); p.mode.update({ open: false, placing: 'plant' }); };
  frame(); frame();
  const n = writes;
  for (let i = 0; i < 20; i++) frame();
  assert.equal(writes, n);
  p.mode.update({ open: false, placing: null, toolLine: 'Not in your loadout' });
  assert.deepEqual([p.get('build-hint').hidden, p.get('build-hint').textContent], [false, 'Not in your loadout'], 'a notice has the line at the top to itself');
  p.mode.update({ open: false, placing: 'plant', toolLine: 'Not in your loadout' });
  assert.equal(p.get('build-hint').hidden, true, 'never beside the placing');
});

test('J08ak: a hall that makes nothing of the loadout has no tile, also not in the online menu; one that stands keeps it (#453)', () => {
  const p = page(), tile = (kind) => p.mode.sheet.children.find((c) => c.innerHTML.includes(`>${tileName(kind)}<`));
  const show = (loadout, structures = []) => p.mode.update({ open: true, money: 1e6, offered: (k) => !k.startsWith('ext') || hallOffered(k, loadout, structures, 0) });
  show(['buggy', 'light', 'mortar']);
  assert.equal(tile('extTracked').hidden, true);
  assert.equal(p.mode.sheet.children.filter((c) => !c.hidden).length, p.mode.sheet.children.length - 1, 'only that one');
  const before = writes;
  show(['buggy', 'light', 'mortar']);
  assert.equal(writes, before, 'nothing is written twice');
  show(['buggy', 'light', 'mortar'], [{ side: 1, kind: 'extTracked' }]);
  assert.equal(tile('extTracked').hidden, true, 'the other side\'s hall says nothing');
  show(['buggy', 'light', 'mortar'], [{ side: 0, kind: 'extTracked' }]);
  assert.equal(tile('extTracked').hidden, false);
  show(['heavy', null, null]);
  assert.equal(tile('extWheeled').hidden, true);
  show(null);
  assert.ok(p.mode.sheet.children.every((c) => !c.hidden), 'without a loadout (the sandbox) both');
});
