import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OPTION_DEFS, optionButtons, toggleTarget } from '../src/ui/options_bar.js';

const salvage = (id, auto = false) => ({ id, kind: 'salvage', auto });
const light = (id) => ({ id, kind: 'light' });

test('no Automatic for a selection without a salvage tank; Auto repair for any tank, Repair only for a damaged one', () => {
  assert.deepEqual(optionButtons([light(1), light(2)]).map((x) => x.id), ['autoRepair']);
  assert.deepEqual(optionButtons([]), []);
  const hurt = { id: 3, kind: 'light', hp: 50 };
  assert.deepEqual(optionButtons([light(1), hurt]).map((x) => [x.id, x.ids]), [['repair', [3]], ['autoRepair', [1, 3]]]);
  assert.equal(optionButtons([hurt])[0].toggle, false);
  for (const busy of [{ repair: { phase: 'go' } }, { tow: {} }, { exit: { arrived: false } }]) assert.deepEqual(optionButtons([{ ...hurt, ...busy }]).map((x) => x.id), ['autoRepair']);
  assert.equal(optionButtons([{ ...hurt, autoRepair: true }]).at(-1).on, true);
});

test('Automatic is listed for a selection with a salvage tank and applies to the salvage tanks only (ids)', () => {
  const b = optionButtons([light(1), salvage(2), salvage(3)]).filter((x) => x.id === 'auto');
  assert.equal(b.length, 1);
  assert.equal(b[0].id, 'auto');
  assert.equal(b[0].label, 'Automatic');
  assert.equal(b[0].toggle, true);
  assert.deepEqual(b[0].ids, [2, 3]);
  assert.equal(OPTION_DEFS[0].id, 'auto');
});

test('on only when every selected salvage tank is auto (two tanks, one on: off)', () => {
  assert.equal(optionButtons([salvage(1, true), salvage(2, true)])[0].on, true);
  assert.equal(optionButtons([salvage(1, true), salvage(2, false)])[0].on, false);
  assert.equal(optionButtons([salvage(1, true), light(2)])[0].on, true, 'a combat tank does not count');
});

test('a def added to defs adds a button and the descriptor code is unchanged', () => {
  const defs = [...OPTION_DEFS, { id: 'hold', label: 'Hold', toggle: true, appliesTo: (u) => u.kind === 'light' }];
  const b = optionButtons([light(1), salvage(2)], defs);
  assert.deepEqual(b.map((x) => x.id), ['auto', 'autoRepair', 'hold']);
  assert.deepEqual(b[2].ids, [1]);
  assert.equal(b[2].on, false);
});

test('a tap toggles to the opposite of the current state for all applicable ids', () => {
  const [off] = optionButtons([salvage(1, true), salvage(2, false)]);
  assert.equal(toggleTarget(off), true);
  const [on] = optionButtons([salvage(1, true), salvage(2, true)]);
  assert.equal(toggleTarget(on), false);
});
