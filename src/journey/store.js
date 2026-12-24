// The page's one state of the player journey (#267). Pure: no DOM, no socket; screens read it and never the socket.
//
//   store.get()          frozen {conn, player, catalog, search, battle, results, busy}
//   store.on(pick, fn)   fn(value, state) when pick(state) is another value than before; returns off()
//
//   conn      'connecting' | 'online' | 'offline' | 'maintenance' | 'old' (link.js: the server is on another protocol)
//   player    the server's Player with the open changes on top; null: none (J01), or not known yet (conn 'connecting')
//   search    null | {state: 'searching' | 'busy', elapsed, at}: `at` is this page's clock when it came
//   battle    null | {phase: 'found' | 'countdown' | 'running', id, ...}: 'countdown' has `endsAt`
//   results   the results not seen yet, oldest first
//   rematch   null | {battle, state: 'asked' | 'wants' | 'gone' | 'silent' | 'lapsed' | 'off', until?}: the rematch of one result (#354). 'asked':
//             this player's yes, counting until `until` (this page's clock); 'lapsed': the other one's went by unanswered; 'off': no rematch
//   friends   null (not known yet) | the player's friends (friends.js, #399)
//   switches  what the owner switched (switches.js, #480)
//   busy      null | the name of the action that waits for the server ('name', 'buy:heavy', 'search')
//
// An open change (change) shows at once and lies on top of the server's player until its answer (settle): an error drops it
// and the old state is back. A player with an older `rev` than the one here is ignored.
// The last player is kept on the device, so the hangar can draw before the socket answers. It is a picture only: buttons wait for 'online'.
//
// followLink(store, link) fills it from the socket. `link` (link.js, #268; debug/fake_link.js for made-up states):
//   link.ask(do, args)   Promise of the answer {ok: true, ...} | {ok: false, error, ...}; never rejects ('timeout', 'offline')
//   link.on(type, fn)    'conn' (fn(conn)) and every message by its type: 'welcome', 'player', 'catalog', 'search', 'found', 'countdown', 'result'

import { NONE } from './switches.js';

const KEY = 'wolfram.player';

const isNumber = Number.isFinite, isText = (v) => typeof v === 'string', isList = (v) => Array.isArray(v) && v.every(isText);
const hasAll = (o, keys, is) => !!o && typeof o === 'object' && keys.every((k) => is(o[k]));

/** Whether `p` has every field of a Player that a screen reads (src/net/journey_protocol.js): one kept by an older page may miss one. */
export const isPlayer = (p) => hasAll(p, ['rev', 'rp', 'rank', 'parts'], isNumber) && hasAll(p, ['name', 'setup', 'sticker', 'camo'], isText)
  && (isText(p.id) || isNumber(p.id)) && hasAll(p, ['units', 'stickers', 'camos'], isList)
  && Array.isArray(p.loadout) && p.loadout.length === 6 && p.loadout.every((k) => k === null || isText(k))
  && hasAll(p.stats, ['battles', 'won', 'destroyed', 'parts'], isNumber) && Array.isArray(p.lastParts) && p.lastParts.every(isNumber)
  && hasAll(p.news, ['loadout', 'look'], (v) => typeof v === 'boolean') && 'account' in p;

const readPlayer = (storage) => {
  try { const p = JSON.parse(storage?.getItem(KEY) ?? 'null'); return isPlayer(p) ? p : null; } catch { return null; }
};

