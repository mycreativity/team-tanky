// Live shadows fade out with the zoom instead of switching off (src/render/shadow_window.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  liveShadowFade, SHADOW_MAX_RADIUS, SHADOW_FADE_START,
  nextShadowWindow, shadowLimit, limitRadius, WINDOW_SCALE, RADIUS_STEP, LIMIT_MARGIN,
  pixelsPerTexel, shadowMapSizeFor, shadowTapsFor, FEW_TAPS_BELOW, FEW_TAPS_SPREAD,
} from '../src/render/shadow_window.js';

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

// The window and its limit (#116). The sun and the box are island_03's: 450 x 280 m, ground
// from -6 m to 19.67 m, 30 m of room for its casters (stage.js CASTER_HEIGHT).
const SUN = [0.622087, 0.401347, -0.672256];
const BOX = { minX: 0, maxX: 450, minY: -6, maxY: 49.67, minZ: 0, maxZ: 280 };
// The shadow camera's axes as three.js builds them (stage.js setSunDirection): z towards the
// sun, x = up x z, y = z x x.
function lightAxes(sun) {
  const l = Math.hypot(...sun), z = sun.map((c) => c / l);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let x = cross([0, 1, 0], z);
  const xl = Math.hypot(...x);
  x = x.map((c) => c / xl);
  const y = cross(z, x);
  return [{ x: x[0], y: x[1], z: x[2] }, { x: y[0], y: y[1], z: y[2] }];
}
const [LX, LY] = lightAxes(SUN);
const LIMIT = shadowLimit(BOX, LX, LY);
const toLight = (p) => [p.x * LX.x + (p.y ?? 0) * LX.y + p.z * LX.z, p.x * LY.x + (p.y ?? 0) * LY.y + p.z * LY.z];
// View radius per metre of view width, measured in the page (?debug, wolfram.stage.shadowWindow):
// 0.800 in a 16:9 laptop window (1600 x 900), 0.753 on a phone in landscape (844 x 390).
const RADIUS_PER_WIDTH = { laptop: 0.8002, phone: 0.7533 };

/** Shadow map drawings while the view width goes from `from` to `to` in 1 m steps (the first window not counted). */
function pinchRedraws(from, to, perWidth, limit, focus = { x: 225, z: 140 }) {
  let w = nextShadowWindow(null, focus, from * perWidth, false, limit), n = 0;
  const step = to > from ? 1 : -1;
  for (let width = from + step; step * (to - width) >= 0; width += step) {
    w = nextShadowWindow(w, focus, width * perWidth, false, limit);
    if (w.redraw) n++;
  }
  return n;
}

test('without a limit the window is centred on the focus and follows the view', () => {
  const a = nextShadowWindow(null, { x: 10, z: 20 }, 104);
  assert.deepEqual(a, { x: 10, z: 20, radius: 256, viewRadius: 104, redraw: true });
  assert.deepEqual(nextShadowWindow(a, { x: 100, z: 20 }, 104), { ...a, redraw: false }, 'a move within half the half-size');
  assert.deepEqual(nextShadowWindow(a, { x: 10, z: 20 }, 104, true), { ...a, redraw: true }, 'dirty: the same window again');
  assert.deepEqual(nextShadowWindow(a, { x: 140, z: 20 }, 104), { x: 140, z: 20, radius: 256, viewRadius: 104, redraw: true });
  assert.deepEqual(nextShadowWindow(a, { x: 10, z: 20 }, 130), { x: 10, z: 20, radius: 320, viewRadius: 130, redraw: true });
  assert.equal(nextShadowWindow(a, { x: 10, z: 20 }, 124).redraw, false, 'within the zoom tolerance');
  assert.equal(nextShadowWindow(a, { x: 10, z: 20 }, 86).redraw, true, 'zoomed in beyond it');
});

test('the limit is the level\'s box seen from the sun, with its margin', () => {
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const x of [BOX.minX, BOX.maxX]) for (const y of [BOX.minY, BOX.maxY]) for (const z of [BOX.minZ, BOX.maxZ]) {
    const [u, v] = toLight({ x, y, z });
    u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
  }
  assert.ok(Math.abs(LIMIT.u0 - (u0 - LIMIT_MARGIN)) < 1e-9 && Math.abs(LIMIT.u1 - (u1 + LIMIT_MARGIN)) < 1e-9);
  assert.ok(Math.abs(LIMIT.v0 - (v0 - LIMIT_MARGIN)) < 1e-9 && Math.abs(LIMIT.v1 - (v1 + LIMIT_MARGIN)) < 1e-9);
  // A shadow lies where its caster is, seen from the sun: a point and the point its shadow falls on.
  const top = { x: 300, y: 45, z: 100 }, t = (top.y - BOX.minY) / SUN[1];
  const foot = { x: top.x - SUN[0] * t, y: BOX.minY, z: top.z - SUN[2] * t };
  const [tu, tv] = toLight(top), [fu, fv] = toLight(foot);
  assert.ok(Math.abs(tu - fu) < 1e-3 && Math.abs(tv - fv) < 1e-3);
  assert.equal(limitRadius(LIMIT), 272, 'island_03: one 544 m window holds the whole level');
  assert.equal(limitRadius(LIMIT) % RADIUS_STEP, 0);
});

