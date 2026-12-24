// A side panel that slides out of the picture (#427): the unit page (J04e, J04o) and Your look (J05a, J05g). Style: ui.css .j-slide.

import { h } from './dom.js';

const SWIPE = 32; // px sideways that slide the panel
const ARROW = '<svg viewBox="0 0 24 24" width="23" height="23" fill="currentColor"><path d="M8.2 3L18 12L8.2 21L5.6 18.3L12.4 12L5.6 5.7Z"/></svg>';

/**
 * The handle on the edge of `box` (a .j-side panel). A tap on it, or a swipe over it or the panel, slides the panel out to the right and
 * back. `el`: the screen, which gets `is-out`; `also`: what goes with the panel: give each the class `j-slide` (it slides along) or
 * `j-goes` (it fades where it stands). `words`: [while the panel shows, while it is out], what a screen reader says. onSlide(out): only
 * after a change. The caller puts `handle` in the screen, before the panel.
 */
export function slidePanel({ el, box, also = [], words = ['Hide the panel', 'Show the panel'], onSlide = () => {} }) {
  let out = false;
  const handle = h('button', { type: 'button', class: 'j-handle', onclick: () => slide(!out) }, h('span', { class: 'j-panel j-handle-face', 'aria-hidden': 'true' }, h('span', { class: 'j-handle-arrow', html: ARROW })));

  function slide(on) {
    const was = out;
    out = on;
    el.classList.toggle('is-out', on);
    for (const x of [box, ...also]) x.inert = on;
    handle.setAttribute('aria-expanded', String(!on));
    handle.setAttribute('aria-label', words[on ? 1 : 0]);
    if (on !== was) onSlide(on);
  }

  /** A swipe that begins on `x` slides the panel its way; the click that ends it does nothing more. */
  function swipes(x) {
    let from = null, swiped = false;
    x.addEventListener('pointerdown', (e) => { from = { id: e.pointerId, x: e.clientX, y: e.clientY }; swiped = false; });
    x.addEventListener('pointermove', (e) => {
      if (from?.id !== e.pointerId) return;
      const dx = e.clientX - from.x, dy = e.clientY - from.y;
      if (Math.abs(dx) < SWIPE || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
      from = null; swiped = true;
      if ((dx > 0) !== out) slide(dx > 0);
    });
    for (const end of ['pointerup', 'pointercancel']) x.addEventListener(end, () => { from = null; });
    x.addEventListener('click', (e) => { if (swiped) { swiped = false; e.preventDefault(); e.stopPropagation(); } }, true);
  }
  box.classList.add('j-slide');
  swipes(box); swipes(handle);
  slide(false);
  return { handle, slide, get out() { return out; } };
}
