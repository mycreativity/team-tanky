// The steel of the journey (#267): plates, the square buttons, the block with the parts and the player, the hazard bay. Style: ui.css.
// `state` ('is-pressed', 'is-focus', 'is-selected') holds a state still on ?kit; `disabled` is the real one.

import { h, cx, glyph, rankGlyph, grouped } from './dom.js';
import { icon } from '../../ui/icons.js';
import { rankInfo } from '../data/ranks.js';

/** The plate's picture: ends, even middle, scratches and whole bolts, at any width from 1.8 times the height (ui.css .plate-art). */
const art = () => h('span', { class: 'plate-art', 'aria-hidden': 'true' }, h('i'));

/** A steel button. tone 'yellow' (the main action) | 'steel' | 'gunmetal'; icon: an element before the words; size 's' | 'm' | 'l' sets the words. */
export function plate({ label, tone = 'steel', size = 'm', icon: mark = null, onTap = null, disabled = false, busy = false, state = '', note = null }) {
  return h('button', { type: 'button', class: cx('plate', `plate-${tone}`, `plate-${size}`, busy && 'is-busy', state), disabled, 'aria-busy': busy ? 'true' : null, onclick: onTap },
    art(), h('span', { class: 'plate-face' }, mark, h('span', { class: 'plate-words' }, h('span', { class: 'plate-label' }, label), note && h('span', { class: 'plate-note' }, note))));
}

/** The loadout's tank (#306): a side view with gun, turret, hull, track and road wheels; the wheels and slits are cut out (evenodd). */
const LOADOUT_TANK = '<svg width="44" height="26" viewBox="0 0 44 26" fill="currentColor"><path fill-rule="evenodd" d="'
  + 'M24 6.2h18v2.2H24z' // the gun
  + 'M13 4.5L15.5 2h8L26 5v4.8H13z M17 4h4.5v1.2H17z' // the turret, its hatch slit
  + 'M9 2.6h1v2.4H9z' // the antenna
  + 'M4 11h34l3 3.6H1.5z' // the hull
  + 'M3.5 15.8h36a4.6 4.6 0 0 1 0 9.2h-36a4.6 4.6 0 0 1 0-9.2z' // the track
  + 'M3.6 18.1a2.3 2.3 0 1 0 0.01 0z M10.2 18.1a2.3 2.3 0 1 0 0.01 0z M16.8 18.1a2.3 2.3 0 1 0 0.01 0z M23.4 18.1a2.3 2.3 0 1 0 0.01 0z M30 18.1a2.3 2.3 0 1 0 0.01 0z M36.6 18.1a2.3 2.3 0 1 0 0.01 0z' // road wheels
  + '"/></svg>';

/** The loadout button: bare dark steel, a tank over the word. */
export const loadoutPlate = ({ onTap, disabled, state, badge: isNew = false } = {}) => {
  const b = plate({ label: 'Loadout', tone: 'gunmetal', size: 's', icon: h('span', { class: 'j-icon j-icon-loadout', 'aria-hidden': 'true', html: LOADOUT_TANK }), onTap, disabled, state });
  if (isNew) b.append(badge());
  return b;
};

/** 52 x 52: 'menu', 'close' (src/ui/icons.js), 'prev', 'next'. */
export function iconButton({ name, label, onTap = null, disabled = false, state = '' }) {
  const own = name === 'menu' || name === 'close';
  return h('button', { type: 'button', class: cx('icon-button', state), 'aria-label': label, disabled, onclick: onTap },
    own ? h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, 26) }) : glyph(name, 26));
}

/** What the player has in parts. Not a button. `set(n)` changes the number. */
export function partsPlate({ parts = 0 } = {}) {
  const number = h('span', { class: 'parts-number' }, grouped(parts));
  const el = h('div', { class: 'parts-plate', role: 'group', 'aria-label': 'Parts' }, art(), h('span', { class: 'plate-face' }, glyph('nut', 23), number));
  el.set = (n) => { number.textContent = grouped(n); };
  return el;
}

/** A long name gets smaller letters, so that 16 of them fit the plate (the longest name there is) and none is cut off. */
export const nameSize = (name) => Math.round(Math.min(24, 160 / (Math.max(1, [...name].length) * 0.54)) * 10) / 10;

/** The player: portrait, name, rank and points. The whole plate is one button. */
export function profilePlate({ name, rank, rp, onTap = null, disabled = false, state = '' }) {
  const r = rankInfo(rank);
  return h('button', { type: 'button', class: cx('profile-plate', state), disabled, onclick: onTap, 'aria-label': `${name}, ${r.name}, ${grouped(rp)} rank points` },
    art(), h('span', { class: 'plate-face' },
      h('span', { class: 'profile-face' }, h('img', { src: r.portrait, alt: '' })),
      h('span', { class: 'profile-words' }, h('span', { class: 'profile-name', style: `--name-size: ${nameSize(name)}px` }, name), h('span', { class: 'profile-rank' }, rankGlyph(rank, 16), `${r.name} · ${grouped(rp)} RP`)),
      glyph('next', 24)));
}

/** Parts and player as one block, bolted together with two straps. */
export function playerBlock(player, { onTap, state } = {}) {
  const parts = partsPlate(player);
  const el = h('div', { class: 'player-block' }, parts, h('span', { class: 'straps', 'aria-hidden': 'true' }, h('i'), h('i')), profilePlate({ ...player, onTap, state }));
  el.setParts = parts.set;
  return el;
}

/** The main action in the corner of the screen, in its hazard bay, with the lamp on top. */
export const battleBay = ({ label = 'Into battle', lamp = true, ...rest } = {}) => h('div', { class: 'battle-bay' },
  lamp && h('img', { class: 'bay-lamp', src: 'assets/ui/journey/part-lamp.webp', alt: '', width: 38, height: 57 }),
  h('div', { class: 'bay-floor', 'aria-hidden': 'true' }),
  plate({ label, tone: 'yellow', size: 'l', icon: glyph('play', 26), ...rest }));

/** NEW, at the corner of what it sits in. */
export const badge = (text = 'New') => h('span', { class: 'j-badge' }, text);
