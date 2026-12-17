import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHints, HINTS, HINT_ORDER, HILL_GRADE, BASE_AFTER_S, enemyInView, groundEvent } from '../src/ui/hints.js';
import { hintActions } from '../src/ui/how_to_play.js';
import { fixtureLevel } from '../tools/level_fixture.js';

/** A hints model with a log of what it showed and what it saved. */
function make(opts = {}) {
  const log = [], saved = [];
  const h = createHints({ onChange: (id) => log.push(id), onSeen: (l) => saved.push(l), ...opts });
  let t = 0;
  // frame at `at` ms with the given state
  const f = (at, s = {}) => h.frame(t = at, s.selected ?? 0, s.enemy ?? false, s.wrecks ?? false, s.salvage ?? false, s.time ?? 0);
  return { h, log, saved, f };
}

test('the order of the hints on a fresh device: select, move, attack', () => {
  const { h, f } = make();
  h.start();
  assert.equal(f(0), 'select');
  h.event('select');
  assert.equal(f(16, { selected: 1 }), 'move');
  h.event('move');
  assert.equal(f(32, { selected: 1 }), null, 'an enemy is not in view yet');
  assert.equal(f(48, { selected: 1, enemy: true }), 'attack');
  h.event('attack');
  assert.equal(f(64, { selected: 1, enemy: true }), null);
});

test('each hint goes at once when the thing is done', () => {
  const { h, f, log } = make();
  h.start();
  f(0);
  h.event('select');
  assert.equal(h.current, 'move', 'no frame needed to leave the select hint');
  h.event('move');
  assert.equal(h.current, null);
  assert.deepEqual(log, ['select', 'move', null]);
});

test('the attack hint waits for an enemy in view and a selection, and an attack also ends the move hint', () => {
  const { h, f } = make();
  h.start();
  h.event('select');
  assert.equal(f(0, { selected: 1, enemy: true }), 'move', 'move comes before attack');
  h.event('attack');
  assert.equal(f(16, { selected: 1, enemy: true }), null);
  const b = make();
  b.h.start();
  b.h.event('select'); b.h.event('move');
  assert.equal(b.f(0, { selected: 0, enemy: true }), null, 'nothing selected: tapping an enemy does nothing');
  assert.equal(b.f(16, { selected: 2, enemy: true }), 'attack');
});

test('the attack hint is remembered once the enemy was in view, even if it leaves', () => {
  const { h, f } = make();
  h.start();
  h.event('select'); h.event('move');
  f(0, { selected: 1, enemy: true });
  assert.equal(f(16, { selected: 1, enemy: false }), 'attack');
});

test('once only: a second match shows none of the hints already seen', () => {
  const { h, f, saved } = make();
  h.start();
  h.event('select'); h.event('move'); h.event('attack');
  assert.deepEqual(saved.at(-1).sort(), ['attack', 'move', 'select']);
  h.stop();
  h.start();
  assert.equal(f(0), null);
  assert.equal(f(16, { selected: 1, enemy: true }), null);
});

test('the seen list loaded from storage is honoured, unknown ids are dropped', () => {
  const { h, f } = make({ seen: ['select', 'bogus'] });
  h.start();
  assert.equal(f(0), null);
  assert.equal(f(16, { selected: 1 }), 'move');
  assert.deepEqual(h.seenIds(), ['select']);
});

test('a hint gives up after its time: shown time only, and it counts as seen', () => {
  const { h, f } = make();
  h.start();
  assert.equal(f(0), 'select');
  for (let at = 250; at < HINTS.select.ms; at += 250) assert.equal(f(at), 'select');
  assert.equal(f(HINTS.select.ms + 250), null);
  assert.ok(h.seenIds().includes('select'));
});

test('a long gap between frames (a hidden tab) does not use up a hint', () => {
  const { h, f } = make();
  h.start();
  f(0);
  assert.equal(f(10 * 60 * 1000), 'select');
});

test('the tips hint comes after the third single selection, not before', () => {
  const { h, f } = make({ seen: ['select', 'move', 'attack'] });
  h.start();
  h.event('select'); h.event('select');
  assert.equal(f(0, { selected: 1 }), null);
  h.event('selectMany'); // a box or a double tap is not a single selection
  assert.equal(f(16, { selected: 3 }), null);
  h.event('select');
  assert.equal(f(32, { selected: 1 }), 'tips');
});

