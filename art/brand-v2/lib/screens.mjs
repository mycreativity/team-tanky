// The five screens of one direction at the phone's size (844 x 390), over real screenshots of the
// game, built from instances of the direction's components (components.mjs runs first).
import { LIB, AVATAR } from './components.mjs';
import { icon, panel, brackets, mark, wordmark, hudSurface, hudProps, dockProps, HUD_H } from './skin.mjs';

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
  // owner, 10 December 2026: the start screen picks its key art at random, each time it opens
  if (dir.id === 'b') doc.text(dir, 'text', 'Start screen: its key art is drawn at random from the pool (now: art B, top left, and art A, bottom right) each time the screen opens. Every picture in the pool keeps its left 40 % calm and dark, so the logo and menu sit the same on all of them. Loading uses the same pick.', { parent: board, x: 48 + SW + 40, y: 18, width: SW, size: 12, color: c['text-dim'] });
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
      mark(doc, dir, s, 34, 30, 58);
      mark(doc, dir, s, 34, 30, 58);
    wordmark(doc, dir, s, 32, 96, { size: 1.15 });
      T('label', dir.voice.tagline, { parent: s, x: 36, y: 164, color: c['text-dim'] });
      T('label', 'Tableland · 1 v 1 · up to 15 min', { parent: s, x: 36, y: 184, color: c.accent, size: 10 });
      doc.use(lib.button, s, 32, 214, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { height: 52, width: 232, sizingH: 'fixed' } });
      doc.use(lib.button, s, 32, 276, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 232, sizingH: 'fixed' } });
      doc.use(lib.button, s, 26, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'How to play' } });
      doc.use(lib.button, s, 150, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' } });
      doc.use(lib.profile, s, SW - 120, 0);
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
    mark(doc, dir, s, 34, 30, 58);
    wordmark(doc, dir, s, 32, 96, { size: 1.15 });
    T('label', dir.voice.tagline, { parent: s, x: 36, y: 164, color: c['text-dim'] });
    T('label', 'Tableland · 1 v 1 · up to 15 min', { parent: s, x: 36, y: 184, color: c.accent, size: 10 });
    doc.use(lib.button, s, 32, 214, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.play }, size: { height: 52, width: 232, sizingH: 'fixed' } });
    doc.use(lib.button, s, 32, 276, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: dir.voice.bot }, size: { width: 232, sizingH: 'fixed' } });
    doc.use(lib.button, s, 26, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'How to play' } });
    doc.use(lib.button, s, 150, 330, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Settings' } });
    doc.use(lib.profile, s, SW - 120, 0);
  }

  // ---------------------------------------------------------------- 2 Loading
  {
    const s = screen('Loading', dir.id === 'a' ? img('tex-contour.jpg') : dir.id === 'b' ? keyart : img('tex-paper.jpg'));
    if (dir.id === 'a') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#0a0d0ed9' } });
    if (dir.id === 'b') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#000000c7' } });
    if (dir.id === 'b') {
      // who you are about to fight
      mark(doc, dir, s, SW / 2 - 20, 14, 40);
      T('label', 'Tableland · 1 v 1', { parent: s, x: 0, y: 64, width: SW, color: c.accent, props: { textAlignHorizontal: 'center' } });
      doc.use(lib.avatar, s, SW / 2 - 72 - 70, 104, { props: { Side: 'You', Size: 'L' } });
      doc.use(lib.avatar, s, SW / 2 + 70, 104, { props: { Side: 'Enemy', Size: 'L' } });
      T('display', 'VS', { parent: s, x: 0, y: 118, width: SW, size: 34, color: c.text, props: { textAlignHorizontal: 'center' } });
      T('label', 'Marten', { parent: s, x: SW / 2 - 72 - 70 - 30, y: 186, width: 132, size: 13, case: 'original', tracking: '0%', color: c['you-ink'], props: { textAlignHorizontal: 'center' } });
      T('label', 'Kestrel_77', { parent: s, x: SW / 2 + 70 - 30, y: 186, width: 132, size: 13, case: 'original', tracking: '0%', color: c['enemy-ink'], props: { textAlignHorizontal: 'center' } });
    } else {
      mark(doc, dir, s, SW / 2 - 36, 92, 72, { onLight: dir.id === 'c' });
      const wm = wordmark(doc, dir, s, 0, 180, { size: 0.9, onLight: dir.id === 'c' });
      doc.set(wm, { x: dir.id === 'a' ? 300 : 300 });
    }
    doc.use(lib.loadingBar, s, SW / 2 - 150, 268);
    T('label', dir.voice.loading, { parent: s, x: SW / 2 - 150, y: 316, color: c['text-dim'] });
    if (dir.id === 'a') brackets(doc, dir, s, SW, SH, { arm: 18 });
  }

  // ---------------------------------------------------------------- 3 Match HUD
  {
    const s = screen('Match HUD', img('bg-fight.jpg'));
    hud(doc, dir, s, { context: 'units' });
    fightHealth(doc, lib, s);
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
    const card = panel(doc, dir, s, (SW - 420) / 2, dir.id === 'b' ? 14 : 24, 420, dir.id === 'b' ? 362 : 342, { name: 'End card', solid: true });
    T('label', 'Match result · 14:59', { parent: card, x: 28, y: 22, color: c['text-dim'] });
    T('display', dir.voice.win, { parent: card, x: 28, y: 40, size: dir.id === 'b' ? 56 : dir.id === 'c' ? 38 : 34, color: dir.id === 'a' ? c.accent : c.text });
    T('text', 'Their HQ and Workshop are destroyed.', { parent: card, x: 28, y: dir.id === 'b' ? 104 : 92, color: c['text-dim'] });
    doc.use(lib.avatar, card, 28 + 236, dir.id === 'b' ? 136 : 118, { props: { Side: 'You', Size: 'S' } });
    doc.use(lib.avatar, card, 28 + 300, dir.id === 'b' ? 136 : 118, { props: { Side: 'Enemy', Size: 'S' } });
    ['Tanks destroyed', 'Tanks lost', 'Salvage earned'].forEach((name, i) => doc.use(lib.statRow, card, 28, (dir.id === 'b' ? 172 : 150) + i * 34, { texts: { 'Tanks destroyed': name, ...(i === 1 ? { 12: '4', 7: '12' } : i === 2 ? { 12: '310K', 7: '95K' } : {}) } }));
    doc.use(lib.button, card, 28, dir.id === 'b' ? 294 : 274, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.rematch }, size: { width: 170, sizingH: 'fixed' } });
    doc.use(lib.button, card, 210, dir.id === 'b' ? 294 : 274, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: 'Main menu' }, size: { width: 170, sizingH: 'fixed' } });
  }
}

