// The hangar's and the settings sheet's models (#274): what is shown, what a tap does, what the stage is told. No DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { view, tap, tapUnit, turntableUnit, stageOf, createArrival, NEEDS_SERVER, PARKED_MAX } from '../src/journey/screens/hangar/model.js';
import { rowsOf, TABS, versionLine, oldGameUrl, presetUrl } from '../src/journey/screens/settings/model.js';
import { STATES, ROOKIE, COMMANDER } from '../src/journey/debug/states.js';
import { nameSize } from '../src/journey/ui/steel.js';

const online = (player, over = {}) => ({ conn: 'online', player, busy: null, ...over });

test('a new player: figure of the rank, parts, no NEW', () => {
  const v = view(online(ROOKIE));
  assert.equal(v.empty, null);
  assert.equal(v.rankName, 'Rookie');
  assert.match(v.figure, /figure-rookie/);
  assert.equal(v.newLoadout || v.newLook, false);
  assert.equal(v.battle.disabled, false);
});

test('NEW shows what the server says and a tap on it asks for news.seen, once', () => {
  const s = online({ ...COMMANDER, news: { loadout: true, look: true } });
  assert.deepEqual(tap(s, 'loadout'), { open: 'loadout', seen: 'loadout' });
  assert.deepEqual(tap(s, 'look'), { open: 'look', seen: 'look' });
  const seen = online({ ...COMMANDER, news: { loadout: false, look: false } });
  assert.deepEqual(tap(seen, 'loadout'), { open: 'loadout' });
  assert.deepEqual(tap(seen, 'profile'), { open: 'profile' });
  assert.deepEqual(tap(seen, 'menu'), { open: 'settings' });
});

test('every button of J03a opens something', () => {
  for (const [what, route] of [['menu', 'settings'], ['profile', 'profile'], ['loadout', 'loadout'], ['look', 'look']]) assert.equal(tap(online(ROOKIE), what).open, route);
  assert.deepEqual(tap(online(ROOKIE), 'battle'), { battle: true });
  assert.equal(tap(online(ROOKIE), 'nonsense'), null);
});

test('without the server the buttons that change things are grey and say why; the profile and the menu still open', () => {
  for (const [conn, say] of [['offline', 'offline'], ['connecting', 'offline'], ['maintenance', 'maintenance']]) {
    const s = online(COMMANDER, { conn });
    const v = view(s);
    assert.deepEqual([v.battle.disabled, v.loadout.disabled, v.look.disabled], [true, true, true]);
    for (const what of NEEDS_SERVER) assert.deepEqual(tap(s, what), { say }, `${conn} ${what}`);
    assert.equal(tap(s, 'profile').open, 'profile');
    assert.equal(tap(s, 'menu').open, 'settings');
  }
  const on = view(online(COMMANDER));
  assert.deepEqual([on.battle.disabled, on.loadout.disabled, on.look.disabled], [false, false, false]);
});

test('a search that waits answers no second tap', () => {
  const s = online(COMMANDER, { busy: 'search' });
  assert.equal(view(s).battle.busy, true);
  assert.equal(tap(s, 'battle'), null);
});

test('no player yet: opening, or the reason; the menu still works', () => {
  assert.equal(view({ conn: 'connecting', player: null }).empty, 'opening');
  assert.equal(view({ conn: 'offline', player: null }).empty, 'offline');
  assert.equal(view({ conn: 'maintenance', player: null }).empty, 'maintenance');
  assert.equal(tap({ conn: 'offline', player: null }, 'menu').open, 'settings');
  assert.equal(tap({ conn: 'offline', player: null }, 'loadout'), null);
  assert.equal(tap({ conn: 'connecting', player: null }, 'battle'), null);
});

test('the turntable: the last unit when it is still in the loadout, else the Jackal, else the first', () => {
  assert.equal(turntableUnit(ROOKIE), 'light');
  assert.equal(turntableUnit(COMMANDER, 'heavy'), 'heavy');
  assert.equal(turntableUnit(COMMANDER, 'mortar'), 'light'); // owned but not in the loadout
  assert.equal(turntableUnit({ loadout: ['heavy', null, null, null, null, null] }), 'heavy');
  assert.equal(turntableUnit({ loadout: [null, null, null, null, null, null] }), 'light');
  assert.equal(turntableUnit(null), 'light');
});

test('a tap on the roller door is for the door, also before the player is there (#407)', () => {
  assert.deepEqual(tapUnit({ player: null }, { where: 'door' }), { door: true });
  assert.deepEqual(tapUnit({ player: COMMANDER }, { where: 'door' }), { door: true });
});

