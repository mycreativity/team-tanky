// The question before the parts go (J05s, #472): what a camo costs and what is left. Opened by Your look with router.dialog; it answers
// 'yes' or null (Cancel, a tap beside it, back). The page does the buying, so a second tap here can never buy twice: the first closes it.

import { dialog, plate } from '../../ui/index.js';
import { question } from './model.js';

export default {
  route: 'camo_buy', kind: 'dialog', css: new URL('./look.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const q = question(store.get(), params.look);
    let done = false;
    const answer = (a) => { if (done) return; done = true; close(a); };
    const el = q
      ? dialog({ title: q.title, text: q.text, onClose: () => answer(null), actions: [
        plate({ label: 'Cancel', onTap: () => answer(null) }),
        plate({ label: q.label, tone: 'yellow', onTap: () => answer('yes') }),
      ] })
      : dialog({ title: 'Not for sale now', onClose: () => answer(null), actions: [plate({ label: 'Close', onTap: () => answer(null) })] });
    el.classList.add('camo-buy');
    return { el, back() { answer(null); return true; } };
  },
};
