// Issue #168 (part of #159): a delivered wreck pays price x the wreck kind's own share (wreckOwn / wreckEnemy; the global
// RULES.salvage.ownShare / enemyShare are the default), and salvage auto ranks wrecks by that paid value.
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { createMatch, drainEvents, stepMatch } from '../src/sim/match.js';
import { RULES, wreckShareOf } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { orderAuto, orderSalvage, wreckValue } from '../src/sim/salvage.js';
import { applyDiff, validateDiff } from '../src/sim/rules_diff.js';
import { fixtureLevel } from '../tools/level_fixture.js';

const level = fixtureLevel();
const home = (side) => createMatch(level, buildNavGrid(level), { mode: 'sandbox', opening: false, seed: 1 }).hqs[side];
const near = (side, dx = 30, dz = 0) => ({ x: home(side).x + (side === 0 ? dx : -dx), z: home(side).z + dz });
function setup(wrecks) {
  const m = createMatch(level, buildNavGrid(level), { mode: 'sandbox', opening: false, seed: 1 });
  const p = near(0, 40);
  m.tanks = [createTank({ id: m.nextId++, side: 0, kind: 'salvage', x: p.x, z: p.z, heading: 0 })];
  m.wrecks.push(...wrecks.map((w) => ({ heading: 0, turret: 0, ...w })));
  return m;
}
function with_(kind, fields, f) {
  const old = { ...RULES[kind] };
  Object.assign(RULES[kind], fields);
  try { f(); } finally { Object.assign(RULES[kind], old); }
}

test('defaults change nothing: every unit kind carries 0.35 / 0.25, the global shares', () => {
  for (const k of UNIT_KINDS) {
    assert.equal(RULES[k].wreckOwn, RULES.salvage.ownShare, k);
    assert.equal(RULES[k].wreckEnemy, RULES.salvage.enemyShare, k);
  }
  assert.equal(wreckShareOf('nope', true), RULES.salvage.ownShare, 'a kind without its own value uses the global one');
  assert.equal(wreckValue({ side: 0, kind: 'light' }, 0), 35000);
  assert.equal(wreckValue({ side: 1, kind: 'light' }, 0), 25000);
});

test('a delivered wreck pays price x the share of its kind (own and enemy), neutral scrap stays fixed', () => {
  with_('heavy', { wreckOwn: 0.5, wreckEnemy: 0.4 }, () => {
    assert.equal(wreckValue({ side: 0, kind: 'heavy' }, 0), Math.round(RULES.cost.heavy * 0.5));
    assert.equal(wreckValue({ side: 1, kind: 'heavy' }, 0), Math.round(RULES.cost.heavy * 0.4));
    assert.equal(wreckValue({ side: 1, kind: 'light' }, 0), 25000, 'other kinds keep theirs');
    assert.equal(wreckValue({ side: null, kind: 'heap' }, 0), RULES.scrap.heap);
    const p = near(0, 70), m = setup([{ id: 900, side: 1, kind: 'heavy', x: p.x, z: p.z }]);
    orderSalvage(m, 0, [m.tanks[0].id], 900);
    const ev = [];
    for (let i = 0; i < 30 * 90; i++) { stepMatch(m); ev.push(...drainEvents(m)); }
    assert.equal(ev.find((e) => e.type === 'salvaged')?.value, Math.round(RULES.cost.heavy * 0.4));
  });
});

test('an own wreck pays wreckOwn end to end (the side flip), not wreckEnemy', () => {
  with_('heavy', { wreckOwn: 0.6, wreckEnemy: 0.1 }, () => {
    const p = near(0, 70), m = setup([{ id: 900, side: 0, kind: 'heavy', x: p.x, z: p.z }]);
    orderSalvage(m, 0, [m.tanks[0].id], 900);
    const ev = [];
    for (let i = 0; i < 30 * 90; i++) { stepMatch(m); ev.push(...drainEvents(m)); }
    assert.equal(ev.find((e) => e.type === 'salvaged')?.value, Math.round(RULES.cost.heavy * 0.6));
  });
});

test('salvage auto takes the wreck worth more when two lie equally far, not the lower id', () => {
  const a = near(0, 90, 30), b = near(0, 90, -30); // the tank stands at dz 0: both 30 m to the side, equally far
  const wrecks = [{ id: 900, side: 1, kind: 'light', x: a.x, z: a.z }, { id: 901, side: 1, kind: 'light', x: b.x, z: b.z }];
  const pick = () => { const m = setup(wrecks.map((w) => ({ ...w }))); orderAuto(m, 0, [m.tanks[0].id], true); for (let i = 0; i < 40; i++) stepMatch(m); return m.tanks[0].fetch; };
  assert.equal(pick(), 900, 'equal value: the lower id, as today');
  wrecks[1].kind = 'buggy'; // a Buggy is cheaper than the Jackal: it loses the tie ...
  assert.equal(pick(), 900);
  with_('buggy', { wreckEnemy: 1 }, () => assert.ok(wreckValue(wrecks[1], 0) > wreckValue(wrecks[0], 0))); // ... until its wreck is worth more
  with_('buggy', { wreckEnemy: 1 }, () => assert.equal(pick(), 901, 'the wreck worth more wins the tie'));
});

test('salvage auto ties on own wrecks follow wreckOwn too', () => {
  const a = near(0, 90, 30), b = near(0, 90, -30);
  const m = setup([{ id: 900, side: 0, kind: 'light', x: a.x, z: a.z }, { id: 901, side: 0, kind: 'buggy', x: b.x, z: b.z }]);
  with_('buggy', { wreckOwn: 1 }, () => {
    assert.ok(wreckValue(m.wrecks[1], 0) > wreckValue(m.wrecks[0], 0));
    orderAuto(m, 0, [m.tanks[0].id], true);
    for (let i = 0; i < 40; i++) stepMatch(m);
    assert.equal(m.tanks[0].fetch, 901);
  });
});

test('the new leaves work in a published rules diff, within their limits', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { heavy: { wreckOwn: 0.6, wreckEnemy: 0.3 }, salvage: { wreckEnemy: 0.1 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 3);
  assert.deepEqual([rules.heavy.wreckOwn, rules.heavy.wreckEnemy, rules.salvage.wreckEnemy], [0.6, 0.3, 0.1]);
  for (const bad of [{ wreckOwn: -0.1 }, { wreckEnemy: 1.5 }]) assert.ok(validateDiff({ light: bad }, defaults).error, JSON.stringify(bad));
});
