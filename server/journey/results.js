// Results of battles and the people the computer plays as (#269), in the database of the player store (server/db.js).
//
// The score between a player and an opponent (#354, table `scores`) is counted in the transaction that stores the result, so exactly once,
// also when a store is tried again. It is the player's own row: won, lost and drawn against a person's id or the name of one of the
// computer's people ('computer:' before it for the computer the player chose, which J07 names as such: a stand-in of that name must not
// carry its score). The computer is counted like a person: a score that is missing would give the stand-in away.
//
// A result is stored with each player at the end of the battle and goes out with every welcome until the page says it was seen
// ('result.seen'), so a closed app or a restart loses none. It is made exactly once: save() first looks whether this player has this
// battle already, and the look, the change to the player (`reward`, #270) and the row are one transaction.
//
// The computer's people: a small group that comes back, like players do, each with a name, a rank and a look of its own for good. Their
// names count as taken (players.js idByName), also after the battle: otherwise asking for the name of a past opponent would tell.

import { catalogOf, looksOfRank } from '../../src/journey/data/progress.js';
import { figureFor, firstLook, lookCount } from '../../src/journey/data/rank_looks.js';
import { judge, personaName } from './names.js';

const LADDER = catalogOf(); // the road of the defaults: what a computer person of a rank could wear
export const KEEP_SEEN = 50; // results a player has seen that stay in the file
export const PER_RANK = 12; // computer people per rank before they only come back
export const GROW = 0.08, RELOOK = 0.03; // the chance, each time one comes back, of a rank up and of another look

/** The score of one row of `scores` as the page gets it (journey_protocol.js Score): mine first. */
const toScore = (r) => ({ me: r.won, foe: r.lost, draws: r.drawn });

/** What another player may see of a player. `now` (ms): for how long ago its last battle was (#484). */
export const person = ({ name, rank, sticker, camo, counts }, now = Date.now()) => ({ name, rank, sticker, camo, figure: figureFor({ rank, counts }, now) });
/** The same of one of the computer's people {name, rank, sticker, camo, look}: `look` is what `counts.look` is of a player, so the two cannot differ (#484). */
export const computerPerson = ({ look, ...p }, now = Date.now()) => person({ ...p, counts: { look } }, now);

/**
 * `reward(p, result, {vs, side, rates, units, built, when})` (#270, progress.js; `units`: the kinds it bought, `built`: how many units, #496; `when`: now, in ms, #484) changes the player `p` in place, as in players.change, and returns the
 * Result's `rewards` (or null). `result` has everything else; `vs` is 'person', 'stand-in' (a computer that came by itself: rewards as
 * for a person) or 'computer' (the player chose it), and is never sent to a page; `rates` the catalog's rewards of when the battle began
 * (null: the ones of now). `finish(rewards, was, player, got)` then adds what the change opened (the player before and after it, road and
 * deeds settled; `got`: what the road gave, players.js settle), in the same transaction.
 */
