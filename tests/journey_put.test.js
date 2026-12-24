// PUT IN LOADOUT on a stop of the Tour of Duty and on the unit page (#493): a double tap, a save whose answer is lost, and the line it says.
// The screens are the real ones, on a small stand-in for the DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = new Map(); this.style = { setProperty() {}, removeProperty() {} }; this.dataset = {}; this.hidden = false; this._cls = new Set(); this.textContent = ''; this.innerHTML = ''; this.offsetHeight = 18; }
  get classList() { const s = this._cls; return { add: (...c) => c.forEach((x) => s.add(x)), remove: (...c) => c.forEach((x) => s.delete(x)), contains: (c) => s.has(c), toggle: (c, on) => { if (on ?? !s.has(c)) s.add(c); else s.delete(c); return s.has(c); } }; }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._cls].join(' '); }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'class') this.className = v; }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  addEventListener(t, fn) { if (!this.listeners.has(t)) this.listeners.set(t, new Set()); this.listeners.get(t).add(fn); }
  removeEventListener(t, fn) { this.listeners.get(t)?.delete(fn); }
  append(...c) { this.children.push(...c.map((x) => (typeof x === 'string' ? Object.assign(new El('#text'), { textContent: x }) : x))); }
  prepend(...c) { this.append(...c); }
  before() {} insertBefore(c) { this.append(c); } insertAdjacentHTML() {} remove() {} focus() {} blur() {} closest() { return null; } contains() { return false; }
  replaceChildren(...c) { this.children = []; this.append(...c); }
  click() { for (const fn of this.listeners.get('click') ?? []) fn({ target: this }); this.onclick?.({ target: this }); }
  getBoundingClientRect() { return { x: 0, y: 0, width: 0, height: 0 }; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
}
const find = (el, cls) => { for (const c of el.children ?? []) { if (c._cls?.has(cls)) return c; const d = find(c, cls); if (d) return d; } return null; };
const all = (el, out = []) => { for (const c of el.children ?? []) { out.push(c); all(c, out); } return out; };
const doc = new El('document');
Object.assign(doc, { createElement: (t) => new El(t), createElementNS: (n, t) => new El(t), body: new El('body'), documentElement: new El('html'), getElementById: () => null, activeElement: null });
const define = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
define('navigator', { userAgent: 'node' });
Object.assign(globalThis, {
  document: doc, window: new El('window'), screen: { width: 844, height: 390 }, location: { href: 'http://x/', search: '' },
  localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, matchMedia: () => ({ matches: false }),
  fetch: () => Promise.reject(new Error('offline')), addEventListener() {}, removeEventListener() {},
});
globalThis.requestAnimationFrame ??= () => 1;

const { createStore } = await import('../src/journey/store.js');
const { createActions } = await import('../src/journey/actions.js');
const { createFakeLink } = await import('../src/journey/debug/fake_link.js');
const { STATES } = await import('../src/journey/debug/states.js');
const { createWord } = await import('../src/ui/messages.js');
const { default: profile } = await import('../src/journey/screens/profile/profile.js');
const { default: stop } = await import('../src/journey/screens/road/stop.js');
const { default: unitPage } = await import('../src/journey/screens/unit/unit.js');

const UNIT = 'airdefence'; // what the Commander's stop gives (J05p)
const settle = () => new Promise((r) => setImmediate(r));

/** A page of the hangar with real actions, a made-up server and the real line. `answer(server)`: what loadout.set answers. */
function rig(t, answer = (server) => ({ ok: true, player: server.player })) {
  let clock = 1000;
  t.mock.method(performance, 'now', () => clock);
  const store = createStore({ initial: structuredClone(STATES.J05p.state) });
  const server = { player: structuredClone(store.get().player), saves: 0 };
  const link = createFakeLink({
    'loadout.set': ({ loadout }) => { server.saves++; server.player = { ...server.player, rev: server.player.rev + 1, loadout }; return answer(server); },
    'player.get': () => ({ ok: true, player: server.player }),
  });
  const notes = new El('div'), toast = createWord(notes, { doc }), line = notes.children[0];
  const actions = createActions({ store, link, onError: (error) => toast(error) });
  const seen = { closed: [], opened: [] };
  const router = { open: async (route) => { seen.opened.push(route); return true; }, back() {}, stack: ['hangar'] };
  const stage = new Proxy({}, { get: (_, k) => () => (k === 'on' || k === 'turnable' || k === 'cards' ? () => {} : Promise.resolve('done')) });
  const open = (screen, params) => {
    const s = screen.create({ store, router, actions, toast, stage, params, close: (a) => seen.closed.push(a) });
    s.refresh?.(store.get());
    s.mount?.();
    store.on((x) => x, () => s.refresh?.(store.get()));
    t.after(() => s.unmount?.());
    return s;
  };
  const button = (page, text) => all(page.el).find((e) => e.tag === 'button' && all(e).concat(e).some((x) => x.textContent === text));
  const inRow = () => store.get().player.loadout.includes(UNIT);
  const error = () => (line.hidden ? null : line.words.textContent);
  return { store, server, link, seen, open, button, inRow, error, wait: (ms) => { clock += ms; } };
}

