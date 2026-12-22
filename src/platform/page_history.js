// The history of this page, moved one step at a time (#361).
//
// Safari, and with it the iPhone app, drops a history.go() when another one follows before it has begun: two steps back asked in one go are one step back and one
// `popstate`, and whoever counts on two waits for ever. Chrome takes both. So nothing here calls the browser's go() or back() itself: the journey's router
// (journey/router.js) and the battle's guard of back (ui/battle_back.js) move the history through this, the same one for both. Steps asked in one go become one go(n);
// steps asked while one is on its way wait until it has landed.
//
//   go(n), back()                    asks for steps; they begin when the running code is done
//   busy, still()                    whether steps are asked for or on their way; a promise for the moment none are
//   onPop(fn)                        fn(state, {last, stuck}) after every step, the player's own back too. last: no more are asked for, so this is where the history
//                                    stands. stuck: the step never came (there was nothing to go to, WAIT_MS long): `state` is that of the entry it stands on
//   state, pushState, replaceState   the browser's own

export const WAIT_MS = 1000;

/** `listen(fn)`: fn(state) at every popstate of `history`. */
export function createPageHistory(history, listen, { waitMs = WAIT_MS } = {}) {
  const fns = [];
  let due = 0; // steps asked for that have not begun
  let flying = null; // the timer of the step that is on its way
  let rest = null; // {promise, done} of still()

  function begin() {
    if (flying !== null) return;
    if (due === 0) { const r = rest; rest = null; r?.done(); return; }
    const n = due;
    due = 0;
    flying = setTimeout(() => landed(history.state, true), waitMs);
    history.go(n);
  }

  function landed(state, stuck = false) {
    clearTimeout(flying);
    flying = null;
    for (const fn of [...fns]) fn(state, { last: due === 0, stuck });
    begin();
  }
  listen((state) => landed(state));

  const api = {
    get state() { return history.state; },
    get busy() { return due !== 0 || flying !== null; },
    pushState(state, title) { history.pushState(state, title); },
    replaceState(state, title) { history.replaceState(state, title); },
    go(n) {
      due += n;
      queueMicrotask(begin);
    },
    back() { api.go(-1); },
    async still() {
      while (api.busy) {
        if (!rest) { let done; const promise = new Promise((r) => { done = r; }); rest = { promise, done }; }
        await rest.promise;
      }
    },
    onPop(fn) { fns.push(fn); },
  };
  return api;
}

let page = null;
/** The one of this page. */
export const pageHistory = () => (page ??= createPageHistory(globalThis.history, (fn) => globalThis.addEventListener('popstate', (e) => fn(e.state))));
