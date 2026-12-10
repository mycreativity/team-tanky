// Small screens and scrolling (owner, 10 December 2026: "past niet altijd: scrollt het, of vult het uit?").
// The rule, drawn on three sheets: a sheet fills the screen height against an edge; its head (title, tabs, close)
// stays put; the body scrolls, with a fade and a thin bar to show there is more. Grids reflow by width.
import { LIB } from './components.mjs';
import { HTP, htpArt } from './screens.mjs';
import { settingsSheet, debugSheet } from './sheets.mjs';
import { icon, dockProps, hudSurface } from './skin.mjs';

const RULE = [
  'Sheets fill the screen height against an edge (Settings and Debug: their side; How to play: the whole screen). Nothing floats with a gap below it.',
  'The head stays put: title, tabs, close. Only the body scrolls, vertically, one finger.',
  'More below: the body fades out over its last 28 px, and a 3 px bar on its right edge shows the place while it scrolls (it fades after a second).',
  'Grids reflow by width: How to play 4 columns from 800 px, 3 from 600 px, 2 below; Tanks 5, 3, 2. Rows stay 44 px high (touch).',
  'Settings and Debug are split into tabs first (page Settings and debug); scrolling is the fallback inside a tab.',
  'Phones are measured landscape: 844 × 390 (most), 667 × 375 (iPhone SE), 640 × 320 (small Android).',
];

