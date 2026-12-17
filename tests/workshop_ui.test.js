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

test('a kind is locked without the building that makes it: the Jackal "Needs Workshop", the Bison "Needs Tank Works"; a level-2 kind says "Needs Workshop upgrade" at level 1', () => {
  const out = {};
  assert.equal(buyStateInto(5e6, 0, 'heavy', out, 0, { hq: 1, workshop: 2, tankWorks: 0 }).state, 'locked');
  assert.equal(out.fill, 1);
  assert.equal(lockNote('heavy', { hq: 1, workshop: 2, tankWorks: 0 }), 'Needs Tank Works');
  assert.equal(buyStateInto(5e6, 0, 'heavy', out, 0, { tankWorks: 1 }).state, 'ready');
  assert.equal(lockNote('heavy', { tankWorks: 1 }), '');
  assert.equal(lockNote('light', { hq: 1, workshop: 0, tankWorks: 1 }), 'Needs Workshop');
  assert.equal(lockNote('salvage', { hq: 0, workshop: 1, tankWorks: 1 }), 'Needs HQ');
  assert.equal(lockNote('light'), '', 'without levels nothing is locked');
  KINDS.testArty = { ...KINDS.light, needLevel: 2 };
  assert.ok(isLocked('testArty', { workshop: 1 }));
  assert.equal(lockNote('testArty', { workshop: 1 }), 'Needs Workshop upgrade');
  assert.ok(!isLocked('testArty', { workshop: 2 }));
  assert.ok(existsSync(new URL('../assets/ui/buildings/workshop.png', import.meta.url)), 'the build card picture');
});

test('every queue counts against the cap; a building\'s own queue shows its head', () => {
  const build = { hq: null, workshop: { queue: ['light'], left: RULES.buildTime.light / 2, ready: [] }, tankWorks: { queue: ['heavy', 'heavy'], left: RULES.buildTime.heavy, ready: 1 } };
  assert.equal(pendingOf(build), 4);
  const q = queueInfoInto(build.workshop, {});
  assert.deepEqual([q.light, q.heavy, q.head, q.progress], [1, 0, 'light', 0.5]);
  queueInfoInto(build.tankWorks, q);
  assert.deepEqual([q.light, q.heavy, q.head, q.progress], [0, 2, 'heavy', 0]);
});

test('Upgrade · 200K only for a finished level-1 Workshop (greyed while upgrading), at level 2 the Rocket rack instead (story 01), none at level 3; no Repair for a building', () => {
  const ws = { id: 1001, building: true, kind: 'workshop', level: 1, upgrade: 0, built: 1, ruin: false, hp: 10 };
  const b = optionButtons([ws]);
  assert.deepEqual(b.map((x) => x.id), ['upgrade']);
  assert.equal(b[0].label, 'Upgrade · 200K');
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
