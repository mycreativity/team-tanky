// Unit symbols when zoomed out (issue #260, #364): a small shape over each unit that tells its type, on by default; drawn in one call by render/symbol_view.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { BAR_BOX, RANK_BOXES, barUnder } from '../src/ui/health_bars.js';
import { SETTING_DEFAULTS, createSettings, SETTINGS_KEY } from '../src/ui/settings.js';
import {
  SYMBOL_FADE_FROM, SYMBOL_FADE_TO, SYMBOL_SIZE, SYMBOL_KINDS, symbolAlpha, symbolBoxInto, symbolSvg, hasSymbol, createUnitSymbols,
} from '../src/ui/unit_symbols.js';
import { OPPONENT, OWN, setViewer } from '../src/ui/sides.js';

globalThis.addEventListener ??= () => {};
/** Symbols on a view that only notes what it is asked: `on` the symbols of the last frame [{left, top, kind, side}], `calls` the draw calls. */
function symbols({ avoid, width = 130, enabled = true } = {}) {
  const view = { made: 0, gone: 0, calls: [], slots: [], measure() {}, put(i, left, top, shape, side) { this.slots[i] = { left, top, kind: SYMBOL_KINDS[shape] ?? 'picket', side }; }, draw(n, alpha) { this.calls.push({ n, alpha }); }, dispose() { this.gone++; } };
  const sym = createUnitSymbols((look) => { view.made++; view.look = look; return view; }, { avoid });
  if (enabled) sym.setEnabled(true);
  const frame = (units, seen = null, place = at(100, 100), w = width) => { sym.setViewWidth(w); sym.draw(units, seen, place); sym.render(); return view.slots.slice(0, sym.shown); };
  return { sym, view, frame };
}
const memory = (initial) => {
  const data = new Map(initial ? [[SETTINGS_KEY, initial]] : []);
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, String(v)); } };
};
const unit = (o) => ({ id: 1, kind: 'light', side: 0, hp: 50, rank: 0, ...o });
const at = (x, y) => (u, o) => { o.x = x + u.id * 40; o.y = y; return true; };

test('the switch is on by default and for old saved settings (#364); a player who turned it off keeps it off', () => {
  assert.equal(SETTING_DEFAULTS.unitSymbols, true);
  assert.equal(createSettings(memory()).getSetting('unitSymbols'), true);
  assert.equal(createSettings(memory(JSON.stringify({ sound: 0.5, showFps: true }))).getSetting('unitSymbols'), true, 'an old object without the key');
  assert.equal(createSettings(memory(JSON.stringify({ unitSymbols: false }))).getSetting('unitSymbols'), false);
  assert.equal(createSettings(memory(JSON.stringify({ unitSymbols: 'no' }))).getSetting('unitSymbols'), true, 'garbage is the default');
  const store = memory(), s = createSettings(store);
  s.setSetting('unitSymbols', false);
  assert.equal(createSettings(store).getSetting('unitSymbols'), false, 'off is remembered');
});

test('while off: no view, no work, nothing drawn', () => {
  const { sym, view } = symbols({ enabled: false });
  assert.equal(sym.enabled, false);
  sym.setViewWidth(200);
  let placed = 0;
  sym.draw([unit({})], null, (u, o) => { placed++; o.x = 10; o.y = 10; return true; });
  sym.render();
  assert.equal(placed, 0, 'the unit loop never runs');
  assert.equal(sym.live, false);
  assert.deepEqual([view.made, view.calls.length], [0, 0]);
});

test('switching on makes the view once, switching off lets it go', () => {
  const { sym, view, frame } = symbols();
  sym.setEnabled(true);
  assert.equal(view.made, 1, 'no second view');
  assert.ok(view.look.max >= 40 && view.look.paint.length === SYMBOL_KINDS.length + 1, 'room for every unit of both sides, every shape and the Armadillo\'s second');
  frame([unit({})]);
  sym.setEnabled(false);
  assert.equal(view.gone, 1);
  const calls = view.calls.length;
  frame([unit({})]);
  assert.deepEqual([sym.live, sym.shown, view.calls.length], [false, 0, calls]);
});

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

test('zoomed in below the fade, nothing is drawn and the loop does not run; it fades in with the width', () => {
  const { sym, view, frame } = symbols();
  let placed = 0;
  frame([unit({})], null, () => { placed++; return true; }, SYMBOL_FADE_FROM - 5);
  assert.deepEqual([sym.live, placed, view.calls.length], [false, 0, 0]);
  frame([unit({})], null, at(100, 100), (SYMBOL_FADE_FROM + SYMBOL_FADE_TO) / 2);
  frame([unit({})]);
  const [half, full] = view.calls.map((c) => c.alpha);
  assert.ok(sym.live && half > 0.3 && half < 0.6 && full > 0.8 && full <= 1, `${half}, ${full}`);
});

