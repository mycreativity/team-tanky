import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tracking, platform, createAnalytics, trackBattles, WEBSITE_ID, UMAMI_HOST } from '../src/platform/analytics.js';

// A page with no DOM: a script element records its attributes; load()/fail() fire its handlers.
function page({ hostname = 'wolfram-valley.home.mycreativity.nl', capacitor } = {}) {
  const scripts = [], sent = [];
  const g = {
    location: { hostname }, Capacitor: capacitor,
    document: {
      createElement: () => ({ attrs: {}, setAttribute(k, v) { this.attrs[k] = v; } }),
      head: { append: (s) => scripts.push(s) },
    },
  };
  const umami = { track: (...a) => sent.push(a) };
  return { g, scripts, sent, load() { g.umami = umami; scripts[0].onload(); } };
}
const app = (p = 'android') => ({ isNativePlatform: () => true, getPlatform: () => p });

test('tracks on the live host and in the app, never on a dev localhost', () => {
  assert.equal(tracking({ location: { hostname: 'wolfram-valley.home.mycreativity.nl' } }), true);
  assert.equal(tracking({ location: { hostname: 'localhost' }, Capacitor: app() }), true); // the app serves from https://localhost
  assert.equal(tracking({ location: { hostname: 'localhost' } }), false);
  assert.equal(tracking({}), false);
  assert.equal(platform({ Capacitor: app('ios') }), 'ios');
  assert.equal(platform({ Capacitor: app() }), 'android');
  assert.equal(platform({}), 'web');
});

test('on a dev localhost nothing loads and calls are no-ops', () => {
  const p = page({ hostname: 'localhost' });
  const a = createAnalytics(p.g);
  a.screen('hangar'); a.event('battle-start', {});
  assert.equal(p.scripts.length, 0);
  assert.deepEqual(createAnalytics({}).screen('x'), undefined); // no document at all (node)
});

test('loads the script from code with the website id and no auto track', () => {
  const p = page();
  createAnalytics(p.g);
  const s = p.scripts[0];
  assert.equal(s.src, `${UMAMI_HOST}/script.js`);
  assert.equal(s.async, true);
  assert.equal(s.attrs['data-website-id'], WEBSITE_ID);
  assert.equal(s.attrs['data-auto-track'], 'false');
});

test('a screen is /screen/<route> with the platform; calls before the load wait for it', () => {
  const p = page();
  const a = createAnalytics(p.g);
  a.screen('hangar');
  assert.equal(p.sent.length, 0);
  p.load();
  assert.equal(p.sent.length, 1);
  const out = p.sent[0][0]({ url: '/', title: 'Wolfram Valley', hostname: 'x' });
  assert.deepEqual(out, { url: '/screen/hangar', title: 'hangar', hostname: 'x', data: { platform: 'web' } });
  a.screen(undefined);
  assert.equal(p.sent.length, 1);
});

test('an event carries its data and the platform (android app)', () => {
  const p = page({ hostname: 'localhost', capacitor: app() });
  const a = createAnalytics(p.g);
  p.load();
  a.event('battle-end', { mode: 'ai', result: 'win', duration: 90 });
  assert.deepEqual(p.sent[0], ['battle-end', { mode: 'ai', result: 'win', duration: 90, platform: 'android' }]);
});

test('a blocked script makes everything a silent no-op', () => {
  const p = page();
  const a = createAnalytics(p.g);
  a.screen('hangar');
  p.scripts[0].onerror();
  a.screen('settings'); a.event('x');
  assert.equal(p.sent.length, 0);
});

test('a throwing umami never reaches the game; the queue is capped', () => {
  const p = page();
  const a = createAnalytics(p.g);
  for (let i = 0; i < 50; i++) a.event('e');
  p.g.umami = { track: () => { throw new Error('boom'); } };
  assert.doesNotThrow(() => p.scripts[0].onload());
  assert.doesNotThrow(() => a.event('late'));
});

function fakeStore() {
  let state = { battle: null, results: [] };
  const ls = [];
  return {
    on(pick, fn) { ls.push({ pick, fn, last: pick(state) }); },
    set(p) { state = { ...state, ...p }; for (const l of ls) { const v = l.pick(state); if (v !== l.last) { l.last = v; l.fn(v); } } },
  };
}
const fakeStorage = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
const run = (id, vs, extra) => ({ id, ...(vs && { vs }), entered: vs !== null, level: 'valley_04', phase: 'running', ...extra });

test('trackBattles: start once, end once, a rematch (new id) counts again', () => {
  const st = fakeStore(), sent = [];
  trackBattles(st, fakeStorage(), (...a) => sent.push(a));
  st.set({ battle: run('a', 'computer', { difficulty: 'hard' }) });
  st.set({ battle: run('a', 'computer', { difficulty: 'hard', elapsed: 5 }) });
  st.set({ battle: null, results: [{ id: 'a', outcome: 'win', reason: 'buildings', seconds: 90 }] });
  st.set({ results: [{ id: 'a', outcome: 'win', reason: 'buildings', seconds: 90 }, { id: 'b', outcome: 'draw' }] });
  st.set({ battle: run('c') });
  assert.deepEqual(sent, [
    ['battle-start', { mode: 'ai', level: 'valley_04', difficulty: 'hard' }],
    ['battle-end', { mode: 'ai', result: 'win', duration: 90 }],
    ['battle-start', { mode: 'online', level: 'valley_04' }],
  ]);
});

test('trackBattles: a reload does not repeat the start and still sends the end; left; unknown mode sends nothing', () => {
  const storage = fakeStorage(), sent = [];
  const one = fakeStore();
  trackBattles(one, storage, (...a) => sent.push(a));
  one.set({ battle: run('a') });
  const two = fakeStore(); // the page reloaded
  trackBattles(two, storage, (...a) => sent.push(a));
  two.set({ battle: run('a') });
  two.set({ battle: run('x', null) }); // another device's battle, no vs
  two.set({ results: [{ id: 'a', outcome: 'loss', reason: 'left', seconds: 12 }, { id: 'x', outcome: 'win', seconds: 3 }] });
  assert.deepEqual(sent.map((a) => a[0]), ['battle-start', 'battle-end']);
  assert.deepEqual(sent[1][1], { mode: 'online', result: 'left', duration: 12 });
});

test('trackBattles: broken storage falls back to memory', () => {
  const st = fakeStore(), sent = [], bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
  trackBattles(st, bad, (...a) => sent.push(a));
  st.set({ battle: run('a') });
  st.set({ battle: run('a', { elapsed: 1 }) });
  assert.equal(sent.length, 1);
});
