import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { article, UNIT_NAMES, DEFENCE_NAME, unitName, tileName, structureName } from '../src/ui/names.js';
import { KINDS } from '../src/sim/kinds.js';
import { STRUCTURES } from '../src/sim/structures.js';
import { EXPLAIN, GROUPS } from '../src/admin/groups.js';
import { HINTS } from '../src/ui/hints.js';
import { ROLES } from '../src/ui/how_to_play.js';

test('the unit names are the ones players read, everywhere', () => {
  assert.deepEqual(UNIT_NAMES, { light: 'Jackal', heavy: 'Bison', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', artillery: 'Scorpion', howitzer: 'Heron', breaker: 'Rhino', airdefence: 'Mantis', dragonfly: 'Dragonfly', atgm: 'Viper', uav: 'Kestrel', laser: 'Gecko', bomber: 'Condor', airstrike: 'Vulture', radar: 'Owl', raider: 'Fox', picket: 'Armadillo', superheavy: 'Bear' }); // dragonfly: the sandbox-only trial (issue #265)
  assert.equal(DEFENCE_NAME, 'Hornet');
  assert.equal(unitName('salvage'), 'salvage', 'the Mule is gone (#294): an unknown kind comes back as it is');
  assert.deepEqual([GROUPS.light, GROUPS.heavy], ['Jackal', 'Bison']);
  assert.match(EXPLAIN['hq.defence.range'], /Hornet/);
  assert.match(ROLES, /Bison.*Jackal/);
  for (const t of [...Object.values(EXPLAIN), ...Object.values(HINTS).map((h) => h.text), ROLES]) assert.doesNotMatch(t, /\b(light|heavy|salvage) tanks?\b/i, t);
});

test('the new texts (How to play, vision) carry the names too', async () => {
  assert.match(EXPLAIN['vision.light'], /Jackal/);
  assert.match(EXPLAIN['hq.defence.arc'], /Hornet/);
  assert.doesNotMatch(Object.values(EXPLAIN).join(' '), /\b(light|heavy|salvage) tanks?\b/i);
});

test('issue #360: every kind has a tile name of at most 9 characters; the extensions have a short one', () => {
  assert.equal(tileName('extWheeled'), 'Wheeled');
  assert.equal(tileName('extTracked'), 'Tracked');
  assert.equal(structureName('extWheeled'), 'Wheeled extension', 'the tooltip and the screen reader keep the full name');
  for (const k of [...Object.keys(KINDS), ...Object.keys(STRUCTURES).filter((s) => s !== 'hq')]) {
    assert.notEqual(tileName(k), k, `${k} has a name`);
    assert.ok(tileName(k).length <= 9, `${tileName(k)} fits a tile`);
  }
});

test('issue #360: the name is written once, when the button is made, and shows', () => {
  for (const [file, cls] of [['buy_panel', 'buy-name'], ['build_mode', 'build-name']]) {
    const src = readFileSync(new URL(`../src/ui/${file}.js`, import.meta.url), 'utf8');
    assert.equal(src.split('tileName(').length, 2, `${file}: one use`);
    assert.equal(src.split(cls).length, 2, `${file}: ${cls} is only in the button's template, never looked up again`);
    assert.match(src, new RegExp(`innerHTML = .*tile-foot"><span class="${cls}" aria-hidden="true">\\$\\{tileName\\(kind\\)\\}`));
  }
  const css = readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /:is\(\.buy-name, \.build-name\)\s*\{[^}]*display:\s*none/);
});

test('an Owl, an HQ, a Hornet, a Hare', () => {
  assert.deepEqual(['Owl', 'HQ', 'Hornet', 'Hare', 'Airbase', unitName('uav')].map(article), ['an', 'an', 'a', 'a', 'an', 'a']);
});
