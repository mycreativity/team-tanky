// The shape language of each direction: how a panel, a button and an icon are drawn. Every helper
// creates layers inside `parent` with the doc writer and returns the main layer's step name.

import { ICONS_SOLID, EVENODD } from './icons_solid.mjs';

export const ICONS = {
  menu: ['M4 7H20', 'M4 12H20', 'M4 17H20'],
  close: ['M6 6L18 18', 'M18 6L6 18'],
  settings: ['M12 2.5V5.5', 'M12 18.5V21.5', 'M2.5 12H5.5', 'M18.5 12H21.5', 'M5.3 5.3L7.4 7.4', 'M16.6 16.6L18.7 18.7', 'M5.3 18.7L7.4 16.6', 'M16.6 7.4L18.7 5.3', 'circle:12,12,5'],
  fullscreen: ['M4 9V4H9', 'M15 4H20V9', 'M20 15V20H15', 'M9 20H4V15'],
  clock: ['circle:12,12,8.5', 'M12 7V12L15.5 14'],
  supply: ['M4 9H20V19H4Z', 'M4 9L7 5H17L20 9', 'M10 13H14'],
  money: ['M3 7H21V18H3Z', 'circle:12,12.5,2.8'],
  unit: ['M3 15H21L18.5 19H5.5Z', 'M6.5 15V11.5H15V15', 'M15 12.5H21.5'],
  sound: ['M4 10H8L13 6V18L8 14H4Z', 'M16.5 9.5C17.8 10.9 17.8 13.1 16.5 14.5', 'M19 7C21.3 9.6 21.3 14.4 19 17'],
  target: ['circle:12,12,6.5', 'M12 2.5V7', 'M12 17V21.5', 'M2.5 12H7', 'M17 12H21.5'],
  alert: ['M12 3.5L21.5 20H2.5Z', 'M12 9.5V14', 'M12 16.8V17.4'],
  repair: ['M4.72 16.74L11.86 9.6C11.01 7.62 11.29 5.35 12.78 3.87C13.56 3.09 14.47 2.6 15.46 2.45L15.75 5.99L18.01 8.25L21.55 8.54C21.4 9.53 20.91 10.44 20.13 11.22C18.65 12.71 16.38 12.99 14.4 12.14L7.26 19.28C6.41 20.13 3.87 17.59 4.72 16.74Z'],
  auto: ['M19.5 12C19.5 16.14 16.14 19.5 12 19.5C7.86 19.5 4.5 16.14 4.5 12C4.5 7.86 7.86 4.5 12 4.5C14.1 4.5 16 5.36 17.3 6.75', 'M17.5 2.5V6.8H13.2', 'M9.5 12L11.3 13.8L14.8 10.2'],
  deploy: ['M3 14H16V17H3Z', 'M7 13L17 6L19 9L9 15.5', 'M5 17L3 21', 'M14 17L16 21', 'M1.5 21H4.5', 'M14.5 21H17.5'],
  fold: ['M3 14H16V17H3Z', 'M3 11H15', 'M20 4V10', 'M17.5 7.5L20 10L22.5 7.5'],
  lock: ['M6.5 11H17.5V20H6.5Z', 'M9 11V8.5C9 6.84 10.34 5.5 12 5.5C13.66 5.5 15 6.84 15 8.5V11'],
  wreck: ['M4 18H20', 'M6 18L8 13H16L18 18', 'M9 13L10 10', 'M14 10C15 8 13 7 14 5', 'M11 9C11.5 8 10.5 7.5 11 6.5'],
};

