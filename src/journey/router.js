// Which screen of the player journey is up (#267). Pure: the history, the module loader and the view come in from outside.
//
//   router.start(route, params)     the first screen (the hangar, or J01)
//   router.open(route, params)      on top; Promise true once it shows
//   router.replace(route, params)   in place of the top screen: the next step of the first start, unit to unit
//   router.dialog(route, params)    over the screen; Promise of its answer, null when it was closed without one
//   router.back()                   a dialog first, then the screen's own back(), then one step up
//   router.home()                   the hangar, with nothing on top
//   router.current, router.stack, router.onChange(fn)
//
// Every screen above the first, and every dialog, is one entry of the browser's history ({tanky: depth}), made inside the tap
// that opens it: Chrome passes over entries that no tap made. So the back button on the screen, the browser's and Android's
// (MainActivity.java: webView.goBack()) all arrive at the same place, `popstate`.
// One dialog at a time: a second takes the place of the first, which then answers null.
// A screen that is covered by another stays as it is, hidden, so a list is still where it was on the way back.
//
// A module (screens/index.js) is {route, kind: 'screen' | 'dialog' | 'sheet', css?, stage?, create(ctx) -> {el, mount?(params), refresh?(state),
// back?() -> true when it dealt with it, unmount?()}}. ctx gets `close(answer)` besides what `context` gives.
// `view`: {show(entry), hide(entry), add(entry), remove(entry)}: the DOM side (view.js).

const isOver = (e) => e.kind !== 'screen'; // a dialog or a sheet: what is under it stays in sight

export function createRouter({ history, onPop, load, view, context = {}, homeRoute = 'hangar', onError = () => {} }) {
  let stack = []; // [entry]; entry 0 has no history entry of its own
  let moving = null; // {promise, done}: our own history.go() is on its way
  const listeners = new Set();
  const depth = () => stack.length - 1;
  const top = () => stack[stack.length - 1] ?? null;

  function changed() { for (const fn of [...listeners]) fn(top()); }

  /** Moves the browser's history by `n` without acting on it; what comes next waits for it. */
  function go(n) {
    if (n === 0) return;
    if (!moving) { let done; const promise = new Promise((r) => { done = r; }); moving = { promise, done }; }
    history.go(n);
  }

  /** Builds the entry's screen; false when it was closed in the meantime or its files cannot be had. */
  async function build(entry) {
    try {
      const module = await load(entry.route);
      if (entry.gone) return false;
      Object.assign(entry, { kind: module.kind ?? entry.kind, module });
      entry.screen = module.create({ ...context, router: api, params: entry.params, close: (answer = null) => closeEntry(entry, answer) });
      view.add(entry);
      entry.screen.mount?.(entry.params);
      return true;
    } catch (err) {
      if (entry.gone) return false;
      onError(err, entry.route);
      return false;
    }
  }

  function discard(entry, answer = null) {
    if (entry.gone) return;
    entry.gone = true;
    if (entry.screen) { entry.screen.unmount?.(); view.remove(entry); }
    entry.answer?.(answer);
  }

  /** Shows what should be in sight: the top, and under a dialog the screen below it. */
  function arrange() {
    let covered = false;
    for (let i = stack.length - 1; i >= 0; i--) {
      const e = stack[i];
      if (!e.screen) continue; // still loading: what is under it stays
      if (covered) view.hide(e); else view.show(e, e === top());
      covered ||= !isOver(e);
    }
    changed();
  }

  /** Takes everything above `to` away. `byHistory`: the browser has already moved. */
  function cutTo(to, { answer = null, byHistory = false } = {}) {
    const out = stack.slice(to + 1);
    if (!out.length) return;
    stack = stack.slice(0, to + 1);
    for (const e of out.reverse()) discard(e, answer);
    if (!byHistory) go(-out.length);
    arrange();
  }

  function closeEntry(entry, answer) {
    const i = stack.indexOf(entry);
    if (i > 0) cutTo(i - 1, { answer });
  }

  async function push(entry) {
    if (moving) await moving.promise;
    stack.push(entry);
    history.pushState({ tanky: depth() }, '');
    const ok = await build(entry);
    if (entry.gone) return false;
    if (!ok) { closeEntry(entry, null); return false; }
    arrange();
    return true;
  }

  /** `entry` in the place of stack[i]; the old one stays in sight until the new one is there. */
  async function swap(i, entry) {
    const old = stack[i];
    const ok = await build(entry);
    const at = stack.indexOf(old); // the old one may be closed by now
    if (!ok || at < 0) { if (entry.screen) discard(entry); else entry.answer?.(null); return false; }
    stack[at] = entry;
    discard(old);
    arrange();
    return true;
  }

  onPop((state) => {
    const to = Number.isInteger(state?.tanky) ? state.tanky : 0;
    if (to === depth()) { const m = moving; moving = null; m?.done(); return; }
    if (moving) return; // an older step of our own; the last one ends at depth()
    if (to > depth()) { go(depth() - to); return; } // the browser's forward button: there is nothing there any more
    const e = top();
    if (to === depth() - 1 && !isOver(e) && e.screen?.back?.() === true) { go(depth() - to); return; } // dealt with in the screen: the entry stays
    cutTo(to, { byHistory: true });
  });

  const api = {
    async start(route, params = {}) {
      history.replaceState({ tanky: 0 }, '');
      const entry = { route, params, kind: 'screen' };
      stack = [entry];
      const ok = await build(entry);
      if (ok) arrange();
      return ok;
    },
    open: (route, params = {}) => push({ route, params, kind: 'screen' }),
    async replace(route, params = {}) {
      while (stack.length > 1 && isOver(top())) cutTo(depth() - 1);
      return swap(depth(), { route, params, kind: 'screen' });
    },
    dialog(route, params = {}) {
      return new Promise((answer) => {
        const entry = { route, params, kind: 'dialog', answer };
        if (top() && isOver(top())) swap(depth(), entry); else push(entry);
      });
    },
    back() {
      if (moving) return; // a second tap while the first is on its way
      if (depth() > 0) history.back(); else top()?.screen?.back?.();
    },
    async home(params = {}) {
      cutTo(0);
      if (top()?.route !== homeRoute) await swap(0, { route: homeRoute, params, kind: 'screen' });
    },
    /** New state for every screen in sight; a covered one gets it when it comes back (view.show). */
    refresh(state) { for (const e of stack) if (e.screen && !e.hidden) e.screen.refresh?.(state); },
    get current() { return top(); },
    get stack() { return stack.map((e) => e.route); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
  return api;
}
