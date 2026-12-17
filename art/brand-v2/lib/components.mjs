// The components page of one direction: every piece the five screens use, as FigCraft components
// with variants. Returns the component (set) step names, which screens.mjs places as instances.
import { icon, panel, brackets, buttonProps, shade, hudSurface, hudProps, dockProps, HUD_H } from './skin.mjs';

// The two sample players' pictures, from img/raw/avatars-sheet-2.png (owner: more varied, 10 December 2026).
export const AVATAR = { you: 'img/avatar2-3.jpg', enemy: 'img/avatar2-4.jpg' };

export const LIB = {}; // dir.id -> { button, iconButton, readout, matchBar, buyTile, health, toggle, slider, segmented, banner, statRow, islandCard, loadingBar }

export function componentsPage(doc, dir) {
  const c = dir.color;
  const dark = dir.id !== 'c';
  const W = 1600;
  const board = doc.frame({ name: `${dir.name} · Components`, x: 0, y: 0, width: W, height: 1060, props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · Molecules and components`, { parent: board, x: 48, y: 40, color: c.accent });
  doc.text(dir, 'display', `${dir.name}: components`, { parent: board, x: 48, y: 60, size: 40 });
  doc.text(dir, 'text', 'Each block is a FigCraft component; states and kinds are variants. The screens use instances of these.', { parent: board, x: 48, y: 114, width: 900, color: c['text-dim'] });
  const label = (s, x, y) => doc.text(dir, 'label', s, { parent: board, x, y, color: c['text-dim'], size: 10 });
  const lib = {};
  const T = (role, s, o) => doc.text(dir, role, s, o);

  // A frame for the component, placed on the board (components are made where they lie).
  const frame = (name, x, y, props) => doc.frame({ parent: board, name, x, y, props: { fill: 'none', ...props } });

  // ---- Buttons: Kind x State
  label('Button · kind × state', 48, 170);
  const kinds = ['Primary', 'Secondary', 'Ghost', 'Danger'];
  const states = ['Default', 'Pressed', 'Disabled'];
  const btns = [];
  kinds.forEach((k, i) => states.forEach((s, j) => {
    const { props, text } = buttonProps(dir, k.toLowerCase(), s.toLowerCase());
    const f = frame(`Kind=${k}, State=${s}`, 48 + j * 200, 196 + i * 60, props);
    T('label', 'Label', { parent: f, size: dir.id === 'b' ? 15 : 13, color: text, ...(dir.id === 'b' ? { props: { fontFamily: dir.font.display.family, fontWeight: 800 } } : {}) });
    if (dir.id === 'a' && k === 'Primary') { doc.set(f, { strokes: [] }); }
    btns.push(f);
  }));
  lib.button = doc.variants('Button', btns);
  doc.set(lib.button, { x: 48, y: 196 });

  // ---- HUD docks: every bar is HUD_H high and sits flush against the screen edge; only the inner corner is cut.
  // The panel runs to the edge; on a phone its content keeps clear of the safe area (notch, rounded corners).
  label(`HUD docks · ${HUD_H} px high, flush with the screen edge, inner corner cut · touch area 44 px`, 720, 170);
  const dockFrame = (name, x, y, edge, extra) => { const f = frame(name, x, y, dockProps(dir, edge, extra)); hudSurface(doc, dir, f); return f; };
  // a groove cut into the steel: a dark line with a light edge, the same everywhere
  const divider = (parent) => {
    const g = doc.frame({ parent, name: 'Divider', width: 2, height: 20, props: { fill: 'none', clip: false } });
    doc.rect({ parent: g, x: 0, y: 0, width: 1, height: 20, props: { fill: dir.id === 'b' ? '#000000b3' : c.line } });
    if (dir.id === 'b') doc.rect({ parent: g, x: 1, y: 0, width: 1, height: 20, props: { fill: '#ffffff1f' } });
    return g;
  };

  // Top right, one dock: the match (your avatar and name, your bar, the clock, their bar, their name and avatar),
  // then money, income and units, then the menu in the corner.
  const MW = 372, BW = 48;
  const top = dockFrame('Dock/Top', 560, 196, 'tr', { layout: 'horizontal', gap: 8, padding: [0, 0, 0, 0], sizingH: 'hug', crossAlign: 'center' });
  const mb = doc.frame({ parent: top, name: 'Match', width: MW - 4, height: HUD_H, props: { fill: 'none' } });
  const by = (HUD_H - 5) / 2;
  const sideBar = (x, side, w) => {
    doc.rect({ parent: mb, name: `track/${side}`, x, y: by, width: BW, height: 5, props: { fill: dark ? '#00000080' : '#16161622' } });
    if (side === 'you') doc.rect({ parent: mb, name: 'fill/you', x, y: by, width: w, height: 5, props: { fill: c['you-ink'] } });
    else { // full bar with the lost part over it from the left, so an instance only changes a width
      doc.rect({ parent: mb, name: 'fill/enemy', x, y: by, width: BW, height: 5, props: { fill: c['enemy-ink'] } });
      doc.rect({ parent: mb, name: 'lost/enemy', x, y: by, width: BW - w, height: 5, props: { fill: '#000000' } });
    }
  };
  const av = (side, x) => {
    const f = doc.frame({ parent: mb, name: `Avatar/${side}`, x, y: 4, width: 28, height: 28, props: { clip: true, cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: '#000000', stroke: c[`${side}-ink`], strokeWeight: 2, strokeAlign: 'inside' } });
    doc.image(doc.asset(AVATAR[side]), { parent: f, x: 0, y: 0, width: 28, height: 28, mode: 'fill', name: `Picture/${side}` });
  };
  av('you', 4);
  T('label', 'Marten', { parent: mb, name: 'Name/you', x: 38, y: 11, width: 66, size: 12, case: 'original', tracking: '0%', color: c.text });
  sideBar(108, 'you', 38);
  T('number', '14:59', { parent: mb, name: 'Clock', x: 0, y: 8, width: MW, size: 16, props: { textAlignHorizontal: 'center' } });
  sideBar(MW - 108 - BW, 'enemy', 27);
  T('label', 'Kestrel_77', { parent: mb, name: 'Name/enemy', x: MW - 38 - 66, y: 11, width: 66, size: 12, case: 'original', tracking: '0%', color: c.text, props: { textAlignHorizontal: 'right' } });
  av('enemy', MW - 4 - 28);
  divider(top);
  icon(doc, dir, 'money', top, 0, 0, { size: 18, color: dir.id === 'c' ? '#8a6414' : '#e9b949' }); // coins, in gold
  T('number', '201K', { parent: top, size: 15 });
  T('number', '+2.5K/s', { parent: top, size: 12, color: dir.id === 'c' ? '#2e6b2c' : '#9fd36a' });
  divider(top);
  icon(doc, dir, 'unit', top, 0, 0, { size: 16, color: c['text-dim'] });
  T('number', '3/8', { parent: top, size: 15 });
  divider(top);
  const menu = doc.frame({ parent: top, name: 'Menu', width: HUD_H, height: HUD_H, props: { fill: 'none' } });
  icon(doc, dir, 'menu', menu, 7, 7, { size: 22, color: c.text });
  lib.dockTop = doc.component('Dock/Top', top);
  lib.matchBarWidth = BW;

  // Avatar: Side (ring colour) × Size (S 28 px in bars and cards, L 72 px on the loading screen and in the lobby)
  const avatarSet = [];
  [['S', 28, 2, 4], ['L', 72, 3, 8]].forEach(([size, px, ring, r], j) => ['You', 'Enemy'].forEach((side, i) => {
    const f = frame(`Side=${side}, Size=${size}`, 1500 + i * 84, 196 + j * 40, { width: px, height: px, clip: true, cornerRadius: dir.id === 'b' ? r : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: '#000000', stroke: c[side === 'You' ? 'you-ink' : 'enemy-ink'], strokeWeight: ring, strokeAlign: 'inside' });
    doc.image(doc.asset(AVATAR[side.toLowerCase()]), { parent: f, x: 0, y: 0, width: px, height: px, mode: 'fill', name: 'Picture' });
    avatarSet.push(f);
  }));
  lib.avatar = doc.variants('Avatar', avatarSet);
  doc.set(lib.avatar, { x: 1500, y: 196 });

  // Profile: your name and avatar, docked top right on the menus
  const pr = frame('Dock/Profile', 1040, 252, dockProps(dir, 'tr', { layout: 'horizontal', gap: 10, padding: [0, 4, 0, 12], width: 120, sizingH: 'fixed', mainAlign: 'max', crossAlign: 'center' }));
  hudSurface(doc, dir, pr);
  T('label', 'Marten', { parent: pr, size: 12, case: 'original', tracking: '0%', color: c.text });
  const pa = doc.frame({ parent: pr, name: 'Avatar', width: 28, height: 28, props: { clip: true, cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round', fill: '#000000', stroke: c['you-ink'], strokeWeight: 2, strokeAlign: 'inside' } });
  doc.image(doc.asset(AVATAR.you), { parent: pa, x: 0, y: 0, width: 28, height: 28, mode: 'fill', name: 'Picture' });
  lib.profile = doc.component('Dock/Profile', pr);

  // Alert: no panel; an icon and bold words straight on the map, held readable by a soft dark shadow
  const al = frame('Toast/Alert', 720, 252, { layout: 'horizontal', gap: 8, padding: [4, 8, 4, 8], sizingH: 'hug', crossAlign: 'center', fill: 'none' });
  const ai = icon(doc, dir, 'alert', al, 0, 0, { size: 22, color: c.alert });
  const at = T('display', 'Your HQ is under attack', { parent: al, size: 22, color: c.text });
  const ai2 = icon(doc, dir, 'alert', al, 0, 0, { size: 22, color: c.alert });
  for (const n of [ai, at, ai2]) {
    doc.shadow(n, { y: 1, blur: 2, color: '#000000e6' });
    doc.shadow(n, { y: 0, blur: 6, color: '#000000b3' });
  }
  lib.toast = doc.component('Toast/Alert', al);

  // ---- Context tiles, 52 px: the one shape for everything bottom right.
  // An HQ or Workshop selected: build tiles. Units selected: a count tile and action tiles. Never both at once.
  const TS = 52;
  label('Context tiles · 52 px · build (building selected) and actions (units selected), never on screen together', 48, 500);
  const tileFrame = (name, x, y, { sel = false, active = false, dim = false } = {}) => frame(name, x, y, { width: TS, height: TS, clip: true,
    cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
    fill: active ? c.accent : dir.id === 'c' ? c['panel-solid'] : sel ? c.raised : '#00000059',
    stroke: sel ? c.accent : active ? '#000000' : dir.id === 'b' ? '#00000099' : c.line, strokeWeight: sel ? 2 : 1, opacity: dim ? 0.5 : 1 });
  const tiles = ['Default', 'Selected', 'Short', 'Locked'].map((s, i) => {
    const f = tileFrame(`State=${s}`, 48 + i * 64, 526, { sel: s === 'Selected' });
    // the unit sprites are dark grey on wide transparent margins: a lit spot behind them, and the picture
    // larger than the tile so the margins fall outside it
    if (dir.id === 'b') doc.set(f, { fills: [{ type: 'linearGradient', stops: ['#c9c6bf', '#8e8b84'], from: [0.5, 0], to: [0.5, 1] }] }); // light steel (owner's pick of four)
    const img = doc.image(doc.asset('../../assets/ui/units/heavy.png'), { parent: f, x: -6, y: -4, width: 64, height: 40, mode: 'fit', name: 'Picture' });
    doc.step('image.adjust', { ids: [doc.ref(img)], filters: { exposure: 0.12, contrast: 0.2, shadows: 0.3, highlights: -0.2 } });
    doc.shadow(img, { y: 2, blur: 3, color: '#00000099' });
    // a dark foot under the price keeps it readable on the lit spot
    doc.rect({ parent: f, name: 'Foot', x: 0, y: 34, width: TS, height: TS - 34, props: { fill: '#000000a6' } });
    if (s === 'Locked') { doc.set(img, { opacity: 0.25 }); icon(doc, dir, 'lock', f, 17, 31, { size: 18, color: c['text-dim'] }); }
    else {
      if (s === 'Short') doc.set(img, { opacity: 0.4 });
      T('number', '120K', { parent: f, name: 'Price', x: 0, y: 34, width: TS, size: 11, color: s === 'Short' ? c.alert : c.accent, props: { textAlignHorizontal: 'center' } });
    }
    return f;
  });
  lib.buyTile = doc.variants('Tile/Build', tiles);
  doc.set(lib.buyTile, { x: 48, y: 526 });
  const actionTile = (name, ic, text, states, x) => {
    const fs = states.map((s, i) => {
      const active = s === 'Active';
      const f = tileFrame(`State=${s}`, x + i * 64, 610, { active, dim: s === 'Disabled' });
      icon(doc, dir, typeof ic === 'object' ? ic[s] : ic, f, 15, 6, { size: 22, color: active ? c['on-accent'] : c.text });
      T('label', typeof text === 'object' ? text[s] : text, { parent: f, x: 0, y: 34, width: TS, size: 9, color: active ? c['on-accent'] : c['text-dim'], props: { textAlignHorizontal: 'center' } });
      return f;
    });
    const set = doc.variants(name, fs); doc.set(set, { x, y: 610 }); return set;
  };
  lib.repair = actionTile('Tile/Repair', 'repair', 'Repair', ['Default', 'Disabled'], 48);
  lib.auto = actionTile('Tile/Automatic', 'auto', 'Auto', ['Default', 'Active'], 192);
  // the Scorpion's own two (src/ui/options_bar.js): Deploy, a toggle that reads Fold when on, and Fire, on while aiming
  lib.deploy = actionTile('Tile/Deploy', { Default: 'deploy', Active: 'fold' }, { Default: 'Deploy', Active: 'Fold' }, ['Default', 'Active'], 480);
  lib.fire = actionTile('Tile/Fire', 'target', 'Fire', ['Default', 'Active'], 624);
  // the Workshop's own (src/ui/options_bar.js): Upgrade at level 1, Rocket rack at level 2; the price under the icon, dimmed while short
  lib.upgrade = actionTile('Tile/Upgrade', 'upgrade', '200K', ['Default', 'Disabled'], 336);
  lib.rack = actionTile('Tile/Rocket rack', 'rack', '200K', ['Default', 'Disabled'], 768);

  // ---- Health bar: Side
  label('Health bar · above a unit', 480, 500);
  const hb = ['You', 'Enemy'].map((s, i) => {
    const f = frame(`Side=${s}`, 480 + i * 80, 530, { width: 32, height: 4, fill: '#0b0d0e', stroke: '#000000', strokeWeight: 1, clip: true });
    doc.rect({ parent: f, x: 0, y: 0, width: 22, height: 4, props: { fill: s === 'You' ? c.you : c.enemy } });
    return f;
  });
  lib.health = doc.variants('Health bar', hb);
  doc.set(lib.health, { x: 480, y: 530 });

  // ---- Toggle, slider, segmented control
  label('Toggle · slider · segmented control', 720, 500);
  const tg = ['On', 'Off'].map((s, i) => {
    const on = s === 'On';
    const f = frame(`Value=${s}`, 720 + i * 80, 526, { width: 52, height: 28, cornerRadius: dir.id === 'c' ? 14 : dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: on ? c.accent : dark ? '#ffffff14' : '#16161614', stroke: on ? 'none' : dark ? c.line : '#161616', strokeWeight: 1 });
    doc.rect({ parent: f, x: on ? 27 : 3, y: 3, width: 22, height: 22, props: { fill: on ? c['on-accent'] : c['text-dim'], cornerRadius: dir.id === 'c' ? 11 : dir.id === 'b' ? 3 : 0 } });
    return f;
  });
  lib.toggle = doc.variants('Toggle', tg);
  doc.set(lib.toggle, { x: 720, y: 526 });
  const sl = doc.frame({ parent: board, name: 'Slider', x: 900, y: 526, width: 220, height: 28, props: { fill: 'none' } });
  doc.rect({ parent: sl, x: 0, y: 12, width: 220, height: 4, props: { fill: dark ? '#ffffff26' : '#16161633' } });
  doc.rect({ parent: sl, x: 0, y: 12, width: 150, height: 4, props: { fill: c.accent } });
  if (dir.id === 'a') doc.rect({ parent: sl, x: 147, y: 4, width: 6, height: 20, props: { fill: c.text } });
  else if (dir.id === 'b') doc.rect({ parent: sl, x: 140, y: 3, width: 20, height: 22, props: { fill: '#3a3f45', stroke: '#000000', strokeWeight: 1.5, cornerRadius: 4, cornerStyle: 'chamfer' } });
  else doc.ellipse({ parent: sl, x: 141, y: 5, width: 18, height: 18, props: { fill: c['panel-solid'], stroke: '#161616', strokeWeight: 1.5 } });
  lib.slider = doc.component('Slider', sl);
  const sg = frame('Segmented', 1160, 526, { layout: 'horizontal', gap: dir.id === 'a' ? 0 : 2, padding: dir.id === 'a' ? 0 : 3, height: 36, sizingH: 'hug', sizingV: 'fixed',
    fill: dir.id === 'c' ? 'none' : dark ? '#00000066' : 'none', stroke: dir.id === 'c' ? '#161616' : c.line, strokeWeight: 1, cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round' });
  ['Low', 'Medium', 'High'].forEach((s, i) => {
    const on = i === 2;
    const seg = doc.frame({ parent: sg, name: s, props: { layout: 'horizontal', padding: [0, 14, 0, 14], mainAlign: 'center', crossAlign: 'center', sizingH: 'hug', sizingV: 'fill',
      fill: on ? (dir.id === 'c' ? '#161616' : dir.id === 'b' ? c.accent : c.raised) : 'none', cornerRadius: dir.id === 'b' ? 3 : 0 } });
    T('label', s, { parent: seg, color: on ? (dir.id === 'c' ? '#ece7dc' : dir.id === 'b' ? c['on-accent'] : c.accent) : c['text-dim'] });
  });
  lib.segmented = doc.component('Segmented control', sg);

  // ---- Banner (objective / event)
  label('Banner · match start and events', 48, 700);
  const bn = doc.frame({ parent: board, name: 'Banner', x: 48, y: 726, width: 380, height: 74, props: { fill: 'none', clip: false } });
  panel(doc, dir, bn, 0, 0, 380, 74, { name: 'Ground' });
  doc.rect({ parent: bn, x: dir.id === 'b' ? 0 : 0, y: 0, width: 4, height: 74, props: { fill: c.you } });
  T(dir.id === 'c' ? 'display' : 'display', dir.id === 'c' ? 'Green holds the west bay' : 'Green · West bay', { parent: bn, x: 22, y: 12, size: dir.id === 'b' ? 26 : dir.id === 'c' ? 20 : 18 });
  T('text', 'Destroy the enemy HQ and Workshop.', { parent: bn, x: 22, y: dir.id === 'b' ? 44 : 42, color: c['text-dim'] });
  lib.banner = doc.component('Banner', bn);

  // ---- Stat row
  label('Stat row · end card', 480, 700);
  const sr = doc.frame({ parent: board, name: 'Stat row', x: 480, y: 726, width: 360, height: 32, props: { fill: 'none' } });
  doc.rect({ parent: sr, x: 0, y: 31, width: 360, height: 1, props: { fill: c.line } });
  T('text', 'Tanks destroyed', { parent: sr, x: 0, y: 7 });
  T('number', '12', { parent: sr, x: 236, y: 5, size: 18, color: c['you-ink'] });
  T('number', '7', { parent: sr, x: 316, y: 5, size: 18, color: c['enemy-ink'] });
  lib.statRow = doc.component('Stat row', sr);

  // ---- Island card
  label('Island card · start screen', 900, 700);
  const ic = doc.frame({ parent: board, name: 'Island card', x: 900, y: 726, width: 300, height: 170, props: { fill: dir.id === 'c' ? c['panel-solid'] : '#0b0f10', stroke: dir.id === 'b' ? '#000000' : c.line, strokeWeight: 1, clip: true,
    cornerRadius: dir.radius.chip, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round' } });
  const pic = doc.image(doc.asset('../../assets/levels/island_03.jpg'), { parent: ic, x: 0, y: 0, width: 300, height: 104, name: 'Picture' });
  if (dir.id === 'c') doc.step('image.adjust', { ids: [doc.ref(pic)], preset: 'blackAndWhite' });
  T(dir.id === 'a' ? 'label' : 'display', 'Tableland', { parent: ic, x: 12, y: 112, size: dir.id === 'a' ? 13 : dir.id === 'b' ? 22 : 20 });
  T('text', 'Three roads meet at the plateau · up to 15 min', { parent: ic, x: 12, y: 140, size: 12, color: c['text-dim'] });
  if (dir.id === 'a') brackets(doc, dir, ic, 300, 170, { arm: 8 });
  lib.islandCard = doc.component('Island card', ic);

  // ---- Loading bar
  label('Loading bar', 1240, 700);
  const lb = doc.frame({ parent: board, name: 'Loading bar', x: 1240, y: 726, width: 300, height: 40, props: { fill: 'none' } });
  if (dir.id === 'a') {
    for (let i = 0; i < 24; i++) doc.rect({ parent: lb, x: i * 12.5, y: 0, width: 9, height: 10, props: { fill: i < 15 ? c.accent : '#ffffff1a' } });
  } else if (dir.id === 'b') {
    doc.rect({ parent: lb, x: 0, y: 0, width: 300, height: 10, props: { fill: '#000000', cornerRadius: 2 } });
    doc.rect({ parent: lb, x: 2, y: 2, width: 180, height: 6, props: { fills: [{ type: 'linearGradient', stops: [shade(c.accent, -0.3), c.accent] }] } });
  } else {
    doc.rect({ parent: lb, x: 0, y: 4, width: 300, height: 1, props: { fill: '#161616' } });
    doc.rect({ parent: lb, x: 0, y: 2, width: 186, height: 5, props: { fill: '#161616' } });
  }
  T('number', '62%', { parent: lb, x: 0, y: 18, size: 12, color: c['text-dim'] });
  lib.loadingBar = doc.component('Loading bar', lb);

  // ---- Usage notes
  doc.text(dir, 'text', [
    `Side colours: you ${c.you}, enemy ${c.enemy} (src/ui/sides.js). ${dir.id === 'c' ? `On paper they are drawn darker as ink (${c['you-ink']}, ${c['enemy-ink']}) to reach 4.5:1.` : 'They read on the dark panels as they are.'}`,
    'Every touch target is at least 44 px. Pressed answers within a frame. Disabled keeps its label legible and says why next to it.',
  ].join('\n'), { parent: board, x: 48, y: 960, width: 900, color: c['text-dim'] });

  if (dir.id === 'b') unitPictureOptions(doc, dir);
  LIB[dir.id] = lib;
  return lib;
}

/** Owner, 10 December 2026: blue units on a blue-grey ground, then on a warm one: neither works. Four ways, side by side. */
function unitPictureOptions(doc, dir) {
  const c = dir.color;
  const board = doc.frame({ name: 'Unit picture · options', x: 0, y: 1120, width: 1600, height: 330, props: { fill: c.ground } });
  doc.text(dir, 'label', 'Unit picture · four options for the ground behind the unit (build tile 52 px, Tanks card)', { parent: board, x: 48, y: 24, color: c.accent });
  const opts = [
    ['1 · Light steel (chosen)', { fills: [{ type: 'linearGradient', stops: ['#c9c6bf', '#8e8b84'], from: [0.5, 0], to: [0.5, 1] }] }, 'The dark units stand out most; a light block in a dark HUD.'],
    ['2 · Black, lit floor', { fills: [{ type: 'radialGradient', stops: ['#3a3d41', '#0c0d0e'], from: [0.5, 0.85], to: [0.5, 1.6] }] }, 'Near black with a pool of light under the unit; quiet, the unit reads by its lit top.'],
    ['3 · Hazard yellow', { fill: c.accent }, 'The brand colour, as on app icon 2; loud, the selected state needs another sign.'],
    ['4 · No ground', { fill: 'none' }, 'The unit straight on the panel with a soft shadow; lightest, least to read.'],
  ];
  opts.forEach(([name, bg, note], i) => {
    const x = 48 + i * 385;
    doc.text(dir, 'label', name, { parent: board, x, y: 56, size: 11, color: c.text });
    // build tile
    for (const [j, pic] of ['units/light.png', 'units/heavy.png', 'units/artillery.png'].entries()) {
      const f = doc.frame({ parent: board, name: `${name}/tile ${j}`, x: x + j * 58, y: 80, width: 52, height: 52, props: { clip: true, cornerRadius: 4, cornerStyle: 'chamfer', stroke: j === 1 ? c.accent : '#00000099', strokeWeight: j === 1 ? 2 : 1, fill: '#2a2d31' } });
      if (bg.fill !== 'none') doc.set(f, bg);
      const im = doc.image(doc.asset(`../../assets/ui/${pic}`), { parent: f, x: -6, y: -4, width: 64, height: 40, mode: 'fit', name: 'Picture' });
      doc.step('image.adjust', { ids: [doc.ref(im)], filters: { exposure: 0.12, contrast: 0.2, shadows: 0.3, highlights: -0.2 } });
      doc.shadow(im, { y: 2, blur: 3, color: '#00000099' });
      doc.rect({ parent: f, x: 0, y: 34, width: 52, height: 18, props: { fill: '#000000b3' } });
      doc.text(dir, 'number', ['60K', '120K', '200K'][j], { parent: f, x: 0, y: 36, width: 52, size: 11, color: c.accent, props: { textAlignHorizontal: 'center' } });
    }
    // Tanks card picture
    const card = doc.frame({ parent: board, name: `${name}/card`, x, y: 150, width: 160, height: 120, props: { clip: true, cornerRadius: 6, cornerStyle: 'chamfer', stroke: '#000000', strokeWeight: 1, fills: [{ type: 'linearGradient', stops: ['#2b2f34', '#1e2124'], from: [0.5, 0], to: [0.5, 1] }] } });
    const pa = doc.frame({ parent: card, name: 'Picture', x: 0, y: 0, width: 160, height: 84, props: { fill: 'none', clip: true } });
    if (bg.fill !== 'none') doc.set(pa, bg);
    const im = doc.image(doc.asset('../../assets/ui/units/heavy.png'), { parent: pa, x: -4, y: 2, width: 168, height: 82, mode: 'fit', name: 'Unit' });
    doc.step('image.adjust', { ids: [doc.ref(im)], filters: { exposure: 0.12, contrast: 0.2, shadows: 0.3, highlights: -0.2 } });
    doc.shadow(im, { y: 3, blur: 5, color: '#000000a6' });
    doc.text(dir, 'display', 'Bison', { parent: card, x: 12, y: 88, size: 22 });
    doc.text(dir, 'text', note, { parent: board, x: x + 176, y: 150, width: 190, size: 12, color: c['text-dim'] });
  });
}