// Health bars over the tanks in bg-fight.jpg (their positions at 844 px).
function fightHealth(doc, lib, s) {
  for (const [x, y] of [[252, 94], [342, 137], [237, 184]]) doc.use(lib.health, s, x, y, { props: { Side: 'You' } });
  for (const [x, y] of [[552, 139], [604, 134], [478, 228]]) doc.use(lib.health, s, x, y, { props: { Side: 'Enemy' } });
}

const UNITS = [['tank_light.png', '60K'], ['tank_heavy.png', '120K'], ['tank_salvage.png', '150K'], ['tank_artillery.png', '200K']];

/** The match HUD on screen s. Docks touch the screen edge. context: none | building | units.
 *  build: per unit tile its State (Default, Selected, Short, Locked). */
export function hud(doc, dir, s, { context = 'none', build = ['Default', 'Selected', 'Default', 'Locked'], money = '201K', income = '+2.5K/s', units = '3/8', capped = false,
  clock = '14:59', clockAlert = false, you = 0.78, enemy = 0.56, toast = null, selected = '3', pick = 'tank_heavy.png', actions = [['repair', 'Default']], status = '', statusAlert = false } = {}) {
  const c = dir.color, lib = LIB[dir.id];
  // a screen-wide row that pushes the dock against the right edge, whatever its width
  const row = doc.frame({ parent: s, name: 'Top row', x: 0, y: 0, width: SW, height: HUD_H, props: { fill: 'none', layout: 'horizontal', mainAlign: 'max', sizingH: 'fixed', sizingV: 'fixed' } });
  const BW = lib.matchBarWidth;
  doc.use(lib.dockTop, row, 0, 0, { texts: { '201K': money, '+2.5K/s': income, '3/8': units, '14:59': clock }, sets: [
    { name: 'fill/you', props: { width: Math.round(you * BW) } },
    { name: 'lost/enemy', props: { width: BW - Math.round(enemy * BW) } },
    ...(capped ? [{ text: units, props: { fill: c.alert } }] : []),
    ...(clockAlert ? [{ text: clock, props: { fill: c.alert } }] : []),
  ] });
  if (toast) { // centred under the top bar, whatever its width
    const mid = doc.frame({ parent: s, name: 'Alert row', x: 0, y: HUD_H + 14, width: SW, height: 34, props: { fill: 'none', layout: 'horizontal', mainAlign: 'center', sizingH: 'fixed', sizingV: 'fixed' } });
    doc.use(lib.toast, mid, 0, 0, { texts: { 'Your HQ is under attack': toast } });
  }
  if (context === 'none') return;
  // bottom right: build tiles for a building, or for units the selection tile and the actions that apply to them
  const TS = 52, P = 6, G = 4, SL = 0;
  const n = context === 'building' ? 4 : actions.length;
  const w = n * TS + (n - 1) * G + 2 * P, h = TS + 2 * P + SL;
  const dock = doc.frame({ parent: s, name: context === 'building' ? 'Dock/Build' : 'Dock/Actions', x: SW - w, y: SH - h, width: w, height: h,
    props: dockProps(dir, 'br', { height: h, width: w, sizingH: 'fixed' }) });
  hudSurface(doc, dir, dock);
  if (status) { // the selection's line floats above the dock, right-aligned, no panel: it fits whatever its length
    const row = doc.frame({ parent: s, name: 'Status row', x: 0, y: SH - h - 26, width: SW, height: 22, props: { fill: 'none', layout: 'horizontal', mainAlign: 'max', crossAlign: 'center', padding: [0, 10, 0, 0], sizingH: 'fixed', sizingV: 'fixed' } });
    const st = doc.text(dir, 'text', status, { parent: row, size: 14, color: statusAlert ? c.alert : c.text, props: { fontWeight: 600 } });
    doc.shadow(st, { y: 1, blur: 2, color: '#000000e6' });
    doc.shadow(st, { y: 0, blur: 6, color: '#000000b3' });
  }
  if (context === 'building') {
    UNITS.forEach(([pic, price], i) => doc.use(lib.buyTile, dock, P + i * (TS + G), P + SL, { props: { State: build[i] }, texts: build[i] === 'Locked' ? {} : { '120K': price }, images: { Picture: doc.asset(`../../assets/ui/${pic}`) } }));
  } else {
    // only what the selection can do: the selection itself shows on the map (owner: a tile for it said nothing)
    actions.forEach(([key, state], i) => doc.use(lib[key], dock, P + i * (TS + G), P + SL, { props: { State: state } }));
  }
}