export function createResults(players, { now = Date.now, reward = null, finish = null, log = () => {} } = {}) {
  const { db } = players;
  /** The battle for the control room (#460), in the transaction of the result: exactly once. When it fails the result is stored all the same. */
  async function keepPlay({ player, side, vs, result, play, out }) {
    await db.query('SAVEPOINT play');
    try {
      await db.query('INSERT INTO plays (player, battle, at, side, vs, outcome, reason, seconds, waited, direct, rp, points) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT DO NOTHING',
        [player, result.id, new Date(now()), side ?? null, vs, result.outcome, result.reason ?? null, Math.round(result.seconds ?? 0), play.waited ?? null, !!play.direct, out.player.rp, out.player.rp - out.was.rp]);
      await db.query('RELEASE SAVEPOINT play');
    } catch (err) { await db.query('ROLLBACK TO SAVEPOINT play'); log(`a battle is not counted: ${err.code ?? err.message}`, 'result.uncounted', { err, battle: result.id }); }
  }
  const toResult = (row) => ({ ...row.result, ...(row.rewards && { rewards: row.rewards }) });

  return {
    /**
     * Stores `result` (a Result without rewards) with `player`: {result, changed: the player changed, player: as it is then}; null when there
     * is no such player. `against` is the opponent in `scores`; the battle counts unless `counts` is false (the server ended it, or nobody
     * stayed), and the result carries the score as it is after it.
     */
    save: ({ player, side, vs, result, rates = null, against = null, counts = true, play = {} }) => db.transaction(async () => {
      const [had] = await db.query('SELECT result, rewards FROM results WHERE player = $1 AND battle = $2', [player, result.id]);
      if (had) return { result: toResult(had), changed: false };
      let rewards = null;
      const out = await players.change(player, (p) => { rewards = reward?.(p, result, { vs, side, rates, units: play.units, built: play.built, when: now() }) ?? null; });
      if (out.error) return null;
      if (rewards && finish) rewards = finish(rewards, out.was, out.player, out.got);
      if (against !== null) {
        const one = (outcome) => (result.outcome === outcome ? 1 : 0);
        if (counts && result.reason !== 'server') {
          await db.query(`INSERT INTO scores (player, foe, won, lost, drawn) VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (player, foe) DO UPDATE SET won = scores.won + excluded.won, lost = scores.lost + excluded.lost, drawn = scores.drawn + excluded.drawn`,
          [player, against, one('win'), one('loss'), one('draw')]);
        }
        const [row] = await db.query('SELECT won, lost, drawn FROM scores WHERE player = $1 AND foe = $2', [player, against]);
        if (row) result = { ...result, score: toScore(row) };
      }
      await db.query('INSERT INTO results (battle, player, at, vs, foe, result, rewards) VALUES ($1, $2, $3, $4, $5, $6, $7)',
        [result.id, player, new Date(now()), vs, result.foe.name, JSON.stringify(result), rewards && JSON.stringify(rewards)]);
      await keepPlay({ player, side, vs, result, play, out });
      await db.query(`DELETE FROM results WHERE player = $1 AND seen IS NOT NULL AND battle NOT IN
        (SELECT battle FROM results WHERE player = $1 AND seen IS NOT NULL ORDER BY at DESC, battle LIMIT ${KEEP_SEEN})`, [player]);
      return { result: toResult({ result, rewards }), changed: out.changed, player: out.player };
    }),
    /** The scores of `player` by opponent (a Map, `scores.foe` -> Score): what `found` says of the battles before it. */
    scores: async (player) => new Map((await db.query('SELECT foe, won, lost, drawn FROM scores WHERE player = $1', [player])).map((r) => [r.foe, toScore(r)])),
    /** The results this player has not seen yet, the oldest first. */
    unseen: async (player) => (await db.query('SELECT result, rewards FROM results WHERE player = $1 AND seen IS NULL ORDER BY at, battle', [player])).map(toResult),
    async seen(player, battle) { await db.query('UPDATE results SET seen = $1 WHERE player = $2 AND battle = $3 AND seen IS NULL', [new Date(now()), player, battle]); },
  };
}

/**
 * How far from the searcher's rank the computer's person is: what a person found after some 10 seconds of searching could be. Mostly the
 * same or one apart, sometimes two or three. [rank difference, weight]. Of fifteen ranks (#452) that is a smaller step in rank points than it was
 * of ten, but a unit more each time: so for the first two ranks it is never more than one higher (highest).
 */
export const RANK_SPREAD = [[0, 40], [1, 20], [-1, 20], [2, 7], [-2, 7], [3, 3], [-3, 3]];
/** The highest rank the computer has against a player of `rank`: a Rookie and a Gunner never meet its heavy tanks. */
export const highest = (rank) => Math.min(LADDER.ranks.length, rank + (rank <= 2 ? 1 : 3));

/**
 * pick({rank, not}) resolves to one of the computer's people {name, rank, sticker, camo, look}, about this rank (RANK_SPREAD and highest), with a name outside
 * `not` (the busy ones). `look` {rank, n, at} (#484) is kept as a player's: begun once (firstLook), then every battle adds to it, and a new rank starts at 0.
 */
