// J07, you against them (#279), as two armies (#456): each half of the screen wears the camo of its player, with a slanting front between
// them; the two figures, the insignia large, and a band with the names, the ranks and the score. VS, and the countdown in its place.
// app.js opens it as a step above the hangar (router.open, after J06 fades) and router.home() takes it away after the battle.
// In the band the score between the two (#354), and after a rematch (J07b) what the battle before gave, under your own rank. Under it, on
// your own half, one line when the clash rule changed your camo (J07c).
// params: {battle: {id, me, foe, level, looks?, score?, rematch?}, progress() -> 0..1}; made-up pictures: {still: true, progress: n, count: n}.
// Insignia and camos are those the battle shows: the server's looks after #275's clash rule, from `found` (model.js lookOf); else the person's own.
// The pictures come by themselves (app.js asks for them during the horn): a half shows its camo's base tone until then.

import { cx, h, progressBar, rankFigure } from '../../ui/index.js';
import { view, countOf } from './model.js';

const TICK_MS = 100; // the bar and the countdown; nothing else moves
const LONG = 12; // letters: a longer name is set smaller

const tally = (s) => s && h('div', { class: 'vs-score', role: 'group', 'aria-label': s.spoken },
  h('p', { class: 'vs-tally', 'aria-hidden': 'true' }, h('b', { class: 'vs-mine' }, s.me), h('i', {}, '\u2013'), h('b', {}, s.foe)),
  h('p', { class: 'vs-caption', 'aria-hidden': 'true' }, s.caption),
  s.draws && h('p', { class: 'vs-draws', 'aria-hidden': 'true' }, s.draws));

const side = (v) => (v.own ? 'is-own' : 'is-foe');
const half = (v) => h('div', { class: `vs-half ${side(v)}`, style: v.camo && `background: ${v.camo.tone}` }, v.camo && h('img', { src: v.camo.src, alt: '', onerror: (e) => e.target.remove() })); // no picture: the base tone, without the browser's broken-image mark
const figure = (v) => (v.grown ? rankFigure(`vs-rf ${side(v)}`).show(v.grown) : h('img', { class: `vs-figure ${side(v)}`, src: v.figure, alt: '' }));
const insignia = (v) => v.sticker && h('img', { class: `vs-insignia ${side(v)}`, src: v.sticker, alt: '' });
const person = (v, gain = '') => h('div', { class: `vs-person ${side(v)}` },
  h('strong', { class: cx('vs-name', [...v.name].length > LONG && 'is-long') }, v.name), h('span', { class: 'vs-rank' }, v.rank), gain && h('span', { class: 'vs-gain' }, gain));

/** Wide letters (WWWW..., MAXIMUS_2010 on a small phone) do not fit at any one size: such a name is made as small as it needs, never cut off. */
function fitNames(el) {
  for (const n of el.querySelectorAll('.vs-name')) {
    n.style.removeProperty('--fit');
    if (n.scrollWidth > n.clientWidth) n.style.setProperty('--fit', String(Math.floor((n.clientWidth / n.scrollWidth) * 98) / 100));
  }
}

export default {
  route: 'versus', kind: 'screen', css: new URL('./versus.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ store, params = {} }) {
    const el = h('section', { class: 'versus', 'aria-label': 'You against them' });
    const bar = progressBar({ value: 0, label: 'Loading the battle' });
    const middle = h('div', { class: 'vs-middle', 'aria-live': 'polite' });
    const sized = typeof ResizeObserver === 'function' ? new ResizeObserver(() => fitNames(el)) : null; // it opens hidden: measured once it shows
    let timer = 0, drawn = '';
    const progress = () => (typeof params.progress === 'function' ? params.progress() : params.progress ?? 0);

    function count(state) {
      if (params.still) return params.count ?? null;
      const b = state.battle;
      return b && b.id === params.battle?.id && b.phase === 'countdown' ? countOf(b.endsAt, performance.now()) : null;
    }

    function draw(state = store.get()) {
      const { middle: word, counting, ...v } = view({ battle: params.battle, player: state.player, count: count(state) });
      bar.set(progress());
      const key = JSON.stringify(v);
      if (key !== drawn) {
        drawn = key;
        el.replaceChildren(...[
          half(v.me), half(v.foe), h('div', { class: 'vs-front', 'aria-hidden': 'true' }), h('div', { class: 'vs-shade', 'aria-hidden': 'true' }),
          h('p', { class: 'vs-line' }, v.line),
          h('div', { class: cx('vs-in', (v.me.grown || v.foe.grown) && 'is-looks', v.note && 'has-note') }, figure(v.me), figure(v.foe), insignia(v.me), insignia(v.foe), h('div', { class: cx('vs-band', (v.gain || v.score?.draws) && 'is-tall') }, person(v.me, v.gain), tally(v.score), person(v.foe), v.note && h('p', { class: 'vs-note' }, v.note))),
          middle,
          h('div', { class: 'vs-load' }, bar, h('p', { class: 'vs-tip' }, v.tip)),
        ].filter(Boolean));
        fitNames(el);
      }
      if (middle.textContent !== word) middle.textContent = word;
      middle.classList.toggle('is-count', counting);
    }

    return {
      el,
      mount() { sized?.observe(el); draw(); if (!params.still) timer = setInterval(() => draw(), TICK_MS); },
      refresh: draw,
      back: () => true, // no way back from here: the battle is on its way (Cancel was on J06). The router keeps the step: back and Escape do nothing
      unmount() { sized?.disconnect(); clearInterval(timer); },
    };
  },
};
