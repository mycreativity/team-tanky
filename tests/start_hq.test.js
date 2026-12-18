// The HQ stands from the start (issue #294): createMatch in duel mode places a finished HQ for each side at its base site, facing
// the other base (match.js placeStartHq); nobody builds or rebuilds one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { baseOf, createMatch, placeStartHq, stepMatch } from '../src/sim/match.js';
import { footprint, frontDir, hqOf, orderBuild } from '../src/sim/structures.js';
import { KINDS } from '../src/sim/kinds.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const duel = (opts = {}) => { const l = fixtureLevel(); return createMatch(l, buildNavGrid(l), { mode: 'duel', seed: 1, ...opts }); };

test('a duel starts with both HQs finished at their base sites, at full health', () => {
  const m = duel();
  for (const side of [0, 1]) {
    const hq = hqOf(m, side), base = baseOf(m.level, side), fp = footprint(m.level, 'hq', base.x, base.z, frontDir(m.level, side));
    assert.ok(hq, `side ${side} has an HQ`);
    assert.equal(hq.built, 1, 'finished');
    assert.equal(hq.hp, RULES.structure.hq.hp, 'full health');
    assert.equal(hq.ruin, false);
    assert.deepEqual([hq.x, hq.z, hq.dir], [fp.x, fp.z, fp.dir], 'on the base site, snapped as any building');
    assert.equal(hq.powered, true, 'it makes power from the first step');
  }
  assert.equal(m.structures.length, 2, 'nothing else');
});

test('the two HQs face each other', () => {
  const m = duel();
  const [a, b] = [hqOf(m, 0), hqOf(m, 1)];
  const toward = (from, to) => Math.cos(from.heading) * (to.x - from.x) + Math.sin(from.heading) * (to.z - from.z);
  assert.ok(toward(a, b) > 0, 'side 0 looks at side 1');
  assert.ok(toward(b, a) > 0, 'side 1 looks at side 0');
  assert.equal(a.dir, frontDir(m.level, 0));
  assert.equal(b.dir, frontDir(m.level, 1));
});

test('a sandbox starts without HQs unless asked; startHq: false leaves a duel without', () => {
  assert.equal(duel({ mode: 'sandbox' }).structures.length, 0);
  assert.equal(duel({ startHq: false }).structures.length, 0);
  assert.equal(duel({ mode: 'sandbox', startHq: true }).structures.length, 2);
});

test('nobody buys an HQ: orderBuild refuses it, also after the HQ fell', () => {
  const m = duel();
  m.money = [1e7, 1e7];
  const b = baseOf(m.level, 0);
  assert.deepEqual(orderBuild(m, 0, 'hq', b.x + 40, b.z, 0), { ok: false, reason: 'kind' });
  const hq = hqOf(m, 0);
  hq.hp = 0; hq.ruin = true;
  assert.deepEqual(orderBuild(m, 0, 'hq', b.x + 40, b.z, 0), { ok: false, reason: 'kind' });
});

test('no Mule anywhere: no salvage kind, no start units, and the match runs on its own', () => {
  assert.equal('salvage' in KINDS, false);
  assert.equal('salvage' in RULES, false);
  const m = duel();
  assert.equal(m.tanks.length, 0);
  assert.equal('wrecks' in m, false);
  assert.equal('cables' in m, false);
  for (let i = 0; i < 60; i++) stepMatch(m);
  assert.equal(m.result, null);
  assert.equal(hqOf(m, 0).hp, RULES.structure.hq.hp);
});

test('placeStartHq returns the HQ it placed and counts no building bought', () => {
  const l = fixtureLevel(), m = createMatch(l, buildNavGrid(l), { mode: 'duel', startHq: false });
  const hq = placeStartHq(m, 1);
  assert.equal(hq, hqOf(m, 1));
  assert.equal(m.stats[1].builtBy.hq, undefined);
  assert.equal(m.stats[1].buildSpent, 0);
});
