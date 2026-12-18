import test from 'node:test';
import assert from 'node:assert/strict';
import { createRouter } from '../src/journey/router.js';

/** A browser's history: go() and back() arrive later, as popstate; a user's back is the same call. */
function fakeHistory() {
  let list = [null], at = 0, pop = () => {};
  const move = (n) => setTimeout(() => { const to = at + n; if (to < 0 || to >= list.length) { h.left = to < 0; return; } at = to; pop(list[at]); });
  const h = {
    left: false,
    pushState(s) { list = [...list.slice(0, at + 1), s]; at++; },
    replaceState(s) { list[at] = s; },
    go: move, back: () => move(-1), forward: () => move(1),
    onPop(fn) { pop = fn; },
    get state() { return list[at]; }, get length() { return list.length; }, get at() { return at; },
  };
  return h;
}
const settle = () => new Promise((r) => setTimeout(r, 15));

function setup(over = {}) {
  const history = over.history ?? fakeHistory(), log = [], shown = new Set(), errors = [];
  const kinds = { ask: 'dialog', ask2: 'dialog', settings: 'sheet' };
  const screens = {};
  const load = over.load ?? (async (route) => ({
    route, kind: kinds[route] ?? 'screen',
    create(ctx) {
      screens[route] = { ctx, el: route, mount: (p) => log.push(`mount ${route} ${JSON.stringify(p)}`), unmount: () => log.push(`unmount ${route}`), back: over.back?.[route], keepsBack: over.keeps?.[route], refresh() {} };
      return screens[route];
    },
  }));
  const view = { add() {}, show: (e, top) => { e.hidden = false; shown.add(e.route); e.top = top; }, hide: (e) => { e.hidden = true; shown.delete(e.route); }, remove: (e) => shown.delete(e.route) };
  const router = createRouter({ history, onPop: history.onPop, load, view, onError: (err, route, part) => errors.push(`${route} ${part}`) });
  return { history, log, shown, screens, router, errors };
}

test('back goes one step up, by the button on the screen and by the browser\'s or Android\'s', async () => {
  const { router, history, shown } = setup();
  await router.start('hangar');
  await router.open('loadout');
  await router.open('unit', { kind: 'lynx' });
  assert.deepEqual(router.stack, ['hangar', 'loadout', 'unit']);
  assert.deepEqual([...shown], ['unit']);
  router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'loadout']);
  history.back(); await settle(); // the phone's own back button
  assert.deepEqual(router.stack, ['hangar']);
  assert.deepEqual([...shown], ['hangar']);
  assert.equal(history.at, 0);
  history.back(); await settle();
  assert.equal(history.left, true, 'in the hangar, back leaves the page');
});

test('a dialog closes first and answers null', async () => {
  const { router, history, shown } = setup();
  await router.start('hangar');
  await router.open('unit');
  const answer = router.dialog('ask'); await settle();
  assert.deepEqual([...shown].sort(), ['ask', 'unit'], 'the screen stays in sight under it');
  history.back(); await settle();
  assert.equal(await answer, null);
  assert.deepEqual(router.stack, ['hangar', 'unit']);
});

test('a dialog answers through close, and the history is right after it', async () => {
  const { router, history, screens } = setup();
  await router.start('hangar');
  const answer = router.dialog('ask'); await settle();
  screens.ask.ctx.close('buy');
  assert.equal(await answer, 'buy');
  await router.open('unit'); // at once: waits for the history's own step back
  assert.deepEqual(router.stack, ['hangar', 'unit']);
  assert.equal(history.at, 1);
  assert.equal(history.length, 2);
});

test('one dialog at a time: a second takes the place of the first', async () => {
  const { router, history } = setup();
  await router.start('hangar');
  const first = router.dialog('ask'); await settle();
  router.dialog('ask2'); await settle();
  assert.equal(await first, null);
  assert.deepEqual(router.stack, ['hangar', 'ask2']);
  assert.equal(history.at, 1);
});

test('a screen can use back itself; the browser\'s history stays where it was', async () => {
  let placing = true;
  const { router, history } = setup({ back: { loadout: () => { const was = placing; placing = false; return was; } } });
  await router.start('hangar');
  await router.open('loadout');
  history.back(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'loadout']);
  assert.equal(history.at, 1);
  history.back(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
});

