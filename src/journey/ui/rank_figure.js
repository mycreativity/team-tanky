// The figure of a rank as it stands on a screen (#484): the picture of its look, the player's insignia on its patch, and its fire behind it. Style: ui.css (.rf).
// The element covers its screen and takes no tap; the screen's CSS says where the face stands (--fx, --fy: from its own side and the top), how many px there
// are from the eyes to the feet (--d) and where the floor is (--foot, from the bottom). Everything else comes from data/rank_looks.js.
// The fire is a few small pictures that step by transform and opacity alone, ten times a second (fire_clock.js); the low preset, reduced motion and a fire that has nearly died down stand still.
//
//   const f = rankFigure('hangar-rf'); f.show({rank, look, sticker, fire: 0..1, sides?, mirrored?, moment?, held?})
//     sticker  a file (looks.js) or null     fire   0: none; else how fierce (fierceness())     sides  'both' | 'outer' (versus)
//     moment   'lit' | 'blast' | 'stand' of a new look (rewards.js plays them); held: that moment stands still, for a picture of it
//   The same again changes nothing. show(null) takes everything away.

import { h } from './dom.js';
import { figureFile, placeOf, portraitFile } from '../data/rank_looks.js';
import { STILL_UNDER, createFireClock } from './fire_clock.js';

const PATCH = 1.62; // the insignia's larger side, in radii of the patch
const pct = (v) => `${Math.round(v * 1e4) / 100}%`;

let clock = null; // one for every fire on the page

/** One side of the fire: {el, parts: what the clock moves}. */
function half(side) {
  const parts = { smoke: h('i', { class: 'rf-smoke' }), one: h('i', { class: 'rf-embers' }), two: h('i', { class: 'rf-embers is-two' }), flames: h('i', { class: 'rf-strip' }) };
  return { parts, el: h('div', { class: `rf-side is-${side}` },
    h('div', { class: 'rf-fierce' }, parts.smoke, h('i', { class: 'rf-bed' }), h('i', { class: 'rf-rise' }, parts.one, parts.two), h('i', { class: 'rf-flames' }, parts.flames)),
    h('i', { class: 'rf-low' })) };
}
function fireOf(sides) {
  const list = [half('left'), sides !== 'outer' && half('right')].filter(Boolean);
  return Object.assign(h('div', { class: 'rf-fire' }, ...list.map((s) => s.el)), { sides, parts: list.map((s) => s.parts) });
}

export function rankFigure(className = '') {
  const el = h('div', { class: `rf ${className}`.trim(), 'aria-hidden': 'true' });
  let key = '', src = '', body = null, img = null, patch = null, fire = null, burst = null;
  el.show = (f) => {
    const k = JSON.stringify(f);
    if (k === key) return el;
    key = k;
    const p = f && placeOf(f.rank, f.look);
    if (!p) { clock?.set(el, null); el.replaceChildren(); src = ''; body = img = patch = fire = burst = null; return el; }
    if (!body) { img = h('img', { class: 'rf-img', alt: '' }); body = h('div', { class: 'rf-body' }, img); }
    const file = figureFile(f.rank, f.look), [w, ht, x, y] = p.box;
    if (file !== src) { src = file; img.setAttribute('src', file); }
    if (p.patch && f.sticker) {
      patch ??= h('img', { class: 'rf-patch', alt: '' });
      if (patch.getAttribute('src') !== f.sticker) patch.setAttribute('src', f.sticker);
      const [px, py, r] = p.patch;
      patch.setAttribute('style', `--px:${pct(px / w)};--py:${pct(py / ht)};--pr:${pct((PATCH * r) / w)}`);
    } else patch = null;
    const burns = f.fire > 0 && !!p.fire;
    if (!burns) fire = null;
    else if (fire?.sides !== f.sides) fire = fireOf(f.sides);
    const moves = burns && f.fire >= STILL_UNDER;
    fire?.classList.toggle('is-moving', moves);
    if (moves) clock ??= createFireClock();
    clock?.set(el, moves ? fire.parts : null);
    burst = f.moment ? burst ?? h('div', { class: 'rf-burst' }, h('i', { class: 'rf-early' }), h('i', { class: 'rf-late' }), h('i', { class: 'rf-sparks' })) : null;
    el.className = ['rf', className, f.mirrored && 'is-mirrored', p.feet && 'is-feet', f.look > 1 && 'is-grown', f.held && 'is-held', f.moment && `is-${f.moment}`].filter(Boolean).join(' ');
    const [l, r, l6, r6, v, v6] = p.fire ?? [0, 0, 0, 0, 0, 0];
    el.setAttribute('style', `--w:${w};--h:${ht};--x:${x};--y:${y};--b:${p.boost};--burn:${burns ? Math.round(f.fire * 100) / 100 : 0};--fl:${l}px;--fr:${r}px;--fl6:${l6}px;--fr6:${r6}px;--fv:${v}px;--fv6:${v6}px`);
    body.replaceChildren(...[img, patch].filter(Boolean));
    const now = [fire, burst, body].filter(Boolean);
    if (now.length !== el.children.length || now.some((c, i) => el.children[i] !== c)) el.replaceChildren(...now); // only when a part comes or goes: a moved node would start its animation anew
    return el;
  };
  return el;
}

/** The small head of a look in `box` (an element with one img): from look 2 on it lies on a ground of its own (ui.css .rf-ground). */
export function setHead(box, img, rank, look = 1) {
  const src = portraitFile(rank, look);
  if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  box.classList.toggle('rf-ground', /-[234]\.webp$/.test(src));
}
