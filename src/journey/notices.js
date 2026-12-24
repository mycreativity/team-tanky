// The messages of the hangar and the screens round it (#492, design J12a, J12b; the family's rules and looks: src/ui/messages.js, .css): the one notice
// that lasts, and the word that goes by itself. The notice lies between the screens and the windows, so it stays behind a window in the dark; the word
// lies over both. journey.css says where the notice stands on each screen (#journey[data-place]: under a dialog it stays where it was).
//
//   const messages = createNotices({ root, store, storage });
//   messages.toast(text, { good, news });   // red: it did not work; good: it did; news: asks nothing, waits while a window is open
//   messages.update(text);                  // the app's line (platform/live_update.js); shows in the hangar only, so never in a battle
//   messages.check();                       // after a change of screen or window

import { createMessage, createWord, hug, noticeOf } from '../ui/messages.js';
import { dismiss, messageOf } from './switches.js';

export function createNotices({ root, store, storage = null, doc = document }) {
  const layer = doc.createElement('div');
  layer.className = 'j-notices';
  root.insertBefore(layer, root.querySelector('.j-over'));
  let update = null, gone = null, key = ''; // gone: the message that was taken away, also without storage
  const el = createMessage('notice', { doc, onClose() { const m = messageOf(store.get(), storage); if (m) { gone = m.id; dismiss(m, storage); } check(); } });
  el.hidden = true;
  layer.append(el);
  const toast = createWord(root.querySelector('.j-notes'), { doc, busy: () => root.classList.contains('has-over') });

  function check() {
    const state = store.get(), message = messageOf(state, storage), home = root.dataset.place === 'hangar';
    const n = noticeOf({ conn: state.conn, update, message: message && message.id !== gone ? message : null, home });
    root.classList.toggle('is-lost', n?.kind === 'connection');
    const now = n ? `${root.dataset.place}|${n.kind}|${n.text}` : '';
    if (now !== key) {
      key = now;
      el.hidden = !n;
      if (n) { el.dataset.kind = n.kind; el.set(n); hug(el); }
    }
    toast.free();
  }
  store.on((s) => `${s.conn}|${s.switches?.message?.id ?? ''}|${s.switches?.message?.text ?? ''}`, check);
  doc.defaultView?.addEventListener('resize', () => { if (!el.hidden) hug(el); if (!toast.element.hidden) hug(toast.element); });
  return { toast, check, update(text) { update = text; check(); } };
}
