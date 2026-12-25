// The player journey on the server (#268): which connection belongs to it, the welcome of the hangar, asks and pushes. Pure like
// server/lobby.js: server/main.js hands it connections and text and gives it `send`. The store is in players.js, the answers in ask.js.
//
// The first message of a connection decides: a hello with `journey: 1` makes it one of ours (take() is true from then on), every other
// connection stays with today's lobby, which never hears of the journey.
//
// The store is async (PostgreSQL, #333). What one connection says to it (its hello, its asks) is done one after the other, in order; orders
// in a battle do not wait for that. Without a store (`players` null), or when it cannot be reached at a hello, a journey page is welcomed
// with state 'maintenance' and every ask ends with 'server'; the page says hello again by itself. The old game does not notice.
//
// The token is the player's secret: it goes only to the connection that sent it (or got it as a new one), in its own welcome, and into
// no log line. Other players get a Person {name, rank, sticker, camo} (person()), never a Player.

import { errorText } from '../log_lines.js';
import crypto from 'node:crypto';
import { HUB, MAINTENANCE, parseJourneyMessage } from '../../src/net/journey_protocol.js';
import { PROTOCOL_VERSION, parseClientMessage } from '../../src/net/protocol.js';
import { KNOWN_BEFORE, leastKnown } from '../../src/journey/data/looks.js';
import { FIRST_LEVEL } from '../../src/net/levels.js';
import { EMOTES } from '../../src/journey/data/emotes.js';
import { RANK_COUNT, catalogOf } from '../../src/journey/data/progress.js';
import { createAnswers, toPlayer } from './ask.js';
import { createFriends } from './friends.js';
import { NO_TALLY } from '../tally.js';
import { createManager } from './manager.js';
import { catalogFor, catalogKnown, forKnown, forOldApp } from './views.js';
import { createComputers, createResults } from './results.js';
import { crashAsks } from '../crash_log.js';
import { speedAsks } from '../speed_log.js';

const MIN_TOKEN = 18; // what today's lobby makes (108 random bits); a shorter one could be guessed, so it never gets a player

export { person } from './results.js';

/**
 * The address a request comes from, for the limits: behind the proxy (Traefik, a private address) the last hop of X-Forwarded-For, which
 * the proxy itself wrote; an IPv6 address counts as its /64, the network of one house.
 */
export function addressOf(req) {
  const peer = (req.socket?.remoteAddress ?? '').replace(/^::ffff:/, '');
  const behind = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|f[cd])/.test(peer);
  const hop = behind ? String(req.headers?.['x-forwarded-for'] ?? '').split(',').at(-1).trim() : '';
  const address = (hop || peer).replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1'); // some proxies add the port
  return address.includes(':') ? address.split(':').slice(0, 4).join(':') : address;
}

/**
 * `send(conn, message)` as for the lobby, `now()` seconds, `rules()` the published rules {version, diff} or null, `catalog()` the ranks,
 * prices and rewards that count now. `more`: the answers of later parts (ask.js). `battles`: what the battles need of the server
 * (manager.js: createMatch, createBot, rules, level, cap, ...), null for a server without them; `reward` for a test. `progress` (#270, progress.js createProgress):
 * (`ready()`: false while what was published is not read yet; nobody is let in on the default ladder, as nothing it opens is taken back)
 * the catalog, the rewards of a battle, look.buy, and the push 'catalog' after a change in /admin; without it the defaults and no rewards.
 * `tally` (server/tally.js, #460) counts visits, links and challenges for /admin. `log(text, what, fields)` and `note(what, fields)`: with a line for its
 * log (server/log_book.js, #464); `seal`: manager.js. `taken()`: whether crash reports are taken now (the logs are on).
 * `switches` (server/switches.js, #480): what the owner switched, for every page; null: none, and no page hears of them.
 */
