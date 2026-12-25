// Issue #165 (part of #159): accuracy, accuracyFalloff, moveFire and size per kind in combat.js hitChance.
// Order: clamp(accuracy - falloff x d / range, 0.1, accuracy) x size x treeCover x movingDodge x moveFire, never below 0.1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createTank } from '../src/sim/drive.js';
import { RULES, accuracyOf, topSpeedOf } from '../src/sim/rules.js';
import { KINDS, UNIT_KINDS } from '../src/sim/kinds.js';
import { hitChance } from '../src/sim/combat.js';
import { applyDiff, validateDiff } from '../src/sim/rules_diff.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const ring = Array.from({ length: 4 }, (_, k) => ({ kind: 'pine_dense_a', x: 240 + 5 * Math.cos((k * Math.PI) / 2), z: 141 + 5 * Math.sin((k * Math.PI) / 2) }));
/** A heavy at x = 220 and a light at 220 + d; with `trees` the light stands among pines (at 240, so d = 20). */
function duel(d = 20, trees = false) {
  const level = fixtureLevel(trees ? { props: ring } : {});
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = [{ side: 0, kind: 'heavy', x: 220, z: 141 }, { side: 1, kind: 'light', x: 220 + d, z: 141 }].map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return { m, a: m.tanks[0], b: m.tanks[1] };
}
/** Runs `fn` with RULES[kind][field] = value, then restores it. */
function with_(kind, field, value, fn) {
  const old = RULES[kind][field];
  RULES[kind][field] = value;
  try { return fn(); } finally { RULES[kind][field] = old; }
}
const near = (x, y, msg) => assert.ok(Math.abs(x - y) < 1e-12, `${msg}: ${x} vs ${y}`);
const FLAT = { accuracy: 0.95, accuracyFalloff: 0.5, moveFire: 1, size: 1 }; // the values before #170: every kind alike
/** Runs `fn` with the heavy and the light at FLAT (the mechanics below are checked on the plain formula), then restores them. */
function flat(fn) {
  const old = ['heavy', 'light'].map((k) => ({ ...RULES[k] }));
  for (const k of ['heavy', 'light']) Object.assign(RULES[k], FLAT);
  try { return fn(); } finally { Object.assign(RULES.heavy, old[0]); Object.assign(RULES.light, old[1]); }
}

// Issue #170 (wiki Research-2026-12-12-unit-balance, "Results (#170), rebuilt 21 December 2026"): the values per kind.
// [accuracy, accuracyFalloff, moveFire, size]; a kind not named keeps the values before #170 (0.95, 0.5, 1, 1).
const SET = {
  buggy: [0.8, 0.6, 0.9, 0.75], heavy: [0.9, 0.4, 0.6, 1.2], lynx: [0.95, 0.3, 0.5, 0.9], mortar: [0.7, 0.3, 0, 1], light: [0.95, 0.5, 0.8, 1],
  artillery: [0.95, 0.5, 1, 1.2], howitzer: [0.95, 0.5, 0.5, 1], // the Heron hits half as often while driving (#179)
  atgm: [0.95, 0.15, 1, 1], // the Viper (#262): a guided missile loses little with distance
  raider: [0.8, 0.4, 0.6, 0.9], // the Fox (#429)
  superheavy: [0.9, 0.4, 0.4, 1.35], // the Bear (#433)
  picket: [0.95, 0.4, 0.5, 1], // the Armadillo (#431): it never fires while it drives
  laser: [1, 0, 1, 1], // the Gecko (#349): a beam never misses
  breaker: [0.95, 0.8, 1, 1.3], // the Rhino (#345): a big hull, and its short gun loses much over its range
};
test('every kind has the values of #170 (the Heron, the Viper and the Rhino (#345) their own, the rest as before)', () => {
  for (const k of UNIT_KINDS) {
    if (KINDS[k].antiAir || KINDS[k].drones || KINDS[k].bomber || KINDS[k].radar) { assert.equal(RULES[k].size, 1, k); continue; }
    assert.deepEqual([RULES[k].accuracy, RULES[k].accuracyFalloff, RULES[k].moveFire, RULES[k].size], SET[k] ?? [0.95, 0.5, 1, 1], k);
  }
  const { m, a, b } = duel(20);
  near(hitChance(m, a, b), (0.9 - 0.4 * 20 / RULES.heavy.range) * RULES.light.size, 'the Bison at a Jackal');
  a.speed = topSpeedOf('heavy');
  near(hitChance(m, a, b), (0.9 - 0.4 * 20 / RULES.heavy.range) * 0.6, 'the Bison at top speed: moveFire 0.6');
  flat(() => {
    a.speed = 99; b.speed = 0;
    near(hitChance(m, a, b), 0.95 - 0.5 * 20 / RULES.heavy.range, 'flat: shooter speed does nothing at moveFire 1');
  });
});

