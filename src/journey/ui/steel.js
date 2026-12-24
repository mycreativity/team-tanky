// The steel of the journey (#267): plates, the square buttons, the block with the parts and the player, the hazard bay. Style: ui.css.
// `state` ('is-pressed', 'is-focus', 'is-selected') holds a state still on ?kit; `disabled` is the real one.

import { h, cx, glyph, rankGlyph, grouped } from './dom.js';
import { icon } from '../../ui/icons.js';
import { rankInfo } from '../data/ranks.js';
import { setHead } from './rank_figure.js';

/** The plate's picture: ends, even middle, scratches and whole bolts, at any width from 1.8 times the height (ui.css .plate-art). */
const art = () => h('span', { class: 'plate-art', 'aria-hidden': 'true' }, h('i'));

/** A steel button. tone 'yellow' (the main action) | 'steel' | 'gunmetal'; icon: an element before the words; size 's' | 'm' | 'l' sets the words; seamless: no weld seams, for words that would run over them. */
export function plate({ label, tone = 'steel', size = 'm', icon: mark = null, onTap = null, disabled = false, busy = false, state = '', note = null, seamless = false }) {
  return h('button', { type: 'button', class: cx('plate', `plate-${tone}`, `plate-${size}`, busy && 'is-busy', seamless && 'is-seamless', state), disabled, 'aria-busy': busy ? 'true' : null, onclick: onTap },
    art(), h('span', { class: 'plate-face' }, mark, h('span', { class: 'plate-words' }, h('span', { class: 'plate-label' }, label), note && h('span', { class: 'plate-note' }, note))));
}

/** The loadout button: bare dark steel, the Bison from the side (a render of its model, #310) over the word. */
export const loadoutPlate = ({ onTap, disabled, state, badge: isNew = false } = {}) => {
  const b = plate({ label: 'Loadout', tone: 'gunmetal', size: 's', icon: h('img', { class: 'loadout-tank', src: 'assets/ui/journey/loadout-tank.webp', alt: '', width: 62, height: 19 }), onTap, disabled, state });
  if (isNew) b.append(badge());
  return b;
};

/** Loadout on its steel plate, welded to the hazard bay on its right (#319): stands against a battleBay, over its edge. */
export const loadoutBay = (opts) => h('div', { class: 'loadout-bay' },
  h('div', { class: 'loadout-floor', 'aria-hidden': 'true' }), loadoutPlate(opts), h('div', { class: 'loadout-weld', 'aria-hidden': 'true' }));

/** 52 x 52: 'menu', 'close' (src/ui/icons.js), 'prev', 'next', 'people'. */
export function iconButton({ name, label, onTap = null, disabled = false, state = '' }) {
  const own = ['menu', 'close', 'fullscreen', 'rollerDoor'].includes(name);
  return h('button', { type: 'button', class: cx('icon-button', state), 'aria-label': label, disabled, onclick: onTap },
    own ? h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, 26) }) : glyph(name, 26));
}

/** What the player has in parts. With `onTap` a button with a chevron (the hub's opens the camos, #487), else a plain group. `set(n)` changes the number. */
export function partsPlate({ parts = 0, onTap = null, disabled = false } = {}) {
  const number = h('span', { class: 'parts-number' }, grouped(parts));
  const face = h('span', { class: 'plate-face' }, h('img', { class: 'parts-coin', src: 'assets/ui/journey/part-coin.webp', alt: '', width: 30, height: 30 }), number);
  const el = onTap
    ? h('button', { type: 'button', class: 'parts-plate is-button is-seamless', disabled, onclick: onTap, 'aria-label': 'Parts, open your camos' }, art(), face, h('span', { class: 'parts-go' }, glyph('next', 24)))
    : h('div', { class: 'parts-plate is-seamless', role: 'group', 'aria-label': 'Parts' }, art(), face);
  el.set = (n) => { number.textContent = grouped(n); };
  return el;
}

/** A long name gets smaller letters, so that 16 of them fit the plate (the longest name there is) and none is cut off. */
export const nameSize = (name) => Math.round(Math.min(20, 160 / (Math.max(1, [...name].length) * 0.54)) * 10) / 10;

/** The player: portrait, name, rank and points. The whole plate is one button. */
export function profilePlate({ name, rank, face = { rank, look: 1 }, rp, bar = null, toNext = null, onTap = null, disabled = false, state = '' }) {
  const r = rankInfo(rank), head = h('img', { alt: '' }), frame = h('span', { class: 'profile-face' }, head);
  setHead(frame, head, face.rank, face.look); // the look the figure wears (#484)
  return h('button', { type: 'button', class: cx('profile-plate', 'is-seamless', state), disabled, onclick: onTap, 'aria-label': `${name}, ${r.name}, ${grouped(rp)} rank points` },
    art(), h('span', { class: 'plate-face' },
      frame,
      h('span', { class: 'profile-words' }, h('span', { class: 'profile-name', style: `--name-size: ${nameSize(name)}px` }, name), h('span', { class: 'profile-rank' }, rankGlyph(rank, 14), `${r.name} · ${grouped(rp)} RP`),
        bar !== null && h('span', { class: 'profile-bar', 'aria-hidden': 'true' }, h('i', { style: `width: ${Math.round(bar * 1000) / 10}%` })), // always drawn, empty at 0 RP (#342)
        toNext && h('span', { class: 'profile-next' }, toNext)),
      glyph('next', 24)));
}

/** Parts and player as one block, bolted together with two straps. */
export function playerBlock(player, { onTap, state, onParts = null, partsOff = false } = {}) {
  const parts = partsPlate({ parts: player.parts, onTap: onParts, disabled: false });
  if (onParts && partsOff) { parts.classList.add('is-off'); parts.setAttribute('aria-disabled', 'true'); }
  const el = h('div', { class: 'player-block' }, parts, h('span', { class: 'straps', 'aria-hidden': 'true' }, h('i'), h('i')), profilePlate({ ...player, onTap, state }));
  el.setParts = parts.set;
  el.parts = parts;
  return el;
}

/** The main action in the corner of the screen, in its hazard bay, with the lamp on top. */
export const battleBay = ({ label = 'Into battle', lamp = true, ...rest } = {}) => h('div', { class: 'battle-bay' },
  lamp && h('img', { class: 'bay-lamp', src: 'assets/ui/journey/part-lamp.webp', alt: '', width: 38, height: 57 }),
  h('div', { class: 'bay-floor', 'aria-hidden': 'true' }),
  plate({ label, tone: 'yellow', size: 'l', icon: glyph('play', 26), ...rest }));

/** NEW, at the corner of what it sits in. */
export const badge = (text = 'New') => h('span', { class: 'j-badge' }, text);
