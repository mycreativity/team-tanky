import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KINDS, isIndirect } from '../src/sim/kinds.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_NAMES } from '../src/ui/names.js';

test('the Beetle is an HQ kind with the spec values', () => {
  assert.equal(KINDS.mortar.buyAt, 'hq');
  assert.equal(KINDS.mortar.code, 6);
  assert.equal(isIndirect('mortar'), true);
  assert.equal(isIndirect('light'), false);
  assert.equal(UNIT_NAMES.mortar, 'Beetle');
  assert.deepEqual(
    [RULES.mortar.range, RULES.mortar.minRange, RULES.mortar.damage, RULES.mortar.reload, RULES.mortar.splash, RULES.mortar.arc, RULES.mortar.revealTime],
    [60, 12, 12, 3, 3, 0.6, 6]);
  assert.equal(RULES.cost.mortar, 80000);
  assert.equal(RULES.vision.mortar, 40);
});
