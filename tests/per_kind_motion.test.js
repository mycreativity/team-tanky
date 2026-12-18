// Issue #163 (part of #159): acceleration, hull turn rate, damage effects and repair rate are per unit kind.
// A kind with its own value behaves differently; a kind without the optional ones (damageSlow, damageReload, repairRate) uses the global rule.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, brakeDistance, createTank } from '../src/sim/drive.js';
import { RULES, damageReloadOf, damageSlowOf, repairRateOf } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { fireShell } from '../src/sim/combat.js';
import { orderRepair } from '../src/sim/repair.js';
import { applyDiff, validateDiff } from '../src/sim/rules_diff.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { beside, hqMatch, hqOf } from './helpers/hq.js';
import { giveRepairBay } from './helpers/workshop.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let island;
before(async () => { island = await loadLevelFromDisk(ROOT, 'valley_01'); });

const level = fixtureLevel();
function matchWith(specs) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}
/** Runs `fn` with RULES.light[field] set to `value` (or removed for undefined), then puts it back. */
function withLight(field, value, fn) {
  const had = Object.hasOwn(RULES.light, field), old = RULES.light[field];
  if (value === undefined) delete RULES.light[field]; else RULES.light[field] = value;
  try { return fn(); } finally { if (had) RULES.light[field] = old; else delete RULES.light[field]; }
}

test('every kind starts with today\'s values: accel 4, turnRate 1.6, damageSlow 0.2, damageReload 0.25, repairRate 8 (#242: the repair bay)', () => {
  for (const k of UNIT_KINDS) {
    const rate = k === 'breaker' ? 12 : 8; // the Rhino is repaired faster at the bay, so it holds the line for less long (#180)
    assert.deepEqual([RULES[k].accel, RULES[k].turnRate, RULES[k].damageSlow, RULES[k].damageReload, RULES[k].repairRate], [4, 1.6, 0.2, 0.25, rate], k);
    assert.deepEqual([damageSlowOf(k), damageReloadOf(k), repairRateOf(k)], [0.2, 0.25, rate], k);
  }
});

test('accel: the kind\'s own value sets how fast it speeds up and how far it brakes', () => {
  const speedAfter = (accel) => withLight('accel', accel, () => {
    const m = matchWith([{ side: 0, kind: 'light', x: 100, z: 141 }]);
    orderMove(m, 0, [m.tanks[0].id], 330, 141);
    for (let i = 0; i < 15; i++) stepMatch(m); // half a second
    return m.tanks[0].speed;
  });
  const base = speedAfter(4), fast = speedAfter(8);
  assert.ok(Math.abs(base - 4 * 15 * SIM_DT) < 1e-9, `4 m/s^2 for 0.5 s: ${base}`);
  assert.ok(Math.abs(fast - 8 * 15 * SIM_DT) < 1e-9, `${fast}`);
  assert.equal(brakeDistance(10, 'light'), 100 / 8);
  withLight('accel', 8, () => assert.equal(brakeDistance(10, 'light'), 100 / 16));
  assert.equal(brakeDistance(10, 'heavy'), 100 / 8, 'another kind keeps its value');
});

test('turnRate: the kind\'s own value sets how fast the hull turns; another kind is unchanged', () => {
  const heading = (kind, rate) => {
    const old = RULES[kind].turnRate; RULES[kind].turnRate = rate;
    try {
      const m = matchWith([{ side: 0, kind, x: 100, z: 141, heading: Math.PI / 2 }]);
      orderMove(m, 0, [m.tanks[0].id], 330, 141); // behind it: a long turn
      for (let i = 0; i < 10; i++) stepMatch(m);
      return m.tanks[0].heading;
    } finally { RULES[kind].turnRate = old; }
  };
  const d = (h) => Math.abs(h - Math.PI / 2);
  assert.ok(Math.abs(d(heading('light', 1.6)) - 1.6 * 10 * SIM_DT) < 1e-9);
  assert.ok(Math.abs(d(heading('light', 3.2)) - 3.2 * 10 * SIM_DT) < 1e-9);
  assert.ok(Math.abs(d(heading('heavy', 1.6)) - 1.6 * 10 * SIM_DT) < 1e-9, 'heavy as before');
});

