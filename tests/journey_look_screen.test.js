// J05a to c (#275): the look screen's model, without DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STICKERS, CAMOS } from '../src/journey/data/looks.js';
import { view, tap, stickersToPreload, earnedWords, lockedWords, plateWords, SAVED } from '../src/journey/screens/look/model.js';

const player = { rank: 4, sticker: 'wolf', camo: 'woodland', stickers: ['anchor', 'wolf', 'skull'], camos: ['woodland', 'desert'], stats: { battles: 3, won: 1, destroyed: 5 } };
const state = { player, conn: 'online' };

test('own looks first, then the locked ones in earn order; the count is real', () => {
  const v = view(state, { what: 'sticker' });
  assert.equal(v.count.have, 3);
  assert.equal(v.count.total, STICKERS.length);
  assert.deepEqual(v.tiles.slice(0, 3).map((t) => t.id), STICKERS.filter((s) => player.stickers.includes(s.id)).map((s) => s.id));
  assert.ok(v.tiles.slice(3).every((t) => t.locked));
  // the locked ones keep the data's order, which is the order in which they are earned (looks.js)
  assert.deepEqual(v.tiles.slice(3).map((t) => t.id), STICKERS.filter((s) => !player.stickers.includes(s.id)).map((s) => s.id));
  assert.equal(v.tiles.length, STICKERS.length);
  assert.deepEqual(v.tiles.filter((t) => t.selected).map((t) => t.id), ['wolf']);
  assert.equal(v.head.name, 'Wolf');
  assert.equal(v.head.locked, false);
  assert.equal(v.plate, null);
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
  assert.equal(v.head.line, 'Opens at rank 8, Spy');
  assert.equal(v.plate, 'Opens at rank 8');
  assert.deepEqual(v.tiles.filter((t) => t.inspected).map((t) => t.id), ['eagle']);
  assert.deepEqual(v.tiles.filter((t) => t.chosen).map((t) => t.id), ['wolf']);
  assert.equal(v.tiles.some((t) => t.selected), false);
  // an own look or an unknown one is never inspected
  assert.equal(view(state, { what: 'sticker', inspect: 'skull' }).plate, null);
  assert.equal(view(state, { what: 'sticker', inspect: 'nope' }).head.name, 'Wolf');
});

test('the words say where a look came from and how a locked one opens', () => {
  const by = (get) => STICKERS.concat(CAMOS).find((l) => Object.keys(l.get)[0] === get);
  assert.equal(earnedWords(by('start')), 'Yours from the start');
  assert.match(earnedWords(STICKERS.find((s) => s.id === 'wolf')), /^Earned at rank 4, /);
  const deed = by('won');
  if (deed) {
    assert.match(lockedWords(deed, player), / · 1 of /);
    assert.doesNotMatch(plateWords(deed), /·/);
  }
  assert.equal(typeof SAVED, 'string');
});

test('the stage preloads only the own, known stickers', () => {
  assert.deepEqual(stickersToPreload({ stickers: ['wolf', 'nope'] }), ['wolf']);
  assert.deepEqual(stickersToPreload(null), []);
});
