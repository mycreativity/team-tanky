// The form of J10f and J10i: a kicker, a title, a line, one box and two buttons, over the hangar. Style: news.css.
import { h, plate } from '../../ui/index.js';

/** The router's {el, back} for it. It answers `yes.answer`, or null for Later and Back; `by.player` becomes true when the player answered: anything else that takes it away leaves it unseen. */
export function newsScreen({ close, by = null, kicker, title, say, box, yes, cls = '' }) {
  let done = false;
  const seen = () => { if (by) by.player = true; };
  const answer = (a) => { if (done) return; done = true; seen(); close(a); };
  const el = h('section', { class: `road-news ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'j-safe' },
      h('p', { class: 'news-kicker' }, kicker), h('h1', { class: 'news-title' }, title), h('p', { class: 'news-say' }, say), box,
      h('div', { class: 'news-buttons' }, plate({ label: 'Later', size: 'l', onTap: () => answer(null) }), plate({ label: yes.label, tone: 'yellow', size: 'l', onTap: () => answer(yes.answer) }))));
  return { el, keepsBack: true, back() { seen(); return false; } }; // the router closes it: back is an answer too
}
