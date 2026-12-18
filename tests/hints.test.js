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
  for (const id of HINT_ORDER) assert.ok(HINTS[id].text.length <= (id === 'scorpion' ? 80 : 56), id); // the Scorpion's carries its two numbers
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
  assert.equal(HINTS.salvage.text, 'Wrecks are money: tap a Mule, then Automatic');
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
    assert.equal(h.remaining(), HINT_ORDER.length - 3);
    act.showAgain();
    assert.equal(h.remaining(), HINT_ORDER.length, 'every hint is back');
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

// ---- Issue #236: the opening explains itself

import { createOpening } from '../src/ui/mule_ui.js';
const OPEN = ['noRoute', 'select', 'move', 'attack', 'sight', 'hills', 'base', 'salvage', 'tips'];
/** A model with the hints of the old first match marked seen, and a frame that takes the opening's state `g`. */
function opening() {
  const log = [];
  const h = createHints({ seen: OPEN, onChange: (id) => log.push(id) });
  h.start();
  const f = (g, at = 0, selected = 0) => h.frame(at, selected, false, false, false, 0, { hq: false, hqDone: false, workshop: false, workshopDone: false, bought: false, mules: 1, plant: false, powerFull: false, lonelyScorpion: false, fighters: 0, selectedFighters: 0, muleSelected: false, ...g });
  return { h, f, log };
}

test('the opening: HQ, Workshop (the Mule first, then the card), buy a unit, a second Mule, a Plant; each goes when it is done', () => {
  const { h, f } = opening();
  assert.equal(f({}), 'hq');
  assert.equal(f({ hq: true }, 16), 'workshop', 'the HQ is ordered: now the Workshop, by tapping the Mule');
  assert.equal(f({ hq: true, muleSelected: true }, 32, 1), 'pick', 'the Mule is selected: pick the card');
  assert.equal(f({ hq: true, workshop: true }, 48), null, 'a Workshop ordered: nothing until it stands');
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true }, 64), 'buy');
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, fighters: 1 }, 80), 'mule');
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, fighters: 1, mules: 2 }, 96), null);
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, fighters: 1, mules: 2, powerFull: true }, 112), 'plant');
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, fighters: 1, mules: 2, powerFull: true, plant: true }, 128), null);
  assert.equal(h.remaining(), 2, 'all but the Scorpion\'s and the Tank Works upgrade\'s are done');
});

