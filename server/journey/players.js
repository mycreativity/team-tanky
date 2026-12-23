// The player store (#268, in PostgreSQL since #333; server/db.js). It is the only place that changes a player.
//
// Every change is ONE transaction that reads the player from the database, changes it and writes it back (change()). Nothing is remembered
// between two changes, and transactions run one after the other (db.js), so two connections of one player, or the old and the new server
// during a deploy, never overwrite each other's work. What was answered to a player is stored.
//
// A token is a player's secret: only its hash is kept.

import crypto from 'node:crypto';
import { loadoutError } from '../../src/net/journey_protocol.js';
import { LOADOUT_PLACES, catalogOf, earned, rankOf } from '../../src/journey/data/progress.js';
import { STICKERS, CAMOS } from '../../src/journey/data/looks.js';
import { isTaken } from '../db.js';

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
    const c = catalog();
    return {
      rev: r.rev, id: r.id, name: r.name, setup: r.setup, rp: r.rp, rank: rankOf(r.rp, c.ranks), parts: r.parts,
      units: order(own.unit, [...c.ranks.flatMap((k) => k.units), ...Object.keys(c.prices)]), loadout: r.loadout,
      sticker: r.sticker, camo: r.camo, stickerColour: r.sticker_colour, settings: r.settings,
      stickers: order(own.sticker, STICKERS.map((l) => l.id)), camos: order(own.camo, CAMOS.map((l) => l.id)),
      stats: { battles: r.battles, won: r.won, destroyed: r.destroyed, parts: r.parts_earned },
      lastParts: r.last_parts, news: { loadout: r.news_loadout, look: r.news_look }, account: r.account, paused: r.paused_until?.getTime() ?? null, // #466; written by player_acts.js, never here
    };
  }

  /** Gives `p` what its points and deeds open and it does not have yet. Nothing is ever taken away. */
  function settle(p, { news = true } = {}) {
    const right = earned(p, catalog().ranks);
    p.rank = right.rank;
    const add = (list) => { const fresh = right[list].filter((id) => !p[list].includes(id)); p[list].push(...fresh); return fresh.length > 0; };
    const units = add('units'), stickers = add('stickers'), camos = add('camos');
    if (news && units) p.news.loadout = true;
    if (news && (stickers || camos)) p.news.look = true;
  }

  /** A mistake in the server's own code must not reach the file: throws, and the transaction is rolled back. */
  function demand(p, was) {
    const whole = (n) => Number.isSafeInteger(n) && n >= 0;
    if (![p.rp, p.parts, p.stats.battles, p.stats.won, p.stats.destroyed, p.stats.parts, ...p.lastParts].every(whole)) throw new Error('a number of the player is not a whole number from 0');
    if (was && p.rp < was.rp) throw new Error('rank points never go down');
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
      settings = $11, battles = $12, won = $13, destroyed = $14, parts_earned = $15, last_parts = $16, news_loadout = $17, news_look = $18, account = $19, changed = $20 WHERE id = $1`,
    [p.id, p.name, keyOf(p.name), p.setup, p.rp, p.parts, JSON.stringify(p.loadout), p.sticker, p.camo, p.stickerColour, JSON.stringify(p.settings), p.stats.battles, p.stats.won,
      p.stats.destroyed, p.stats.parts, JSON.stringify(p.lastParts), p.news.loadout, p.news.look, p.account, at]);
    await own(p, was, at);
  }

  /**
   * The one way to change a player. `fn(p)` gets the player as it is stored now and changes it in place (it may be async); when it returns
   * {error: ...} (or anything with `error`) nothing is written and that is the answer. Then ranks and deeds open what they give (settle) and
   * all of it is written at once. Resolves {player, changed, was}, {error} or {error: 'no-player'}; rejects when the store fails, and
   * then nothing has changed.
   */
  const change = (id, fn = () => {}) => db.transaction(async () => {
    const was = await read(id);
    if (!was) return { error: 'no-player' };
    const p = structuredClone(was);
    const answer = await fn(p);
    if (answer?.error) return answer;
    settle(p);
    p.lastParts = p.lastParts.slice(-LAST_PARTS);
    demand(p, was);
    const changed = JSON.stringify(p) !== JSON.stringify(was);
    if (changed) await write(p, was);
    return { player: changed ? await read(id) : was, changed, was };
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
        const p = { id: crypto.randomUUID(), rp: 0, parts: 0, units: [], stickers: [], camos: [], news: {}, lastParts: [], stats: { battles: 0, won: 0, destroyed: 0, parts: 0 } };
        settle(p, { news: false });
        p.loadout = Array.from({ length: LOADOUT_PLACES }, (_, i) => p.units[i] ?? null);
        [p.sticker] = p.stickers;
        [p.camo] = p.camos;
        demand(p, null);
        await db.query('INSERT INTO players (id, name, name_key, setup, loadout, sticker, camo, created, changed) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)',
          [p.id, name, keyOf(name), setup, JSON.stringify(p.loadout), p.sticker, p.camo, at]);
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
