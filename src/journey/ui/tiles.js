// The tiles of the loadout and the look (#267). The words and the states come from the screens' models; these only draw. Style: ui.css.

import { h, cx, glyph, levelBars, grouped } from './dom.js';
import { badge } from './steel.js';
import { icon } from '../../ui/icons.js';
import { unitPicture } from '../../ui/unit_pictures.js';

const small = (name, size) => h('span', { class: 'j-icon', 'aria-hidden': 'true', html: icon(name, size) });
/** The unit's picture: of a `kind` of the game the one in the player's look (ui/unit_pictures.js), else `src`; without one the grey tank. */
const picture = (src, kind = null, off = false) => h('span', { class: cx('tile-picture', off && 'is-off') }, off && h('span', { class: 'tile-off j-cut' }, 'Off'), src ? h('img', { src: kind ? unitPicture(kind) : src, 'data-unit': kind, alt: '', draggable: 'false' }) : h('span', { class: 'tile-blank' }, small('unit', 30)));
const LINES = { placed: 'check', locked: 'lock' };

/**
 * A unit in the list. status 'own' | 'placed' (in the loadout: dim, a green line) | 'buy' | 'locked'; line: 'Place 2', 'Mortar', 'Buy 600',
 * 'Rank 5'. onInfo: the (i) in the corner, a button of its own. `off` (here and below): the owner took the unit out of new battles (J04r, #480).
 */
export function unitTile({ name, kind = null, src = null, status = 'own', line = '', isNew = false, selected = false, disabled = false, off = false, onTap = null, onInfo = null, state = '' }) {
  return h('div', { class: cx('unit-tile', `is-${status}`, selected && 'is-selected', disabled && 'is-disabled', state) },
    h('button', { type: 'button', class: 'tile-main', disabled, 'aria-pressed': String(selected), onclick: onTap },
      h('span', { class: 'tile-body' }, picture(src, kind, off),
        h('span', { class: 'tile-words' }, h('span', { class: 'tile-name' }, name), h('span', { class: 'tile-line' }, LINES[status] && small(LINES[status], status === 'locked' ? 11 : 12), line)))),
    onInfo && h('button', { type: 'button', class: 'tile-info', 'aria-label': `About the ${name}`, onclick: onInfo }, h('i', { 'aria-hidden': 'true' }, 'i')),
    isNew && badge());
}

/** A place in the rack. n: 1 to 6, null for a fixed place (not a button). Without a name it is free. level 1 to 3. */
export function place({ n = null, name = null, kind = null, src = null, level = 0, selected = false, disabled = false, off = false, onTap = null, state = '' }) {
  const free = name === null;
  return h(n === null ? 'div' : 'button', {
    type: n === null ? null : 'button', class: cx('place', free && 'is-free', selected && 'is-selected', disabled && 'is-disabled', state), disabled,
    'aria-pressed': n === null ? null : String(selected), 'aria-label': n === null ? null : `Place ${n}: ${name ?? 'free'}${off ? ', off for now' : ''}`, onclick: onTap,
  }, h('span', { class: 'tile-body' },
    free ? h('span', { class: 'tile-picture' }, glyph('plus', 18)) : picture(src, kind, off),
    h('span', { class: 'tile-words' }, h('span', { class: 'tile-name' }, name ?? 'Free')),
    n !== null && h('span', { class: 'place-number' }, String(n)), level > 0 && h('span', { class: 'place-level' }, levelBars(level))));
}

/** A unit of the loadout on the look screen (J05): the rack's place without a number. `src`: its picture in the look that is shown. */
export const unitCard = ({ name, src, selected = false, off = false, onTap = null }) => h('button', {
  type: 'button', class: cx('place', 'unit-card', selected && 'is-selected'), 'aria-pressed': String(selected), 'aria-label': `Show the ${name}${off ? ', off for now' : ''}`, onclick: onTap,
}, h('span', { class: 'tile-body' }, picture(src, null, off), h('span', { class: 'tile-words' }, h('span', { class: 'tile-name' }, name))));

/** A sticker or a camo: 48 x 48. what 'sticker' | 'camo'. A locked one can be tapped: the screen says how to get it. `later`: the picture comes when the tile is near the view (near_pictures.js). */
export const lookTile = ({ what = 'sticker', name, src, later = false, selected = false, locked = false, price = null, isNew = false, disabled = false, onTap = null, state = '' }) => h('button', {
  type: 'button', class: cx('look-tile', `look-${what}`, selected && 'is-selected', locked && 'is-locked', state), disabled, 'aria-pressed': String(selected), 'aria-label': locked ? `${name}, locked` : price ? `${name}, ${price} parts` : name, onclick: onTap,
}, h('span', { class: 'tile-body' }, h('img', { [later ? 'data-src' : 'src']: src, alt: '', draggable: 'false', loading: 'lazy' })), locked && h('span', { class: 'look-lock' }, small('lock', 14)), price && h('span', { class: 'look-price' }, grouped(price)), isNew && badge());
