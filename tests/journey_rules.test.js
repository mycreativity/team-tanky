// The published rules reach the hangar (#277): the welcome's `rules` and the push after a publish in /admin put defaults + diff into
// RULES, so the unit page shows them without a reload; a running battle keeps its own version until it is over.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES } from '../src/sim/rules.js';
import { RULES_DEFAULTS } from '../src/net/rules_sync.js';
import { followRules } from '../src/journey/rules.js';
import { createStore } from '../src/journey/store.js';
import { createFakeLink } from '../src/journey/debug/fake_link.js';
import { createJourney } from '../server/journey/index.js';
import { numbersOf } from '../src/journey/screens/unit/model.js';
import { adviceOf } from '../src/journey/data/advice.js';

const range = () => numbersOf('heavy').find((r) => r.id === 'range').value;

test('the welcome and a later push change RULES; the store says so, so the screens draw again', (t) => {
  const store = createStore({ initial: { conn: 'online' } }), link = createFakeLink();
  const off = followRules(store, link);
  t.after(() => { link.say('rules', { rules: { version: 'x.0', diff: {} } }); off(); assert.equal(RULES.heavy.range, RULES_DEFAULTS.heavy.range); });
  let redraws = 0;
  store.on((s) => s.rules, () => redraws++);
  link.say('welcome', { rules: { version: 'b.1', diff: { heavy: { range: 58 } } } });
  assert.equal(RULES.heavy.range, 58);
  assert.equal(range(), '58 m');
  assert.match(adviceOf('heavy').how, /58 m and 200 health/);
  link.say('rules', { rules: { version: 'b.2', diff: { heavy: { hp: 220 } } } });
  assert.equal(RULES.heavy.range, RULES_DEFAULTS.heavy.range, 'a value the new diff no longer has goes back to the default');
  assert.equal(RULES.heavy.hp, 220);
  link.say('rules', { rules: { version: 'b.2', diff: { heavy: { hp: 220 } } } });
  assert.equal(redraws, 2, 'the same version again changes nothing');
  link.say('welcome', {});
  assert.equal(RULES.heavy.hp, 220, 'a welcome without rules (an older server) changes nothing');
});

test('while a battle runs the hangar leaves RULES alone; after it the newest version is back', (t) => {
  const store = createStore({ initial: { conn: 'online' } }), link = createFakeLink();
  const off = followRules(store, link);
  t.after(() => { store.set({ battle: null }); link.say('rules', { rules: { version: 'y.0', diff: {} } }); off(); });
  link.say('welcome', { rules: { version: 'c.1', diff: { lynx: { range: 50 } } } });
  store.set({ battle: { id: 7, phase: 'running' } });
  RULES.lynx.range = 49; // the battle's room version (online_game.js puts it in)
  link.say('rules', { rules: { version: 'c.2', diff: { lynx: { range: 52 } } } });
  assert.equal(RULES.lynx.range, 49, 'not in the middle of a battle');
  store.set({ battle: null });
  assert.equal(RULES.lynx.range, 52);
});

test('a publish sends the new rules to every page in a hangar', () => {
  const sent = [];
  let info = { version: 'd.1', diff: {} };
  const journey = createJourney({ players: null, send: (c, m) => { sent.push([c, m]); return true; }, now: () => 0, rules: () => info });
  const a = { address: 'a' }, b = { address: 'b' };
  for (const c of [a, b]) journey.take(c, JSON.stringify({ type: 'hello', v: 99, journey: 1 }), c.address);
  sent.length = 0;
  info = { version: 'd.2', diff: { heavy: { range: 60 } } };
  journey.rulesPublished();
  assert.deepEqual(sent, [[a, { type: 'rules', rules: info }], [b, { type: 'rules', rules: info }]]);
  journey.close(a);
  sent.length = 0;
  journey.rulesPublished();
  assert.deepEqual(sent.map(([c]) => c), [b]);
});
