// The result (J09a victory, J09b defeat, J09c draw; #281): what happened, the score between the two, the numbers of both sides, and two buttons:
// Rematch (#354; J09d they ask first, J09e waiting, J09f nobody to play again) and Continue to the rewards. A dialog,
// so it also shows over the battle (.j-over): the battle stays in sight behind the card for `wait` ms, then the picture fades in.
// Its words and numbers come from model.js; the flow (flow.js) decides when it opens and what Continue leads to.

import { h, plate, panel } from '../../ui/index.js';
import { resultView, rematchView } from './model.js';
import { REMATCH_MS } from '../../actions.js';

const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default {
  route: 'result', kind: 'dialog', css: new URL('./result.css', import.meta.url).href,
  create({ store, actions, params = {}, close }) {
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
    const s = v.score;
    const score = s && h('div', { class: 'rs-score', role: 'group', 'aria-label': s.spoken },
      h('p', { class: 'rs-tally', 'aria-hidden': 'true' }, h('b', { class: 'rs-mine' }, s.me), h('i', {}, '\u2013'), h('b', {}, s.foe), s.draws && h('small', {}, s.draws)),
      h('p', { class: 'rs-caption', 'aria-hidden': 'true' }, s.caption));
    // the line and its bar have a place of their own, so the buttons stand still in every state; a screen reader hears the line change
    const line = h('p', { class: 'rs-ask-line', role: 'status' }), run = h('i');
    const bar = h('div', { class: 'rs-bar', 'aria-hidden': 'true', hidden: true }, run);
    const again = plate({ label: 'Rematch', size: 'l', onTap: () => { if (!leaving) actions?.rematch?.(r.id); } });
    const on = plate({ label: 'Continue', tone: 'yellow', size: 'l', onTap: go });
    again.classList.add('rs-again');
    let until = null;
    function ask(now = store.get()) {
      const m = rematchView(r, now.rematch);
      if (line.textContent !== m.line) line.textContent = m.line;
      line.dataset.state = m.state ?? '';
      again.disabled = m.disabled;
      const word = again.querySelector?.('.plate-label'); // (a test's stand-in for the DOM has none)
      if (word) word.textContent = m.label;
      for (const [button, yellow] of [[again, m.yellow], [on, !m.yellow]]) {
        button.classList.toggle('plate-yellow', yellow);
        button.classList.toggle('plate-steel', !yellow);
      }
      bar.hidden = m.state !== 'asked';
      if (bar.hidden) { until = null; return; }
      const end = now.rematch.until ?? null, left = now.rematch.left ?? end - performance.now(); // `left`: a made-up state, held still
      if (end !== null && end === until) return;
      until = end;
      // drawn once: CSS runs it out, however busy the battle behind the card is
      run.style.animation = 'none';
      void run.offsetWidth;
      run.style.animation = '';
      run.style.animationDelay = `${Math.min(0, Math.max(0, left) - REMATCH_MS)}ms`;
      run.style.animationPlayState = now.rematch.left === undefined ? '' : 'paused';
    }
    const card = panel({ tone: 'steel', class: 'rs-card' },
      h('p', { class: 'rs-after' }, v.after),
      h('h2', { class: `rs-title rs-${v.outcome}`, id: 'rs-title' }, v.title),
      h('p', { class: 'rs-line' }, v.line),
      h('div', { class: 'rs-table', role: 'table', 'aria-label': 'Both sides' },
        h('div', { class: 'rs-head', role: 'row' }, h('span', { role: 'columnheader' }, score), cell(v.me), cell(v.foe)),
        ...v.rows.map((row) => h('div', { class: 'rs-row', role: 'row' }, h('span', { class: 'rs-label', role: 'rowheader' }, row.label), h('span', { class: 'rs-me', role: 'cell' }, row.me), h('span', { class: 'rs-foe', role: 'cell' }, row.foe)))),
      h('div', { class: 'rs-ask' }, line, bar),
      h('div', { class: 'rs-go' }, again, on));
    ask();
    let placed = false;
    /** Tells the battle where the card lies, so the burning HQ moves beside it (#355): once, and not before it is in sight. In mount() the router still hides it: it has no size there (#425). */
    function place() {
      if (placed || !params.wait) return;
      const { left, right } = card.getBoundingClientRect();
      if (!(right > left)) return;
      placed = true;
      params.flow?.beside?.(left / globalThis.innerWidth, right / globalThis.innerWidth);
    }
    const el = h('div', { class: `result is-${v.outcome}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rs-title', 'data-code': v.code }, picture, h('div', { class: 'j-safe' }, card));
    return {
      el,
      refresh(state) {
        if (leaving) return;
        place();
        if (state.battle?.rematch?.battle === r.id) { // both said yes: the card goes, J07b comes (trip.js)
          leaving = true;
          params.flow?.rematched(r.id);
          close('rematch');
          return;
        }
        ask(state);
      },
      mount() {
        el.classList.toggle('is-calm', calm());
        if (!params.wait) { el.classList.add('is-pictured'); return; }
        timer = setTimeout(() => { timer = 0; el.classList.add('is-pictured'); }, params.wait);
      },
      unmount() { clearTimeout(timer); timer = 0; },
    };
  },
};
