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

import { createSliderControl } from '../src/ui/zoom_slider.js';

/** A slider on a track at top 100, `h` px long, limits 30..350 m, and a fake camera width. */
function rig(h = 180) {
  const cam = { w: 130 };
  const paints = [];
  const range = { min: 30, max: 350 };
  const c = createSliderControl({
    limits: () => range, width: () => cam.w, setWidth: (w) => { cam.w = w; },
    track: () => ({ top: 100, height: h }), paint: (v) => paints.push(v),
  });
  return { c, cam, paints };
}

test('slider control: sync paints the camera width once, again only on a change', () => {
  const { c, cam, paints } = rig();
  c.sync();
  c.sync();
  assert.equal(paints.length, 1);
  assert.ok(Math.abs(paints[0] - sliderValue(130, 30, 350)) < 1e-9);
  cam.w = 130.0001; c.sync();
  assert.equal(paints.length, 1, 'below the epsilon');
  cam.w = 60; c.sync();
  assert.equal(paints.length, 2);
});

test('slider control: a tap on the track jumps there, up zooms in; the measured track height is used', () => {
  const { c, cam } = rig();
  c.sync();
  assert.ok(c.down(1, 100));
  assert.equal(cam.w, 30, 'the top: zoomed in all the way');
  c.up(1);
  c.down(2, 280);
  assert.equal(cam.w, 350, 'the bottom: zoomed out');
  c.up(2);
  const short = rig(90);
  short.cam.w = 350; short.c.sync(); // the thumb at the bottom, away from the tap
  short.c.down(1, 145); // the middle of a 90 px track
  assert.ok(Math.abs(short.cam.w - Math.sqrt(30 * 350)) < 1e-6);
});

test('slider control: a drag that starts on the thumb keeps its offset (no jump), and only the first pointer drags', () => {
  const { c, cam } = rig();
  cam.w = Math.sqrt(30 * 350); c.sync(); // the thumb in the middle: y 190
  c.down(1, 196); // 6 px under its centre
  assert.ok(Math.abs(cam.w - Math.sqrt(30 * 350)) < 1e-6, 'no jump');
  assert.equal(c.down(2, 100), false, 'a second pointer is ignored');
  c.move(2, 100);
  assert.ok(Math.abs(cam.w - Math.sqrt(30 * 350)) < 1e-6);
  c.move(1, 106); // the thumb's centre to 100: the top
  assert.equal(cam.w, 30);
  c.up(2);
  assert.equal(c.owner, 1, 'the other pointer lifting does not end the drag');
  c.up(1);
  assert.equal(c.owner, null);
  c.move(1, 280);
  assert.equal(cam.w, 30, 'no drag after up');
});

test('slider control: arrow steps move by a twentieth of the track', () => {
  const { c, cam } = rig();
  cam.w = 350; c.sync();
  c.step(1);
  assert.ok(Math.abs(c.value - 0.05) < 1e-9);
  c.step(-1); c.step(-1);
  assert.equal(c.value, 0);
});
