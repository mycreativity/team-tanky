// The answers to the asks of the player journey (#268; the messages: src/net/journey_protocol.js). An ask only says what a player wants;
// what may be is decided here, from the store and the catalog. #269, #270 and #282 add their own to `answers` (createAnswers `more`).

import { newsKnown } from './views.js';
import { loadoutError } from '../../src/net/journey_protocol.js';
import { stickerOf, camoOf } from '../../src/journey/data/looks.js';
import { callSign, judge, suggest } from './names.js';

/**
 * How often: each is {burst, per: seconds for one more}. `conn` counts for one connection, `player` for all of one player's together, `address` for everybody
 * behind one address (a house, a school), so that is wide. Typing a name sends a check per pause: some 10 for one name.
 */
export const LIMITS = {
  create: { conn: { burst: 3, per: 60 }, address: { burst: 20, per: 180 } }, // 20 new players at once, then 20 an hour
  name: { conn: { burst: 20, per: 1 }, address: { burst: 60, per: 0.25 } },
  invite: { player: { burst: 10, per: 20 }, address: { burst: 60, per: 10 } }, // opening and making links (#393): nobody guesses a code
  shared: { player: { burst: 10, per: 20 } }, // only counted (#460): on an allowance of its own, so that it never costs a player a link
  challenge: { player: { burst: 12, per: 5 }, address: { burst: 60, per: 1 } },
  write: { conn: { burst: 20, per: 0.3 } }, // a write waits for the disk, and the battles run in the same process
  crash: { conn: { burst: 6, per: 60 }, address: { burst: 30, per: 60 } }, // a crash report (#464), and that the app was opened
  hangar: { conn: { burst: 6, per: 60 }, address: { burst: 60, per: 10 } }, // a speed record a visit to the hangar (#445): each is a new row
};

/** A store of allowances by key: take(key, {burst, per}) is false when there is none left. `now()` in seconds. Full ones are forgotten. */
export function createLimiter(now, max = 20000) {
  const left = new Map(); // key -> {n, at}
  return {
    take(key, { burst, per }) {
      const t = now();
      const was = left.get(key);
      const n = was ? Math.min(burst, was.n + (t - was.at) / per) : burst;
      if (n < 1) return false;
      left.delete(key); // to the end: the first in the map was used longest ago
      left.set(key, { n: n - 1, at: t });
      if (left.size > max) left.delete(left.keys().next().value);
      return true;
    },
    get size() { return left.size; },
  };
}

/** What waits of the road's news after page `c` showed it: an older app was not told of emotes it does not know (#503), so those wait for a newer one. */
function left(news, c) {
  const { held } = newsKnown(news, c.known?.emotes ?? Infinity);
  return held.length ? { stops: [], loops: 0, parts: 0, units: [], stickers: [], camos: [], emotes: held } : null;
}

/** The player as the page gets it (journey_protocol.js Player): what is kept but not used on any screen yet stays here. When it last fought goes as seconds ago (#484): the page counts on from there, whatever its clock says. */
export function toPlayer({ stickerColour, settings, paused, stops, road, roadNews, counts, ...player }, now = Date.now()) {
  const { rank, n, at } = counts.look;
  return { ...player, counts: { ...counts, look: { rank, n, ago: at ? Math.max(0, Math.round((now - at) / 1000)) : null } }, ...(roadNews && { roadNews }) };
}

/**
 * answer(c, msg): carries out (async) a parsed ask of connection `c` {id: the player's id or null, token, address} and returns the answer without
 * type and id. `c.id` is set by player.create. `changed` in it (taken off by server/journey/index.js) says that the player is new to its
 * other connections. `more`: {do: (c, args, tools) => answer} for the parts after #268.
 */
