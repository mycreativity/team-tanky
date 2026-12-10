// The atoms page of one direction: tokens as FigCraft variables (DTCG import), then the colour,
// type, spacing, shape, elevation, icon and mark specimens, each bound to its variable.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { contrast } from './doc.mjs';
import { ICONS, icon, panel, mark, wordmark } from './skin.mjs';

const ISLAND = { light: '#9c937b', dark: '#181b16' }; // the island's 98th and 2nd percentile ground (task 10)

export function tokens(dir) {
  const color = {};
  for (const [k, v] of Object.entries(dir.color)) color[k] = { $value: v };
  const t = {
    color: { $type: 'color', ...color },
    radius: { $type: 'dimension', ...Object.fromEntries(Object.entries(dir.radius).map(([k, v]) => [k, { $value: `${v}px` }])) },
    space: { $type: 'dimension', ...Object.fromEntries([4, 8, 12, 16, 24, 32].map((v, i) => [String(i + 1), { $value: `${v}px` }])) },
    size: { $type: 'dimension', ...Object.fromEntries(Object.entries(dir.scale).map(([k, v]) => [k, { $value: `${v}px` }])), touch: { $value: '44px' } },
    font: { $type: 'fontFamily', ...Object.fromEntries(Object.entries(dir.font).map(([k, f]) => [k, { $value: f.family }])) },
  };
  return { [`${dir.id.toUpperCase()} ${dir.name}`]: t };
}