test('the stage gets the rest of the loadout in bay order, at most five, and the look', () => {
  const s = stageOf(COMMANDER, 'heavy');
  assert.equal(s.kind, 'heavy');
  assert.deepEqual(s.parked, ['buggy', 'light', 'breaker', 'lynx']);
  assert.deepEqual(s.look, { sticker: COMMANDER.sticker, camo: COMMANDER.camo });
  const six = { loadout: ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery'] };
  assert.equal(stageOf(six, 'light').parked.length, PARKED_MAX);
  assert.ok(!stageOf(six, 'light').parked.includes('light'));
});

test('a long name gets smaller letters, 16 characters fit', () => {
  assert.equal(nameSize('Marten'), 20);
  assert.ok(nameSize('Marten_Armor_016') < 20);
  assert.ok(nameSize('Marten_Armor_016') * 0.54 * 16 <= 160.5);
});

test('the made-up states of the hangar exist', () => {
  for (const code of ['J03a', 'J03b', 'J03g', 'J03e', 'S1', 'J03a-long']) assert.ok(STATES[code], code);
  assert.equal(STATES['J03a-long'].state.player.name.length, 16);
  assert.equal(STATES['J03a-long'].state.player.parts, 99999);
  assert.equal(STATES.J03e.over.route, 'settings');
});

const env = (over = {}) => ({ isApp: false, fullscreen: true, vibrate: true, offline: false, preset: { name: 'high', source: 'stored' }, accountRow: false, ...over });
const ids = (tab, e) => rowsOf(tab, e).map((r) => r.id);

test('settings: the battle sheet\'s three tabs, in order', () => assert.deepEqual([...TABS], ['Sound', 'Display', 'Game']));

test('settings: Sound and Display have the battle sheet\'s rows', () => {
  assert.deepEqual(ids('Sound', env()), ['sound', 'ambience', 'voice', 'haptics']);
  assert.deepEqual(ids('Sound', env({ vibrate: false })), ['sound', 'ambience', 'voice']);
  assert.deepEqual(ids('Display', env()), ['quality', 'showFps', 'unitSymbols', 'fullscreen']);
  assert.deepEqual(ids('Display', env({ isApp: true })), ['quality', 'showFps', 'unitSymbols']);
  const q = rowsOf('Display', env())[0].choices;
  assert.deepEqual(q.map((c) => c.id), ['auto', 'high', 'medium', 'low']);
  assert.deepEqual(q.filter((c) => c.pressed).map((c) => c.id), ['high']);
  assert.deepEqual(rowsOf('Display', env({ preset: { name: 'low', source: 'auto' } }))[0].choices.filter((c) => c.pressed).map((c) => c.id), ['auto']);
});

test('settings: Game has the hangar\'s rows, no Leave the battle, no Account before #282', () => {
  const game = ids('Game', env());
  assert.deepEqual(game.slice(0, 6), ['howto', 'ai', 'aiDifficulty', 'hints', 'battleLog', 'hintsAgain']);
  assert.ok(!game.includes('account') && !game.includes('leave'));
  assert.ok(ids('Game', env({ accountRow: true })).includes('account'));
});

test('settings: Fight the AI needs the server', () => {
  assert.equal(rowsOf('Game', env()).find((r) => r.id === 'ai').disabled, false);
  assert.equal(rowsOf('Game', env({ offline: true })).find((r) => r.id === 'ai').disabled, true);
});

test('settings: the battle page alone is a Developer row, only on a test page (?debug)', () => {
  assert.ok(!ids('Game', env()).includes('oldGame'), 'not for players (#283)');
  assert.ok(ids('Game', env({ developer: true })).includes('oldGame'));
});

test('settings: the version line and the addresses', () => {
  assert.equal(versionLine('5f062f3f1e2d3c4b\n'), 'Version 5f062f3');
  assert.equal(versionLine('dev'), 'Version dev');
  assert.equal(versionLine('unknown'), 'Version dev');
  assert.equal(versionLine('<!doctype html>'), 'Version dev');
  assert.equal(versionLine(''), 'Version dev');
  assert.equal(oldGameUrl('http://x/?journey=1&screen=J03a&insets=0,0,0,0&debug'), 'http://x/?debug=&journey=0');
  assert.equal(presetUrl('http://x/?q=a&preset=low', 'high', true), 'http://x/');
  assert.equal(presetUrl('http://x/?q=a', 'high', false), 'http://x/?preset=high');
  assert.equal(presetUrl('http://x/?preset=low', 'auto', true), 'http://x/');
});

test('the drive-in: the first time on the page and after a battle, never from a menu, never with reduced motion', () => {
  const a = createArrival();
  assert.equal(a.first(), 'drive'); // the app starts
  assert.equal(a.first(), 'stand'); // the hangar is shown again, from a menu
  assert.equal(a.afterBattle(), 'drive');
  assert.equal(a.first(), 'stand');
  assert.equal(a.afterBattle(true), 'stand'); // reduced motion
  const b = createArrival();
  assert.equal(b.first(true), 'stand');
  assert.equal(b.first(), 'stand'); // the page has had its arrival, calm or not
});

test('settings: the AI difficulty row (#302) is a choice of three, Normal by default, the stored pick pressed', () => {
  const row = (e) => rowsOf('Game', env(e)).find((r) => r.id === 'aiDifficulty');
  assert.equal(row().type, 'choice');
  assert.deepEqual(row().choices.map((c) => c.label), ['Easy', 'Normal', 'Hard']);
  assert.deepEqual(row().choices.filter((c) => c.pressed).map((c) => c.id), ['normal']);
  assert.deepEqual(row({ aiDifficulty: 'hard' }).choices.filter((c) => c.pressed).map((c) => c.id), ['hard']);
});

test('the parts plate opens the loadout like the Loadout button; offline it says why (#342)', async () => {
  const { tap } = await import('../src/journey/screens/hangar/model.js');
  const base = { player: { name: 'a', rank: 2, rp: 0, parts: 5, units: [], loadout: [], news: {} }, catalog: null };
  assert.deepEqual(tap({ ...base, conn: 'online' }, 'parts'), { open: 'loadout' });
  assert.deepEqual(tap({ ...base, conn: 'offline' }, 'parts'), { say: 'offline' });
});

test('a tap on a unit (#343): the turntable one opens its page, a parked one takes the turntable, nothing else does anything', () => {
  const s = online(COMMANDER);
  assert.deepEqual(tapUnit(s, { kind: 'light', where: 'turntable' }), { open: 'unit', params: { kind: 'light' } });
  assert.deepEqual(tapUnit(s, { kind: 'heavy', where: 'parked' }), { turntable: 'heavy' });
  assert.equal(tapUnit(s, null), null);
  assert.equal(tapUnit(s, { kind: 'nope', where: 'parked' }), null);
  assert.equal(tapUnit({ conn: 'online', player: null }, { kind: 'light', where: 'turntable' }), null);
  assert.deepEqual(tapUnit(online(COMMANDER, { conn: 'offline' }), { kind: 'light', where: 'turntable' }), { open: 'unit', params: { kind: 'light' } }); // offline: the page still opens
});

test('isTap: under 8 px and 300 ms (#343)', async () => {
  const { isTap, TAP_MOVE, TAP_MS } = await import('../src/journey/screens/hangar/model.js');
  const d = { x: 10, y: 10, t: 0 };
  assert.equal(isTap(d, { x: 10 + TAP_MOVE, y: 10, t: TAP_MS }), true);
  assert.equal(isTap(d, { x: 10 + TAP_MOVE + 1, y: 10, t: 50 }), false, 'moved: a drag');
  assert.equal(isTap(d, { x: 10, y: 10, t: TAP_MS + 1 }), false, 'held: not a tap');
});

test('view().short: the cheapest unit for sale, not owned, not locked by rank, out of reach (#342)', () => {
  const catalog = { ranks: [{ id: 1, units: ['buggy'] }], prices: { light: 500, heavy: 1000, mortar: 300 }, opens: { heavy: 9 } };
  const p = (over) => ({ ...COMMANDER, parts: 100, units: ['buggy'], loadout: ['buggy'], lastParts: [], ...over });
  const short = (player, cat = catalog) => view(online(player, { catalog: cat })).short;
  assert.match(short(p()), /: 200 short$/, 'mortar at 300 is the cheapest; heavy is locked by rank');
  assert.equal(short(p({ parts: 5000 })), null, 'payable');
  assert.equal(short(p(), null), null, 'no catalog');
  assert.equal(short(p(), { ranks: [], prices: {}, opens: {} }), null, 'no price');
  assert.equal(short(p({ units: ['buggy', 'mortar', 'light', 'heavy'] })), null, 'all owned');
});