export function createStore({ storage = null, initial = {}, now = Date.now } = {}) {
  let base = initial.player ?? readPlayer(storage); // the server's player
  let changes = []; // [{id, apply}] in the order of the taps
  let lastId = 0;
  const listeners = new Set();
  const shown = () => (base ? Object.freeze(changes.reduce((p, c) => ({ ...p, ...c.apply(p) }), base)) : null);
  let state = Object.freeze({ conn: 'connecting', catalog: null, search: null, battle: null, results: [], rematch: null, friends: null, busy: null, switches: NONE, ...initial, player: shown() });

  function set(patch) {
    state = Object.freeze({ ...state, ...patch });
    for (const l of [...listeners]) {
      if (!listeners.has(l)) continue; // taken off by one before it
      const value = l.pick(state);
      if (Object.is(value, l.last)) continue;
      l.last = value;
      l.fn(value, state);
    }
  }
  function keep() {
    try { if (base) storage?.setItem(KEY, JSON.stringify(base)); else storage?.removeItem(KEY); } catch { /* no storage: the hangar draws after the welcome */ }
  }
  /** The server's player; false when it is older than the one here. */
  function take(player) {
    if (player && base && player.id === base.id && player.rev < base.rev) return false;
    if (player?.id !== base?.id) { changes = []; if (state.friends) state = Object.freeze({ ...state, friends: null }); } // another player: nothing open belongs to it
    const look = player?.counts?.look;
    base = Number.isFinite(look?.ago) ? { ...player, counts: { ...player.counts, look: { ...look, got: now() } } } : player; // #484: the fire counts on from here (rank_looks.js ownFigure)
    keep();
    return true;
  }
  return {
    get: () => state,
    on(pick, fn) {
      const l = { pick, fn, last: pick(state) };
      listeners.add(l);
      return () => listeners.delete(l);
    },
    set,
    setPlayer(player) { if (take(player)) set({ player: shown() }); },
    /** Shows `apply(player)` (the changed fields) at once; returns the id for settle. */
    change(apply) {
      changes = [...changes, { id: ++lastId, apply }];
      set({ player: shown() });
      return lastId;
    },
    /** The answer to change `id`: the server's player, or nothing after an error. */
    settle(id, player = null) {
      changes = changes.filter((c) => c.id !== id);
      if (player) take(player);
      set({ player: shown() });
    },
  };
}

/** Keeps the store up to date with what the link says; returns off(). */
export function followLink(store, link, { now = () => performance.now() } = {}) {
  const offs = [
    link.on('conn', (conn) => store.set({ conn, ...(conn === 'online' ? null : { search: null }) })), // the server forgets a search with its connection
    link.on('welcome', (m) => {
      if (m.state === 'maintenance') { store.set({ conn: 'maintenance' }); return; } // says nothing about the player: never J01 on it
      store.setPlayer(m.player ?? null);
      store.set({ conn: 'online', catalog: m.catalog ?? store.get().catalog, battle: m.battle ? { ...m.battle, phase: 'running' } : null, results: m.results ?? [], search: null, switches: m.switches ?? NONE });
      if (store.get().rematch?.state === 'wants') store.set({ rematch: null }); // the server says it again after the welcome, if it still holds (#354)
    }),
    link.on('switches', (m) => store.set({ switches: m.switches })), // #480
    link.on('player', (m) => store.setPlayer(m.player)),
    link.on('catalog', (m) => { if (!(m.catalog?.rev < store.get().catalog?.rev)) store.set({ catalog: m.catalog }); }), // an older one that comes late: kept out (#270)
    link.on('search', (m) => store.set({ search: m.state === 'stopped' ? null : { state: m.state, elapsed: m.elapsed ?? 0, at: now() } })),
    link.on('found', ({ type, battle, ...rest }) => store.set({ search: null, battle: { ...rest, id: battle, phase: 'found' }, ...(rest.rematch && { rematch: null }) })), // #354: that offer is done
    link.on('countdown', (m) => {
      const b = store.get().battle;
      if (b?.id === m.battle) store.set({ battle: { ...b, phase: 'countdown', endsAt: now() + m.ms } });
    }),
    link.on('rematch', ({ battle, state }) => { // #354
      const was = store.get().rematch, mine = was?.battle === battle ? was.state : null;
      if (state === 'wants' && mine === 'asked') return; // both said yes: the battle is on its way
      store.set({ rematch: { battle, state: state === 'silent' && mine !== 'asked' && mine !== 'silent' ? 'lapsed' : state } });
    }),
    link.on('result', (m) => {
      const { results, battle } = store.get();
      const result = m.result ?? m;
      store.set({ results: [...results.filter((r) => r.id !== result.id), result], battle: battle?.id === result.id ? null : battle });
    }),
  ];
  return () => { for (const off of offs) off(); };
}
