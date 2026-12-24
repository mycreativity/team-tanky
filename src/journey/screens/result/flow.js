// The way from the end of a battle through the result and the rewards (#281). Pure: no DOM; app.js gives it the store, the router and the
// actions, tests/journey_result.test.js steps it with stand-ins.
//
//   J09 (route 'result', a dialog: it also shows over the battle, in .j-over) -> J10 (route 'rewards', a dialog over the hangar) -> home
//
// What it shows comes from store.results: the `result` push at the end of a battle, or welcome.results after a break (the app was closed,
// the connection was lost). Each result shows once: `result.seen {battle}` goes when the player leaves its J10 (or its J09 when it has no
// rewards). Until the server has that, every welcome brings it again, so the ids that are done are also kept on the device: one that comes
// back is not shown again, only `result.seen` is sent again.
//
// A rematch (#354): J09's two yeses take the battle straight to J07b, without J10. A result that gave nothing new is seen then; one with a new
// rank, units or looks is kept `later` (also on the device, as the app may close in between): it comes when the player is back in the hangar,
// the oldest first, from its J10c on (from the count on when it passed a small stop of the Tour of Duty). Continue on J09 tells the server that there is no rematch.
//
// When: after the battle's own end (`ended()`; ui/battle_end.js endTimes: the HQ goes up first, and the battlefield stays behind the card, #454), or whenever the
// hangar is up with nothing on top. Something that takes it away before the player is through (back on J09, the trip going home) only puts it back where it was.
//
//   const after = createResultFlow({store, router, actions, storage, inBattle, current, toHangar, beside})
//   after.ended(result)  the battle's own end (host.onResult). The result of the battle on screen (`current()`, its id) counts as its end
//                        too: the server ended it without a last state (it is going down: a draw, J09c, #283)
//   after.check()        look again; it follows the store's results and connection and the router by itself
//   after.busy           a result or its rewards are on screen

import { stepsOf, passedStops, newLooks } from './model.js';
import { newsView, refundView } from '../road/model.js';
import { PLAIN, endTimes } from '../../../ui/battle_end.js';

export const SEEN_KEY = 'wolfram.results.done';
export const LATER_KEY = 'wolfram.results.later';
export const ROAD_KEY = 'wolfram.road.news'; // the news of the road that was shown last (J10f)
export const REFUND_KEY = 'wolfram.road.refund'; // the refund that was shown (J10i): that alone, as the rest of the news can grow while it is on screen
export const KEEP = 30; // ids kept on the device
export const ENDED_MS = 15000; // the result push may come this long after the battle's own end and still show over the battle
export const FAST_MS = 50; // a dialog that answers within this did not open