export function createJourney({
  progress = null, players = null, send: sendTo, log = () => {}, now, random = Math.random, rules = () => null, catalog = progress?.catalog ?? (() => catalogOf()),
  limits, more, wall = Date.now, ready = () => true, battles = null, reward = progress?.reward ?? null, tally = NO_TALLY, note = () => {}, seal, taken = () => true, switches = null,
}) {
  const conns = new Map(); // conn -> {conn, token, id: the player's or null, address, off: no store or an old page, line: what it said that is not done yet, held: pushes that wait for its welcome, ten: an app from when there were ten ranks, known: how many camos, insignia (#472) and emotes (#503) it knows}
  const work = new Set(); // promises not done yet
  const send = (conn, message) => {
    const c = conns.get(conn), m = c && c.known.emotes < EMOTES.length ? forKnown(message, c.known.emotes) : message;
    return m ? sendTo(conn, c?.ten ? forOldApp(m) : m) : true;
  };
  const catalogOfPage = (c, all = catalog()) => catalogFor(catalogKnown(all, c.known.emotes), { old: c.ten }); // #452, #503
  const track = (promise) => { work.add(promise); promise.finally(() => work.delete(promise)); return promise; }; // of a promise that never rejects
  const manager = players && battles && createManager({
    pageOf: (conn) => conns.get(conn) ?? { levels: [FIRST_LEVEL], built: null }, // #500
    ...(switches && { switches, tooOld: (conn) => !!conns.get(conn)?.outdated }), send, log, note, seal, now, wall, random, rates: progress?.rates, catalog, ...battles, players,
    results: createResults(players, { reward, finish: progress?.finish, log }), computers: createComputers(players, { random, log }),
    push, changed: (player) => pushPlayer(toPlayer(player)), knownOf: (id) => leastKnown([...conns.values()].filter((c) => c.id === id).map((c) => c.known)),
    friends: { here: (p) => friends.here(p), front: (p, conns) => friends.front(p, conns), moved: (p) => { friends.moved(p); catchUp(p); }, began: (seats) => friends.began(seats), fell: (...a) => friends.fell(...a), tick: () => friends.tick() },
  });
  const friends = manager && createFriends({ players, manager: () => manager, send, now, wall, catalog, track, tally, shut: (c) => (switches?.closed ? 'closed' : c.outdated ? 'old' : null), open: (conn) => conns.has(conn), log }); // #393
  // #480. `c.app`: the version the page says it is, `c.outdated`: too old to play, `c.behind`: something was switched while its player was in a battle.
  const age = async (c) => { c.outdated = await switches.tooOld(c.app); if (c.outdated && conns.get(c.conn) === c) manager?.outdated(c.conn); };
  const switchAsks = switches && {
    'switches.get': (c) => ({ switches: switches.view(c.outdated) }),
    'app.version': async (c, { v }) => { c.app = v; await age(c); return { switches: switches.view(c.outdated) }; }, // it did not know it yet at its hello
  };
  const showSwitches = (conn, c) => { const message = { type: 'switches', switches: switches.view(c.outdated) }; c.behind = false; if (c.held) c.held.push(message); else send(conn, message); };
  /** Player `p` went into a battle, or came out of one: then it hears what was switched meanwhile. */
  function catchUp(p) { if (switches && !manager.inBattle(p)) for (const [conn, c] of conns) if (c.behind && c.id === p) showSwitches(conn, c); }
  const answer = players && createAnswers({ players, now, random, limits, note, more: { ...manager?.asks, ...friends?.asks, ...speedAsks({ db: players.db, played: manager?.played ?? (() => null), log, note }), ...crashAsks({ db: players.db, played: manager?.played ?? (() => null), log, taken, count: tally.count }), ...progress?.asks, ...switchAsks, ...more } });
  // After a change in /admin: the catalog to every page, and what the new ladder opens to every player online now (the others at their hello).
  progress?.onChange((c) => {
    for (const [conn, x] of conns) if (!x.off) send(conn, { type: 'catalog', catalog: catalogOfPage(x, c) });
    for (const id of new Set([...conns.values()].filter((x) => !x.off && x.id !== null).map((x) => x.id))) {
      track(players.change(id).then((out) => { if (out.changed || out.player?.paidAhead) pushPlayer(toPlayer(out.player)); }).catch((err) => log(`journey: after a new catalog: ${errorText(err)}`, 'journey.failed', { err })));
    }
  });

  /** The same message to every connection of player `id`, but `except`. */
  function push(id, message, except = null) {
    if (id === null) return;
    for (const [conn, c] of conns) if (c.id === id && conn !== except) { if (c.held) c.held.push(message); else send(conn, message); }
  }
  const pushPlayer = (player, except) => { manager?.refresh(player); push(player.id, { type: 'player', player }, except); };

  /** What comes after an answer or a welcome has gone out: a failure must not reach take(), or the lobby would get the message. */
  function safely(what, fn) { try { fn(); } catch (err) { log(`journey: after ${what}: ${errorText(err)}`, 'journey.failed', { err }); } }

  async function welcome(conn, c, resume = null) {
    let player = null, battle = null, results = [];
    c.held = []; // what is pushed while the store is read comes after the welcome
    c.off = !players || c.old || !ready();
    if (!c.off) {
      try {
        c.id = await players.idOf(c.token);
        if (c.id === null && c.token.length < MIN_TOKEN) c.token = newToken();
        if (c.id !== null) {
          const out = await players.change(c.id); // a rank that gives more than when the player was last here
          player = toPlayer(out.player);
          if (out.changed) pushPlayer(player, conn);
          if (manager) { results = await manager.resultsOf(c.id); battle = manager.battleOf(c.id); }
        }
      } catch (err) {
        c.off = true;
        c.id = player = battle = null;
        results = [];
        log(`journey: a hello failed: ${errorText(err)}`, 'hello.failed', { err });
      }
    }
    if (switches && !c.off) await age(c);
    const held = c.held;
    c.held = null;
    if (c.id !== null && !c.off) tally.visit(c.id); // #460
    if (!conns.has(conn)) return; // gone meanwhile
    const info = rules(), reload = c.app === undefined && c.outdated && !battle; // a page from before #480 cannot show J00e: another protocol makes it get the new files
    send(conn, {
      type: 'welcome', token: c.token, protocol: reload ? 0 : PROTOCOL_VERSION, side: null, state: c.off ? MAINTENANCE : HUB, level: null, ...(info && { rules: info }),
      player, catalog: catalogOfPage(c), battle, results, ...(switches && !c.off && { switches: switches.view(c.outdated) }),
    });
    for (const message of held) if (message.type !== 'player' || message.player.rev > (player?.rev ?? 0)) send(conn, message);
    if (!c.off) safely('a hello', () => manager?.hello(conn, c.id, resume, results));
  }

  const newToken = () => crypto.randomBytes(24).toString('base64url');

  async function ask(conn, c, msg) {
    let out;
    if (c.off) out = { error: 'server' };
    else {
      try { out = await answer(c, msg); } catch (err) {
        log(`journey: ${msg.do} failed: ${errorText(err)}`, 'ask.failed', { err, ask: msg.do });
        out = { error: 'server' };
      }
    }
    const { changed, after, ...rest } = out;
    send(conn, { type: 'answer', id: msg.id, ok: !out.error, ...rest });
    if (changed) pushPlayer(out.player, conn);
    if (after) safely(msg.do, after);
  }

  /** Does `fn` after everything `c` said before. */
  function inLine(c, fn) { c.line = track(c.line.then(fn).catch((err) => log(`journey: ${errorText(err)}`, 'journey.failed', { err }))); }

  return {
    /** The text of a message: true when it was for the journey. Only a connection that the lobby has had no message of comes here. */
    take(conn, text, address = '') {
      const msg = parseJourneyMessage(text);
      let c = conns.get(conn);
      if (!c) {
        if (msg?.type !== 'hello') return false;
        c = { conn, token: msg.token ?? newToken(), id: null, address, off: false, old: msg.v !== PROTOCOL_VERSION, app: msg.app, outdated: false, behind: false, ten: !(msg.ranks >= RANK_COUNT), known: { camos: Math.max(KNOWN_BEFORE.camos, msg.camos ?? 0), insignia: Math.max(KNOWN_BEFORE.insignia, msg.insignia ?? 0), emotes: msg.emotes ?? 0 }, levels: msg.levels ?? [FIRST_LEVEL], built: msg.level ?? null, line: Promise.resolve(), held: null };
        conns.set(conn, c);
        inLine(c, () => welcome(conn, c, msg.resume ?? null));
      } else if (msg?.type === 'hello') inLine(c, () => welcome(conn, c)); // known already: its standing again, as in the lobby
      else if (msg) inLine(c, () => ask(conn, c, msg));
      else manager?.message(conn, parseClientMessage(text)); // an order in a battle
      return true;
    },
    close(conn) { const c = conns.get(conn); conns.delete(conn); manager?.close(conn); if (c) friends?.close(c); },
    /** After a publish of the rules in /admin (#277): the new rules to every page in a hangar; a battle keeps its room's version. */
    rulesPublished() { const info = rules(); if (info) for (const conn of conns.keys()) send(conn, { type: 'rules', rules: info }); },
    /** The owner turned a switch (#480): every page hears it, one in a battle when that is over. */
    switched() {
      manager?.switched();
      for (const [conn, c] of conns) if (!c.off) track(age(c).then(() => { if (!conns.has(conn)) return; if (c.id !== null && manager?.inBattle(c.id)) c.behind = true; else showSwitches(conn, c); }).catch((err) => log(`journey: after a switch: ${errorText(err)}`, 'journey.failed', { err })));
    },
    /** The battles (manager.js), or null. */
    battles: manager,
    push,
    /** The owner changed player `id` in the control room (#466): every page of it shows it. */
    changed: (id) => track(players.read(id).then((p) => { if (p) pushPlayer(toPlayer(p)); }).catch((err) => log(`journey: after a correction: ${errorText(err)}`, 'journey.failed', { err }))),
    /** Player `id` was deleted, `friendIds` had it as a friend: its pages begin again as new ones. */
    gone(id, friendIds) {
      for (const f of friendIds) push(f, { type: 'friend', gone: id });
      for (const [conn, c] of conns) if (c.id === id) { friends?.close(c); inLine(c, () => welcome(conn, c)); }
      manager?.forget(id);
    },
    /** When everything said so far is answered, and every result stored or given up for now. */
    async settled() { while (work.size || manager?.busy) { await Promise.all([...work]); await manager?.settled(); } },
    /** {name, rank} of who sent the invite link with this code, or null (#412). */
    inviteFrom: async (code) => (friends ? friends.inviteFrom(code) : null),
    /** Who is here at this moment, for the control room (#461): counted from memory. `playing`: with a battle that runs. */
    live() {
      const here = new Set([...conns.values()].map((c) => c.id).filter(Boolean)), size = manager?.size;
      const playing = new Set((manager?.battles ?? []).filter((b) => b.stage === 'running').flatMap((b) => b.seats.map((s) => s.player)).filter((p) => here.has(p)));
      return { online: here.size, playing: playing.size, searching: size?.searches ?? 0, battles: size?.battles ?? 0, longest: Math.round(manager?.longest ?? 0) };
    },
    /** Whether player `id` has a connection. */
    online: (id) => [...conns.values()].some((c) => c.id === id),
    players,
  };
}