test('up close the limit changes no window\'s size, and no centre where the window fits', () => {
  // Seen from the sun island_03 is 536 x 272 m: a window up to 272 m wide fits both ways.
  for (const viewRadius of [24, 40, 80, 104]) {
    const free = nextShadowWindow(null, { x: 225, z: 140 }, viewRadius);
    const held = nextShadowWindow(null, { x: 225, z: 140 }, viewRadius, false, LIMIT);
    assert.equal(held.radius, free.radius, 'the same texels per metre');
    assert.equal(held.wide, held.radius, 'the filter keeps its width');
    const [hu, hv] = toLight(held), [fu, fv] = toLight(free);
    assert.ok(Math.abs(hu - fu) < 1e-6, `along the level at ${viewRadius}`);
    if (2 * held.radius <= LIMIT.v1 - LIMIT.v0) assert.ok(Math.abs(hv - fv) < 1e-6, `across it at ${viewRadius}`);
    else assert.ok(Math.abs(hv - (LIMIT.v0 + LIMIT.v1) / 2) < 1e-6, `wider than the level across: centred at ${viewRadius}`);
  }
});

test('a window never leaves the limit and is never larger than it', () => {
  const most = limitRadius(LIMIT);
  for (const viewRadius of [24, 60, 104, 150, 280, 600, 990]) {
    for (let x = -40; x <= 490; x += 53) for (let z = -40; z <= 320; z += 45) {
      const w = nextShadowWindow(null, { x, z }, viewRadius, false, LIMIT);
      assert.ok(w.radius <= most && w.radius <= w.wide);
      assert.equal(w.wide, Math.ceil((viewRadius * WINDOW_SCALE) / RADIUS_STEP) * RADIUS_STEP);
      const [u, v] = toLight(w);
      for (const [c, lo, hi] of [[u, LIMIT.u0, LIMIT.u1], [v, LIMIT.v0, LIMIT.v1]]) {
        if (2 * w.radius >= hi - lo) assert.ok(Math.abs(c - (lo + hi) / 2) < 1e-6, 'as wide as the limit: centred on it');
        else assert.ok(c - w.radius >= lo - 1e-6 && c + w.radius <= hi + 1e-6, 'inside the limit');
      }
    }
  }
});

test('the screen\'s part of the level stays inside the window through any pan and zoom', () => {
  // A seeded walk of the focus and the view radius. The screen lies within the view radius of
  // the focus, so within that square in the sun's plane; what counts is its part inside the limit.
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  let w = null, focus = { x: 225, z: 140 }, viewRadius = 104, redraws = 0;
  for (let i = 0; i < 20000; i++) {
    focus = { x: Math.min(450, Math.max(0, focus.x + (rnd() - 0.5) * 30)), z: Math.min(280, Math.max(0, focus.z + (rnd() - 0.5) * 30)) };
    viewRadius = Math.min(900, Math.max(24, viewRadius * (0.9 + rnd() * 0.2)));
    w = nextShadowWindow(w, focus, viewRadius, false, LIMIT);
    if (w.redraw) redraws++;
    const [fu, fv] = toLight(focus), [cu, cv] = toLight(w);
    for (const [f, c, lo, hi] of [[fu, cu, LIMIT.u0, LIMIT.u1], [fv, cv, LIMIT.v0, LIMIT.v1]]) {
      const from = Math.max(f - viewRadius, lo), to = Math.min(f + viewRadius, hi);
      if (from > to) continue; // none of the level on screen along this axis
      assert.ok(c - w.radius <= from + 1e-6 && c + w.radius >= to - 1e-6, `step ${i}: ${from}..${to} outside ${c - w.radius}..${c + w.radius}`);
    }
  }
  assert.ok(redraws > 0 && redraws < 20000 / 4, `${redraws} redraws`);
});

test('the whole-level window is not drawn again for a pan or a pinch', () => {
  const most = limitRadius(LIMIT);
  let w = nextShadowWindow(null, { x: 225, z: 140 }, 200, false, LIMIT);
  assert.equal(w.radius, most);
  const first = { x: w.x, z: w.z };
  for (const [x, z, viewRadius] of [[20, 20, 200], [430, 260, 200], [225, 140, 330], [225, 140, 600], [60, 250, 900], [400, 30, 420], [225, 140, 250], [225, 140, 114]]) {
    w = nextShadowWindow(w, { x, z }, viewRadius, false, LIMIT);
    assert.equal(w.redraw, false, `drawn again at ${x}, ${z}, ${viewRadius}`);
    assert.ok(w.radius === most && Math.abs(w.x - first.x) < 1e-6 && Math.abs(w.z - first.z) < 1e-6);
    assert.ok(w.wide >= most);
  }
  assert.equal(nextShadowWindow(w, { x: 225, z: 140 }, 114, true, LIMIT).redraw, true, 'but it is when something in it changed');
  // Zooming in below it: the window follows the view again, drawn once.
  w = nextShadowWindow(w, { x: 225, z: 140 }, 90, false, LIMIT);
  assert.ok(w.redraw && w.radius === 224 && w.wide === 224);
});

