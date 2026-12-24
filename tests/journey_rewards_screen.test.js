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
  querySelector(sel) { return all(this, sel.slice(1))[0] ?? null; } // '.class'
  replaceWith() {}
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
const { createActions } = await import('../src/journey/actions.js');
const { NONE } = await import('../src/journey/switches.js');
const { saveRow } = await import('../src/journey/screens/loadout/put.js');
const { STATES } = await import('../src/journey/debug/states.js');
const { default: rewards, NEXT_MS, LIT_MS, LOOK_MS, STAND_MS, PICTURES_MS, PANEL_MS, NARROW } = await import('../src/journey/screens/rewards/rewards.js');

const settle = async () => { for (let i = 0; i < 20; i++) await null; };

function open(t, code = 'J10a-count', edit = (state) => state, more = {}) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], saved = [], said = [], { over } = STATES[code], state = edit(STATES[code].state);
  const flow = { memo: () => ({ step: null, counted: false }), finish: () => calls.push('seen'), ...more };
  const router = { open: async (route, params) => { calls.push(route); opened.push(params); return true; } }, opened = [];
  const store = createStore({ initial: state }), actions = { setLoadout: async (row) => { saved.push(row); return { ok: true }; }, seen: () => calls.push('news') };
  const screen = rewards.create({ store, router, actions, toast: (x) => said.push(x), stage: null, close: () => calls.push('closed'), params: { ...over.params, step: 'count', flow } });
  screen.mount();
  const one = (cls) => all(screen.el, cls)[0];
  const button = (label) => all(screen.el, 'plate').find((p) => all(p, 'plate-label').some((l) => l.textContent === label || l.children.includes(label)));
  return { store, actions, saved, said, opened, screen, calls, button, cross: one('rw-close'), beside: one('rw-backdrop'), number: () => one('parts-number').textContent, lines: () => all(screen.el, 'rw-line').filter((l) => l._cls.has('is-in')).length, one };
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

test('a new rank comes before the hangar: by itself after the count, or at once with the cross; after it the hangar, not the panel again', async (t) => {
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
  await settle();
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
  await settle();
  assert.deepEqual([r.calls, r.opened, r.saved, r.screen.step], [['loadout'], [{ pending: 'atgm', put: true }], [], 'rank:6']);
  r.screen.refresh(r.store.get()); // back, no place taken
  assert.deepEqual([r.screen.step, r.said, !!r.button('Put in loadout')], ['rank:6', [], true]);
  r.button('Put in loadout').click();
  await settle();
  r.store.set({ player: { ...r.store.get().player, loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'atgm'] } });
  r.screen.refresh(r.store.get());
  await settle();
  assert.deepEqual([r.said, r.calls.slice(-2)], [['The Viper is in your loadout.'], ['seen', 'closed']]);
});

test('PUT IN LOADOUT without a connection says so and changes nothing', async (t) => {
  const r = open(t, 'J10c', (s) => ({ ...s, conn: 'offline' }));
  r.cross.click();
  r.button('Put in loadout').click();
  await settle();
  assert.deepEqual([r.saved, r.calls, r.said, r.screen.step], [[], [], ['No connection. This needs the server.'], 'rank:6']);
});

/** The real actions on a server whose answer to loadout.set comes when the test says so; every other ask gets `rest`. */
function slow(t, code = 'J10c', edit) {
  const r = open(t, code, edit), waits = [];
  const real = createActions({ store: r.store, onError: (error) => r.said.push(error), link: { ask: (what) => (what === 'loadout.set' ? new Promise((done) => waits.push(done)) : Promise.resolve({ ok: false, error: 'timeout' })) } });
  r.actions.setLoadout = real.setLoadout;
  r.cross.click();
  return { ...r, waits };
}

test('J10c says that the unit is in only when the server has it; a save that times out leaves the screen, with the message and the button (#487)', async (t) => {
  const r = slow(t), button = () => r.button('Put in loadout');
  button().click();
  await settle();
  assert.deepEqual([r.waits.length, r.said, r.calls, r.screen.step, button().disabled], [1, [], [], 'rank:6', true], 'asked: nothing is said yet');
  button().click(); // a second tap while it is asked
  await settle();
  assert.deepEqual([r.waits.length, r.said, r.calls], [1, [], []]);
  r.waits[0]({ ok: false, error: 'timeout' });
  await settle();
  assert.deepEqual([r.said, r.calls, r.screen.step, button().disabled, r.store.get().player.loadout.includes('atgm')], [['timeout'], [], 'rank:6', false, false]);
  button().click();
  await settle();
  r.waits[1]({ ok: true, player: { ...r.store.get().player } });
  await settle();
  assert.deepEqual([r.said, r.calls.slice(-2)], [['timeout', 'The Viper is in your loadout.'], ['seen', 'closed']]);
});