test('issue #249: a selected level 1 Tank Works gets the upgrade hint, until a Tank Works is upgraded or upgrading; createOpening reads both', () => {
  const h = createHints({ seen: ['hq', 'workshop', 'pick', 'buy', 'mule', 'plant', 'scorpion', 'select', 'move', 'attack'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, mules: 2, fighters: 1, selectedFighters: 0, worksSelected: false, worksUp: false };
  assert.equal(h.frame(0, 0, false, false, false, 0, game), null, 'not selected: no hint');
  assert.equal(h.frame(16, 0, false, false, false, 0, { ...game, worksSelected: true }), 'works');
  assert.match(HINTS.works.text, /Tank Works/);
  assert.equal(h.frame(32, 0, false, false, false, 0, { ...game, worksSelected: true, worksUp: true }), null, 'upgrading: done');
  assert.ok(h.seenIds().includes('works'));
  const o = createOpening();
  const tw = { id: 7, side: 0, kind: 'tankWorks', built: 1, level: 1, upgrade: 0 };
  const base = { units: [], structures: [tw], planned: [], side: 0, build: null, selected: (id) => id === 7, hqNet: { made: 0, used: 0 } };
  assert.deepEqual([o.update(base).worksSelected, o.state.worksUp], [true, false]);
  assert.deepEqual([o.update({ ...base, structures: [{ ...tw, upgrade: 0.2 }] }).worksSelected, o.state.worksUp], [false, true]);
  assert.deepEqual([o.update({ ...base, selected: () => false }).worksSelected, o.state.worksUp], [false, false]);
});

test('a player who jumps ahead never sees the steps he skipped, and they stay seen', () => {
  const { h, f, log } = opening();
  assert.equal(f({ hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, fighters: 1, mules: 2 }), null);
  assert.deepEqual(h.seenIds().filter((id) => !OPEN.includes(id)).sort(), ['buy', 'hq', 'mule', 'pick', 'workshop']);
  assert.deepEqual(log.filter(Boolean), [], 'not shown even once');
});

test('the Mule is not a tank: selecting it gives no "move" hint, and "select" waits for a tank to exist', () => {
  const h = createHints({ seen: ['hq', 'workshop', 'pick', 'buy', 'mule', 'plant', 'scorpion'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: false, mules: 1, plant: false, powerFull: false, lonelyScorpion: false, fighters: 0, selectedFighters: 0, muleSelected: true };
  assert.equal(h.frame(0, 1, false, false, false, 0, game), null, 'a Mule selected, no tank yet: no "move"');
  assert.equal(h.frame(16, 0, false, false, false, 0, game), null, 'no tank to select yet');
  assert.equal(h.frame(32, 0, false, false, false, 0, { ...game, fighters: 1 }), 'select');
  assert.equal(h.frame(48, 1, false, false, false, 0, { ...game, fighters: 1, selectedFighters: 1 }), 'move');
});

test('a Scorpion without another unit gets the hint with its two numbers; with company it does not', () => {
  const h = createHints({ seen: ['hq', 'workshop', 'pick', 'buy', 'mule', 'plant', 'select', 'move', 'attack'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, mules: 2, lonelyScorpion: true, fighters: 1, selectedFighters: 0 };
  assert.equal(h.frame(0, 0, false, false, false, 0, game), 'scorpion');
  assert.match(HINTS.scorpion.text, /30 m/);
  assert.match(HINTS.scorpion.text, /40 m/);
  assert.equal(h.frame(16, 0, false, false, false, 0, { ...game, lonelyScorpion: false, fighters: 2 }), null);
});

test('createOpening reads the match: the HQ ordered counts, the second Mule queued counts, a unit bought stays bought, the HQ network decides the power', () => {
  const o = createOpening();
  const base = { units: [], structures: [], planned: [], side: 0, build: null, selected: () => false, hqNet: { made: 0, used: 0 } };
  assert.equal(o.update(base).hq, false);
  assert.equal(o.update({ ...base, planned: [{ kind: 'hq' }] }).hq, true);
  const hq = { side: 0, kind: 'hq', built: 1, ruin: false }, w = { side: 0, kind: 'workshop', built: 1, ruin: false };
  const mule = { id: 1, side: 0, kind: 'salvage', hp: 50 }, hare = { id: 2, side: 0, kind: 'buggy', hp: 50 };
  let g = o.update({ ...base, structures: [hq, w], units: [mule], build: { hq: { queue: ['salvage'] }, workshop: { queue: [] } }, hqNet: { made: 2, used: 1 } });
  assert.deepEqual([g.hqDone, g.workshopDone, g.mules, g.bought, g.powerFull], [true, true, 2, false, false], 'a Mule in the queue counts as the second one');
  g = o.update({ ...base, structures: [hq, w], units: [mule, hare], selected: (id) => id === 1, hqNet: { made: 2, used: 2 } });
  assert.deepEqual([g.bought, g.fighters, g.selectedFighters, g.muleSelected, g.powerFull], [true, 1, 0, true, true]);
  g = o.update({ ...base, structures: [hq, w], units: [mule], hqNet: { made: 2, used: 2 } });
  assert.equal(g.bought, true, 'the unit died: it was still bought');
  o.reset();
  assert.equal(o.state.bought, false);
  g = o.update({ ...base, structures: [hq], units: [mule, { id: 3, side: 0, kind: 'artillery', hp: 9 }] });
  assert.equal(g.lonelyScorpion, true);
  g = o.update({ ...base, structures: [hq], units: [mule, { id: 3, side: 0, kind: 'artillery', hp: 9 }, hare] });
  assert.equal(g.lonelyScorpion, false);
});
