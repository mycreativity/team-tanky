// The inland water of a level, checked the same way for every island (island_01, island_02,
// ...): every inland body keeps SEA_GAP navigation cells from the sea's water (the level
// check's inland-water rule), and the bodies inside the boxes the level design names are what
// it wants: shallow standing water in mud (drivable at standing-water speed) or deep water
// (ground below the sea surface somewhere: drivable, slower with depth, navgrid.js
// waterSpeed). Since polish task 18 no inland body blocks. Not a test file itself.

import assert from 'node:assert/strict';
import { SEA_GAP, waterReport } from '../../src/world/level_check.js';

const inside = (b, box) => b.x0 >= box.x0 && b.x1 <= box.x1 && b.z0 >= box.z0 && b.z1 <= box.z1;

/**
 * Asserts the inland water of `level` and returns waterReport(level) after logging it.
 * @param {object} level
 * @param {{shallow?: {name, x0, z0, x1, z1}[], deep?: {name, x0, z0, x1, z1}[]}} want boxes;
 *   each holds at least one body, every body wholly inside a `shallow` box is standing water
 *   in mud no lower than the sea surface, every body wholly inside a `deep` box has ground
 *   below the sea surface
 */
export function checkInlandWater(level, want = {}) {
  const report = waterReport(level);
  for (const b of report) {
    console.log(`# inland water: ${b.cells} cells at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1}, lowest ${b.minGround.toFixed(2)} m, `
      + `${b.minGround < 0 ? 'deep (wades slower)' : b.muddy ? 'standing water in mud' : 'shallow, no mud'}${b.muddy ? ', mud' : ''}`
      + `, ${b.gap} cells from the sea${b.tooClose ? ', TOO CLOSE to the sea' : ''}`);
  }
  for (const b of report) {
    assert.ok(!b.tooClose, `the inland body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} is ${b.gap} cells from the sea's water, fewer than ${SEA_GAP}`);
  }
  for (const [kind, boxes] of [['shallow', want.shallow ?? []], ['deep', want.deep ?? []]]) {
    for (const box of boxes) {
      const bodies = report.filter((b) => inside(b, box));
      assert.ok(bodies.length > 0, `inland water in ${box.name}`);
      for (const b of bodies) {
        if (kind === 'shallow') assert.ok(b.minGround >= 0 && b.muddy, `${box.name}: the body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} is standing water in mud`);
        else assert.ok(b.minGround < 0, `${box.name}: the body at x ${b.x0}-${b.x1}, z ${b.z0}-${b.z1} is deep`);
      }
    }
  }
  return report;
}
