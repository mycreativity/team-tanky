// The player store (#268, in PostgreSQL since #333; server/db.js). It is the only place that changes a player.
//
// Every change is ONE transaction that reads the player from the database, changes it and writes it back (change()). Nothing is remembered
// between two changes, and transactions run one after the other (db.js), so two connections of one player, or the old and the new server
// during a deploy, never overwrite each other's work. What was answered to a player is stored.
//
// The rank road (#452): what a stop gives is given once and for good. Units and looks are rows of `owned`; for the parts the player has the
// ids of the stops it was paid (`stops`) and the points of the last stop without end (`loopAt`), written with the points and the parts in one
// UPDATE. So a stop is paid once, whatever /admin does to the table: a stop that moves up behind a player is not paid again. Parts are for who
// passes a stop: one that is new or moves down below the points a player had already (`road`: up to where was settled, -1 for nothing yet) gives its units
// and looks at the player's next change, but no parts, and stays out of `stops`, so it pays when it moves up and is passed after all. What a
// player gets outside a battle waits in `roadNews` until the page has shown it (news.seen 'road').
//
// `counts` {hqs: enemy HQs that fell, wonWith: {kind: battles won in which it bought this unit}}: for the deeds of #472 (looks.js `hqs`, `wonWith`).
// As the other deeds: not against the computer by choice; a win that paid less (progress.js rewardOf `less`) is not one.
// #496, kept from the first battle on for #484, raw, also not against the computer by choice: `hits` and `hitsTaken` (the `hits` of the Result's
// me and foe, src/sim/stats.js) and `built` (units ordered and paid for in battles).
//
// `look` {rank, n, at} (#484, rank_looks.js): the units destroyed since this rank began, and when the last battle was stored (ms), any battle. Read for another rank, or not
// there yet: n is 0. No migration, and no column.
//
// A token is a player's secret: only its hash is kept.

import crypto from 'node:crypto';
import { loadoutError } from '../../src/net/journey_protocol.js';
import { LOADOUT_PLACES, catalogOf, earned, loopStops, rankOf } from '../../src/journey/data/progress.js';
import { STICKERS, CAMOS } from '../../src/journey/data/looks.js';
import { emotesOf } from '../../src/journey/data/emotes.js';
import { lookCount } from '../../src/journey/data/rank_looks.js';
import { GIVES } from '../../src/journey/data/road.js';
import { isTaken } from '../db.js';

const MOST_PARTS = 2e9; // the column is an integer (2 147 483 647): the endless road stops paying before it is full
const LAST_PARTS = 5; // battles whose parts are kept, for "about 5 battles" on J04l

const hashOf = (token) => crypto.createHash('sha256').update(token).digest('hex');
const keyOf = (name) => name.toLowerCase();

