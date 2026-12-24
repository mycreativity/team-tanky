// The HQ extensions on the page (issue #295; they replace story 06's Workshop and Tank Works): the locked buy buttons and their
// reason, each extension's own queue, its status line, no [Upgrade] or [Rocket rack], and the moment lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RULES } from '../src/sim/rules.js';
import { buyStateInto, isLocked, lockNote, pendingOf, queueInfoInto } from '../src/ui/buy_panel.js';
import { optionButtons, structureStatus } from '../src/ui/options_bar.js';
import { workshopNews, TEXTS } from '../src/ui/moments.js';
import { buyPicture, BUILDINGS, STRUCTURE_MODEL } from '../src/render/model_files.js';

test('a kind is locked without the extension that makes it: the Jackal "Needs Wheeled extension", the Bison "Needs Tracked extension"; no levels', () => {
  const out = {};
  assert.equal(buyStateInto(5e6, 0, 'heavy', out, 0, { hq: 1, extWheeled: 1, extTracked: 0 }).state, 'locked');
  assert.equal(out.fill, 1);
  assert.equal(lockNote('heavy', { hq: 1, extWheeled: 1, extTracked: 0 }), 'Needs Tracked extension');
  assert.equal(buyStateInto(5e6, 0, 'heavy', out, 0, { extTracked: 1 }).state, 'ready');
  assert.equal(lockNote('heavy', { extTracked: 1 }), '');
  assert.equal(lockNote('light', { hq: 1, extWheeled: 0, extTracked: 1 }), 'Needs Wheeled extension');
  assert.equal(lockNote('light'), '', 'without levels nothing is locked');
  for (const kind of ['artillery', 'breaker']) assert.ok(!isLocked(kind, { extWheeled: 1, extTracked: 1 }), `${kind}: no upgrade needed`);
  for (const kind of ['extWheeled', 'extTracked']) assert.ok(existsSync(new URL(`../${buyPicture(BUILDINGS, STRUCTURE_MODEL[kind])}`, import.meta.url)), `${kind}: the build card picture`);
});

test('every queue counts against the cap; an extension\'s own queue shows its head', () => {
  const build = { hq: null, extWheeled: { queue: ['light'], left: RULES.buildTime.light / 2, ready: [] }, extTracked: { queue: ['heavy', 'heavy'], left: RULES.buildTime.heavy, ready: 1 } };
  assert.equal(pendingOf(build), 4);
  const q = queueInfoInto(build.extWheeled, {});
  assert.deepEqual([q.light, q.heavy, q.head, q.progress], [1, 0, 'light', 0.5]);
  queueInfoInto(build.extTracked, q);
  assert.deepEqual([q.light, q.heavy, q.head, q.progress], [0, 2, 'heavy', 0]);
});

test('no [Upgrade] or [Rocket rack] on an extension, finished or not; no Repair for a building', () => {
  for (const kind of ['extWheeled', 'extTracked']) {
    const ext = { id: 1001, building: true, kind, built: 1, ruin: false, hp: 10 };
    for (const other of [{}, { built: 0.5 }, { ruin: true }]) assert.deepEqual(optionButtons([{ ...ext, ...other }]), [], kind);
  }
});

test('an extension\'s status line: its queue', () => {
  assert.equal(structureStatus({ kind: 'extTracked' }, { queue: [], left: 0 }), '');
  assert.equal(structureStatus({ kind: 'extTracked' }, { queue: ['heavy', 'heavy'], left: RULES.buildTime.heavy / 2 }), 'Building: Bison 50 % · Queue: 2');
  assert.equal(structureStatus({ kind: 'extWheeled', ruin: true }), '');
});

test('moment lines: each extension ready; only for your side; no upgrade lines', () => {
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'extWheeled' }], 0).ready, 'extWheeledReady');
  assert.equal(workshopNews([{ type: 'finished', side: 0, kind: 'extTracked' }], 0).ready, 'extTrackedReady');
  assert.equal(workshopNews([{ type: 'finished', side: 1, kind: 'extWheeled' }], 0), null);
  assert.equal(workshopNews([{ type: 'upgraded', side: 0, level: 2 }], 0), null);
  assert.ok(TEXTS.lines.extWheeledReady && TEXTS.lines.extTrackedReady);
  assert.equal(TEXTS.lines.workshopUpgraded ?? TEXTS.lines.rackReady, undefined);
});
