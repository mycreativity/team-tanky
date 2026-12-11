// The app's live-update line (platform/live_update.js): "Update the app in the Play Store", "The server
// has a broken update; try again later", "Updating…" or, in the iOS app, "Update ready: close and
// reopen the app". One line in the style of net/outdated.js's
// "New version" (style.css #update-notice), with no button: there is nothing to tap. A second
// call replaces the text of the line that is there.

export const UPDATE_NOTICE_ID = 'update-notice';

/** Shows `text` in the update line (made once). Returns the element. */
export function showUpdateNotice(doc, text) {
  let el = doc.getElementById(UPDATE_NOTICE_ID);
  if (!el) {
    el = doc.createElement('div');
    el.id = UPDATE_NOTICE_ID;
    el.setAttribute('role', 'status');
    doc.body.append(el);
  }
  el.textContent = text;
  return el;
}
