import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNavGrid } from '../src/world/navgrid.js';
import { SIM_DT, createTank } from '../src/sim/drive.js';
import { RULES, damageReloadOf, damageSlowOf, hurtShare } from '../src/sim/rules.js';
import { orderMove, stepMatch } from '../src/sim/match.js';
import { fireShell } from '../src/sim/combat.js';
import { fixtureLevel } from '../tools/level_fixture.js';
import { hqMatch } from './helpers/hq.js';

const level = fixtureLevel();
const KINDS = ['light', 'heavy', 'lynx'];

function matchWith(specs) {
  const m = hqMatch(level, buildNavGrid(level), { mode: 'sandbox', seed: 1 });
  m.tanks = specs.map((s) => createTank({ id: m.nextId++, heading: 0, ...s }));
  return m;
}

test('hurtShare is 0 unhurt, 1 at 0 hp, clamped', () => {
  assert.equal(hurtShare('light', RULES.light.hp), 0);
  assert.equal(hurtShare('light', RULES.light.hp / 2), 0.5);
  assert.equal(hurtShare('light', -5), 1);
  assert.equal(hurtShare('light', 1e9), 0);
});

test('a damaged tank drives slower by damageSlow x its lost share, every kind', () => {
  for (const kind of KINDS) {
    const dist = (hpShare) => {
      const m = matchWith([{ side: 0, kind, x: 100, z: 141, hp: RULES[kind].hp }]);
      m.tanks[0].hp = RULES[kind].hp * hpShare;
      orderMove(m, 0, [m.tanks[0].id], 330, 141);
      for (let i = 0; i < 10 / SIM_DT; i++) stepMatch(m);
      return m.tanks[0].speed;
    };
    const full = dist(1), half = dist(0.5);
    assert.ok(full > 0);
    assert.ok(Math.abs(half / full - (1 - damageSlowOf(kind) * 0.5)) < 0.02, `${kind}: ${half / full}`); // the kind's own value (#163; #170 sets them per kind)
  }
});

test('a damaged gun reloads slower by damageReload x the lost share', () => {
  for (const kind of ['light', 'heavy']) {
    const reload = (share) => {
      const m = matchWith([{ side: 0, kind, x: 100, z: 141 }, { side: 1, kind, x: 120, z: 141 }]);
      m.tanks[0].hp = RULES[kind].hp * share;
      m.rng = () => 0.5; // no jitter
      fireShell(m, m.tanks[0], m.tanks[1]);
      return m.tanks[0].reload;
    };
    assert.ok(Math.abs(reload(1) - RULES[kind].reload) < 1e-9);
    assert.ok(Math.abs(reload(0.25) / reload(1) - (1 + damageReloadOf(kind) * 0.75)) < 1e-9, kind);
  }
});