test('replace adds no step; home drops everything; forward goes nowhere', async () => {
  const { router, history, log } = setup();
  await router.start('start');
  await router.open('unit', { kind: 'lynx' });
  await router.replace('unit', { kind: 'light' });
  assert.equal(history.at, 1);
  assert.ok(log.includes('unmount unit'));
  await router.open('look');
  await router.home(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
  history.forward(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
});

test('two quick taps on back go one step', async () => {
  const { router, screens } = setup();
  await router.start('hangar');
  await router.open('loadout');
  await router.open('unit');
  screens.unit.ctx.close(); router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'loadout']);
});

test('two taps on back in one tick go one step; the next tap works again', async () => {
  const { router, history } = setup();
  await router.start('hangar');
  await router.open('loadout');
  await router.open('unit');
  router.back(); router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'loadout']);
  assert.equal(history.at, 1);
  router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
});

test('open, back and open in one tick: the last one is there', async () => {
  const { router, history, shown } = setup();
  await router.start('hangar');
  router.open('loadout'); router.back(); router.open('unit'); await settle();
  assert.deepEqual(router.stack, ['hangar', 'unit']);
  assert.deepEqual([...shown], ['unit']);
  assert.equal(history.at, 1);
});

test('a dialog, a replace or home right after back does not get lost', async () => {
  const at = async (act) => {
    const s = setup();
    await s.router.start('hangar');
    await s.router.open('loadout');
    await s.router.open('unit');
    s.router.back(); act(s); await settle();
    assert.equal(s.history.at, s.router.stack.length - 1, 'the history is where the stack is');
    return s.router.stack;
  };
  assert.deepEqual(await at(({ router }) => { router.dialog('ask'); }), ['hangar', 'loadout', 'ask']);
  assert.deepEqual(await at(({ router }) => { router.replace('look'); }), ['hangar', 'look']);
  assert.deepEqual(await at(({ router }) => { router.home(); }), ['hangar']);
  assert.deepEqual(await at(({ screens }) => { screens.unit.ctx.close(); }), ['hangar', 'loadout'], 'back and close are the same step');
  assert.deepEqual(await at(({ router }) => { router.home(); router.open('look'); }), ['hangar', 'look']);
});

