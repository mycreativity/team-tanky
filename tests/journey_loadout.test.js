// The loadout's model (#276): every rule of the notes, without DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { view, tap, unitTable, catalogOf, chosenOf, rowOf } from '../src/journey/screens/loadout/model.js';

const CATALOG = { rev: 1, ranks: [{ id: 1, units: ['buggy', 'mortar', 'lynx', 'light'] }, { id: 5, units: ['artillery'] }], prices: { heavy: 1000, zed: 600, ygg: 700 }, opens: { ygg: 3 } };
const EXTRA = [{ kind: 'zed', name: 'Zed', level: 'medium' }, { kind: 'ygg', name: 'Ygg', level: 'heavy' }, { kind: 'own7', name: 'Seventh', level: 'light' }, { kind: 'own8', name: 'Eighth', level: 'light' }];
const TABLE = unitTable(EXTRA);
const OWN4 = ['buggy', 'mortar', 'lynx', 'light'];
const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];
const st = (loadout, over = {}, units = OWN4) => ({ conn: 'online', catalog: CATALOG, player: { rank: 1, parts: 1240, units, loadout, ...over } });
const T = (state, local, what) => tap(state, local, what, TABLE);

test('the table: every kind with a level, never the Mule; made-up ones after', () => {
  const kinds = unitTable().map((u) => u.kind);
  assert.deepEqual(kinds.sort(), ['airdefence', 'artillery', 'atgm', 'breaker', 'buggy', 'heavy', 'howitzer', 'laser', 'light', 'lynx', 'mortar', 'uav']);
  assert.equal(TABLE.length, 16); // with the Gecko (#349), the Viper (#262) and the Kestrel (#263)
});

test('on opening the first free place is chosen; full: none', () => {
  assert.equal(chosenOf(row('buggy', 'mortar', 'lynx', 'light')), 5);
  assert.equal(chosenOf(row('buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery')), null);
  assert.equal(chosenOf(row('buggy'), { chosen: null }), null);
});

test('free place: a unit at home goes into the chosen place, saved at once, and the choice jumps on', () => {
  const s = st(row('buggy', 'mortar'), {}, [...OWN4, 'heavy']);
  assert.equal(chosenOf(rowOf(s.player), {}), 3);
  const r = T(s, {}, { unit: 'lynx' });
  assert.deepEqual(r.loadout, row('buggy', 'mortar', 'lynx'));
  assert.equal(r.local.chosen, 4);
  const r2 = T(s, { chosen: 5 }, { unit: 'lynx' }); // a free place further on; the choice jumps to the next free one after it, wrapping
  assert.deepEqual(r2.loadout, ['buggy', 'mortar', null, null, 'lynx', null]);
  assert.equal(r2.local.chosen, 6);
});

test('the last free place: afterwards nothing is chosen', () => {
  const s = st(row('buggy', 'mortar', 'lynx', 'light', 'heavy'), {}, [...OWN4, 'heavy', 'artillery']);
  const r = T(s, {}, { unit: 'artillery' });
  assert.deepEqual(r.loadout, row('buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery'));
  assert.equal(r.local.chosen, null);
});

test('a unit at home takes a filled place; the old one goes back to the list', () => {
  const s = st(row('buggy', 'light', 'lynx'), {}, [...OWN4, 'heavy']);
  const r = T(s, { chosen: 2 }, { unit: 'mortar' });
  assert.deepEqual(r.loadout, row('buggy', 'mortar', 'lynx'));
  assert.equal(r.local.chosen, 4);
  const v = view({ ...s, player: { ...s.player, loadout: r.loadout } }, r.local, TABLE);
  assert.equal(v.columns[1].tiles.find((t) => t.kind === 'light').status, 'own');
});

test('swap: a placed unit tapped while a filled place is chosen swaps the two places', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  const r = T(s, { chosen: 2 }, { unit: 'lynx' });
  assert.deepEqual(r.loadout, row('buggy', 'lynx', 'light'));
});

test('a placed unit tapped with a free place chosen, or none, chooses its place; again lets go', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  assert.deepEqual(T(s, {}, { unit: 'light' }).local, { chosen: 2, pending: null });
  assert.deepEqual(T(s, { chosen: null }, { unit: 'light' }).local, { chosen: 2, pending: null });
  assert.deepEqual(T(s, { chosen: 2 }, { unit: 'light' }).local, { chosen: null, pending: null });
});

