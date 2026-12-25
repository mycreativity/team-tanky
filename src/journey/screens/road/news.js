// J10f (#453, #487), once: what the Tour of Duty gave outside a battle, for who was here before it came or when it changed. Everything on one screen, however
// much it is: the parts, the insignia, the units and the camos; what does not fit is a number. The parts that came back for units are not here: J10i (refund.js) says those.
// Answers 'road' for See your tour, else null; `params.by.player` is true when the player closed it. result/flow.js opens it and tells the server.

import { h, grouped } from '../../ui/index.js';
import { rankInfo, RANKS } from '../../data/ranks.js';
import { giftWords, newsView } from './model.js';
import { giftPicture, coin } from './parts.js';
import { newsScreen } from './news_screen.js';

/** #503 (J10y): the emotes came, and this player was past their stops. */
const onlyEmotes = (v) => v.big.length > 0 && !v.parts && !v.pins.length && v.big.every((g) => g.what === 'emote');

export default {
  route: 'road_news', kind: 'dialog', css: new URL('./news.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const { player } = store.get(), v = newsView(params.news ?? player?.roadNews) ?? { parts: 0, pins: [], big: [], more: 0 }, r = rankInfo(player?.rank ?? 1);
    return newsScreen({ close, by: params.by, title: 'Tour of Duty', kicker: `${r.name} \u00b7 rank ${r.id} of ${RANKS.length}`, say: onlyEmotes(v) ? 'New: emotes. Tap your portrait in a battle to send one.' : 'You had come a long way already. All you passed is yours, at once.', yes: { label: 'See your tour', answer: 'road' }, box: h('div', { class: `news-box${v.big.length || v.more ? '' : ' is-low'}${v.parts || v.pins.length ? '' : ' is-big'}` },
      h('div', { class: 'news-top' },
        v.parts > 0 && h('div', { class: 'news-parts' }, coin(50), h('span', {}, h('b', {}, `+${grouped(v.parts)}`), h('small', {}, 'parts'))),
        ...v.pins.map((g) => h('span', { class: 'news-pin' }, giftPicture(g), g.name))),
      h('div', { class: 'news-big' }, ...v.big.map((g) => h('span', { class: `news-one is-${g.what}` }, giftPicture(g), h('small', {}, g.what === 'unit' ? g.name : giftWords(g)))),
        v.more > 0 && h('span', { class: 'news-one news-more' }, `+${v.more} more`))) });
  },
};
