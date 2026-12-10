// The components page of one direction: every piece the five screens use, as FigCraft components
// with variants. Returns the component (set) step names, which screens.mjs places as instances.
import { icon, panel, brackets, buttonProps, shade, hudSurface, hudProps, HUD_H } from './skin.mjs';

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

  // ---- HUD: one height (HUD_H), one corner, one material for every bar
  label(`HUD bars · all ${HUD_H} px high, one corner, one material · touch area 44 px`, 720, 170);
  const iconBtn = (name, ic, states, x, y) => {
    const fs = states.map((s, i) => {
      const active = s === 'Active', pressed = s === 'Pressed', disabled = s === 'Disabled';
      const f = frame(`State=${s}`, x + i * (HUD_H + 10), y, hudProps(dir, { width: HUD_H, sizingH: 'fixed',
        ...(active ? { fill: c.accent, stroke: dir.id === 'b' ? '#000000' : c.accent } : pressed ? { fill: c.raised } : {}), opacity: disabled ? 0.45 : 1 }));
      if (!active && !pressed) hudSurface(doc, dir, f);
      icon(doc, dir, ic, f, 7, 7, { size: 22, color: active ? c['on-accent'] : c.text });
      if (dir.id === 'a' && !active) brackets(doc, dir, f, HUD_H, HUD_H, { arm: 5 });
      return f;
    });
    return doc.variants(name, fs);
  };
  lib.iconButton = iconBtn('Icon button/Menu', 'menu', ['Default', 'Pressed'], 720, 196);
  lib.repair = iconBtn('Action/Repair', 'repair', ['Default', 'Pressed', 'Disabled'], 860, 196);
  lib.auto = iconBtn('Action/Automatic', 'auto', ['Default', 'Active'], 1040, 196);

  // Readout: money, income, unit cap
  const ro = frame('Readout', 720, 256, hudProps(dir, { layout: 'horizontal', gap: 8, padding: [0, 12, 0, 12], sizingH: 'hug', crossAlign: 'center' }));
  hudSurface(doc, dir, ro);
  icon(doc, dir, 'supply', ro, 0, 0, { size: 16, color: c['text-dim'] });
  T('number', '201K', { parent: ro, size: 15 });
  T('number', '+2.5K/s', { parent: ro, size: 12, color: dir.id === 'c' ? '#2e6b2c' : '#9fd36a' });
  doc.rect({ parent: ro, width: 1, height: 18, props: { fill: dir.id === 'b' ? '#00000099' : c.line } });
  icon(doc, dir, 'unit', ro, 0, 0, { size: 16, color: c['text-dim'] });
  T('number', '3/8', { parent: ro, size: 15 });
  lib.readout = doc.component('Readout', ro);

  // Avatar: the player's picture, ringed in their side colour
  const avatarSet = ['You', 'Enemy'].map((side, i) => {
    const f = frame(`Side=${side}`, 1320 + i * 40, 196, { width: 28, height: 28, clip: true, cornerRadius: dir.id === 'b' ? 4 : dir.id === 'c' ? 0 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: '#000000', stroke: c[side === 'You' ? 'you-ink' : 'enemy-ink'], strokeWeight: 2, strokeAlign: 'inside' });
    doc.image(doc.asset(`img/avatar-${side === 'You' ? 1 : 3}.jpg`), { parent: f, x: 0, y: 0, width: 28, height: 28, mode: 'fill', name: 'Picture' });
    return f;
  });
  lib.avatar = doc.variants('Avatar', avatarSet);
  doc.set(lib.avatar, { x: 1320, y: 196 });

  // Match bar: one row: your avatar and name, your bar, the clock, their bar, their name and avatar
  const MW = 440;
  const mb = frame('Match bar', 1000, 256, hudProps(dir, { width: MW, sizingH: 'fixed' }));
  hudSurface(doc, dir, mb);
  const by = (HUD_H - 5) / 2;
  const sideBar = (x, side, w) => {
    doc.rect({ parent: mb, name: `bar/${side}/track`, x, y: by, width: 64, height: 5, props: { fill: dark ? '#00000080' : '#16161622' } });
    doc.rect({ parent: mb, name: `bar/${side}`, x: side === 'you' ? x : x + 64 - w, y: by, width: w, height: 5, props: { fill: c[`${side}-ink`] } });
  };
  const av = (side, x) => {
    const f = doc.frame({ parent: mb, name: `Avatar/${side}`, x, y: 4, width: 28, height: 28, props: { clip: true, cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: '#000000', stroke: c[`${side}-ink`], strokeWeight: 2, strokeAlign: 'inside' } });
    doc.image(doc.asset(`img/avatar-${side === 'you' ? 1 : 3}.jpg`), { parent: f, x: 0, y: 0, width: 28, height: 28, mode: 'fill', name: `Picture/${side}` });
  };
  av('you', 4);
  T('label', 'Marten', { parent: mb, name: 'Name/you', x: 38, y: 11, width: 76, size: 12, case: 'original', tracking: '0%', color: c.text });
  sideBar(116, 'you', 50);
  T('number', '14:59', { parent: mb, x: 0, y: 8, width: MW, size: 16, props: { textAlignHorizontal: 'center' } });
  sideBar(MW - 116 - 64, 'enemy', 36);
  T('label', 'Kestrel_77', { parent: mb, name: 'Name/enemy', x: MW - 38 - 76, y: 11, width: 76, size: 12, case: 'original', tracking: '0%', color: c.text, props: { textAlignHorizontal: 'right' } });
  av('enemy', MW - 4 - 28);
  lib.matchBar = doc.component('Match bar', mb);

  // Selection chip: how many units the actions apply to
  const sc = frame('Selection', 1320, 256, hudProps(dir, { layout: 'horizontal', gap: 6, padding: [0, 10, 0, 10], sizingH: 'hug', crossAlign: 'center' }));
  hudSurface(doc, dir, sc);
  icon(doc, dir, 'unit', sc, 0, 0, { size: 16, color: c['you-ink'] });
  T('number', '3', { parent: sc, size: 15 });
  lib.selection = doc.component('Selection', sc);

  // ---- Buy tile 64 px: picture and price; the name is its accessible label
  label('Buy tile · 64 px · default, selected, locked', 48, 500);
  const tiles = ['Default', 'Selected', 'Locked'].map((s, i) => {
    const sel = s === 'Selected', locked = s === 'Locked';
    const f = frame(`State=${s}`, 48 + i * 80, 526, { width: 64, height: 64, clip: true, cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: dir.id === 'c' ? (sel ? '#161616' : c['panel-solid']) : sel ? c.raised : '#00000059',
      stroke: sel ? c.accent : dir.id === 'b' ? '#00000099' : c.line, strokeWeight: sel ? 2 : 1 });
    const img = doc.image(doc.asset('../../assets/ui/tank_heavy.png'), { parent: f, x: 4, y: 3, width: 56, height: 38, mode: 'fit', name: 'Picture' });
    if (locked) { doc.set(img, { opacity: 0.25 }); icon(doc, dir, 'lock', f, 22, 40, { size: 20, color: c['text-dim'] }); }
    else T('number', '120K', { parent: f, x: 0, y: 44, width: 64, size: 12, color: dir.id === 'c' && sel ? '#ece7dc' : c.accent, props: { textAlignHorizontal: 'center' } });
    if (dir.id === 'a' && sel) brackets(doc, dir, f, 64, 64, { arm: 6 });
    return f;
  });
  lib.buyTile = doc.variants('Buy tile', tiles);
  doc.set(lib.buyTile, { x: 48, y: 526 });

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

  LIB[dir.id] = lib;
  return lib;
}
