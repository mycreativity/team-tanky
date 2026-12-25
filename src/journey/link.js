// The journey's one connection to the server (#268): hello, asks with their answers, pushes, and the battle's connection over the same
// socket. No DOM, so the tests and #283's end-to-end test use it in Node. The messages: src/net/journey_protocol.js.
//
// It stands on src/net/client.js connectGame (token, backoff, phones that sleep, wake lock), given two options of #267: `journey` (the
// hello says journey: 1) and `onOther` (message types that file does not know).
//
//   const link = createLink({ url });
//   link.conn                       'connecting' | 'online' | 'offline' | 'maintenance' | 'old'. A lost connection is 'connecting' for graceMs
//                                   first, so a phone that comes back from its lock screen shows no strip; a server that goes down for an
//                                   update, or has no player store, is 'maintenance' at once. It keeps trying by itself.
//                                   'old' (#498): the server answers, but on another protocol: there is a connection, and nothing can be asked
//   link.ask(what, fields)          Promise of {ok: true, player?, ...} or {ok: false, error, ...}; never rejects. 'offline': not sent, or the
//                                   connection was lost before the answer (it may have been done: every ask can be sent again); 'timeout'; 'old': not sent
//   link.on(type, fn)               returns off(). 'conn' (conn), 'welcome' (the hangar's, also after every reconnect: it replaces all that
//                                   was known), every push by its type ('player', 'search', 'found', 'countdown', 'result', 'catalog': the
//                                   message), 'room' (a welcome of the battle's room: its `state`), 'restart' (welcomed after an
//                                   update: reload), 'outdated' (the server's protocol: reload)
//   link.emote(id)                  an emote to the other player (#503): the server sends 'emote' {battle, mine, id} to both
//   link.connect(opts)              for the battle, in place of connectGame (the same options and the same object back)
//   link.battle                     the id of the battle this page is in (or loads), from `found` or battle.back until its result. A connection
//                                   lost meanwhile comes straight back to it. A search that was on goes on by itself after a break too; a page
//                                   that was in a battle or search that is no more gets 'search' with state 'stopped'
//   link.leaveBattle()              the page went to the hangar without its battle (J08j): after the next break the server does not seat it
//   link.retry()                    try again now ([Try again] on J00c)
//   link.close()

import { connectGame } from '../net/client.js';
import { HUB, MAINTENANCE } from '../net/journey_protocol.js';
import { KNOWN } from './data/looks.js';
import { LEVELS } from '../net/levels.js';
import { EMOTES } from './data/emotes.js';
import { RANK_COUNT } from './data/progress.js';

export const ASK_MS = 8000;
export const GRACE_MS = 1500;
export const FIRST_MS = 8000; // the first connection may take this long before it is 'offline'
export const MAINTENANCE_RETRY_MS = 10000;

