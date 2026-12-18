import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNIT_NAMES, DEFENCE_NAME, unitName } from '../src/ui/names.js';
import { EXPLAIN, GROUPS } from '../src/admin/groups.js';
import { HINTS } from '../src/ui/hints.js';
import { ROLES } from '../src/ui/how_to_play.js';

test('the unit names are the ones players read, everywhere', () => {
  assert.deepEqual(UNIT_NAMES, { light: 'Jackal', heavy: 'Bison', salvage: 'Mule', buggy: 'Hare', mortar: 'Beetle', lynx: 'Lynx', artillery: 'Scorpion', howitzer: 'Heron', breaker: 'Rhino', airdefence: 'Mantis', dragonfly: 'Dragonfly', atgm: 'Viper', jammer: 'Bat', uav: 'Kestrel' }); // dragonfly: the sandbox-only trial (issue #265)
  assert.equal(DEFENCE_NAME, 'Hornet');
  assert.equal(unitName('salvage'), 'Mule');
  assert.deepEqual([GROUPS.light, GROUPS.heavy, GROUPS.salvage], ['Jackal', 'Bison', 'Mule']);
  assert.match(EXPLAIN['hq.defence.range'], /Hornet/);
  assert.match(HINTS.salvage.text, /Mule/);
  assert.match(ROLES, /Bison.*Jackal/);
  for (const t of [...Object.values(EXPLAIN), HINTS.salvage.text, ROLES]) assert.doesNotMatch(t, /\b(light|heavy|salvage) tanks?\b/i, t);
});

test('the new texts (scrap hint, How to play, vision) carry the names too', async () => {
  assert.match(HINTS.salvage.text, /Mule/);
  assert.match(EXPLAIN['vision.light'], /Jackal/);
  assert.match(EXPLAIN['vision.salvage'], /Mules/);
  assert.match(EXPLAIN['hq.defence.arc'], /Hornet/);
  assert.doesNotMatch(Object.values(EXPLAIN).join(' '), /\b(light|heavy|salvage) tanks?\b/i);
});