test('Later while the save is asked goes on; the answer takes nobody further', async (t) => {
  const r = slow(t);
  r.button('Put in loadout').click();
  r.button('Later').click();
  assert.deepEqual(r.calls, ['seen', 'closed']);
  r.waits[0]({ ok: true, player: { ...r.store.get().player } });
  await settle();
  assert.deepEqual(r.calls.filter((c) => c !== 'news'), ['seen', 'closed'], 'closed once');
});

test('a place taken in the full loadout (J04s): the rewards go on after the answer of that save, and stay when it fails', async (t) => {
  for (const ok of [true, false]) {
    const r = slow(t, 'J10c-full'), row = ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'atgm'];
    r.button('Put in loadout').click();
    await settle();
    saveRow(r.actions, row); // what loadout.js does with the tap on a place
    r.screen.refresh(r.store.get()); // and back at once
    await settle();
    assert.deepEqual([r.said, r.screen.step, r.button('Put in loadout').disabled], [[], 'rank:6', true]);
    r.waits[0](ok ? { ok: true, player: { ...r.store.get().player } } : { ok: false, error: 'timeout' });
    await settle();
    assert.deepEqual([r.said, r.calls.includes('closed'), r.button('Put in loadout').disabled], ok ? [['The Viper is in your loadout.'], true, false] : [['timeout'], false, false]);
    t.mock.timers.reset();
  }
});

test('a new unit that is switched off (#480) goes in all the same, and the line says that it is off', async (t) => {
  const r = open(t, 'J10c', (s) => ({ ...s, switches: { ...NONE, off: ['atgm'] } }));
  r.cross.click();
  r.button('Put in loadout').click();
  await settle();
  assert.deepEqual([r.saved.length, r.said, r.calls.slice(-1)], [1, ['The Viper is in your loadout, off for now.'], ['closed']]);
  t.mock.timers.reset();
  const full = open(t, 'J10c-full', (s) => ({ ...s, switches: { ...NONE, off: ['atgm'] } })); // by way of J04s
  full.cross.click();
  full.button('Put in loadout').click();
  await settle();
  full.store.set({ player: { ...full.store.get().player, loadout: ['buggy', 'light', 'heavy', 'breaker', 'lynx', 'atgm'] } });
  full.screen.refresh(full.store.get());
  await settle();
  assert.deepEqual([full.said, full.calls.slice(-1)], [['The Viper is in your loadout, off for now.'], ['closed']]);
});

test('a tap beside the panel reaches the backdrop: what holds the panel covers the screen and lets it through', () => {
  const css = fs.readFileSync(new URL('../src/journey/screens/rewards/rewards.css', import.meta.url), 'utf8');
  assert.match(css, /\.rewards \.j-safe \{ pointer-events: none; \}/);
  assert.match(css, /\.rw-panel, \.rw-pane \{ pointer-events: auto; \}/);
});

test('a new look (#484) plays by itself after the count: sparks, the blast, he stands; two in turn; a rank comes when he has stood there a moment', (t) => {
  const r = open(t, 'J10s-count'), worn = () => { const f = r.store.get().figure; return `${f.look} ${f.moment}`; };
  assert.equal(worn(), '1 null', 'as he was, while it counts');
  r.beside.click();
  assert.equal(worn(), '1 lit');
  t.mock.timers.tick(LIT_MS); assert.equal(worn(), '2 blast');
  t.mock.timers.tick(LOOK_MS - LIT_MS); assert.equal(worn(), '2 lit');
  t.mock.timers.tick(LIT_MS); assert.equal(worn(), '3 blast');
  t.mock.timers.tick(LOOK_MS - LIT_MS); assert.equal(worn(), '3 stand');
  t.mock.timers.tick(10 * NEXT_MS); assert.deepEqual(r.calls, [], 'he stays until the player closes it');
  r.screen.unmount(); assert.equal(r.store.get().figure, null, 'the hangar shows his own again');
  t.mock.timers.reset();
  const up = open(t, 'J10v-count');
  up.beside.click();
  t.mock.timers.tick(LIT_MS); t.mock.timers.tick(LOOK_MS - LIT_MS);
  assert.equal(up.screen.step, 'count');
  t.mock.timers.tick(STAND_MS); assert.equal(up.screen.step, 'rank:4');
});

test('a tap skips a new look, and closing never waits for it (#484)', (t) => {
  const r = open(t, 'J10s-count');
  r.beside.click(); r.beside.click();
  assert.deepEqual([r.store.get().figure.look, r.store.get().figure.moment, r.calls], [3, null, []], 'the first tap ends the count, the next one the change');
  r.beside.click();
  assert.deepEqual(r.calls, ['seen', 'closed']);
  t.mock.timers.reset();
  const x = open(t, 'J10s-count');
  x.beside.click(); x.cross.click();
  assert.deepEqual(x.calls, ['seen', 'closed']);
  t.mock.timers.reset();
  const up = open(t, 'J10v-count');
  up.beside.click(); up.cross.click();
  assert.equal(up.screen.step, 'rank:4', 'the cross goes on to the rank at once');
});

