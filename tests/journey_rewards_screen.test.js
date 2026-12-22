// The rewards dialog's taps (#281, #305, #382): the count runs; Into battle while it runs skips to its end, the next tap goes on, and
// when the buttons work it starts a battle; the cross and Back close it. A small stand-in for the DOM, as journey_screens_leak.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';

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

function open(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], { state, over } = STATES['J10a-count'];
  const flow = { memo: () => ({ step: null, counted: false }), finish: () => calls.push('seen') };
  const screen = rewards.create({ store: createStore({ initial: state }), router: {}, stage: null, close: () => calls.push('closed'), battle: () => calls.push('battle'), params: { ...over.params, flow } });
  screen.mount();
  const one = (cls) => all(screen.el, cls)[0];
  const into = all(screen.el, 'plate').find((p) => p._cls.has('plate-yellow'));
  return { screen, calls, into, cross: one('rw-close'), number: () => one('parts-number').textContent, lines: () => all(screen.el, 'rw-line').filter((l) => l._cls.has('is-in')).length, one };
}

test('a tap on Into battle while the count runs skips to its end, the next goes on, then it starts a battle', (t) => {
  const r = open(t);
  assert.equal(r.screen.step, 'count');
  assert.equal(r.lines(), 0);
  r.into.click();
  assert.equal(r.lines(), 3, 'every line at once');
  assert.equal(r.number().replace(/\s/g, ' '), '1 364', 'the plate on the total');
  assert.deepEqual(r.calls, [], 'the grey button starts nothing yet');
  r.into.click();
  assert.equal(r.screen.step, 'done', 'the next tap does not wait');
  r.into.click();
  assert.deepEqual(r.calls, ['seen', 'closed', 'battle']);
});

test('left alone after a skipped count, the buttons come by themselves', (t) => {
  const r = open(t);
  r.into.click();
  t.mock.timers.tick(NEXT_MS);
  assert.equal(r.screen.step, 'done');
});

test('the cross and Back: the count ends first, then they close', (t) => {
  const r = open(t);
  r.cross.click(); // counting: to the end
  r.cross.click(); // on to the buttons
  assert.deepEqual(r.calls, []);
  r.cross.click();
  assert.deepEqual(r.calls, ['seen', 'closed']);
  r.calls.length = 0;
  t.mock.timers.reset();
  const b = open(t);
  assert.equal(b.screen.back(), true);
  assert.equal(b.screen.back(), true);
  assert.equal(b.screen.back(), false, 'the router takes the dialog away');
  assert.deepEqual(b.calls, ['seen']);
  b.screen.unmount();
});
