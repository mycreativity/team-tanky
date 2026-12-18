// The player journey on the server (#268): which connection belongs to it, the welcome of the hangar, asks and pushes. Pure like
// server/lobby.js: server/main.js hands it connections and text and gives it `send`. The store is in players.js, the answers in ask.js.
//
// The first message of a connection decides: a hello with `journey: 1` makes it one of ours (take() is true from then on), every other
// connection stays with today's lobby, which never hears of the journey.
//
// Without a store (`players` null: node:sqlite is missing, or the file could not be opened; openStore logs why) a journey page is
// welcomed with state 'maintenance' and every ask ends with 'server'. The old game does not notice.
//
// The token is the player's secret: it goes only to the connection that sent it (or got it as a new one), in its own welcome, and into
// no log line. Other players get a Person {name, rank, sticker, camo} (person()), never a Player.

import crypto from 'node:crypto';
import { HUB, MAINTENANCE, parseJourneyMessage } from '../../src/net/journey_protocol.js';
import { PROTOCOL_VERSION, parseClientMessage } from '../../src/net/protocol.js';
import { catalogOf } from '../../src/journey/data/progress.js';
import { createAnswers, toPlayer } from './ask.js';
import { createManager } from './manager.js';
import { openPlayers } from './players.js';
import { createComputers, createResults } from './results.js';

export const BACKUP_CHECK_MS = 3600e3; // how often the server looks whether today's copy is there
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
 * the catalog, the rewards of a battle, unit.buy, and the push 'catalog' after a change in /admin; without it the defaults and no rewards.
 */
export function createJourney({
  progress = null, players = null, send, log = () => {}, now, random = Math.random, rules = () => null, catalog = progress?.catalog ?? (() => catalogOf()),
  limits, more, battles = null, reward = progress?.reward ?? null,
}) {
  const conns = new Map(); // conn -> {conn, token, id: the player's or null, address, off: no store or an old page}
  const manager = players && battles && createManager({
    send, log, now, random, rates: progress?.rates, catalog, ...battles, players,
    results: createResults(players, { reward, finish: progress?.finish }), computers: createComputers(players, { random }),
    push, changed: (id) => pushPlayer(toPlayer(players.read(id))),
  });
  const answer = players && createAnswers({ players, now, random, limits, more: { ...manager?.asks, ...progress?.asks, ...more } });
  // After a change in /admin: the catalog to every page, and what the new ladder opens to every player online now (the others at their hello).
  progress?.onChange((c) => {
    for (const [conn, x] of conns) if (!x.off) send(conn, { type: 'catalog', catalog: c });
    for (const id of new Set([...conns.values()].filter((x) => !x.off && x.id !== null).map((x) => x.id))) {
      safely('a new catalog', () => { const out = players.change(id); if (out.changed) pushPlayer(toPlayer(out.player)); });
    }
  });

  /** The same message to every connection of player `id`, but `except`. */
  function push(id, message, except = null) {
    if (id === null) return;
    for (const [conn, c] of conns) if (c.id === id && conn !== except) send(conn, message);
  }
  const pushPlayer = (player, except) => push(player.id, { type: 'player', player }, except);

  /** What comes after an answer or a welcome has gone out: a failure must not reach take(), or the lobby would get the message. */
  function safely(what, fn) { try { fn(); } catch (err) { log(`journey: after ${what}: ${err.message}`); } }

  function welcome(conn, c, resume = null) {
    let player = null, battle = null, results = [];
    c.off = !players || c.old;
    if (!c.off) {
      try {
        c.id = players.idOf(c.token);
        if (c.id === null && c.token.length < MIN_TOKEN) c.token = newToken();
        if (c.id !== null) {
          const out = players.change(c.id); // a rank that gives more than when the player was last here
          player = toPlayer(out.player);
          if (out.changed) pushPlayer(player, conn);
          if (manager) { battle = manager.battleOf(c.id); results = manager.resultsOf(c.id); }
        }
      } catch (err) {
        c.off = true;
        player = battle = null;
        results = [];
        log(`journey: a hello failed: ${err.message}`);
      }
    }
    const info = rules();
    send(conn, {
      type: 'welcome', token: c.token, protocol: PROTOCOL_VERSION, side: null, state: c.off ? MAINTENANCE : HUB, level: null, ...(info && { rules: info }),
      player, catalog: catalog(), battle, results,
    });
    if (!c.off) safely('a hello', () => manager?.hello(conn, c.id, resume));
  }

  const newToken = () => crypto.randomBytes(24).toString('base64url');

  function ask(conn, c, msg) {
    let out;
    if (c.off) out = { error: 'server' };
    else {
      try { out = answer(c, msg); } catch (err) {
        log(`journey: ${msg.do} failed: ${err.message}`);
        out = { error: 'server' };
      }
    }
    const { changed, after, ...rest } = out;
    send(conn, { type: 'answer', id: msg.id, ok: !out.error, ...rest });
    if (changed) pushPlayer(out.player, conn);
    if (after) safely(msg.do, after);
  }

  return {
    /** The text of a message: true when it was for the journey. Only a connection that the lobby has had no message of comes here. */
    take(conn, text, address = '') {
      const msg = parseJourneyMessage(text);
      let c = conns.get(conn);
      if (!c) {
        if (msg?.type !== 'hello') return false;
        c = { conn, token: msg.token ?? newToken(), id: null, address, off: false, old: msg.v !== PROTOCOL_VERSION };
        conns.set(conn, c);
        welcome(conn, c, msg.resume ?? null);
      } else if (msg?.type === 'hello') welcome(conn, c); // known already: its standing again, as in the lobby
      else if (msg) ask(conn, c, msg);
      else manager?.message(conn, parseClientMessage(text)); // an order in a battle
      return true;
    },
    close(conn) { conns.delete(conn); manager?.close(conn); },
    /** After a publish of the rules in /admin (#277): the new rules to every page in a hangar; a battle keeps its room's version. */
    rulesPublished() { const info = rules(); if (info) for (const conn of conns.keys()) send(conn, { type: 'rules', rules: info }); },
    /** The battles (manager.js), or null. */
    battles: manager,
    push,
    /** The player `id` was changed outside an ask (a battle's rewards): all its connections get it. */
    changed(id) { pushPlayer(toPlayer(players.read(id))); },
    /** Whether player `id` has a connection. */
    online: (id) => [...conns.values()].some((c) => c.id === id),
    players,
  };
}

/** The store in `file` with its daily copy, or null (logged) when there is none: {players, close()}. `file` null: no store. */
export async function openStore(file, { log = () => {}, ...opts } = {}) {
  if (!file) return { players: null, close() {} };
  let players;
  try { players = await openPlayers(file, { log, ...opts }); } catch (err) {
    log(`THE PLAYER JOURNEY IS OFF, the rest of the game runs: ${err.message}`);
    return { players: null, close() {} };
  }
  const copy = () => { try { const made = players.backup(); if (made) log(`player store: copy made: ${made}`); } catch (err) { log(`player store: NO COPY MADE: ${err.message}`); } };
  copy();
  const timer = setInterval(copy, BACKUP_CHECK_MS);
  timer.unref();
  return { players, close() { clearInterval(timer); players.close(); } };
}
