// J05a to c (#275): the look screen's model, without DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { catalogOf, lookAt } from '../src/journey/data/progress.js';
import { createStore } from '../src/journey/store.js';
import { createActions } from '../src/journey/actions.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { view, tap, buyTap, question, stickersToPreload, earnedWords, lockedWords, afterBuy, shortLine, SAY, SAVED } from '../src/journey/screens/look/model.js';

const player = { rank: 4, sticker: 'wolf', camo: 'woodland', stickers: ['anchor', 'wolf', 'skull'], camos: ['woodland', 'desert'], stats: { battles: 3, won: 1, destroyed: 5 } };
const state = { player, conn: 'online' };

test('own looks first, then the locked ones in earn order; the count is real', () => {
  const v = view(state, { what: 'sticker' });
  assert.equal(v.count.have, 3);
  assert.equal(v.count.total, STICKERS.length);
  assert.deepEqual(v.tiles.slice(0, 3).map((t) => t.id), ['anchor', 'skull', 'wolf'], 'the start, a deed of 10 battles, 820 rank points');
  assert.ok(v.tiles.slice(3).every((t) => t.locked));
  // the locked ones in the order in which they come, the road and the deeds together
  const when = v.tiles.slice(3).map((t) => lookAt(STICKERS.find((s) => s.id === t.id), catalogOf()));
  assert.deepEqual(when, [...when].sort((a, b) => a - b));
  const moved = view({ ...state, catalog: { ...catalogOf(), stops: [{ id: 'eagle', points: 1 }] } }, { what: 'sticker' }).tiles;
  assert.ok(moved.findIndex((t) => t.id === 'eagle') < moved.findIndex((t) => t.id === 'chevrons'), 'a stop that moves in /admin moves its look');
  assert.equal(v.tiles.length, STICKERS.length);
  assert.deepEqual(v.tiles.filter((t) => t.selected).map((t) => t.id), ['wolf']);
  assert.equal(v.head.name, 'Wolf');
  assert.equal(v.head.locked, false);
  assert.equal(v.preview, false);
  assert.equal(v.status, SAVED);
  const c = view(state, { what: 'camo' });
  assert.equal(c.count.total, CAMOS.length);
  assert.equal(c.head.name, 'Woodland');
});

test('a tap on an own look puts it on; on a locked one it inspects, and the worn one gets a check', () => {
  assert.deepEqual(tap(state, { what: 'sticker' }, 'skull'), { look: { sticker: 'skull' }, inspect: null });
  assert.deepEqual(tap(state, { what: 'camo' }, 'desert'), { look: { camo: 'desert' }, inspect: null });
  assert.deepEqual(tap(state, { what: 'sticker' }, 'eagle'), { inspect: 'eagle' });
  assert.equal(tap(state, { what: 'sticker' }, 'nope'), null);
  assert.equal(tap({ player: null }, { what: 'sticker' }, 'wolf'), null);
  const v = view(state, { what: 'sticker', inspect: 'eagle' });
  assert.equal(v.head.name, 'Eagle');
  assert.equal(v.head.locked, true);
  assert.equal(v.head.line, 'On your Tour of Duty at 7\u00a0600 RP');
  assert.equal(v.preview, true);
  assert.equal(v.status, 'You keep wearing Wolf.');
  assert.deepEqual(v.look, { sticker: 'eagle', camo: 'woodland' }, 'the stage and the cards show the locked one, with the worn camo');
  assert.deepEqual(v.tiles.filter((t) => t.inspected).map((t) => t.id), ['eagle']);
  assert.deepEqual(v.tiles.filter((t) => t.chosen).map((t) => t.id), ['wolf']);
  assert.equal(v.tiles.some((t) => t.selected), false);
  // an own look or an unknown one is never inspected
  assert.equal(view(state, { what: 'sticker', inspect: 'skull' }).preview, false);
  assert.deepEqual(view(state, { what: 'sticker', inspect: 'skull' }).look, { sticker: 'wolf', camo: 'woodland' });
  assert.equal(view(state, { what: 'sticker', inspect: 'nope' }).head.name, 'Wolf');
});

