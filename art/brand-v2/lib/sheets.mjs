// The settings sheet and the debug panel, split into tabs (owner, 10 December 2026: "settings opdelen in tabs? idem voor
// debug"). Both fill the screen height against their edge; the head (title, tabs, close) stays, the body scrolls when it must.
// Rows are what the game has: src/ui/settings_sheet.js and how_to_play.js (settings), src/ui/debug_panel.js (debug).
import { LIB } from './components.mjs';
import { icon } from './skin.mjs';

export const SETTINGS_TABS = {
  Sound: [['Sound', 'slider'], ['Ambience', 'slider'], ['Haptics', 'on']],
  Display: [['Quality', 'quality'], ['Show frame rate', 'off'], ['Full screen', 'off']],
  Game: [['How to play', 'open'], ['Hints', 'on'], ['Show hints again', 'reset'], ['Developer', 'open'], ['', 'leave']],
};
export const DEBUG_LAYERS = [['preset', ['low', 'medium', 'high'], 'high'], ['shadows', ['off', 'low', 'high'], 'high'], ['detail', ['off', 'low', 'high'], 'high'], ['effects', ['off', 'on'], 'on'],
  ['textures', ['low', 'lite', 'medium', 'high'], 'high'], ['water', ['low', 'high'], 'high'], ['resolution', ['low', 'medium', 'high'], 'high'], ['tracks', ['low', 'high'], 'high'],
  ['geometry', ['screen', 'full'], 'full'], ['trees', ['impostors', 'models'], 'models']];
const STATS = [['preset', 'high, picked for this device'], ['pixels', '2.00x of 2.00x, screen 3.00x'], ['calls', '412'], ['triangles', '1.84 M'], ['texture', 'max 16384, tracks 0.25 m'], ['samplers', '14 of 16 (terrain)'], ['tank', 'Bison 6.2 m/s, grade +4 %, uphill 0.86, sees target, hit 72 %']];

const steel = { fills: [{ type: 'linearGradient', stops: ['#2b2f34', '#1c1f22'], from: [0.5, 0], to: [0.5, 1] }] };

