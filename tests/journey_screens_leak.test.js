// Opening and closing the hangar's screens 20 times leaves nothing behind (#274): no store subscription, no listener on the document or
// the window, no timer. A small stand-in for the DOM is enough: the screens only build elements and add listeners.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
  insertBefore(c, at) { this.adopt(c); this.children.splice(at ? this.children.indexOf(at) : this.children.length, 0, c); }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  insertAdjacentHTML() {}
  remove() { this.parent?.children.splice(this.parent.children.indexOf(this), 1); this.parent = null; }
  contains(o) { return o === this || this.children.some((c) => c.contains?.(o)); }
  closest() { return null; } focus() {} blur() {} click() { for (const fn of this.listeners.get('click') ?? []) fn({ target: this }); }
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0 }; }
  match(sel) {
    if (sel.startsWith(':scope > ')) return false;
    if (/^[a-z]+$/.test(sel)) return this.tag === sel;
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
/** The first element under `el` with class `cls`. */
const find = (el, cls) => { for (const c of el.children ?? []) { if (c._cls?.has(cls)) return c; const d = find(c, cls); if (d) return d; } return null; };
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
const { default: look } = await import('../src/journey/screens/look/look.js');
const { default: search } = await import('../src/journey/screens/search/search.js');

globalThis.requestAnimationFrame ??= () => 1; // Your look measures its grid once it is on screen: nothing is on screen here

function rig(code = 'J03b') {
  const store = createStore({ initial: STATES[code].state });
  let subs = 0;
  const on = store.on.bind(store);
  store.on = (pick, fn) => { subs++; const off = on(pick, fn); return () => { subs--; off(); }; };
  const calls = [];
  const offs = { made: 0, called: 0 }; // on() and turnable() hand back an off(): each must be called by unmount
  const off = () => { offs.made++; let done = false; return () => { if (!done) { done = true; offs.called++; } }; };
  const stage = new Proxy({}, { get: (_, k) => (...a) => { calls.push(k); return k === 'on' || k === 'turnable' || k === 'cards' ? off() : Promise.resolve('done'); } });
  const ctx = { store, stage, actions: { seen() {}, setLoadout: async () => ({ ok: true }), buyLook: async () => ({ ok: true }) }, router: { open: async () => true, back() {}, dialog: async () => null, stack: ['hangar'] }, toast() {}, battle() {}, close() {}, params: STATES[code].params ?? {} };
  return { store, ctx, subs: () => subs, calls, offs };
}

for (const [name, module, code] of [['hangar', hangar], ['settings', settings], ['how to play', howto], ['the unit page', unit, 'J04g'], ['Your look', look, 'J05a']]) {
  test(`${name}: opened and closed 20 times leaves no listener, subscription or timer behind`, () => {
    const r = rig(code);
    const cycle = () => {
      const screen = module.create(r.ctx);
      doc.body.append(screen.el);
      screen.mount?.(r.ctx.params);
      if (module === unit || module === look) for (let i = 0; i < 30; i++) find(screen.el, 'j-handle').click(); // the panel out and in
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
    assert.equal(r.offs.called, r.offs.made, 'every off() the stage gave was called');
    if (module === unit) assert.ok(r.offs.made >= 21 * 3 && r.calls.filter((k) => k === 'frame').length >= 21 * 30, 'the panel slid');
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

test('the search shuts the roller door, opens it when the opponent is there and gives it back at the end (#407)', () => {
  for (const found of [false, true]) {
    const r = rig('J06');
    const said = [];
    r.ctx.stage = { door: (open, o) => said.push(['door', open, o.hold]), doorBack: (o) => said.push(['back', !!o?.now]) };
    const screen = search.create({ ...r.ctx, close() {} });
    screen.mount();
    screen.refresh(r.store.get());
    if (found) { r.store.set({ search: null, battle: STATES['J06-found'].state.battle }); screen.refresh(r.store.get()); }
    screen.unmount();
    assert.deepEqual(said, [['door', false, true], ...(found ? [['door', true, true]] : []), ['back', false]]);
  }
});

test('the unit page: Back and the handle are its only buttons; the panel slides out by a tap or a swipe, and Back leaves from both (#427)', () => {
  const r = rig('J04g');
  const frames = [];
  const { stage } = r.ctx;
  let left = 0;
  r.ctx.router.back = () => { left++; };
  r.ctx.stage = new Proxy(stage, { get: (t, k) => (k === 'frame' ? (name) => frames.push(name) : t[k]) });
  const screen = unit.create(r.ctx);
  doc.body.append(screen.el);
  screen.mount(r.ctx.params);
  const all = []; const walk = (x) => { if (x.tag === 'button') all.push(x); for (const c of x.children ?? []) if (c?.children) walk(c); };
  walk(screen.el);
  const tabs = find(screen.el, 'un-tabs').children;
  assert.equal(all.filter((b) => !tabs.includes(b)).length, 2, 'Back and the handle');
  const handle = find(screen.el, 'j-handle'), box = find(screen.el, 'un-panel');
  const back = find(screen.el, 'un-back').children.find((x) => x.tag === 'button');
  const isOut = () => screen.el.classList.contains('is-out');
  assert.deepEqual([isOut(), screen.frame(), frames.length], [false, 'unit', 0]);
  handle.click();
  assert.deepEqual([isOut(), screen.frame(), box.inert], [true, 'full', true]);
  back.click();
  assert.equal(left, 1, 'Back leaves the page, also with the panel out');
  handle.click();
  assert.deepEqual([isOut(), box.inert], [false, false]);
  const swipe = (el, dx, dy = 0) => { const at = (t, x, y) => { for (const fn of el.listeners.get(t) ?? []) fn({ pointerId: 1, clientX: x, clientY: y, preventDefault() {}, stopPropagation() {} }); }; at('pointerdown', 500, 200); at('pointermove', 500 + dx, 200 + dy); at('pointerup', 500 + dx, 200 + dy); };
  swipe(box, 10); swipe(box, 40, 60); swipe(box, -60);
  assert.equal(isOut(), false, 'too short, too steep, the wrong way');
  swipe(box, 60);
  assert.equal(isOut(), true);
  swipe(handle, -60);
  assert.equal(isOut(), false);
  assert.deepEqual(frames, ['full', 'unit', 'full', 'unit']);
  screen.unmount();
  screen.el.remove();
});

test('what goes with a sliding panel has class names of its own: one of journey.css hid the title of Your look (#427)', () => {
  const css = readFileSync(new URL('../src/journey/journey.css', import.meta.url), 'utf8');
  for (const name of ['j-slide', 'j-goes', 'j-handle']) assert.ok(!new RegExp(`\\.${name}\\b`).test(css), name);
});

test('Your look: the panel slides out like the unit page\'s, Back stays, and a preview is still there after it (#427)', () => {
  const r = rig('J05c');
  const frames = [];
  const { stage } = r.ctx;
  let left = 0;
  r.ctx.router.back = () => { left++; };
  r.ctx.stage = new Proxy(stage, { get: (t, k) => (k === 'frame' ? (name) => frames.push(name) : t[k]) });
  const screen = look.create(r.ctx);
  doc.body.append(screen.el);
  screen.mount(r.ctx.params);
  const gone = ['look-panel', 'look-title', 'look-status', 'look-units'].map((c) => find(screen.el, c));
  const line = find(screen.el, 'look-line').textContent;
  assert.deepEqual([screen.frame(), frames.length, ...gone.map((x) => !!x.inert)], ['look', 0, false, false, false, false]);
  const handle = find(screen.el, 'j-handle');
  handle.click();
  assert.deepEqual([screen.frame(), handle.getAttribute('aria-label'), ...gone.map((x) => x.inert)], ['full', 'Show the looks', true, true, true, true]);
  find(screen.el, 'look-back').children.find((x) => x.tag === 'button').click();
  assert.equal(left, 1, 'Back leaves the screen, also with the panel out');
  handle.click();
  assert.deepEqual([screen.frame(), ...gone.map((x) => x.inert)], ['look', false, false, false, false]);
  assert.equal(find(screen.el, 'look-line').textContent, line, 'the locked look is still the one looked at');
  assert.deepEqual(frames, ['full', 'look']);
  screen.unmount();
  screen.el.remove();
});

test('Your look: a camo still being bought when the player goes back draws, sounds and says nothing', async () => {
  const r = rig('J05r');
  let toasts = 0, release;
  r.ctx.router.dialog = async () => 'yes';
  r.ctx.toast = () => { toasts++; };
  r.ctx.actions.buyLook = () => new Promise((done) => { release = done; });
  const screen = look.create(r.ctx);
  doc.body.append(screen.el);
  screen.mount(r.ctx.params);
  find(screen.el, 'un-plate').click(); // Buy, the question says yes, look.buy is on its way
  for (let i = 0; i < 5; i++) await null;
  assert.equal(typeof release, 'function', 'the purchase was asked');
  screen.unmount();
  screen.el.remove();
  release({ ok: false, error: 'server' });
  for (let i = 0; i < 5; i++) await null;
  assert.equal(toasts, 0);
});

test('the unit page: PUT IN LOADOUT is one tap into the first free place; with six the loadout opens with the unit chosen (J04e, J04s)', () => {
  const press = (loadout, over = {}) => {
    const r = rig('J04e'), saved = [], opened = [], said = [];
    r.store.set({ ...over, player: { ...r.store.get().player, loadout } });
    r.ctx.actions.setLoadout = async (row) => { saved.push(row); r.store.set({ player: { ...r.store.get().player, loadout: row } }); };
    r.ctx.router.open = async (...a) => { opened.push(a); return true; };
    r.ctx.toast = (x) => said.push(x);
    const screen = unit.create(r.ctx);
    doc.body.append(screen.el);
    screen.mount(r.ctx.params);
    const plate = find(screen.el, 'un-plate');
    plate.click(); plate.click(); // also a double tap: once
    screen.refresh(r.store.get());
    const left = !!find(screen.el, 'un-plate');
    screen.unmount(); screen.el.remove();
    return { saved, opened, said, left };
  };
  assert.deepEqual(press(['buggy', null, 'light', null, null, null]), { saved: [['buggy', 'heavy', 'light', null, null, null]], opened: [], said: [], left: false });
  assert.deepEqual(press(Array(6).fill(null)).saved, [['heavy', null, null, null, null, null]], 'an empty loadout');
  const full = press(['buggy', 'mortar', 'lynx', 'light', 'breaker', 'laser']);
  assert.deepEqual([full.saved, full.opened[0][0], full.opened[0][1].pending, full.opened[0][1].put, full.left], [[], 'loadout', 'heavy', true, true]);
  const off = press(['buggy', null, null, null, null, null], { conn: 'offline' });
  assert.deepEqual([off.saved, off.opened, off.said[0]], [[], [], 'No connection. This needs the server.']);
});

test('your look: a locked look is shown and never sent; leaving puts the worn one and the bays back (#322)', async () => {
  const { default: look } = await import('../src/journey/screens/look/look.js');
  globalThis.requestAnimationFrame = () => 1;
  const r = rig('J05a');
  const { player } = r.store.get();
  const shown = { look: null, parked: null, kind: player.loadout[0] }, sent = [];
  let offs = 0;
  r.ctx.stage = {
    get kind() { return shown.kind; }, preloadStickers() {}, setFlag() {}, turnable: () => () => {}, on: () => () => { offs++; },
    setLook(l) { shown.look = l; }, setParked(p) { shown.parked = p; }, show(kind) { shown.kind = kind; }, cards: (kinds, l) => { shown.cards = [kinds, l]; return () => {}; },
  };
  r.ctx.actions.setLook = (l) => { sent.push(l); };
  const screen = look.create(r.ctx);
  doc.body.append(screen.el);
  screen.mount({});
  const worn = { sticker: player.sticker, camo: player.camo }, own = player.loadout.filter(Boolean);
  assert.deepEqual(shown.look, worn);
  find(find(screen.el, 'look-grid'), 'is-locked').click();
  assert.notEqual(shown.look.sticker, worn.sticker);
  assert.equal(shown.look.camo, worn.camo);
  assert.deepEqual(shown.cards, [own, shown.look], 'the cards show it too');
  assert.deepEqual(sent, []);
  const cards = find(screen.el, 'look-units').children;
  assert.equal(cards.length, own.length);
  cards[1].click();
  assert.equal(shown.kind, own[1]);
  screen.unmount();
  screen.el.remove();
  assert.deepEqual(shown.look, worn);
  assert.deepEqual(shown.parked, own.filter((k) => k !== own[1]).slice(0, 5), 'the unit on the turntable stands in no bay');
  assert.deepEqual(sent, []);
  assert.equal(r.subs(), 0);
  assert.equal(offs, 1);
  delete globalThis.requestAnimationFrame;
});

test('the clang of PUT IN LOADOUT comes with the answer, not with the tap; a unit that is off says so (#487, #480)', async () => {
  const { default: stop } = await import('../src/journey/screens/road/stop.js');
  const { createActions } = await import('../src/journey/actions.js');
  const { NONE } = await import('../src/journey/switches.js');
  const settle = async () => { for (let i = 0; i < 20; i++) await null; };
  for (const [module, code, cls, kind] of [[unit, 'J04e', 'un-plate', 'heavy'], [stop, 'J05p', 'road-act', 'airdefence']]) for (const off of [false, true]) for (const answer of ['ok', 'timeout', 'left']) {
    const r = rig(code), said = [], waits = [], state = r.store.get();
    let clangs = 0;
    r.store.set({ switches: { ...NONE, off: off ? [kind] : [] }, player: { ...state.player, loadout: ['buggy', null, null, null, null, null] } });
    const link = { ask: (what) => (what === 'loadout.set' ? new Promise((done) => waits.push(done)) : Promise.resolve({ ok: false, error: 'timeout' })) };
    Object.assign(r.ctx, { actions: createActions({ store: r.store, link, onError: (e) => said.push(e) }), toast: (x) => said.push(x), sound: { graph: () => { clangs++; return null; } }, params: STATES[code].over?.params ?? STATES[code].params });
    const screen = module.create(r.ctx), name = `${code} ${off ? 'off' : 'on'} ${answer}`;
    screen.mount?.(r.ctx.params);
    screen.refresh(r.store.get());
    find(screen.el, cls).click();
    await settle();
    assert.deepEqual([waits.length, clangs, said], [1, 0, []], `${name}: asked`);
    if (answer === 'left') { if (module === stop) screen.back(); else screen.unmount(); }
    waits[0](answer === 'timeout' ? { ok: false, error: 'timeout' } : { ok: true, player: r.store.get().player });
    await settle();
    const line = { heavy: 'The Bison is in your loadout, off for now.', airdefence: 'The Mantis is in your loadout, off for now.' }[kind];
    assert.deepEqual([clangs, said], { ok: [1, off ? [line] : []], timeout: [0, ['timeout']], left: [0, []] }[answer], name);
    if (answer === 'timeout') { screen.refresh(r.store.get()); assert.ok(find(screen.el, cls), 'the button is back'); }
    if (module === unit && answer !== 'left') screen.unmount();
  }
});

test('BACK TO YOU comes when the player scrolled away from his place, and goes when he is back; a camo fills its tile with its pattern (J05z, J05ae, #487)', async () => {
  const { default: road } = await import('../src/journey/screens/road/road.js');
  const { STICKERS, CAMOS } = await import('../src/journey/data/looks.js');
  const frames = [], had = [globalThis.requestAnimationFrame, globalThis.ResizeObserver];
  globalThis.cancelAnimationFrame ??= () => {};
  let fit = null;
  globalThis.requestAnimationFrame = (fn) => frames.push(fn);
  globalThis.ResizeObserver = class { constructor(fn) { fit = fn; } observe() {} disconnect() {} };
  try {
    const r = rig('J05h');
    const screen = road.create({ ...r.ctx, params: {} }), scroll = find(screen.el, 'road-scroll'), back = find(screen.el, 'road-home');
    Object.assign(scroll, { clientWidth: 844, clientHeight: 336, scrollWidth: 60000, scrollLeft: 0, scrollTo({ left }) { this.scrollLeft = left; } });
    find(screen.el, 'road-pad').offsetLeft = 0;
    const scrolled = (to) => { scroll.scrollLeft = to; for (const fn of scroll.listeners.get('scroll')) fn(); for (let i = 0; i < 40 && frames.length; i++) frames.shift()(performance.now()); };
    screen.mount();
    screen.refresh(r.store.get());
    fit();
    const { home } = screen.place;
    assert.ok(home > 844, 'he is a good way along');
    assert.deepEqual([screen.place.side, back.attrs.hidden], [null, ''], 'he is in sight at first, and the button starts hidden');
    const tiles = [];
    const look = () => { const walk = (e) => { for (const c of e.children ?? []) { if (c._cls?.has('road-item')) tiles.push(c); else walk(c); } }; walk(scroll); };
    for (const [to, side] of [[home + 3000, 'left'], [home, null], [home - 844 * 1.5 < 0 ? 0 : home - 844 * 1.5, 'right'], [home, null]]) {
      scrolled(to);
      look();
      assert.deepEqual([back.hidden, back.hidden ? null : back.dataset.side], [side === null, side], `at ${to - home} from his place`);
    }
    // the tile of a stop that gives only a camo: the picture in it is the pattern of that camo
    const camos = tiles.filter((x) => find(x, 'is-camo'));
    assert.ok(camos.length > 0, 'one was on the way');
    for (const x of camos) {
      const picture = find(find(x, 'road-box'), 'road-cloth');
      assert.ok(picture && CAMOS.some((c) => picture.src === `assets/ui/journey/${c.file}`), picture?.src);
    }
    assert.ok(STICKERS.length);
    screen.unmount();
  } finally { [globalThis.requestAnimationFrame, globalThis.ResizeObserver] = had; }
  const css = readFileSync(new URL('../src/journey/screens/road/road.css', import.meta.url), 'utf8'), rule = (sel) => css.match(new RegExp(`(?:^|\\n)${sel.replaceAll('.', '\\.')} \\{([^}]*)\\}`))?.[1] ?? '';
  for (const sel of ['.is-small .road-cloth', '.road-window .road-cloth']) for (const want of ['left: 0', 'top: 0', 'width: 100%', 'height: 100%', 'object-fit: cover']) assert.ok(rule(sel).includes(want), `${sel}: ${want}`);
});
