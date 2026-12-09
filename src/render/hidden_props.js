// The prop ids a view has hidden through the stage (structure_view.js: the trees and small props a building clears), kept apart from the
// view's items: an item may be dropped and made again, the props stay hidden until reset() shows every one again.

/** {hide(id), reset()} over `setHidden(id, bool)`. */
export function createHiddenProps(setHidden) {
  const ids = new Set();
  return {
    hide(id) { setHidden?.(id, true); ids.add(id); },
    reset() { for (const id of ids) setHidden?.(id, false); ids.clear(); },
    get size() { return ids.size; },
  };
}
