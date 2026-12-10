// The components page of one direction: every piece the five screens use, as FigCraft components
// with variants. Returns the component (set) step names, which screens.mjs places as instances.
import { icon, panel, brackets, buttonProps, shade } from './skin.mjs';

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

  // ---- Icon button: State
  label('Icon button · 44 px', 720, 170);
  const ib = ['Default', 'Pressed'].map((s, i) => {
    const f = frame(`State=${s}`, 720 + i * 64, 196, { width: 44, height: 44, cornerRadius: dir.id === 'b' ? 6 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: s === 'Pressed' ? c.raised : dir.id === 'c' ? c['panel-solid'] : dir.id === 'b' ? '#24272b' : '#0b0f10cc', stroke: dir.id === 'b' ? '#000000' : c.line, strokeWeight: 1 });
    icon(doc, dir, 'menu', f, 10, 10, { size: 24 });
    if (dir.id === 'a') brackets(doc, dir, f, 44, 44, { arm: 6 });
    return f;
  });
  lib.iconButton = doc.variants('Icon button', ib);
  doc.set(lib.iconButton, { x: 720, y: 196 });

  // ---- Readout: money, income, units
  label('Readout · money, income, unit cap', 720, 280);
  const ro = frame('Readout', 720, 306, { layout: 'horizontal', gap: 10, padding: [0, 14, 0, 14], height: 40, sizingH: 'hug', sizingV: 'fixed', crossAlign: 'center',
    fill: dir.id === 'c' ? c['panel-solid'] : c.panel, stroke: dir.id === 'b' ? '#000000' : c.line, strokeWeight: 1, cornerRadius: dir.radius.chip, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round' });
  icon(doc, dir, 'supply', ro, 0, 0, { size: 18, color: c['text-dim'] });
  T('number', '201K', { parent: ro, size: 17 });
  T('number', '+2.5K/s', { parent: ro, size: 13, color: dir.id === 'c' ? '#2e6b2c' : '#9fd36a' });
  doc.rect({ parent: ro, width: 1, height: 20, props: { fill: c.line } });
  icon(doc, dir, 'unit', ro, 0, 0, { size: 18, color: c['text-dim'] });
  T('number', '3/8', { parent: ro, size: 17 });
  lib.readout = doc.component('Readout', ro);

  // ---- Match bar: clock, two side bars, labels
  label('Match bar · clock, damage to each side\'s buildings', 1080, 170);
  const mb = doc.frame({ parent: board, name: 'Match bar', x: 1080, y: 196, width: 360, height: 58, props: { fill: 'none', clip: false } });
  const mbp = panel(doc, dir, mb, 0, 0, 360, 58, { name: 'Ground' });
  const barY = 14;
  const bar = (x, side, w) => {
    doc.rect({ parent: mb, name: `bar/${side}/track`, x, y: barY, width: 120, height: 6, props: { fill: dark ? '#ffffff1a' : '#16161622', cornerRadius: dir.id === 'b' ? 1 : 0 } });
    doc.rect({ parent: mb, name: `bar/${side}`, x: side === 'you' ? x : x + 120 - w, y: barY, width: w, height: 6, props: { fill: c[`${side}-ink`] } });
  };
  bar(16, 'you', 96); bar(224, 'enemy', 70);
  icon(doc, dir, 'clock', mb, 148, 8, { size: 16, color: c['text-dim'] });
  T('number', '14:59', { parent: mb, x: 168, y: 4, size: 20 });
  T('label', 'You', { parent: mb, x: 16, y: 30, color: c['you-ink'] });
  const en = T('label', 'Enemy', { parent: mb, x: 300, y: 30, color: c['enemy-ink'] });
  doc.set(en, { textAlignHorizontal: 'right' });
  lib.matchBar = doc.component('Match bar', mb);

  // ---- Buy tile: State
  label('Buy tile · default, selected, locked', 48, 500);
  const units = [['tank_heavy.png', 'Bison', '120K']];
  const tiles = ['Default', 'Selected', 'Locked'].map((s, i) => {
    const sel = s === 'Selected', locked = s === 'Locked';
    const f = frame(`State=${s}`, 48 + i * 116, 526, { width: 96, height: 96, clip: true, cornerRadius: dir.radius.chip, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round',
      fill: dir.id === 'c' ? (sel ? '#161616' : c['panel-solid']) : sel ? c.raised : dir.id === 'b' ? '#24272b' : '#0b0f10d9',
      stroke: sel ? c.accent : dir.id === 'b' ? '#000000' : c.line, strokeWeight: sel ? 2 : 1 });
    const img = doc.image(doc.asset('../../assets/ui/' + units[0][0]), { parent: f, x: 8, y: 2, width: 80, height: 54, mode: 'fit', name: 'Picture' });
    if (locked) doc.set(img, { opacity: 0.25 });
    const ink = dir.id === 'c' && sel ? '#ece7dc' : c.text;
    T(dir.id === 'b' ? 'display' : 'label', units[0][1], { parent: f, x: 8, y: 56, size: dir.id === 'b' ? 17 : 11, color: locked ? c['text-dim'] : ink });
    T('number', locked ? 'Needs Workshop' : units[0][2], { parent: f, x: 8, y: 75, size: locked ? 9 : 13, color: locked ? c['text-dim'] : dir.id === 'c' && sel ? '#ece7dc' : c.accent });
    if (dir.id === 'a' && sel) brackets(doc, dir, f, 96, 96, { arm: 8 });
    return f;
  });
  lib.buyTile = doc.variants('Buy tile', tiles);
  doc.set(lib.buyTile, { x: 48, y: 526 });

  // ---- Health bar: Side
  label('Health bar · above a unit', 480, 500);
  const hb = ['You', 'Enemy'].map((s, i) => {
    const f = frame(`Side=${s}`, 480 + i * 80, 530, { width: 44, height: 6, fill: '#0b0d0e', stroke: '#000000', strokeWeight: 1, clip: true });
    doc.rect({ parent: f, x: 0, y: 0, width: 30, height: 6, props: { fill: s === 'You' ? c.you : c.enemy } });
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
