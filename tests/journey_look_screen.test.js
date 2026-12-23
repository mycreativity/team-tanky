// J05a to c (#275): the look screen's model, without DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { view, tap, stickersToPreload, earnedWords, lockedWords, comesAfter, SAVED } from '../src/journey/screens/look/model.js';

const player = { rank: 4, sticker: 'wolf', camo: 'woodland', stickers: ['anchor', 'wolf', 'skull'], camos: ['woodland', 'desert'], stats: { battles: 3, won: 1, destroyed: 5 } };
const state = { player, conn: 'online' };

test('own looks first, then the locked ones in earn order; the count is real', () => {
  const v = view(state, { what: 'sticker' });
  assert.equal(v.count.have, 3);
  assert.equal(v.count.total, STICKERS.length);
  assert.deepEqual(v.tiles.slice(0, 3).map((t) => t.id), ['anchor', 'skull', 'wolf'], 'the start, a deed of 10 battles, 820 rank points');
  assert.ok(v.tiles.slice(3).every((t) => t.locked));
  const after = v.tiles.slice(3).map((t) => comesAfter(STICKERS.find((s) => s.id === t.id)));
  assert.deepEqual(after, [...after].sort((a, b) => a - b), 'a look of the road stands among the deeds where a player gets it (#453)');
  assert.ok(after.every(Number.isFinite));
  const moved = view({ ...state, catalog: { stops: [{ id: 'eagle', points: 1 }] } }, { what: 'sticker' }).tiles;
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
  assert.equal(v.head.line, 'On the rank road at 7\u00a0600 RP');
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
  assert.equal(earnedWords(STICKERS.find((s) => s.id === 'wolf')), 'Earned on the rank road, 820 RP');
  assert.equal(earnedWords(CAMOS.find((c) => c.id === 'carbon')), 'Earned on the rank road, 8\u00a0000 RP');
  assert.equal(lockedWords(CAMOS.find((c) => c.id === 'carbon'), player), 'On the rank road at 8\u00a0000 RP');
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
