// The one plate of something that is for sale: a unit (J04e to J04l) or a camo (J05p to J05s, #472). `b`: unit/model.js buttonOf. Style: unit.css .un-main.

import { h, plate } from '../../ui/index.js';
import { icon } from '../../../ui/icons.js';

/** Not a button: when it opens (J04i). */
const notePlate = (label) => h('div', { class: `plate plate-steel plate-l un-plate is-locked${label.length > 18 ? ' is-long' : ''}`, role: 'note' },
  h('span', { class: 'plate-art', 'aria-hidden': 'true' }, h('i')), h('span', { class: 'plate-face' }, h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon('lock', 17) }), h('span', { class: 'plate-words' }, h('span', { class: 'plate-label' }, label))));

export function salePlate(b, onTap) {
  if (b.mode === 'locked') return notePlate(b.label);
  const p = plate({ label: b.label, tone: b.tone, size: 'l', note: b.note ?? null, busy: !!b.busy, onTap });
  p.classList.add('un-plate', `is-${b.mode}`);
  if (b.off) { p.classList.add('is-off'); p.setAttribute('aria-disabled', 'true'); } // grey, still tappable: the tap clicks or says why
  return p;
}