test('the red ring line: once, over any other hint, then gone', () => {
  const { h, f } = make();
  h.start();
  f(0);
  h.event('select');
  assert.equal(f(16, { selected: 1 }), 'move');
  h.event('refused');
  assert.equal(h.current, 'noRoute');
  assert.equal(f(32, { selected: 1 }), 'noRoute');
  let got = 'noRoute';
  for (let at = 282; at < 32 + HINTS.noRoute.ms + 1000 && got === 'noRoute'; at += 250) got = f(at, { selected: 1 });
  assert.equal(got, 'move', 'the line is over after its time, the earlier hint is back');
  h.event('refused');
  assert.equal(h.current, 'move', 'not a second time');
});

test('show hints again: reset brings every hint back', () => {
  const { h, f, saved } = make({ seen: HINT_ORDER });
  h.start();
  assert.equal(f(0), null);
  assert.equal(h.remaining(), 0);
  h.reset();
  assert.deepEqual(saved.at(-1), []);
  assert.equal(h.remaining(), HINT_ORDER.length);
  assert.equal(f(16), 'select');
});

test('the hints setting off, or no match, shows nothing; turning it on shows at once', () => {
  let on = false;
  const { h, f } = make({ enabled: () => on });
  assert.equal(f(0), null, 'not started');
  h.start();
  assert.equal(f(16), null, 'setting off');
  on = true;
  h.refresh();
  assert.equal(h.current, 'select');
  h.stop();
  assert.equal(h.current, null);
  h.event('select'); // events outside a match are ignored
  h.start();
  assert.equal(f(32), 'select');
});

test('a new match starts the once-per-match counters afresh', () => {
  const { h, f } = make({ seen: ['select', 'move', 'attack'] });
  h.start();
  h.event('select'); h.event('select'); h.event('select');
  assert.equal(h.current, 'tips');
  h.stop(); h.start();
  assert.equal(f(0, { selected: 1 }), null, 'the single selections are counted afresh');
  assert.equal(h.seenIds().includes('tips'), false, 'and tips was not shown to the end');
  h.event('select'); h.event('select'); h.event('select');
  assert.equal(h.current, 'tips');
});

test('every text is one short line', () => {
  for (const id of HINT_ORDER) assert.ok(HINTS[id].text.length <= 56, id);
  assert.equal(HINTS.noRoute.text, 'No route there');
});

test('enemyInView', () => {
  const view = { x: 0, z: 0, radius: 50 };
  const units = [{ side: 0, hp: 10, x: 1, z: 1 }, { side: 1, hp: 0, x: 1, z: 1 }, { side: 1, hp: 10, x: 80, z: 0 }];
  assert.equal(enemyInView(units, 0, view), false);
  units.push({ side: 1, hp: 10, x: 30, z: 30 });
  assert.equal(enemyInView(units, 0, view), true);
  assert.equal(enemyInView(units, 1, view), true, 'from side 1 the own tank of side 0 is the enemy');
  assert.equal(enemyInView([], 0, view), false);
});

test('the ground hints (polish task 18): no sight, then hills, each once a tank of yours meets it', () => {
  assert.equal(HINTS.sight.text, 'You can only hit what you can see');
  assert.equal(HINTS.hills.text, 'Hills slow you down');
  const { h, f } = make({ seen: ['select', 'move', 'attack'] });
  h.start();
  assert.equal(f(0, { selected: 1 }), null, 'nothing to say yet');
  h.event('uphill');
  assert.equal(h.current, 'hills');
  h.event('noSight');
  assert.equal(h.current, 'sight', 'no sight first: it explains a held fire');
  for (let at = 250; at <= HINTS.sight.ms + 500; at += 250) f(at, { selected: 1 });
  assert.equal(h.current, 'hills', 'then the hills');
});

test('groundEvent: a tank of yours holding fire without sight, or driving up a hill', () => {
  // A ramp of 20 % along x between x 150 and 250 on the fixture.
  const level = fixtureLevel({ shape: (x, z, g) => g + 0.2 * (Math.min(250, Math.max(150, x)) - 150) });
  const up = { side: 0, hp: 50, kind: 'light', x: 200, z: 141, heading: 0, speed: 3, target: null };
  assert.equal(groundEvent([up], 0, level), 'uphill');
  assert.equal(groundEvent([{ ...up, heading: Math.PI }], 0, level), null, 'downhill');
  assert.equal(groundEvent([{ ...up, speed: 0 }], 0, level), null, 'standing');
  assert.equal(groundEvent([{ ...up, x: 300 }], 0, level), null, 'flat');
  assert.equal(groundEvent([up], 1, level), null, 'the enemy\'s tank');
  assert.ok(HILL_GRADE < 0.2);
  const blind = { ...up, x: 300, speed: 0, target: 7, sight: false };
  assert.equal(groundEvent([up, blind], 0, level), 'noSight', 'no sight comes first');
  assert.equal(groundEvent([{ ...blind, sight: true }], 0, level), null);
  assert.equal(groundEvent([{ ...blind, sight: null }], 0, level), null, 'not known: nothing');
});

