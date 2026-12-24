// What the owner does for one player in the control room (#466, A03c): doers of server/admin_act.js, so each has a reason and a line in the
// change log. A correction only gives: points never go down and nothing is taken away (players.js). Points that go up pass the stops of the rank road as a battle does: each pays once (#452). A player that is deleted is gone for
// good, with its name in the change log and in the results of others.
import { catalogOf } from '../../src/journey/data/progress.js';
import { judge } from './names.js';
import { isTaken } from '../db.js';

export const MOST = 1000000; // parts
/** The most rank points a correction may bring a player with `rp` to: as many more as the last rank takes, so a slip of the finger is no endless road. */
export const mostPoints = (rp, ranks) => rp + ranks.at(-1).points;
export const GONE_NAME = 'Deleted_player'; // in the results of who played against it
const DAY = 86400000, MAX_PAUSE = 365;
const isId = (id) => typeof id === 'string' && /^[\w-]{1,64}$/.test(id);

/** `journey()`: server/journey/index.js, for who is here now; `catalog()`: the ranks that count now. */
export function createPlayerActs({ players, journey, now = Date.now, catalog = () => catalogOf() }) {
  const { db } = players;
  const NO_PLAYER = { error: 'this player is not there' };
  /** The name of `id` in the results of others. */
  const inResults = (id, name) => db.query(`UPDATE results r SET foe = $2, result = jsonb_set(r.result, '{foe,name}', to_jsonb($2::text))
    WHERE r.vs = 'person' AND r.player <> $1 AND r.battle IN (SELECT battle FROM results WHERE player = $1 UNION SELECT battle FROM plays WHERE player = $1)`, [id, name]); // its own result may be gone already: only the newest stay

  return {
    /**
     * `rp` and `parts`: what the player has after it, never less than now; the stops it passes by it pay their parts on top. `was` {rp, parts}: what the
     * page showed. A player that bought or earned something since is not corrected: the parts it paid would come back (#472).
     */
    async 'player.points'({ player, rp, parts, was }) {
      if (!isId(player)) return NO_PLAYER;
      if (![rp, parts].every((n) => Number.isInteger(n) && n >= 0) || parts > MOST) return { error: `whole numbers, and up to ${MOST} parts` };
      if (!Number.isInteger(was?.rp) || !Number.isInteger(was?.parts)) return { error: 'this page is an old one: load it again' };
      const out = await players.change(player, (p) => {
        const moved = [p.rp !== was.rp && 'points', p.parts !== was.parts && 'parts'].filter(Boolean);
        if (moved.length) return { error: `The player's ${moved.join(' and ')} changed meanwhile: look again` };
        if (rp < p.rp || parts < p.parts) return { error: `a correction only gives: ${p.rp} points and ${p.parts} parts now` };
        if (rp > mostPoints(p.rp, catalog().ranks)) return { error: `at most ${mostPoints(p.rp, catalog().ranks)} points at once` };
        if (rp === p.rp && parts === p.parts) return { error: 'nothing is changed' };
        p.rp = rp; p.parts = parts;
        return null;
      }, { news: true });
      if (out.error) return out.error === 'no-player' ? NO_PLAYER : out;
      return { subject: 'player', player, data: { rp: { from: out.was.rp, to: rp }, parts: { from: out.was.parts, to: parts }, ...(out.got.parts && { road: { from: 0, to: out.got.parts } }) }, after: () => journey().changed(player) };
    },

    async 'player.name'({ player, name }) {
      if (!isId(player)) return NO_PLAYER;
      const good = judge(typeof name === 'string' ? name : '');
      if (good.error) return { error: { short: 'the name is too short', long: 'the name is too long', chars: 'only letters, digits and _', refused: 'this name is not allowed' }[good.error] ?? 'this name is not allowed' };
      try {
        const out = await players.change(player, async (p) => {
          const owner = await players.idByName(good.name);
          if (owner !== null && owner !== p.id) return { error: 'this name is taken' };
          if (p.name === good.name) return { error: 'nothing is changed' };
          p.name = good.name;
          return null;
        });
        if (out.error) return out.error === 'no-player' ? NO_PLAYER : out;
        await inResults(player, good.name);
        return { subject: 'player', player, data: { name: { from: out.was.name, to: good.name } }, after: () => journey().changed(player) };
      } catch (err) { if (isTaken(err)) return { error: 'this name is taken' }; throw err; }
    },

    /** Not in battles with people for `days`; null: again. A battle that runs is played to its end. */
    async 'player.pause'({ player, days }) {
      if (!isId(player)) return NO_PLAYER;
      if (days !== null && !(Number.isInteger(days) && days >= 1 && days <= MAX_PAUSE)) return { error: `1 to ${MAX_PAUSE} days` };
      const until = days === null ? null : new Date(now() + days * DAY);
      const [row] = await db.query('UPDATE players p SET paused_until = $2 FROM players was WHERE p.id = $1 AND was.id = p.id RETURNING was.paused_until AS was', [player, until]);
      if (!row) return NO_PLAYER;
      const running = row.was > new Date(now()) ? row.was.toISOString() : null;
      return { subject: 'player', player, data: { until: { from: running, to: until?.toISOString() ?? null } }, after: () => journey().battles?.paused(player, until?.getTime() ?? null) };
    },

    /** Everything that is kept about the player, and nothing of others: an opponent or a friend is only counted. */
    async 'player.download'({ player }) {
      if (!isId(player)) return NO_PLAYER;
      const [p] = await db.query('SELECT * FROM players WHERE id = $1', [player]);
      if (!p) return NO_PLAYER;
      const q = (sql) => db.query(sql, [player]), { invited_by: by, name_key: _, ...own } = p;
      const file = {
        player: { ...own, invited: by !== null },
        devices: await q('SELECT created, seen FROM tokens WHERE player = $1 ORDER BY created'),
        owned: await q('SELECT what, id, since FROM owned WHERE player = $1 ORDER BY since, what, id'),
        invite: (await q('SELECT code, created FROM invites WHERE player = $1'))[0] ?? null,
        friends: await q('SELECT since FROM friends WHERE player = $1 ORDER BY since'),
        removedFriends: (await q('SELECT count(*)::int AS n FROM unfriended WHERE player = $1'))[0].n,
        challenges: await q('SELECT yes_at AS at, yes_by = $1 AS mine FROM challenges WHERE a = $1 OR b = $1 ORDER BY 1'),
        invitedPlayers: (await q('SELECT count(*)::int AS n FROM players WHERE invited_by = $1'))[0].n,
        scores: await q("SELECT CASE WHEN foe LIKE 'computer:%' THEN 'the computer' ELSE 'an opponent' END AS against, won, lost, drawn FROM scores WHERE player = $1 ORDER BY won + lost + drawn DESC"),
        battles: await q('SELECT battle, at, side, vs, outcome, reason, seconds, waited, direct, rp, points FROM plays WHERE player = $1 ORDER BY at'),
        results: await q("SELECT battle, at, vs, result - 'foe' - 'score' AS result, rewards, seen FROM results WHERE player = $1 ORDER BY at"),
        speed: await q('SELECT s.battle, s.at, s.level, s.record FROM plays y JOIN speeds s ON s.battle = y.battle AND s.side = y.side WHERE y.player = $1 ORDER BY s.at'),
        visits: await q('SELECT day::text, what, n FROM player_days WHERE player = $1 ORDER BY day, what'),
        changes: await q('SELECT at, what, reason, data FROM actions WHERE player = $1 ORDER BY at'),
      };
      return { subject: 'player', player, data: {}, answer: { file } };
    },

    async 'player.delete'({ player }, { undo }) {
      if (!isId(player)) return NO_PLAYER;
      const { battles } = journey();
      if (battles && !battles.leave(player)) return { error: 'this player is in a battle: do it again after it' }; // before anything is awaited: nobody meets it any more
      undo(() => battles?.stay(player));
      const p = await players.read(player);
      if (!p) return NO_PLAYER;
      const friends = (await db.query('SELECT friend FROM friends WHERE player = $1', [player])).map((f) => f.friend);
      // the change log keeps that something was done and when, but not to whom
      const lines = await db.query('SELECT id, reason, data FROM actions WHERE player = $1', [player]);
      // a line about something else can hold the name too: there only as it was written, or a common word would go
      const names = [...new Set([p.name, ...lines.flatMap((l) => [l.data.name?.from, l.data.name?.to])].filter(Boolean))], clean = (text) => names.reduce((t, n) => t.replace(new RegExp(`(?<![\\w])${n}(?![\\w])`, 'gi'), '(deleted player)'), text);
      for (const l of lines) { const { name, ...data } = l.data; await db.query('UPDATE actions SET player = NULL, reason = $2, data = $3 WHERE id = $1', [l.id, clean(l.reason), JSON.stringify(data)]); }
      for (const n of names) for (const l of await db.query('SELECT id, reason FROM actions WHERE strpos(reason, $1) > 0', [n])) await db.query('UPDATE actions SET reason = $2 WHERE id = $1', [l.id, l.reason.replace(new RegExp(`(?<![\\w])${n}(?![\\w])`, 'g'), '(deleted player)')]);
      const alert = `alert:fast:${player}`;
      await db.query("UPDATE actions SET subject = 'alert:fast:deleted', reason = $2 WHERE subject = $1", [alert, '(about a deleted player)']);
      await db.query('DELETE FROM marks WHERE subject = $1', [alert]);
      await db.query('DELETE FROM alerts WHERE subject = $1', [alert]);
      await inResults(player, GONE_NAME);
      await db.query("UPDATE results SET foe = $2, result = jsonb_set(result, '{foe,name}', to_jsonb($2::text)) WHERE vs = 'person' AND foe = $1", [p.name, GONE_NAME]);
      await db.query('DELETE FROM scores WHERE foe = $1', [player]);
      await db.query('DELETE FROM players WHERE id = $1', [player]); // and with it its tokens, results, friends, battles and visits
      return { subject: 'player', data: {}, clean, after: () => journey().gone(player, friends) };
    },
  };
}
