// Issue #166 (part of #159): salvo and salvoGap, bursts for every kind (combat.js fireShell, stepCombat).
import './helpers/old_opening.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES } from '../src/sim/rules.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { drainEvents, stepMatch } from '../src/sim/match.js';
import { matchBusy } from '../src/sim/combat.js';
import { MONEY_SCALE } from '../src/sim/rules.js';
import { applyDiff, validateDiff, migrateDiff } from '../src/sim/rules_diff.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

/** A light shooter at x = 220 facing a heavy at 220 + d, turret aimed already. */
function duel(d = 20, hp = 200) {
  const level = fixtureLevel();
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = [{ side: 0, kind: 'light', x: 220, z: 141 }, { side: 1, kind: 'heavy', x: 220 + d, z: 141, hp }].map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  m.tanks[0].reload = 0;
  return { m, a: m.tanks[0], b: m.tanks[1] };
}
/** Steps until `n` steps passed; returns the match times of the 'shot' events of tank `id`. */
function shots(m, id, steps) {
  const out = [];
  for (let i = 0; i < steps; i++) { stepMatch(m); for (const e of drainEvents(m)) if (e.type === 'shot' && e.id === id) out.push(m.time); }
  return out;
}
function with_(kind, over, fn) {
  const old = {}; for (const k of Object.keys(over)) { old[k] = RULES[kind][k]; RULES[kind][k] = over[k]; }
  try { return fn(); } finally { Object.assign(RULES[kind], old); }
}

test('every kind fires single shots but the Scorpion (2), the Hare (#170: a burst of 5, 0.1 s apart, then 2.5 s) and the Fox (#429: 6)', () => {
  for (const k of UNIT_KINDS) if (RULES[k].accuracy !== undefined) assert.equal(RULES[k].salvo, { artillery: 2, buggy: 5, raider: 6 }[k] ?? 1, k);
  assert.deepEqual([RULES.buggy.salvoGap, RULES.buggy.reload], [0.1, 2.5]);
});

test('salvo 3: three shots salvoGap apart, then the full reload', () => {
  with_('light', { salvo: 3, salvoGap: 0.3, reload: 2, damageReload: 0 }, () => {
    const saved = RULES.reloadJitter; RULES.reloadJitter = 0;
    try {
      const { m, a } = duel();
      const t = shots(m, a.id, 200);
      assert.equal(t.length >= 4, true, 'a second burst starts');
      const gap = (i) => t[i + 1] - t[i];
      assert.ok(Math.abs(gap(0) - 0.3) < 2 * SIM_DT, `gap ${gap(0)}`);
      assert.ok(Math.abs(gap(1) - 0.3) < 2 * SIM_DT, `gap ${gap(1)}`);
      assert.ok(Math.abs(gap(2) - 2) < 2 * SIM_DT, `reload ${gap(2)}`);
    } finally { RULES.reloadJitter = saved; }
  });
});

test('rng: one hit draw per shot, the jitter draw only after the last shot of a burst', () => {
  with_('light', { salvo: 3, salvoGap: 0.1, reload: 2 }, () => {
    const { m, a } = duel(20, 1e6);
    let draws = 0; const inner = m.rng; m.rng = () => { draws++; return inner(); };
    let n = 0;
    for (let i = 0; i < 60 && n < 3; i++) { stepMatch(m); for (const e of drainEvents(m)) if (e.type === 'shot' && e.id === a.id) n++; }
    assert.equal(n, 3);
    const missDraws = draws - 3 - 1; // 3 hit draws and 1 jitter draw; the rest are two per miss
    assert.ok(missDraws >= 0 && missDraws % 2 === 0, `draws ${draws}`);
  });
});

test('a burst stops when the target dies and the full reload starts', () => {
  with_('light', { salvo: 3, salvoGap: 0.3, reload: 20, damage: 1e4 }, () => {
    const { m, a } = duel(20, 50);
    m.rng = () => 0; // every shot hits, jitter at its lowest
    const t = shots(m, a.id, 100);
    assert.equal(t.length, 1, 'the first shell kills; no more shots in this burst');
    assert.equal(a.burst, null);
    assert.ok(a.reload > 10, 'full reload started');
  });
});

test('a burst stops when the target leaves range', () => {
  with_('light', { salvo: 3, salvoGap: 0.3, reload: 2 }, () => {
    const { m, a, b } = duel(20, 1e6);
    let n = 0;
    for (let i = 0; i < 100; i++) {
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'shot' && e.id === a.id) { n++; if (n === 1) { b.x = 400; b.prevX = 400; } }
    }
    assert.equal(n, 1);
    assert.equal(a.burst, null);
  });
});

test('salvo and salvoGap are in a published rules diff', () => {
  const defaults = JSON.parse(JSON.stringify(RULES)), rules = JSON.parse(JSON.stringify(RULES));
  const diff = { lynx: { salvo: 3, salvoGap: 0.15 } };
  assert.deepEqual(validateDiff(diff, defaults), { diff });
  assert.equal(applyDiff(rules, defaults, diff), 2);
  assert.equal(rules.lynx.salvo, 3);
  for (const bad of [{ salvo: 0 }, { salvo: 1.5 }, { salvoGap: -1 }]) assert.ok(validateDiff({ light: bad }, defaults).error, JSON.stringify(bad));
});

test('createTank starts with no burst; a tank mid-burst keeps the match busy', () => {
  const { m, a } = duel(20, 1e6);
  assert.equal(a.burst, null);
  with_('light', { salvo: 3, salvoGap: 0.3, reload: 2 }, () => {
    for (let i = 0; i < 100 && !a.burst; i++) stepMatch(m);
    assert.ok(a.burst, 'a burst is open');
    m.shells.length = 0; a.speed = 0; m.tanks[1].speed = 0;
    assert.equal(matchBusy(m), true);
  });
});

test('a burst keeps its target when a nearer enemy appears', () => {
  with_('light', { salvo: 3, salvoGap: 0.3, reload: 2 }, () => {
    const { m, a, b } = duel(20, 1e6);
    let first = null, targets = [];
    for (let i = 0; i < 80; i++) {
      stepMatch(m);
      for (const e of drainEvents(m)) if (e.type === 'shot' && e.id === a.id) {
        targets.push(e.target);
        if (targets.length === 1) m.tanks.push(createTank({ id: m.nextId++, heading: 0, side: 1, kind: 'heavy', x: 225, z: 141, hp: 1e6 })); // nearer
      }
    }
    assert.deepEqual(targets.slice(0, 3), [b.id, b.id, b.id], 'the burst stays on its target');
  });
});

test('migrateDiff maps the old volley leaves to salvo, whatever the money scale', () => {
  const old = { artillery: { volley: 3, volleyGap: 0.2, reload: 20 }, light: { hp: 100 } };
  assert.deepEqual(migrateDiff(old, MONEY_SCALE), { artillery: { salvo: 3, salvoGap: 0.2, reload: 20 }, light: { hp: 100 } });
  assert.deepEqual(migrateDiff(old, 1).artillery, { salvo: 3, salvoGap: 0.2, reload: 20 });
  assert.deepEqual(migrateDiff({ artillery: { volley: 3, salvo: 4 } }, MONEY_SCALE), { artillery: { salvo: 4 } });
  const diff = migrateDiff(old, MONEY_SCALE), defaults = JSON.parse(JSON.stringify(RULES));
  assert.ok(!validateDiff(diff, defaults).error);
});
