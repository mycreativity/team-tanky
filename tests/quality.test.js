import { test } from 'node:test';
import assert from 'node:assert/strict';
import { QUALITY_LAYERS, parseQuality, formatQuality, createFpsMeter, PIXEL_RATIO_CAP } from '../src/render/quality.js';

test('quality defaults are the highest levels', () => {
  const q = parseQuality(null);
  for (const l of QUALITY_LAYERS) assert.equal(q[l.name], l.levels[l.levels.length - 1]);
});
test('quality from the address bar, garbage ignored', () => {
  const warn = console.warn; console.warn = () => {};
  try {
    const q = parseQuality('shadows:low,effects:off,bogus:1,detail:ultra,,:');
    assert.equal(q.shadows, 'low'); assert.equal(q.effects, 'off');
    assert.equal(q.detail, 'high'); assert.equal(q.bogus, undefined);
  } finally { console.warn = warn; }
});
test('fps meter averages 60 frames and ignores a long stall', () => {
  const m = createFpsMeter();
  for (let i = 0; i < 60; i++) m.frame(16);
  m.frame(5000);
  assert.ok(Math.abs(m.ms - 16) < 1e-9); assert.ok(Math.abs(m.fps - 62.5) < 1e-9);
});
test('formatQuality keeps only the layers off their default, and parses back', () => {
  assert.equal(formatQuality(parseQuality(null)), '');
  const q = parseQuality('effects:off,resolution:medium,shadows:low');
  assert.equal(formatQuality(q), 'shadows:low,effects:off,resolution:medium');
  assert.deepEqual(parseQuality(formatQuality(q)), q);
});
test('resolution layer caps the pixel ratio at 1, 1.5 or 2', () => {
  assert.equal(parseQuality(null).resolution, 'high');
  assert.deepEqual(PIXEL_RATIO_CAP, { low: 1, medium: 1.5, high: 2 });
  for (const l of QUALITY_LAYERS.find((x) => x.name === 'resolution').levels) assert.ok(PIXEL_RATIO_CAP[l] > 0);
});
