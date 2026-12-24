// What the screens call (#267): every action is a Promise of {ok: true, ...} | {ok: false, error, ...} and never rejects.
//
// At once:  setLoadout, setLook, seen. The screen shows the new state before the answer; an error puts the old one back and
//           goes to `onError(error, what)` (a toast).
// Waiting:  createPlayer, checkName, setName, setupDone, buyLook, search, stopSearch. `busy` in the store names the one that runs (checkName, typed
//           letter by letter, does not set it); while it runs a second one answers 'busy', so a double tap sends nothing.
// Offline:  'offline' at once, nothing changes and nothing is queued.

import { camoOf } from './data/looks.js';
import { whyNot } from './switches.js';

export const REMATCH_MS = 20000; // #354: how long a yes counts when the server has not said yet (server/journey/manager.js REMATCH_S)
const LINE_MS = 6500; // a little longer than a word stays on the screen (src/ui/messages.js LONG_MS)
const LATE_MS = 1500; // ... and how long after it the page stops waiting for the server's word

export function createActions({ store, link, onError = () => {}, now = () => performance.now(), setTimeout: later = globalThis.setTimeout.bind(globalThis) }) {
  const ask = async (what, args) => {
    if (store.get().conn !== 'online') return { ok: false, error: whyNot(store.get().conn) };
    try { return await link.ask(what, args); } catch { return { ok: false, error: 'offline' }; }
  };

  /** `isDone(player)`: the player has what was asked for. Then no line about a failed save stays (#493: the save worked and only its answer was lost). */
  async function atOnce(what, args, apply, isDone = null) {
    if (store.get().conn !== 'online' || !store.get().player) {
      const answer = { ok: false, error: !store.get().player ? 'no-player' : store.get().conn === 'old' ? 'old' : 'offline' };
      onError(answer.error, what);
      return answer;
    }
    const id = store.change(apply);
    const answer = await ask(what, args);
    store.settle(id, answer.player ?? null);
    if (!answer.ok) {
      const hide = onError(answer.error, what); // what takes the line away again
      await resync(answer.error); // saves that overlap: the screen must end up as the server has it, whatever order they answered in
      if (isDone && typeof hide === 'function') whenDone(isDone, hide);
    }
    return answer;
  }

  /** `hide()` as soon as `isDone(player)`: at once, or with the welcome of the next connection, while the line can still be on the screen. */
  function whenDone(isDone, hide) {
    const done = () => { const { player } = store.get(); return !!player && isDone(player); };
    if (done()) { hide(); return; }
    const off = store.on((s) => s.player, () => { if (done()) { off(); hide(); } });
    later(off, LINE_MS);
  }

  /** The server's player after a failed change (not when there is no connection: nothing could have been applied there that we can ask for). */
  async function resync(error) {
    if (error === 'offline' || error === 'old' || error === 'maintenance' || error === 'no-player') return;
    const answer = await ask('player.get', {});
    if (answer.ok && answer.player) store.setPlayer(answer.player);
  }

  async function waiting(name, what, args) {
    if (store.get().busy) return { ok: false, error: 'busy' };
    store.set({ busy: name });
    try {
      const answer = await ask(what, args);
      if (answer.player) store.setPlayer(answer.player);
      return answer;
    } finally {
      store.set({ busy: null });
    }
  }

  const asked = (battle) => { const r = store.get().rematch; return r?.battle === battle && r.state === 'asked' ? r : null; };
  /** A yes that counts until `ms` from now; without a word by then, nobody answered (a lost push, a server that came back without it). */
  function waitFor(battle, ms) {
    const until = now() + ms;
    store.set({ rematch: { battle, state: 'asked', until } });
    later(() => { if (asked(battle)?.until === until) store.set({ rematch: { battle, state: 'silent' } }); }, ms + LATE_MS);
  }
  /** Yes to a rematch of battle `battle` (#354). The card shows it at once; a second tap while it counts asks nothing. */
  async function rematch(battle) {
    const was = store.get().rematch;
    if (was?.battle === battle && was.state !== 'wants') return { ok: false, error: 'busy' };
    waitFor(battle, REMATCH_MS);
    const answer = await ask('rematch.want', { battle });
    if (!asked(battle)) return answer; // a push was first
    if (answer.ok) { if (Number.isFinite(answer.ms)) waitFor(battle, answer.ms); return answer; }
    const lost = ['offline', 'old', 'timeout', 'server', 'maintenance'].includes(answer.error);
    // 'over' says what the rematch came to, when the server still knows; else, and from a server that knows no rematch, 'off': dimmed, no line
    store.set({ rematch: lost ? (was?.battle === battle ? was : null) : { battle, state: answer.state ?? 'off' } });
    if (lost) onError(answer.error, 'rematch.want');
    return answer;
  }

  return {
    rematch,
    /** This player goes on without a rematch of `battle` (Continue); a yes of its own goes with it. */
    leaveRematch: (battle) => ask('rematch.leave', { battle }),
    /** The whole row of six, null for a free place. */
    setLoadout: (loadout) => atOnce('loadout.set', { loadout }, () => ({ loadout }), (p) => String(p.loadout) === String(loadout)),
    /** {sticker} or {camo}, or both. */
    setLook: (look) => atOnce('look.set', look, () => look),
    /** The NEW badge of 'loadout' or 'look' is seen. */
    seen: (what) => (store.get().player?.news?.[what] ? atOnce('news.seen', { what }, (p) => ({ news: { ...p.news, [what]: false } })) : Promise.resolve({ ok: true })),
    /** What the Tour of Duty gave outside a battle is shown (J10i, J10f; #453, #487): gone here at once; the server lets go of it, or says it again at the next welcome. */
    roadSeen: () => (store.get().player?.roadNews ? atOnce('news.seen', { what: 'road' }, () => ({ roadNews: undefined })) : Promise.resolve({ ok: true })),
    createPlayer: (name) => waiting('player', 'player.create', name === undefined ? {} : { name }),
    checkName: (name) => ask('name.check', { name }),
    setName: (name) => waiting('name', 'name.set', { name }),
    setupDone: (what) => waiting('setup', 'setup.done', { what }),
    buyLook: (camo) => waiting(`buy:${camo}`, 'look.buy', { camo, price: camoOf(camo)?.get.price ?? 0 }),
    /** The server's player again (after an answer that never came: did it go through?). */
    refreshPlayer: async () => { const answer = await ask('player.get', {}); if (answer.ok && answer.player) store.setPlayer(answer.player); return answer; },
    search: (vs = 'any') => waiting('search', 'search.start', { vs }),
    stopSearch: () => waiting('search', 'search.stop', {}),
    /** The result of battle `battle` is seen (#281): the welcome stops bringing it. */
    resultSeen: (battle) => ask('result.seen', { battle }),
  };
}
