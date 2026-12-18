// Unit symbols when zoomed out (issue #260): a small shape over each unit that tells its type, off by default.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { BAR_BOX, RANK_BOXES, barUnder } from '../src/ui/health_bars.js';
import { SETTING_DEFAULTS, createSettings, SETTINGS_KEY } from '../src/ui/settings.js';
import {
  SYMBOL_FADE_FROM, SYMBOL_FADE_TO, SYMBOL_SIZE, SYMBOL_KINDS, symbolAlpha, symbolBoxInto, symbolSvg, hasSymbol, createUnitSymbols,
} from '../src/ui/unit_symbols.js';

// A minimal DOM: elements with children, style, dataset and attributes; innerHTML only stored.
function fakeDom() {
  let made = 0, writes = 0;
  class El {
    constructor(tag) { made++; Object.assign(this, { tag, children: [], parent: null, style: new Proxy({}, { set(t, k, v) { if (t[k] !== v) writes++; t[k] = v; return true; } }), dataset: {}, attrs: {}, hidden: false, className: '' }); }
    setAttribute(k, v) { if (this.attrs[k] !== String(v)) writes++; this.attrs[k] = String(v); }
    appendChild(c) { c.parent = this; this.children.push(c); return c; }
    append(...cs) { for (const c of cs) this.appendChild(c); }
    remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
    set innerHTML(v) { this._html = v; }
  }
  const document = { createElement: (t) => new El(t), createElementNS: (_ns, t) => new El(t) };
  return { document, El, stats: () => ({ made, writes }), parent: () => new El('body') };
}
function withDom(fn) {
  const saved = { document: globalThis.document, addEventListener: globalThis.addEventListener };
  const dom = fakeDom();
  globalThis.document = dom.document;
  globalThis.addEventListener = () => {};
  try { return fn(dom); } finally { globalThis.document = saved.document; globalThis.addEventListener = saved.addEventListener; }
}
const memory = (initial) => {
  const data = new Map(initial ? [[SETTINGS_KEY, initial]] : []);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, String(v)); } };
};
const visible = (sym) => sym.element.children.filter((s) => s.className === 'unit-symbol' && !s.hidden);
const unit = (o) => ({ id: 1, kind: 'light', side: 0, hp: 50, rank: 0, ...o });
const at = (x, y) => (u, o) => { o.x = x + u.id * 40; o.y = y; return true; };

test('the switch is off by default and for old saved settings, on when saved', () => {
  assert.equal(SETTING_DEFAULTS.unitSymbols, false);
  assert.equal(createSettings(memory()).getSetting('unitSymbols'), false);
  assert.equal(createSettings(memory(JSON.stringify({ sound: 0.5, showFps: true }))).getSetting('unitSymbols'), false, 'an old object without the key');
  assert.equal(createSettings(memory(JSON.stringify({ unitSymbols: true }))).getSetting('unitSymbols'), true);
  assert.equal(createSettings(memory(JSON.stringify({ unitSymbols: 'yes' }))).getSetting('unitSymbols'), false, 'garbage is off');
});

test('while off: no elements, no work, nothing drawn', () => withDom((dom) => {
  const parent = dom.parent();
  const sym = createUnitSymbols(parent);
  const before = dom.stats();
  assert.equal(sym.enabled, false);
  assert.equal(parent.children.length, 0, 'no container in the page');
  sym.setViewWidth(200);
  let placed = 0;
  sym.draw([unit({})], null, (u, o) => { placed++; o.x = 10; o.y = 10; return true; });
  assert.equal(placed, 0, 'the unit loop never runs');
  assert.equal(sym.live, false);
  assert.deepEqual(dom.stats(), before, 'nothing created or written');
}));

test('switching on makes the pool once, switching off removes it again', () => withDom((dom) => {
  const parent = dom.parent();
  const sym = createUnitSymbols(parent);
  sym.setEnabled(true);
  assert.equal(parent.children.length, 1);
  const n = sym.element.children.length;
  assert.ok(n >= 40, 'room for every unit of both sides');
  sym.setEnabled(true);
  assert.equal(sym.element.children.length, n, 'no second pool');
  sym.setEnabled(false);
  assert.equal(parent.children.length, 0);
  assert.equal(sym.live, false);
}));

test('the fade runs from FROM to TO metres of view width, with no jump', () => {
  assert.ok(SYMBOL_FADE_FROM >= 70 && SYMBOL_FADE_TO <= 110 && SYMBOL_FADE_FROM < SYMBOL_FADE_TO);
  assert.equal(symbolAlpha(SYMBOL_FADE_FROM - 20), 0);
  assert.equal(symbolAlpha(SYMBOL_FADE_FROM), 0);
  assert.equal(symbolAlpha(SYMBOL_FADE_TO), 1);
  assert.equal(symbolAlpha(300), 1);
  let last = 0;
  for (let w = SYMBOL_FADE_FROM; w <= SYMBOL_FADE_TO; w += 0.25) {
    const a = symbolAlpha(w);
    assert.ok(a >= last && a - last < 0.06, `steps stay small at ${w}`);
    last = a;
  }
  assert.equal(symbolAlpha(NaN), 0);
});

test('zoomed in below the fade, nothing is drawn and the loop does not run', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(SYMBOL_FADE_FROM - 5);
  assert.equal(sym.live, false);
  let placed = 0;
  sym.draw([unit({})], null, (u, o) => { placed++; return false; });
  assert.equal(placed, 0);
  sym.setViewWidth(130);
  assert.equal(sym.live, true);
  assert.equal(sym.element.style.opacity !== '0', true);
}));

