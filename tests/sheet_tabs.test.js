// The sheets' tabs (issue #107): the remembered tab, and How to play's Tanks tab built from the unit table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickTab } from '../src/ui/sheet_tabs.js';
import { TANK_CARDS, builtAt, ROLES } from '../src/ui/how_to_play.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { UNIT_NAMES } from '../src/ui/names.js';

test('a sheet opens on its remembered tab while that is still a tab, else on its first', () => {
  const names = ['Sound', 'Display', 'Game'];
  assert.equal(pickTab(names, 'Game'), 'Game');
  assert.equal(pickTab(names, null), 'Sound');
  assert.equal(pickTab(names, 'Overlays'), 'Sound');
  assert.equal(pickTab(names, 'nothing', 'Display'), 'Display');
});

test('How to play\'s Tanks tab has a card per unit kind, with its name, where it is built and its role', () => {
  assert.deepEqual(TANK_CARDS.map((c) => c.kind), UNIT_KINDS);
  for (const c of TANK_CARDS) {
    assert.equal(c.name, UNIT_NAMES[c.kind]);
    assert.ok(c.role.length > 10, c.kind);
    assert.match(c.at, /^Built at /);
    assert.doesNotMatch(c.role, /Built at the (wheeled|tracked) extension/, 'the card says where once');
  }
  assert.equal(builtAt('light'), 'Built at the wheeled extension');
  assert.equal(builtAt('heavy'), 'Built at the tracked extension');
  assert.equal(builtAt('artillery'), 'Built at the wheeled extension', 'no upgraded building (#295)');
  assert.equal(builtAt('nothing'), '');
  assert.doesNotMatch(ROLES, /repair|Mule|salvage|cable/i, 'no removed mechanic in the roles text (#294)');
});