test('back twice by the phone while the router moves the history itself: both count', async () => {
  const { router, history, screens } = setup();
  await router.start('hangar');
  await router.open('loadout');
  router.dialog('ask'); await settle();
  screens.ask.ctx.close(); history.back(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
  await router.open('unit');
  assert.deepEqual(router.stack, ['hangar', 'unit']);
});

test('the same screen on top or still loading is not opened again; with other params it is', async () => {
  let release;
  const make = (route) => ({ route, kind: 'screen', create: () => ({ el: route }) });
  const { router, history } = setup({ load: (route) => (route === 'slow' ? new Promise((r) => { release = () => r(make(route)); }) : Promise.resolve(make(route))) });
  await router.start('hangar');
  await router.open('hangar');
  assert.deepEqual(router.stack, ['hangar']);
  const taps = [router.open('slow', { kind: 'lynx' }), router.open('slow', { kind: 'lynx' })];
  await settle(); release();
  assert.deepEqual(await Promise.all(taps), [true, true], 'the second tap answers with the first');
  assert.deepEqual(router.stack, ['hangar', 'slow']);
  assert.equal(await router.open('slow', { kind: 'lynx' }), true);
  assert.equal(history.at, 1);
  await router.open('unit', { kind: 'lynx' });
  await router.open('unit', { kind: 'light' });
  assert.deepEqual(router.stack, ['hangar', 'slow', 'unit', 'unit']);
  router.back(); router.open('unit', { kind: 'light' }); await settle();
  assert.equal(router.stack.length, 4, 'closed first, so it opens again');
});

test('after a reload two screens deep the first back in the hangar leaves the page', async () => {
  const history = fakeHistory();
  const before = setup({ history });
  await before.router.start('hangar');
  await before.router.open('loadout');
  await before.router.open('unit');
  assert.equal(history.at, 2);
  const { router } = setup({ history }); // a new page on the same history: the browser keeps it over a reload
  await router.start('hangar'); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
  await router.open('look');
  assert.equal(history.length, 2, 'the old steps are gone');
  router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar']);
  history.back(); await settle();
  assert.equal(history.left, true);
});

test('after a reload a tap before the history is back waits for it; a history that does not move holds nothing up', async () => {
  const history = fakeHistory();
  const before = setup({ history });
  await before.router.start('hangar');
  await before.router.open('loadout');
  const { router } = setup({ history });
  router.start('hangar'); router.open('unit'); await settle();
  assert.deepEqual(router.stack, ['hangar', 'unit']);
  assert.equal(history.at, 1);
  const stiff = { state: { tanky: 3 }, pushState() {}, replaceState(s) { this.state = s; }, go() {}, back() {} };
  const other = createRouter({ history: stiff, onPop() {}, load: async (route) => ({ route, create: () => ({ el: route }) }), view: { add() {}, show() {}, hide() {}, remove() {} }, rewindMs: 10 });
  await other.start('hangar');
  assert.equal(await other.open('unit'), true);
  assert.deepEqual(stiff.state, { tanky: 0 });
});

test('back while a screen still loads: it never shows; files that cannot be had leave no step', async () => {
  let release;
  const make = (route) => ({ route, kind: 'screen', create: () => ({ el: route }) });
  const { router, history, errors, shown } = setup({ load: (route) => (route === 'slow' ? new Promise((r) => { release = () => r(make(route)); }) : route === 'gone' ? Promise.reject(new Error('offline')) : Promise.resolve(make(route))) });
  await router.start('hangar');
  const opened = router.open('slow');
  await settle();
  assert.deepEqual([...shown], ['hangar'], 'the screen under it stays until it is there');
  history.back(); await settle();
  release();
  assert.equal(await opened, false);
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(await router.open('gone'), false); await settle();
  assert.deepEqual(errors, ['gone files']);
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
});

test('a screen that throws leaves no step and says that it is the screen', async () => {
  const { router, history, errors } = setup({ load: async (route) => ({ route, kind: 'screen', create() { if (route === 'bad') throw new Error('a fault'); return { el: route }; } }) });
  await router.start('hangar');
  assert.equal(await router.open('bad'), false); await settle();
  assert.deepEqual(errors, ['bad screen']);
  assert.deepEqual(router.stack, ['hangar']);
  assert.equal(history.at, 0);
});

test('every screen is unmounted once', async () => {
  const { router, log } = setup();
  await router.start('hangar');
  for (let i = 0; i < 20; i++) { await router.open('loadout'); router.back(); await settle(); }
  assert.equal(log.filter((l) => l.startsWith('mount loadout')).length, 20);
  assert.equal(log.filter((l) => l === 'unmount loadout').length, 20);
});

test('one navigation at a time: a tap on another screen while one is loading is ignored (#274)', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const { router, history } = setup({ load: async (route) => { if (route === 'loadout') await gate; return { route, kind: 'screen', create: () => ({ el: route }) }; } });
  await router.start('hangar');
  const first = router.open('loadout');
  assert.equal(await router.open('look'), false, 'taps on other buttons while it loads do nothing');
  const again = router.open('loadout'); // the same one: the same answer
  release();
  assert.equal(await first, true);
  assert.equal(await again, true);
  assert.deepEqual(router.stack, ['hangar', 'loadout']);
  assert.equal(history.length, 2, 'one history entry');
  assert.equal(await router.open('look'), true, 'after it is up the next opens');
});

test('a dialog with keepsBack deals with back itself (J03f stays, #283); without it back closes the dialog', async () => {
  const { router, history, shown } = setup({ back: { ask: () => true }, keeps: { ask: true } });
  await router.start('hangar');
  let answered = 'open';
  router.dialog('ask').then((a) => { answered = a; }); await settle();
  history.back(); await settle();
  assert.deepEqual([router.stack, answered], [['hangar', 'ask'], 'open']);
  assert.ok(shown.has('ask'));
  router.back(); await settle();
  assert.deepEqual(router.stack, ['hangar', 'ask'], 'the button on the screen too');
  router.back({ force: true }); await settle();
  assert.deepEqual([router.stack, answered], [['hangar'], null], 'the page itself closes it');
  const plain = setup({ back: { ask: () => true } });
  await plain.router.start('hangar');
  const a = plain.router.dialog('ask'); await settle();
  plain.history.back(); await settle();
  assert.equal(await a, null);
});
