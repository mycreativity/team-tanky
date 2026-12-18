// The pose functions of tank_view.js's frame loop give the same numbers into a reused object as without one (issue #59: update() allocates
// nothing per frame). The towing path this file measured went with the Mule (#294).
import test from 'node:test';
import assert from 'node:assert/strict';
import { fixtureLevel } from '../tools/level_fixture.js';
import { tankPose } from '../src/render/tank_pose.js';
import { bakeAt } from '../src/render/props_layout.js';

test('the pose functions give the same numbers into a reused object', () => {
  const level = fixtureLevel();
  const heightAt = (x, z) => 0.002 * x + 0.001 * z * z * 0.01;
  const u = { id: 3, kind: 'heavy', x: 60, z: 90, prevX: 58, prevZ: 89, heading: 0.9, prevHeading: 0.5, turret: 1.4, prevTurret: 1.1 };
  const size = { length: 6, width: 3.2 }, out = {}, bout = {};
  for (const alpha of [0, 0.37, 1]) {
    assert.deepEqual(structuredClone(tankPose(u, alpha, heightAt, size, out)), tankPose(u, alpha, heightAt, size));
    assert.deepEqual({ ...bakeAt(level, 60 + alpha, 90, bout) }, bakeAt(level, 60 + alpha, 90));
  }
});
