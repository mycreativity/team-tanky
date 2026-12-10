// The side colours (src/ui/sides.js): one table for the paint, the fittings and the marks
// (SIDE_COLOR), and the two sides apart in lightness as well as hue, for colour-blind players.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIDES, SIDE_COLOR } from '../src/ui/sides.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** Relative luminance (WCAG) of an sRGB hex. */
const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * lin((n >> 16) / 255) + 0.7152 * lin(((n >> 8) & 255) / 255) + 0.0722 * lin((n & 255) / 255);
};
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

test('sides: two sides, each with a paint, a fittings and a mark colour as #rrggbb; SIDE_COLOR is the marks', () => {
  assert.equal(SIDES.length, 2);
  for (const s of SIDES) for (const k of ['paint', 'fittings', 'mark', 'accent']) assert.match(s[k], /^#[0-9a-f]{6}$/i, k);
  assert.deepEqual(SIDE_COLOR, SIDES.map((s) => s.mark));
});

test('sides: the paints and the marks differ in lightness (luminance ratio at least 1.6), side 0 is the green-blue one', () => {
  assert.ok(ratio(SIDES[0].paint, SIDES[1].paint) >= 1.6, `paints ${ratio(SIDES[0].paint, SIDES[1].paint).toFixed(2)}`);
  assert.ok(ratio(SIDES[0].mark, SIDES[1].mark) >= 1.6, `marks ${ratio(SIDES[0].mark, SIDES[1].mark).toFixed(2)}`);
  const rgb = (hex) => [0, 8, 16].map((k) => (parseInt(hex.slice(1), 16) >> (16 - k)) & 255);
  for (const k of ['paint', 'mark']) {
    const [r0, , b0] = rgb(SIDES[0][k]), [r1, , b1] = rgb(SIDES[1][k]);
    assert.ok(b0 > r0 && r1 > b1, `${k}: side 0 leans blue, side 1 red`);
  }
  // the accents (tank bands and plates) differ in lightness too, and are brighter than the paint
  assert.ok(ratio(SIDES[0].accent, SIDES[1].accent) >= 1.5, `accents ${ratio(SIDES[0].accent, SIDES[1].accent).toFixed(2)}`);
  for (const s of SIDES) assert.ok(ratio(s.accent, s.paint) >= 3, `${s.accent} against ${s.paint}`);
  // hue (degrees): the accents differ by at least 60 between the sides, and side 1's cream stands
  // off its rust paint by at least 30 (side 0's blue stands off its teal by lightness alone)
  const hue = (hex) => {
    const [r, g, b] = [16, 8, 0].map((k) => ((parseInt(hex.slice(1), 16) >> k) & 255) / 255);
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return h * 60;
  };
  const apart = (a, b) => Math.min(Math.abs(hue(a) - hue(b)), 360 - Math.abs(hue(a) - hue(b)));
  assert.ok(apart(SIDES[0].accent, SIDES[1].accent) >= 60, 'accent hues');
  assert.ok(apart(SIDES[1].accent, SIDES[1].paint) >= 30, `side 1 accent hue ${apart(SIDES[1].accent, SIDES[1].paint).toFixed(0)} from its paint`);
  // the marks are lighter than their paints (thin rings on grass)
  for (const s of SIDES) assert.ok(luminance(s.mark) > luminance(s.paint), `${s.mark} lighter than ${s.paint}`);
});

test('sides: camo tones stay in the side hue family and keep the sides apart in average lightness', () => {
  const hueOf = (hex) => {
    const [r, g, b] = [16, 8, 0].map((k) => ((parseInt(hex.slice(1), 16) >> k) & 255) / 255);
    const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
    return (d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  };
  const apart = (a, b) => Math.min(Math.abs(hueOf(a) - hueOf(b)), 360 - Math.abs(hueOf(a) - hueOf(b)));
  for (const s of SIDES) {
    assert.equal(s.camo.length, 2);
    for (const c of s.camo) {
      assert.match(c, /^#[0-9a-f]{6}$/i);
      assert.ok(apart(c, s.paint) <= 25, `${c} hue ${apart(c, s.paint).toFixed(0)} from ${s.paint}`);
    }
  }
  // area-weighted average luminance (paint 50 %, camo[0] 30 %, camo[1] 20 %)
  const avg = (s) => 0.5 * luminance(s.paint) + 0.3 * luminance(s.camo[0]) + 0.2 * luminance(s.camo[1]);
  const r = (avg(SIDES[1]) + 0.05) / (avg(SIDES[0]) + 0.05);
  assert.ok(r >= 1.6, `camo-averaged luminance ratio ${r.toFixed(2)}, side 0 darker`);
});

test('style.css --you and --enemy mirror SIDE_COLOR', async () => {
  const css = (await import('node:fs')).readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.equal(css.match(/--you:\s*(#[0-9a-f]{6})/i)[1].toLowerCase(), SIDE_COLOR[0]);
  assert.equal(css.match(/--enemy:\s*(#[0-9a-f]{6})/i)[1].toLowerCase(), SIDE_COLOR[1]);
});
