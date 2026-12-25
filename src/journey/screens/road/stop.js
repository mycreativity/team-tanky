// One stop of the road, near (J05l, J05p, J05q, J05aa, J05ac; #453, #487): what it gives, where it unlocks and how far that is, or that it is yours. A swipe or an arrow key
// goes to the stop before or after it, a stop with more units has a page for each. PUT IN LOADOUT is done here and the page stays; with a full loadout it opens over it (J04s).
// Answers {route, params} for its other buttons, else null.

import { h, grouped, levelBars } from '../../ui/index.js';
import { plan, pagesOf, pageAt, pageView } from './model.js';
import { giftPicture, tick, lock, way, coin } from './parts.js';
import { putHere } from '../loadout/put.js';
import { createUnitSounds } from '../unit/sounds.js';

const SWIPE = 40; // px: less is a tap, or a finger that rests
const AGAIN = 500; // ms after PUT IN LOADOUT in which a tap on TO THE LOADOUT, drawn at once in its place, is still the same tap twice (#493)

export default {
  route: 'road_stop', kind: 'dialog', css: new URL('./road.css', import.meta.url).href,
  create({ store, router, actions, toast = () => {}, sound = null, emotes = null, params = {}, close }) {
    const card = h('div', { class: 'road-card' });
    const el = h('div', { class: 'road-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'A stop of your Tour of Duty', onclick: (e) => { if (e.target === el) answer(null); } }, card);
    let at = null, drawn = '', down = null, done = false; // at: the key of the page, so it stays when points arrive
    const answer = (a) => { if (done) return; done = true; close(a); };
    const sounds = createUnitSounds(sound);
    let putAt = -Infinity;
    let shown = null; // the emote that plays in the window (J05as)
    const play = (id) => { const still = card.querySelector('.road-window .is-emote'), box = card.querySelector('.road-emote'); if (!box || !emotes) return; shown?.stop(); const now = shown = emotes.play(box, id); if (now) { still.hidden = true; now.done.then(() => { if (shown === now) { still.hidden = false; shown = null; } }); } };
    const press = (b) => {
      if (b.play) { play(b.play); return; }
      if (b.put) { putAt = performance.now(); putHere({ store, actions, router, toast }, sounds, b.put, { here: () => !done }); } else if (performance.now() - putAt >= AGAIN) answer({ route: b.route, params: b.params });
    };
    const keyOf = (q) => `${q.item.key}|${q.gift.kind ?? ''}`;

    function draw(state, from = 0) {
      const { player, catalog } = state;
      if (!player) return;
      const p = plan(catalog, player), pages = pagesOf(p);
      let i = at === null ? pageAt(pages, params.key, params.kind) : pages.findIndex((q) => keyOf(q) === at);
      if (i < 0) i = pageAt(pages, at.split('|')[0]); // a stop without end that has moved on
      i = Math.max(0, Math.min(pages.length - 1, i + from));
      at = keyOf(pages[i]);
      const v = pageView(pages[i], p, player, catalog?.stops), k = JSON.stringify(v);
      if (k === drawn) return;
      drawn = k;
      const art = giftPicture(v.art, v.art.what === 'parts' ? 'is-parts' : '');
      const camo = v.camo && h('span', { class: 'road-with-camo' }, giftPicture(v.camo), h('span', {}, v.camo.name, h('small', {}, v.camoAt ? `at ${grouped(v.camoAt)} RP` : 'camo')));
      const parts = v.parts > 0 && h('span', { class: 'road-with-parts' }, coin(17), `+${grouped(v.parts)}`);
      card.replaceChildren(h('div', { class: `j-cut road-sheet${v.or ? ' has-or' : ''}${from ? (from > 0 ? ' comes-next' : ' comes-prev') : ''}` },
        h('div', { class: 'road-window' }, art, v.art.what === 'emote' && h('div', { class: 'road-emote' })),
        h('div', { class: 'road-page' }, h('p', { class: 'road-kicker' }, v.kicker), h('h2', { class: 'road-big' }, v.name),
          h('p', { class: 'road-type' }, v.bars > 0 && levelBars(v.bars), v.type), h('p', { class: 'road-text' }, v.text),
          v.yours ? h('p', { class: 'road-yours', role: 'status' }, tick(), v.yours) : [h('p', { class: 'road-at' }, lock(), v.at), v.or && h('p', { class: 'road-or' }, v.or), way(v.share), h('p', { class: 'road-go' }, `${grouped(v.toGo)} RP to go`)],
          h('div', { class: `road-with${v.yours ? ' is-high' : ''}${v.camoAt || (parts && camo) ? ' is-later' : ''}` }, parts, camo),
          v.button && h('button', { type: 'button', class: `road-act${v.button.route === 'loadout' ? ' is-steel' : ''}`, onclick: () => press(v.button) }, v.button.label))),
      h('button', { type: 'button', class: 'road-close', 'aria-label': 'Close', onclick: () => answer(null), html: '<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="4"><path d="M2 2L18 18M18 2L2 18"/></svg>' }));
      shown?.stop();
      if (v.art.what === 'emote') emotes?.load().then(() => { if (!done && drawn === k) play(v.art.id); }); // once by itself
    }
    const step = (n) => draw(store.get(), n);
    el.addEventListener('pointerdown', (e) => { down = { id: e.pointerId, x: e.clientX, y: e.clientY }; });
    el.addEventListener('pointerup', (e) => {
      const d = down;
      down = null;
      if (!d || d.id !== e.pointerId) return;
      const x = e.clientX - d.x;
      if (Math.abs(x) >= SWIPE && Math.abs(x) > Math.abs(e.clientY - d.y) * 1.5) step(x < 0 ? 1 : -1);
    });
    el.addEventListener('pointercancel', () => { down = null; });
    el.addEventListener('keydown', (e) => { const n = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (n) { e.preventDefault(); step(n); } });
    return { el, unmount() { shown?.stop(); }, refresh: (state) => draw(state), back() { answer(null); return true; } };
  },
};
