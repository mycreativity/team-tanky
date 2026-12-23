// The question before the parts go (J04k, #277; `look`: a camo's, J05s, #472): what it costs and what is left. Opened by the unit page and Your look with router.dialog; it answers
// 'yes' or null (Cancel, a tap beside it, back). The page does the buying, so a second tap here can never buy twice: the first closes it.

import { dialog, plate } from '../../ui/index.js';
import { question } from './model.js';
import { question as aboutLook } from '../look/model.js';
import { unitTable } from '../loadout/model.js';

export default {
  route: 'unit_buy', kind: 'dialog', css: new URL('./unit.css', import.meta.url).href,
  create({ store, params = {}, close }) {
    const q = params.look ? aboutLook(store.get(), params.look) : question(store.get(), params.kind, unitTable(params.units ?? []));
    let done = false;
    const answer = (a) => { if (done) return; done = true; close(a); };
    const el = q
      ? dialog({ title: q.title, text: q.text, onClose: () => answer(null), actions: [
        plate({ label: 'Cancel', onTap: () => answer(null) }),
        plate({ label: q.label, tone: 'yellow', onTap: () => answer('yes') }),
      ] })
      : dialog({ title: 'Not for sale now', onClose: () => answer(null), actions: [plate({ label: 'Close', onTap: () => answer(null) })] });
    el.classList.add('unit-buy');
    return { el, back() { answer(null); return true; } };
  },
};
