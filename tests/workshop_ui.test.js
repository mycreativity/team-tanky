// Story 06 on the page: the locked Bison button, the Upgrade button and the Workshop's status line, the moment lines,
// and what the Workshop model shows per level (structure_view.js workshopLook).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { buyStateInto, isLocked, lockNote, pendingOf, queueInfoInto } from '../src/ui/buy_panel.js';
import { optionButtons, structureStatus } from '../src/ui/options_bar.js';
import { workshopNews, TEXTS } from '../src/ui/moments.js';
import { workshopLook } from '../src/render/workshop_look.js';

afterEach(() => { delete KINDS.testArty; });

test('the Bison is locked without a Workshop, "Needs Workshop"; a level-2 kind says "Needs Workshop upgrade" at level 1', () => {
  const out = {};
  assert.equal(buyStateInto(5000, 0, 'heavy', out, 0, 0).state, 'locked');
  assert.equal(out.fill, 1);
  assert.equal(lockNote('heavy', 0), 'Needs Workshop');
  assert.equal(buyStateInto(5000, 0, 'heavy', out, 0, 1).state, 'ready');
  assert.equal(lockNote('heavy', 1), '');
  assert.equal(buyStateInto(5000, 0, 'light', out, 0, 0).state, 'ready', 'an HQ kind is never locked');
  KINDS.testArty = { ...KINDS.heavy, needLevel: 2 };
  assert.ok(isLocked('testArty', 1));
  assert.equal(lockNote('testArty', 1), 'Needs Workshop upgrade');
  assert.ok(!isLocked('testArty', 2));
  assert.ok(existsSync(new URL('../assets/ui/building_workshop.png', import.meta.url)), 'the build card picture');
});

test('both queues count against the cap and show their own head', () => {
  const build = { queue: ['light'], left: RULES.buildTime.light / 2, ready: [] }, ws = { queue: ['heavy', 'heavy'], left: RULES.buildTime.heavy, ready: 1 };
  assert.equal(pendingOf(build, ws), 4);
  const q = queueInfoInto(build, {}, ws);
  assert.equal(q.heavy, 2); assert.equal(q.head, 'light'); assert.equal(q.wsHead, 'heavy');
  assert.equal(q.progress, 0.5); assert.equal(q.wsProgress, 0);
});

test('Upgrade · 200 only for a finished level-1 Workshop (greyed while upgrading), at level 2 the Rocket rack instead (story 01), none at level 3; no Repair for a building', () => {
  const ws = { id: 1001, building: true, kind: 'workshop', level: 1, upgrade: 0, built: 1, ruin: false, hp: 10 };
  const b = optionButtons([ws]);
  assert.deepEqual(b.map((x) => x.id), ['upgrade']);
  assert.equal(b[0].label, `Upgrade · ${RULES.structure.workshop.upgradeCost}`);
  assert.equal(b[0].short, true);
  assert.equal(b[0].busy, false);
  assert.equal(optionButtons([{ ...ws, upgrade: 0.3 }])[0].busy, true);
  assert.deepEqual(optionButtons([{ ...ws, level: 2 }]).map((x) => x.id), ['rack']);
  for (const other of [{ level: 3 }, { built: 0.5 }, { ruin: true }]) assert.deepEqual(optionButtons([{ ...ws, ...other }]), []);
});

test('the Workshop status line: upgrade progress, else its queue', () => {
  assert.equal(structureStatus({ upgrade: 0.42 }), 'Upgrading 42 %');
  assert.equal(structureStatus({ upgrade: 0 }, { queue: [], left: 0 }), '');
  assert.equal(structureStatus({ upgrade: 0 }, { queue: ['heavy', 'heavy'], left: RULES.buildTime.heavy / 2 }), 'Building: Bison 50 % · Queue: 2');
  assert.equal(structureStatus({ ruin: true, upgrade: 0.5 }), '');
});

test('moment lines: Workshop ready, and upgraded (wins); only for your side', () => {
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'workshop' }], 0), 'workshopReady');
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'workshop' }, { type: 'upgraded', side: 0 }], 0), 'workshopUpgraded');
  assert.equal(workshopNews([{ type: 'upgraded', side: 1 }], 0), null);
  assert.equal(workshopNews([{ type: 'upgraded', side: 0, level: 3 }], 0), 'rackReady', 'story 01: the Rocket rack');
  assert.ok(TEXTS.lines.workshopReady && TEXTS.lines.workshopUpgraded && TEXTS.lines.rackReady);
});

test('the model: level 2 parts hidden at level 1, rising with the scaffold while upgrading, whole at level 2', () => {
  const base = { level: 1, upgrade: 0, built: 1, ruin: false };
  assert.deepEqual(workshopLook(base), { lvl2: false, cut: 0, arm: false, swing: false, scaffold: false, rack: 0 });
  const up = workshopLook({ ...base, upgrade: 0.5 });
  assert.deepEqual(up, { lvl2: true, cut: 0.5, arm: true, swing: true, scaffold: true, rack: 0 });
  assert.deepEqual(workshopLook({ ...base, level: 2 }), { lvl2: true, cut: 1, arm: true, swing: false, scaffold: false, rack: 0 });
  // story 01: the Rocket rack (level 3) rises on the annex while bought from level 2, the level-2 look stays
  assert.deepEqual(workshopLook({ ...base, level: 2, upgrade: 0.4 }), { lvl2: true, cut: 1, arm: true, swing: true, scaffold: true, rack: 0.4 });
  assert.deepEqual(workshopLook({ ...base, level: 3 }), { lvl2: true, cut: 1, arm: true, swing: false, scaffold: false, rack: 1 });
  assert.equal(workshopLook({ ...base, level: 2, upgrade: 0.4, ruin: true }).rack, 0, 'a ruin shows no rack rising');
  assert.equal(workshopLook({ ...base, built: 0.5 }).lvl2, false);
  assert.equal(workshopLook({ ...base, upgrade: 0.5, ruin: true }).scaffold, false);
});