test('the words say where a look came from and how a locked one opens', () => {
  const by = (get) => STICKERS.concat(CAMOS).find((l) => Object.keys(l.get)[0] === get);
  assert.equal(earnedWords(by('start')), 'Yours from the start');
  assert.equal(earnedWords(STICKERS.find((s) => s.id === 'wolf')), 'Earned on your Tour of Duty, 820 RP');
  assert.equal(earnedWords(CAMOS.find((c) => c.id === 'carbon')), 'Earned on your Tour of Duty, 8\u00a0000 RP');
  assert.equal(lockedWords(CAMOS.find((c) => c.id === 'carbon'), player), 'On your Tour of Duty at 8\u00a0000 RP');
  const deed = by('won');
  if (deed) {
    assert.match(lockedWords(deed, player), / · 1 of /);
  }
  assert.equal(typeof SAVED, 'string');
});

test('a card for every unit of the loadout, the one on the turntable chosen (#322)', () => {
  const units = (loadout, kind) => view({ ...state, player: { ...player, loadout } }, { what: 'camo', kind }).units;
  assert.deepEqual(units(['heavy', null, null, null, null, null], 'heavy'), [{ kind: 'heavy', name: 'Bison', selected: true }]);
  assert.deepEqual(units(['buggy', null, 'light', 'nope', null, null], 'light').map((u) => [u.kind, u.selected]), [['buggy', false], ['light', true]]);
  assert.equal(units(['buggy', 'mortar', 'lynx', 'light', null, null], 'lynx').length, 4);
  assert.equal(units(['buggy', 'mortar', 'lynx', 'light', 'heavy', 'howitzer'], 'lynx').length, 6);
  assert.deepEqual(view(state, {}).units, [], 'no loadout yet');
});

test('the stage preloads only the own, known stickers', () => {
  assert.deepEqual(stickersToPreload({ stickers: ['wolf', 'nope'] }), ['wolf']);
  assert.deepEqual(stickersToPreload(null), []);
  const veteran = stickersToPreload({ sticker: 'dragon', stickers: STICKERS.map((s) => s.id) });
  assert.deepEqual([veteran.length, veteran[0]], [12, 'dragon'], 'a veteran: the worn one first, never all 100');
});

// --- buying a camo (#472, J05r to J05v)

const COMMANDER = { ...player, rev: 1, rank: 7, rp: 2215, parts: 1240, lastParts: [90, 90, 90], stickers: ['anchor', 'wolf'], counts: { hqs: 3, wonWith: { buggy: 2 } }, loadout: ['heavy', null, null, null, null, null], units: ['heavy'], news: {} };
const at = (over = {}, extra = {}) => ({ player: { ...COMMANDER, ...over }, conn: 'online', catalog: catalogOf(), busy: null, ...extra });
const looking = (inspect) => ({ what: 'camo', inspect, kind: 'heavy' });

