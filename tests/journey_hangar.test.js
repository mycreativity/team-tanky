// The hangar's and the settings sheet's models (#274): what is shown, what a tap does, what the stage is told. No DOM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { view, tap, turntableUnit, stageOf, PARKED_MAX } from '../src/journey/screens/hangar/model.js';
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

test('without the server Into battle is grey and does nothing; the rest still opens', () => {
  for (const conn of ['offline', 'maintenance', 'connecting']) {
    const s = online(COMMANDER, { conn });
    assert.equal(view(s).battle.disabled, true);
    assert.equal(tap(s, 'battle'), null);
    assert.equal(tap(s, 'loadout').open, 'loadout');
  }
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

test('the stage gets the rest of the loadout in bay order, at most four, and the look', () => {
  const s = stageOf(COMMANDER, 'heavy');
  assert.equal(s.kind, 'heavy');
  assert.deepEqual(s.parked, ['buggy', 'light', 'artillery']);
  assert.deepEqual(s.look, { sticker: COMMANDER.sticker, camo: COMMANDER.camo });
  const six = { loadout: ['buggy', 'mortar', 'lynx', 'light', 'heavy', 'artillery'] };
  assert.equal(stageOf(six, 'light').parked.length, PARKED_MAX);
  assert.ok(!stageOf(six, 'light').parked.includes('light'));
});

test('a long name gets smaller letters, 16 characters fit', () => {
  assert.equal(nameSize('Marten'), 25);
  assert.ok(nameSize('Marten_Steenweg1') < 25);
  assert.ok(nameSize('Marten_Steenweg1') * 0.54 * 16 <= 160.5);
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
  assert.deepEqual(game.slice(0, 5), ['howto', 'ai', 'hints', 'battleLog', 'hintsAgain']);
  assert.ok(!game.includes('account') && !game.includes('leave'));
  assert.ok(ids('Game', env({ accountRow: true })).includes('account'));
});

test('settings: Fight the AI needs the server', () => {
  assert.equal(rowsOf('Game', env()).find((r) => r.id === 'ai').disabled, false);
  assert.equal(rowsOf('Game', env({ offline: true })).find((r) => r.id === 'ai').disabled, true);
});

test('settings: the way back to the old game is in the Game tab', () => assert.ok(ids('Game', env()).includes('oldGame')));

test('settings: the version line and the addresses', () => {
  assert.equal(versionLine('5f062f3f1e2d3c4b\n'), 'Version 5f062f3');
  assert.equal(versionLine('dev'), 'Version dev');
  assert.equal(versionLine(''), 'Version dev');
  assert.equal(oldGameUrl('http://x/?journey=1&screen=J03a&insets=0,0,0,0&debug'), 'http://x/?debug=&journey=0');
  assert.equal(presetUrl('http://x/?q=a&preset=low', 'high', true), 'http://x/');
  assert.equal(presetUrl('http://x/?q=a', 'high', false), 'http://x/?preset=high');
  assert.equal(presetUrl('http://x/?preset=low', 'auto', true), 'http://x/');
});
