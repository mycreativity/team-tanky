// Live shadows fade out with the zoom instead of switching off (src/render/shadow_window.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { liveShadowFade, SHADOW_MAX_RADIUS, SHADOW_FADE_START } from '../src/render/shadow_window.js';

test('full strength up close, nothing from the cap on', () => {
  assert.equal(liveShadowFade(0), 1);
  assert.equal(liveShadowFade(104), 1, 'the default view');
  assert.equal(liveShadowFade(SHADOW_FADE_START * SHADOW_MAX_RADIUS), 1);
  assert.equal(liveShadowFade(SHADOW_MAX_RADIUS), 0);
  assert.equal(liveShadowFade(SHADOW_MAX_RADIUS * 2), 0);
  assert.equal(liveShadowFade(Infinity), 0, 'horizon in view');
  assert.equal(liveShadowFade(NaN), 0);
});

test('the fade is smooth: monotone, no step larger than a small zoom warrants', () => {
  let prev = 1;
  for (let r = 0; r <= SHADOW_MAX_RADIUS * 1.1; r += 5) {
    const f = liveShadowFade(r);
    assert.ok(f <= prev + 1e-12, `rises at ${r}`);
    assert.ok(prev - f < 0.03, `jumps by ${prev - f} at ${r} m`);
    prev = f;
  }
});

test('the cap lets shadows last to a view about 1250 m wide', () => {
  // View radius is about 0.8 times the view width with the fixed camera (Task 15 report).
  assert.ok(SHADOW_MAX_RADIUS >= 900 && SHADOW_FADE_START >= 0.5 && SHADOW_FADE_START < 1);
});
