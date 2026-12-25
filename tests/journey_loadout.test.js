// The loadout's model (#276): every rule of the notes, without DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { STOPS } from '../src/journey/data/road.js';
import { view, tap, unitTable, catalogOf, chosenOf, rowOf, firstFree } from '../src/journey/screens/loadout/model.js';

const CATALOG = { rev: 1, ranks: [{ id: 1, units: ['buggy', 'mortar', 'lynx', 'light'] }, { id: 3, units: ['ygg'] }, { id: 5, units: ['artillery'] }], prices: { heavy: 1000, zed: 600 }, opens: {} }; // the prices are of a server from before #487: read by nothing
const EXTRA = [{ kind: 'zed', name: 'Zed', level: 'medium' }, { kind: 'ygg', name: 'Ygg', level: 'heavy' }, { kind: 'own7', name: 'Seventh', level: 'light' }, { kind: 'own8', name: 'Eighth', level: 'light' }];
const TABLE = unitTable(EXTRA);
const OWN4 = ['buggy', 'mortar', 'lynx', 'light'];
const row = (...k) => [...k, ...Array(6 - k.length).fill(null)];
const st = (loadout, over = {}, units = OWN4) => ({ conn: 'online', catalog: CATALOG, player: { rank: 1, parts: 1240, units, loadout, ...over } });
const T = (state, local, what) => tap(state, local, what, TABLE);

test('the table: every kind with a level and the Vulture, never the Mule; made-up ones after', () => {
  const kinds = unitTable().map((u) => u.kind);
  assert.deepEqual(kinds.sort(), ['airdefence', 'airstrike', 'artillery', 'atgm', 'bomber', 'breaker', 'buggy', 'heavy', 'howitzer', 'laser', 'light', 'lynx', 'mortar', 'picket', 'radar', 'raider', 'superheavy', 'uav']);
  assert.equal(TABLE.length, 22); // the Bear (#433), the Armadillo (#431), the Vulture (#437), the Owl (#390), with the Fox (#429), the Condor (#375), with the Gecko (#349), the Viper (#262) and the Kestrel (#263)
});

test('nothing is chosen on opening, with room and full (#380)', () => {
  assert.equal(chosenOf(row('buggy', 'mortar')), null);
  assert.equal(chosenOf(row('buggy'), { chosen: 3 }), 3);
  for (const loadout of [row('buggy', 'mortar'), row('buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery')]) {
    const v = view(st(loadout), {}, TABLE);
    assert.equal(v.chosen, null);
    assert.equal(v.places.some((p) => p.selected || p.offer || p.pulse), false);
    assert.equal(v.side.body, 'Tap a unit, then a place.');
    assert.deepEqual(v.side.buttons, []);
  }
});

test('with free places a tap on a unit puts nothing in the rack; the next tap on a free place does (#380)', () => {
  const s = st(row('buggy', 'mortar'), {}, [...OWN4, 'heavy']);
  const a = T(s, {}, { unit: 'lynx' });
  assert.equal(a.loadout, undefined);
  assert.deepEqual(a.local, { chosen: null, pending: 'lynx' });
  const v = view(s, a.local, TABLE);
  assert.equal(v.side.title, 'Place the Lynx');
  assert.equal(v.side.body, 'Tap a place.');
  assert.deepEqual(v.side.buttons.map((b) => b.id), ['cancel']);
  assert.equal(v.places.every((p) => p.offer), true);
  assert.equal(v.places.some((p) => p.pulse || p.selected), false, 'with room nothing pulses');
  assert.equal(v.columns[1].tiles.find((t) => t.kind === 'lynx').selected, true);
  const b = T(s, a.local, { place: 5 });
  assert.deepEqual(b.loadout, ['buggy', 'mortar', null, null, 'lynx', null]);
  assert.deepEqual(b.local, { chosen: null, pending: null }, 'nothing is chosen after placing');
  assert.equal(b.placed, 'lynx');
});

