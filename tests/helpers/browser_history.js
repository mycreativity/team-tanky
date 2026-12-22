/**
 * A browser's history for the tests of what moves it: go() and back() arrive later, as popstate. `safari`: as Safari and the iPhone app have it, a go() that has not
 * begun yet is dropped by the next one (#361; tried on iOS 27.2: go(-1) twice in one task, or with a promise between them, is one step back and one popstate; Chrome
 * does both steps).
 */
export function browserHistory({ safari = false } = {}) {
  let list = [null], at = 0, pop = () => {}, begun = null;
  const step = (n) => { const to = at + n; if (to < 0 || to >= list.length) { h.left ||= to < 0; return; } at = to; pop(list[at]); };
  const go = (n) => { if (safari) clearTimeout(begun); begun = setTimeout(step, 0, n); };
  const h = {
    left: false, // the page was left: back on the first entry
    pushState(s) { list = [...list.slice(0, at + 1), s]; at++; },
    replaceState(s) { list[at] = s; },
    go, back: () => go(-1), forward: () => go(1),
    /** The phone's own back button: no call of the page, so nothing drops it. */
    press: () => { setTimeout(step, 0, -1); },
    /** One listener: a new page (a reload) takes the place of the old one. */
    listen(fn) { pop = fn; },
    get state() { return list[at]; }, get length() { return list.length; }, get at() { return at; },
  };
  return h;
}
