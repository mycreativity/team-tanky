// The result (J09a victory, J09b defeat, J09c draw; #281): what happened, the score between the two, the numbers of both sides, and two buttons:
// Rematch (#354; J09d they ask first, J09e waiting, J09f nobody to play again) and Continue to the rewards. A dialog,
// so it also shows over the battle (.j-over): behind the card the battlefield stays (`field`, #454), or it is the hangar when there is none (J09g).
// Its words and numbers come from model.js; the flow (flow.js) decides when it opens and what Continue leads to.

import { h, plate, panel } from '../../ui/index.js';
import { EMOTES, emoteName, stopOfEmote } from '../../data/emotes.js';
import { createChoice } from '../../../ui/emote_choice.js';
import { giftWords, emoteGift, roadOf } from '../road/model.js';
import { COUNT_MS, countOf, grouped, here, resultView, rematchView } from './model.js';
import { REMATCH_MS } from '../../actions.js';

export default {
  route: 'result', kind: 'dialog', css: new URL('./result.css', import.meta.url).href,
  create({ store, actions, params = {}, close, emotes = null, toast = () => {} }) {
    const state = store.get();
    const r = (state.results ?? []).find((x) => x.id === params.id) ?? null;
    const v = resultView(r, state.player);
    let leaving = false;
    const go = () => {
      if (leaving) return;
      leaving = true;
      params.flow?.leaveBattle();
      close('continue');
    };
    if (!v) return { el: h('div', { class: 'result', role: 'dialog', 'aria-label': 'Battle result' }), mount() { queueMicrotask(() => close(null)); } };
    const boxes = { me: h('div', { class: 'rs-emote' }), foe: h('div', { class: 'rs-emote' }) }; // #503: above the portrait of who sent it
    const cell = (who) => h('div', { class: `rs-who rs-${who === v.me ? 'me' : 'foe'}` }, boxes[who === v.me ? 'me' : 'foe'], h('span', { class: 'rs-portrait' }, h('img', { src: who.portrait, alt: '' })), h('span', { class: 'rs-name' }, who.name));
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
    // J09h: over its battlefield both buttons count down once; a card that is put back (flow.js memo) does not begin again
    const memo = params.field ? params.flow?.memo?.(r.id) : null;
    const from = memo ? memo.countFrom ??= performance.now() : null;
    let tick = null;
    const locked = (id) => { const s = roadOf(store.get().catalog).stops.find((x) => x.id === stopOfEmote(id)); toast(s ? `${emoteName(id)}: on your Tour of Duty at ${grouped(s.points)} RP` : giftWords(emoteGift(id))); };
    const choice = emotes && params.field && createChoice({ ids: EMOTES.map((e) => e.id), owned: emotes.owned(), onPick: (id) => { emotes.send(id); }, onLocked: locked });
    let until = null;
    const countAt = (m) => params.count ?? countOf(from, performance.now(), m.state);
    function ask(now = store.get()) {
      const m = rematchView(r, now.rematch), n = countAt(m);
      clearTimeout(tick); tick = null;
      if (n > 0 && !params.count) tick = setTimeout(() => { if (!leaving) ask(); }, Math.max(20, from + COUNT_MS - (n - 1) * 1000 - performance.now() + 5));
      if (choice) { choice.el.hidden = !here(m.state); choice.set(emotes.ready && now.conn === 'online'); }
      if (line.textContent !== m.line) line.textContent = m.line;
      line.dataset.state = m.state ?? '';
      again.disabled = m.disabled || n > 0;
      on.disabled = n > 0;
      again.classList.toggle('is-counting', n > 0); on.classList.toggle('is-counting', n > 0);
      const go = on.querySelector?.('.plate-label');
      if (go) go.textContent = n ? `Continue\u2002${n}` : 'Continue';
      const word = again.querySelector?.('.plate-label'); // (a test's stand-in for the DOM has none)
      if (word) word.textContent = n ? `${m.label}\u2002${n}` : m.label;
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
      h('div', { class: 'rs-go' }, again, on), choice && choice.el);
    ask();
    const offs = [];
    let placed = false;
    /** Tells the battle where the card lies, so what was destroyed stands beside it (#355): once, not before it is in sight (in mount() the router still hides it: it has no size there, #425), and again when the screen has turned. */
    function place(again = false) {
      if ((placed && !again) || !params.field) return;
      const { left, right } = card.getBoundingClientRect();
      if (!(right > left)) return;
      placed = true;
      params.flow?.beside?.(left / globalThis.innerWidth, right / globalThis.innerWidth);
    }
    const turned = () => place(true);
    const el = h('div', { class: `result is-${v.outcome}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'rs-title', 'data-code': params.field ? v.code : 'J09g' }, h('div', { class: 'j-safe' }, card));
    return {
      el,
      keepsBack: true,
      /** Back is Continue, so it waits as Continue does. The router keeps the step, and Continue runs after it has: it takes it back itself. */
      back() {
        if (!countAt(rematchView(r, store.get().rematch))) queueMicrotask(go);
        return true;
      },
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
        if (params.field) globalThis.addEventListener?.('resize', turned);
        if (!choice) return;
        emotes.load(); // there already, but for a page that came straight to its card
        offs.push(emotes.onReady(() => { if (!leaving) ask(); }), emotes.onShow((m) => {
          if (leaving || (m.battle ?? r.id) !== r.id) return false;
          emotes.play(boxes[m.mine ? 'me' : 'foe'], m.id);
          return true;
        }));
      },
      unmount() {
        clearTimeout(tick);
        for (const off of offs) off();
        globalThis.removeEventListener?.('resize', turned);
      },
    };
  },
};
