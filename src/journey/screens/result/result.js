// The result (J09a victory, J09b defeat, J09c draw; #281): what happened, the numbers of both sides, and Continue to the rewards. A dialog,
// so it also shows over the battle (.j-over): the battle stays in sight behind the card for `wait` ms, then the picture fades in.
// Its words and numbers come from model.js; the flow (flow.js) decides when it opens and what Continue leads to.

import { h, plate, panel } from '../../ui/index.js';
import { resultView } from './model.js';

const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default {
  route: 'result', kind: 'dialog', css: new URL('./result.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const state = store.get();
    const r = (state.results ?? []).find((x) => x.id === params.id) ?? null;
    const v = resultView(r, state.player);
    let timer = 0, leaving = false;
    const go = () => {
      if (leaving) return;
      leaving = true;
      params.flow?.leaveBattle();
      close('continue');
    };
    if (!v) return { el: h('div', { class: 'result', role: 'dialog', 'aria-label': 'Battle result' }), mount() { queueMicrotask(() => close(null)); } };
    const picture = h('img', { class: 'rs-picture', src: v.picture, alt: '', decoding: 'async' });
    const cell = (who) => h('div', { class: `rs-who rs-${who === v.me ? 'me' : 'foe'}` }, h('span', { class: 'rs-portrait' }, h('img', { src: who.portrait, alt: '' })), h('span', { class: 'rs-name' }, who.name));
    const card = panel({ tone: 'steel', class: 'rs-card' },
      h('p', { class: 'rs-after' }, v.after),
      h('h2', { class: `rs-title rs-${v.outcome}`, id: 'rs-title' }, v.title),
      h('p', { class: 'rs-line' }, v.line),
      h('div', { class: 'rs-table', role: 'table', 'aria-label': 'Both sides' },
        h('div', { class: 'rs-head', role: 'row' }, h('span', { role: 'columnheader' }), cell(v.me), cell(v.foe)),
        ...v.rows.map((row) => h('div', { class: 'rs-row', role: 'row' }, h('span', { class: 'rs-label', role: 'rowheader' }, row.label), h('span', { class: 'rs-me', role: 'cell' }, row.me), h('span', { class: 'rs-foe', role: 'cell' }, row.foe)))),
      h('div', { class: 'rs-go' }, plate({ label: 'Continue', tone: 'yellow', size: 'l', onTap: go })));
    const el = h('div', { class: `result is-${v.outcome}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rs-title', 'data-code': v.code }, picture, h('div', { class: 'j-safe' }, card));
    return {
      el,
      mount() {
        if (!params.wait) { el.classList.add('is-pictured'); return; }
        el.classList.toggle('is-calm', calm());
        const { left, right } = card.getBoundingClientRect();
        params.flow?.beside?.(left / globalThis.innerWidth, right / globalThis.innerWidth);
        timer = setTimeout(() => { timer = 0; el.classList.add('is-pictured'); }, params.wait);
      },
      back() { go(); return true; },
      unmount() { clearTimeout(timer); timer = 0; },
    };
  },
};