const onStop = () => [stop, structuredClone(STATES.J05p.over.params)];
const onUnit = () => [unitPage, { kind: UNIT }];

test('two taps within 400 ms put the unit in once and leave the player on the stop page; a later tap opens the loadout', async (t) => {
  const r = rig(t), page = r.open(...onStop());
  r.button(page, 'Put in loadout').click();
  r.wait(150);
  r.button(page, 'To the loadout').click(); // drawn at once, in the same place
  r.wait(240);
  r.button(page, 'To the loadout').click();
  await settle();
  assert.deepEqual([r.server.saves, r.inRow(), r.seen.closed], [1, true, []]);
  r.wait(400);
  r.button(page, 'To the loadout').click();
  assert.deepEqual(r.seen.closed, [{ route: 'loadout', params: undefined }]);
});

for (const [where, page] of [['the stop page', onStop], ['the unit page', onUnit]]) {
  for (const lost of ['timeout', 'server']) {
    test(`${where}: the answer of a save that worked is lost (${lost}): no error stays once the unit is in`, async (t) => {
      const r = rig(t, () => ({ ok: false, error: lost })), p = r.open(...page());
      r.button(p, 'Put in loadout').click();
      for (let i = 0; i < 4; i++) await settle();
      assert.deepEqual([r.inRow(), r.error()], [true, null]);
    });
  }
  test(`${where}: the connection is lost before the answer: the line goes when the unit shows to be in`, async (t) => {
    const r = rig(t, () => ({ ok: false, error: 'offline' })), p = r.open(...page());
    r.button(p, 'Put in loadout').click();
    for (let i = 0; i < 4; i++) await settle();
    assert.equal(r.error(), 'offline');
    r.store.setPlayer(r.server.player); // the welcome after the new connection
    assert.deepEqual([r.inRow(), r.error()], [true, null]);
  });
  test(`${where}: a save that did not work keeps its error`, async (t) => {
    const r = rig(t), before = r.server.player;
    r.link.answers['loadout.set'] = () => ({ ok: false, error: 'timeout' }); // it never arrived
    r.link.answers['player.get'] = () => ({ ok: true, player: before });
    const p = r.open(...page());
    r.button(p, 'Put in loadout').click();
    for (let i = 0; i < 4; i++) await settle();
    r.store.setPlayer({ ...before, rev: before.rev + 1, parts: before.parts + 1 }); // another change of the player
    assert.deepEqual([r.inRow(), r.error()], [false, 'timeout']);
  });
}

test('the line is taken away only by who said it: a newer line stays', () => {
  const notes = new El('div'), toast = createWord(notes, { doc }), line = notes.children[0];
  const hide = toast('The server did not answer. Try again.');
  const newer = toast('Your new link is ready.');
  hide();
  assert.deepEqual([line.hidden, line.words.textContent], [false, 'Your new link is ready.']);
  newer();
  assert.equal(line.hidden, true);
});

test('a call sign that does not fit its line is drawn smaller until it does (J05ai); a short one is left alone', (t) => {
  define('getComputedStyle', (el) => ({ fontSize: el.style.fontSize || '42px' }));
  t.after(() => { delete globalThis.getComputedStyle; });
  for (const [em, size] of [[8.2, '26px'], [4, '']]) { // the width of the name in its own letter size; its line is 219 px (667 x 375)
    const state = structuredClone(STATES['J05d-top'].state), store = createStore({ initial: state });
    const s = profile.create({ store, router: { open() {}, back() {} }, params: {} });
    const name = find(s.el, 'pf-name');
    Object.defineProperties(name, { clientWidth: { get: () => 219 }, scrollWidth: { get: () => Math.max(219, Math.ceil(parseFloat(name.style.fontSize || '42') * em)) } });
    s.refresh(store.get());
    assert.equal(name.style.fontSize ?? '', size);
    s.unmount();
  }
});

// The place of the line is CSS alone, which node cannot lay out: these keep the rules that give it its place. The pictures of #493 show what they do.
test('the line has a place of its own on a stop page (J05ah) and on the unit page (J04v)', () => {
  const rules = (file) => new Map([...fs.readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/^([^{}@\n][^{}\n]*?)\s*\{([^{}]*)\}/gm)].map(([, sel, body]) => [sel, body]));
  const road = rules('../src/journey/screens/road/road.css'), unit = rules('../src/journey/screens/unit/unit.css');
  const strip = road.get('#journey:has(.road-dialog:not([hidden])) .j-notes .msg');
  for (const part of [/\bbottom: 0;/, /\bleft: 0;/, /\bwidth: 100%;/]) assert.match(strip ?? '', part);
  assert.match(road.get('#journey:has(.road-dialog:not([hidden])):has(.j-notes .msg:not([hidden])) .road-goals') ?? '', /visibility: hidden/);
  const top = unit.get('#journey:has(.unit:not([hidden])) .j-notes .msg');
  for (const part of [/\btop: /, /\bbottom: auto;/, /max-width: [^;]*--side-w/, /left: [^;]*--side-w/]) assert.match(top ?? '', part);
});