test('a camo for sale: yours, then what can be bought with its price, then the locked ones; the header and the plate say how', () => {
  const v = view(at(), looking('patchwork'));
  assert.deepEqual(v.tiles.slice(0, 6).map((t) => [t.id, t.price, t.locked]), [['woodland', null, false], ['desert', null, false], ['drybed', 150, false], ['patchwork', 300, false], ['burnt', 450, false], ['rattler', 650, false]]);
  assert.deepEqual([v.head.line, v.sale.mode, v.sale.label, v.preview], ['For sale for 300 parts', 'buy', 'Buy · 300', true]);
  const short = view(at({ parts: 60 }), looking('patchwork'));
  assert.deepEqual([short.head.line, short.sale.mode, short.sale.off], ['240 short: about 3 battles.', 'short', true]);
  const later = view(at(), looking('galaxy'));
  assert.deepEqual([later.head.line, later.sale.mode, later.sale.label], ['For sale for 3\u00a0300 parts, from Colonel', 'locked', 'Opens at Colonel']);
  assert.equal(later.tiles.find((t) => t.id === 'galaxy').locked, true);
  const own = view(at({ camos: ['woodland', 'desert', 'patchwork'], camo: 'patchwork' }), looking('patchwork'));
  assert.deepEqual([own.head.line, own.sale, own.preview], ['Bought for 300 parts', null, false]);
  assert.equal(view(at(), looking('zebra')).sale, null, 'a deed is not for sale');
  assert.equal(view(at(), { what: 'camo', inspect: null }).sale, null);
});

test('the question and the taps before buying a camo: once, not without a connection, and dull when there are too few parts', () => {
  assert.deepEqual(question(at(), 'patchwork'), { title: 'Buy Patchwork?', text: '300 parts. You keep 940. The Patchwork camo is yours for good, and your whole army wears it at once.', label: 'Buy · 300' });
  for (const id of ['galaxy', 'zebra', 'woodland', 'wolf', 'nope']) assert.equal(question(at(), id), null, id);
  assert.equal(question(at({ parts: 299 }), 'patchwork'), null);
  assert.deepEqual(buyTap(at(), looking('patchwork'), { button: 'main' }), { ask: 'camo_buy' });
  assert.deepEqual(buyTap(at(), looking('patchwork'), { buy: 'yes' }), { buy: 'patchwork' });
  assert.deepEqual(buyTap(at({ parts: 0 }), looking('patchwork'), { button: 'main' }), { click: 'dull' });
  assert.deepEqual(buyTap(at({}, { conn: 'offline' }), looking('patchwork'), { button: 'main' }), { click: 'dull', say: 'offline' });
  assert.equal(buyTap(at({}, { busy: 'buy:patchwork' }), looking('patchwork'), { buy: 'yes' }), null);
  assert.equal(buyTap(at(), looking('galaxy'), { button: 'main' }), null);
  assert.equal(buyTap(at(), looking(null), { button: 'main' }), null);
});

test('both ways to a look with two (J05ad, #487): the Tour first, then the deed with how far it is; had, it says the way it came', () => {
  const p = (over = {}) => at({ stats: { battles: 60, won: 34, destroyed: 5 }, ...over });
  const v = view(p(), looking('toxic')), plain = (x) => x.replace(/\u00a0/g, ' ');
  assert.deepEqual([plain(v.head.line), v.head.or, v.sale], ['On your Tour of Duty at 9 550 RP,', 'or win 125 battles \u00b7 34 of 125', null]);
  assert.equal(view(p(), looking('zebra')).head.or, null, 'one way: one line');
  const toxic = CAMOS.find((c) => c.id === 'toxic'), { stops } = catalogOf();
  assert.equal(earnedWords(toxic, stops, 2215), 'Earned for winning 125 battles');
  assert.equal(plain(earnedWords(toxic, stops, 9600)), 'Earned on your Tour of Duty, 9 550 RP');
});

test('no answer, or a connection that dropped while a camo was bought, never says nothing was paid: the page asks the server again', () => {
  for (const error of ['timeout', 'offline']) assert.deepEqual(afterBuy({ ok: false, error }), { say: 'Not sure it went through. Check your parts.', resync: true }, error);
  for (const answer of [{ ok: true }, { ok: false, error: 'owned' }, { ok: false, error: 'busy' }]) assert.equal(afterBuy(answer), null);
  assert.deepEqual([afterBuy({ ok: false, error: 'parts' }), afterBuy({ ok: false, error: 'locked', rank: 7 }), afterBuy({ ok: false, error: 'server' })], [{ say: SAY.parts }, { say: 'This camo opens at Commander.' }, { say: SAY.failed }]);
  assert.deepEqual([shortLine(360, [90, 90, 90]), shortLine(50, [90]), shortLine(360, [])], ['360 short: about 4 battles.', '50 short: about 1 battle.', '360 short.']);
});

