// J10i (#487), once: the parts that came back to a player who ever paid for a unit, and the units he keeps. The parts are in his plate already. Answers 'camos' for See camos, else null;
// `params.by.player` as in news.js. result/flow.js opens it, before J10f when both wait.

import { h, grouped } from '../../ui/index.js';
import { refundView } from './model.js';
import { giftPicture, coin, mark } from './parts.js';
import { newsScreen } from './news_screen.js';

export default {
  route: 'road_refund', kind: 'dialog', css: new URL('./news.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const v = refundView(params.news ?? store.get().player?.roadNews) ?? { parts: 0, units: [], more: 0 };
    return newsScreen({ close, by: params.by, cls: 'is-refund', kicker: 'Units cost nothing now', title: 'Your parts are back', say: 'A unit is yours at its stop on your Tour of Duty. You get back what you paid, and keep the units.', yes: { label: 'See camos', answer: 'camos' },
      box: h('div', { class: `news-box${v.units.length ? '' : ' is-low'}` },
        h('div', { class: 'news-top' }, h('div', { class: 'news-parts' }, coin(50), h('b', {}, `+${grouped(v.parts)}`), h('small', {}, 'parts'))),
        h('div', { class: 'news-units' }, ...v.units.map((g) => h('span', { class: 'news-unit' }, giftPicture(g), h('b', {}, g.name), mark('done'))), v.more > 0 && h('span', { class: 'news-unit news-more' }, `+${v.more} more`))) });
  },
};
