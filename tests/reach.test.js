// Issue #297: on the small valley nothing may hit the enemy base from its own. A unit standing at its own extension door (both
// extensions, both sides) and a turret on the furthest spot the build rules allow (within RULES.build.hqRadius of the own HQ, no part ahead
// of its front edge) must stay out of reach of the enemy base's nearest part (the HQ and both halls: a hit on a hall is one on the HQ, issue #385),
// even with the full height bonus on the range.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadLevelFromDisk } from '../server/level_fs.js';
import { DEFAULT_LEVEL } from '../src/net/levels.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { RULES } from '../src/sim/rules.js';
import { KINDS } from '../src/sim/kinds.js';
import { createMatch } from '../src/sim/match.js';
import { EXTENSIONS, extensionSpot, footprint, hqOf, hqReach } from '../src/sim/structures.js';
import { DOORS_OF, doorPlane } from '../src/sim/doors.js';
import { hqGap } from '../src/sim/hq.js';

const ROOT = new URL('..', import.meta.url).pathname;
const level = await loadLevelFromDisk(ROOT, DEFAULT_LEVEL);
const match = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 7 });
const BONUS = 1 + RULES.heightBonusMax;
/** The base of `side` with both halls on it: the footprints a shot can go to. */
const partsOf = (side) => {
  const hq = hqOf(match, side);
  return [hq, ...EXTENSIONS.map((kind) => { const at = extensionSpot(hq, kind); return footprint(level, kind, at.x, at.z, at.dir); })];
};
const gapTo = (parts, x, z) => Math.min(...parts.map((p) => hqGap(p, x, z)));

test('no unit standing at its own extension door reaches the enemy base', () => {
  for (const side of [0, 1]) {
    const hq = hqOf(match, side), enemy = partsOf(1 - side);
    for (const ext of EXTENSIONS) {
      const at = extensionSpot(hq, ext), site = { kind: ext, ...at, heading: at.dir * Math.PI / 2 };
      const door = doorPlane(site, 0);
      for (const kind of Object.keys(KINDS).filter((k) => KINDS[k].buyAt === ext)) {
        const rule = RULES[kind];
        if (!rule.range) continue;
        // The unit's centre one body length outside the door, the furthest forward it stands while it is still at the door.
        const x = door.x + door.nx * rule.bodyRadius * 2, z = door.z + door.nz * rule.bodyRadius * 2;
        const gap = gapTo(enemy, x, z);
        assert.ok(gap > rule.range * BONUS, `${kind} at side ${side}'s ${ext} door: ${gap.toFixed(1)} m from the enemy base, reach ${(rule.range * BONUS).toFixed(1)} m`);
      }
    }
  }
});

test('no turret on the furthest allowed spot reaches the enemy base', () => {
  for (const side of [0, 1]) {
    const hq = hqOf(match, side), enemy = partsOf(1 - side);
    let best = null;
    for (let x = hq.x - 50; x <= hq.x + 50; x += 1) for (let z = hq.z - 50; z <= hq.z + 50; z += 1) {
      const fp = footprint(level, 'gunTurret', x, z, 0);
      if (hqReach(hq, fp)) continue;
      const gap = gapTo(enemy, fp.x, fp.z);
      if (!best || gap < best.gap) best = { gap, x: fp.x, z: fp.z };
    }
    assert.ok(best, 'a turret spot exists');
    for (const kind of ['gunTurret', 'rocketTurret']) {
      const reach = RULES.structure[kind].range * BONUS;
      assert.ok(best.gap > reach, `${kind} at side ${side}'s furthest spot: ${best.gap.toFixed(1)} m from the enemy base, reach ${reach.toFixed(1)} m`);
    }
  }
});

test('the Scorpion stays out of the enemy base from its own, and keeps a dead zone', () => {
  const a = RULES.artillery;
  assert.ok(a.minRange < a.range);
  const hq = hqOf(match, 0);
  assert.ok(gapTo(partsOf(1), hq.x, hq.z) > a.range, 'from the HQ centre');
});
