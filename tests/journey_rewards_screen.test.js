// The rewards dialog's taps (#281, #305, #382): it has no button of its own, the hangar's Into battle is behind it; the cross and Back close
// it at once, a tap beside the panel skips the count and then closes it; what is new (J10c, J10d) always comes first. A small stand-in for
// the DOM, as journey_screens_leak.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = new Map(); this.style = {}; this.dataset = {}; this.hidden = false; this._cls = new Set(); this.textContent = ''; this.innerHTML = ''; }
  get classList() { const s = this._cls; return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), toggle: (c, on) => { if (on ?? !s.has(c)) s.add(c); else s.delete(c); } }; }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._cls].join(' '); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, fn) { this.listeners.set(t, fn); }
  append(...c) { this.children.push(...c); }
  replaceChildren(...c) { this.children = c; }
  click() { this.listeners.get('click')?.({ target: this }); }
}
const all = (el, cls) => (el.children ?? []).flatMap((c) => [...(c._cls?.has(cls) ? [c] : []), ...all(c, cls)]);
Object.assign(globalThis, {
  document: { createElement: (t) => new El(t), getElementById: () => null, querySelector: () => null },
  matchMedia: () => ({ matches: false }), localStorage: { getItem: () => null },
  requestAnimationFrame: () => 1, cancelAnimationFrame: () => {}, // the count stays at its start until a tap ends it
});

const { createStore } = await import('../src/journey/store.js');
const { STATES } = await import('../src/journey/debug/states.js');
const { default: rewards, NEXT_MS } = await import('../src/journey/screens/rewards/rewards.js');

function open(t, code = 'J10a-count', edit = (state) => state) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], saved = [], said = [], { over } = STATES[code], state = edit(STATES[code].state);
  const flow = { memo: () => ({ step: null, counted: false }), finish: () => calls.push('seen') };
  const router = { open: async (route, params) => { calls.push(route); opened.push(params); return true; } }, opened = [];
  const store = createStore({ initial: state }), actions = { setLoadout: (row) => { saved.push(row); }, seen: () => calls.push('news') };
  const screen = rewards.create({ store, router, actions, toast: (x) => said.push(x), stage: null, close: () => calls.push('closed'), params: { ...over.params, step: 'count', flow } });
  screen.mount();
  const one = (cls) => all(screen.el, cls)[0];
  const button = (label) => all(screen.el, 'plate').find((p) => all(p, 'plate-label').some((l) => l.textContent === label || l.children.includes(label)));
  return { store, saved, said, opened, screen, calls, button, cross: one('rw-close'), beside: one('rw-backdrop'), number: () => one('parts-number').textContent, lines: () => all(screen.el, 'rw-line').filter((l) => l._cls.has('is-in')).length, one };
}

test('the rewards have no button of their own; a tap beside the panel skips the count, the next one closes them', (t) => {
  const r = open(t);
  assert.equal(r.screen.step, 'count');
  assert.equal(r.lines(), 0);
  assert.deepEqual(all(r.screen.el, 'plate').map((p) => p.className), [], 'Into battle is the hangar\'s, behind the backdrop');
  r.beside.click();
  assert.equal(r.lines(), 3, 'every line at once');
  assert.equal(r.number().replace(/\s/g, ' '), '1 598', 'the plate on the total');
  assert.deepEqual(r.calls, [], 'the first tap only skips the count: it may be the second half of a double tap on Continue');
  t.mock.timers.tick(10 * NEXT_MS);
  assert.deepEqual(r.calls, [], 'nothing closes by itself');
  r.beside.click();
  assert.deepEqual(r.calls, ['seen', 'closed']);
});

test('the cross and Back close the rewards at once, also while the count runs', (t) => {
  const r = open(t);
  r.cross.click();
  assert.deepEqual(r.calls, ['seen', 'closed']);
  t.mock.timers.reset();
  const b = open(t);
  assert.equal(b.screen.back(), false, 'the router takes the dialog away');
  assert.deepEqual(b.calls, ['seen']);
  b.screen.unmount();
});

test('a new rank comes before the hangar: by itself after the count, or at once with the cross; after it the hangar, not the panel again', (t) => {
  const r = open(t, 'J10c');
  r.beside.click();
  t.mock.timers.tick(NEXT_MS);
  assert.equal(r.screen.step, 'rank:6', 'by itself');
  assert.deepEqual(r.calls, []);
  t.mock.timers.reset();
  const x = open(t, 'J10c');
  x.cross.click();
  assert.equal(x.screen.step, 'rank:6', 'the cross while it counts');
  assert.deepEqual(x.calls, []);
  x.button('Later').click();
  assert.deepEqual(x.calls, ['seen', 'closed']);
  t.mock.timers.reset();
  const l = open(t, 'J10c');
  l.cross.click();
  l.button('Put in loadout').click();
  assert.deepEqual([l.saved, l.calls, l.said], [[['buggy', 'light', 'heavy', 'breaker', 'lynx', 'atgm']], ['news', 'seen', 'closed'], ['The Viper is in your loadout.']], 'one tap: in the free place, saved, and on');
  t.mock.timers.reset();
  const road = open(t);
  road.one('rw-road').listeners.get('click')({ stopPropagation() {} });
  assert.deepEqual(road.calls, ['seen', 'closed', 'road'], 'a tap on the piece of the road opens it');
});

test('PUT IN LOADOUT with six in it: the loadout opens with the unit chosen; back without a choice nothing changed, with one the rewards go on (J10c, J04s)', async (t) => {
  const r = open(t, 'J10c-full');
  r.cross.click();
  r.button('Put in loadout').click();
  assert.deepEqual([r.calls, r.opened, r.saved, r.screen.step], [['loadout'], [{ pending: 'atgm', put: true }], [], 'rank:6']);
  r.screen.refresh(r.store.get()); // back, no place taken
  assert.deepEqual([r.screen.step, r.said, !!r.button('Put in loadout')], ['rank:6', [], true]);
  r.button('Put in loadout').click();
  r.store.set({ player: { ...r.store.get().player, loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'atgm'] } });
  r.screen.refresh(r.store.get());
  await null;
  assert.deepEqual([r.said, r.calls.slice(-2)], [['The Viper is in your loadout.'], ['seen', 'closed']]);
});

test('PUT IN LOADOUT without a connection says so and changes nothing', (t) => {
  const r = open(t, 'J10c', (s) => ({ ...s, conn: 'offline' }));
  r.cross.click();
  r.button('Put in loadout').click();
  assert.deepEqual([r.saved, r.calls, r.said, r.screen.step], [[], [], ['No connection. This needs the server.'], 'rank:6']);
});

test('a tap beside the panel reaches the backdrop: what holds the panel covers the screen and lets it through', () => {
  const css = fs.readFileSync(new URL('../src/journey/screens/rewards/rewards.css', import.meta.url), 'utf8');
  assert.match(css, /\.rewards \.j-safe \{ pointer-events: none; \}/);
  assert.match(css, /\.rw-panel, \.rw-pane \{ pointer-events: auto; \}/);
});