test('damageSlow: a kind with its own value slows differently; without one it follows the global rule', () => {
  const speed = () => {
    const m = matchWith([{ side: 0, kind: 'light', x: 100, z: 141 }]);
    m.tanks[0].hp = RULES.light.hp / 2;
    orderMove(m, 0, [m.tanks[0].id], 330, 141);
    for (let i = 0; i < 10 / SIM_DT; i++) stepMatch(m);
    return m.tanks[0].speed;
  };
  const base = speed();
  assert.ok(withLight('damageSlow', 0.6, speed) < base * 0.9, 'own value 0.6 is slower');
  assert.equal(withLight('damageSlow', undefined, speed), base, 'without the field: the global 0.2, as today');
  const g = RULES.damageSlow; RULES.damageSlow = 0.6;
  try { assert.ok(withLight('damageSlow', undefined, speed) < base * 0.9, 'the global is the default'); assert.equal(speed(), base, 'the kind\'s own value wins'); } finally { RULES.damageSlow = g; }
});

test('damageReload: a kind with its own value reloads differently; without one it follows the global rule', () => {
  const reload = () => {
    const m = matchWith([{ side: 0, kind: 'light', x: 100, z: 141 }, { side: 1, kind: 'light', x: 120, z: 141 }]);
    m.tanks[0].hp = RULES.light.hp / 2;
    m.rng = () => 0.5;
    fireShell(m, m.tanks[0], m.tanks[1]);
    return m.tanks[0].reload;
  };
  assert.ok(Math.abs(reload() - RULES.light.reload * 1.125) < 1e-9);
  assert.ok(Math.abs(withLight('damageReload', 1, reload) - RULES.light.reload * 1.5) < 1e-9);
  assert.ok(Math.abs(withLight('damageReload', undefined, reload) - RULES.light.reload * 1.125) < 1e-9);
  const g = RULES.damageReload; RULES.damageReload = 1;
  try { assert.ok(Math.abs(withLight('damageReload', undefined, reload) - RULES.light.reload * 1.5) < 1e-9, 'the global is the default'); } finally { RULES.damageReload = g; }
});

test('repairRate: a kind with its own value mends faster; without one it follows RULES.repair.rate', () => {
  const mended = () => {
    const m = hqMatch(island, buildNavGrid(island), { mode: 'duel', seed: 1 }), front = beside(hqOf(m, 0), 25);
    const t = createTank({ id: m.nextId++, side: 0, kind: 'light', ...front, heading: 0 });
    giveRepairBay(m, 0); // where every unit is mended (#242)
    t.hp = 20; m.tanks = [t];
    assert.deepEqual(orderRepair(m, 0, [t.id]), { ok: true });
    for (let i = 0; i < 60 / SIM_DT && t.repair?.phase !== 'fix'; i++) stepMatch(m);
    const h = t.hp;
    for (let i = 0; i < 2 / SIM_DT; i++) stepMatch(m);
    return t.hp - h;
  };
  assert.ok(Math.abs(mended() - 16) < 0.5, 'today: 8 hp/s');
  assert.ok(Math.abs(withLight('repairRate', 20, mended) - 40) < 0.5, 'own value 20 hp/s');
  assert.ok(Math.abs(withLight('repairRate', undefined, mended) - 16) < 0.5, 'no field: the global 8');
});

test('the new numbers are in a published rules diff: valid values apply, bad ones are refused', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { buggy: { accel: 9, turnRate: 3, damageSlow: 0.1, damageReload: 0.5, repairRate: 12 }, salvage: { accel: 2 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 6);
  assert.equal(rules.buggy.accel, 9);
  assert.equal(rules.salvage.accel, 2);
  for (const bad of [{ accel: 0 }, { turnRate: -1 }, { damageSlow: 2 }, { damageReload: 6 }, { repairRate: 0 }]) assert.ok(validateDiff({ light: bad }, defaults).error, JSON.stringify(bad));
});
