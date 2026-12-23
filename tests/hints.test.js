import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHints, FOUND_MS, HINTS, HINT_ORDER, HILL_GRADE, BASE_AFTER_S, enemyInView, groundEvent, tooCloseText } from '../src/ui/hints.js';
import { hintActions } from '../src/ui/how_to_play.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { RULES } from '../src/sim/rules.js';
import { createOpening } from '../src/ui/mule_ui.js';
import { liftOver } from '../src/ui/hints_view.js';

/** A hints model with a log of what it showed and what it saved. */
function make(opts = {}) {
  const log = [], saved = [];
  const h = createHints({ onChange: (id) => log.push(id), onSeen: (l) => saved.push(l), ...opts });
  let t = 0;
  // frame at `at` ms with the given state
  const f = (at, s = {}) => h.frame(t = at, s.selected ?? 0, s.enemy ?? false, s.time ?? 0);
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
  for (const id of HINT_ORDER) assert.ok(HINTS[id].text.length <= (id === 'scorpion' || id === 'viper' ? 80 : 56), id); // the Scorpion's carries its two numbers, the Viper's its set-up time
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

test('base hint after 120 s; no salvage hint (#294)', () => {
  assert.equal(BASE_AFTER_S, 120);
  assert.equal(HINTS.base.text, 'Destroy the enemy HQ to win');
  assert.equal(HINTS.salvage, undefined);
  const a = make({ seen: ['select', 'move', 'attack'] });
  a.h.start();
  assert.equal(a.f(0, { selected: 1, time: 119 }), null, 'too early');
  assert.equal(a.f(16, { selected: 1, time: 120 }), 'base');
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

const OPEN = ['noRoute', 'select', 'move', 'attack', 'sight', 'hills', 'base', 'tips'];
/** A model with the hints of the old first match marked seen, and a frame that takes the opening's state `g`. */
function opening() {
  const log = [];
  const h = createHints({ seen: OPEN, onChange: (id) => log.push(id) });
  h.start();
  const f = (g, at = 0, selected = 0) => h.frame(at, selected, false, 0, { hq: true, hqDone: true, workshop: false, workshopDone: false, bought: false, plant: false, powerFull: false, lonelyScorpion: false, viperWaits: false, fighters: 0, selectedFighters: 0, ...g });
  return { h, f, log };
}

test('the opening (#294: the HQ stands from the start): the Workshop from the HQ, buy a unit, a Plant; each goes when it is done', () => {
  const { h, f } = opening();
  assert.equal(f({}), 'workshop', 'the HQ stands: the Workshop, from its menu');
  assert.match(HINTS.workshop.text, /HQ/);
  assert.equal(f({ workshop: true }, 16), null, 'a Workshop rises: nothing until it stands');
  assert.equal(f({ workshop: true, workshopDone: true }, 32), 'buy');
  assert.equal(f({ workshop: true, workshopDone: true, bought: true, fighters: 1 }, 48), null);
  assert.equal(f({ workshop: true, workshopDone: true, bought: true, fighters: 1, powerFull: true }, 64), 'plant');
  assert.equal(f({ workshop: true, workshopDone: true, bought: true, fighters: 1, powerFull: true, plant: true }, 80), null);
  assert.equal(h.remaining(), 4, 'all but the Scorpion\'s, the Viper\'s and the Owl\'s two are done');
  for (const id of ['hq', 'pick', 'mule', 'salvage']) assert.ok(!HINT_ORDER.includes(id), id);
});

test('a player who jumps ahead never sees the steps he skipped, and they stay seen', () => {
  const { h, f, log } = opening();
  assert.equal(f({ workshop: true, workshopDone: true, bought: true, fighters: 1 }), null);
  assert.deepEqual(h.seenIds().filter((id) => !OPEN.includes(id)).sort(), ['buy', 'workshop']);
  assert.deepEqual(log.filter(Boolean), [], 'not shown even once');
});

test('"select" waits for a tank to exist, "move" for a selected one', () => {
  const h = createHints({ seen: ['workshop', 'buy', 'plant', 'scorpion'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: false, plant: false, powerFull: false, lonelyScorpion: false, viperWaits: false, fighters: 0, selectedFighters: 0 };
  assert.equal(h.frame(16, 0, false, 0, game), null, 'no tank to select yet');
  assert.equal(h.frame(32, 0, false, 0, { ...game, fighters: 1 }), 'select');
  assert.equal(h.frame(48, 1, false, 0, { ...game, fighters: 1, selectedFighters: 1 }), 'move');
});

test('a Scorpion without another unit gets the hint with its two numbers; with company it does not', () => {
  const h = createHints({ seen: ['workshop', 'buy', 'plant', 'select', 'move', 'attack'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, lonelyScorpion: true, fighters: 1, selectedFighters: 0 };
  assert.equal(h.frame(0, 0, false, 0, game), 'scorpion');
  assert.match(HINTS.scorpion.text, /30 m/);
  assert.match(HINTS.scorpion.text, /25 m/);
  assert.equal(h.frame(16, 0, false, 0, { ...game, lonelyScorpion: false, fighters: 2 }), null);
});

test('createOpening reads the match: a unit queued or bought counts and stays bought, the side power decides the Plant hint', () => {
  const o = createOpening();
  const base = { units: [], structures: [], side: 0, build: null, selected: () => false, hqNet: { made: 0, used: 0 } };
  assert.equal(o.update(base).hq, false);
  const hq = { side: 0, kind: 'hq', built: 1, ruin: false }, w = { side: 0, kind: 'extWheeled', built: 1, ruin: false }; // #295: an HQ extension
  const hare = { id: 2, side: 0, kind: 'buggy', hp: 50 };
  let g = o.update({ ...base, structures: [hq, w], build: { extWheeled: { queue: [] } }, hqNet: { made: 2, used: 1 } });
  assert.deepEqual([g.hq, g.hqDone, g.workshopDone, g.bought, g.powerFull], [true, true, true, false, false]);
  g = o.update({ ...base, structures: [hq, w], build: { extWheeled: { queue: ['buggy'] } }, hqNet: { made: 2, used: 2 } });
  assert.deepEqual([g.bought, g.powerFull], [true, true], 'a unit in the queue counts as bought');
  o.reset();
  g = o.update({ ...base, structures: [hq, w], units: [hare], selected: (id) => id === 2 });
  assert.deepEqual([g.bought, g.fighters, g.selectedFighters], [true, 1, 1]);
  g = o.update({ ...base, structures: [hq, w] });
  assert.equal(g.bought, true, 'the unit died: it was still bought');
  o.reset();
  assert.equal(o.state.bought, false);
  g = o.update({ ...base, structures: [hq], units: [{ id: 3, side: 0, kind: 'artillery', hp: 9 }] });
  assert.equal(g.lonelyScorpion, true);
  g = o.update({ ...base, structures: [hq], units: [{ id: 3, side: 0, kind: 'artillery', hp: 9 }, hare] });
  assert.equal(g.lonelyScorpion, false);
});

test('the Viper (#262): while one lives and none is set up, the hint names its set-up time; it goes once one is set up', () => {
  const h = createHints({ seen: ['workshop', 'buy', 'plant', 'scorpion', 'select', 'move', 'attack'] });
  h.start();
  const game = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, lonelyScorpion: false, viperWaits: true, fighters: 1, selectedFighters: 0 };
  assert.equal(h.frame(0, 0, false, 0, game), 'viper');
  assert.match(HINTS.viper.text, new RegExp(`Viper fires after ${RULES.atgm.setupTime} s standing still`));
  assert.equal(h.frame(16, 0, false, 0, { ...game, viperWaits: false }), null);
  const o = createOpening(), base = { units: [], structures: [], side: 0, build: null, selected: () => false, hqNet: { made: 0, used: 0 } };
  const v = { id: 4, side: 0, kind: 'atgm', hp: 60, deploy: 1 };
  assert.equal(o.update({ ...base, units: [v] }).viperWaits, true);
  assert.equal(o.update({ ...base, units: [{ ...v, deploy: 2 }] }).viperWaits, false);
  assert.equal(o.update({ ...base, units: [{ ...v, side: 1 }] }).viperWaits, false, 'not the enemy\'s');
});

test('an attack order on a target inside a unit\'s minimum range says so (#346): Viper, Beetle, Heron; not the Scorpion, not a unit that can reach', () => {
  const at = (id, kind, x) => ({ id, kind, x, z: 0, side: 0, hp: 100 });
  const foe = { id: 99, kind: 'light', x: 10, z: 0, side: 1 };
  const own = [at(1, 'atgm', 0), at(2, 'mortar', 0), at(3, 'howitzer', 0), at(4, 'artillery', 0), at(5, 'light', 0)];
  const min = (k) => RULES[k].minRange;
  assert.equal(tooCloseText([1], { ...foe, x: min('atgm') - 1 }, own), `Too close: Viper cannot fire inside ${min('atgm')} m`);
  assert.equal(tooCloseText([1], { ...foe, x: min('atgm') }, own), null, 'at the minimum range the sim fires');
  assert.equal(tooCloseText([2], { ...foe, x: min('mortar') - 1 }, own), `Too close: Beetle cannot fire inside ${min('mortar')} m`);
  assert.equal(tooCloseText([3], { ...foe, x: min('howitzer') - 1 }, own), `Too close: Heron cannot fire inside ${min('howitzer')} m`);
  assert.equal(tooCloseText([4], { ...foe, x: 1 }, own), null, 'the Scorpion takes no attack order');
  assert.equal(tooCloseText([5], { ...foe, x: 1 }, own), null, 'a gun with no minimum range');
  assert.equal(tooCloseText([1, 2], { ...foe, x: 5 }, own), `Too close: Viper cannot fire inside ${min('atgm')} m; Beetle cannot fire inside ${min('mortar')} m`, 'a mixed group names each kind once');
  assert.equal(tooCloseText([1, 1], { ...foe, x: 5 }, own), `Too close: Viper cannot fire inside ${min('atgm')} m`);
  assert.equal(tooCloseText([1], { ...foe, x: 5 }, []), null, 'a unit the page does not know');
});

test('a building target counts by its footprint gap, as the sim does (#346)', () => {
  const viper = [{ id: 1, kind: 'atgm', x: 0, z: 0 }];
  const b = (x) => ({ id: 7001, building: true, x, z: 0, heading: 0, length: 10, width: 10 }); // its near edge is at x - 5
  const m = RULES.atgm.minRange;
  assert.match(tooCloseText([1], b(m + 4), viper), /^Too close: Viper/, 'the centre is outside the minimum, the edge inside');
  assert.equal(tooCloseText([1], b(m + 5), viper), null);
});

test('too close to a base counts to the nearest part of it: a hall as the HQ (#385)', () => {
  const viper = [{ id: 1, kind: 'atgm', x: 0, z: 0 }], m = RULES.atgm.minRange;
  const box = (x) => ({ x, z: 0, heading: 0, length: 10, width: 10 });
  const base = (hall) => ({ ...box(100), id: 7001, building: true, parts: [box(100), box(hall)] });
  assert.match(tooCloseText([1], base(m + 4), viper), /^Too close: Viper/, 'its hall is inside the minimum');
  assert.equal(tooCloseText([1], base(m + 5), viper), null);
  const both = (hall, hq) => ({ ...box(hq), id: 7001, building: true, parts: [box(hq), box(hall)] }), R = RULES.atgm;
  assert.equal(tooCloseText([1], both(m, m + 12), viper), null, 'too near the hall, but the HQ behind it is in its range: it fires at that');
  assert.match(tooCloseText([1], both(m, R.range + 6), viper), /^Too close: Viper/, 'the HQ is out of its range');
});

test('the too-close line shows over other hints for 4 s, is not saved as seen, and comes again at the next order (#346)', () => {
  const { h, log, saved, f } = make();
  h.start();
  assert.equal(f(0, { selected: 1 }), 'move');
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.equal(h.current, 'tooClose');
  assert.equal(h.textOf('tooClose'), 'Too close: Viper cannot fire inside 15 m');
  assert.equal(f(100, { selected: 1 }), 'tooClose');
  h.event('tooClose', 'Too close: Beetle cannot fire inside 12 m');
  assert.equal(log.at(-1), 'tooClose', 'a new text under a showing line tells the view');
  assert.equal(h.textOf('tooClose'), 'Too close: Beetle cannot fire inside 12 m');
  let got = 'tooClose';
  for (let at = 350; at < 100 + HINTS.tooClose.ms + 1000 && got === 'tooClose'; at += 250) got = f(at, { selected: 1 });
  assert.equal(got, 'move', 'the hint under it is back');
  assert.equal(saved.flat().includes('tooClose'), false, 'never saved as seen');
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.equal(h.current, 'tooClose', 'again at the next order');
  h.event('tooClose', '');
  assert.equal(h.textOf('tooClose'), 'Too close: Viper cannot fire inside 15 m', 'an empty text is no event');
});

test('the too-close line is dropped while hints are off or no match is played (#346)', () => {
  let on = false;
  const { h } = make({ enabled: () => on });
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  h.start();
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.equal(h.current, null, 'hints off');
  on = true; h.refresh();
  assert.notEqual(h.current, 'tooClose', 'and it does not come back when they are turned on');
});

test('a refusal in words (a tap on a radar contact, #390) shows at once and goes again, also for a player who has seen every hint', () => {
  const h = createHints({ seen: [...HINT_ORDER] });
  h.start();
  assert.equal(h.busy, false, 'nothing to do');
  h.event('line', 'Reloading');
  assert.deepEqual([h.busy, h.textOf(h.current)], [true, 'Reloading']);
  let at = 0;
  while (h.busy && at < 10000) h.frame(at += 200, 1, false, 5);
  assert.ok(at > 3000 && at < 5000, `gone after ${at} ms`);
});

// ---- The Owl's two hints (#402, design J08ah)

const PLAY = { hq: true, hqDone: true, workshop: true, workshopDone: true, bought: true, plant: true, powerFull: false, lonelyScorpion: false, viperWaits: false, owlUp: false, owlFound: false, owlTarget: false, fighters: 3, selectedFighters: 0 };
const NOT_OWL = HINT_ORDER.filter((id) => !id.startsWith('owl'));
/** A model for a player who has seen all but the Owl's hints, and `run(ms, g)`: frames of 100 ms with the state `g`; it gives the line at the end. */
function owlHints(opts = {}) {
  const saved = [], h = createHints({ seen: NOT_OWL, onSeen: (l) => saved.push(l), ...opts });
  h.start();
  let at = 0;
  const run = (ms, g = {}) => { for (const end = at + ms; at < end;) h.frame(at += 100, 1, false, 5, { ...PLAY, ...g }); return h.current; };
  return { h, saved, run };
}

test('the first hint of the Owl: from the mast up until a contact has stood on the map for 6 s, once per player', () => {
  const { h, run } = owlHints();
  assert.equal(run(500), null, 'no mast up');
  assert.equal(run(20000, { owlUp: true }), 'owlMap', 'nothing found yet: it stays');
  assert.equal(h.textOf('owlMap'), 'What the radar finds stands on the small map');
  assert.equal(run(FOUND_MS - 1000, { owlUp: true, owlFound: true }), 'owlMap');
  assert.equal(run(1000), null, 'the mast goes down: the line goes, it is not done');
  assert.equal(run(500, { owlUp: true, owlFound: true }), 'owlMap', 'and comes back');
  assert.equal(run(700, { owlUp: true, owlFound: true }), null, 'six seconds in all');
  assert.equal(run(5000, { owlUp: true, owlFound: true }), null, 'not again');
  assert.ok(h.seenIds().includes('owlMap'));
  h.reset();
  assert.equal(h.seenIds().length, 0, '"Show hints again" brings it back with the others');
});

test('the second hint of the Owl: a target in reach, until one is tapped', () => {
  const { h, saved, run } = owlHints({ seen: [...NOT_OWL, 'owlMap'] });
  assert.equal(run(500, { owlUp: true, owlFound: true }), null, 'no Viper that can fire');
  assert.equal(run(9000, { owlUp: true, owlFound: true, owlTarget: true }), 'owlTarget');
  assert.equal(h.textOf('owlTarget'), 'Tap a target the radar found');
  assert.equal(run(500, { owlUp: true, owlFound: true }), null, 'gone with the target');
  assert.equal(run(500, { owlUp: true, owlTarget: true }), 'owlTarget', 'and back with the next one');
  h.event('target');
  assert.equal(h.current, null);
  assert.ok(saved.at(-1).includes('owlTarget'));
  const early = owlHints();
  early.h.event('target');
  assert.equal(early.run(500, { owlUp: true, owlTarget: true }), 'owlMap');
  assert.ok(early.h.seenIds().includes('owlTarget'), 'a player who taps one before the hint knows it');
});

test('the Owl\'s hints wait for the opening and the first orders, and stay away with hints off; a refusal goes over them', () => {
  const all = { owlUp: true, owlFound: true, owlTarget: true };
  const first = createHints(); first.start();
  assert.equal(first.frame(0, 0, false, 0, { ...PLAY, ...all, hqDone: true, workshop: false, workshopDone: false, bought: false }), 'workshop');
  assert.equal(first.frame(16, 0, false, 0, { ...PLAY, ...all }), 'select');
  const late = createHints({ seen: NOT_OWL.filter((id) => !['sight', 'hills', 'base', 'tips'].includes(id)) }); late.start();
  assert.equal(late.frame(0, 0, false, BASE_AFTER_S, { ...PLAY, ...all }), 'owlMap', 'before what stays true all battle');
  const { h, run } = owlHints();
  run(500, all);
  h.event('refused');
  assert.equal(h.current, 'owlMap', 'a player who has seen "No route there" does not see it again');
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.deepEqual([h.current, h.low], ['tooClose', false]);
  assert.equal(run(HINTS.tooClose.ms + 500, all), 'owlMap', 'and it is back after the refusal');
  assert.equal(h.low, true);
  const off = owlHints({ enabled: () => false });
  assert.equal(off.run(9000, all), null);
  assert.deepEqual(off.h.seenIds().filter((id) => id.startsWith('owl')), [], 'and they are not used up');
});

test('"Reloading" and "Contact lost" show with hints off too, for their time; the other refusals keep away (J08ah)', () => {
  const { h, run } = owlHints({ enabled: () => false });
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.equal(h.current, null);
  h.event('refused');
  assert.equal(run(500), null);
  h.event('line', 'Reloading');
  assert.deepEqual([h.current, h.textOf('tooClose'), h.low], ['tooClose', 'Reloading', true]);
  h.event('tooClose', 'Too close: Viper cannot fire inside 15 m');
  assert.equal(h.textOf('tooClose'), 'Reloading', 'a dropped line does not take its place');
  assert.equal(run(3500), 'tooClose');
  assert.equal(run(1000), null, 'gone after 4 s');
  h.event('line', 'Contact lost');
  h.stop();
  assert.equal(h.current, null, 'not after the battle');
});

test('createOpening passes on what the Owl shows; without one its hints have no cause', () => {
  const o = createOpening(), base = { units: [], structures: [], side: 0, build: null, selected: () => false, hqNet: { made: 0, used: 0 } };
  const owl = (g) => [g.owlUp, g.owlFound, g.owlTarget];
  assert.deepEqual(owl(o.update({ ...base, owl: { up: true, found: true, target: false } })), [true, true, false]);
  assert.deepEqual(owl(o.update(base)), [false, false, false]);
});

test('a line of the Owl never lies on a target: it rises just over the ones under it (J08t)', () => {
  const line = { left: 300, right: 540, top: 280, bottom: 310 };
  const clear = (lift, t) => t.every(({ x, y }) => x < line.left || x > line.right || y < line.top - lift || y > line.bottom - lift);
  assert.equal(liftOver(line, []), 0);
  assert.equal(liftOver(line, [{ x: 400, y: 200 }, { x: 100, y: 295 }]), 0, 'none under it');
  const one = [{ x: 400, y: 295 }], chain = [{ x: 310, y: 300 }, { x: 500, y: 262 }, { x: 420, y: 225 }];
  assert.ok(liftOver(line, one) > 15 && liftOver(line, one) < 60, `just over it: ${liftOver(line, one)}`);
  assert.ok(clear(liftOver(line, one), one));
  assert.ok(clear(liftOver(line, chain), chain), 'the place over one target is not on the next');
  assert.equal(liftOver(line, chain, 0), 0, 'only the first n count');
  const column = [300, 240, 180, 120, 60].map((y) => ({ x: 400, y }));
  assert.equal(line.top - liftOver(line, column), 60, 'a whole column of them: it stops under the top bar');
});
