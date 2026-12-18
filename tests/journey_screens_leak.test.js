// Opening and closing the hangar's screens 20 times leaves nothing behind (#274): no store subscription, no listener on the document or
// the window, no timer. A small stand-in for the DOM is enough: the screens only build elements and add listeners.
import test from 'node:test';
import assert from 'node:assert/strict';

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = new Map(); this.style = { setProperty() {}, removeProperty() {} }; this.dataset = {}; this.hidden = false; this.parent = null; this._cls = new Set(); this.textContent = ''; this.innerHTML = ''; }
  get classList() { const s = this._cls; return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), toggle: (c, on) => { if (on ?? !s.has(c)) s.add(c); else s.delete(c); return s.has(c); } }; }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._cls].join(' '); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); }
  removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); }
  adopt(c) { if (typeof c === 'string') return Object.assign(new El('#text'), { textContent: c }); c.parent?.children.splice(c.parent.children.indexOf(c), 1); c.parent = this; return c; }
  append(...c) { this.children.push(...c.map((x) => this.adopt(x))); }
  prepend(...c) { this.children.unshift(...c.map((x) => this.adopt(x))); }
  before(...c) { const p = this.parent; p.children.splice(p.children.indexOf(this), 0, ...c.map((x) => p.adopt(x))); }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  insertAdjacentHTML() {}
  remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  contains(o) { return o === this || this.children.some((c) => c.contains?.(o)); }
  closest() { return null; } focus() {} blur() {} click() { for (const fn of this.listeners.get('click') ?? []) fn({ target: this }); }
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0 }; }
  match(sel) {
    if (sel.startsWith(':scope > ')) return false;
    const cls = sel.match(/^\.([\w-]+)$/); if (cls) return this._cls.has(cls[1]);
    const at = sel.match(/^\[([\w-]+)="([^"]*)"\]$/); if (at) return this.attrs[at[1]] === at[2];
    return false;
  }
  querySelector(sel) {
    const direct = sel.startsWith(':scope > ');
    const find = (e, top) => { for (const c of e.children) { if (c.match?.(direct ? sel.slice(9) : sel)) return c; if (!direct) { const d = find(c); if (d) return d; } } return null; };
    return find(this);
  }
  querySelectorAll() { return []; }
}
const count = (target) => [...target.listeners.values()].reduce((n, s) => n + s.size, 0);
const doc = new El('document');
Object.assign(doc, { createElement: (t) => new El(t), createElementNS: (n, t) => new El(t), body: new El('body'), documentElement: new El('html'), getElementById: () => null, fullscreenEnabled: false, activeElement: null });
const win = new El('window');
let timers = 0;
const define = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
define('navigator', { userAgent: 'node' });
Object.assign(globalThis, {
  document: doc, window: win, screen: { width: 844, height: 390 }, location: { href: 'http://x/', search: '', replace() {} },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, sessionStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false }),
  fetch: () => Promise.reject(new Error('offline')), addEventListener: (...a) => win.addEventListener(...a), removeEventListener: (...a) => win.removeEventListener(...a),
});
const realSet = globalThis.setTimeout;
globalThis.setTimeout = (...a) => { timers++; return realSet(...a); };

const { createStore } = await import('../src/journey/store.js');
const { STATES } = await import('../src/journey/debug/states.js');
const { default: hangar } = await import('../src/journey/screens/hangar/hangar.js');
const { default: settings } = await import('../src/journey/screens/settings/settings.js');
const { default: howto } = await import('../src/journey/screens/howto/howto.js');
const { default: unit } = await import('../src/journey/screens/unit/unit.js');

function rig(code = 'J03b') {
  const store = createStore({ initial: STATES[code].state });
  let subs = 0;
  const on = store.on.bind(store);
  store.on = (pick, fn) => { subs++; const off = on(pick, fn); return () => { subs--; off(); }; };
  const calls = [];
  const stage = new Proxy({}, { get: (_, k) => (...a) => { calls.push(k); return Promise.resolve('done'); } });
  const ctx = { store, stage, actions: { seen() {}, setLoadout: async () => ({ ok: true }), buy: async () => ({ ok: true }) }, router: { open: async () => true, back() {}, dialog: async () => null, stack: ['hangar'] }, toast() {}, battle() {}, close() {}, params: STATES[code].params ?? {} };
  return { store, ctx, subs: () => subs, calls };
}

for (const [name, module, code] of [['hangar', hangar], ['settings', settings], ['how to play', howto], ['the unit page', unit, 'J04g']]) {
  test(`${name}: opened and closed 20 times leaves no listener, subscription or timer behind`, () => {
    const r = rig(code);
    const cycle = () => {
      const screen = module.create(r.ctx);
      doc.body.append(screen.el);
      screen.mount?.(r.ctx.params);
      screen.refresh?.(r.store.get());
      screen.refresh?.(r.store.get());
      screen.unmount?.();
      screen.el.remove();
    };
    cycle(); // once made: what is made once for the page (the card, its Escape key) is there
    const before = { doc: count(doc), win: count(win), subs: r.subs(), timers };
    for (let i = 0; i < 20; i++) cycle();
    assert.deepEqual({ doc: count(doc), win: count(win), subs: r.subs(), timers }, before);
    assert.equal(r.subs(), 0, 'every store.on has its off');
  });
}

test('the hangar updates in place: a change of parts or the connection keeps the same buttons', () => {
  const r = rig();
  const screen = hangar.create(r.ctx);
  screen.refresh(r.store.get());
  const buttons = () => ['hangar-look', 'hangar-loadout', 'hangar-battle', 'hangar-menu'].map((c) => screen.el.querySelector(`.${c}`));
  const first = buttons();
  r.store.setPlayer({ ...r.store.get().player, rev: 2, parts: 5000, news: { loadout: true, look: true } });
  screen.refresh(r.store.get());
  r.store.set({ conn: 'offline' });
  screen.refresh(r.store.get());
  assert.deepEqual(buttons(), first);
  assert.equal(screen.el.querySelector('.hangar-battle').children[0].querySelector('.plate')?.classList.contains('is-off') ?? true, true);
});