test('one symbol per seen, living unit of a known kind', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(130);
  const units = UNIT_KINDS.map((kind, i) => unit({ id: i + 1, kind, side: i % 2 }));
  sym.draw(units, null, at(100, 100));
  assert.equal(visible(sym).length, UNIT_KINDS.length);
  sym.draw(units.slice(0, 2), null, at(100, 100));
  assert.equal(visible(sym).length, 2, 'the rest are hidden again');
}));

test('no symbol for an unseen or remembered enemy, a wreck or a unit off screen', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(130);
  const mine = unit({ id: 1, side: 0 }), hidden = unit({ id: 2, side: 1 }), dead = unit({ id: 3, hp: 0 }), off = unit({ id: 4 });
  const seen = (u) => u !== hidden;
  const place = (u, o) => { o.x = 100 + u.id * 40; o.y = 100; return u !== off; };
  sym.draw([mine, hidden, dead, off], seen, place);
  assert.equal(visible(sym).length, 1, 'only the seen, living, on-screen unit');
  let asked = 0;
  sym.draw([hidden], seen, (u, o) => { asked++; return true; });
  assert.equal(asked, 0, 'an unseen unit is not even projected');
  assert.equal(visible(sym).length, 0);
}));

test('a kind without a symbol gets none and no error: the Mantis joins later', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(130);
  assert.doesNotThrow(() => sym.draw([unit({ kind: 'nothing-yet' }), unit({ id: 2, kind: undefined })], null, at(50, 50)));
  assert.equal(visible(sym).length, 0);
  assert.equal(hasSymbol('nothing-yet'), false);
  const kind = 'airdefence';
  assert.ok(symbolSvg(kind).includes('<path') || symbolSvg(kind).includes('<circle') || symbolSvg(kind).includes('<rect'), `${kind} has a shape already`);
  assert.equal(hasSymbol(kind), false, `${kind} is not in the game yet, so no symbol is drawn`);
  for (const k of ['breaker', 'howitzer']) assert.equal(hasSymbol(k), true, `${k} is in the game (#179, #180): its symbol is drawn`);
}));

test('every kind of the game has a shape of its own', () => {
  for (const k of UNIT_KINDS) assert.ok(hasSymbol(k), k);
  assert.equal(new Set(UNIT_KINDS.map((k) => symbolSvg(k))).size, UNIT_KINDS.length, 'all apart');
  assert.ok(SYMBOL_KINDS.length >= UNIT_KINDS.length + 1); // the Mantis's shape waits for its kind
});

test('the symbol never overlaps the bar or the rank chevrons, at any rank', () => {
  const box = {};
  for (const rank of [0, 1, 2, 3]) {
    const slot = rank > 0 ? RANK_BOXES[rank - 1] : BAR_BOX; // the bar's slot, with the chevrons grown over it
    symbolBoxInto(300, 200, rank, box);
    assert.equal(box.width, SYMBOL_SIZE);
    assert.ok(box.top + box.height <= 200 + slot.top, `rank ${rank}: the symbol ends above the slot`);
    const slotRect = { left: 300 + slot.left, right: 300 + slot.left + slot.width, top: 200 + slot.top, bottom: 200 + slot.top + slot.height };
    assert.equal(barUnder(300 + box.left + box.width / 2, 200 + box.top + box.height / 2, slotRect, 0, { left: -box.width / 2, top: -box.height / 2, width: box.width, height: box.height }), false, `rank ${rank}`);
  }
  symbolBoxInto(300, 200, 3, box);
  const r3 = box.top;
  symbolBoxInto(300, 200, 0, box);
  assert.ok(r3 < box.top, 'a ranked unit lifts its symbol over the chevrons');
});

test('the symbol sits where the bar will be, so a hit does not make it jump', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(130);
  const read = (u) => { sym.draw([u], null, at(100, 100)); return visible(sym)[0].style.transform; };
  assert.equal(read(unit({ hp: 50, rank: 1 })), read(unit({ hp: 10, rank: 1 })));
}));

test('written only on change, and nothing created while it runs', () => withDom((dom) => {
  const sym = createUnitSymbols(dom.parent());
  sym.setEnabled(true);
  sym.setViewWidth(130);
  const units = UNIT_KINDS.map((kind, i) => unit({ id: i + 1, kind, side: i % 2 }));
  sym.draw(units, null, at(100, 100));
  const before = dom.stats();
  for (let i = 0; i < 20; i++) { sym.setViewWidth(130); sym.draw(units, null, at(100, 100)); }
  assert.deepEqual(dom.stats(), before, 'a still scene writes and creates nothing');
}));

test('a symbol under the match HUD is hidden, as the bar is', () => withDom((dom) => {
  const hud = { getBoundingClientRect: () => ({ left: 340, top: 8, right: 504, bottom: 62, width: 164, height: 54 }) };
  const sym = createUnitSymbols(dom.parent(), { avoid: hud });
  sym.setEnabled(true);
  sym.setViewWidth(130);
  sym.draw([unit({ id: 1 })], null, (u, o) => { o.x = 422; o.y = 70; return true; });
  assert.equal(visible(sym).length, 0);
}));

test('the legend lists the kinds with a symbol in the game', () => {
  assert.match(symbolSvg('light'), /^<svg/);
  assert.ok(symbolSvg('light', 1).length > 50);
});
