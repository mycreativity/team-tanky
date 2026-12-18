// Results of battles and the people the computer plays as (#269), in the player store's file (players.js MIGRATIONS).
//
// A result is stored with each player at the end of the battle and goes out with every welcome until the page says it was seen
// ('result.seen'), so a closed app or a restart loses none. It is made exactly once: save() first looks whether this player has this
// battle already, and the look, the change to the player (`reward`, #270) and the row are one transaction.
//
// The computer's people: a small group that comes back, like players do, each with a name, a rank and a look of its own for good. Their
// names count as taken (players.js idByName), also after the battle: otherwise asking for the name of a past opponent would tell.

import { STICKERS, CAMOS, looksAtRank } from '../../src/journey/data/looks.js';
import { PROGRESS } from '../../src/journey/data/progress.js';
import { personaName } from './names.js';

export const KEEP_SEEN = 50; // results a player has seen that stay in the file
export const PER_RANK = 12; // computer people per rank before they only come back
export const GROW = 0.08, RELOOK = 0.03; // the chance, each time one comes back, of a rank up and of another look

/** What another player may see of a player. */
export const person = ({ name, rank, sticker, camo }) => ({ name, rank, sticker, camo });

/**
 * `reward(p, result, {vs, side, rates})` (#270, progress.js) changes the player `p` in place, as in players.change, and returns the
 * Result's `rewards` (or null). `result` has everything else; `vs` is 'person', 'stand-in' (a computer that came by itself: rewards as
 * for a person) or 'computer' (the player chose it), and is never sent to a page; `rates` the catalog's rewards of when the battle began
 * (null: the ones of now). `finish(rewards, was, player)` then adds what the change opened (the player before and after it, ranks and
 * deeds settled), in the same transaction.
 */
export function createResults(players, { now = Date.now, reward = null, finish = null } = {}) {
  const { db } = players;
  const sql = {
    get: db.prepare('SELECT result, rewards FROM results WHERE player = ? AND battle = ?'),
    add: db.prepare('INSERT INTO results (battle, player, at, vs, foe, result, rewards) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    open: db.prepare('SELECT result, rewards FROM results WHERE player = ? AND seen IS NULL ORDER BY at, battle'),
    seen: db.prepare('UPDATE results SET seen = ? WHERE player = ? AND battle = ? AND seen IS NULL'),
    prune: db.prepare(`DELETE FROM results WHERE player = ?1 AND seen IS NOT NULL AND battle NOT IN
      (SELECT battle FROM results WHERE player = ?1 AND seen IS NOT NULL ORDER BY at DESC, battle LIMIT ${KEEP_SEEN})`),
  };
  const toResult = (row) => ({ ...JSON.parse(row.result), ...(row.rewards && { rewards: JSON.parse(row.rewards) }) });

  return {
    /** Stores `result` (a Result without rewards) with `player`: {result, changed: the player changed}; null when there is no such player. */
    save({ player, side, vs, result, rates = null }) {
      return players.transaction(() => {
        const was = sql.get.get(player, result.id);
        if (was) return { result: toResult(was), changed: false };
        let rewards = null;
        const out = players.change(player, (p) => { rewards = reward?.(p, result, { vs, side, rates }) ?? null; });
        if (out.error) return null;
        if (rewards && finish) rewards = finish(rewards, out.was, out.player);
        const row = { result: JSON.stringify(result), rewards: rewards && JSON.stringify(rewards) };
        sql.add.run(result.id, player, new Date(now()).toISOString(), vs, result.foe.name, row.result, row.rewards);
        sql.prune.run(player);
        return { result: toResult(row), changed: out.changed };
      });
    },
    /** The results this player has not seen yet, the oldest first. */
    unseen: (player) => sql.open.all(player).map(toResult),
    seen(player, battle) { sql.seen.run(new Date(now()).toISOString(), player, battle); },
  };
}

/**
 * How far from the searcher's rank the computer's person is: what a person found after some 10 seconds of searching could be. Mostly the
 * same or one apart, sometimes two or three. [rank difference, weight].
 */
export const RANK_SPREAD = [[0, 40], [1, 20], [-1, 20], [2, 7], [-2, 7], [3, 3], [-3, 3]];

/** pick({rank, not}): a Person for the computer, about this rank (RANK_SPREAD, always 1 to 10), with a name outside `not` (the busy ones). */
export function createComputers(players, { random = Math.random } = {}) {
  const { db } = players;
  const ofRank = db.prepare('SELECT name, rank, sticker, camo FROM computers WHERE rank = ?');
  const add = db.prepare('INSERT INTO computers (name_key, name, rank, sticker, camo) VALUES (?, ?, ?, ?, ?)');
  const update = db.prepare('UPDATE computers SET rank = ?, sticker = ?, camo = ? WHERE name_key = ?');
  const any = (list) => list[Math.floor(random() * list.length)];
  return {
    pick({ rank, not = [] }) {
      const top = PROGRESS.ranks.length, spread = RANK_SPREAD.filter(([d]) => rank + d >= 1 && rank + d <= top);
      let roll = random() * spread.reduce((n, [, w]) => n + w, 0), near = rank;
      for (const [d, w] of spread) if ((roll -= w) < 0) { near = rank + d; break; }
      const known = ofRank.all(near);
      const free = known.filter((p) => !not.includes(p.name));
      const open = (looks, at = near) => any(PROGRESS.ranks.filter((r) => r.id <= at).flatMap((r) => looksAtRank(looks, r.id)));
      if (free.length && known.length >= PER_RANK) {
        const p = { ...any(free) }; // it plays on, as a person does: now and then a rank up, and rarely another look
        const grows = p.rank < top && p.rank < rank + 3 && random() < GROW, looks = random() < RELOOK;
        if (grows) p.rank++;
        if (looks) { if (random() < 0.5) p.sticker = open(STICKERS, p.rank); else p.camo = open(CAMOS, p.rank); }
        if (grows || looks) update.run(p.rank, p.sticker, p.camo, p.name.toLowerCase());
        return p;
      }
      let name = personaName(random);
      for (let i = 0; players.idByName(name) !== null; i++) name = i < 20 ? personaName(random) : `${personaName(random).slice(0, 11)}${Math.floor(random() * 1e5)}`;
      const made = { name, rank: near, sticker: open(STICKERS), camo: open(CAMOS) };
      add.run(made.name.toLowerCase(), made.name, made.rank, made.sticker, made.camo);
      return made;
    },
  };
}