/** The store in `db`. `catalog()` gives the ranks that count now (src/journey/data/progress.js), `now()` the time in ms. Everything is async. */
export function createPlayers(db, { now = Date.now, catalog = () => catalogOf() } = {}) {
  /** The order of the catalog, so a list does not jump about; what it does not know comes last. */
  const order = (ids, all) => all.filter((id) => ids.includes(id)).concat(ids.filter((id) => !all.includes(id)));

  async function read(id) {
    const [r] = await db.query(`SELECT p.*, (SELECT coalesce(json_agg(json_build_array(o.what, o.id) ORDER BY o.what, o.id), '[]') FROM owned o WHERE o.player = p.id) AS own
      FROM players p WHERE p.id = $1`, [id]);
    if (!r) return null;
    const own = { unit: [], sticker: [], camo: [] };
    for (const [what, thing] of r.own) own[what].push(thing);
    const c = catalog(), ahead = c.stops.filter((s) => s.points > r.rp && r.stops.includes(s.id)).map((s) => s.id);
    const rank = rankOf(r.rp, c.ranks);
    return {
      rev: r.rev, id: r.id, name: r.name, setup: r.setup, rp: r.rp, rank, parts: r.parts,
      units: order(own.unit, c.stops.flatMap((s) => s.units ?? [])), loadout: r.loadout,
      sticker: r.sticker, camo: r.camo, stickerColour: r.sticker_colour, settings: r.settings,
      stickers: order(own.sticker, STICKERS.map((l) => l.id)), camos: order(own.camo, CAMOS.map((l) => l.id)), emotes: emotesOf(r.stops), // #503: of the stops it passed, nowhere else
      stats: { battles: r.battles, won: r.won, destroyed: r.destroyed, parts: r.parts_earned },
      lastParts: r.last_parts, news: { loadout: r.news_loadout, look: r.news_look }, account: r.account, paused: r.paused_until?.getTime() ?? null, // #466; written by player_acts.js, never here
      stops: r.stops, loopAt: r.loop_at, road: r.road, roadNews: r.road_news,
      counts: { hqs: 0, wonWith: {}, hits: 0, hitsTaken: 0, built: 0, ...r.counts, look: lookCount(r.counts?.look, rank) },
      ...(ahead.length && { paidAhead: ahead }), // paid, and moved up behind the player since (/admin): the road page shows them as had
    };
  }

  /**
   * Gives `p` what its points and deeds open and it does not have yet, and pays the stops it passed since the last time. Nothing is ever taken away.
   * Returns what of it the road gave now: {stops: [id], loops: how many without end, parts}.
   */
  function settle(p, { news = true } = {}) {
    const c = catalog(), right = earned(p, c), loop = loopStops(p.rp, p.loopAt, c.loop, p.road);
    p.rank = right.rank;
    const passed = right.stops.filter((s) => !p.stops.includes(s.id) && (!s.parts || s.points > p.road));
    p.stops.push(...passed.map((s) => s.id));
    p.emotes = emotesOf(p.stops);
    p.loopAt = loop.loopAt;
    p.road = Math.max(p.road, p.rp); // points go down only by hand in the database: then nothing is taken back, and nothing paid again
    const due = passed.reduce((n, s) => n + (s.parts ?? 0), 0) + loop.n * c.loop.parts, parts = Math.max(0, Math.min(due, MOST_PARTS - Math.max(p.parts, p.stats.parts)));
    p.parts += parts;
    p.stats.parts += parts;
    const add = (list) => { const fresh = right[list].filter((id) => !p[list].includes(id)); p[list].push(...fresh); return fresh.length > 0; };
    const units = add('units'), stickers = add('stickers'), camos = add('camos');
    if (news && units) p.news.loadout = true;
    if (news && (stickers || camos)) p.news.look = true;
    return { stops: passed.map((s) => s.id), loops: loop.n, parts };
  }

  /** Notes what the road gave `p` outside a battle, on top of what still waits to be shown. A stop that gave nothing new is no news. */
  function tell(p, was, got) {
    const fresh = (list, all) => p[list].filter((id) => !was[list].includes(id) && (!all || all.some((l) => l.id === id && l.get.road)));
    const now = { stops: got.stops, loops: got.loops, parts: got.parts, units: fresh('units'), stickers: fresh('stickers', STICKERS), camos: fresh('camos', CAMOS), emotes: fresh('emotes') };
    if (!now.parts && !GIVES.some((list) => now[list].length)) return;
    const old = p.roadNews ?? {};
    p.roadNews = { ...old, ...Object.fromEntries(Object.entries(now).map(([k, v]) => [k, Array.isArray(v) ? [...old[k] ?? [], ...v] : (old[k] ?? 0) + v])) };
  }

  /** A mistake in the server's own code must not reach the file: throws, and the transaction is rolled back. */
  function demand(p, was) {
    const whole = (n) => Number.isSafeInteger(n) && n >= 0;
    if (![p.rp, p.parts, p.stats.battles, p.stats.won, p.stats.destroyed, p.stats.parts, ...p.lastParts, p.counts.hqs, p.counts.hits, p.counts.hitsTaken, p.counts.built, p.counts.look?.n ?? 0, p.counts.look?.at ?? 0, ...Object.values(p.counts.wonWith)].every(whole)) throw new Error('a number of the player is not a whole number from 0');
    if (was && p.rp < was.rp) throw new Error('rank points never go down');
    if (was && (p.loopAt < was.loopAt || p.road < was.road || was.stops.some((id) => !p.stops.includes(id)))) throw new Error('a stop that was paid stays paid');
    if (was && ['units', 'stickers', 'camos'].some((l) => was[l].some((id) => !p[l].includes(id)))) throw new Error('a player never loses what it has');
    const row = p.loadout.length === LOADOUT_PLACES ? loadoutError(p.loadout, p.units) : 'length';
    if (row && (!was || JSON.stringify(was.loadout) !== JSON.stringify(p.loadout))) throw new Error(`the loadout is wrong: ${row}`);
    if (!p.stickers.includes(p.sticker) || !p.camos.includes(p.camo)) throw new Error('the look is not open');
  }

  /** Writes what `p` has and `was` had not. */
  async function own(p, was, at) {
    for (const [what, list] of [['unit', 'units'], ['sticker', 'stickers'], ['camo', 'camos']]) {
      const fresh = p[list].filter((o) => !was?.[list].includes(o));
      if (fresh.length) await db.query('INSERT INTO owned (player, what, id, since) SELECT $1, $2, unnest($3::text[]), $4', [p.id, what, fresh, at]);
    }
  }

  async function write(p, was) {
    const at = new Date(now());
    await db.query(`UPDATE players SET rev = rev + 1, name = $2, name_key = $3, setup = $4, rp = $5, parts = $6, loadout = $7, sticker = $8, camo = $9, sticker_colour = $10,
      settings = $11, battles = $12, won = $13, destroyed = $14, parts_earned = $15, last_parts = $16, news_loadout = $17, news_look = $18, account = $19, changed = $20,
      stops = $21, loop_at = $22, road_news = $23, counts = $24, road = $25 WHERE id = $1`,
    [p.id, p.name, keyOf(p.name), p.setup, p.rp, p.parts, JSON.stringify(p.loadout), p.sticker, p.camo, p.stickerColour, JSON.stringify(p.settings), p.stats.battles, p.stats.won,
      p.stats.destroyed, p.stats.parts, JSON.stringify(p.lastParts), p.news.loadout, p.news.look, p.account, at, JSON.stringify(p.stops), p.loopAt, p.roadNews && JSON.stringify(p.roadNews), JSON.stringify(p.counts), p.road]);
    await own(p, was, at);
  }

  /**
   * The one way to change a player. `fn(p)` gets the player as it is stored now and changes it in place (it may be async); when it returns
   * {error: ...} (or anything with `error`) nothing is written and that is the answer. Then the road and the deeds give what they open (settle) and
   * all of it is written at once. What was open to the player before `fn` already (the road came or changed since) is given first and told apart
   * (roadNews), so it is never shown as the reward of a battle; with `news` what `fn` brought goes there too (it was no battle). Resolves {player, changed, was: the player just before `fn`, got: what the
   * road gave after it (settle)}, {error} or {error: 'no-player'}; rejects when the store fails, and then nothing has changed.
   */
  const change = (id, fn = () => {}, { news = false } = {}) => db.transaction(async () => {
    const stored = await read(id);
    if (!stored) return { error: 'no-player' };
    const p = structuredClone(stored);
    tell(p, stored, settle(p));
    const was = structuredClone(p);
    const answer = await fn(p);
    if (answer?.error) return answer;
    const got = settle(p);
    if (news) tell(p, was, got);
    p.lastParts = p.lastParts.slice(-LAST_PARTS);
    demand(p, was);
    const changed = JSON.stringify(p) !== JSON.stringify(stored);
    if (changed) await write(p, stored);
    return { player: changed ? await read(id) : stored, changed, was, got };
  });

  const idByName = async (name) => (await db.query("SELECT id FROM players WHERE name_key = $1 UNION ALL SELECT 'computer' FROM computers WHERE name_key = $1", [keyOf(name)]))[0]?.id ?? null;

  /** A new player for `token`: {player}, or {error: 'exists' | 'taken'}. The name has been checked (names.js). */
  async function create({ token, name, setup }) {
    const hash = hashOf(token);
    try {
      return await db.transaction(async () => {
        if ((await db.query('SELECT 1 FROM tokens WHERE hash = $1', [hash])).length) return { error: 'exists' };
        if (await idByName(name) !== null) return { error: 'taken' };
        const at = new Date(now());
        const p = { id: crypto.randomUUID(), rp: 0, parts: 0, units: [], stickers: [], camos: [], news: {}, lastParts: [], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 }, stops: [], loopAt: 0, road: -1, counts: { hqs: 0, wonWith: {}, hits: 0, hitsTaken: 0, built: 0 } };
        settle(p, { news: false });
        p.loadout = Array.from({ length: LOADOUT_PLACES }, (_, i) => p.units[i] ?? null);
        [p.sticker] = p.stickers;
        [p.camo] = p.camos;
        demand(p, null);
        await db.query('INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed, stops, road) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $9, $10)',
          [p.id, name, keyOf(name), setup, JSON.stringify(p.loadout), p.sticker, p.camo, at, JSON.stringify(p.stops), p.road]);
        await db.query('INSERT INTO tokens (hash, player, created, seen) VALUES ($1, $2, $3, $3)', [hash, p.id, at]);
        await own(p, null, at);
        return { player: await read(p.id) };
      });
    } catch (err) {
      if (isTaken(err)) return { error: err.constraint === 'tokens_pkey' ? 'exists' : 'taken' };
      throw err;
    }
  }

  return {
    read,
    change,
    create,
    /** The id of the player with this token, or null. Notes that it was here (once an hour at most). */
    async idOf(token) {
      const [row] = await db.query('SELECT player, seen FROM tokens WHERE hash = $1', [hashOf(token)]);
      if (!row) return null;
      if (now() - row.seen > 3600e3) await db.query('UPDATE tokens SET seen = $1 WHERE hash = $2', [new Date(now()), hashOf(token)]);
      return row.player;
    },
    /** The id of the player with this name, whatever its capitals; 'computer' for a name of results.js createComputers; or null. */
    idByName,
    /** For a part with a table of its own (#269): the database. Not for the tables above. */
    db,
    transaction: db.transaction,
  };
}
