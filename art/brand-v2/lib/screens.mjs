// The five screens of one direction at the phone's size (844 x 390), over real screenshots of the
// game, built from instances of the direction's components (components.mjs runs first).
import { LIB, AVATAR } from './components.mjs';
import { icon, panel, brackets, mark, wordmark, hudSurface, hudProps, dockProps, HUD_H } from './skin.mjs';

const SW = 844, SH = 390;
// Where generated key art will go once it exists (art/brand-v2/img/<id>-keyart.jpg); until then the screenshot.
import { existsSync } from 'node:fs';
import { settingsSheet, debugSheet, SETTINGS_TABS } from './sheets.mjs';

export function screensPage(doc, dir) {
  const c = dir.color;
  const lib = LIB[dir.id];
  const dark = dir.id !== 'c';
  const img = (f) => doc.asset(`img/${f}`);
  const keyart = existsSync(img(`${dir.id}-keyart.jpg`)) ? img(`${dir.id}-keyart.jpg`) : null;
  const board = doc.frame({ name: `${dir.name} · Screens`, x: 0, y: 0, width: 48 * 2 + SW * 2 + 40, height: 48 + (dir.id === 'b' ? 6 : 3) * (SH + 80) + 40, props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · Screens at 844 × 390`, { parent: board, x: 48, y: 24, color: c.accent });
  // owner, 10 December 2026: the start screen picks its key art at random, each time it opens
  if (dir.id === 'b') {
    const pool = doc.frame({ name: 'Start key art pool', x: 0, y: 48 + 6 * (SH + 80) + 80, width: 48 * 2 + SW * 2 + 40, height: 300, props: { fill: c.ground } });
    doc.text(dir, 'label', 'Start key art pool · one at random each time the start screen opens; every picture keeps its left 40 % calm', { parent: pool, x: 48, y: 24, color: c.accent });
    ['b-keyart', 'a-keyart', 'keyart-convoy', 'keyart-scorpion', 'keyart-salvage'].forEach((n, i) => {
      const f = doc.frame({ parent: pool, name: n, x: 48 + i * 348, y: 56, width: 332, height: 141, props: { fill: '#000000', clip: true } });
      doc.image(img(`${n}.jpg`), { parent: f, x: 0, y: 0, width: 332, height: 141, name: 'Key art' });
      doc.rect({ parent: f, x: 0, y: 0, width: 332, height: 141, props: { fills: [{ type: 'linearGradient', stops: ['#000000f0', '#00000000'], from: [0, 0.5], to: [0.65, 0.5] }] } });
      mark(doc, dir, f, 14, 14, 24);
      wordmark(doc, dir, f, 13, 42, { size: 0.4 });
      doc.text(dir, 'label', n.replace('keyart-', '').replace('-keyart', ' (art ' + n[0].toUpperCase() + ')'), { parent: pool, x: 48 + i * 348, y: 206, size: 10, color: c['text-dim'] });
    });
  }
  if (dir.id === 'b') doc.text(dir, 'text', 'Start screen: its key art is drawn at random from the pool of five (the strip below this page) each time the screen opens. Every picture keeps its left 40 % calm and dark, so the logo and menu sit the same on all of them. Loading shows the real level you are about to fight on.', { parent: board, x: 48 + SW + 40, y: 18, width: SW, size: 12, color: c['text-dim'] });
  const T = (role, s, o) => doc.text(dir, role, s, o);
  const slots = [[48, 80], [48 + SW + 40, 80], [48, 80 + SH + 80], [48 + SW + 40, 80 + SH + 80], [48, 80 + 2 * (SH + 80)], [48 + SW + 40, 80 + 2 * (SH + 80)],
    [48, 80 + 3 * (SH + 80)], [48 + SW + 40, 80 + 3 * (SH + 80)], [48, 80 + 4 * (SH + 80)], [48 + SW + 40, 80 + 4 * (SH + 80)], [48, 80 + 5 * (SH + 80)], [48 + SW + 40, 80 + 5 * (SH + 80)]];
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

  // ---------------------------------------------------------------- Waiting for an opponent (B)
  // src/ui/play_overlay.js 'waiting': "Finding you an opponent…" over a progress mark that moves without filling (it tells nothing
  // about when anyone joins), with the match's island. Behind it the island drifts, as on the start screen.
  if (dir.id === 'b') {
    const s = screen('Waiting for an opponent', img('bg-wide.jpg'), { dim: 0.55, slot: 10 });
    const W = 460, H = 300, X = (SW - W) / 2, Y = (SH - H) / 2;
    const card = panel(doc, dir, s, X, Y, W, H, { name: 'Waiting card', solid: true });
    // the island of this match: its picture as a strip along the top of the card
    const strip = doc.frame({ parent: card, name: 'Island', x: 0, y: 0, width: W, height: 64, props: { fill: '#000000', clip: true } });
    doc.image(doc.asset('../../assets/levels/island_03.jpg'), { parent: strip, x: 0, y: -60, width: W, height: W * 0.5, name: 'Island picture' });
    doc.rect({ parent: strip, x: 0, y: 0, width: W, height: 64, props: { fills: [{ type: 'linearGradient', stops: ['#00000000', '#000000cc'], from: [0.5, 0], to: [0.5, 1] }] } });
    T('label', 'Tableland · 1 v 1 · up to 15 min', { parent: strip, x: 24, y: 40, color: c.accent });
    // you, and the empty seat across from you
    doc.use(lib.avatar, card, 70, 86, { props: { Side: 'You', Size: 'L' } });
    T('label', 'Marten', { parent: card, x: 40, y: 164, width: 132, size: 13, case: 'original', tracking: '0%', color: c['you-ink'], props: { textAlignHorizontal: 'center' } });
    T('display', 'VS', { parent: card, x: 0, y: 102, width: W, size: 34, color: c['text-dim'], props: { textAlignHorizontal: 'center' } });
    const seat = doc.frame({ parent: card, name: 'Empty seat', x: W - 70 - 72, y: 86, width: 72, height: 72,
      props: { fill: '#ffffff08', stroke: c.accent, strokeWeight: 1.5, dashes: [6, 5], cornerRadius: 8, cornerStyle: 'chamfer' } });
    T('display', '?', { parent: seat, x: 0, y: 12, width: 72, size: 40, color: c.accent, props: { textAlignHorizontal: 'center' } });
    T('label', 'Searching', { parent: card, x: W - 70 - 72 - 30, y: 164, width: 132, size: 13, case: 'original', tracking: '0%', color: c['text-dim'], props: { textAlignHorizontal: 'center' } });
    // the progress mark: a yellow run that slides along the track and never fills it
    const track = doc.frame({ parent: card, name: 'Searching mark', x: 40, y: 204, width: W - 80, height: 6, props: { fill: '#ffffff14', clip: true, cornerRadius: 1 } });
    doc.rect({ parent: track, name: 'Run (slides, loops)', x: 150, y: 0, width: 90, height: 6, props: { fills: [{ type: 'linearGradient', stops: [`${c.accent}00`, c.accent, `${c.accent}00`], from: [0, 0.5], to: [1, 0.5] }] } });
    T('text', 'Finding you an opponent… the crowd is restless.', { parent: card, x: 0, y: 222, width: W, size: 14, color: c.text, props: { textAlignHorizontal: 'center' } });
    doc.use(lib.button, card, (W - 200) / 2, 248, { props: { Kind: 'Ghost', State: 'Default' }, texts: { Label: 'Play the computer instead' }, size: { width: 200, sizingH: 'fixed' } });
    doc.use(lib.profile, s, SW - 120, 0);
  }

  // ---------------------------------------------------------------- 2 Loading
  {
    const s = screen('Loading', dir.id === 'a' ? img('tex-contour.jpg') : dir.id === 'b' ? doc.asset('../../assets/levels/island_03.jpg') : img('tex-paper.jpg')); // B: the real level you are about to fight on
    if (dir.id === 'a') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#0a0d0ed9' } });
    if (dir.id === 'b') doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: '#000000b3' } });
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
    if (dir.id === 'b') settingsSheet(doc, dir, s, SW, SH, 'Sound'); else {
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
  } }

  // ---------------------------------------------------------------- 5 End card
  {
    const s = screen('End card', dir.id === 'b' ? img('end-victory.jpg') : img('bg-after.jpg'), { dim: dir.id === 'b' ? 0.2 : 0.35 });
    const card = panel(doc, dir, s, (SW - 420) / 2, dir.id === 'b' ? 14 : 24, 420, dir.id === 'b' ? 362 : 342, { name: 'End card', solid: true });
    T('label', 'Match result · 14:59', { parent: card, x: 28, y: 22, color: c['text-dim'] });
    T('display', dir.voice.win, { parent: card, x: 28, y: 40, size: dir.id === 'b' ? 56 : dir.id === 'c' ? 38 : 34, color: dir.id === 'a' ? c.accent : c.text });
    T('text', dir.id === 'b' ? 'The enemy is wiped out: nothing of theirs is left.' : 'Their HQ and Workshop are destroyed.', { parent: card, x: 28, y: dir.id === 'b' ? 104 : 92, color: c['text-dim'] });
    doc.use(lib.avatar, card, 28 + 236, dir.id === 'b' ? 136 : 118, { props: { Side: 'You', Size: 'S' } });
    doc.use(lib.avatar, card, 28 + 300, dir.id === 'b' ? 136 : 118, { props: { Side: 'Enemy', Size: 'S' } });
    (dir.id === 'b' ? ['Damage done', 'Tanks destroyed', 'Tanks lost'] : ['Tanks destroyed', 'Tanks lost', 'Salvage earned']).forEach((name, i) => doc.use(lib.statRow, card, 28, (dir.id === 'b' ? 172 : 150) + i * 34, { texts: { 'Tanks destroyed': name,
      ...(dir.id === 'b' ? (i === 0 ? { 12: '12.4K', 7: '7.9K' } : i === 2 ? { 12: '4', 7: '12' } : {}) : i === 1 ? { 12: '4', 7: '12' } : i === 2 ? { 12: '310K', 7: '95K' } : {}) } }));
    doc.use(lib.button, card, 28, dir.id === 'b' ? 294 : 274, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.rematch }, size: { width: 170, sizingH: 'fixed' } });
    doc.use(lib.button, card, 210, dir.id === 'b' ? 294 : 274, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: 'Main menu' }, size: { width: 170, sizingH: 'fixed' } });
  }
  if (dir.id === 'b') { // Defeat: the same card on the burning-HQ art, the clock's verdict
    const s = screen('End card · Defeat', img('end-defeat.jpg'), { dim: 0.2, slot: 9 });
    const card = panel(doc, dir, s, (SW - 420) / 2, 14, 420, 362, { name: 'End card', solid: true });
    T('label', 'Match result · 15:00', { parent: card, x: 28, y: 22, color: c['text-dim'] });
    T('display', dir.voice.lose, { parent: card, x: 28, y: 40, size: 56, color: c.alert });
    T('text', 'Time is up: they did more damage.', { parent: card, x: 28, y: 104, color: c['text-dim'] });
    doc.use(lib.avatar, card, 28 + 236, 136, { props: { Side: 'You', Size: 'S' } });
    doc.use(lib.avatar, card, 28 + 300, 136, { props: { Side: 'Enemy', Size: 'S' } });
    ['Damage done', 'Tanks destroyed', 'Tanks lost'].forEach((name, i) => doc.use(lib.statRow, card, 28, 172 + i * 34, { texts: { 'Tanks destroyed': name, ...(i === 0 ? { 12: '6.1K', 7: '8.3K' } : i === 1 ? { 12: '5', 7: '9' } : { 12: '9', 7: '5' }) } }));
    doc.use(lib.button, card, 28, 294, { props: { Kind: 'Primary', State: 'Default' }, texts: { Label: dir.voice.rematch }, size: { width: 170, sizingH: 'fixed' } });
    doc.use(lib.button, card, 210, 294, { props: { Kind: 'Secondary', State: 'Default' }, texts: { Label: 'Main menu' }, size: { width: 170, sizingH: 'fixed' } });
  }
  if (dir.id === 'b') {
    howToPlay(doc, dir, screen('How to play · Controls', img('bg-base.jpg'), { dim: 0.72, slot: 6 }), 'controls');
    howToPlay(doc, dir, screen('How to play · Tanks', img('bg-base.jpg'), { dim: 0.72, slot: 7 }), 'tanks');
    debugSheet(doc, dir, screen('Debug', img('bg-fight.jpg'), { slot: 8 }), SW, SH, 'Quality');
  }
}

// ---------------------------------------------------------------- How to play (src/ui/how_to_play.js, its texts)
export const HTP = [
  ['Select', 'Tap a tank of yours to select it. Tap it again to let go.', [['ring', 56, 38, 22, 'pale'], ['tank', 56, 36, 'you'], ['tap', 70, 40]]],
  ['Move', 'Tap the ground to send the selected tanks there. Hills slow you down.', [['ring', 24, 40, 20, 'pale'], ['tank', 24, 40, 'you'], ['route', 46, 40, 94], ['ring', 104, 40, 9, 'pale'], ['tap', 104, 40]]],
  ['Attack', 'Tap an enemy to attack it. You can only hit what you can see.', [['tank', 20, 40, 'you'], ['ring', 92, 40, 22, 'amber'], ['tank', 92, 38, 'enemy', -1], ['tap', 104, 42]]],
  ['Many tanks', 'Double tap a tank to select its kind in view. Hold Box and drag to select a few. Double tap the ground to let go.', [['ring', 22, 28, 19, 'pale'], ['tank', 22, 26, 'you'], ['ring', 60, 46, 19, 'pale'], ['tank', 60, 44, 'you'], ['ring', 98, 28, 19, 'pale'], ['tank', 98, 26, 'you'], ['tap', 76, 44, 2]]],
  ['Buy and build', 'Tap your HQ to buy units and place buildings. Tap your Workshop for its tanks and its upgrade. Keys: H, W, Esc.', [['base', 60, 40, 'you'], ['tap', 70, 44]]],
  ['The base', 'Tap the enemy base to attack it. You must see it to hit it.', [['tank', 20, 44, 'you'], ['base', 92, 36, 'enemy'], ['hp', 74, 18, 110, 96], ['tap', 98, 42]]],
  ['Salvage', 'Wrecks and scrap are worth money. A Mule tows one home. The scrapyard in the middle belongs to nobody: fight for it. Tap Automatic to let it work alone.', [['wreck', 100, 40], ['tank', 52, 40, 'you'], ['route', 64, 40, 88], ['base', 18, 40, 'you']]],
  ['Rings', 'Pale: on its way. Amber: attacking (dashed: no sight). Red: no route there.', [['ring', 22, 36, 16, 'pale'], ['ring', 60, 36, 16, 'amber'], ['ring', 98, 36, 16, 'red']]],
];
const TANKS = [
  ['tank_light.png', 'Jackal', 'HQ', 'Fast tank: strikes up close and from the side.'],
  ['tank_heavy.png', 'Bison', 'Workshop', 'Heavy tank: long range, holds ground.'],
  ['tank_salvage.png', 'Mule', 'HQ', 'Tows wrecks and scrap home for money. Starts in Automatic.'],
  ['tank_buggy.png', 'Hare', 'HQ', 'Scout: very fast, sees far ahead, light gun.'],
  ['tank_artillery.png', 'Scorpion', 'Workshop level 2', 'Rocket artillery, long range only. Scout first, deploy, tap Fire, tap ground you see. One at a time.'],
];

/** A line drawing from how_to_play.js, redrawn in the brand: drawn in its 120 × 68 space, scaled by k. */
export function htpArt(doc, dir, parent, items, k) {
  const c = dir.color;
  const inkOf = (side) => side === 'enemy' ? c['enemy-ink'] : c['you-ink'];
  const P = (v) => +(v * k).toFixed(2);
  for (const [kind, ...a] of items) {
    if (kind === 'tank') {
      const [x, y, side, flip = 1] = a;
      doc.rect({ parent, x: P(x - 11.5), y: P(y - 7), width: P(23), height: P(14), props: { fill: inkOf(side), cornerRadius: P(2.5) } });
      doc.ellipse({ parent, x: P(x - 4.8), y: P(y - 4.8), width: P(9.6), height: P(9.6), props: { fill: '#121212', opacity: 0.45 } });
      doc.rect({ parent, x: P(flip > 0 ? x + 4 : x - 17), y: P(y - 1.2), width: P(13), height: P(2.4), props: { fill: inkOf(side) } });
    } else if (kind === 'ring') {
      const [x, y, r, tone] = a;
      const col = tone === 'amber' ? c.accent : tone === 'red' ? c.alert : '#f1ece2a6';
      doc.ellipse({ parent, x: P(x - r), y: P(y - r * 0.62), width: P(2 * r), height: P(2 * r * 0.62), props: { fill: 'none', stroke: col, strokeWeight: 1.5 } });
    } else if (kind === 'tap') {
      const [x, y, twice] = a;
      for (const r of twice ? [6, 10] : [7]) doc.ellipse({ parent, x: P(x - r), y: P(y - r), width: P(2 * r), height: P(2 * r), props: { fill: '#f1ece21f', stroke: c.text, strokeWeight: 1.5 } });
      doc.ellipse({ parent, x: P(x - 2.2), y: P(y - 2.2), width: P(4.4), height: P(4.4), props: { fill: c.text } });
    } else if (kind === 'route') {
      const [x0, y, x1] = a;
      doc.rect({ parent, x: P(x0), y: P(y) - 1, width: P(x1 - x0), height: 2, props: { fill: '#f1ece280' } });
    } else if (kind === 'base') {
      const [x, y, side] = a;
      doc.rect({ parent, x: P(x - 17), y: P(y - 10), width: P(34), height: P(20), props: { fill: inkOf(side), cornerRadius: P(2) } });
      doc.rect({ parent, x: P(x - 17), y: P(y - 3.6), width: P(34), height: P(1.4), props: { fill: '#121212', opacity: 0.5 } });
    } else if (kind === 'wreck') {
      const [x, y] = a;
      doc.rect({ parent, x: P(x - 11.5), y: P(y - 7), width: P(23), height: P(14), props: { fill: '#6b5a48', cornerRadius: P(2.5) } });
      doc.vector(`M${P(x - 5)} ${P(y - 3.5)}L${P(x + 5)} ${P(y + 3.5)}M${P(x + 5)} ${P(y - 3.5)}L${P(x - 5)} ${P(y + 3.5)}`, { parent, x: 0, y: 0, props: { stroke: '#121212', strokeWeight: 2 } });
    } else if (kind === 'hp') {
      const [x0, y, x1, left] = a;
      doc.rect({ parent, x: P(x0), y: P(y), width: P(x1 - x0), height: 4, props: { fill: '#000000a6' } });
      doc.rect({ parent, x: P(x0), y: P(y), width: P(left - x0), height: 4, props: { fill: c['enemy-ink'] } });
    }
  }
}

/** How to play: a sheet over the dimmed map, two tabs (Controls, Tanks), no scrolling at 844 × 390. */
function howToPlay(doc, dir, s, tab) {
  const c = dir.color, lib = LIB[dir.id];
  const T = (role, t, o) => doc.text(dir, role, t, o);
  T('display', 'How to play', { parent: s, x: 20, y: 14, size: 30 });
  T('text', 'Destroy the enemy. Every hit counts, on tanks and on buildings. Wipe them out to win at once; otherwise, after 15 minutes, the side that did the most damage wins.', { parent: s, x: 20, y: 50, width: 556, size: 12, color: c['text-dim'] });
  // tabs: the segmented style, two options
  const tabs = doc.frame({ parent: s, name: 'Tabs', x: 586, y: 18, width: 180, height: 32, props: { fill: '#00000066', stroke: '#000000', strokeWeight: 1, cornerRadius: 4, cornerStyle: 'chamfer', layout: 'horizontal', padding: 3, gap: 3 } });
  for (const [name, on] of [['Controls', tab === 'controls'], ['Tanks', tab === 'tanks']]) {
    const t = doc.frame({ parent: tabs, name: `Tab/${name}`, width: 85, height: 26, props: { fill: on ? c.accent : 'none', cornerRadius: 3, cornerStyle: 'chamfer', layout: 'horizontal', mainAlign: 'center', crossAlign: 'center', sizingH: 'fixed', sizingV: 'fixed' } });
    T('label', name, { parent: t, size: 11, color: on ? c['on-accent'] : c.text });
  }
  // close, docked in the corner like the HUD menu
  const close = doc.frame({ parent: s, name: 'Close', x: SW - HUD_H, y: 0, width: HUD_H, height: HUD_H, props: dockProps(dir, 'tr', { width: HUD_H, sizingH: 'fixed' }) });
  hudSurface(doc, dir, close);
  icon(doc, dir, 'close', close, 9, 9, { size: 18, color: c.text });

  const M = 16, G = 8, top = 84;
  const card = (x, y, w, h) => {
    const f = doc.frame({ parent: s, name: 'Card', x, y, width: w, height: h, props: { fills: [{ type: 'linearGradient', stops: ['#2b2f34', '#1e2124'], from: [0.5, 0], to: [0.5, 1] }], stroke: '#000000', strokeWeight: 1, cornerRadius: 6, cornerStyle: 'chamfer', clip: true } });
    doc.effect(f, { type: 'innerShadow', color: '#ffffff1f', offset: [0, 1], radius: 0, spread: 0, visible: true, blend: 'normal' });
    return f;
  };
  if (tab === 'controls') {
    const cw = (SW - 2 * M - 3 * G) / 4, ch = (SH - top - M - G) / 2;
    HTP.forEach(([title, text, art], i) => {
      const f = card(M + (i % 4) * (cw + G), top + Math.floor(i / 4) * (ch + G), cw, ch);
      const a = doc.frame({ parent: f, name: 'Art', x: 0, y: 0, width: cw, height: 46, props: { fill: '#00000040', clip: true } });
      const k = 46 / 68; const inner = doc.frame({ parent: a, name: 'Drawing', x: (cw - 120 * k) / 2, y: 0, width: 120 * k, height: 46, props: { fill: 'none', clip: false } });
      htpArt(doc, dir, inner, art, k);
      T('label', title, { parent: f, x: 10, y: 54, size: 11, color: c.accent });
      T('text', text, { parent: f, x: 10, y: 70, width: cw - 20, size: 11, color: c.text, props: { lineHeight: '125%' } });
    });
  } else {
    const cw = (SW - 2 * M - 4 * G) / 5, ch = SH - top - M;
    TANKS.forEach(([pic, name, at, role], i) => {
      const f = card(M + i * (cw + G), top, cw, ch);
      const a = doc.frame({ parent: f, name: 'Picture', x: 0, y: 0, width: cw, height: 96, props: { fills: [{ type: 'linearGradient', stops: ['#c9c6bf', '#8e8b84'], from: [0.5, 0], to: [0.5, 1] }], clip: true } });
      const im = doc.image(doc.asset(`../../assets/ui/${pic}`), { parent: a, x: -8, y: 4, width: cw + 16, height: 92, mode: 'fit', name: 'Unit' });
      doc.step('image.adjust', { ids: [doc.ref(im)], filters: { exposure: 0.12, contrast: 0.2, shadows: 0.3, highlights: -0.2 } });
      T('display', name, { parent: f, x: 12, y: 106, size: 24 });
      T('label', at.includes('level') ? at : `Built at ${at}`, { parent: f, x: 12, y: 138, size: 9, color: c.accent });
      T('text', role, { parent: f, x: 12, y: 156, width: cw - 24, size: 11, color: c.text, props: { lineHeight: '125%' } });
    });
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
  clock = '14:59', clockAlert = false, you = 0.78, enemy = 0.56, toast = null, kinds = [0, 1, 2, 3], extra = [], selected = '3', pick = 'tank_heavy.png', actions = [['repair', 'Default']], status = '', statusAlert = false } = {}) {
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
  const n = context === 'building' ? kinds.length + extra.length : actions.length;
  const w = n * TS + (n - 1) * G + 2 * P + (context === 'building' && extra.length ? G : 0), h = TS + 2 * P + SL;
  const dock = doc.frame({ parent: s, name: context === 'building' ? 'Dock/Build' : 'Dock/Actions', x: SW - w, y: SH - h, width: w, height: h,
    props: dockProps(dir, 'br', { height: h, width: w, sizingH: 'fixed' }) });
  hudSurface(doc, dir, dock);
  if (status) { // the selection's line sits left of the dock, at the bottom, right-aligned against it, no panel (owner, 10 December 2026)
    const row = doc.frame({ parent: s, name: 'Status row', x: 0, y: SH - h, width: SW - w, height: h, props: { fill: 'none', layout: 'horizontal', mainAlign: 'max', crossAlign: 'center', padding: [0, 12, 0, 0], sizingH: 'fixed', sizingV: 'fixed' } });
    const st = doc.text(dir, 'text', status, { parent: row, size: 14, color: statusAlert ? c.alert : c.text, props: { fontWeight: 600 } });
    doc.shadow(st, { y: 1, blur: 2, color: '#000000e6' });
    doc.shadow(st, { y: 0, blur: 6, color: '#000000b3' });
  }
  if (context === 'building') {
    // only the kinds bought at that building (HQ: all four; Workshop: Bison and Scorpion), then its own options (Workshop: Upgrade)
    kinds.forEach((u, i) => { const [pic, price] = UNITS[u];
      doc.use(lib.buyTile, dock, P + i * (TS + G), P + SL, { props: { State: build[i] }, texts: build[i] === 'Locked' ? {} : { '120K': price }, images: { Picture: doc.asset(`../../assets/ui/${pic}`) } }); });
    extra.forEach(([key, state], j) => doc.use(lib[key], dock, P + (kinds.length + j) * (TS + G) + G, P + SL, { props: { State: state } }));
  } else {
    // only what the selection can do: the selection itself shows on the map (owner: a tile for it said nothing)
    actions.forEach(([key, state], i) => doc.use(lib[key], dock, P + i * (TS + G), P + SL, { props: { State: state } }));
  }
}

/** One page of HUD states through a match: what is on screen, and when. */
export function hudStatesPage(doc, dir) {
  const c = dir.color, lib = LIB[dir.id];
  const img = (f) => doc.asset(`img/${f}`);
  const board = doc.frame({ name: `${dir.name} · HUD states`, x: 0, y: 0, width: 48 * 2 + SW * 2 + 40, height: 120 + 5 * (SH + 100), props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · HUD states through a match, 844 × 390`, { parent: board, x: 48, y: 24, color: c.accent });
  doc.text(dir, 'text', 'One dock top right: the match (each side\'s bar is its share of all damage done so far, issue #103), then money and units, then the menu in the corner; it sits flush with the screen edge. Bottom right shows build tiles when an HQ or Workshop is selected and actions when units are selected; never both.', { parent: board, x: 48, y: 46, width: 1600, color: c['text-dim'] });
  const states = [
    ['1 · Nothing selected', 'bg-fight.jpg', { context: 'none' }, true],
    ['2 · HQ selected: build', 'bg-base.jpg', { context: 'building' }, false],
    ['3 · Three Bisons selected, hurt: repair', 'bg-fight.jpg', { context: 'units', selected: '3', pick: 'tank_heavy.png', actions: [['repair', 'Default']] }, true],
    ['4 · HQ selected, short of money and at the unit cap', 'bg-base.jpg', { context: 'building', money: '40K', income: '+1.2K/s', units: '8/8', capped: true, build: ['Default', 'Short', 'Short', 'Locked'] }, false],
    ['5 · Under attack', 'bg-base.jpg', { context: 'none', toast: 'Your HQ is under attack', you: 0.34, enemy: 0.62 }, false],
    ['6 · Last minute, two Mules selected: repair and Automatic', 'bg-fight.jpg', { context: 'units', clock: '0:48', clockAlert: true, you: 0.69, enemy: 0.19, selected: '2', pick: 'tank_salvage.png', actions: [['repair', 'Default'], ['auto', 'Active']] }, true],
    ['7 · Scorpion selected, deploying', 'bg-fight.jpg', { context: 'units', selected: '1', pick: 'tank_artillery.png', actions: [['deploy', 'Active'], ['fire', 'Default']], status: 'Deploying 40 %' }, true],
    ['8 · Scorpion aiming: the hexes it may fire at light up (seen now, beyond its minimum range)', 'bg-wide.jpg', { context: 'units', selected: '1', pick: 'tank_artillery.png', actions: [['deploy', 'Active'], ['fire', 'Active']], status: 'Aim: tap ground you see', aim: true }, false],
    ['9 · Workshop selected: build Bison or Scorpion, or upgrade', 'bg-base.jpg', { context: 'building', kinds: [1, 3], build: ['Selected', 'Default'], extra: [['upgrade', 'Default']], status: 'Building: Bison 60 % · Queue: 2' }, false],
    ['10 · Workshop level 2, short of money: Rocket rack', 'bg-base.jpg', { context: 'building', money: '120K', income: '+3.1K/s', kinds: [1, 3], build: ['Default', 'Short'], extra: [['rack', 'Disabled']] }, false],
  ];
  states.forEach(([title, bg, opts, fight], i) => {
    const x = 48 + (i % 2) * (SW + 40), y = 110 + Math.floor(i / 2) * (SH + 100);
    doc.text(dir, 'label', title, { parent: board, x, y: y - 22, color: c['text-dim'] });
    const s = doc.frame({ parent: board, name: `${dir.id.toUpperCase()} / HUD ${i + 1}`, x, y, width: SW, height: SH, props: { fill: '#000000', clip: true } });
    doc.image(img(bg), { parent: s, x: 0, y: 0, width: SW, height: SH, name: 'Background (layer)' });
    if (fight) fightHealth(doc, lib, s);
    if (opts.aim) { // the Scorpion's minimum range, a red ring around it, and a hint where it may fire
      doc.rect({ parent: s, name: 'Aim dim', x: 0, y: 0, width: SW, height: SH, props: { fill: '#0000004d' } });
      // the targetable hexes (src/render/grid_overlay.js aim mode): the placement green, a quiet fill and a brighter edge, on the
      // ground the side sees now; none inside the minimum range and none in the fog (here: the far right and the top band)
      const R = 13, HX = R * 1.5, HY = R * Math.sqrt(3) * 0.55; // flat-top hexes, squashed for the camera's tilt
      let d = ''; // path coordinates are the screen's own
      for (let col = 0; col < 48; col++) for (let row = 0; row < 24; row++) {
        const cx = 40 + col * HX, cy = 96 + row * HY + (col % 2 ? HY / 2 : 0);
        if (cx > 700 || cy > 360 || cx < 60 + 40 * Math.max(0, 1 - (cy - 96) / 160)) continue; // not over the sea on the left
        if (((cx - 410) / 124) ** 2 + ((cy - 215) / 76) ** 2 < 1) continue; // inside the minimum range
        if (cx > 560 + 60 * Math.sin(cy / 40)) continue; // the fogged edge, not a straight line
        const pts = [0, 60, 120, 180, 240, 300].map((a) => [cx + (R - 1.5) * Math.cos(a * Math.PI / 180), cy + (R - 1.5) * 0.55 * Math.sin(a * Math.PI / 180)]);
        d += 'M' + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z';
      }
      doc.vector(d, { parent: s, x: 0, y: 0, props: { name: 'Aim hexes', fill: '#4de66129', stroke: '#8bee98a6', strokeWeight: 1 } });
      doc.ellipse({ parent: s, name: 'Min range', x: 300, y: 150, width: 220, height: 130, props: { fill: '#f05a4414', stroke: c.alert, strokeWeight: 2, dashes: [8, 6] } });
      doc.ellipse({ parent: s, name: 'Scorpion', x: 404, y: 210, width: 12, height: 12, props: { fill: c['you-ink'], stroke: '#000000', strokeWeight: 1 } });
    }
    hud(doc, dir, s, opts);
    doc.exportNode(`${dir.id.toUpperCase()} / HUD ${i + 1}`, `${dir.id}-hud-${i + 1}.png`, 2);
  });
}

/** Every tab of the settings sheet and the debug panel at 844 × 390. */
export function sheetsPage(doc, dir) {
  const c = dir.color;
  const img = (f) => doc.asset(`img/${f}`);
  const board = doc.frame({ name: `${dir.name} · Settings and debug`, x: 0, y: 0, width: 48 * 3 + SW * 3 + 80, height: 120 + 2 * (SH + 100), props: { fill: c.ground } });
  doc.text(dir, 'label', `Direction ${dir.id.toUpperCase()} · Settings and debug in tabs, 844 × 390`, { parent: board, x: 48, y: 24, color: c.accent });
  doc.text(dir, 'text', 'Settings: Sound, Display, Game (Developer opens the debug panel). Debug: Stats, Quality, Overlays. The head stays; a body that does not fit scrolls (page Small screens).', { parent: board, x: 48, y: 46, width: 2400, color: c['text-dim'] });
  const shot = (title, bg, dim, i, row) => {
    const x = 48 + i * (SW + 40), y = 110 + row * (SH + 100);
    doc.text(dir, 'label', title, { parent: board, x, y: y - 22, color: c['text-dim'] });
    const s = doc.frame({ parent: board, name: `${dir.id.toUpperCase()} / ${title}`, x, y, width: SW, height: SH, props: { fill: '#000000', clip: true } });
    doc.image(img(bg), { parent: s, x: 0, y: 0, width: SW, height: SH, name: 'Background (layer)' });
    if (dim) doc.rect({ parent: s, x: 0, y: 0, width: SW, height: SH, props: { fill: dim } });
    doc.exportNode(`${dir.id.toUpperCase()} / ${title}`, `${dir.id}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, 2);
    return s;
  };
  Object.keys(SETTINGS_TABS).forEach((t, i) => settingsSheet(doc, dir, shot(`Settings · ${t}`, 'bg-base.jpg', '#0000008c', i, 0), SW, SH, t));
  ['Stats', 'Quality', 'Overlays'].forEach((t, i) => debugSheet(doc, dir, shot(`Debug · ${t}`, 'bg-fight.jpg', null, i, 1), SW, SH, t));
}