function kit(doc, dir) {
  const c = dir.color;
  const T = (role, t, o) => doc.text(dir, role, t, o);
  const tabs = (parent, x, y, w, names, active) => {
    const row = doc.frame({ parent, name: 'Tabs', x, y, width: w, height: 32, props: { fill: '#00000066', stroke: '#000000', strokeWeight: 1, cornerRadius: 4, cornerStyle: 'chamfer', layout: 'horizontal', padding: 3, gap: 3, sizingH: 'fixed' } });
    for (const n of names) {
      const on = n === active;
      const t = doc.frame({ parent: row, name: `Tab/${n}`, height: 26, props: { fill: on ? c.accent : 'none', cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', mainAlign: 'center', crossAlign: 'center', sizingH: 'fill', sizingV: 'fixed' } });
      T('label', n, { parent: t, size: 10, color: on ? c['on-accent'] : c.text });
    }
  };
  const chips = (parent, x, y, levels, on, { h = 28, mono = false } = {}) => {
    const row = doc.frame({ parent, name: 'Choices', x, y, height: h, props: { fill: 'none', layout: 'horizontal', gap: 3, sizingH: 'hug' } });
    for (const lv of levels) {
      const act = lv === on;
      const chip = doc.frame({ parent: row, name: lv, height: h, props: { fill: act ? c.accent : '#ffffff0f', stroke: act ? 'none' : '#000000', strokeWeight: 1, cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', padding: [0, 8, 0, 8], crossAlign: 'center', sizingH: 'hug', sizingV: 'fixed' } });
      T(mono ? 'number' : 'label', lv, { parent: chip, size: 10, color: act ? c['on-accent'] : c.text });
    }
  };
  // more below: a fade over the body's last 28 px and a 3 px bar on its right edge
  const scrollCue = (body, w, h, contentH) => {
    if (contentH <= h) return;
    doc.rect({ parent: body, name: 'Fade', x: 0, y: h - 28, width: w, height: 28, props: { fills: [{ type: 'linearGradient', stops: ['#1c1f2200', '#1c1f22'], from: [0.5, 0], to: [0.5, 1] }] } });
    doc.rect({ parent: body, name: 'Scroll bar', x: w - 5, y: 4, width: 3, height: Math.max(24, h * h / contentH), props: { fill: '#f1ece280', cornerRadius: 1.5 } });
  };
  return { c, T, tabs, chips, scrollCue };
}

/** The settings sheet on screen `s` (W × H), docked right, full height, on `tab`. */
export function settingsSheet(doc, dir, s, W, H, tab) {
  const { c, T, tabs, chips, scrollCue } = kit(doc, dir), lib = LIB[dir.id];
  const SW = Math.min(380, Math.round(W * 0.58));
  const sh = doc.frame({ parent: s, name: 'Settings sheet', x: W - SW, y: 0, width: SW, height: H, props: { ...steel, stroke: '#000000', strokeWeight: 1, strokeTopWeight: 0, strokeRightWeight: 0, strokeBottomWeight: 0, strokeLeftWeight: 1, clip: true } });
  T('display', 'Settings', { parent: sh, x: 18, y: 10, size: 26 });
  icon(doc, dir, 'close', sh, SW - 34, 14, { size: 18, color: c.text });
  tabs(sh, 16, 50, SW - 32, Object.keys(SETTINGS_TABS), tab);
  doc.rect({ parent: sh, x: 0, y: 92, width: SW, height: 1, props: { fill: '#000000b3' } });
  const bodyH = H - 93;
  const body = doc.frame({ parent: sh, name: 'Body (scrolls)', x: 0, y: 93, width: SW, height: bodyH, props: { fill: 'none', clip: true } });
  const rows = SETTINGS_TABS[tab];
  rows.forEach(([name, kind], i) => {
    const y = 2 + i * 44;
    if (kind === 'leave') { doc.use(lib.button, body, 18, y + 12, { props: { Kind: 'Danger', State: 'Default' }, texts: { Label: 'Leave match' } }); return; }
    T('text', name, { parent: body, x: 18, y: y + 13, size: 15 });
    if (kind === 'slider') doc.use(lib.slider, body, SW - 240, y + 10, { size: { width: 220 } });
    if (kind === 'quality') chips(body, SW - 18 - 228, y + 8, ['Auto', 'High', 'Medium', 'Low'], 'Auto');
    if (kind === 'on' || kind === 'off') doc.use(lib.toggle, body, SW - 70, y + 8, { props: { Value: kind === 'on' ? 'On' : 'Off' } });
    if (kind === 'open' || kind === 'reset') T('label', kind === 'open' ? 'Open' : 'Reset', { parent: body, x: SW - 70, y: y + 15, size: 11, color: c.accent });
    doc.rect({ parent: body, x: 18, y: y + 43, width: SW - 36, height: 1, props: { fill: '#ffffff1a' } });
  });
  scrollCue(body, SW, bodyH, 2 + rows.length * 44 + 20);
}

/** The debug panel on screen `s` (W × H), docked left, full height, on `tab` (Stats, Quality, Overlays). */
export function debugSheet(doc, dir, s, W, H, tab) {
  const { c, T, tabs, chips, scrollCue } = kit(doc, dir);
  const PW = Math.min(400, Math.round(W * 0.62));
  const p = doc.frame({ parent: s, name: 'Debug panel', x: 0, y: 0, width: PW, height: H, props: { fills: [{ type: 'linearGradient', stops: ['#25282ced', '#1a1c1fed'], from: [0.5, 0], to: [0.5, 1] }], stroke: '#000000', strokeWeight: 1, strokeTopWeight: 0, strokeLeftWeight: 0, strokeBottomWeight: 0, strokeRightWeight: 1, clip: true } });
  T('label', 'Debug', { parent: p, x: 16, y: 14, size: 11, color: c.accent });
  T('number', '58 fps', { parent: p, x: 72, y: 11, size: 14, color: '#9fd36a' });
  icon(doc, dir, 'close', p, PW - 34, 11, { size: 18, color: c.text });
  tabs(p, 14, 42, PW - 28, ['Stats', 'Quality', 'Overlays'], tab);
  doc.rect({ parent: p, x: 0, y: 84, width: PW, height: 1, props: { fill: '#000000b3' } });
  const bodyH = H - 85;
  const body = doc.frame({ parent: p, name: 'Body (scrolls)', x: 0, y: 85, width: PW, height: bodyH, props: { fill: 'none', clip: true } });
  if (tab === 'Stats') {
    const col = doc.frame({ parent: body, name: 'Numbers', x: 16, y: 10, width: PW - 32, props: { fill: 'none', layout: 'vertical', gap: 8, sizingH: 'fixed', sizingV: 'hug' } });
    for (const [k, v] of STATS) {
      const row = doc.frame({ parent: col, name: k, width: PW - 32, props: { fill: 'none', layout: 'horizontal', gap: 8, sizingH: 'fixed', sizingV: 'hug' } });
      T('number', k, { parent: row, width: 76, size: 11, color: c['text-dim'], props: { textAutoResize: 'height' } });
      T('number', v, { parent: row, width: PW - 32 - 84, size: 11, color: k === 'samplers' ? c.accent : c.text, props: { textAutoResize: 'height', lineHeight: '130%' } });
    }
  } else if (tab === 'Quality') {
    T('text', 'Choosing a level reloads the match.', { parent: body, x: 16, y: 8, size: 11, color: c['text-dim'] });
    DEBUG_LAYERS.forEach(([name, levels, on], i) => {
      const y = 30 + i * 32;
      T('number', name, { parent: body, x: 16, y: y + 6, size: 11, color: name === 'preset' ? c.accent : c['text-dim'] });
      chips(body, 104, y, levels, on, { h: 26, mono: true });
    });
    scrollCue(body, PW, bodyH, 30 + DEBUG_LAYERS.length * 32 + 12);
  } else {
    const tg = doc.frame({ parent: body, name: 'Grid', x: 16, y: 14, width: 52, height: 28, props: { fill: c.accent, cornerRadius: 4, cornerStyle: 'chamfer' } });
    doc.rect({ parent: tg, x: 27, y: 3, width: 22, height: 22, props: { fill: c['on-accent'], cornerRadius: 3 } });
    T('text', 'Grid', { parent: body, x: 80, y: 13, size: 15 });
    T('text', 'Hexes and the no-go ground over the map.', { parent: body, x: 80, y: 33, width: PW - 100, size: 11, color: c['text-dim'] });
  }
}