test('base hint after 120 s, salvage hint only with a wreck lying and no salvage tank', () => {
  assert.equal(BASE_AFTER_S, 120);
  assert.equal(HINTS.base.text, 'Destroy the enemy HQ, Workshop and Tank Works to win');
  assert.equal(HINTS.salvage.text, 'Tap your HQ to buy a Mule: it tows wrecks home');
  const a = make({ seen: ['select', 'move', 'attack'] });
  a.h.start();
  assert.equal(a.f(0, { selected: 1, time: 119 }), null, 'too early');
  assert.equal(a.f(16, { selected: 1, time: 120 }), 'base');
  const b = make({ seen: ['select', 'move', 'attack', 'base'] });
  b.h.start();
  assert.equal(b.f(0, { selected: 1 }), null, 'no wreck');
  const c = make({ seen: ['select', 'move', 'attack', 'base'] });
  c.h.start();
  assert.equal(c.f(0, { selected: 1, wrecks: true, salvage: true }), null, 'already has a salvage tank');
  assert.equal(c.f(16, { selected: 1, wrecks: true }), null, 'and it is not shown later either');
  assert.equal(b.f(32, { selected: 1, wrecks: true }), 'salvage');
  assert.equal(b.f(48, { selected: 1, wrecks: false }), null, 'the wreck is gone');
  assert.ok(HINT_ORDER.indexOf('base') < HINT_ORDER.indexOf('tips') && !HINT_ORDER.includes('plateau'));
});

/** A settings stand-in that records every write. */
function fakeSettings(hints = true) {
  const store = { hints }, writes = [];
  return { writes, getSetting: (k) => store[k], setSetting: (k, v) => { writes.push([k, v]); store[k] = v; return true; } };
}

test('"Show hints again" resets the seen list and leaves the hints setting alone (#42)', () => {
  for (const startOn of [true, false]) {
    const settings = fakeSettings(startOn);
    const { h } = make({ seen: ['select', 'move', 'attack'], enabled: () => settings.getSetting('hints') });
    const act = hintActions({ settings, hints: h });
    assert.equal(h.remaining(), 6);
    act.showAgain();
    assert.equal(h.remaining(), 9, 'every hint is back');
    assert.deepEqual(settings.writes, [], 'no write to the settings');
    assert.equal(settings.getSetting('hints'), startOn);
  }
  // with hints off, the reset shows nothing until they are turned on
  const settings = fakeSettings(false);
  const { h } = make({ enabled: () => settings.getSetting('hints') });
  h.start();
  hintActions({ settings, hints: h }).showAgain();
  assert.equal(h.current, null);
  hintActions({ settings, hints: h }).toggle();
  assert.equal(settings.getSetting('hints'), true);
  assert.equal(h.current, null, 'the model follows the setting through refresh, as the page does');
  h.refresh();
  assert.equal(h.current, 'select');
});

test('the hints switch only flips the setting; it never resets the seen list (#42)', () => {
  const settings = fakeSettings(true);
  const { h } = make({ seen: ['select'], enabled: () => settings.getSetting('hints') });
  const act = hintActions({ settings, hints: h });
  act.toggle();
  assert.deepEqual(settings.writes, [['hints', false]]);
  act.toggle();
  assert.deepEqual(settings.writes, [['hints', false], ['hints', true]]);
  assert.deepEqual(h.seenIds(), ['select'], 'seen is untouched');
});

test('a ring refused only while hints are off shows once hints are turned on (#43)', () => {
  let on = false;
  const { h, f } = make({ seen: ['select', 'move', 'attack'], enabled: () => on });
  h.start();
  f(0, { selected: 1 });
  h.event('refused');
  f(16, { selected: 1 });
  assert.equal(h.current, null, 'nothing shows while off');
  assert.equal(h.seenIds().includes('noRoute'), false, 'and it is not used up');
  on = true;
  h.refresh();
  assert.equal(h.current, 'noRoute');
  for (let at = 250; at <= HINTS.noRoute.ms + 500; at += 250) f(at, { selected: 1 });
  assert.equal(h.current, null, 'shown for its time, then gone');
  h.event('refused');
  assert.equal(h.current, null, 'seen on this device: not again');
});