/** An icon from ICONS at `size`, stroked in `color` with the direction's icon weight. */
export function icon(doc, dir, name, parent, x, y, { size = 24, color } = {}) {
  const f = doc.frame({ parent, name: `icon/${name}`, x, y, width: size, height: size, props: { fill: 'none', clip: false } });
  const k = size / 24;
  if (dir.id === 'b') { // filled, one shape, holes by even-odd (lib/icons_solid.mjs)
    const scaled = ICONS_SOLID[name].replace(/-?\d+(\.\d+)?/g, (v) => String(+(Number(v) * k).toFixed(2)));
    const v = doc.vector(scaled, { parent: f, x: 0, y: 0, props: { fill: color ?? dir.color.text, stroke: 'none' } });
    if (EVENODD.has(name)) doc.step('vector.fillRule', { ids: [doc.ref(v)], rule: 'evenOdd' });
    return f;
  }
  const weight = dir.stroke.icon * Math.max(0.75, k);
  const cap = dir.id === 'c' ? 'round' : 'square';
  const join = dir.id === 'c' ? 'round' : 'miter';
  for (const p of ICONS[name]) {
    if (p.startsWith('circle:')) {
      const [cx, cy, r] = p.slice(7).split(',').map(Number);
      doc.ellipse({ parent: f, x: (cx - r) * k, y: (cy - r) * k, width: 2 * r * k, height: 2 * r * k, props: { fill: 'none', stroke: color ?? dir.color.text, strokeWeight: weight } });
    } else {
      const scaled = p.replace(/-?\d+(\.\d+)?/g, (v) => String(+(Number(v) * k).toFixed(2)));
      // vector.create places the path's own box at x/y: shift by its min corner so coordinates stay absolute.
      doc.vector(scaled, { parent: f, x: 0, y: 0, props: { stroke: color ?? dir.color.text, strokeWeight: weight, strokeCap: cap, strokeJoin: join } });
    }
  }
  return f;
}

/** A panel of the direction's material at (x, y) w x h. */
export function panel(doc, dir, parent, x, y, w, h, { name = 'Panel', solid = false, tone = 'panel', layout } = {}) {
  const c = dir.color;
  const fill = solid ? c['panel-solid'] : c[tone] ?? c.panel;
  if (dir.shape === 'bracket') {
    const p = doc.frame({ parent, name, x, y, width: w, height: h, props: { fill, stroke: c.line, strokeWeight: 1, clip: false, ...(layout ?? {}) } });
    brackets(doc, dir, p, w, h);
    return p;
  }
  if (dir.shape === 'chamfer') {
    const p = doc.frame({ parent, name, x, y, width: w, height: h, props: {
      fills: [{ type: 'linearGradient', stops: ['#30353a', '#1a1c1f'] }],
      cornerRadius: dir.radius.panel, cornerStyle: 'chamfer', stroke: '#000000', strokeWeight: 1.5, strokeAlign: 'outside', clip: false, ...(layout ?? {}),
    } });
    // no texture: clean steel (owner, 10 December 2026)
    doc.effect(p, { type: 'innerShadow', color: '#ffffff2e', offset: [0, 1.5], radius: 0, spread: 0, visible: true, blend: 'normal' });
    doc.shadow(p, { y: 8, blur: 22, color: '#00000088' });
    return p;
  }
  // rule: paper card, heavy top rule, hairline frame
  const p = doc.frame({ parent, name, x, y, width: w, height: h, props: { fill, stroke: c.line, strokeWeight: 1, clip: false, ...(layout ?? {}) } });
  doc.step('image.place', { path: doc.asset('img/tex-paper.jpg'), target: doc.ref(p), mode: 'fill' });
  doc.effect(p, { type: 'innerShadow', color: '#161616', offset: [0, 4], radius: 0, spread: 0, visible: true, blend: 'normal' });
  doc.shadow(p, { y: 4, blur: 14, color: '#00000055' });
  return p;
}

/** The four corner brackets of Command Net, 10 px arms, drawn over the frame's corners. */
export function brackets(doc, dir, parent, w, h, { arm = 10, color } = {}) {
  const s = { stroke: color ?? dir.color.accent, strokeWeight: 2, strokeCap: 'square' };
  doc.vector(`M0 ${arm}V0H${arm}`, { parent, x: -1, y: -1, props: s });
  doc.vector(`M0 0H${arm}V${arm}`, { parent, x: w - arm + 1, y: -1, props: s });
  doc.vector(`M0 0V${arm}H${arm}`, { parent, x: -1, y: h - arm + 1, props: s });
  doc.vector(`M${arm} 0V${arm}H0`, { parent, x: w - arm + 1, y: h - arm + 1, props: s });
}