test('the filter\'s width follows the view, not the limit', () => {
  // wide / radius is what the stage widens the PCF radius by: the edge of a shadow is as wide
  // in metres as it was when the window grew with the view.
  let w = nextShadowWindow(null, { x: 225, z: 140 }, 280, false, LIMIT);
  assert.equal(w.wide, nextShadowWindow(null, { x: 225, z: 140 }, 280).radius);
  assert.equal(w.radius, 272);
  // It moves on in the same steps as before (the zoom tolerance), with no drawing.
  const before = w.wide;
  w = nextShadowWindow(w, { x: 225, z: 140 }, 300, false, LIMIT);
  assert.equal(w.wide, before, 'within the tolerance: unchanged');
  w = nextShadowWindow(w, { x: 225, z: 140 }, 340, false, LIMIT);
  assert.ok(w.wide === 816 && !w.redraw);
});

test('a pinch from 130 m to 350 m draws the shadow map once instead of five times (island_03)', () => {
  for (const device of ['laptop', 'phone']) {
    const k = RADIUS_PER_WIDTH[device];
    assert.equal(pinchRedraws(130, 350, k, null), 5, `${device}, no limit`);
    assert.equal(pinchRedraws(130, 350, k, LIMIT), 1, `${device}, with the limit`);
    assert.equal(pinchRedraws(350, 130, k, null), 5, `${device}, back in, no limit`);
    assert.ok(pinchRedraws(350, 130, k, LIMIT) <= 1, `${device}, back in, with the limit`); // 0 when the last step's tolerance still holds at 130 m
  }
});

// The opt-in layers shadowMap:screen and shadowTaps:screen (#116). Drawing buffer widths: the
// laptop 1600 CSS px at pixel ratio 2; a phone 844 CSS px at 2 (medium), 1.5 (low) and 1 (adapted).
test('pixels per shadow texel: 3 on the laptop, fewer on a phone', () => {
  assert.ok(Math.abs(pixelsPerTexel(3200, 4096) - 3) < 1e-9);
  assert.ok(Math.abs(pixelsPerTexel(1688, 4096) - 1.5825) < 1e-9, 'phone, medium');
  assert.ok(Math.abs(pixelsPerTexel(1266, 2048) - 2.37375) < 1e-9, 'phone, low');
});

test('shadowMap:screen: the laptop keeps its map, a phone gets the laptop\'s texels per pixel', () => {
  assert.equal(shadowMapSizeFor(4096, 3200), 4096);
  assert.equal(shadowMapSizeFor(4096, 5120), 4096, 'never above the shadows level\'s size');
  assert.equal(shadowMapSizeFor(4096, 1688), 2304, 'phone, medium');
  assert.equal(shadowMapSizeFor(2048, 1266), 1792, 'phone, low');
  assert.equal(shadowMapSizeFor(2048, 3200), 2048, 'shadows:low on a laptop');
  assert.equal(shadowMapSizeFor(4096, 600), 1024, 'never under 1024');
  assert.equal(shadowMapSizeFor(4096, 0), 4096, 'no layout yet: the fixed size');
  for (const width of [844, 1266, 1688, 2532, 3200]) {
    const size = shadowMapSizeFor(4096, width);
    assert.equal(size % 256, 0);
    if (size > 1024 && size < 4096) assert.ok(pixelsPerTexel(width, size) <= 3 && pixelsPerTexel(width, size) > 3 * (size - 256) / size);
  }
});

test('shadowTaps:screen: 17 taps on the laptop, 9 where a texel is under 2.5 pixels', () => {
  assert.equal(FEW_TAPS_BELOW, 2.5);
  assert.equal(shadowTapsFor(3200, 4096), 17);
  assert.equal(shadowTapsFor(1688, 4096), 9, 'phone, medium');
  assert.equal(shadowTapsFor(1266, 2048), 9, 'phone, low');
  assert.equal(shadowTapsFor(1688, 2304), 17, 'with shadowMap:screen the texels are the laptop\'s size on screen');
  assert.equal(shadowTapsFor(0, 4096), 17);
  // The 9 taps are as spread as the 17: a 3 x 3 at radius r and a ring at r / 2 have, per axis,
  // (6 + 6 / 4) / 17 r^2; a 3 x 3 at s r has 6 / 9 s^2 r^2.
  assert.ok(Math.abs(FEW_TAPS_SPREAD - Math.sqrt((7.5 / 17) / (6 / 9))) < 0.005);
});