test('accuracy and accuracyFalloff: clamp(accuracy - falloff x d / range, 0.1, accuracy)', () => flat(() => {
  const { m, a, b } = duel(0);
  with_('heavy', 'accuracy', 0.8, () => near(hitChance(m, a, b), 0.8, 'muzzle'));
  b.x = 220 + RULES.heavy.range / 2;
  with_('heavy', 'accuracy', 0.8, () => with_('heavy', 'accuracyFalloff', 0.2, () => near(hitChance(m, a, b), 0.7, 'half range')));
  with_('heavy', 'accuracyFalloff', 0, () => near(hitChance(m, a, b), 0.95, 'no falloff: flat'));
  b.x = 220 + 10 * RULES.heavy.range;
  with_('heavy', 'accuracyFalloff', 0.9, () => near(hitChance(m, a, b), 0.1, 'far: the floor'));
}));

test('moveFire: the shooter\'s own current speed scales its chance, up to its top speed', () => flat(() => {
  const { m, a, b } = duel(0);
  const top = topSpeedOf('heavy');
  near(top, 7 * RULES.heavy.speedFactor, 'top speed');
  with_('heavy', 'moveFire', 0.6, () => {
    near(hitChance(m, a, b), 0.95, 'standing');
    a.speed = top / 2; near(hitChance(m, a, b), 0.95 * (1 - 0.4 * 0.5), 'half speed');
    a.speed = top; near(hitChance(m, a, b), 0.95 * 0.6, 'top speed');
    a.speed = 3 * top; near(hitChance(m, a, b), 0.95 * 0.6, 'above top speed: capped');
    a.speed = -top; near(hitChance(m, a, b), 0.95 * 0.6, 'reversing counts');
  });
}));

test('size: a factor on the chance against that kind; a bigger target is hit more, a smaller less', () => flat(() => {
  const { m, a, b } = duel(0);
  with_('light', 'size', 0.5, () => near(hitChance(m, a, b), 0.95 * 0.5, 'small'));
  with_('light', 'size', 1.05, () => near(hitChance(m, a, b), 0.95 * 1.05, 'big: may pass the accuracy'));
  with_('light', 'size', 2, () => assert.equal(hitChance(m, a, b), 1, 'never above a sure hit'));
  with_('heavy', 'size', 0.5, () => near(hitChance(m, a, b), 0.95, 'the shooter\'s own size does not count'));
}));

test('order: size, then cover, then the target\'s dodge, then the shooter\'s moveFire; never below 0.1', () => flat(() => {
  const { m, a, b } = duel(20, true);
  b.speed = RULES.dodgeSpeed / 2; a.speed = topSpeedOf('heavy') / 2;
  const base = 0.95 - 0.5 * 20 / RULES.heavy.range;
  with_('light', 'size', 0.8, () => with_('heavy', 'moveFire', 0.5, () => near(hitChance(m, a, b),
    base * 0.8 * (1 - RULES.treeCover) * (1 - RULES.movingDodge * 0.5) * (1 - 0.5 * 0.5), 'all four')));
  b.speed = RULES.dodgeSpeed; a.speed = topSpeedOf('heavy');
  with_('light', 'size', 0.1, () => with_('heavy', 'moveFire', 0, () => assert.equal(hitChance(m, a, b), 0.1, 'floor at the very end')));
}));

test('a turret or the HQ launcher (no kind rule) keeps today\'s formula', () => {
  const { m, b } = duel(20);
  const turret = { kind: 'gunTurret', x: 220, z: 141, speed: 5 };
  near(hitChance(m, turret, b, 45), 0.95 - 0.5 * 20 / 45, 'turret');
  assert.equal(accuracyOf('hq'), 0.95);
});

test('the new numbers are in a published rules diff: valid values apply, bad ones are refused', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { lynx: { accuracy: 0.8, accuracyFalloff: 0.35, moveFire: 0.55, size: 0.95 }, buggy: { size: 1.3 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 5);
  assert.equal(rules.lynx.moveFire, 0.55);
  assert.equal(rules.buggy.size, 1.3);
  for (const bad of [{ accuracy: 1.2 }, { accuracyFalloff: -0.1 }, { moveFire: 2 }, { size: 0 }, { size: 11 }]) assert.ok(validateDiff({ light: bad }, defaults).error, JSON.stringify(bad));
});

test('with the values before #170 (FLAT) hitChance equals the old expression exactly', () => flat(() => {
  for (const trees of [false, true]) for (const d of [0, 1, 7.5, 20, 33, 54.9, 120]) for (const range of [25, 30, 55, 71.5]) for (const v of [0, 1.3, -4, RULES.dodgeSpeed / 3, RULES.dodgeSpeed, 20]) {
    const { m, a, b } = duel(d, trees);
    b.speed = v; a.speed = 7;
    if (trees) { b.x = 240; b.z = 141; a.x = 240 - d; } // the target stays among the pines
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    let old = Math.min(0.95, Math.max(0.1, 0.95 - 0.5 * dist / range));
    if (trees) old *= 1 - RULES.treeCover;
    old *= 1 - RULES.movingDodge * Math.min(1, Math.abs(v) / RULES.dodgeSpeed);
    old = Math.max(0.1, old);
    assert.equal(hitChance(m, a, b, range), old, `${trees} ${d} ${range} ${v}`);
  }
}));
