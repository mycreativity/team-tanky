// Story 15: every menu and options-bar button has a long-press text (ui/help.js), with its numbers from RULES.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HELP_KEYS, helpText } from '../src/ui/help.js';
import { BUY_KINDS } from '../src/ui/buy_panel.js';
import { OPTION_DEFS } from '../src/ui/options_bar.js';
import { STRUCTURES } from '../src/sim/structures.js';
import { RULES } from '../src/sim/rules.js';

test('every unit, building, option and [✕] has a help text', () => {
  const keys = [...BUY_KINDS.map((k) => `unit:${k}`), ...Object.keys(STRUCTURES).map((k) => `structure:${k}`), ...OPTION_DEFS.map((d) => `option:${d.id}`), 'close'];
  for (const k of keys) {
    assert.ok(HELP_KEYS.includes(k), k);
    assert.ok(helpText(k).length > 20, `${k}: ${helpText(k)}`);
  }
  assert.equal(helpText('nope'), '');
});

test('unit texts take their numbers from RULES', () => {
  const save = RULES.cost.light;
  RULES.cost.light = 123;
  try { assert.match(helpText('unit:light'), /Cost 123, hp \d+, range \d+ m/); } finally { RULES.cost.light = save; }
  assert.doesNotMatch(helpText('unit:salvage'), /damage/, 'no gun, no damage line');
});