test('a picked unit and a filled place: the two change, the old one is back in its list (#380)', () => {
  const s = st(row('buggy', 'light', 'lynx'), {}, [...OWN4, 'heavy']);
  const r = T(s, { pending: 'mortar' }, { place: 2 });
  assert.deepEqual(r.loadout, row('buggy', 'mortar', 'lynx'));
  assert.deepEqual(r.local, { chosen: null, pending: null });
});

test('a second tap on the picked unit, Cancel or a tap beside lets go; another unit is picked instead (#380)', () => {
  const s = st(row('buggy'));
  const local = T(s, {}, { unit: 'lynx' }).local;
  assert.deepEqual(T(s, local, { unit: 'lynx' }).local, { chosen: null, pending: null });
  assert.equal(T(s, local, { unit: 'mortar' }).local.pending, 'mortar');
  assert.equal(T(s, local, { button: 'cancel' }).local.pending, null);
  assert.equal(T(s, local, { outside: true }).local.pending, null);
  assert.equal(T(s, {}, { outside: true }), null);
});

test('a unit in the rack is in no list; removed or swapped out it is back in its own list, at its place in the order (#380)', () => {
  const units = [...OWN4, 'heavy'];
  const lists = (loadout) => view(st(loadout, {}, units), {}, unitTable()).columns.map((c) => c.tiles.filter((t) => t.status === 'own').map((t) => t.kind));
  assert.deepEqual(lists(row('buggy', 'mortar', 'lynx', 'light', 'heavy')), [[], [], []]);
  assert.equal(view(st(row('buggy', 'mortar'), {}, units), {}, unitTable()).columns.flatMap((c) => c.tiles).some((t) => t.place || t.status === 'placed'), false);
  const s = st(row('buggy', 'mortar', 'lynx', 'light'), {}, units);
  const removed = T(s, { chosen: 1 }, { button: 'remove' });
  assert.deepEqual(lists(removed.loadout)[0], ['buggy']);
  const swapped = T(s, { chosen: 2 }, { unit: 'heavy' });
  assert.deepEqual(lists(swapped.loadout)[0], ['mortar'], 'the mortar back in Light');
  assert.deepEqual(lists(row('light'))[0], ['buggy', 'mortar'], 'in the order of the design, not the order of removal');
});

test('a level with nothing left in its list says so (#380)', () => {
  const v = view(st(row('buggy', 'mortar')), {}, unitTable());
  assert.equal(v.columns[0].empty, 'All in your loadout');
  assert.equal(v.columns[1].empty, null);
});

test('place first and then a unit: it goes into that place, and nothing is chosen afterwards', () => {
  const s = st(row('buggy', 'light', 'lynx'), {}, [...OWN4, 'heavy']);
  const chosen = T(s, {}, { place: 2 }).local;
  assert.deepEqual(chosen, { chosen: 2, pending: null });
  const r = T(s, chosen, { unit: 'mortar' });
  assert.deepEqual(r.loadout, row('buggy', 'mortar', 'lynx'));
  assert.deepEqual(r.local, { chosen: null, pending: null });
  const free = T(s, { chosen: 5 }, { unit: 'mortar' });
  assert.deepEqual(free.loadout, ['buggy', 'light', 'lynx', null, 'mortar', null]);
});

test('a unit in the rack chosen and another in the rack tapped: the two swap, saved at once (#380)', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  const r = T(s, { chosen: 1 }, { place: 3 });
  assert.deepEqual(r.loadout, row('lynx', 'light', 'buggy'));
  assert.deepEqual(r.local, { chosen: null, pending: null });
  assert.equal(r.placed, undefined);
  assert.equal(view(s, { chosen: 1 }, TABLE).side.body, 'Tap another unit to swap, here or above, or:');
});

test('a chosen unit moves to a tapped free place; a free place chosen takes the unit tapped next (#380)', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  const r = T(s, { chosen: 2 }, { place: 5 });
  assert.deepEqual(r.loadout, ['buggy', null, 'lynx', null, 'light', null]);
  assert.deepEqual(r.local, { chosen: null, pending: null });
  const other = T(s, { chosen: 5 }, { place: 2 });
  assert.deepEqual(other.loadout, ['buggy', null, 'lynx', null, 'light', null]);
  assert.deepEqual(T(s, { chosen: 4 }, { place: 6 }).local, { chosen: 6, pending: null }, 'two free places: nothing to move');
});

