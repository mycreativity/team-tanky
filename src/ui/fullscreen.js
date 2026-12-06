// Full screen helpers for the settings sheet (pure: take the document and screen as arguments).

export const fullscreenSupported = (doc) => !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
export const fullscreenActive = (doc) => !!(doc.fullscreenElement || doc.webkitFullscreenElement);

/** Enter or leave full screen; call from a tap. Never throws. Returns true if it entered. */
export async function toggleFullscreen(doc, scr) {
  try {
    if (fullscreenActive(doc)) {
      await (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
      return false;
    }
    const root = doc.documentElement;
    await (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' });
    try { await scr.orientation.lock('landscape'); } catch { /* not supported everywhere */ }
    return true;
  } catch { return false; /* refused: the row keeps showing the real state */ }
}