export function atomsPage(doc, dir) {
  const c = dir.color;
  const dark = dir.id !== 'c';
  mkdirSync(join(doc.root, 'tokens'), { recursive: true });
  const file = join(doc.root, 'tokens', `${dir.id}-${dir.name.toLowerCase().replace(/\s+/g, '-')}.tokens.json`);
  writeFileSync(file, JSON.stringify(tokens(dir), null, 2));
  doc.step('variable.import', { variables: file });
  const v = (name) => `${dir.id.toUpperCase()} ${dir.name}/color/${name}`;

  const W = 1600;
  const board = doc.frame({ name: `${dir.name} · Atoms`, x: 0, y: 0, width: W, height: dir.id === 'b' ? 1990 : 1500, props: { fill: c.ground } });
  const ink = dark ? c.text : c.text;
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · Atoms`, { parent: board, x: 48, y: 40, color: c.accent });
  doc.text(dir, 'display', dir.name, { parent: board, x: 48, y: 60, size: 56, color: ink });
  doc.text(dir, 'text', dir.idea, { parent: board, x: 48, y: 136, width: 760, size: 16, color: c['text-dim'] });
  wordmark(doc, dir, board, 1000, 48, { size: 1.15, onLight: dir.id === 'c' });
  mark(doc, dir, board, 1440, 40, 112, { onLight: dir.id === 'c' });

  // Colour
  const section = (title, y) => {
    doc.rect({ parent: board, x: 48, y: y - 18, width: W - 96, height: 1, props: { fill: dark ? '#ffffff1f' : '#16161640' } });
    doc.text(dir, 'label', title, { parent: board, x: 48, y, color: c['text-dim'] });
  };
  section('Colour · contrast against the panel and the island\'s light / dark ground', 240);
  const ground = c['panel-solid'];
  const names = ['ground', 'panel-solid', 'raised', 'text', 'text-dim', 'accent', 'on-accent', 'alert', 'you', 'enemy', 'you-ink', 'enemy-ink'];
  names.forEach((k, i) => {
    const x = 48 + i * 125;
    const hex = c[k].slice(0, 7);
    const sw = doc.rect({ parent: board, name: `color/${k}`, x, y: 270, width: 112, height: 84, props: { fill: hex, stroke: dark ? '#ffffff26' : '#16161633', strokeWeight: 1, cornerRadius: dir.radius.chip } });
    doc.step('variable.bind', { ids: [doc.ref(sw)], field: 'fill', variable: v(k) });
    doc.text(dir, 'label', k, { parent: board, x, y: 362, color: ink });
    doc.text(dir, 'number', hex.toUpperCase(), { parent: board, x, y: 380, size: 12, color: c['text-dim'] });
    const cr = (a) => contrast(hex, a).toFixed(1);
    doc.text(dir, 'number', `${cr(ground)} panel`, { parent: board, x, y: 398, size: 11, color: c['text-dim'] });
    doc.text(dir, 'number', `${cr(ISLAND.light)} / ${cr(ISLAND.dark)} isl.`, { parent: board, x, y: 414, size: 11, color: c['text-dim'] });
  });

  // Type
  section('Type', 470);
  const roles = [
    ['display', `${dir.font.display.family} ${dir.font.display.weight}`, dir.voice.win],
    ['title', `${dir.font.display.family} ${dir.font.display.weight}`, dir.voice.play],
    ['text', `${dir.font.text.family} ${dir.font.text.weight}`, 'Destroy the enemy HQ and Workshop. Salvage wrecks for money.'],
    ['label', `${dir.font.label.family} ${dir.font.label.weight}`, 'Tanks destroyed · Salvage earned'],
    ['number', `${dir.font.number.family} ${dir.font.number.weight}`, '14:59  201K  +2.5K/s  3/8'],
  ];
  let ty = 500;
  for (const [role, spec, sample] of roles) {
    const fontRole = role === 'title' ? 'display' : role;
    doc.text(dir, 'label', `${role} · ${dir.scale[role === 'text' ? 'body' : role]} px`, { parent: board, x: 48, y: ty + 6, color: c['text-dim'], size: 10 });
    doc.text(dir, 'label', spec, { parent: board, x: 48, y: ty + 22, color: c['text-dim'], size: 9, tracking: '4%' });
    doc.text(dir, fontRole, sample, { parent: board, x: 300, y: ty, size: dir.scale[role === 'text' ? 'body' : role] * (role === 'display' ? 1 : 1.0), color: ink });
    ty += role === 'display' ? 76 : 48;
  }

  // Spacing and shape
  section('Spacing · shape · elevation', 800);
  [4, 8, 12, 16, 24, 32].forEach((s, i) => {
    doc.rect({ parent: board, x: 48 + i * 60, y: 870 - s, width: 40, height: s, props: { fill: c.accent } });
    doc.text(dir, 'number', String(s), { parent: board, x: 48 + i * 60, y: 878, size: 12, color: c['text-dim'] });
  });
  panel(doc, dir, board, 460, 830, 260, 120, { name: 'Panel sample' });
  panel(doc, dir, board, 750, 830, 260, 120, { name: 'Panel sample solid', solid: true });
  doc.text(dir, 'text', `Panel radius ${dir.radius.panel} · button ${dir.radius.button} · chip ${dir.radius.chip}\nTouch target 44 px`, { parent: board, x: 1040, y: 840, width: 380, color: c['text-dim'] });

  // Icons
  section('Icons · ' + dir.icon, 1010);
  Object.keys(ICONS).forEach((name, i) => {
    icon(doc, dir, name, board, 48 + i * 72, 1040, { size: 32 });
    doc.text(dir, 'label', name, { parent: board, x: 48 + i * 72, y: 1082, size: 9, color: c['text-dim'] });
  });

  // Mark
  section('Mark at 180 and 32 px, on dark and light', 1140);
  const darkBox = doc.frame({ parent: board, name: 'On dark', x: 48, y: 1170, width: 520, height: 230, props: { fill: '#0d0e10' } });
  mark(doc, dir, darkBox, 24, 25, 180);
  mark(doc, dir, darkBox, 230, 99, 32);
  wordmark(doc, dir, darkBox, 290, 90, { size: 0.7 });
  const lightBox = doc.frame({ parent: board, name: 'On light', x: 600, y: 1170, width: 520, height: 230, props: { fill: '#ece7dc' } });
  mark(doc, dir, lightBox, 24, 25, 180, { onLight: true });
  mark(doc, dir, lightBox, 230, 99, 32, { onLight: true });
  wordmark(doc, dir, lightBox, 290, 90, { size: 0.7, onLight: true });
  doc.text(dir, 'text', `Motion: ${dir.motion}`, { parent: board, x: 1160, y: 1180, width: 390, color: c['text-dim'] });
  doc.text(dir, 'text', `Voice: “${dir.voice.play}”, “${dir.voice.waiting}”, “${dir.voice.win}” / “${dir.voice.lose}”, “${dir.voice.loading}”. Tagline: ${dir.voice.tagline}`, { parent: board, x: 1160, y: 1270, width: 390, color: c['text-dim'] });

  // App icon concepts (B): generated, cut from img/raw/appicon-sheet.png; shown masked as a phone would
  if (dir.id === 'b') {
    section('App icon · four concepts, at 120 px and 48 px with the phone mask', 1440);
    ['Smoke', 'Silhouette', 'Top down', 'Badge'].forEach((name, i) => {
      const x = 48 + i * 220;
      const big = doc.frame({ parent: board, name: `App icon/${name}`, x, y: 1476, width: 120, height: 120, props: { clip: true, cornerRadius: 27, fill: '#000000' } });
      doc.image(doc.asset(`img/appicon-${i + 1}.jpg`), { parent: big, x: 0, y: 0, width: 120, height: 120, mode: 'fill', name: 'Picture' });
      const small = doc.frame({ parent: board, name: `App icon/${name}/48`, x: x + 136, y: 1548, width: 48, height: 48, props: { clip: true, cornerRadius: 11, fill: '#000000' } });
      doc.image(doc.asset(`img/appicon-${i + 1}.jpg`), { parent: small, x: 0, y: 0, width: 48, height: 48, mode: 'fill', name: 'Picture' });
      doc.text(dir, 'label', `${i + 1} · ${name}`, { parent: board, x, y: 1610, size: 10, color: c['text-dim'] });
    });
    // 5: the chosen one, drawn as vectors: the traced silhouette of concept 2 on yellow (owner: simple, reads as a tank)
    {
      const x = 48 + 4 * 220;
      const big = doc.frame({ parent: board, name: 'App icon/Mark', x, y: 1476, width: 120, height: 120, props: { clip: true, cornerRadius: 27, fills: [{ type: 'linearGradient', stops: ['#33373c', '#1b1d20'], from: [0.5, 0], to: [0.5, 1] }] } });
      mark(doc, dir, big, 14, 14, 92);
      const small = doc.frame({ parent: board, name: 'App icon/Mark/48', x: x + 136, y: 1548, width: 48, height: 48, props: { clip: true, cornerRadius: 11, fills: [{ type: 'linearGradient', stops: ['#33373c', '#1b1d20'], from: [0.5, 0], to: [0.5, 1] }] } });
      mark(doc, dir, small, 5, 5, 38);
      doc.text(dir, 'label', '5 · Silhouette mark (chosen, vector)', { parent: board, x, y: 1610, size: 10, color: c.accent });
    }
    section('Avatars · rounds 2 and 3 (in use, 18 characters) and round 1 (too alike), at 56 and 28 px', 1650);
    const row = (prefix, count, y) => { for (let n = 1; n <= count; n++) {
      for (const [px, dx, dy] of [[56, 0, 0], [28, 0, 64]]) {
        const f = doc.frame({ parent: board, name: `${prefix}-${n}/${px}`, x: 48 + (n - 1) * 76 + dx, y: y + dy, width: px, height: px, props: { clip: true, cornerRadius: px / 9, cornerStyle: 'chamfer', fill: '#000000' } });
        doc.image(doc.asset(`img/${prefix}-${n}.jpg`), { parent: f, x: 0, y: 0, width: px, height: px, mode: 'fill', name: 'Picture' });
      }
    } };
    row('avatar2', 9, 1686);
    row('avatar3', 9, 1786);
    row('avatar', 6, 1886);
  }
}
