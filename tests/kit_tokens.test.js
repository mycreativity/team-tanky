// The interface kit's token block (polish task 11; style.css :root, wiki Art-Brand): one place for every colour,
// radius and font; each text readable on its ground (WCAG 2 contrast, with the glass laid over the island's
// lightest ground); the two sides apart for red-green and blue-yellow colour blindness (Machado 2009 simulation,
// CIELAB difference); and the WebGL marks' colours mirrored in the block.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { SIDE_COLOR, SELECT_COLOR, TARGET_COLOR } from '../src/ui/sides.js';
import { ICON_NAMES, icon } from '../src/ui/icons.js';
import { ICON_NAMES as ROOM_ICONS } from '../src/admin/kit.js';

const css = fs.readFileSync(new URL('../style.css', import.meta.url), 'utf8');
const rootAt = css.indexOf(':root {');
const rootEnd = css.indexOf('\n}', rootAt);
const block = css.slice(rootAt, rootEnd);
const rest = (css.slice(0, rootAt) + css.slice(rootEnd)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/@font-face\s*\{[^}]*\}/g, '');

/** The token's value in the block, `var()` references resolved. */
function token(name) {
  const m = block.match(new RegExp(`${name}:\\s*([^;]+);`));
  assert.ok(m, `token ${name}`);
  return m[1].trim().replace(/var\((--[a-z0-9-]+)\)/g, (_, n) => token(n));
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** [r, g, b, a] of a hex or rgba() token. */
function colour(name) {
  const v = token(name);
  if (v.startsWith('#')) return [...hex(v), 1];
  const m = v.match(/rgba?\(([^)]+)\)/);
  assert.ok(m, `${name}: ${v}`);
  const p = m[1].split(',').map(Number);
  return [p[0], p[1], p[2], p[3] ?? 1];
}
const over = (top, under, alpha = top[3] ?? 1) => [0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha));
const lin = (c) => { const s = c / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const contrast = (a, b) => { const la = luminance(a), lb = luminance(b); return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05); };

const LIGHT = hex('#9c937b'), DARK = hex('#181b16'); // the island's lightest and darkest ground (wiki Art-Brand "Colour")

test('no literal colour, radius or font outside the token block of style.css', () => {
  assert.equal(css.match(/:root\s*\{/g).length, 1, 'one token block');
  const bodies = (rest.match(/\{[^{}]*\}/g) ?? []).join('\n'); // the declarations only: an id selector is no colour
  assert.deepEqual(bodies.match(/#[0-9a-f]{3,8}\b/gi) ?? [], [], 'a hex colour');
  assert.deepEqual(rest.match(/\b(rgb|hsl)a?\(\s*\d[^)]*\)/g) ?? [], [], 'an rgb() or hsl() with literal channels');
  for (const m of rest.matchAll(/border(?:-[a-z]+){0,2}-radius:\s*([^;}]+)/g)) {
    assert.match(m[1].replace(/var\(--radius-[a-z-]+\)/g, '').trim(), /^[0\s]*$/, `a literal radius: ${m[0]}`);
  }
  for (const m of rest.matchAll(/font-family:\s*([^;}]+)/g)) assert.match(m[1], /^(var\(--font-[a-z]+\)|inherit)$/, `a literal font: ${m[0]}`);
  for (const m of rest.matchAll(/[;{\s]font:\s*([^;}]+)/g)) assert.match(m[1], /var\(--font-[a-z]+\)|^inherit$/, `a font shorthand without a font token: ${m[0]}`);
  // a named colour as a value (white, black, red, …) would slip past the patterns above
  assert.deepEqual(rest.match(/(color|background|stroke|fill|border(-[a-z]+)?):\s*(white|black|red|green|blue|yellow|orange|gray|grey)\b/g) ?? [], []);
});

