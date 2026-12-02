// Grounding (L5, src/render/grounding.js): props are set into the drawn surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groundingOf } from '../src/render/grounding.js';
import { sampleHeight } from '../src/world/level.js';
import { fixtureLevel } from './helpers/level_fixture.js';

const level = fixtureLevel({ hills: [{ x: 200, z: 140, h: 8, r: 20 }] });
const at = (kind, id, x, z, scale = 1) => ({ id, kind, x, z, y: sampleHeight(level, x, z), rot: 0, scale, tint: [1, 1, 1] });

test('stones sink 20 to 40 % of their height into the drawn surface and follow the slope', () => {
  for (let id = 1; id <= 40; id++) {
    const p = at('stone_a', id, 185 + id * 0.3, 140, 1.2);
    const g = groundingOf(level, p, { height: 0.5, halfWidth: 0.3 });
    assert.equal(g.surface, sampleHeight(level, p.x, p.z));
    const share = (g.surface - g.y) / (0.5 * 1.2);
    assert.ok(share >= 0.2 - 1e-9 && share <= 0.4 + 1e-9, `share ${share}`);
    assert.ok(g.normal && g.normal.y < 1 && g.normal.y > 0.5, 'tilted with the hill');
    assert.ok(g.blob && g.blob[3] > 0 && g.blob[2] > 0.3);
    assert.deepEqual(groundingOf(level, p, { height: 0.5, halfWidth: 0.3 }), g, 'deterministic');
  }
});

test('trees sink a fixed depth and stay upright; unknown kinds are left alone', () => {
  const t = groundingOf(level, at('pine_tall_a', 7, 150, 100), { height: 17, halfWidth: 3 });
  assert.ok(t.surface - t.y >= 0.35 && t.surface - t.y <= 0.5);
  assert.equal(t.normal, null);
  assert.ok(t.band > 0 && t.dark > 0);
  const r = at('rock_tor_a', 8, 150, 100);
  assert.equal(groundingOf(level, r).y, r.y);
});

test('bushes sink 15 to 25 % of their height, stay upright and keep their contact blob in shade', () => {
  const p = at('bush_a', 11, 150, 100, 1.1);
  const g = groundingOf(level, p, { height: 1.7, halfWidth: 1.2 });
  const share = (g.surface - g.y) / (1.7 * 1.1);
  assert.ok(share >= 0.15 - 1e-9 && share <= 0.25 + 1e-9, `share ${share}`);
  assert.equal(g.normal, null);
  assert.ok(g.blob && g.blob[3] >= 0.55 * 0.7, 'ambient-occlusion blob, not scaled down by the sun term');
});
