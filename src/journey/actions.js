// What the screens call (#267): every action is a Promise of {ok: true, ...} | {ok: false, error, ...} and never rejects.
//
// At once:  setLoadout, setLook, seen. The screen shows the new state before the answer; an error puts the old one back and
//           goes to `onError(error, what)` (a toast).
// Waiting:  createPlayer, checkName, setName, setupDone, buy, search, stopSearch. `busy` in the store names the one that runs (checkName, typed
//           letter by letter, does not set it); while it runs a second one answers 'busy', so a double tap sends nothing.
// Offline:  'offline' at once, nothing changes and nothing is queued.

export function createActions({ store, link, onError = () => {} }) {
  const ask = async (what, args) => {
    if (store.get().conn !== 'online') return { ok: false, error: store.get().conn === 'maintenance' ? 'maintenance' : 'offline' };
    try { return await link.ask(what, args); } catch { return { ok: false, error: 'offline' }; }
  };

  async function atOnce(what, args, apply) {
    if (store.get().conn !== 'online' || !store.get().player) {
      const answer = { ok: false, error: store.get().player ? 'offline' : 'no-player' };
      onError(answer.error, what);
      return answer;
    }
    const id = store.change(apply);
    const answer = await ask(what, args);
    store.settle(id, answer.player ?? null);
    if (!answer.ok) {
      onError(answer.error, what);
      await resync(answer.error); // saves that overlap: the screen must end up as the server has it, whatever order they answered in
    }
    return answer;
  }

  /** The server's player after a failed change (not when there is no connection: nothing could have been applied there that we can ask for). */
  async function resync(error) {
    if (error === 'offline' || error === 'maintenance' || error === 'no-player') return;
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

  return {
    /** The whole row of six, null for a free place. */
    setLoadout: (loadout) => atOnce('loadout.set', { loadout }, () => ({ loadout })),
    /** {sticker} or {camo}, or both. */
    setLook: (look) => atOnce('look.set', look, () => look),
    /** The NEW badge of 'loadout' or 'look' is seen. */
    seen: (what) => (store.get().player?.news?.[what] ? atOnce('news.seen', { what }, (p) => ({ news: { ...p.news, [what]: false } })) : Promise.resolve({ ok: true })),
    createPlayer: (name) => waiting('player', 'player.create', name === undefined ? {} : { name }),
    checkName: (name) => ask('name.check', { name }),
    setName: (name) => waiting('name', 'name.set', { name }),
    setupDone: (what) => waiting('setup', 'setup.done', { what }),
    buy: (kind) => waiting(`buy:${kind}`, 'unit.buy', { kind }),
    /** The server's player again (after an answer that never came: did it go through?). */
    refreshPlayer: async () => { const answer = await ask('player.get', {}); if (answer.ok && answer.player) store.setPlayer(answer.player); return answer; },
    search: (vs = 'any') => waiting('search', 'search.start', { vs }),
    stopSearch: () => waiting('search', 'search.stop', {}),
    /** The result of battle `battle` is seen (#281): the welcome stops bringing it. */
    resultSeen: (battle) => ask('result.seen', { battle }),
  };
}
