// What today's tank material can do with a player's look (#272), the seam for #275. Pure.
//   camoTones(id)   the three tones [base, second, third] (sRGB hex) the mask's R zones take: the three largest colours of the camo's
//                   picture (assets/ui/journey/camo-<n>.webp, k-means by area); the design's own for woodland and desert
//   emblemOf(id)    the cell of the one-colour emblem atlas (src/ui/logos.js EMBLEMS) for a sticker, or null: then the stage cuts a
//                   one-colour emblem from the sticker's picture itself
// #275 brings full-colour emblem cells and the camo catalogue: it replaces this file, the stage asks only these two.

import { EMBLEMS } from '../../ui/logos.js';
import { CAMOS } from '../data/looks.js';

const TONES = {
  woodland: ['#4a5a3e', '#3f4c51', '#21282a'], desert: ['#b09a6e', '#8d7148', '#5f4c36'], snow: ['#d4dadc', '#97a0a6', '#555e64'],
  city: ['#777c7b', '#54595b', '#2e3235'], swamp: ['#616d3b', '#887848', '#333b1d'], night: ['#3a465b', '#242d3f', '#647389'],
  rust: ['#925c3b', '#623a27', '#372721'], shadow: ['#2c3033', '#3f4346', '#1a1d1e'], meadow: ['#aeb097', '#6f7c61', '#43503e'],
  savanna: ['#b9a17b', '#7c816a', '#514638'], forest: ['#57614d', '#aca88f', '#282f27'], harbour: ['#7a8595', '#465465', '#c5ccd5'],
};
export const DEFAULT_CAMO = CAMOS[0].id;
export const camoTones = (id) => TONES[id] ?? TONES[DEFAULT_CAMO];

const SAME = { mountain: 'peak', moonwolf: 'wolf', swords: 'swords' };
/** The emblem cell (0..23) of sticker `id`, or null. */
export function emblemOf(id) {
  const name = SAME[id] ?? id;
  const i = EMBLEMS.indexOf(name);
  return i >= 0 ? i : null;
}
/** The off-white the design paints the sticker in on the units (render_unit-park.patch --logo). */
export const STICKER_INK = '#f1ece2';
