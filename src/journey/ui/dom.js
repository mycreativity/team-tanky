// Small helpers of the journey's components (#267).
import { RANK_MARKS, rankInfo } from '../data/ranks.js';

/** h('button', {class: 'plate', onclick, disabled: true, 'aria-label': 'Back'}, child, 'text', null): text always as text, never as HTML. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'html') el.innerHTML = v; // our own icons only
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}
export const cx = (...names) => names.filter(Boolean).join(' ');

/** 1240 -> "1 240", with a space that does not break. */
export const grouped = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, '\u00a0');

const PATHS = { // 24 x 24
  play: 'M6 3.5L20 12L6 20.5Z',
  next: 'M8.2 3L18 12L8.2 21L5.6 18.3L12.4 12L5.6 5.7Z',
  prev: 'M15.8 3L6 12L15.8 21L18.4 18.3L11.6 12L18.4 5.7Z',
  plus: 'M10.7 4L13.3 4L13.3 10.7L20 10.7L20 13.3L13.3 13.3L13.3 20L10.7 20L10.7 13.3L4 13.3L4 10.7L10.7 10.7Z',
  brush: 'M20.6 2.2L22 3.6L13 15.4L9.4 11.8ZM8.3 13L12 16.6C11.5 20 8.8 21.8 2 21.6C4.6 19.6 3.6 14.2 8.3 13Z',
  people: 'M7 9.5a3.6 3.6 0 1 0 0 -7.2a3.6 3.6 0 0 0 0 7.2ZM0 19c0 -4.4 3 -7.2 7 -7.2s7 2.8 7 7.2ZM16.4 9.9a3.1 3.1 0 1 0 0 -6.2a3.1 3.1 0 0 0 0 6.2ZM15.8 19c0 -2.6 -.8 -4.8 -2.2 -6.4c.9 -.5 1.8 -.7 2.8 -.7c3.5 0 6.1 2.6 6.1 7.1Z',
  nut: 'M7 3L17 3L22.4 12L17 21L7 21L1.6 12ZM12 7.6A4.4 4.4 0 1 0 12 16.4A4.4 4.4 0 1 0 12 7.6Z',
};
export const glyph = (name, size = 20, d = PATHS[name]) => h('span', { class: `j-icon j-icon-${name}`, 'aria-hidden': 'true', html: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor"><path fill-rule="evenodd" d="${d}"/></svg>` });

/** The mark of a rank (1..10; anything else gives the nearest, like rankInfo). */
export const rankGlyph = (rank, size = 16) => glyph('rank', size, RANK_MARKS[rankInfo(rank).id - 1]);

/** How heavy a unit is: one, two or three bars lit. */
export const levelBars = (level) => h('span', { class: `j-level j-level-${level}`, role: 'img', 'aria-label': ['', 'Light', 'Medium', 'Heavy'][level] }, h('i'), h('i'), h('i'));
