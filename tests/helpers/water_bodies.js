// The inland water of a level, checked the same way for every island (island_01, island_02,
// ...): every inland body keeps its lowest ground DEPTH_MARGIN away from DEEP_WATER (the
// level check's water-depth rule), and the bodies inside the boxes the level design names
// are what it wants: shallow standing water in mud (drivable, slow) or deep water (blocked).
// Not a test file itself.

import assert from 'node:assert/strict';
import { DEPTH_MARGIN, waterReport } from '../../src/world/level_check.js';
import { DEEP_WATER } from '../../src/world/navgrid.js';

const inside = (b, box) => b.x0 >= box.x0 && b.x1 <= box.x1 && b.z0 >= box.z0 && b.z1 <= box.z1;

/**
 * Asserts the inland water of `level` and returns waterReport(level) after logging it.
 * @param {object} level
 * @param {{shallow?: {name, x0, z0, x1, z1}[], deep?: {name, x0, z0, x1, z1}[]}} want boxes;
 *   each holds at least one body, every body wholly inside a `shallow` box is shallow standing
 *   water in mud, every body wholly inside a `deep` box is deep
 */
export function checkInlandWater(level, want = {}) {
  const report = waterReport(level);
  for (const b of report) {
    console.log(`# inland water: ${b.cells} cells at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1}, lowest ${b.minGround.toFixed(2)} m, `
      + `${b.deep ? 'deep (blocked)' : b.muddy ? 'standing water in mud' : 'shallow, no mud'}${b.tooClose ? ', TOO CLOSE to DEEP_WATER' : ''}`);
  }
  for (const b of report) {
    assert.ok(!b.tooClose, `the inland body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} has its lowest ground at ${b.minGround.toFixed(2)} m, `
      + `within ${DEPTH_MARGIN} m of DEEP_WATER (${DEEP_WATER} m)`);
  }
  for (const [kind, boxes] of [['shallow', want.shallow ?? []], ['deep', want.deep ?? []]]) {
    for (const box of boxes) {
      const bodies = report.filter((b) => inside(b, box));
      assert.ok(bodies.length > 0, `inland water in ${box.name}`);
      for (const b of bodies) {
        if (kind === 'shallow') assert.ok(!b.deep && b.muddy, `${box.name}: the body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} is standing water in mud`);
        else assert.ok(b.deep, `${box.name}: the body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} is deep`);
      }
    }
  }
  return report;
}
