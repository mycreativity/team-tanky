// J11f (#399): the questions of the list. params: {what: 'remove', name} | {what: 'renew'}. Answers true for yes.
import { plate, dialog } from '../../ui/index.js';
import { REMOVE, RENEW, KEEP } from './model.js';

export default {
  route: 'friend_ask', kind: 'dialog', css: new URL('./friends.css', import.meta.url).href,
  create({ params, close }) {
    const q = params.what === 'remove' ? REMOVE(params.name) : RENEW;
    const el = dialog({ title: q.title, text: q.text, onClose: () => close(false), actions: [plate({ label: q.yes, tone: 'yellow', onTap: () => close(true) }), plate({ label: KEEP, onTap: () => close(false) })] });
    el.classList.add('friend-ask');
    return { el };
  },
};
