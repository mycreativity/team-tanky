// What the rank road, its dialogs and the rewards draw with (#453): pictures that load as they come near, the type line, the price, the marks. Style: road.css.
import { h, grouped, levelBars } from '../../ui/index.js';
import { unitPicture } from '../../../ui/unit_pictures.js';
import { forSale } from './model.js';

const COIN = 'assets/ui/journey/part-coin.webp';
/** A picture that is decoded beside the page, never in a frame; `other`: what shows when it is not there (a unit or a camo without its picture on the road yet). */
export function img(src, cls, other = null) {
  const el = h('img', { class: cls, alt: '', draggable: 'false', decoding: 'async' });
  if (other) el.addEventListener('error', () => { if (el.getAttribute('src') !== other) { el.src = other; el.classList.add('is-other'); } }, { once: true });
  el.src = src;
  return el;
}
export const coin = (size = 16) => { const el = img(COIN, 'road-coin'); el.width = el.height = size; return el; };
/** The picture of a gift (road/model.js): the unit, the Bison in the camo, the patch, the coin. */
export const giftPicture = (g, cls = '') => (g.what === 'unit' ? img(g.src, `road-art ${cls}`, unitPicture(g.kind)) : g.what === 'camo' ? img(g.big, `road-art ${cls}`, g.src) : g.what === 'sticker' ? img(g.src, `road-art road-pin ${cls}`) : img(COIN, `road-art ${cls}`));
/** "MEDIUM · HOWITZER" behind the bars of the level. */
export const typeLine = (g) => h('span', { class: 'road-type' }, levelBars(g.bars), g.level ? `${g.level} \u00b7 ${g.role}` : g.role);
/** What it costs to unlock: the coin and the parts, or FREE. */
export const priceTag = (n, size = 14) => (n > 0 ? h('span', { class: 'road-price', 'aria-label': `${grouped(n)} parts to unlock` }, coin(size + 2), grouped(n)) : h('span', { class: 'road-price road-free' }, 'Free'));
/** What a unit on a rank's stop costs; for sale now, also before its stop: BUY on yellow, as in the loadout. */
export const unitPrice = (g) => (forSale(g) ? h('span', { class: 'road-price road-buy', 'aria-label': `for sale for ${grouped(g.price)} parts` }, `Buy ${grouped(g.price)}`) : priceTag(g.price));
const TICK = '<svg viewBox="0 0 11 10" width="11" height="10" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M1 5L4.2 8.2L10 1.6"/></svg>';
const LOCK = '<svg viewBox="0 0 10 12" width="10" height="12" fill="currentColor"><path fill-rule="evenodd" d="M2 5V3.5A3 3 0 0 1 8 3.5V5H9.2V12H0.8V5ZM3.4 5H6.6V3.5A1.6 1.6 0 0 0 3.4 3.5Z"/></svg>';
/** The mark in the corner of a stop: a tick for what is yours, a lock for what is not; none on the one you go for. */
export const mark = (state) => (state === 'next' ? null : h('span', { class: `road-mark is-${state}`, role: 'img', 'aria-label': state === 'done' ? 'Yours' : 'Locked', html: state === 'done' ? TICK : LOCK }));
export const tick = () => h('span', { class: 'road-tick', 'aria-hidden': 'true', html: TICK });
/** A bar of 0 to 1. */
export const way = (share) => { const i = h('i'); i.style.transform = `scaleX(${Math.max(0.006, Math.min(1, share))})`; return h('span', { class: 'road-way-bar', 'aria-hidden': 'true' }, i); };
export const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