export function createLink({
  url, connect: open = connectGame, WebSocket: WS = globalThis.WebSocket,
  setTimeout: later = globalThis.setTimeout.bind(globalThis), clearTimeout: cancel = globalThis.clearTimeout.bind(globalThis),
  askMs = ASK_MS, graceMs = GRACE_MS, firstMs = FIRST_MS, ...rest
}) {
  const listeners = new Map(); // type -> Set of functions
  const pending = new Map(); // id -> {resolve, timer}: asks without an answer
  let conn = 'connecting';
  let lastId = 0;
  let heard = 0; // messages received so far
  let goingDown = false; // the server closed with 1001
  let connTimer = null;
  let battle = null; // the battle's options while it is connected
  let room = null; // the last welcome of a battle's room, for a battle that connects after it
  let missed = false; // the room sent its match to nobody
  let current = null; // {id, side}: the battle the page is in (#269)
  let searching = null; // 'any' | 'computer' while a search is on
  let lastVs = 'any';
  let lastDifficulty; // #302: the computer's difficulty of the last search.start, asked again with it after a break
  let closed = false;
  let first = true; // no connection has been lost or refused yet

  function emit(type, value) {
    for (const fn of [...(listeners.get(type) ?? [])]) {
      try { fn(value); } catch (err) { console.error(`journey link: a listener of '${type}' failed`, err); }
    }
  }
  function setConn(next) {
    if (connTimer !== null) { cancel(connTimer); connTimer = null; }
    if (next === conn) return;
    conn = next;
    emit('conn', conn);
  }
  function offlineIn(ms) {
    if (connTimer !== null) cancel(connTimer);
    connTimer = later(() => { connTimer = null; setConn('offline'); }, ms);
  }
  function settle(id, answer) {
    const a = pending.get(id);
    if (!a) return;
    pending.delete(id);
    cancel(a.timer);
    a.resolve(answer);
  }

  /** The browser's WebSocket, with an ear for the close code 1001 (a redeploy), which connectGame keeps to itself. */
  function Socket(to) {
    const ws = new WS(to);
    ws.addEventListener('close', (e) => { if (e?.code === 1001) goingDown = true; });
    return ws;
  }
  Socket.OPEN = WS?.OPEN;

  function onConnection(up) {
    if (!up) {
      const fresh = first;
      first = false;
      for (const id of [...pending.keys()]) settle(id, { ok: false, error: 'offline' });
      if (closed) return;
      if (goingDown) setConn('maintenance');
      else if (conn === 'online' || conn === 'old') { setConn('connecting'); offlineIn(graceMs); }
      else if (fresh) offlineIn(graceMs); // the very first try was refused: no need to wait firstMs
    }
    battle?.onConnection?.(up);
  }

  function onWelcome(msg) {
    heard++;
    goingDown = false;
    if (msg.state === MAINTENANCE) {
      setConn('maintenance');
      connTimer = later(() => { connTimer = null; net.reconnect(); }, MAINTENANCE_RETRY_MS);
      return;
    }
    if (msg.state === HUB) {
      room = null;
      missed = false;
      emit('welcome', msg); // before 'conn': whoever hears 'online' finds the player there
      setConn('online');
      if (searching) api.ask('search.start', { vs: searching, ...(lastDifficulty && { difficulty: lastDifficulty }) }); // the server kept its place for a while (manager.js AWAY)
      return;
    }
    setConn('online');
    room = msg;
    battle?.onWelcome(msg);
    emit('room', msg); // #279: the trip enters the battle on the room's 'playing', whether the battle listens yet or not
  }

  /** The hello's `resume`: the stamps the battle holds, or only which battle it is while that is still loading. */
  function resume() {
    if (!current) return null;
    const have = battle?.resume() ?? null;
    return have?.match === current.id ? have : { match: current.id, log: `s${current.side}`, count: 0 };
  }

  /** What a push says of the search and the battle, before the listeners hear it. */
  function follow(msg) {
    if (msg.type === 'found') {
      if (current?.id !== msg.battle) { room = null; missed = false; } // what an earlier battle left
      current = { id: msg.battle, side: msg.side };
      searching = null;
    } else if (msg.type === 'search') {
      if (msg.state === 'stopped') searching = null;
      else if (current) searching = lastVs; // the other one left after `found`: the search goes on
      current = null;
    } else if (msg.type === 'result' && current?.id === msg.id) current = null;
  }

  const toBattle = (name) => (msg) => { heard++; if (battle) battle[name](msg); else missed = true; };

  const net = open({
    ...rest, url, journey: true, ranks: RANK_COUNT, ...KNOWN, emotes: EMOTES.length, levels: LEVELS.map((l) => l.name), WebSocket: Socket, setTimeout: later, clearTimeout: cancel,
    resume, onConnection, onWelcome,
    onFull(msg) { if (current && msg.match === current.id) current.side = msg.side; toBattle('onFull')(msg); }, onSnap: toBattle('onSnap'), onRefused: toBattle('onRefused'),
    onRestart() { goingDown = false; emit('restart'); },
    onOutdated(protocol) { heard++; goingDown = false; setConn('old'); emit('outdated', protocol); },
    onOther(msg) {
      heard++;
      if (msg.type !== 'answer') { if (typeof msg.type === 'string') { follow(msg); emit(msg.type, msg); } return; }
      const { type, id, ...answer } = msg;
      settle(id, answer);
    },
  });
  if (conn === 'connecting' && connTimer === null) offlineIn(firstMs);

  const api = {
    get conn() { return conn; },
    get battle() { return current?.id ?? null; },
    leaveBattle() { current = null; },
    on(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
      return () => listeners.get(type).delete(fn);
    },
    ask(what, fields = {}) {
      const id = ++lastId;
      if (what === 'search.start') { searching = lastVs = fields.vs; lastDifficulty = fields.difficulty; }
      if (what === 'search.stop') searching = null;
      return new Promise((done) => {
        const resolve = (answer) => {
          if (what === 'search.start' && !answer.ok && answer.error !== 'offline' && answer.error !== 'timeout') searching = null;
          if (what === 'search.stop' && answer.ok) current = null;
          if (what === 'battle.back' && answer.ok) current = { id: fields.battle, side: 0 }; // the side comes with its first full state
          done(answer);
        };
        if (conn !== 'online' || !net.send({ ...fields, type: 'ask', id, do: what })) { resolve({ ok: false, error: conn === 'old' ? 'old' : 'offline' }); return; }
        const before = heard;
        const timer = later(() => {
          settle(id, { ok: false, error: 'timeout' });
          if (heard === before) net.reconnect(); // not a word since: the socket is dead
        }, askMs);
        pending.set(id, { resolve, timer });
      });
    },
    /** An emote (#503), in a battle or after it: no ask, the answer is the push 'emote'. False when there is no connection. */
    emote: (id) => conn === 'online' && net.send({ type: 'emote', id }),
    retry() { net.reconnect(); },
    close() {
      closed = true;
      if (connTimer !== null) { cancel(connTimer); connTimer = null; }
      net.close();
      listeners.clear();
    },

    /**
     * The battle's connectGame: `onWelcome` and the rest get only the messages of the battle's room, never the hangar's. Its `url`, `token`,
     * `profile`, `onRestart` and `onOutdated` are not used: that is the journey's. A room that spoke before the battle was listening is
     * heard again: its welcome at once, and its match by a new connection.
     */
    connect(opts) {
      let moved = null, unmovable = null; // a match on another level, as in connectGame
      const elsewhere = (msg) => {
        if (moved !== null) return true;
        if (!opts.level || !msg.level || msg.level === opts.level) return false;
        if (msg.level !== unmovable) {
          moved = msg.level;
          if (opts.onLevel?.(moved, { token: null, stored: true }) !== false) return true;
          unmovable = moved;
          moved = null;
        }
        return msg.type !== 'welcome';
      };
      const mine = {
        resume: () => opts.resume?.() ?? null,
        onConnection: opts.onConnection,
        onWelcome(msg) { if (elsewhere(msg)) return; opts.onWelcome?.(msg); opts.onState?.(msg.state, msg); },
        onFull(msg) { if (!elsewhere(msg)) opts.onFull?.(msg); },
        onSnap(msg) { if (moved === null) opts.onSnap?.(msg); },
        onRefused(msg) { if (moved === null) opts.onRefused?.(msg); },
      };
      battle = mine;
      later(() => { // connectGame answers later too: its caller does not have the object yet
        if (battle !== mine) return;
        if (net.connected) opts.onConnection?.(true);
        if (missed) { missed = false; net.reconnect(); } else if (room) mine.onWelcome(room);
      }, 0);
      const on = () => battle === mine;
      return {
        get state() { return on() && room ? room.state : null; },
        get connected() { return on() && net.connected; },
        get attempt() { return net.attempt; },
        get moved() { return moved; },
        send: (msg) => on() && net.send(msg),
        resume() { if (on()) net.resume(); },
        reconnect() { if (on()) net.reconnect(); },
        keepAwake() { if (on()) net.keepAwake(); },
        close() { if (on()) battle = null; },
      };
    },
  };
  return api;
}