test('a second tap on the chosen place lets go; a tap on another chooses it', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  assert.deepEqual(T(s, { chosen: 2 }, { place: 2 }).local, { chosen: null, pending: null });
  assert.deepEqual(T(s, {}, { place: 2 }).local, { chosen: 2, pending: null }); // 4 was the free one; now 2
  assert.deepEqual(T(s, { chosen: 2 }, { place: 5 }).local, { chosen: 5, pending: null });
  assert.equal(T(s, {}, { place: 7 }), null);
});

test('with nothing chosen and room, a unit goes into the first free place', () => {
  const s = st(row('buggy', 'light'));
  const r = T(s, { chosen: null }, { unit: 'mortar' });
  assert.deepEqual(r.loadout, row('buggy', 'light', 'mortar'));
});

test('remove: the place is free and stays chosen; the unit goes back to the list', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  const r = T(s, { chosen: 2 }, { button: 'remove' });
  assert.deepEqual(r.loadout, row('buggy', null, 'lynx'));
  assert.equal(r.local.chosen, 2);
  assert.equal(T(s, { chosen: 4 }, { button: 'remove' }), null); // a free place: nothing to remove
});

test('the last unit cannot be removed: Remove is grey and a tap does nothing', () => {
  const s = st(row('light'));
  const v = view(s, { chosen: 1 }, TABLE);
  assert.equal(v.side.buttons.find((b) => b.id === 'remove').disabled, true);
  assert.equal(T(s, { chosen: 1 }, { button: 'remove' }), null);
  const two = view(st(row('light', 'buggy')), { chosen: 1 }, TABLE);
  assert.equal(two.side.buttons.find((b) => b.id === 'remove').disabled, false);
});

test('Details opens the unit of the chosen place', () => {
  const s = st(row('buggy', 'light'));
  assert.deepEqual(T(s, { chosen: 2 }, { button: 'details' }).open, { route: 'unit', params: { kind: 'light' } });
  assert.equal(T(s, { chosen: 3 }, { button: 'details' }), null);
});

test('full: nothing is chosen, nothing is swapped by accident; a place tap chooses it (J04d, J04c)', () => {
  const s = st(row('buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery'), { rank: 5 });
  const v = view(s, {}, TABLE);
  assert.equal(v.chosen, null);
  assert.equal(v.places.some((p) => p.selected), false);
  assert.match(v.side.title, /Full/);
  assert.deepEqual(T(s, {}, { place: 4 }).local, { chosen: 4, pending: null });
});

test('a seventh unit with a full rack: the places pulse, one tap swaps, cancel and a tap beside stop it (J04m)', () => {
  const full = row('buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery');
  const s = st(full, { rank: 5 }, [...OWN4, 'heavy', 'artillery', 'own7', 'own8']);
  const a = T(s, {}, { unit: 'own7' });
  assert.equal(a.loadout, undefined);
  assert.deepEqual(a.local, { chosen: null, pending: 'own7' });
  const v = view(s, a.local, TABLE);
  assert.equal(v.places.every((p) => p.pulse), true);
  assert.equal(v.columns[0].tiles.find((t) => t.kind === 'own7').selected, true);
  assert.equal(v.side.title, 'Place the Seventh');
  const swapped = T(s, a.local, { place: 2 });
  assert.deepEqual(swapped.loadout, ['buggy', 'own7', 'lynx', 'light', 'heavy', 'artillery']);
  assert.deepEqual(swapped.local, { chosen: null, pending: null });
  assert.deepEqual(T(s, a.local, { unit: 'own7' }).local, { chosen: null, pending: null }); // the same unit again
  assert.equal(T(s, a.local, { unit: 'own8' }).local.pending, 'own8'); // another one instead
  assert.equal(T(s, a.local, { button: 'cancel' }).local.pending, null);
  assert.equal(T(s, a.local, { outside: true }).local.pending, null);
  assert.equal(T(s, {}, { outside: true }), null);
});