test('a new look waits for its pictures, at most a moment; closing or a tap meanwhile plays nothing any more (#484)', async (t) => {
  let here;
  const waits = () => open(t, 'J10s-count', undefined, { pictures: () => new Promise((done) => { here = done; }) }), worn = (r) => r.store.get().figure?.moment;
  const a = waits(); a.beside.click();
  assert.equal(worn(a), null);
  here(); await null;
  assert.equal(worn(a), 'lit');
  t.mock.timers.tick(LIT_MS); assert.equal(worn(a), 'blast', 'once, not twice');
  t.mock.timers.reset();
  const b = waits(); b.beside.click();
  t.mock.timers.tick(PICTURES_MS); assert.equal(worn(b), 'lit', 'too slow: it goes on without');
  here(); await null;
  t.mock.timers.tick(LIT_MS); assert.equal(worn(b), 'blast');
  t.mock.timers.reset();
  const c = waits(); c.beside.click(); c.beside.click();
  here(); await null;
  assert.deepEqual([c.store.get().figure.look, worn(c)], [3, null], 'skipped: he stands');
});

/** As `open`, on a screen of 667 px. */
function narrow(t, code, more) {
  const wide = globalThis.matchMedia;
  globalThis.matchMedia = (q) => ({ matches: q === NARROW });
  t.after(() => { globalThis.matchMedia = wide; });
  const r = open(t, code, undefined, more), worn = () => { const f = r.store.get().figure; return `${f.look} ${f.moment}`; };
  return { ...r, worn, panel: () => !r.one('rw-earned').hidden };
}

test('on a narrow screen he changes first, alone; the panel comes 0.4 s after the last look, filled in (J10aa to J10ac)', (t) => {
  const r = narrow(t, 'J10s-count');
  assert.deepEqual([r.worn(), r.panel(), r.store.get().figure.over], ['1 lit', false, true], 'from the first moment, no count');
  t.mock.timers.tick(LIT_MS); assert.equal(r.worn(), '2 blast');
  t.mock.timers.tick(LOOK_MS - LIT_MS); assert.equal(r.worn(), '2 lit');
  t.mock.timers.tick(LIT_MS); t.mock.timers.tick(LOOK_MS - LIT_MS);
  assert.deepEqual([r.worn(), r.panel()], ['3 stand', false]);
  t.mock.timers.tick(PANEL_MS - 1); assert.equal(r.panel(), false);
  t.mock.timers.tick(1); assert.deepEqual([r.panel(), r.lines(), r.worn()], [true, 4, '3 stand']);
  t.mock.timers.tick(10 * NEXT_MS); assert.deepEqual(r.calls, []);
  r.beside.click(); assert.deepEqual(r.calls, ['seen', 'closed']);
});

test('on a narrow screen a tap skips to the panel and does nothing else; a new rank comes after it; without a new look all is as on a wide one', (t) => {
  for (const ms of [0, LIT_MS, LOOK_MS * 2 + 10]) { // while it plays, and while he stands and the panel is not there yet
    const r = narrow(t, 'J10s-count');
    for (let left = ms; left > 0; left -= 10) t.mock.timers.tick(10);
    assert.equal(r.panel(), false);
    r.beside.click();
    assert.deepEqual([r.panel(), r.worn(), r.calls], [true, '3 null', []], `after ${ms}`);
    t.mock.timers.tick(10 * NEXT_MS); assert.deepEqual([r.worn(), r.calls], ['3 null', []]);
    t.mock.timers.reset();
  }
  const up = narrow(t, 'J10v-count');
  t.mock.timers.tick(LIT_MS); t.mock.timers.tick(LOOK_MS - LIT_MS);
  t.mock.timers.tick(PANEL_MS - 1); assert.deepEqual([up.screen.step, up.panel()], ['count', false]);
  t.mock.timers.tick(1); assert.deepEqual([up.screen.step, up.panel(), up.lines()], ['count', true, 4], 'what he earned first');
  t.mock.timers.tick(NEXT_MS - 1); assert.equal(up.screen.step, 'count');
  t.mock.timers.tick(1); assert.deepEqual([up.screen.step, up.panel()], ['rank:4', false]);
  t.mock.timers.reset();
  const tapped = narrow(t, 'J10v-count'); tapped.beside.click(); assert.deepEqual([tapped.screen.step, tapped.panel()], ['count', true], 'one tap: the panel');
  tapped.beside.click(); assert.deepEqual([tapped.screen.step, tapped.calls], ['rank:4', []], 'the next one: the rank');
  t.mock.timers.tick(10 * NEXT_MS); assert.equal(tapped.screen.step, 'rank:4');
  t.mock.timers.reset();
  const back = narrow(t, 'J10s-count'); assert.equal(back.screen.back(), false); assert.deepEqual(back.calls, ['seen'], 'closing never waits');
  t.mock.timers.reset();
  const none = narrow(t, 'J10a-count'); assert.deepEqual([none.panel(), none.lines(), none.store.get().figure ?? null], [true, 0, null]);
});
