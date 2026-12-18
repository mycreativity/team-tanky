// The side colours and the units' paint (src/ui/sides.js, issues #111 and #174): realistic paint per vehicle kind with a
// subtle tint per side (west cool and dark, east warm and lighter), the sides also told apart by their logos
// (src/ui/logos.js: a decal on every unit) and on screen by the logo colour's mark (SIDE_COLOR); apart in lightness as
// well as hue for colour-blind players.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SIDES, SIDE_COLOR, CAMO_KINDS, KIND_PAINT, FITTINGS, BUILDING_PAINT, STENCIL, SELECT_COLOR, TARGET_COLOR, paintOf, sideOf } from '../src/ui/sides.js';
import { DEFAULT_LOGOS, logoColour } from '../src/ui/logos.js';

const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const rgb = (hex) => [16, 8, 0].map((k) => (parseInt(hex.slice(1), 16) >> k) & 255);
/** Relative luminance (WCAG) of an sRGB hex. */
const luminance = (hex) => { const [r, g, b] = rgb(hex).map((v) => lin(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
/** HSV hue (degrees) and saturation of an sRGB hex. */
const hsv = (hex) => {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b), d = mx - Math.min(r, g, b);
  const h = d === 0 ? 0 : mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: mx === 0 ? 0 : d / mx };
};
const apart = (a, b) => { const d = Math.abs(hsv(a).h - hsv(b).h); return Math.min(d, 360 - d); };
const HEX = /^#[0-9a-f]{6}$/;
// Machado 2009 colour-blindness matrices (linear RGB) and CIELAB, as tests/kit_tokens.test.js
const CVD = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
/** CIELAB of linear [r, g, b] (D65). */
function cielab(l) {
  const [r, g, b] = l.map((v) => Math.min(1, Math.max(0, v)));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const deltaE = (a, b, m) => { const s = (l) => (m ? m.map((row) => row[0] * l[0] + row[1] * l[1] + row[2] * l[2]) : l); const p = cielab(s(a)), q = cielab(s(b)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('sides: two sides, each with a team name, a mark, an accent, a logo and a three-tone camo scheme; SIDE_COLOR is the marks', () => {
  assert.equal(SIDES.length, 2);
  for (const s of SIDES) {
    for (const k of ['mark', 'accent']) assert.match(s[k], HEX, k);
    assert.equal(s.camo.length, 3);
    for (const c of s.camo) assert.match(c, HEX);
    assert.ok(!('team' in s) && !('place' in s), 'a side is not named by colour or place (#186)');
  }
  assert.deepEqual(SIDES.map((s) => s.logo.emblemId), ['anchor', 'peak'], 'west the anchor, east the mountain peak');
  assert.deepEqual(SIDE_COLOR, SIDES.map((s) => s.mark));
});

test('the side follows its logo: the mark is the logo colour\'s screen mark, the accent (pennant, flag) the logo colour', () => {
  for (const [side, s] of SIDES.entries()) {
    const c = logoColour(DEFAULT_LOGOS[side].colour);
    assert.equal(s.mark, c.mark);
    assert.equal(s.accent, c.hex);
  }
  const violet = sideOf(1, { emblem: 'owl', colour: 'violet' });
  assert.deepEqual([violet.mark, violet.accent, violet.logo.emblemId], [logoColour('violet').mark, logoColour('violet').hex, 'owl']);
  assert.deepEqual(violet.camo, SIDES[1].camo, 'the camo stays the side\'s');
});

test('default marks: west sky blue, east off-white, clearly apart in lightness, off the selection, target and refused colours', () => {
  const [west, east] = SIDES;
  for (const k of ['accent', 'mark']) {
    assert.ok(ratio(west[k], east[k]) >= 1.7, `${k}s ${ratio(west[k], east[k]).toFixed(2)} apart in luminance`);
    assert.ok(luminance(east[k]) > luminance(west[k]), `${k}: the off-white is the lighter`);
    const b = hsv(west[k]);
    assert.ok(b.h >= 190 && b.h <= 215 && b.s >= 0.5, `${k}: west is a sky blue (${west[k]})`);
    assert.ok(hsv(east[k]).s <= 0.12 && luminance(east[k]) >= 0.7, `${k}: east is an off-white (${east[k]})`);
    for (const c of [west[k], east[k]]) {
      for (const other of [SELECT_COLOR, TARGET_COLOR, '#e0503c']) {
        const dist = Math.hypot(...rgb(c).map((v, i) => v - rgb(other)[i]));
        assert.ok(dist >= 90, `${c} stays off ${other} (${dist.toFixed(0)})`);
      }
    }
  }
});

test('camo schemes (#174): realistic tones, west cool and dark (green, blue-grey), east warm and lighter (red-brown, sand), apart for colour-blind players', () => {
  for (const [side, s] of SIDES.entries()) {
    for (const c of s.camo) assert.ok(hsv(c).s <= 0.6, `side ${side} tone ${c}: muted paint, not a toy colour (saturation ${hsv(c).s.toFixed(2)})`);
    // three tones apart in lightness so the bands read
    const L = s.camo.map(luminance).sort((a, b) => a - b);
    assert.ok(L[1] / L[0] >= 1.3 && L[2] / L[1] >= 1.1, `side ${side} tones apart in lightness: ${s.camo}`);
  }
  const [w, e] = SIDES.map((s) => s.camo);
  // west: a green base (green leads), a blue-grey second tone (blue at least red), a near-black third
  const [wr, wg, wb] = rgb(w[0]);
  assert.ok(hsv(w[0]).h >= 80 && hsv(w[0]).h <= 140 && wg > wr && wg > wb, `west base ${w[0]} is a cool green`);
  assert.ok(rgb(w[1])[2] >= rgb(w[1])[0] && hsv(w[1]).s <= 0.25, `west second ${w[1]} is a blue-grey`);
  assert.ok(luminance(w[2]) < 0.03, `west third ${w[2]} is near-black`);
  // east: warm tones only (red leads), a red-brown khaki base, sand stripes much lighter, a dark red-brown
  for (const c of e) { const [r, g, b] = rgb(c); assert.ok(r > g && g > b && hsv(c).h >= 15 && hsv(c).h <= 45, `east tone ${c} is warm (hue ${hsv(c).h.toFixed(0)})`); }
  assert.ok(luminance(e[1]) > 2 * luminance(e[0]), 'east: the sand stripes are much lighter than the base');
  // the area-weighted look (paint_mask.py shares 45 / 35 / 20 %): east lighter than west in lightness as well as hue,
  // also for protanopia, deuteranopia and tritanopia (Machado 2009 simulation, CIELAB difference)
  const mix = (tones) => [0, 1, 2].map((c) => tones.reduce((sum, hex, k) => sum + [0.45, 0.35, 0.2][k] * lin(rgb(hex)[c] / 255), 0));
  const [mw, me] = [mix(w), mix(e)];
  assert.ok(cielab(me)[0] - cielab(mw)[0] >= 12, `east lighter than west: L* ${cielab(mw)[0].toFixed(1)} against ${cielab(me)[0].toFixed(1)}`);
  for (const [name, m] of [['full colour vision', null], ...Object.entries(CVD)]) {
    const d = deltaE(mw, me, m);
    assert.ok(d >= 15, `west against east camo with ${name}: ${d.toFixed(1)}`);
  }
});

test('paint per kind: the camo kinds wear the side scheme, the Mule olive with a steel bed and a yellow crane, the Hare bare steel, both tinted per side; buildings neutral', () => {
  assert.deepEqual(CAMO_KINDS, ['heavy', 'light', 'artillery', 'mortar', 'lynx', 'howitzer', 'breaker', 'airdefence', 'atgm', 'uav', 'jammer']); // the Bat (#264) // the Viper (#262); the Kestrel (#263); the Heron and the Rhino (#179, #180): tanks.py CAMO_KINDS tank_howitzer, tank_breaker; the Mantis (#246) and the Kestrel (#263) too
  for (const kind of CAMO_KINDS) for (const side of [0, 1]) {
    const p = paintOf(kind, side);
    assert.equal(p.camo, true);
    assert.deepEqual([p.paint, ...p.tones], SIDES[side].camo);
    assert.equal(p.fittings, FITTINGS, 'stowage is not team coloured');
  }
  for (const kind of ['salvage', 'buggy']) {
    assert.equal(KIND_PAINT[kind].length, 2, `${kind}: a paint per side`);
    for (const side of [0, 1]) {
      const p = paintOf(kind, side);
      assert.equal(p.camo, false);
      assert.deepEqual([p.paint, ...p.tones], KIND_PAINT[kind][side], `${kind}: side ${side}'s paint`);
    }
    // #174: the west's paint cooler (more blue against red), the east's warmer; the third tone (the crane, the number boards) the same
    const [w, e] = KIND_PAINT[kind];
    const warmth = (hex) => rgb(hex)[0] - rgb(hex)[2];
    assert.ok(warmth(e[0]) - warmth(w[0]) >= 20, `${kind}: east's paint ${e[0]} warmer than west's ${w[0]}`);
    assert.ok(luminance(e[0]) > luminance(w[0]), `${kind}: east's paint the lighter`);
    assert.equal(w[2], e[2], `${kind}: the third tone the same for both sides`);
  }
  const [olive, steel, crane] = KIND_PAINT.salvage[0];
  assert.ok(hsv(olive).h >= 60 && hsv(olive).h <= 110, 'the west Mule is a green olive');
  assert.ok(hsv(KIND_PAINT.salvage[1][0]).h >= 35 && hsv(KIND_PAINT.salvage[1][0]).h <= 60, 'the east Mule a brown olive');
  for (const side of [0, 1]) assert.ok(hsv(KIND_PAINT.salvage[side][1]).s <= 0.1, 'its load bed steel grey');
  assert.ok(hsv(crane).h >= 35 && hsv(crane).h <= 50 && hsv(crane).s >= 0.5 && hsv(crane).s < 0.8, 'its crane a weathered yellow');
  for (const side of [0, 1]) {
    const hare = KIND_PAINT.buggy[side];
    assert.ok(hare.slice(0, 2).every((c) => hsv(c).s <= 0.2 && luminance(c) >= 0.25), `the Hare is bare galvanised steel (side ${side})`);
    assert.ok(ratio(hare[2], STENCIL) >= 7, 'its number boards are dark under the off-white stencil');
  }
  for (const side of [0, 1]) assert.equal(paintOf(null, side).paint, BUILDING_PAINT);
  assert.ok(hsv(BUILDING_PAINT).s <= 0.2, 'the buildings a neutral olive concrete');
  // the fittings are a canvas khaki, the numbers an off-white stencil (not a team colour)
  assert.ok(hsv(FITTINGS).h >= 35 && hsv(FITTINGS).h <= 60, 'canvas khaki');
  assert.ok(hsv(STENCIL).s <= 0.1 && luminance(STENCIL) >= 0.7, 'off-white stencil');
  for (const s of SIDES) assert.notEqual(STENCIL, s.accent);
});

test('style.css --you and --enemy mirror SIDE_COLOR', async () => {
  const css = (await import('node:fs')).readFileSync(new URL('../style.css', import.meta.url), 'utf8');
  assert.equal(css.match(/--you:\s*(#[0-9a-f]{6})/i)[1].toLowerCase(), SIDE_COLOR[0]);
  assert.equal(css.match(/--enemy:\s*(#[0-9a-f]{6})/i)[1].toLowerCase(), SIDE_COLOR[1]);
});