export function createResultFlow({
  store, router, actions, storage = null, inBattle = () => false, current = () => null, toHangar = () => {}, beside = () => {}, pictures = null, now = () => Date.now(), setTimeout: later = globalThis.setTimeout,
}) {
  const done = new Set(read(SEEN_KEY));
  const later_ = new Set(read(LATER_KEY)); // results whose new things wait for the hangar
  const memo = new Map(); // id -> {step: 'result' | index into stepsOf, field: J09 stood over its battlefield, counted}
  let open = null; // the id on screen
  let endedAt = -Infinity, endedId = null; // the last battle's own end: when, and its id
  let times = PLAIN, holding = 0; // what follows it when (endTimes); above 0 while the HQ still goes up
  const shown = {}; // the word of what this page showed last, by key: the device may have no storage
  let told = null; // the news of the road this page has told the server about since the last welcome: a server that refuses is not asked again and again
  let leaving = false; // finish(id, route) is on its way to that route
  let showing = null; // a Promise while a screen of ours is being opened

  function read(at) { try { const v = JSON.parse(storage?.getItem(at) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }
  function keep(at = SEEN_KEY, ids = done) { try { storage?.setItem(at, JSON.stringify([...ids].slice(-KEEP))); } catch { /* no storage: the server's seen is enough */ } }

  const results = () => store.get().results ?? [];
  const ours = () => router.stack.some((r) => r === 'result' || r === 'rewards');
  const idle = () => router.stack.length === 1 && router.stack[0] === 'hangar' && !router.opening && !leaving; // not when a tap on J10 is on its way to the road, a unit or the look

  /** Done ones that came back (a seen that never arrived): out of the store, and seen again. */
  function sweep() {
    const back = results().filter((r) => done.has(r.id));
    if (!back.length) return;
    store.set({ results: results().filter((r) => !done.has(r.id)) });
    if (store.get().conn !== 'online') return;
    for (const r of back) actions.resultSeen?.(r.id); // only after a welcome that brought it again
  }

  function check() {
    sweep();
    if (showing || (open && ours())) return;
    // what waits from before a rematch comes first, but only in a hangar with no battle; over a battle it never shows
    const kept = !inBattle() && !store.get().battle ? results().find((x) => later_.has(x.id)) : null;
    const list = results().filter((x) => !later_.has(x.id));
    const r = kept ?? list.find((x) => x.id === open) ?? list.find((x) => x.id === current()) ?? list[0]; // the battle on screen first
    if (!r) { open = null; roadNews(); return; }
    if (inBattle() && holding) return; // ended() looks again then
    const fresh = inBattle() && (now() - endedAt < ENDED_MS || (r.id === current() && !!memo.get(r.id)?.field)); // put back over its battlefield, however long it was open
    if (!(fresh || (!inBattle() && idle()))) return;
    show(r, fresh);
  }

  function tell(word) { if (store.get().conn !== 'online' || told === word) return; told = word; actions.roadSeen?.(); }

  /**
   * What the Tour of Duty gave outside a battle, once, when the hangar is up with nothing on top and no result waits: first the parts that came back for units (J10i, #487), then the rest
   * (J10f, #453). The server lets go of both together, so it hears it when both are answered; what was seen is kept on the device too: offline it does not come back.
   */
  async function roadNews() {
    const { player, battle } = store.get(), news = player?.roadNews;
    if (!news || !idle() || inBattle() || battle) return;
    const word = JSON.stringify([player.id, news]); // two accounts on one phone may have the same news
    const words = { [ROAD_KEY]: word, [REFUND_KEY]: JSON.stringify([player.id, news.refund ?? null]) };
    const had = (key) => { try { return shown[key] === words[key] || storage?.getItem(key) === words[key]; } catch { return shown[key] === words[key]; } };
    const next = refundView(news) && !had(REFUND_KEY) ? { route: 'road_refund', key: REFUND_KEY } : newsView(news) && !had(ROAD_KEY) ? { route: 'road_news', key: ROAD_KEY } : null;
    if (!next) { tell(word); return; }
    const by = { player: false }; // the screen says so when the player closed it: an answer of null is also a file that did not come, or something else that took it away
    showing = router.dialog(next.route, { news, by });
    const answer = await showing;
    showing = null;
    if (!by.player) return; // not seen: it comes the next time the hangar is up
    shown[next.key] = words[next.key];
    try { storage?.setItem(next.key, words[next.key]); } catch { /* as above */ }
    const same = JSON.stringify(store.get().player?.roadNews) === JSON.stringify(news); // what came in while J10i was open has not been shown: the server keeps it, and check() goes on with it
    if (next.route === 'road_news' || (same && (!newsView(news) || had(ROAD_KEY)))) tell(word);
    if (answer === 'road') await router.open('road');
    else if (answer === 'camos') await router.open('look', { what: 'camo' }); // what is left comes when the hangar is back
    check();
  }

  async function show(r, fresh) {
    open = r.id;
    const m = memo.get(r.id) ?? { step: 'result', field: false, counted: false };
    memo.set(r.id, m);
    if (later_.has(r.id)) { // J09 and the count were passed by with the rematch: from the first new thing on
      if (m.step === 'result') Object.assign(m, passedStops(r, store.get().catalog) || newLooks(r).length ? { step: 0 } : { step: 1, counted: true }); // a small stop and a new look (#484) show on the count itself (J10e)
      if (!idle()) { showing = Promise.resolve(router.home?.()); await showing; showing = null; }
    }
    if (m.step === 'result') {
      showing = Promise.resolve();
      m.field = fresh;
      const t0 = now();
      const card = router.dialog('result', { id: r.id, field: fresh, flow: api });
      pictures?.(r); // the card stands: the end of the battle is over (#484)
      const answer = await card;
      showing = null;
      if (answer === 'rematch') return; // rematched() has seen to the result
      if (open !== r.id || done.has(r.id)) return;
      if (answer === 'continue' && r.reason !== 'left' && r.reason !== 'server') actions.leaveRematch?.(r.id);
      if (answer !== 'continue') { // taken away (back, the trip going home): put back
        if (now() - t0 < FAST_MS) { m.field = false; return; } // it could not be built: no second try at once; over a battle the trip leads to the hangar
        // the J07 of a battle that is over, kept under the card (#279): without the card it would stand there, and back does nothing on it
        if (!inBattle() && !store.get().battle && router.stack.at(-1) === 'versus') { showing = Promise.resolve(router.home?.()); await showing; showing = null; }
        queueMicrotask(check);
        return;
      }
      if (!stepsOf(r).length) { finish(r.id); return; } // no rewards (a server before #270): the result alone
      m.step = 0;
      if (results().some((x) => later_.has(x.id))) { // an older one first; this one then goes on at its J10
        if (!idle()) { showing = Promise.resolve(router.home?.()); await showing; showing = null; }
        open = null;
        check();
        return;
      }
      if (!idle()) { showing = Promise.resolve(router.home?.()); await showing; showing = null; } // J07 under it (the trip kept it, #279): the hangar first
    }
    const t0 = now();
    pictures?.(r);
    showing = router.dialog('rewards', { id: r.id, flow: api }); // over the hangar (#305); it answers when it is closed
    await showing;
    showing = null;
    if (!done.has(r.id) && now() - t0 < FAST_MS) return; // answered at once (it could not be built): no second try, or this would loop
    check(); // the next result; or, when it was taken away before the player was through, this one again
  }

  /** The player is through with result `id`: seen, here and on the server. `then` 'hangar' | a route to open over the hangar | null (no move: the dialog closes itself). */
  function finish(id, then = 'hangar') {
    if (done.has(id)) return;
    done.add(id);
    keep();
    memo.delete(id);
    if (later_.delete(id)) keep(LATER_KEY, later_);
    if (open === id) open = null;
    store.set({ results: results().filter((r) => r.id !== id) });
    actions.resultSeen?.(id);
    if (then === null) return; // the screen goes by the router's own back
    leaving = then !== 'hangar';
    const home = router.home?.();
    Promise.resolve(home).then(() => {
      if (leaving) router.open(then);
      leaving = false;
      check(); // the next one, if more came in while the app was closed
    });
  }

  let known = new Set(results().map((r) => r.id));
  function arrived(list) {
    const fresh = (list ?? []).filter((r) => !known.has(r.id));
    known = new Set((list ?? []).map((r) => r.id));
    const end = inBattle() && current() !== null && current() !== endedId ? fresh.find((r) => r.id === current()) : null;
    if (end) api.ended(end); else check(); // no last state came (yet): the push is the end
  }

  const offs = [
    store.on((s) => s.results, arrived),
    store.on((s) => s.player?.roadNews, () => check()),
    store.on((s) => s.conn, () => { told = null; check(); }), // online again: seen goes again for the ones that came back
    router.onChange?.(() => check()),
  ].filter(Boolean);

  const api = {
    /** Resolves when the pictures of result `r` are here (pictures.js); null: nobody fetches them. */
    pictures,
    /** `result`: the match's, or the record of the server (battle_end.js reads both). Said again, the last one counts: the battle draws its end a moment after the push. */
    ended(result = null) {
      endedAt = now(); endedId = current(); times = endTimes(result);
      holding++;
      later(() => { if (--holding === 0) check(); }, times.card);
    },
    stop() { for (const off of offs.splice(0)) off(); },
    check,
    get busy() { return !!open; },
    /**
     * The trip goes home (app.js ui.home): a result or its rewards that are on the screen stay, the battle goes from under them; all else goes, also J07 (kept
     * under the card, #279, no way back of its own). `busy` is not enough (#505): back can take the card away for a moment, or for good when it was up too
     * briefly to have been built, and then J07 was left over the hangar.
     */
    home() { if (!ours()) router.home?.(); },
    /** What the screens keep about a result, so one that is put back starts where it was. */
    memo: (id) => memo.get(id) ?? null,
    /** J09 stands over the battle and covers the screen from `from` to `to` (shares of its width): the battle shows what was destroyed beside it (#355, #454). */
    beside(from, to) { if (inBattle()) beside(from, to); },
    /** J09's Continue: the battle leaves the screen first. */
    leaveBattle() { if (inBattle()) toHangar(); },
    finish,
    /** J09 of result `id` gives way to a rematch: no J10 now. */
    rematched(id) {
      const r = results().find((x) => x.id === id);
      if (!r || done.has(id)) return;
      memo.delete(id);
      if (open === id) open = null;
      if (stepsOf(r).length > 2 || passedStops(r, store.get().catalog) || newLooks(r).length) { later_.add(id); keep(LATER_KEY, later_); } else finish(id, null);
    },
  };
  check(); // results the welcome brought before this was made: the app was closed after a battle
  return api;
}