/** Button look per direction, kind primary | secondary | ghost | danger, state default | pressed | disabled. */
export function buttonProps(dir, kind, state) {
  const c = dir.color;
  const dis = state === 'disabled';
  const press = state === 'pressed';
  const base = { cornerRadius: dir.radius.button, layout: 'horizontal', mainAlign: 'center', crossAlign: 'center', gap: 8, sizingH: 'hug', sizingV: 'fixed', height: 44, padding: [0, 22, 0, 22] };
  if (dir.shape === 'chamfer') base.cornerStyle = 'chamfer';
  let fill, stroke = 'none', text = c.text;
  if (kind === 'primary') { fill = dis ? c.raised : press ? shade(c.accent, -0.18) : c.accent; text = dis ? c['text-dim'] : c['on-accent']; }
  else if (kind === 'danger') { fill = 'none'; stroke = c.alert; text = c.alert; }
  else if (kind === 'secondary') {
    fill = dir.id === 'c' ? (press ? '#d8d1c2' : c['panel-solid']) : press ? c.raised : dir.id === 'b' ? '#2c3035' : '#0b0f10b3';
    stroke = dir.id === 'b' ? '#000000' : c.text; text = dis ? c['text-dim'] : c.text;
  } else { fill = press ? '#ffffff14' : 'none'; text = dis ? c['text-dim'] : c.text; }
  if (dir.id === 'c' && kind === 'secondary') stroke = c.text;
  return { props: { ...base, fill, stroke, strokeWeight: kind === 'primary' ? 0 : dir.id === 'b' ? 1.5 : 1, opacity: dis ? 0.55 : 1 }, text };
}