export function createAnswers({ players, now, random = Math.random, limits = LIMITS, more = {}, note = () => {} }) {
  const limiter = createLimiter(now);
  const allowed = (c, what) => {
    const { conn, player, address } = limits[what];
    c.allow ??= createLimiter(now, 100);
    return (!conn || c.allow.take(what, conn)) && (!player || limiter.take(`${what} of ${c.id}`, player)) && (!address || limiter.take(`${what} ${c.address}`, address));
  };
  const isFree = async (name) => await players.idByName(name) === null;
  const taken = async (name) => ({ error: 'taken', names: await suggest(name, isFree, random) });
  /** players.change as an answer. */
  const change = async (c, fn) => {
    if (!allowed(c, 'write')) return { error: 'rate' };
    const out = await players.change(c.id, fn);
    return out.error ? out : { player: toPlayer(out.player), changed: out.changed };
  };
  const tools = { players, change, allowed, toPlayer };

  const answers = {
    'player.get': async (c) => ({ player: toPlayer(await players.read(c.id)) }),

    'player.create': async (c, { name }) => {
      if (c.id !== null) return { error: 'exists', player: toPlayer(await players.read(c.id)) };
      let good = null;
      if (name !== undefined) {
        good = judge(name);
        if (good.error) return good;
        if (!await isFree(good.name)) return allowed(c, 'name') ? taken(good.name) : { error: 'rate' };
      }
      if (!allowed(c, 'create')) return { error: 'rate' };
      const out = await players.create({ token: c.token, name: good?.name ?? await callSign(isFree, random), setup: good ? 'look' : 'name' });
      if (out.error === 'taken') return good ? taken(good.name) : { error: 'server' };
      if (out.player) note('player.new');
      c.id = out.player?.id ?? await players.idOf(c.token); // 'exists': another connection with this token was first
      return { ...(out.error && { error: out.error }), player: toPlayer(await players.read(c.id)), changed: !out.error };
    },

    'name.check': async (c, { name }) => {
      if (!allowed(c, 'name')) return { error: 'rate' };
      const good = judge(name);
      if (good.error) return good;
      const owner = await players.idByName(good.name);
      return owner === null || owner === c.id ? { free: true } : taken(good.name);
    },

    'name.set': (c, { name }) => {
      if (!allowed(c, 'name')) return { error: 'rate' };
      const good = judge(name);
      if (good.error) return good;
      return change(c, async (p) => {
        const owner = await players.idByName(good.name);
        if (owner !== null && owner !== p.id) return taken(good.name);
        p.name = good.name;
        if (p.setup === 'name') p.setup = 'look';
        return null;
      });
    },

    'loadout.set': (c, { loadout }) => change(c, (p) => {
      const error = loadoutError(loadout, p.units);
      if (error) return { error };
      p.loadout = [...loadout];
      return null;
    }),

    'look.set': (c, { sticker, camo }) => {
      if (sticker === undefined && camo === undefined) return { error: 'bad' };
      if ((sticker !== undefined && !stickerOf(sticker)) || (camo !== undefined && !camoOf(camo))) return { error: 'unknown' };
      return change(c, (p) => {
        if ((sticker !== undefined && !p.stickers.includes(sticker)) || (camo !== undefined && !p.camos.includes(camo))) return { error: 'locked' };
        if (sticker !== undefined) p.sticker = sticker;
        if (camo !== undefined) p.camo = camo;
        return null;
      });
    },

    'setup.done': (c, { what }) => change(c, (p) => {
      if (what === 'look') p.setup = 'done';
      else if (p.setup === 'name') p.setup = 'look';
    }),

    'news.seen': (c, { what }) => change(c, (p) => { if (what === 'road') p.roadNews = left(p.roadNews, c); else p.news[what] = false; }),
    ...more,
  };
  const WITHOUT_PLAYER = new Set(['player.create', 'name.check', 'switches.get', 'app.version']);

  return async (c, msg) => {
    if (msg.error) return { error: msg.error };
    if (!Object.hasOwn(answers, msg.do)) return { error: 'unknown-ask' };
    if (c.id === null) c.id = await players.idOf(c.token); // made on another connection since this one's hello
    if (c.id === null && !WITHOUT_PLAYER.has(msg.do)) return { error: 'no-player' };
    return answers[msg.do](c, msg.args, tools);
  };
}
