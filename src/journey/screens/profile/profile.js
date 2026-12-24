// The profile (J05d, #278): the rank's figure, the name, the rank and the bar to the next one, the fifteen portraits with the server's thresholds,
// four numbers and Change look. model.js says what is drawn; this file draws it again whenever the store changes (the catalog push too).

import { h, plate, iconButton, panel, progressBar, glyph, grouped, rankFigure, setHead } from '../../ui/index.js';
import { view, tap, SAY } from './model.js';
import { roadOf } from '../road/model.js';
import { toRoad } from '../road/want.js';

const LOCK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M7 10V7a5 5 0 0 1 10 0v3h1.5v11h-13V10zm2.2 0h5.6V7a2.8 2.8 0 0 0-5.6 0z"/></svg>';

/** The number's size: 28 px up to 7 digits, then in proportion, so it stays in its box. */
const valueSize = (n) => { const d = String(Math.round(n)).length; return d <= 7 ? 28 : Math.floor((28 * 7) / d); };

export default {
  route: 'profile', kind: 'screen', css: new URL('./profile.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ router, store, toast = () => {} }) {
    const figure = h('img', { class: 'pf-figure', alt: '' }), grown = rankFigure('pf-rf'); // a rank with one look, a rank that grows (#484)
    const name = h('h1', { class: 'pf-name' }), rank = h('h2', { class: 'pf-rank' }), of = h('span', { class: 'pf-of' });
    const bar = progressBar({ value: 0, label: 'Rank points to the next rank' });
    const points = h('span', { class: 'pf-points' }), next = h('span', { class: 'pf-next' });
    const ladder = panel({ tone: 'glass', class: 'pf-ladder' });
    const numbers = h('div', { class: 'pf-numbers' });
    const look = plate({ label: 'Change look', icon: glyph('brush', 20), onTap: () => go() });
    const el = h('section', { class: 'profile', 'aria-label': 'Profile' }, figure, grown,
      h('div', { class: 'j-safe' },
        h('div', { class: 'pf-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('div', { class: 'pf-text' }, name, h('div', { class: 'pf-line' }, rank, of), bar, h('p', { class: 'pf-points-line' }, points, next), ladder, numbers),
        h('div', { class: 'pf-look' }, look)));
    let key = '';

    /** A long call sign is drawn smaller until all of it fits its one line (#493, J05ai). */
    function fit() {
      name.style.fontSize = '';
      if (!(name.scrollWidth > name.clientWidth) || !name.clientWidth) return;
      let size = Math.floor(parseFloat(getComputedStyle(name).fontSize) * name.clientWidth / name.scrollWidth);
      name.style.fontSize = `${size}px`;
      while (name.scrollWidth > name.clientWidth && size > 12) name.style.fontSize = `${--size}px`; // the letters do not scale to the pixel
    }
    const watch = globalThis.ResizeObserver && new ResizeObserver(fit); // once it is on screen, and when the screen turns or changes size
    watch?.observe(name);
    globalThis.document?.fonts?.ready.then(fit); // the letter that comes late has another width

    function go() {
      const r = tap(store.get(), 'look');
      if (!r) return;
      if (r.say) { toast(SAY[r.say]); return; }
      router.open(r.open);
    }

    /** What this rank has destroyed and its four looks (J05ao, #484): the ones reached in colour, the others as a dark shape. */
    const head = (l, s) => {
      const img = h('img', { alt: '' }), box = h('span', { class: 'pf-look-head' }, img);
      setHead(box, img, l.rank, s.look);
      return h('span', { class: `pf-look-item is-${s.state}`, role: 'img', 'aria-label': `Look ${s.look}: ${s.state === 'far' ? `at ${s.needs} destroyed` : s.state === 'current' ? 'yours now' : 'reached'}` }, box, h('span', { 'aria-hidden': 'true' }, s.needs));
    };
    const looksPanel = (l) => panel({ tone: 'glass', class: 'pf-looks' },
      h('span', { class: 'pf-looks-count' }, grouped(l.count)), h('span', { class: 'pf-looks-who' }, l.who), h('span', { class: 'pf-looks-next' }, l.next),
      h('span', { class: 'pf-looks-how' }, 'Every new rank starts over.'), h('span', { class: 'pf-looks-heads' }, ...l.heads.map((s) => head(l, s))));

    /** The Tour of Duty (#453, #487), at the player's own place or at rank `id`; back goes to it when it is right under this screen. */
    function road(id = null) { toRoad(router, id === null ? null : roadOf(store.get().catalog).stops.find((s) => s.rank === id)?.id ?? null); }

    function draw(state) {
      const v = view(state);
      if (v.empty) return;
      look.classList.toggle('is-off', v.offline);
      const k = JSON.stringify(v);
      if (k === key) return;
      key = k;
      el.classList.toggle('has-looks', !!v.looks);
      figure.hidden = !!v.grown;
      grown.show(v.grown && { ...v.grown, fire: 0 });
      if (!v.grown && figure.getAttribute('src') !== v.figure) figure.src = v.figure;
      name.textContent = v.name;
      fit();
      rank.textContent = v.rankName;
      of.textContent = `Rank ${v.rank} of ${v.ladder.length}`;
      bar.set(v.bar);
      points.textContent = `${grouped(v.rp)} rank points (RP)`;
      next.textContent = v.top ? 'Highest rank' : !v.known ? 'No connection. Thresholds not loaded.' : v.due ? 'Next rank coming up' : `${grouped(v.toNext)} RP to ${v.nextName}`;
      ladder.replaceChildren(...v.ladder.map((r) => h('button', { type: 'button', class: `pf-rank-item is-${r.state}`, ...(r.state === 'current' && { 'aria-current': 'true' }), onclick: () => road(r.id) },
        h('span', { class: 'pf-portrait' }, h('img', { src: r.portrait, alt: '' }), r.state === 'locked' && h('span', { class: 'pf-lock', 'aria-label': 'Not reached yet', role: 'img', html: LOCK })),
        h('span', { class: 'pf-rank-name' }, r.name), h('span', { class: 'pf-rank-points' }, r.points === null ? '\u2013' : grouped(r.points)))),
        h('button', { type: 'button', class: 'pf-road', onclick: () => road() }, h('span', { class: 'pf-road-mark', 'aria-hidden': 'true', html: '<svg viewBox="0 0 43 12" width="43" height="12" fill="none" stroke="currentColor" stroke-width="4"><path d="M0 6H43M6 0V12M21.5 0V12M37 0V12"/></svg>' }), h('span', {}, 'Tour of', h('br'), 'Duty')));
      if (v.looks) { // the four numbers in a narrow column, the looks beside it
        const small = { battles: 'battles', won: 'won', parts: 'parts', destroyed: 'destroyed in all' }, by = Object.fromEntries(v.numbers.map((n) => [n.id, n]));
        numbers.replaceChildren(h('div', { class: 'pf-column' }, ...Object.keys(small).map((id) => h('span', { class: 'j-cut pf-short' }, h('b', {}, grouped(by[id].value)), ` ${small[id]}`))), looksPanel(v.looks));
      } else numbers.replaceChildren(...v.numbers.map((n) => h('div', { class: 'pf-number' }, h('span', { class: 'pf-value', style: `--pf-size:${valueSize(n.value)}px` }, grouped(n.value)), h('span', { class: 'pf-label' }, n.label))));
    }

    return { el, refresh: draw, unmount() { watch?.disconnect(); } }; // the router calls refresh on every change of the store, the catalog push too
  },
};