/** One page of HUD states through a match: what is on screen, and when. */
export function hudStatesPage(doc, dir) {
  const c = dir.color, lib = LIB[dir.id];
  const img = (f) => doc.asset(`img/${f}`);
  const board = doc.frame({ name: `${dir.name} · HUD states`, x: 0, y: 0, width: 48 * 2 + SW * 2 + 40, height: 120 + 4 * (SH + 100), props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · HUD states through a match, 844 × 390`, { parent: board, x: 48, y: 24, color: c.accent });
  doc.text(dir, 'text', 'One dock top right: the match, then money and units, then the menu in the corner; it sits flush with the screen edge. Bottom right shows build tiles when an HQ or Workshop is selected and actions when units are selected; never both.', { parent: board, x: 48, y: 46, width: 1600, color: c['text-dim'] });
  const states = [
    ['1 · Nothing selected', 'bg-fight.jpg', { context: 'none' }, true],
    ['2 · HQ selected: build', 'bg-base.jpg', { context: 'building' }, false],
    ['3 · Three Bisons selected, hurt: repair', 'bg-fight.jpg', { context: 'units', selected: '3', pick: 'tank_heavy.png', actions: [['repair', 'Default']] }, true],
    ['4 · HQ selected, short of money and at the unit cap', 'bg-base.jpg', { context: 'building', money: '40K', income: '+1.2K/s', units: '8/8', capped: true, build: ['Default', 'Short', 'Short', 'Locked'] }, false],
    ['5 · Under attack', 'bg-base.jpg', { context: 'none', toast: 'Your HQ is under attack', you: 0.34, enemy: 0.62 }, false],
    ['6 · Last minute, two Mules selected: repair and Automatic', 'bg-fight.jpg', { context: 'units', clock: '0:48', clockAlert: true, you: 0.69, enemy: 0.19, selected: '2', pick: 'tank_salvage.png', actions: [['repair', 'Default'], ['auto', 'Active']] }, true],
    ['7 · Scorpion selected, deploying', 'bg-fight.jpg', { context: 'units', selected: '1', pick: 'tank_artillery.png', actions: [['deploy', 'Active'], ['fire', 'Default']], status: 'Deploying 40 %' }, true],
    ['8 · Scorpion aiming: the view zooms out, tap ground you see', 'bg-wide.jpg', { context: 'units', selected: '1', pick: 'tank_artillery.png', actions: [['deploy', 'Active'], ['fire', 'Active']], status: 'Aim: tap ground you see', aim: true }, false],
  ];
  states.forEach(([title, bg, opts, fight], i) => {
    const x = 48 + (i % 2) * (SW + 40), y = 110 + Math.floor(i / 2) * (SH + 100);
    doc.text(dir, 'label', title, { parent: board, x, y: y - 22, color: c['text-dim'] });
    const s = doc.frame({ parent: board, name: `${dir.id.toUpperCase()} / HUD ${i + 1}`, x, y, width: SW, height: SH, props: { fill: '#000000', clip: true } });
    doc.image(img(bg), { parent: s, x: 0, y: 0, width: SW, height: SH, name: 'Background (layer)' });
    if (fight) fightHealth(doc, lib, s);
    if (opts.aim) { // the Scorpion's minimum range, a red ring around it, and a hint where it may fire
      doc.rect({ parent: s, name: 'Aim dim', x: 0, y: 0, width: SW, height: SH, props: { fill: '#0000004d' } });
      doc.ellipse({ parent: s, name: 'Min range', x: 300, y: 150, width: 220, height: 130, props: { fill: '#f05a4414', stroke: c.alert, strokeWeight: 2, dashes: [8, 6] } });
      doc.ellipse({ parent: s, name: 'Scorpion', x: 404, y: 210, width: 12, height: 12, props: { fill: c['you-ink'], stroke: '#000000', strokeWeight: 1 } });
    }
    hud(doc, dir, s, opts);
    doc.exportNode(`${dir.id.toUpperCase()} / HUD ${i + 1}`, `${dir.id}-hud-${i + 1}.png`, 2);
  });
}
