import test from 'node:test';
import assert from 'node:assert/strict';
import { sliderValue, sliderWidth, trackValue, TRACK_PX } from '../src/ui/zoom_slider.js';

test('slider value: zoomed in (narrowest) is 1 at the top, zoomed out (widest) is 0, log scale between', () => {
  assert.equal(sliderValue(30, 30, 350), 1);
  assert.equal(sliderValue(350, 30, 350), 0);
  assert.ok(Math.abs(sliderValue(Math.sqrt(30 * 350), 30, 350) - 0.5) < 1e-9, 'the geometric middle is halfway');
  assert.equal(sliderValue(10, 30, 350), 1, 'clamped');
  assert.equal(sliderValue(900, 30, 350), 0, 'clamped');
});

test('slider width is the inverse of the value, both ways', () => {
  assert.equal(sliderWidth(1, 30, 350), 30);
  assert.equal(sliderWidth(0, 30, 350), 350);
  for (const v of [0, 0.1, 0.37, 0.5, 0.9, 1]) assert.ok(Math.abs(sliderValue(sliderWidth(v, 40, 1200), 40, 1200) - v) < 1e-9, `v ${v}`);
  for (const w of [40, 77, 300, 1200]) assert.ok(Math.abs(sliderWidth(sliderValue(w, 40, 1200), 40, 1200) - w) < 1e-6, `w ${w}`);
  assert.equal(sliderWidth(2, 30, 350), 30, 'clamped');
});

test('a point on the track: up zooms in (top 1, bottom 0), outside clamps', () => {
  assert.equal(TRACK_PX, 180);
  assert.equal(trackValue(92, 92), 1);
  assert.equal(trackValue(92 + 180, 92), 0);
  assert.equal(trackValue(92 + 45, 92), 0.75);
  assert.equal(trackValue(0, 92), 1);
  assert.equal(trackValue(400, 92), 0);
});