test('a unit to buy and a locked unit: any tap opens the detail page, nothing is saved, nothing is put in', () => {
  const s = st(row('buggy', 'mortar'));
  const v = view(s, {}, TABLE);
  const tile = (k) => v.columns.flatMap((c) => c.tiles).find((t) => t.kind === k);
  assert.equal(tile('heavy').status, 'buy');
  assert.equal(tile('heavy').line, 'Buy 1\u00a0000');
  assert.equal(tile('artillery').status, 'locked');
  assert.equal(tile('artillery').line, 'Rank 5');
  assert.equal(tile('ygg').status, 'locked'); // for sale from rank 3
  assert.equal(tile('ygg').line, 'Rank 3');
  assert.equal(tile('zed').status, 'buy');
  for (const k of ['heavy', 'artillery', 'ygg', 'zed']) {
    const r = T(s, {}, { unit: k });
    assert.deepEqual(r, { open: { route: 'unit', params: { kind: k } } });
  }
  assert.deepEqual(T(s, {}, { info: 'light' }).open, { route: 'unit', params: { kind: 'light' } }); // the round i, on any tile
});

test('a kind with neither a price nor a rank is hidden', () => {
  const v = view(st(row('buggy')), {}, TABLE);
  assert.equal(v.columns.flatMap((c) => c.tiles).some((t) => t.kind === 'own7'), false);
});

test('placed tiles say their place; at home they say the role', () => {
  const v = view(st(row('buggy', 'mortar', 'lynx', 'light')), {}, unitTable());
  const t = (k) => v.columns.flatMap((c) => c.tiles).find((x) => x.kind === k);
  assert.deepEqual([t('buggy').status, t('buggy').line], ['placed', 'Place 1']);
  const w = view(st(row('buggy')), {}, unitTable());
  assert.deepEqual([w.columns[0].tiles[1].status, w.columns[0].tiles[1].line], ['own', 'Mortar']);
});

test('the right side of the rack', () => {
  const full = (n) => view(st(row('buggy', 'mortar', 'lynx', 'light')), { chosen: n }, unitTable()).side;
  assert.equal(full(5).title, 'Room for 2 more'); // every unit the player owns is in (J04a)
  assert.match(full(5).body, /All your units are in/);
  const home = view(st(row('buggy', 'mortar', 'lynx'), {}, OWN4), {}, unitTable()).side;
  assert.equal(home.title, 'Place 4 is free');
  assert.equal(home.body, 'Tap a unit above. It goes into this place.');
  const own = full(2);
  assert.equal(own.title, '2 \u00b7 Beetle');
  assert.deepEqual(own.buttons.map((b) => b.id), ['remove', 'details']);
});

test('the top line comes from the shared function, yellow from the mark', () => {
  const v = view(st(row('buggy', 'mortar', 'lynx', 'light'), { stats: { battles: 3 } }), {}, unitTable());
  assert.equal(v.needs, 'Needs in battle: Wheeled extension and Tracked extension');
  assert.equal(view(st(row('buggy', 'mortar', 'lynx', 'light')), {}, unitTable()).needs, '', 'no battle yet: no line (#342)');
  assert.equal(v.first, 'First unit for 140K, building included'); // the Hare 60K and the wheeled extension 80K (#295)
  assert.equal(v.marked, false);
  // The mark is twice the start money; no first unit costs 600K since #297 (300K start), so look at it with the old 150K start.
  const money = RULES.startMoney;
  RULES.startMoney = 150000;
  try {
    const heavy = view(st(row('artillery'), { rank: 5 }), {}, unitTable());
    assert.equal(heavy.marked, true);
    assert.match(heavy.first, /: a slow start$/);
  } finally { RULES.startMoney = money; }
});

test('the heads: the price range of each level', () => {
  const v = view(st(row('buggy')), {}, unitTable());
  assert.deepEqual(v.columns.map((c) => c.range), ['60K \u2013 80K', '90K \u2013 200K', '220K \u2013 450K']);
});

test('the places: number, name, level; no Mule place (#294)', () => {
  const v = view(st(row('buggy', 'heavy')), {}, unitTable());
  assert.deepEqual(v.places[1], { n: 2, kind: 'heavy', name: 'Bison', src: null, level: 3, selected: false, pulse: false });
  assert.equal(v.places[2].selected, true); // the first free place
  assert.equal(v.mule, undefined);
});