test('the block carries the brand\'s tokens with the brand\'s values (wiki Art-Brand)', () => {
  // brand B "Forged" (issue #105): gunmetal, bone text, hazard yellow, cut corners
  const brand = { '--glass-solid': '#101112', '--on-glass': '#f1ece2', '--accent': '#f5c400', '--accent-on-light': '#6b5500', '--alert': '#f05a44',
    '--team-blue': '#8aa4bd', '--team-brood': '#ff7a3d', '--team-strays': '#bf7cff',
    '--radius-panel': '10px', '--radius-bubble': '10px', '--radius-tile': '6px', '--radius-pill': '6px', '--enter': '200ms ease-out', '--glow-settle': '400ms ease-out', '--tap': '44px' };
  for (const [name, value] of Object.entries(brand)) assert.equal(token(name), value, name);
  assert.deepEqual(colour('--glass'), [28, 31, 34, 0.75]); // #136: #1C1F22 at 75 %
  assert.equal(token('--panel-border'), '#50575e');
  assert.match(css, /\*, \*::before, \*::after \{ corner-shape: bevel; \}/, 'corners are cut');
  for (const [name, family] of [['--font-display', 'Big Shoulders Display'], ['--font-hand', 'Big Shoulders Display'], ['--font-body', 'Chivo'], ['--font-mono', 'Chivo Mono']]) {
    assert.ok(token(name).startsWith(`"${family}"`), name);
    assert.match(css, new RegExp(`@font-face \\{ font-family: "${family}"; src: url\\("\\./assets/fonts/[A-Za-z-]+\\.woff2"\\) format\\("woff2"\\);[^}]*font-display: swap;`), `${family} is self-hosted with font-display: swap`);
  }
  for (const m of css.matchAll(/url\("\.\/(assets\/[^"]+)"\)/g)) assert.ok(fs.existsSync(new URL(`../${m[1]}`, import.meta.url)), `${m[1]} exists`);
});

test('the marks drawn in WebGL are mirrored in the block', () => {
  assert.equal(token('--you'), SIDE_COLOR[0]);
  assert.equal(token('--enemy'), SIDE_COLOR[1]);
  assert.equal(token('--select'), SELECT_COLOR);
  assert.equal(token('--target'), TARGET_COLOR);
  const view = fs.readFileSync(new URL('../src/render/placement_view.js', import.meta.url), 'utf8');
  const [, pale] = view.match(/pale: '(#[0-9a-f]{6})'/), [, rust] = view.match(/rust: '(#[0-9a-f]{6})'/);
  assert.equal(token('--place-pale'), pale);
  assert.equal(token('--place-rust'), rust);
});

test('text contrast is at least 4.5:1 on its own ground, over the lightest and the darkest of the island', () => {
  const glass = colour('--glass'), solid = colour('--glass-solid').slice(0, 3), on = colour('--on-glass').slice(0, 3), dim = colour('--on-glass-dim');
  for (const [groundName, ground] of [['light', LIGHT], ['dark', DARK]]) {
    const panel = over(glass, ground); // a panel, a bubble, the HUD, a control
    const check = (name, fg, bg, least = 4.5) => {
      const c = contrast(fg, bg);
      assert.ok(c >= least, `${name} on the ${groundName} ground: ${c.toFixed(2)} < ${least}`);
    };
    check('text on glass', on, panel);
    check('second-rank text on glass', over(dim, panel), panel);
    check('lime on glass (notes, the money rate, icons)', colour('--accent'), panel);
    // #136: panels are 75 % glass, so on the island's very lightest ground the alert red (large display type) gets 3:1 (WCAG large text)
    check('alert on glass (the lost title, the last minute, notes)', colour('--alert'), panel, groundName === 'light' ? 3 : 4.5);
    check('the primary button\'s words', solid, colour('--accent'));
    check('the pressed primary button\'s words', solid, colour('--accent-press'));
    check('a chosen pill\'s words', solid, on);
    check('a sticker\'s words', solid, colour('--paper'));
    const tile = over([...on, 0.1], panel), tileOff = over([...on, 0.04], panel); // a buy tile, a secondary pill; dimmed
    check('a tile\'s words', on, tile);
    check('a dimmed tile\'s words (short of money, locked)', over(dim, tileOff), tileOff);
    check('a tile\'s small label', over(dim, tile), tile);
    const off = over([...on, 0.14], panel); // the disabled primary button
    check('a disabled primary button\'s words', over(dim, off), off, groundName === 'light' ? 3 : 4.5); // disabled: exempt in WCAG; #136 glass is translucent
    const quiet = over([...solid, 0.78], ground); // a control that cannot be used now, the developer readouts
    check('a greyed control\'s words', over(dim, quiet), quiet);
    check('a developer readout', on, quiet);
    // a disabled secondary pill (opacity 0.55 on a card): its words against its own fill
    const half = (c) => over([...c, 0.55], panel);
    check('a disabled pill\'s words', half(on), half(tile), groundName === 'light' ? 3 : 4.5);
    // what is not text needs 3:1 (WCAG 1.4.11): the side pips and meters, the health bar's amber, the edge of a pill
    for (const name of ['--you', '--enemy', '--warn', '--select', '--target']) check(`${name} as a mark on glass`, colour(name), panel, 3);
    check('a secondary pill\'s edge', over([...on, 0.4], tile), panel, 3);
  }
  assert.equal(token('--outline'), 'inset 0 0 0 1.5px rgba(241, 236, 226, 0.4)');
});

// Machado, Oliveira and Fernandes (2009), severity 1.0, on linear RGB.
const CVD = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function lab(rgbLinear) {
  const [r, g, b] = rgbLinear.map((v) => Math.min(1, Math.max(0, v)));
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, y = 0.2126 * r + 0.7152 * g + 0.0722 * b, z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}
const seen = (c, m) => { const l = c.slice(0, 3).map(lin); return m ? m.map((row) => row[0] * l[0] + row[1] * l[1] + row[2] * l[2]) : l; };
const deltaE = (a, b, m) => { const p = lab(seen(a, m)), q = lab(seen(b, m)); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('the two side colours stay apart for colour-blind players, and clear of the show\'s lime, the alert and the selection yellow', () => {
  const you = colour('--you'), enemy = colour('--enemy');
  for (const [name, m] of [['full colour vision', null], ...Object.entries(CVD)]) {
    const d = deltaE(you, enemy, m);
    assert.ok(d >= 40, `--you against --enemy with ${name}: ${d.toFixed(1)}`);
    for (const other of ['--accent', '--select']) {
      for (const [sideName, side] of [['--you', you], ['--enemy', enemy]]) {
        const e = deltaE(side, colour(other), m);
        assert.ok(e >= 25, `${sideName} against ${other} with ${name}: ${e.toFixed(1)}`);
      }
    }
  }
  // never by colour alone: the two also differ in lightness (and your side is always on the left)
  assert.ok(Math.abs(lab(seen(you))[0] - lab(seen(enemy))[0]) >= 15, 'lightness apart');
});

test('every icon is inline SVG, one filled shape drawn in currentColor (brand B: no outlines)', () => {
  for (const name of ['menu', 'close', 'fullscreen', 'sound', 'clock', 'tankLight', 'tankHeavy', 'plateau', 'alert', 'money', 'repair', 'auto', 'deploy', 'fold', 'target', 'upgrade', 'rack']) assert.ok(ICON_NAMES.includes(name), name);
  for (const name of ICON_NAMES) {
    const svg = icon(name, 20);
    assert.match(svg, /^<svg class="icon icon-[A-Za-z]+" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><path( fill-rule="evenodd")? d="M[-0-9. MLCZ]+"\/><\/svg>$/, name);
    assert.ok(!/stroke/.test(svg) && !/#[0-9a-f]{3,6}/i.test(svg), `${name}: no outline, no colour of its own`);
  }
  assert.equal(icon('nothing'), '');
});

test('icons.js holds exactly what its source holds: an icon put in by hand is gone the next time the script writes the file (#400, #408)', async () => {
  const { ICONS_SOLID, EVENODD } = await import('../art/brand-v2/lib/icons_solid.mjs');
  assert.deepEqual(ICON_NAMES, Object.keys(ICONS_SOLID));
  const drawn = fs.readFileSync(new URL('../art/brand-v2/solid_icons.py', import.meta.url), 'utf8');
  for (const [name, d] of Object.entries(ICONS_SOLID)) {
    assert.ok(icon(name).includes(` d="${d}"`), `${name}: another shape (cd art/brand-v2 && python3 solid_icons.py && node make_game_icons.mjs)`);
    assert.equal(icon(name).includes('evenodd'), EVENODD.has(name), name);
    assert.ok(drawn.includes(`\n  '${name}': `), `${name}: not in solid_icons.py`);
  }
});

test('the kit\'s stages repeat the short-screen rules, so a stage shows what a phone shows', () => {
  const blocks = [...css.matchAll(/@media \(max-height: 430px\)(?: and \(min-width: 700px\))? \{\n([\s\S]*?)\n\}\n/g)];
  assert.equal(blocks.length, 2); // the start screen's block went with #283; How to play's went with issue #107 (container queries)
  for (const [, body] of blocks) {
    for (const line of body.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map((l) => l.trim()).filter(Boolean)) {
      assert.ok(css.includes(`#kit .kit-stage ${line}\n`), line);
    }
  }
});

test('every icon the code asks for by name is in the set (icons.js is written by art/brand-v2/make_game_icons.mjs; the control room has its own in src/admin/kit.js)', () => {
  const files = fs.readdirSync(new URL('../src/', import.meta.url), { recursive: true }).filter((f) => f.endsWith('.js') && !f.endsWith('icons.js'));
  const missing = [];
  let asked = 0;
  for (const f of files) for (const m of fs.readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').matchAll(/(?<![\w.])icon\('(\w+)'/g)) { asked++; if (!(f.startsWith('admin/') ? ROOM_ICONS : ICON_NAMES).includes(m[1])) missing.push(`${f}: ${m[1]}`); }
  assert.ok(asked >= 10, `${asked} found`);
  assert.deepEqual(missing, []);
});
