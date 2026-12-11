// The side colours and the units' paint (src/ui/sides.js, issue #111): realistic paint per vehicle kind, the sides
// told apart by their logos (src/ui/logos.js: a decal on every unit) and on screen by the logo colour's mark
// (SIDE_COLOR); the defaults apart in lightness as well as hue for colour-blind players.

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

test('sides: two sides, each with a team name, a mark, an accent, a logo and a three-tone camo scheme; SIDE_COLOR is the marks', () => {
  assert.equal(SIDES.length, 2);
  for (const s of SIDES) {
    for (const k of ['mark', 'accent']) assert.match(s[k], HEX, k);
    assert.equal(s.camo.length, 3);
    for (const c of s.camo) assert.match(c, HEX);
    assert.ok(typeof s.team === 'string' && s.team && typeof s.place === 'string' && s.place);
  }
  assert.deepEqual(SIDES.map((s) => s.logo.emblemId), ['anchor', 'peak'], 'west the anchor, east the mountain peak');
  assert.deepEqual(SIDE_COLOR, SIDES.map((s) => s.mark));
  assert.deepEqual(SIDES.map((s) => s.team), ['Blue', 'White']);
});

test('the side follows its logo: the mark is the logo colour\'s screen mark, the accent (pennant, flag) the logo colour, the team name the colour\'s', () => {
  for (const [side, s] of SIDES.entries()) {
    const c = logoColour(DEFAULT_LOGOS[side].colour);
    assert.equal(s.mark, c.mark);
    assert.equal(s.accent, c.hex);
    assert.equal(s.team, c.name);
  }
  const violet = sideOf(1, { emblem: 'owl', colour: 'violet' });
  assert.deepEqual([violet.team, violet.mark, violet.accent, violet.logo.emblemId, violet.place], ['Violet', logoColour('violet').mark, logoColour('violet').hex, 'owl', 'east massif']);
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

test('camo schemes: every tone a "green tank" tone family, the base an olive green, the schemes apart from each other', () => {
  for (const [side, s] of SIDES.entries()) {
    const base = hsv(s.camo[0]);
    assert.ok(base.h >= 60 && base.h <= 95 && base.s >= 0.3, `side ${side} base ${s.camo[0]} is an olive green (hue ${base.h.toFixed(0)})`);
    const [r, g, b] = rgb(s.camo[0]);
    assert.ok(g >= r && g > b, `side ${side} base: green leads`);
    for (const c of s.camo) {
      const { h } = hsv(c);
      assert.ok(h >= 25 && h <= 110, `side ${side} tone ${c}: an earth or green hue (${h.toFixed(0)}), never blue or red`);
    }
    // three tones apart in lightness so the bands read
    const L = s.camo.map(luminance).sort((a, b) => a - b);
    assert.ok(L[1] / L[0] >= 1.3 && L[2] / L[1] >= 1.1, `side ${side} tones apart in lightness: ${s.camo}`);
  }
  // west: base, earth brown, near-black green; east: base, sand, darker olive
  const [w, e] = SIDES.map((s) => s.camo);
  assert.ok(hsv(w[1]).h < hsv(w[0]).h - 15 && luminance(w[2]) < luminance(w[1]), 'west: a brown second tone and the darkest third');
  assert.ok(luminance(e[1]) > 2 * luminance(e[0]), 'east: the sand stripes are much lighter than the base');
});

test('paint per kind: the camo kinds wear the side scheme, the Mule olive with a steel bed and a yellow crane, the Hare bare steel, buildings neutral', () => {
  assert.deepEqual(CAMO_KINDS, ['heavy', 'light', 'artillery']);
  for (const kind of CAMO_KINDS) for (const side of [0, 1]) {
    const p = paintOf(kind, side);
    assert.equal(p.camo, true);
    assert.deepEqual([p.paint, ...p.tones], SIDES[side].camo);
    assert.equal(p.accent, SIDES[side].accent);
    assert.equal(p.fittings, FITTINGS, 'stowage is not team coloured');
  }
  for (const kind of ['salvage', 'buggy']) {
    const [a, b] = [paintOf(kind, 0), paintOf(kind, 1)];
    assert.equal(a.camo, false);
    assert.deepEqual([a.paint, ...a.tones], KIND_PAINT[kind], `${kind}: the same paint for both sides`);
    assert.deepEqual([b.paint, ...b.tones], KIND_PAINT[kind]);
    assert.notEqual(a.accent, b.accent, `${kind}: only the logo colour (the pennant, the flag) differs`);
  }
  const [olive, steel, crane] = KIND_PAINT.salvage;
  assert.ok(hsv(olive).h >= 60 && hsv(olive).h <= 95, 'the Mule is olive');
  assert.ok(hsv(steel).s <= 0.1, 'its load bed steel grey');
  assert.ok(hsv(crane).h >= 35 && hsv(crane).h <= 50 && hsv(crane).s >= 0.7, 'its crane yellow');
  assert.ok(KIND_PAINT.buggy.slice(0, 2).every((c) => hsv(c).s <= 0.1 && luminance(c) >= 0.25), 'the Hare is bare galvanised steel');
  assert.ok(ratio(KIND_PAINT.buggy[2], STENCIL) >= 7, 'its number boards are dark under the off-white stencil');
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