test('without a connection a change says why and saves nothing; a look does not need it', () => {
  const s = { ...st(row('buggy', 'light')), conn: 'offline' };
  assert.deepEqual(T(s, {}, { unit: 'mortar' }), { say: 'offline' });
  assert.deepEqual(T({ ...s, conn: 'maintenance' }, { chosen: 1 }, { button: 'remove' }), { say: 'maintenance' });
  assert.ok(T(s, {}, { place: 1 }).local); // choosing is local
  assert.ok(T(s, {}, { info: 'heavy' }).open);
});

test('no player: an empty view and no taps', () => {
  assert.equal(view({ conn: 'online', player: null }, {}, TABLE).empty, true);
  assert.equal(T({ conn: 'online', player: null }, {}, { unit: 'light' }), null);
});

test('the catalog is read through one function', () => {
  const c = catalogOf(CATALOG);
  assert.deepEqual([c.price('heavy'), c.price('light'), c.opens('ygg'), c.opens('heavy'), c.givenAt('artillery'), c.givenAt('heavy')], [1000, null, 3, 1, 5, null]);
  assert.equal(catalogOf(null).price('heavy'), null);
});

test('overlapping saves: A fails slowly while B succeeds, and screen and server end up the same', async () => {
  const { createStore } = await import('../src/journey/store.js');
  const { createActions } = await import('../src/journey/actions.js');
  let server = { id: 'p1', rev: 1, loadout: row('buggy', 'light') };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const link = {
    async ask(what, args) {
      if (what === 'player.get') return { ok: true, player: server };
      if (args.loadout.includes('mortar') && !args.loadout.includes('lynx')) { await wait(40); return { ok: false, error: 'timeout' }; } // A: never reached the server
      server = { ...server, rev: server.rev + 1, loadout: args.loadout }; // B
      return { ok: true, player: server };
    },
  };
  const player = { id: 'p1', rev: 1, name: 'a', setup: 'done', rp: 0, rank: 1, parts: 0, units: OWN4, loadout: row('buggy', 'light'), sticker: 's', camo: 'c', stickers: [], camos: [], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, lastParts: [], news: { loadout: false, look: false }, account: null };
  const store = createStore({ initial: { conn: 'online', player } });
  const actions = createActions({ store, link });
  const a = actions.setLoadout(row('buggy', 'light', 'mortar'));
  const b = actions.setLoadout(row('buggy', 'light', 'mortar', 'lynx')); // computed from the screen, which still showed A
  await Promise.all([a, b]);
  assert.deepEqual(store.get().player.loadout, server.loadout);
});

test('the all-in text is its own mode (cream), a free place is another (yellow)', () => {
  assert.equal(view(st(row('buggy', 'mortar', 'lynx', 'light')), {}, unitTable()).side.mode, 'room');
  assert.equal(view(st(row('buggy', 'mortar', 'lynx')), {}, unitTable()).side.mode, 'free');
});

test('#295: an owned Rhino is an ordinary unit: no coming soon, it can be put in a place', async () => {
  const kinds = await import('../src/sim/kinds.js');
  assert.equal(kinds.comingSoon, undefined, 'comingSoon is gone');
  const unitPage = await import('../src/journey/screens/unit/model.js');
  const s = st(row('buggy', 'mortar'), { rank: 5 }, [...OWN4, 'breaker']);
  const tile = view(s, {}, TABLE).columns.flatMap((c) => c.tiles).find((t) => t.kind === 'breaker');
  assert.equal(tile.status, 'own');
  assert.equal(tile.soon, undefined);
  const page = unitPage.view(s, { kind: 'breaker' }, TABLE);
  assert.notEqual(page.button.mode, 'locked');
  assert.doesNotMatch(page.building, /Coming soon/);
});

test('a unit for sale knows whether the player can pay it (#342)', () => {
  const heavy = (parts) => view(st(row('buggy'), { parts }), {}, unitTable()).columns.flatMap((c) => c.tiles).find((t) => t.status === 'buy');
  const t = heavy(10);
  assert.equal(t.canPay, false);
  assert.equal(heavy(10 ** 7).canPay, true);
});