test('one symbol per seen, living unit of a known kind, all in one draw call', () => {
  const { view, frame } = symbols();
  const units = UNIT_KINDS.map((kind, i) => unit({ id: i + 1, kind, side: i % 2 }));
  assert.deepEqual(frame(units).map((s) => [s.kind, s.side]), units.map((u) => [u.kind, u.side]));
  assert.deepEqual(view.calls.map((c) => c.n), [UNIT_KINDS.length]);
  assert.equal(frame(units.slice(0, 2)).length, 2, 'the rest are gone again');
});

test('a frame in which nothing asks for symbols shows none (a battle that is over)', () => {
  const { sym, view, frame } = symbols();
  frame([unit({})]);
  sym.setViewWidth(130);
  sym.render();
  assert.equal(view.calls.length, 1, 'those of the frame before do not stay');
});

test('no symbol for an unseen or remembered enemy, a wreck or a unit off screen', () => {
  const { frame } = symbols();
  const mine = unit({ id: 1, side: 0 }), hidden = unit({ id: 2, side: 1 }), dead = unit({ id: 3, hp: 0 }), off = unit({ id: 4 });
  const seen = (u) => u !== hidden;
  const place = (u, o) => { o.x = 100 + u.id * 40; o.y = 100; return u !== off; };
  assert.equal(frame([mine, hidden, dead, off], seen, place).length, 1, 'only the seen, living, on-screen unit');
  let asked = 0;
  assert.equal(frame([hidden], seen, () => { asked++; return true; }).length, 0);
  assert.equal(asked, 0, 'an unseen unit is not even projected');
});

test('a kind without a symbol gets none and no error', () => {
  const { frame } = symbols();
  assert.equal(frame([unit({ kind: 'nothing-yet' }), unit({ id: 2, kind: undefined })]).length, 0);
  assert.equal(hasSymbol('nothing-yet'), false);
  for (const k of ['airdefence', 'breaker', 'howitzer']) assert.equal(hasSymbol(k), true, `${k} is in the game (#246, #180, #179): its symbol is drawn`);
});

test('every kind of the game has a shape of its own', () => {
  for (const k of UNIT_KINDS) assert.ok(hasSymbol(k), k);
  assert.equal(new Set(UNIT_KINDS.map((k) => symbolSvg(k))).size, UNIT_KINDS.length, 'all apart');
  assert.ok(SYMBOL_KINDS.length >= UNIT_KINDS.length); // every shape that waited for its kind (Mantis, Rhino, Heron) has it now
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

test('the symbol sits where the bar will be, so a hit does not make it jump', () => {
  const { frame } = symbols();
  const read = (u) => { const [s] = frame([u]); return [s.left, s.top]; };
  assert.deepEqual(read(unit({ hp: 50, rank: 1 })), read(unit({ hp: 10, rank: 1 })));
});

test('a symbol under the match HUD is hidden, as the bar is', () => {
  const hud = { getBoundingClientRect: () => ({ left: 340, top: 8, right: 504, bottom: 62, width: 164, height: 54 }) };
  const { frame } = symbols({ avoid: hud });
  assert.equal(frame([unit({ id: 1 })], null, (u, o) => { o.x = 422; o.y = 70; return true; }).length, 0);
  assert.equal(frame([unit({ id: 1 })], null, (u, o) => { o.x = 200; o.y = 70; return true; }).length, 1);
});

test('the legend lists the kinds with a symbol in the game', () => {
  assert.match(symbolSvg('light'), /^<svg/);
  assert.ok(symbolSvg('light', 1).length > 50);
});

test('the own symbols are blue and the opponent\'s white on both sides of the map, with the view that was made before the seat was known (#481)', () => {
  const { view, frame } = symbols(), units = [unit({ id: 1, side: 0 }), unit({ id: 2, side: 1 })];
  const colours = () => frame(units).map((s) => view.look.colours[s.side]);
  try {
    assert.deepEqual(colours(), [OWN.mark, OPPONENT.mark], 'nobody at the screen: side 0 blue');
    for (const side of [1, 0, 1]) { setViewer(side); assert.deepEqual(colours(), side ? [OPPONENT.mark, OWN.mark] : [OWN.mark, OPPONENT.mark], `playing side ${side}`); }
    assert.equal(view.made, 1, 'nothing made again');
  } finally { setViewer(null); }
});

test('the Armadillo (#431): another shape while it is not dug in, for both sides, in the same draw call', () => {
  const { view, frame } = symbols(), made = [];
  view.put = (i, left, top, shape) => { made[i] = shape; };
  frame([0, 1, 2, 3].map((deploy) => unit({ id: deploy, kind: 'picket', side: deploy % 2, deploy })));
  const ready = SYMBOL_KINDS.indexOf('picket');
  assert.deepEqual(made, [SYMBOL_KINDS.length, SYMBOL_KINDS.length, ready, SYMBOL_KINDS.length]);
  assert.equal(view.calls.length, 1);
  assert.match(symbolSvg('picket'), /fill-opacity="1"/, 'the help shows it dug in');
});