export function createComputers(players, { random = Math.random, now = Date.now, log = () => {} } = {}) {
  const { db } = players;
  const waiting = new Map(); // name key -> the look after its last battle, until it is stored: what a pick reads first
  /** Stores what waits. Another server may have had the same one meanwhile (a deploy): never less than what is there. */
  const store = async () => waiting.size && db.transaction(async () => {
    const list = [...waiting];
    for (const [key, look] of list) {
      const [had] = await db.query('SELECT rank, look FROM computers WHERE name_key = $1', [key]);
      if (!had) continue;
      const old = lookCount(had.look, had.rank), mine = lookCount(look, had.rank);
      await db.query('UPDATE computers SET look = $1 WHERE name_key = $2', [JSON.stringify({ rank: had.rank, n: Math.max(old.n, mine.n), at: Math.max(old.at, mine.at) }), key]);
    }
    return list;
  }).then((list) => { for (const [key, look] of list) if (waiting.get(key) === look) waiting.delete(key); });
  const any = (list) => list[Math.floor(random() * list.length)];
  return {
    pick: ({ rank, not = [] }) => db.transaction(async () => {
      const top = highest(rank), spread = RANK_SPREAD.filter(([d]) => rank + d >= 1 && rank + d <= top);
      let roll = random() * spread.reduce((n, [, w]) => n + w, 0), near = rank;
      for (const [d, w] of spread) if ((roll -= w) < 0) { near = rank + d; break; }
      const known = await db.query('SELECT name, rank, sticker, camo, look FROM computers WHERE rank = $1 ORDER BY name_key', [near]);
      const free = known.filter((p) => !not.includes(p.name));
      const open = (looks, at = near) => any(looksOfRank(looks, at, LADDER));
      if (free.length && known.length >= PER_RANK) {
        const p = { ...any(free) }; // it plays on, as a person does: now and then a rank up, and rarely another look
        const grows = p.rank < top && random() < GROW, looks = random() < RELOOK;
        const key = p.name.toLowerCase(), had = waiting.get(key) ?? p.look;
        p.look = had ? lookCount(had, p.rank) : firstLook(p, now());
        if (grows) p.look = lookCount(p.look, ++p.rank);
        if (looks) { if (random() < 0.5) p.sticker = open('stickers', p.rank); else p.camo = open('camos', p.rank); }
        if (grows || looks || !had) await db.query('UPDATE computers SET rank = $1, sticker = $2, camo = $3, look = $4 WHERE name_key = $5', [p.rank, p.sticker, p.camo, JSON.stringify(p.look), key]);
        return p;
      }
      let name = personaName(random);
      for (let i = 0; judge(name).name !== name || await players.idByName(name) !== null; i++) name = i < 20 ? personaName(random) : `${personaName(random).slice(0, 11)}${Math.floor(random() * 1e5)}`;
      const made = { name, rank: near, sticker: open('stickers'), camo: open('camos') };
      made.look = firstLook(made, now());
      await db.query('INSERT INTO computers (name_key, name, rank, sticker, camo, look) VALUES ($1, $2, $3, $4, $5, $6)', [made.name.toLowerCase(), made.name, made.rank, made.sticker, made.camo, JSON.stringify(made.look)]);
      return made;
    }),
    /** `p` (from pick) comes out of a battle that ended at `at` (ms), in which it destroyed `destroyed` units: `p` as it is now, at once. keep() stores it. */
    fought(p, destroyed, at = now()) {
      const { n } = lookCount(p.look, p.rank), look = { rank: p.rank, n: n + destroyed, at };
      waiting.set(p.name.toLowerCase(), look);
      return { ...p, look };
    },
    /** Stores what fought() said. Asked for after the results of the battle, so those are first in the line for the database. */
    keep() { return store().catch((err) => log(`a computer's battle is not counted yet: ${err.code ?? err.message}`, 'result.uncounted', { err })); },
  };
}
