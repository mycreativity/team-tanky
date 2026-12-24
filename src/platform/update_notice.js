// The app's live-update line (platform/live_update.js) on the battle page alone (the tool pages, ?journey=0): "Update the app in the Play Store", "The server
// has a broken update; try again later", "Updating…" or, in the iOS app, "Update ready: close and reopen the app". A notice of the family of messages
// (#492, ui/messages.js) under the top bar; nothing to tap. In the game it is the hangar's (journey/app.js). A second call replaces the text.

import { createMessage } from '../ui/messages.js';

const made = new WeakMap(); // document -> the element

/** Shows `text` in the update line (made once). Returns the element. */
export function showUpdateNotice(doc, text) {
  let el = made.get(doc);
  if (!el) {
    el = createMessage('notice', { doc });
    el.classList.add('is-page');
    doc.body.append(el);
    made.set(doc, el);
  }
  el.set({ text });
  return el;
}