test('two taps send one look.buy', async () => {
  let release;
  const link = createFakeLink({ 'look.buy': () => new Promise((r) => { release = () => r({ ok: true, player: { ...COMMANDER, rev: 2, parts: 640, camo: 'patchwork', camos: [...COMMANDER.camos, 'patchwork'] } }); }) });
  const store = createStore({ initial: at() }), actions = createActions({ store, link });
  const first = actions.buyLook('patchwork');
  assert.deepEqual(await actions.buyLook('patchwork'), { ok: false, error: 'busy' });
  release();
  assert.equal((await first).ok, true);
  assert.deepEqual(link.asked.map((a) => [a.do, a.args?.camo ?? a.camo]), [['look.buy', 'patchwork']]);
  assert.deepEqual([store.get().player.parts, store.get().player.camo], [640, 'patchwork']);
});

test('the words of the deeds of #472', () => {
  const hare = STICKERS.find((s) => s.id === 'roadhare'), hq = STICKERS.find((s) => s.id === 'hqdown');
  assert.deepEqual([lockedWords(hare, COMMANDER), lockedWords(hq, COMMANDER)], ['Win 5 battles with the Hare · 2 of 5', 'Destroy 10 enemy HQs · 3 of 10']);
  assert.deepEqual([earnedWords(hare), earnedWords(hq)], ['Earned for winning 5 battles with the Hare', 'Earned for destroying 10 enemy HQs']);
});

test('the list of looks: only the tiles near the view have their picture, and one that goes out of view gives it back (#472)', async () => {
  const { nearTiles, nearPictures, PER_ROW, ROW } = await import('../src/journey/ui/near_pictures.js');
  const css = (await import('node:fs')).readFileSync(new URL('../src/journey/screens/first_look/first_look.css', import.meta.url), 'utf8');
  assert.match(css, new RegExp(`\\.look-grid \\{[^}]*repeat\\(${PER_ROW}, 48px\\); grid-auto-rows: 48px; gap: ${ROW - 48}px`), 'the sizes are those of the list');
  assert.deepEqual(nearTiles(0, 160, 116), [0, 30]);
  assert.deepEqual(nearTiles(-40, 160, 116), [0, 30], 'pulled past the top on an iPhone');
  assert.deepEqual(nearTiles(0, 0, 116), nearTiles(0, 270, 116), 'before it is on the page');
  assert.equal(nearTiles(1136, 160, 116)[1], 116, 'the last one at the end');
  for (let top = 0; top <= 1136; top += 7) { // whatever is in sight has its picture
    const [a, b] = nearTiles(top, 160, 116);
    assert.ok(a <= Math.floor(top / ROW) * PER_ROW && b >= Math.min(116, Math.ceil((top + 160) / ROW) * PER_ROW) && b - a <= 60, `${top}`);
  }
  const img = (i) => { const at = new Map([['data-src', `${i}.webp`]]); return { getAttribute: (k) => at.get(k), setAttribute: (k, x) => at.set(k, x), removeAttribute: (k) => at.delete(k), at }; };
  const imgs = Array.from({ length: 116 }, (_, i) => img(i)), on = {};
  const grid = { scrollTop: 0, clientHeight: 160, children: imgs.map((x) => ({ querySelector: () => x })), addEventListener: (k, f) => { on[k] = f; } };
  const has = () => imgs.flatMap((x) => x.at.get('src') ?? []);
  nearPictures(grid)();
  assert.equal(has().length, 30);
  grid.scrollTop = 1136; on.scroll();
  assert.equal(has().at(-1), '115.webp');
  assert.ok(!has().includes('0.webp') && has().length <= 45);
});