test('a second tap on the chosen place lets go; nothing changes', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  assert.deepEqual(T(s, { chosen: 2 }, { place: 2 }), { local: { chosen: null, pending: null } });
  assert.deepEqual(T(s, { chosen: 5 }, { place: 5 }), { local: { chosen: null, pending: null } });
  assert.equal(T(s, {}, { place: 7 }), null);
});

test('remove: the place is free, nothing is chosen; the unit goes back to the list', () => {
  const s = st(row('buggy', 'light', 'lynx'));
  const r = T(s, { chosen: 2 }, { button: 'remove' });
  assert.deepEqual(r.loadout, row('buggy', null, 'lynx'));
  assert.deepEqual(r.local, { chosen: null, pending: null });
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
  assert.equal(v.places.every((p) => p.pulse && p.offer), true);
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

test('a locked unit says where it unlocks: any tap opens its page, nothing is saved, nothing is put in', () => {
  const s = st(row('buggy', 'mortar'));
  const v = view(s, {}, TABLE);
  const tile = (k) => v.columns.flatMap((c) => c.tiles).find((t) => t.kind === k);
  assert.deepEqual(['artillery', 'ygg'].map((k) => [tile(k).status, tile(k).line]), [['locked', 'Rank 5'], ['locked', 'Rank 3']]);
  for (const k of ['artillery', 'ygg']) assert.deepEqual(T(s, {}, { unit: k }), { open: { route: 'unit', params: { kind: k } } });
  assert.deepEqual(T(s, {}, { info: 'light' }).open, { route: 'unit', params: { kind: 'light' } }); // the round i, on any tile
});

test('a unit is locked or yours, never for sale (#487); one above the rank that was bought before stays an ordinary unit; one that nothing gives is hidden', () => {
  for (const parts of [0, 10 ** 7]) {
    const tiles = view(st(row('buggy'), { parts }, [...OWN4, 'artillery']), {}, TABLE).columns.flatMap((c) => c.tiles);
    assert.deepEqual([...new Set(tiles.map((t) => t.status))].sort(), ['locked', 'own']);
    assert.equal(tiles.find((t) => t.kind === 'artillery').status, 'own', 'rank 1, and it is his');
    for (const k of ['own7', 'zed', 'heavy']) assert.equal(tiles.some((t) => t.kind === k), false, `${k}: a price is no way to a unit`);
    assert.doesNotMatch(JSON.stringify(tiles), /[Bb]uy|price|canPay/);
  }
});

test('PUT IN LOADOUT of another screen: the first free place; with six the unit is chosen, and one tap on a place swaps it (J04s, #487)', () => {
  assert.deepEqual(firstFree(row('buggy', 'mortar'), 'own7'), row('buggy', 'mortar', 'own7'));
  assert.deepEqual(firstFree(['buggy', null, 'light', null, null, null], 'own7'), ['buggy', 'own7', 'light', null, null, null]);
  assert.deepEqual(firstFree(row(), 'own7'), row('own7'));
  const six = ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery'], s = st(six, {}, [...six, 'own7']), local = { chosen: null, pending: 'own7', put: true };
  assert.equal(firstFree(six, 'own7'), null);
  const v = view(s, local, TABLE);
  assert.deepEqual([v.side.title, v.side.body, v.side.buttons.map((b) => b.id), v.places.every((p) => p.pulse)], ['Place the Seventh', 'Full. Tap the unit it replaces.', ['cancel'], true]);
  assert.deepEqual(T(s, local, { place: 6 }).loadout, ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'own7']);
  assert.equal(view(st(row('buggy'), {}, [...OWN4, 'own7']), local, TABLE).side.body, 'Tap a place.', 'one came free meanwhile');
});

test('a tile at home says its role', () => {
  const w = view(st(row('buggy')), {}, unitTable());
  assert.deepEqual([w.columns[0].tiles[0].status, w.columns[0].tiles[0].line], ['own', 'Mortar']);
});

test('the right side of the rack', () => {
  const side = (loadout, local = {}) => view(st(loadout), local, unitTable()).side;
  const four = row('buggy', 'mortar', 'lynx', 'light');
  assert.deepEqual([side(four).mode, side(four).title], ['room', 'Room for 2 more']);
  assert.equal(side(four, { chosen: 5 }).title, 'Place 5 is free');
  assert.equal(side(four, { chosen: 5 }).body, 'Tap a unit. It goes into this place.');
  const own = side(four, { chosen: 2 });
  assert.equal(own.title, '2 \u00b7 Beetle');
  assert.deepEqual(own.buttons.map((b) => b.id), ['remove', 'details']);
});

test('the top line comes from the shared function, yellow from the mark', () => {
  const v = view(st(row('buggy', 'mortar', 'lynx', 'light'), { stats: { battles: 3 } }), {}, unitTable());
  assert.equal(v.needs, 'Needs: wheeled and tracked extension');
  assert.equal(view(st(row('buggy', 'mortar', 'lynx', 'light')), {}, unitTable()).needs, '', 'no battle yet: no line (#342)');
  assert.equal(v.first, 'First unit: 140K with building'); // the Hare 60K and the wheeled extension 80K (#295)
  assert.equal(v.marked, false);
  // The mark is twice the start money; no first unit costs 600K since #297 (300K start), so look at it with the old 150K start.
  const money = RULES.startMoney;
  RULES.startMoney = 150000;
  try {
    const heavy = view(st(row('artillery'), { rank: 5 }), {}, unitTable());
    assert.equal(heavy.marked, true);
    assert.match(heavy.first, /^First unit: \d+K with building, a slow start$/);
  } finally { RULES.startMoney = money; }
});

test('the line with the buildings: one, or none (#380)', () => {
  const played = (...k) => view(st(row(...k), { stats: { battles: 1 }, rank: 5 }), {}, unitTable()).needs;
  assert.equal(played('buggy', 'mortar'), 'Needs: wheeled extension');
  assert.equal(played(), 'Needs: nothing');
});

test('the heads: the price range of each level', () => {
  const v = view(st(row('buggy')), {}, unitTable());
  assert.deepEqual(v.columns.map((c) => c.range), ['60K \u2013 80K', '90K \u2013 200K', '220K \u2013 450K']);
});

test('the places: number, name, level; no Mule place (#294)', () => {
  const v = view(st(row('buggy', 'heavy')), {}, unitTable());
  assert.deepEqual(v.places[1], { n: 2, kind: 'heavy', name: 'Bison', src: null, level: 3, selected: false, offer: false, pulse: false });
  assert.equal(v.mule, undefined);
});

test('without a connection a change says why and saves nothing; a look does not need it', () => {
  const s = { ...st(row('buggy', 'light')), conn: 'offline' };
  assert.deepEqual(T(s, { chosen: 3 }, { unit: 'mortar' }), { say: 'offline' });
  assert.deepEqual(T(s, { pending: 'mortar' }, { place: 3 }), { say: 'offline' });
  assert.ok(T(s, {}, { unit: 'mortar' }).local, 'picking is local');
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
  assert.deepEqual([c.givenAt('light'), c.givenAt('ygg'), c.givenAt('artillery'), c.givenAt('heavy')], [1, 3, 5, null]);
  assert.equal(catalogOf(null).givenAt('heavy'), null);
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
  assert.equal(view(st(row('buggy', 'mortar', 'lynx')), {}, unitTable()).side.mode, 'room');
  assert.equal(view(st(row('buggy', 'mortar', 'lynx')), { chosen: 4 }, unitTable()).side.mode, 'free');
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
  assert.equal(page.button.mode, 'put', 'yours, not in the loadout: one tap puts it in (#487)');
  assert.doesNotMatch(page.building, /Coming soon/);
});

test('the lists stand in the order of the Tour of Duty: what comes next stands next (#453)', () => {
  const at = (k) => STOPS.find((s) => s.units?.includes(k)).points;
  const kinds = unitTable().map((u) => u.kind);
  assert.deepEqual(kinds.map(at), kinds.map(at).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  assert.deepEqual(kinds.slice(0, 5), ['buggy', 'light', 'mortar', 'lynx', 'laser']);
});
