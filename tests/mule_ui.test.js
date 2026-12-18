// Issue #236: what the screen says of the Mules and their buildings (src/ui/mule_ui.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TAG_TEXT, buildingTag, comes, jobLine, muleCounts, muleTask, pickMule, powerState, powerText, startLine, workingInto } from '../src/ui/mule_ui.js';

const mule = (id, o = {}) => ({ id, side: 0, kind: 'salvage', hp: 100, jobs: undefined, auto: false, tow: null, ...o });
const job = (type, state, o = {}) => ({ type, state, wait: null, structure: null, kind: 'workshop', ...o });

test('a Mule is free, collecting or building; a job that only waits is still building', () => {
  assert.equal(muleTask(mule(1)), 'free');
  assert.equal(muleTask(mule(1, { auto: true })), 'collecting');
  assert.equal(muleTask(mule(1, { tow: {} })), 'collecting');
  assert.equal(muleTask(mule(1, { jobs: [job('build', 'wait')] })), 'building');
});

test('the Mule button counts the live Mules without a job, of the own side only', () => {
  const units = [mule(1), mule(2, { jobs: [job('build', 'go')] }), mule(3, { auto: true }), mule(4, { side: 1 }), mule(5, { hp: 0 }), { id: 6, side: 0, kind: 'light', hp: 5 }];
  assert.deepEqual(muleCounts(units, 0, {}), { total: 3, free: 2 });
});

test('the button picks the idle Mule, then the collecting one, then a builder; a second tap goes on round', () => {
  const idle = mule(7), coll = mule(3, { auto: true }), busy = mule(1, { jobs: [job('build', 'work')] });
  const units = [busy, coll, idle];
  assert.equal(pickMule(units, 0).id, 7);
  assert.equal(pickMule([busy, coll], 0).id, 3);
  assert.equal(pickMule([busy], 0).id, 1);
  assert.equal(pickMule([], 0), null);
  assert.equal(pickMule(units, 0, (id) => id === 7).id, 3, 'the idle one is selected: the next');
  assert.equal(pickMule(units, 0, (id) => id === 1).id, 7, 'after the last: round to the first');
  assert.equal(pickMule([idle], 0, (id) => id === 7).id, 7, 'a lone Mule stays');
});

test('a rising building is paused unless a Mule works on it; a finished one without power says so, a source never', () => {
  const working = workingInto([mule(1, { jobs: [job('build', 'work', { structure: 200001 })] }), mule(2, { jobs: [job('build', 'go', { structure: 200002 })] })], 0, new Set());
  assert.deepEqual([...working], [200001]);
  const b = (o) => ({ id: 1, side: 0, kind: 'workshop', built: 1, powered: true, ruin: false, ...o });
  assert.equal(buildingTag(b({ id: 200001, built: 0.4 }), 0, working), null);
  assert.equal(buildingTag(b({ id: 200002, built: 0.4 }), 0, working), 'paused');
  assert.equal(buildingTag(b({ powered: false }), 0, working), 'nopower');
  assert.equal(buildingTag(b({ kind: 'plant', powered: false }), 0, working), null);
  assert.equal(buildingTag(b({ side: 1, built: 0.2 }), 0, working), null, 'the enemy\'s are not marked');
  assert.equal(buildingTag(b({ ruin: true, powered: false }), 0, working), null);
  assert.deepEqual(TAG_TEXT, { paused: 'Paused', nopower: 'No power', hidden: 'Hidden' });
});

test('a Mule\'s line says what it does and why it waits', () => {
  assert.equal(jobLine(mule(1)), '');
  assert.equal(jobLine(mule(1, { auto: true })), 'Collecting scrap');
  assert.equal(jobLine(mule(1, { jobs: [job('build', 'wait', { wait: 'money' })] })), 'Waits for money: Workshop');
  assert.equal(jobLine(mule(1, { jobs: [job('build', 'wait', { wait: 'power', kind: 'tankWorks' })] })), 'Waits for power: Tank Works');
  assert.equal(jobLine(mule(1, { jobs: [job('build', 'wait', { wait: 'needs' })] })), 'Waits for the HQ: Workshop');
  assert.equal(jobLine(mule(1, { jobs: [job('build', 'go'), job('build', 'wait')] })), 'Going to build Workshop · 1 more');
  assert.equal(jobLine(mule(1, { jobs: [job('build', 'work', { kind: 'hq' })] })), 'Building HQ');
  assert.equal(jobLine(mule(1, { jobs: [job('mend', 'go', { kind: 'cable' })] })), 'Mending a cable');
  assert.equal(jobLine(mule(1, { jobs: [job('cable', 'lay', { kind: 'cable' })] })), 'Laying a cable');
});

test('the HQ ordered or rising counts as coming; a ruin does not; the start line says why nothing else can be bought', () => {
  assert.equal(comes([], [{ kind: 'hq' }], 0, 'hq'), true);
  assert.equal(comes([{ side: 0, kind: 'hq', ruin: false }], [], 0, 'hq'), true);
  assert.equal(comes([{ side: 0, kind: 'hq', ruin: true }], [], 0, 'hq'), false);
  assert.equal(comes([{ side: 1, kind: 'hq', ruin: false }], [], 0, 'hq'), false);
  assert.match(startLine(true), /HQ first.*free.*Nothing else/);
  assert.match(startLine(false), /HQ fell/);
});

test('the power readout is used / made', () => {
  assert.equal(powerText({ used: 2, made: 8 }), '2 / 8');
  assert.equal(powerState({ used: 0, made: 0 }), 'none');
  assert.equal(powerState({ used: 2, made: 2 }), 'full');
  assert.equal(powerState({ used: 1, made: 2 }), 'ok');
});

test('issue #242: a Mule on a trip to the repair bay reads its progress in the Mule menu\'s line', async () => {
  const { jobLine } = await import('../src/ui/mule_ui.js');
  const { RULES } = await import('../src/sim/rules.js');
  assert.equal(jobLine({ kind: 'salvage', hp: RULES.salvage.hp, repair: { phase: 'fix', k: 0, upgrade: true, share: 0.44 } }), 'Upgrading 44 %');
  assert.equal(jobLine({ kind: 'salvage', hp: 40, repair: { phase: 'go', k: 1 } }), 'Repair queue: 2');
});
