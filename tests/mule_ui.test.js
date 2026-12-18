// What the screen says of the side's buildings and power (src/ui/mule_ui.js; issue #236, the Mule parts gone with #294).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as ui from '../src/ui/mule_ui.js';
import { TAG_TEXT, buildingTag, comes, createPowerSampler, powerState, powerText } from '../src/ui/mule_ui.js';
import { RULES } from '../src/sim/rules.js';

const b = (o = {}) => ({ id: 200000, side: 0, kind: 'workshop', built: 1, ruin: false, powered: true, ...o });

test('#294: nothing of the Mule is left', () => {
  for (const name of ['isMule', 'muleTask', 'muleCounts', 'pickMule', 'workingInto', 'jobLine', 'startLine', 'REFUSALS', 'muleHeader']) assert.equal(ui[name], undefined, name);
});

test('a building tag: "No power" for an own finished building without power; a rising one is never "Paused"; sources, the enemy\'s and ruins none', () => {
  assert.equal(buildingTag(b({ built: 0.4 }), 0), null, 'it rises by itself');
  assert.equal(buildingTag(b({ powered: false }), 0), 'nopower');
  assert.equal(buildingTag(b({ kind: 'plant', powered: false }), 0), null);
  assert.equal(buildingTag(b({ kind: 'hq', powered: false }), 0), null);
  assert.equal(buildingTag(b({ side: 1, powered: false }), 0), null, 'the enemy\'s are not marked');
  assert.equal(buildingTag(b({ ruin: true, powered: false }), 0), null);
  assert.deepEqual(TAG_TEXT, { nopower: 'No power', hidden: 'Hidden' });
});

test('comes: a building of the kind stands or rises; a ruin does not count', () => {
  assert.equal(comes([b()], 0, 'workshop'), true);
  assert.equal(comes([b({ built: 0.1 })], 0, 'workshop'), true);
  assert.equal(comes([b({ ruin: true })], 0, 'workshop'), false);
  assert.equal(comes([b()], 1, 'workshop'), false);
});

test('the power readout: used of made, and its mood', () => {
  assert.equal(powerText({ used: 2, made: 8 }), '2 / 8');
  assert.equal(powerState({ used: 0, made: 0 }), 'none');
  assert.equal(powerState({ used: 2, made: 2 }), 'full');
  assert.equal(powerState({ used: 1, made: 2 }), 'ok');
});

test('the power sampler: the side\'s sum, looked at four times a second; null without a building', () => {
  const s = createPowerSampler();
  assert.equal(s.read({ structures: [] }, 0, 0), null);
  const hq = b({ id: 200001, kind: 'hq' }), w = b();
  const p = s.read({ structures: [hq, w, b({ id: 200003, side: 1 })] }, 0, 1);
  assert.deepEqual({ ...p }, { made: RULES.power.hq, used: RULES.power.use });
  assert.deepEqual({ ...s.hq }, { made: RULES.power.hq, used: RULES.power.use });
  assert.deepEqual({ ...s.read({ structures: [hq] }, 0, 1.1) }, { ...p }, 'not looked at again within a quarter of a second');
});
