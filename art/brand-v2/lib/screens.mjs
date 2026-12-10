// The five screens of one direction at the phone's size (844 x 390), over real screenshots of the
// game, built from instances of the direction's components (components.mjs runs first).
import { LIB } from './components.mjs';
import { icon, panel, brackets, mark, wordmark, hudSurface, hudProps } from './skin.mjs';

const SW = 844, SH = 390;
// Where generated key art will go once it exists (art/brand-v2/img/<id>-keyart.jpg); until then the screenshot.
import { existsSync } from 'node:fs';

export function screensPage(doc, dir) {
  const c = dir.color;
  const lib = LIB[dir.id];
  const dark = dir.id !== 'c';
  const img = (f) => doc.asset(`img/${f}`);
  const keyart = existsSync(img(`${dir.id}-keyart.jpg`)) ? img(`${dir.id}-keyart.jpg`) : null;
  const board = doc.frame({ name: `${dir.name} · Screens`, x: 0, y: 0, width: 48 * 2 + SW * 2 + 40, height: 48 + 3 * (SH + 80) + 40, props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · Screens at 844 × 390`, { parent: board, x: 48, y: 24, color: c.accent });
  const T = (role, s, o) => doc.text(dir, role, s, o);
  const slots = [[48, 80], [48 + SW + 40, 80], [48, 80 + SH + 80], [48 + SW + 40, 80 + SH + 80], [48, 80 + 2 * (SH + 80)], [48 + SW + 40, 80 + 2 * (SH + 80)]];
  let k = 0;
  const screen = (title, bg, { dim = 0, slot } = {}) => {
    const [x, y] = slots[slot ?? k++];
    doc.text(dir, 'label', title, { parent: board, x, y: y - 22, color: c['text-dim'] });
    const s = doc.frame({ parent: board, name: `${dir.id.toUpperCase()} / ${title}`, x, y, width: SW, height: SH, props: { fill: '#000000', clip: true } });
    if (bg) doc.image(bg, { parent: s, x: 0, y: 0, width: SW, height: SH, name: 'Background (layer)' });
    if (dim) doc.rect({ parent: s, name: 'Dim', x: 0, y: 0, width: SW, height: SH, props: { fill: `#000000${Math.round(dim * 255).toString(16).padStart(2, '0')}` } });
    doc.exportNode(`${dir.id.toUpperCase()} / ${title}`, `${dir.id}-${title.toLowerCase().replace(/[^a-z]+/g, '-')}.png`, 2);
    return s;
  };
  const scrim = (s, side = 'left', strength = 'cc') => doc.rect({ parent: s, name: 'Scrim', x: 0, y: 0, width: SW, height: SH, props: {
    fills: [{ type: 'linearGradient', stops: side === 'left' ? [`#000000${strength}`, '#00000000'] : side === 'bottom' ? ['#00000000', `#000000${strength}`] : [`#000000${strength}`, '#00000000'],
      from: side === 'bottom' ? [0.5, 0.35] : [0, 0.5], to: side === 'bottom' ? [0.5, 1] : [0.65, 0.5] }] } });

  // ---------------------------------------------------------------- 1 Start
  {
    const s = screen('Start', keyart ?? img('bg-wide.jpg'));
    if (dir.id === 'a') {
      scrim(s, 'left', 'e6');
      wordmark(doc, dir, s, 28, 24, { size: 0.8 });
      T('label', 'Sector: Tableland · 1 v 1 · up to 15 min', { parent: s, x: 30, y: 98, color: c['text-dim'], size: 10 });
      const col = panel(doc, dir, s, 28, 136, 260, 230, { name: 'Menu' });
      doc.use(lib.button, col, 16, 16, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { width: 228, sizingH: 'fixed' } });
      doc.use(lib.button, col, 16, 68, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 228, sizingH: 'fixed' } });
      doc.use(lib.button, col, 16, 120, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Field manual' }, size: { width: 228, sizingH: 'fixed' } });
      doc.use(lib.button, col, 16, 168, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' }, size: { width: 228, sizingH: 'fixed' } });

    } else if (dir.id === 'b') {
      scrim(s, 'left', 'f0');
      wordmark(doc, dir, s, 32, 96, { size: 1.15 });
      T('label', dir.voice.tagline, { parent: s, x: 36, y: 164, color: c['text-dim'] });
      T('label', 'Tableland · 1 v 1 · up to 15 min', { parent: s, x: 36, y: 184, color: c.accent, size: 10 });
      doc.use(lib.button, s, 32, 214, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { height: 52, width: 232, sizingH: 'fixed' } });
      doc.use(lib.button, s, 32, 276, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 232, sizingH: 'fixed' } });
      doc.use(lib.button, s, 26, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'How to play' } });
      doc.use(lib.button, s, 150, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' } });
    } else {
      // Dispatch: the photograph left, a paper column right
      const col = panel(doc, dir, s, 496, 0, 348, 390, { name: 'Column', solid: true });
      T('label', 'Dispatch · Tableland · Day 1', { parent: col, x: 24, y: 24, color: c.accent });
      wordmark(doc, dir, col, 24, 44, { size: 0.82, onLight: true });
      doc.rect({ parent: col, x: 24, y: 112, width: 300, height: 1, props: { fill: '#161616' } });
      T('text', 'Two armies, one island. Take the high ground, salvage the wrecks, destroy the enemy HQ and Workshop.', { parent: col, x: 24, y: 124, width: 300, size: 14 });
      doc.use(lib.button, col, 24, 214, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { width: 300, sizingH: 'fixed' } });
      doc.use(lib.button, col, 24, 266, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 300, sizingH: 'fixed' } });
      doc.use(lib.button, col, 14, 322, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'How to play' } });
      doc.use(lib.button, col, 150, 322, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' } });
      const cap = doc.frame({ parent: s, name: 'Caption', x: 20, y: 350, width: 440, height: 24, props: { fill: '#161616d9' } });
      T('label', 'Day 1. A convoy passes a burnt-out car on the coast road.', { parent: cap, x: 10, y: 6, color: '#ece7dc', size: 10, case: 'original', tracking: '2%' });
    }
  }

  // ---------------------------------------------------------------- 1b Start with A's key art (B only)
  if (dir.id === 'b') {
    const s = screen('Start (art A)', img('a-keyart.jpg'), { slot: 5 });
    scrim(s, 'left', 'f0');
    wordmark(doc, dir, s, 32, 96, { size: 1.15 });
    T('label', dir.voice.tagline, { parent: s, x: 36, y: 164, color: c['text-dim'] });
    T('label', 'Tableland · 1 v 1 · up to 15 min', { parent: s, x: 36, y: 184, color: c.accent, size: 10 });
    doc.use(lib.button, s, 32, 214, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { height: 52, width: 232, sizingH: 'fixed' } });
    doc.use(lib.button, s, 32, 276, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 232, sizingH: 'fixed' } });
    doc.use(lib.button, s, 26, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'How to play' } });
    doc.use(lib.button, s, 150, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' } });
  }

  // ---------------------------------------------------------------- 2 Loading
  {
    const s = screen('Loading', dir.id === 'a' ? img('tex-contour.jpg') : dir.id === 'b' ? keyart : img('tex-paper.jpg'));
    if (dir.id === 'a') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#0a0d0ed9' } });
    if (dir.id === 'b') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#000000c7' } });
    mark(doc, dir, s, SW / 2 - 36, 92, 72, { onLight: dir.id === 'c' });
    const wm = wordmark(doc, dir, s, 0, 180, { size: 0.9, onLight: dir.id === 'c' });
    doc.set(wm, { x: dir.id === 'b' ? 285 : dir.id === 'a' ? 300 : 300 });
    doc.use(lib.loadingBar, s, SW / 2 - 150, 268);
    T('label', dir.voice.loading, { parent: s, x: SW / 2 - 150, y: 316, color: c['text-dim'] });
    if (dir.id === 'a') brackets(doc, dir, s, SW, SH, { arm: 18 });
  }

  // ---------------------------------------------------------------- 3 Match HUD
  {
    const s = screen('Match HUD', img('bg-fight.jpg'));
    const M = 8, G = 6;
    doc.use(lib.iconButton, s, M, M);
    doc.use(lib.readout, s, M + 36 + G, M);
    doc.use(lib.matchBar, s, SW - M - 440, M);
    // health bars over the tanks in the screenshot (their positions at 844 px)
    for (const [x, y] of [[252, 94], [342, 137], [237, 184]]) doc.use(lib.health, s, x, y, { props: { Side: 'You' } });
    for (const [x, y] of [[552, 139], [604, 134], [478, 228]]) doc.use(lib.health, s, x, y, { props: { Side: 'Enemy' } });
    // the build bar of the selected HQ, bottom left: one strip of 64 px tiles
    const strip = doc.frame({ parent: s, name: 'Build bar', x: M, y: SH - M - 76, width: 4 * 64 + 3 * 6 + 12, height: 76, props: { ...hudProps(dir, { height: 76 }) } });
    hudSurface(doc, dir, strip);
    const units = [['tank_light.png', '60K', 'Default'], ['tank_heavy.png', '120K', 'Selected'], ['tank_salvage.png', '150K', 'Default'], ['tank_artillery.png', '', 'Locked']];
    units.forEach(([pic, price, state], i) => doc.use(lib.buyTile, strip, 6 + i * 70, 6, { props: { State: state }, texts: price ? { '120K': price } : {}, images: { Picture: doc.asset(`../../assets/ui/${pic}`) } }));
    // actions for the selected units, bottom right: icons, shown only with a selection
    doc.use(lib.selection, s, SW - M - 36 * 2 - G * 2 - 48, SH - M - 36);
    doc.use(lib.repair, s, SW - M - 36 * 2 - G, SH - M - 36);
    doc.use(lib.auto, s, SW - M - 36, SH - M - 36, { props: { State: 'Active' } });
  }

  // ---------------------------------------------------------------- 4 Settings
  {
    const s = screen('Settings', img('bg-base.jpg'), { dim: 0.55 });
    const sh = panel(doc, dir, s, SW - 380, 12, 368, 366, { name: 'Settings sheet', solid: true });
    T(dir.id === 'a' ? 'label' : 'display', 'Settings', { parent: sh, x: 20, y: 16, size: dir.id === 'a' ? 13 : dir.id === 'b' ? 28 : 24, color: dir.id === 'a' ? c.accent : c.text });
    icon(doc, dir, 'close', sh, 324, 16, { size: 24 });
    const row = (y, name, kind) => {
      doc.rect({ parent: sh, x: 20, y: y + 43, width: 328, height: 1, props: { fill: dark ? '#ffffff1a' : '#16161633' } });
      T('text', name, { parent: sh, x: 20, y: y + 12, size: 15 });
      if (kind === 'slider') doc.use(lib.slider, sh, 128, y + 8);
      if (kind === 'on') doc.use(lib.toggle, sh, 296, y + 8, { props: { Value: 'On' } });
      if (kind === 'off') doc.use(lib.toggle, sh, 296, y + 8, { props: { Value: 'Off' } });
      if (kind === 'seg') doc.use(lib.segmented, sh, 158, y + 4);
    };
    row(56, 'Sound', 'slider');
    row(100, 'Ambience', 'slider');
    row(144, 'Haptics', 'on');
    row(188, 'Quality', 'seg');
    row(232, 'Show frame rate', 'off');
    doc.use(lib.button, sh, 20, 300, { props: { Kind: 'Danger', State: 'Default' }, texts: { Label: 'Leave match' } });
    if (dir.id === 'c') T('text', 'The computer takes your side.', { parent: sh, x: 192, y: 314, size: 12, color: c['text-dim'] });
  }

  // ---------------------------------------------------------------- 5 End card
  {
    const s = screen('End card', img('bg-after.jpg'), { dim: 0.35 });
    const card = panel(doc, dir, s, (SW - 420) / 2, 24, 420, 342, { name: 'End card', solid: true });
    T('label', 'Match result · 14:59', { parent: card, x: 28, y: 22, color: c['text-dim'] });
    T('display', dir.voice.win, { parent: card, x: 28, y: 40, size: dir.id === 'b' ? 56 : dir.id === 'c' ? 38 : 34, color: dir.id === 'a' ? c.accent : c.text });
    T('text', 'Their HQ and Workshop are destroyed.', { parent: card, x: 28, y: dir.id === 'b' ? 104 : 92, color: c['text-dim'] });
    doc.use(lib.avatar, card, 28 + 236, 118, { props: { Side: 'You' } });
    doc.use(lib.avatar, card, 28 + 300, 118, { props: { Side: 'Enemy' } });
    ['Tanks destroyed', 'Tanks lost', 'Salvage earned'].forEach((name, i) => doc.use(lib.statRow, card, 28, 150 + i * 34, { texts: { 'Tanks destroyed': name, ...(i === 1 ? { 12: '4', 7: '12' } : i === 2 ? { 12: '310K', 7: '95K' } : {}) } }));
    doc.use(lib.button, card, 28, 274, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.rematch }, size: { width: 170, sizingH: 'fixed' } });
    doc.use(lib.button, card, 210, 274, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: 'Main menu' }, size: { width: 170, sizingH: 'fixed' } });
  }
}