/** #rrggbb lightened (+) or darkened (-) by a fraction. */
export function shade(hex, f) {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = v.map((x) => Math.round(f < 0 ? x * (1 + f) : x + (255 - x) * f));
  return '#' + out.map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** The direction's mark (a vector emblem) at `size`, and its wordmark. */
export function mark(doc, dir, parent, x, y, size, { onLight = false } = {}) {
  const c = dir.color;
  const k = size / 64;
  const f = doc.frame({ parent, name: 'Mark', x, y, width: size, height: size, props: { fill: 'none', clip: false } });
  const P = (d) => d.replace(/-?\d+(\.\d+)?/g, (v) => String(+(Number(v) * k).toFixed(2)));
  const vec = (d, props) => doc.vector(P(d), { parent: f, x: 0, y: 0, props });
  if (dir.id === 'a') {
    const col = onLight ? '#15110a' : c.accent;
    doc.rect({ parent: f, x: 0, y: 0, width: size, height: size, props: { fill: onLight ? '#f0b43c' : '#0b0f10', stroke: onLight ? 'none' : '#e9e6dc40', strokeWeight: 1 } });
    for (const d of ['M6 18V6H18', 'M46 6H58V18', 'M58 46V58H46', 'M18 58H6V46']) vec(d, { stroke: col, strokeWeight: Math.max(1.5, 3 * k), strokeCap: 'square' });
    // tank seen from above: tracks, hull, turret, gun
    vec('M22 20H27V46H22Z', { fill: col });
    vec('M37 20H42V46H37Z', { fill: col });
    vec('M27 23H37V44H27Z', { fill: col, opacity: 0.55 });
    doc.ellipse({ parent: f, x: 26 * k, y: 28 * k, width: 12 * k, height: 12 * k, props: { fill: col } });
    vec('M31 10H33V30H31Z', { fill: col });
  } else if (dir.id === 'b') {
    // the mark (owner, 10 December 2026: no octagon; reuse the silhouette of app icon concept 2 in an arty way).
    // The traced silhouette of that concept, gun to the left, over a hazard-yellow block. Where the tank leaves the
    // block it flips colour: black on yellow inside, yellow on the background outside. Hazard stripes along the foot.
    const ink = '#121212';
    const SIL = 'M63.86 33.92L63.86 2.14L60.58 2.14L60.29 0.00L57.16 0.00L56.87 3.99L51.74 3.71L51.31 4.42L41.19 4.70L36.78 8.41L27.37 8.98L26.65 8.27L21.10 8.27L18.96 9.12L3.85 9.27L3.28 8.41L1.57 8.41L1.14 9.41L0.00 9.41L0.00 11.26L18.96 11.40L20.95 11.97L31.36 11.69L38.20 14.11L38.49 14.68L38.06 15.11L31.07 15.25L25.51 17.53L21.10 16.82L19.96 17.67L19.53 19.24L16.68 19.96L14.97 22.95L15.11 23.52L17.39 24.09L17.53 25.94L18.96 27.80L30.08 33.92Z';
    const SS = 0.8, SX = 6, SY = 18; // silhouette scale and top left, on the 64 grid: only the gun leaves the block
    const BX = 17, BY = 12, BW = 47, BH = 40; // the block
    const Ps = (d) => d.replace(/-?\d+(\.\d+)?/g, (v) => String(+(Number(v) * k * SS).toFixed(2)));
    const out = doc.frame({ parent: f, name: 'Outside', x: 0, y: 0, width: BX * k, height: size, props: { fill: 'none', clip: true } });
    doc.vector(Ps(SIL), { parent: out, x: SX * k, y: SY * k, props: { fill: c.accent, name: 'Gun (outside)' } });
    const blk = doc.frame({ parent: f, name: 'Block', x: BX * k, y: BY * k, width: BW * k, height: BH * k,
      props: { fill: c.accent, clip: true, cornerRadius: [Math.max(2, 6 * k), 0, Math.max(2, 6 * k), 0], cornerStyle: 'chamfer' } });
    doc.vector(Ps(SIL), { parent: blk, x: (SX - BX) * k, y: (SY - BY) * k, props: { fill: ink, name: 'Tank' } });
    if (size >= 40) {
      let d = '';
      for (let sx = 0; sx < 54; sx += 6) d += `M${sx + 4} 0L${sx + 7} 0L${sx + 3} 5L${sx} 5Z`;
      doc.vector(P(d), { parent: blk, x: -2 * k, y: 34 * k, props: { fill: ink, name: 'Hazard' } });
    }
  } else {
    const ink = onLight ? '#161616' : '#ece7dc';
    doc.ellipse({ parent: f, x: 0, y: 0, width: size, height: size, props: { fill: onLight ? '#ece7dc' : '#161616', stroke: ink, strokeWeight: Math.max(1, 2.5 * k) } });
    doc.ellipse({ parent: f, x: 5 * k, y: 5 * k, width: 54 * k, height: 54 * k, props: { fill: 'none', stroke: ink, strokeWeight: Math.max(0.75, 1 * k) } });
    vec('M20 37H46L43 43H23Z', { fill: ink });
    vec('M23 37L25 32H41L44 37Z', { fill: ink });
    vec('M28 32L30 27H38L40 32Z', { fill: ink });
    vec('M37 28.5H50V30.5H37Z', { fill: ink });
    doc.rect({ parent: f, x: 14 * k, y: 46 * k, width: 36 * k, height: Math.max(1, 1.5 * k), props: { fill: c.accent } });
  }
  return f;
}

export function wordmark(doc, dir, parent, x, y, { size = 1, onLight = false } = {}) {
  const c = dir.color;
  const ink = onLight ? (dir.id === 'c' ? '#161616' : '#161616') : (dir.id === 'c' ? '#ece7dc' : c.text);
  const f = doc.frame({ parent, name: 'Wordmark', x, y, props: { fill: 'none', layout: 'vertical', gap: 2 * size, sizingH: 'hug', sizingV: 'hug', clip: false } });
  if (dir.id === 'a') {
    doc.text(dir, 'display', 'Team Tanky', { parent: f, size: 34 * size, tracking: '22%', color: ink });
    doc.text(dir, 'label', '// Armoured command', { parent: f, size: 10 * size, color: c.accent, tracking: '18%' });
  } else if (dir.id === 'b') {
    const row = doc.frame({ parent: f, name: 'Row', props: { fill: 'none', layout: 'horizontal', gap: 10 * size, sizingH: 'hug', sizingV: 'hug' } });
    doc.text(dir, 'display', 'Team', { parent: row, size: 54 * size, weight: 900, color: ink, props: { lineHeight: '92%' } });
    doc.text(dir, 'display', 'Tanky', { parent: row, size: 54 * size, weight: 900, color: c.accent, props: { lineHeight: '92%' } });
  } else {
    doc.text(dir, 'display', 'Team Tanky', { parent: f, size: 46 * size, color: ink, props: { lineHeight: '100%' } });
    doc.text(dir, 'label', 'Dispatches from one island', { parent: f, size: 10 * size, color: onLight ? c['text-dim'] : '#bdb7aa' });
  }
  return f;
}

export const HUD_H = 36; // every bar of the match HUD has this height (owner, 10 December 2026: one height, one corner)

/** The surface every HUD bar shares: same height, same corner, same material. */
export function hudSurface(doc, dir, frameName) {
  const c = dir.color;
  if (dir.id === 'b') {
    // clean steel: a faint vertical gradient, no texture (owner, 10 December 2026: the scratches distract at this size)
    doc.set(frameName, { fills: [{ type: 'linearGradient', stops: ['#33373c', '#25282c'], from: [0.5, 0], to: [0.5, 1] }] });
    doc.effect(frameName, { type: 'innerShadow', color: '#ffffff2e', offset: [0, 1], radius: 0, spread: 0, visible: true, blend: 'normal' });
    doc.shadow(frameName, { y: 3, blur: 8, color: '#00000080' });
  } else if (dir.id === 'c') {
    doc.step('image.place', { path: doc.asset('img/tex-paper.jpg'), target: doc.ref(frameName), mode: 'fill' });
  }
}
export function hudProps(dir, extra = {}) {
  const c = dir.color;
  return {
    height: HUD_H, sizingV: 'fixed',
    fill: dir.id === 'c' ? c['panel-solid'] : dir.id === 'b' ? '#2a2c2f' : '#0b0f10e6',
    stroke: dir.id === 'b' ? '#000000' : dir.id === 'c' ? '#161616' : c.line, strokeWeight: 1,
    cornerRadius: dir.id === 'b' ? 4 : 0, cornerStyle: dir.id === 'b' ? 'chamfer' : 'round', clip: false,
    ...extra,
  };
}

/** A HUD bar docked against the screen edge: the corner at the screen edge is square, the one inside is cut,
 *  and the sides at the edge carry no stroke. edge: tl | tr | br | bl | none (a floating bar). */
export function dockProps(dir, edge, extra = {}) {
  const R = dir.id === 'b' ? 6 : 0;
  const corners = { tl: [0, 0, R, 0], tr: [0, 0, 0, R], br: [R, 0, 0, 0], bl: [0, R, 0, 0], none: R }[edge];
  const open = { tl: ['Top', 'Left'], tr: ['Top', 'Right'], br: ['Bottom', 'Right'], bl: ['Bottom', 'Left'], none: [] }[edge];
  const sides = Object.fromEntries(['Top', 'Right', 'Bottom', 'Left'].map((s) => [`stroke${s}Weight`, open.includes(s) ? 0 : 1]));
  return hudProps(dir, { cornerRadius: corners, ...sides, ...extra });
}
