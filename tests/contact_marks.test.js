// The Owl's marks on the ground (issue #402, design J08ab, J08t): one instanced mesh that is not drawn while there is nothing to show, each kind with its own number for the
// program, in the enemy's own colour. What stands where and when is ui/owl.js (tests/owl_ui.test.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { fixtureLevel } from '../tools/level_fixture.js';
import { sampleHeight } from '../src/world/level.js';
import { MAST, ORDER, TARGET } from '../src/ui/owl.js';
import { OPPONENT, OWN, setViewer } from '../src/ui/sides.js';

register('./helpers/three_loader.mjs', import.meta.url);
const { createContactMarks, MARKS_MAX } = await import('../src/render/contact_marks.js');
const THREE = await import('three');
const level = fixtureLevel({ shape: (x, z, h) => Math.max(h, 1.5) });
const mark = (kind, x, z, alpha = 1) => ({ kind, x, z, alpha });

test('one draw call for all marks and none while nothing shows', () => {
  const m = createContactMarks(level), meshes = [];
  m.group.traverse((o) => { if (o.isMesh || o.isPoints) meshes.push(o); });
  assert.equal(meshes.length, 1);
  assert.equal(m.mesh.visible, false, 'from the start');
  m.update({ count: 3, foe: 1, marks: [mark(TARGET, 100, 100, 0.5), mark(ORDER, 100, 100), mark(MAST, 60, 80, 0.25)] });
  assert.deepEqual([m.mesh.visible, m.mesh.geometry.instanceCount], [true, 3]);
  const at = m.mesh.geometry.attributes.aAt, alpha = m.mesh.geometry.attributes.aAlpha;
  assert.deepEqual([0, 1, 2].map((i) => at.getW(i)), [TARGET, ORDER, MAST], 'each its own shape');
  assert.equal(new Set([TARGET, ORDER, MAST]).size, 3);
  assert.deepEqual([0, 1, 2].map((i) => alpha.getX(i)), [0.5, 1, 0.25]);
  assert.ok(Math.abs(at.getY(2) - sampleHeight(level, 60, 80) - 0.3) < 1e-5, 'on the ground');
  m.update({ count: 0, foe: 1, marks: [] });
  assert.equal(m.mesh.visible, false);
  m.update({ count: 99, foe: 1, marks: Array.from({ length: 99 }, () => mark(TARGET, 1, 1)) });
  assert.equal(m.mesh.geometry.instanceCount, MARKS_MAX);
});

test('they wear the colour of the enemy: white for a player of either side, also when the seat came after the marks were made (#481)', () => {
  const m = createContactMarks(level);
  const ink = (foe) => { m.update({ count: 1, foe, marks: [mark(TARGET, 1, 1)] }); return `#${m.mesh.material.uniforms.uInk.value.getHexString(THREE.LinearSRGBColorSpace)}`; };
  try {
    for (const side of [1, 0, 1]) { setViewer(side); assert.equal(ink(1 - side), OPPONENT.mark, `playing side ${side}`); }
    setViewer(null); // the sandbox, which orders either side: its colours stay with the side
    assert.deepEqual([ink(1), ink(0)], [OPPONENT.mark, OWN.mark]);
  } finally { setViewer(null); }
});
