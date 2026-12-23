// J06, finding an opponent (#279): a box in the hangar where Into battle was, with the clock, the battle's line and Cancel. The hangar and
// its figure stay; its buttons go while the box is up (search.css). A dialog of the router, so the phone's back button cancels too:
// trip.js hears the answer ('cancel', or null for back) and tells the server. `found`: the title says so for the second of the horn.

import { h, plate, panel } from '../../ui/index.js';
import { view, tipAt } from './model.js';
import { tipsOf } from '../versus/model.js';

const TICK_MS = 250; // the clock's seconds; the box draws nothing else

export default {
  route: 'search', kind: 'dialog', css: new URL('./search.css', import.meta.url).href,
  create({ store, stage = null, params = {}, close }) {
    const title = h('h2', { class: 'search-title', id: 'search-title' });
    const time = h('span', { class: 'search-clock', 'aria-hidden': 'true' });
    const line = h('p', { class: 'search-line' });
    const tip = h('p', { class: 'search-tip' }); // one of J07's tips, a new one every 6 s (#342)
    const busy = h('p', { class: 'search-busy', role: 'status' });
    const cancel = plate({ label: 'Cancel', onTap: () => close('cancel') });
    const box = panel({ tone: 'steel', class: 'search-box' },
      h('i', { class: 'search-hazard', 'aria-hidden': 'true' }),
      h('div', { class: 'search-head' }, title, time),
      h('div', { class: 'search-bar', 'aria-hidden': 'true' }, h('i')),
      line, tip, busy, h('div', { class: 'search-actions' }, cancel));
    const el = h('section', { class: 'search', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'search-title' }, box);
    if (params.still) el.classList.add('is-still');
    const began = performance.now();
    let timer = 0, last = '', door = null; // the hangar's roller door: shut while the search runs, up when the opponent is there (#407)
    const tips = tipsOf(store.get().player?.loadout);
    const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    function draw(state = store.get()) {
      const now = performance.now();
      const v = view(state, params.still ? params.elapsed ?? 0 : (now - began) / 1000, params.still ? state.search?.at ?? 0 : now);
      v.tip = tipAt(tips, params.still ? 0 : (now - began) / 1000, !!params.still || calm());
      const key = JSON.stringify(v);
      if (key === last) return;
      last = key;
      title.textContent = v.title;
      time.textContent = v.clock;
      line.textContent = v.line;
      tip.textContent = v.tip ?? '';
      busy.textContent = v.busy ?? '';
      busy.hidden = !v.busy;
      el.classList.toggle('is-found', v.found);
      if (door !== !!v.found) { door = !!v.found; stage?.door?.(door, { now: !!params.still, hold: true }); }
    }

    return {
      el,
      mount() { draw(); if (!params.still) timer = setInterval(() => draw(), TICK_MS); },
      refresh: draw,
      unmount() { clearInterval(timer); stage?.doorBack?.(); }, // the door as the player left it (under J07 app.js did it already, at once and without a sound)
    };
  },
};
