// Small screens and scrolling (owner, 10 December 2026: "past niet altijd: scrollt het, of vult het uit?").
// The rule, drawn on three sheets: a sheet fills the screen height against an edge; its head (title, tabs, close)
// stays put; the body scrolls, with a fade and a thin bar to show there is more. Grids reflow by width.
import { LIB } from './components.mjs';
import { HTP, htpArt, DEBUG_LAYERS } from './screens.mjs';
import { icon, dockProps, hudSurface } from './skin.mjs';

const RULE = [
  'Sheets fill the screen height against an edge (Settings and Debug: their side; How to play: the whole screen). Nothing floats with a gap below it.',
  'The head stays put: title, tabs, close. Only the body scrolls, vertically, one finger.',
  'More below: the body fades out over its last 28 px, and a 3 px bar on its right edge shows the place while it scrolls (it fades after a second).',
  'Grids reflow by width: How to play 4 columns from 800 px, 3 from 600 px, 2 below; Tanks 5, 3, 2. Rows stay 44 px high (touch).',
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

  // ---- 1 Settings at 844 × 390: every row the game has, docked right, the body scrolls
  {
    const W = 844, H = 390, s = screen('Settings · 844 × 390, the body scrolls', W, H, 48, 190, 'bg-base.jpg', 0.55);
    const SW = 380;
    const sh = doc.frame({ parent: s, name: 'Settings sheet', x: W - SW, y: 0, width: SW, height: H, props: { fills: [{ type: 'linearGradient', stops: ['#2b2f34', '#1c1f22'], from: [0.5, 0], to: [0.5, 1] }], stroke: '#000000', strokeWeight: 1, strokeTopWeight: 0, strokeRightWeight: 0, strokeBottomWeight: 0, strokeLeftWeight: 1, clip: true } });
    sheetHead(sh, SW, 'Settings');
    const body = doc.frame({ parent: sh, name: 'Body (scrolls)', x: 0, y: 52, width: SW, height: H - 52, props: { fill: 'none', clip: true } });
    const rows = [['Sound', 'slider'], ['Ambience', 'slider'], ['Quality', 'quality'], ['Haptics', 'on'], ['Show frame rate', 'off'], ['Full screen', 'off'], ['How to play', 'open'], ['Hints', 'on'], ['Show hints again', 'button'], ['Developer', 'open'], ['', 'leave']];
    rows.forEach(([name, kind], i) => {
      const y = 4 + i * 44;
      if (kind === 'leave') { doc.use(lib.button, body, 18, y + 8, { props: { Kind: 'Danger', State: 'Default' }, texts: { Label: 'Leave match' } }); return; }
      T('text', name, { parent: body, x: 18, y: y + 13, size: 15 });
      if (kind === 'slider') doc.use(lib.slider, body, 140, y + 10);
      if (kind === 'quality') chips(body, 150, y + 8, ['Auto', 'High', 'Medium', 'Low'], 'Auto');
      if (kind === 'on' || kind === 'off') doc.use(lib.toggle, body, SW - 70, y + 8, { props: { Value: kind === 'on' ? 'On' : 'Off' } });
      if (kind === 'open') T('label', 'Open', { parent: body, x: SW - 66, y: y + 15, size: 11, color: c.accent });
      if (kind === 'button') T('label', 'Reset', { parent: body, x: SW - 70, y: y + 15, size: 11, color: c.accent });
      doc.rect({ parent: body, x: 18, y: y + 43, width: SW - 36, height: 1, props: { fill: '#ffffff1a' } });
    });
    scrollCue(body, SW, H - 52, 4 + rows.length * 44 + 16, 0);
  }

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

  // ---- 3 Debug at 640 × 320: the panel fills the height; numbers stay, the quality rows scroll
  {
    const W = 640, H = 320, s = screen('Debug · 640 × 320, the quality rows scroll', W, H, 48, 190 + 390 + 70, 'bg-fight.jpg', 0);
    const PW = 500;
    const p = doc.frame({ parent: s, name: 'Debug panel', x: 0, y: 0, width: PW, height: H, props: { fills: [{ type: 'linearGradient', stops: ['#25282ced', '#1a1c1fed'], from: [0.5, 0], to: [0.5, 1] }], stroke: '#000000', strokeWeight: 1, strokeTopWeight: 0, strokeLeftWeight: 0, strokeBottomWeight: 0, strokeRightWeight: 1, clip: true } });
    T('label', 'Debug', { parent: p, x: 14, y: 12, size: 11, color: c.accent });
    T('number', '58 fps', { parent: p, x: 70, y: 9, size: 14, color: '#9fd36a' });
    icon(doc, dir, 'close', p, PW - 30, 9, { size: 18, color: c.text });
    doc.rect({ parent: p, x: 14, y: 36, width: PW - 28, height: 1, props: { fill: '#000000b3' } });
    const col = doc.frame({ parent: p, name: 'Numbers', x: 14, y: 46, width: 214, props: { fill: 'none', layout: 'vertical', gap: 6, sizingH: 'fixed', sizingV: 'hug' } });
    for (const [k, v] of [['preset', 'high, picked for this device'], ['pixels', '2.00x of 2.00x, screen 3.00x'], ['calls', '412'], ['triangles', '1.84 M'], ['texture', 'max 16384, tracks 0.25 m'], ['samplers', '14 of 16 (terrain)']]) {
      const row = doc.frame({ parent: col, name: k, width: 214, props: { fill: 'none', layout: 'horizontal', gap: 6, sizingH: 'fixed', sizingV: 'hug' } });
      T('number', k, { parent: row, width: 62, size: 10, color: c['text-dim'], props: { textAutoResize: 'height' } });
      T('number', v, { parent: row, width: 146, size: 10, color: k === 'samplers' ? c.accent : c.text, props: { textAutoResize: 'height', lineHeight: '130%' } });
    }
    const x0 = 246;
    doc.rect({ parent: p, x: x0 - 10, y: 46, width: 1, height: H - 56, props: { fill: '#000000b3' } });
    const body = doc.frame({ parent: p, name: 'Quality rows (scroll)', x: x0, y: 40, width: PW - x0, height: H - 40, props: { fill: 'none', clip: true } });
    DEBUG_LAYERS.forEach(([name, levels, on], i) => {
      const y = 8 + i * 31;
      T('number', name, { parent: body, x: 0, y: y + 6, size: 10, color: name === 'preset' ? c.accent : c['text-dim'] });
      const row = doc.frame({ parent: body, name: `Row/${name}`, x: 70, y, height: 24, props: { fill: 'none', layout: 'horizontal', gap: 3, sizingH: 'hug' } });
      for (const lv of levels) {
        const act = lv === on;
        const chip = doc.frame({ parent: row, name: lv, height: 24, props: { fill: act ? c.accent : '#ffffff0f', stroke: act ? 'none' : '#000000', strokeWeight: 1, cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', padding: [0, 6, 0, 6], crossAlign: 'center', sizingH: 'hug', sizingV: 'fixed' } });
        T('number', lv, { parent: chip, size: 9.5, color: act ? c['on-accent'] : c.text });
      }
    });
    scrollCue(body, PW - x0, H - 40, 8 + DEBUG_LAYERS.length * 31 + 8, 0);
  }
}
