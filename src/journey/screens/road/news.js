// J10f (#453), once: what the rank road gave outside a battle, for who was here before it came or when it changed. Everything on one screen, however
// much it is: the parts (with those that came back because a unit costs less now), the insignia, the units and the camos; what does not fit is
// a number. Answers 'road' for See the road, else null; `params.by.player` is true when the player closed it. result/flow.js opens it and tells the server.

import { h, plate, grouped } from '../../ui/index.js';
import { rankInfo, RANKS } from '../../data/ranks.js';
import { newsView } from './model.js';
import { giftPicture, coin } from './parts.js';

export default {
  route: 'road_news', kind: 'dialog', css: new URL('./news.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const { player, catalog } = store.get(), v = newsView(params.news ?? player?.roadNews ?? {}, catalog), r = rankInfo(player?.rank ?? 1);
    let done = false;
    const seen = () => { if (params.by) params.by.player = true; };
    const answer = (a) => { if (done) return; done = true; seen(); close(a); };
    const el = h('section', { class: 'road-news', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'The rank road' },
      h('div', { class: 'j-safe' },
        h('p', { class: 'news-kicker' }, `${r.name} \u00b7 rank ${r.id} of ${RANKS.length}`), h('h1', { class: 'news-title' }, 'The rank road'),
        h('p', { class: 'news-say' }, 'You had come a long way already. All you passed is yours, at once.'),
        h('div', { class: `news-box${v.big.length || v.more ? '' : ' is-low'}` },
          h('div', { class: 'news-top' },
            v.parts > 0 && h('div', { class: 'news-parts' }, coin(50), h('span', {}, h('b', {}, `+${grouped(v.parts)}`), h('small', {}, v.back ? `${grouped(v.back)} came back: a unit costs less now` : 'parts'))),
            ...v.pins.map((g) => h('span', { class: 'news-pin' }, giftPicture(g), g.name))),
          h('div', { class: 'news-big' }, ...v.big.map((g) => h('span', { class: 'news-one' }, giftPicture(g), h('small', {}, g.what === 'camo' ? `${g.name} camo` : g.name))),
            v.more > 0 && h('span', { class: 'news-one news-more' }, `+${v.more} more`))),
        h('div', { class: 'news-buttons' }, plate({ label: 'Later', size: 'l', onTap: () => answer(null) }), plate({ label: 'See the road', tone: 'yellow', size: 'l', onTap: () => answer('road') }))));
    return { el, keepsBack: true, back() { seen(); return false; } }; // the router closes it: back is an answer too
  },
};
