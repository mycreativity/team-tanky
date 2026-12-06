import { test } from 'node:test';
import assert from 'node:assert/strict';
import { towedPose } from '../src/render/tank_pose.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;
const salvage = (heading, tow) => ({ id: 1, side: 0, kind: 'salvage', x: 0, z: 0, heading, tow });

test('towedPose is null without a tow', () => {
  assert.equal(towedPose(salvage(0, null), { x: 100, z: 50, heading: 0 }), null);
  assert.equal(towedPose({ ...salvage(0), tow: undefined }, { x: 100, z: 50, heading: 0 }), null);
});

test('towedPose sits behind the tank by bodyRadius + wreck radius + 0.6 along its heading', () => {
  // salvage 3.1 + heavy 3.6 + 0.6 = 7.3
  const p = towedPose(salvage(0, { id: 9, side: 1, kind: 'heavy' }), { x: 100, z: 50, heading: 0 });
  assert.ok(near(p.x, 100 - 7.3) && near(p.z, 50) && near(p.heading, 0), JSON.stringify(p));
});

test('it follows the heading', () => {
  const p = towedPose(salvage(0, { id: 9, side: 1, kind: 'heavy' }), { x: 100, z: 50, heading: Math.PI / 2 });
  assert.ok(near(p.x, 100) && near(p.z, 50 - 7.3) && near(p.heading, Math.PI / 2), JSON.stringify(p));
});