export function smallScreensPage(doc, dir) {
  const c = dir.color, lib = LIB[dir.id];
  const T = (role, t, o) => doc.text(dir, role, t, o);
  const img = (f) => doc.asset(`img/${f}`);
  const board = doc.frame({ name: `${dir.name} · Small screens`, x: 0, y: 0, width: 1700, height: 1000, props: { fill: c.ground } });
  T('label', `Direction ${dir.id.toUpperCase()} · Small screens and scrolling`, { parent: board, x: 48, y: 24, color: c.accent });
  RULE.forEach((r, i) => T('text', `${i + 1}. ${r}`, { parent: board, x: 48, y: 50 + i * 20, width: 1600, size: 13, color: c['text-dim'] }));

  const screen = (title, w, h, x, y, bg, dim) => {
    T('label', title, { parent: board, x, y: y - 22, color: c['text-dim'] });
    const s = doc.frame({ parent: board, name: `${dir.id.toUpperCase()} / ${title}`, x, y, width: w, height: h, props: { fill: '#000000', clip: true } });
    doc.image(img(bg), { parent: s, x: 0, y: 0, width: w, height: h, name: 'Background (layer)' });
    if (dim) doc.rect({ parent: s, x: 0, y: 0, width: w, height: h, props: { fill: `#000000${Math.round(dim * 255).toString(16)}` } });
    doc.exportNode(`${dir.id.toUpperCase()} / ${title}`, `${dir.id}-small-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, 2);
    return s;
  };
  // the scroll cue: a fade over the body's last 28 px and a thin bar on its right edge
  const scrollCue = (body, w, h, contentH, offset = 0) => {
    doc.rect({ parent: body, name: 'Fade', x: 0, y: h - 28, width: w, height: 28, props: { fills: [{ type: 'linearGradient', stops: ['#1c1f2200', '#1c1f22'], from: [0.5, 0], to: [0.5, 1] }] } });
    const barH = Math.max(24, h * h / contentH);
    doc.rect({ parent: body, name: 'Scroll bar', x: w - 5, y: 4 + (h - 8 - barH) * offset, width: 3, height: barH, props: { fill: '#f1ece280', cornerRadius: 1.5 } });
  };
  const chips = (parent, x, y, levels, on, h = 28) => {
    const row = doc.frame({ parent, name: 'Choices', x, y, height: h, props: { fill: 'none', layout: 'horizontal', gap: 3, sizingH: 'hug' } });
    for (const lv of levels) {
      const act = lv === on;
      const chip = doc.frame({ parent: row, name: lv, height: h, props: { fill: act ? c.accent : '#ffffff0f', stroke: act ? 'none' : '#000000', strokeWeight: 1, cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', padding: [0, 9, 0, 9], crossAlign: 'center', sizingH: 'hug', sizingV: 'fixed' } });
      T('label', lv, { parent: chip, size: 10, color: act ? c['on-accent'] : c.text });
    }
    return row;
  };
  const sheetHead = (parent, w, title) => {
    T('display', title, { parent, x: 18, y: 10, size: 26 });
    icon(doc, dir, 'close', parent, w - 34, 14, { size: 18, color: c.text });
    doc.rect({ parent, x: 0, y: 51, width: w, height: 1, props: { fill: '#000000b3' } });
  };

  // ---- 1 Settings at 667 × 375 on its longest tab: the body scrolls under the fixed head and tabs
  settingsSheet(doc, dir, screen('Settings · Game tab at 667 × 375: with tabs it fits', 667, 375, 48, 190, 'bg-base.jpg', 0.55), 667, 375, 'Game');

  // ---- 2 How to play at 667 × 375: three columns, the cards scroll under a fixed head
  {
    const W = 667, H = 375, s = screen('How to play · 667 × 375, three columns, scrolls', W, H, 48 + 844 + 40, 190, 'bg-base.jpg', 0.72);
    T('display', 'How to play', { parent: s, x: 16, y: 10, size: 26 });
    const tabs = doc.frame({ parent: s, name: 'Tabs', x: W - 36 - 12 - 164, y: 12, width: 164, height: 30, props: { fill: '#00000066', stroke: '#000000', strokeWeight: 1, cornerRadius: 4, cornerStyle: 'chamfer', layout: 'horizontal', padding: 3, gap: 3 } });
    for (const [name, on] of [['Controls', true], ['Tanks', false]]) {
      const t = doc.frame({ parent: tabs, name: `Tab/${name}`, width: 77, height: 24, props: { fill: on ? c.accent : 'none', cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', mainAlign: 'center', crossAlign: 'center', sizingH: 'fixed', sizingV: 'fixed' } });
      T('label', name, { parent: t, size: 10, color: on ? c['on-accent'] : c.text });
    }
    const close = doc.frame({ parent: s, name: 'Close', x: W - 36, y: 0, width: 36, height: 36, props: dockProps(dir, 'tr', { width: 36, sizingH: 'fixed' }) });
    hudSurface(doc, dir, close);
    icon(doc, dir, 'close', close, 9, 9, { size: 18, color: c.text });
    T('text', 'Destroy the enemy. Every hit counts, on tanks and on buildings. Wipe them out to win at once; otherwise, after 15 minutes, the side that did the most damage wins.', { parent: s, x: 16, y: 46, width: W - 32, size: 11, color: c['text-dim'] });
    const top = 84, M = 16, G = 8, cols = 3;
    const body = doc.frame({ parent: s, name: 'Body (scrolls)', x: 0, y: top, width: W, height: H - top, props: { fill: 'none', clip: true } });
    const cw = (W - 2 * M - (cols - 1) * G) / cols, ch = 140;
    HTP.forEach(([title, text, art], i) => {
      const f = doc.frame({ parent: body, name: 'Card', x: M + (i % cols) * (cw + G), y: Math.floor(i / cols) * (ch + G), width: cw, height: ch, props: { fills: [{ type: 'linearGradient', stops: ['#2b2f34', '#1e2124'], from: [0.5, 0], to: [0.5, 1] }], stroke: '#000000', strokeWeight: 1, cornerRadius: 6, cornerStyle: 'chamfer', clip: true } });
      const a = doc.frame({ parent: f, name: 'Art', x: 0, y: 0, width: cw, height: 46, props: { fill: '#00000040', clip: true } });
      const k = 46 / 68; const inner = doc.frame({ parent: a, name: 'Drawing', x: (cw - 120 * k) / 2, y: 0, width: 120 * k, height: 46, props: { fill: 'none' } });
      htpArt(doc, dir, inner, art, k);
      T('label', title, { parent: f, x: 10, y: 54, size: 11, color: c.accent });
      T('text', text, { parent: f, x: 10, y: 70, width: cw - 20, size: 11, color: c.text, props: { lineHeight: '125%' } });
    });
    const contentH = Math.ceil(HTP.length / cols) * (ch + G);
    doc.rect({ parent: body, name: 'Fade', x: 0, y: H - top - 28, width: W, height: 28, props: { fills: [{ type: 'linearGradient', stops: ['#0d0e0f00', '#0d0e0fd9'], from: [0.5, 0], to: [0.5, 1] }] } });
    const bh = Math.max(24, (H - top) * (H - top) / contentH);
    doc.rect({ parent: body, name: 'Scroll bar', x: W - 6, y: 4, width: 3, height: bh, props: { fill: '#f1ece280', cornerRadius: 1.5 } });
  }

  // ---- 3 Debug at 640 × 320 on Quality: the rows scroll under the fixed head and tabs
  debugSheet(doc, dir, screen('Debug · Quality tab at 640 × 320, the rows scroll', 640, 320, 48, 190 + 390 + 70, 'bg-fight.jpg', 0), 640, 320, 'Quality');

}
