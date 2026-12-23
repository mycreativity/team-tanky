// J07, you against them (#279): over the valley from above, the two figures, names, ranks and stickers, the real loading bar, a tip, and the
// countdown in the middle. app.js opens it as a step above the hangar (router.open, after J06 fades) and router.home() takes it away after the battle.
// Under VS the score between the two (#354), and after a rematch (J07b) what the battle before gave, under your own rank.
// params: {battle: {id, me, foe, level, score?, rematch?}, progress() -> 0..1}; made-up pictures: {still: true, progress: n, count: n}.
// The stickers are those the battle shows: the server's looks after #275's clash rule, from `found` (model.js lookOf); else the person's own.

import { h, progressBar } from '../../ui/index.js';
import { view, countOf } from './model.js';

const TICK_MS = 100; // the bar and the countdown; nothing else moves

const tally = (s) => s && h('div', { class: 'vs-score', role: 'group', 'aria-label': s.spoken },
  h('p', { class: 'vs-tally', 'aria-hidden': 'true' }, h('b', { class: 'vs-mine' }, s.me), h('i', {}, '\u2013'), h('b', {}, s.foe)),
  h('p', { class: 'vs-caption', 'aria-hidden': 'true' }, s.caption),
  s.draws && h('p', { class: 'vs-draws', 'aria-hidden': 'true' }, s.draws));

const person = (v, gain = '') => {
  const face = h('span', { class: 'vs-face' }, h('img', { src: v.portrait, alt: '' }));
  const sticker = v.sticker ? h('img', { class: 'vs-sticker', src: v.sticker, alt: '' }) : h('span', { class: 'vs-sticker' });
  return h('div', { class: `vs-person ${v.own ? 'is-own' : 'is-foe'}` },
    h('div', { class: 'vs-marks' }, ...(v.own ? [face, sticker] : [sticker, face])),
    h('strong', { class: 'vs-name' }, v.name), h('span', { class: 'vs-rank' }, v.rank), gain && h('span', { class: 'vs-gain' }, gain));
};

export default {
  route: 'versus', kind: 'screen', css: new URL('./versus.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ store, params = {} }) {
    const el = h('section', { class: 'versus', 'aria-label': 'You against them' });
    const bar = progressBar({ value: 0, label: 'Loading the battle' });
    const middle = h('div', { class: 'vs-middle', 'aria-live': 'polite' });
    const tip = h('p', { class: 'vs-tip' });
    let timer = 0, drawn = '';
    const progress = () => (typeof params.progress === 'function' ? params.progress() : params.progress ?? 0);

    function count(state) {
      if (params.still) return params.count ?? null;
      const b = state.battle;
      return b && b.id === params.battle?.id && b.phase === 'countdown' ? countOf(b.endsAt, performance.now()) : null;
    }

    function draw(state = store.get()) {
      const v = view({ battle: params.battle, player: state.player, count: count(state) });
      bar.set(progress());
      const key = `${v.me.name}|${v.foe.name}|${v.me.rank}|${v.foe.rank}|${v.tip}`;
      if (key !== drawn) {
        drawn = key;
        tip.textContent = v.tip;
        el.replaceChildren(
          h('img', { class: 'vs-field', src: 'assets/ui/journey/match-wide.webp', alt: '' }),
          h('div', { class: 'vs-shade', 'aria-hidden': 'true' }),
          h('img', { class: 'vs-figure is-own', src: v.me.figure, alt: '' }),
          h('img', { class: 'vs-figure is-foe', src: v.foe.figure, alt: '' }),
          h('div', { class: 'j-safe' },
            h('p', { class: 'vs-line' }, v.line), middle,
            h('div', { class: 'vs-people' }, person(v.me, v.gain), tally(v.score), person(v.foe)),
            h('div', { class: 'vs-load' }, bar, tip)));
      }
      if (middle.textContent !== v.middle) middle.textContent = v.middle;
      middle.classList.toggle('is-count', v.counting);
    }

    return {
      el,
      mount() { draw(); if (!params.still) timer = setInterval(() => draw(), TICK_MS); },
      refresh: draw,
      back: () => true, // no way back from here: the battle is on its way (Cancel was on J06). The router keeps the step: back and Escape do nothing
      unmount() { clearInterval(timer); },
    };
  },
};
