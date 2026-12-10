// Story 01 (owner, 10 December 2026): while a Scorpion aims, the hexes it may fire at light up (ui/aim.js createAimHexes): only those
// its side sees right now and beyond the minimum range; fogged hexes and those inside the minimum stay unlit; a tap in the fogged rim
// of a lit hex snaps to its centre. Refilled at most every AIM_HEX_S seconds, with no allocation after creation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from './helpers/level_fixture.js';
import { buildNavGrid } from '../src/world/navgrid.js';
import { createMatch } from '../src/sim/match.js';
import { createTank } from '../src/sim/drive.js';
import { visibleTo } from '../src/sim/vision.js';
import { RULES } from '../src/sim/rules.js';
import { AIM_HEX_S, createAimHexes } from '../src/ui/aim.js';
import { hexCenter, worldToHex } from '../src/world/hexgrid.js';

const level = fixtureLevel();

function setup() {
  const m = createMatch(level, buildNavGrid(level), { mode: 'duel', seed: 1, opening: false });
  m.tanks = [createTank({ id: 1, side: 0, kind: 'artillery', x: 100, z: 140 }), createTank({ id: 9, side: 0, kind: 'buggy', x: 300, z: 190 })];
  return m;
}

test('the aim hexes: lit only where the side sees now and beyond the minimum range; refilled at most every AIM_HEX_S', () => {
  const m = setup(), hexes = createAimHexes(level), aimed = [m.tanks[0]];
  assert.equal(hexes.fill(m, 0, aimed, 10), true);
  let lit = 0;
  for (let j = 0; j < hexes.nr; j++) for (let i = 0; i < hexes.nq; i++) {
    if (hexes.bytes[(j * hexes.nq + i) * 4 + 3] !== 255) continue;
    lit++;
    const c = hexCenter(hexes.q0 + i, hexes.r0 + j);
    assert.ok(visibleTo(m, 0, c.x, c.z), 'every lit hex is seen');
    assert.ok(Math.hypot(c.x - 100, c.z - 140) >= RULES.artillery.minRange, 'and beyond the minimum range');
  }
  assert.ok(lit > 0, 'the Hare\'s ground lights up');
  assert.equal(hexes.lit(300, 190), true, 'under the Hare');
  assert.equal(hexes.lit(110, 140), false, 'inside the minimum range (the Scorpion sees it)');
  assert.equal(visibleTo(m, 0, 400, 100), false);
  assert.equal(hexes.lit(400, 100), false, 'fogged');
  m.tanks[1].x = 200; // the Hare drives off
  assert.equal(hexes.fill(m, 0, aimed, 10 + AIM_HEX_S / 2), false, 'throttled');
  assert.equal(hexes.lit(300, 190), true, 'still the old picture');
  assert.equal(hexes.fill(m, 0, aimed, 10 + AIM_HEX_S), true);
  assert.equal(hexes.lit(300, 190), visibleTo(m, 0, hexCenter(worldToHex(300, 190).q, worldToHex(300, 190).r).x, hexCenter(worldToHex(300, 190).q, worldToHex(300, 190).r).z), 'vision changed: refilled');
  hexes.clear();
  assert.equal(hexes.lit(200, 190), false, 'cleared');
});

test('the aim hexes: a tap in a lit hex snaps to its centre (a target), one in an unlit hex does not', () => {
  const m = setup(), hexes = createAimHexes(level), out = { x: 0, z: 0 };
  hexes.fill(m, 0, [m.tanks[0]], 0);
  assert.equal(hexes.snap(302, 191, out), true);
  const c = hexCenter(worldToHex(302, 191).q, worldToHex(302, 191).r);
  assert.deepEqual(out, { x: c.x, z: c.z });
  assert.ok(visibleTo(m, 0, out.x, out.z));
  assert.equal(hexes.snap(400, 100, out), false);
});
