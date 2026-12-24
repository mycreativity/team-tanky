// Friends by link, and challenging them (#393). The rules: wiki Spec-2026-12-22-friends-and-challenges-design; the messages:
// src/net/journey_protocol.js. Pure like the rest of the journey: index.js hands it the asks and the connections, manager.js makes the battle.
//
// In the database (server/db.js, migration 3), so a new version of the server loses nothing: invites (one link per player), friends (a row each
// way), unfriended (`other` cannot use the link of `player`, who removed it) and challenges (one per pair: `by` began, `yes_by` said yes last).
// In memory: who is there, and the yeses.
//
// There. A connection counts when it said app.front true; so a page from before this never does. Without one for AWAY seconds a player is away.
//   A phone behind its lock screen can keep its socket for minutes, and must never be put into a battle.
// A yes. Challenging, coming in through a link and Play now are each a yes to one friend. It ends after YES seconds, when its player is away,
//   and when its player goes into any battle. Two living yeses of a pair, both with a connection in front and in no battle: manager.direct().
//   Nothing else starts a battle.
// Friends hear of each other by a push {type: 'friend'}; they go out one after the other, so an old one never comes after a newer one.

import { errorText } from '../log_lines.js';
import crypto from 'node:crypto';
import { rankOf } from '../../src/journey/data/progress.js';
import { figureFor } from '../../src/journey/data/rank_looks.js';
import { NO_TALLY } from '../tally.js';

export const AWAY = 10; // seconds without the app in front after which a player is away
export const YES = 120; // seconds that a yes lasts
export const CHALLENGE_HOURS = 24; // after the last yes
export const MAX_FRIENDS = 200;

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const newCode = () => Array.from({ length: 12 }, () => LETTERS[crypto.randomInt(LETTERS.length)]).join('');

/**
 * `players` (players.js), `manager()` the battles (manager.js), `send(conn, message)`, `now()` seconds, `wall()` the time in ms, `catalog()`,
 * `shut(c)`: why nobody (or not this page) gets into a battle now, 'closed' | 'old', or null (#480). `track(promise)`: index.js waits for it in settled(). `open(conn)`: whether the connection is still there.
 */
export function createFriends({ players, manager, send, now, wall = Date.now, catalog, track, tally = NO_TALLY, shut = () => null, open: connected = () => true, log = () => {} }) {
  const { db } = players;
  const pages = new Map(); // player -> Map(c -> in front?): the connections that said app.front
  const since = new Map(); // player -> when its last connection in front went; gone after AWAY
  const shown = new Map(); // player -> the state its friends know
  const yeses = new Map(); // `player|friend` -> {player, friend, at, c}
  const missed = new Map(); // player -> {news, at, told}: that its battle fell through, for a connection not in `told`
  let line = Promise.resolve(); // the pushes, in order
  const lists = new Set(); // the friends.get answers on their way: a push that comes later waits for them, they not for each other

  const later = (what, fn) => { line = track(Promise.all([line, ...lists]).then(fn).catch((err) => log(`friends: ${what}: ${errorText(err)}`, 'friends.failed', { err }))); };
  const key = (player, friend) => `${player}|${friend}`;
  const frontOf = (player) => [...(pages.get(player) ?? [])].filter(([, front]) => front).map(([c]) => c);
  const here = (player) => frontOf(player).length > 0 || (since.has(player) && now() - since.get(player) < AWAY);
  const stateOf = (player) => (manager().inBattle(player) ? 'battle' : here(player) ? 'hangar' : 'away');
  const alive = (player, friend) => { const y = yeses.get(key(player, friend)); return !!y && now() - y.at < YES && here(player); };
  const tell = (player, message) => { for (const c of pages.get(player)?.keys() ?? []) send(c.conn, message); };
  const dayAgo = () => new Date(wall() - CHALLENGE_HOURS * 3600e3);

  // --- what a friend looks like ---

  const ROWS = `SELECT f.player AS viewer, p.id, p.name, p.rp, p.counts, coalesce(p.seen, p.changed) AS seen, c.by, c.yes_by, c.yes_at
    FROM friends f JOIN players p ON p.id = f.friend
    LEFT JOIN challenges c ON c.a = least(f.player, f.friend) AND c.b = greatest(f.player, f.friend) AND c.yes_at > $1`;
  const ago = (at) => Math.max(0, Math.round((wall() - at) / 1000));
  function view(r) {
    const state = stateOf(r.id), rank = rankOf(r.rp, catalog().ranks);
    return {
      id: r.id, name: r.name, rank, figure: figureFor({ rank, counts: r.counts }, wall()), state, seen: state === 'away' ? ago(since.has(r.id) ? wall() : r.seen) : 0,
      challenge: r.yes_by === null ? null : { state: r.yes_by === r.viewer ? 'waiting' : 'ask', first: r.by !== r.viewer, now: alive(r.yes_by, r.yes_by === r.viewer ? r.id : r.viewer), ago: ago(r.yes_at) },
    };
  }
  const show = (rows) => { for (const r of rows) tell(r.viewer, { type: 'friend', friend: view(r) }); };
  /** Both of a pair hear how the other one stands. */
  const showPair = (a, b) => later('a push', async () => { if (pages.has(a) || pages.has(b)) show(await db.query(`${ROWS} WHERE (f.player = $2 AND f.friend = $3) OR (f.player = $3 AND f.friend = $2)`, [dayAgo(), a, b])); });
  /** All friends of `player` who are online hear how it stands, when that is new. */
  function showState(player) {
    const state = stateOf(player);
    if ((shown.get(player) ?? 'away') === state) return;
    if (state === 'away') shown.delete(player); else shown.set(player, state);
    later('a push', async () => { const online = [...pages.keys()].filter((p) => p !== player); if (online.length) show(await db.query(`${ROWS} WHERE f.friend = $2 AND f.player = ANY($3)`, [dayAgo(), player, online])); });
  }

  // --- who is there ---

  /** Ends the yeses of `player`, or only the one to `friend`. */
  function takeBack(player, friend = null) {
    for (const [k, y] of yeses) if (y.player === player && (friend === null || y.friend === friend)) { yeses.delete(k); showPair(y.player, y.friend); }
  }
  const noYes = (a, b) => { yeses.delete(key(a, b)); yeses.delete(key(b, a)); };
  /** After a change in the connections of `player`. */
  function count(player, was) {
    if (frontOf(player).length) since.delete(player); else if (was) since.set(player, now());
    showState(player);
  }
  function front(c, on) {
    if (!connected(c.conn)) return; // it went while its ask waited: nobody would take it out again
    const was = frontOf(c.id).length > 0;
    c.frontAs = c.id; // for close(): a later hello that failed takes the id away
    if (since.has(c.id) && !here(c.id)) gone(c.id); // away long enough, and no tick saw it yet
    if (!pages.has(c.id)) pages.set(c.id, new Map());
    if (on && !here(c.id)) saw(c.id); // also now: a server that goes down says no goodbye for anybody
    pages.get(c.id).set(c, on);
    count(c.id, was);
    if (on) manager().front?.(c.id, c.conn); // a rematch that closed while the page was away (#354)
    const m = on && missed.get(c.id);
    if (m) { missed.delete(c.id); if (now() - m.at < YES && !m.told.has(c)) send(c.conn, m.news); }
    if (on) for (const y of [...yeses.values()]) if (y.player === c.id && alive(y.friend, c.id)) track(meet(c.id, y.friend).catch((err) => log(`friends: ${errorText(err)}`, 'friends.failed', { err })));
  }
  function gone(player) {
    since.delete(player);
    takeBack(player);
    showState(player);
    saw(player);
  }
  const saw = (player) => { const at = new Date(wall()); later('last seen', () => db.query('UPDATE players SET seen = $2 WHERE id = $1', [player, at])); };

  // --- a yes ---

  /**
   * A battle for two whose yeses both live, and what brings it on their screens; null when one of them cannot play now. From the reading of the
   * players on nothing waits, so two yeses in the same moment make one battle.
   */
  async function meet(a, b) {
    const [me, scores] = await Promise.all([Promise.all([players.read(a), players.read(b)]), Promise.all([manager().scoresOf(a), manager().scoresOf(b)])]);
    if (!me[0] || !me[1] || !alive(a, b) || !alive(b, a)) return null;
    const seats = [[a, b], [b, a]].map(([player, friend], i) => {
      const open = frontOf(player), { c } = yeses.get(key(player, friend));
      return { player, me: me[i], scores: scores[i], conn: (open.includes(c) ? c : open.at(-1))?.conn ?? null };
    });
    const go = seats.every((s) => s.conn) ? manager().direct(...seats) : null;
    if (go) { takeBack(a, b); takeBack(b, a); track(Promise.resolve().then(go)); }
    return go;
  }

  /** The yes of `me` to `friend` in the database: {friend} or {error}; `open`: only when there is a challenge. */
  const keepYes = (me, friend, open = false) => db.transaction(async () => {
    const [f] = await db.query('SELECT p.id, p.name, p.rp FROM friends f JOIN players p ON p.id = f.friend WHERE f.player = $1 AND f.friend = $2', [me, friend]);
    if (!f) return { error: open ? 'over' : 'no-friend' };
    if (open && !(await db.query('SELECT 1 FROM challenges WHERE a = least($1::text, $2::text) AND b = greatest($1::text, $2::text) AND yes_at > $3', [me, friend, dayAgo()])).length) return { error: 'over' };
    await db.query(`INSERT INTO challenges (a, b, by, yes_by, yes_at) VALUES (least($1::text, $2::text), greatest($1::text, $2::text), $1, $1, $3)
      ON CONFLICT (a, b) DO UPDATE SET by = CASE WHEN challenges.yes_at > $4 THEN challenges.by ELSE excluded.by END, yes_by = excluded.yes_by, yes_at = excluded.yes_at`, [me, friend, new Date(wall()), dayAgo()]);
    return { friend: { id: f.id, name: f.name, rank: rankOf(f.rp, catalog().ranks) } };
  });
  /** The player of `c` said yes (`out`: keepYes's): a battle when the other one's yes lives, and how it stands. */
  async function sayYes(c, out) {
    if (out.error) return out;
    const me = c.id, friend = out.friend.id;
    if (!shut(c) && here(me) && !manager().inBattle(me)) yeses.set(key(me, friend), { player: me, friend, at: now(), c });
    let go = null;
    try { go = await meet(me, friend); } catch (err) { log(`friends: ${errorText(err)}`, 'friends.failed', { err }); } // the yes is kept: it stands as said, without a battle now
    const state = go || manager().together(me, friend) ? 'battle' : manager().inBattle(friend) ? 'busy' : here(friend) && !shut(c) ? 'asked' : 'told';
    return { ...out, state, after: () => showPair(me, friend) };
  }

  const asks = {
    'app.front'(c, { front: on }) { front(c, on); return {}; },

    async 'friends.get'(c) { // in line with the pushes: none that is newer comes before it
      const list = line.then(async () => (await db.query(`${ROWS} WHERE f.player = $2 ORDER BY p.name_key`, [dayAgo(), c.id])).map(view));
      const sent = list.catch(() => {}).then(() => new Promise((r) => { setImmediate(r); })); // the answer itself goes out a few turns later
      lists.add(sent);
      sent.then(() => lists.delete(sent));
      return { friends: await list };
    },

    async 'invite.link'(c) {
      await db.query('INSERT INTO invites (player, code, created) VALUES ($1, $2, $3) ON CONFLICT (player) DO NOTHING', [c.id, newCode(), new Date(wall())]);
      return { code: (await db.query('SELECT code FROM invites WHERE player = $1', [c.id]))[0].code };
    },
    async 'invite.renew'(c, _, { allowed }) {
      if (!allowed(c, 'invite')) return { error: 'rate' };
      const [{ code }] = await db.query('INSERT INTO invites (player, code, created) VALUES ($1, $2, $3) ON CONFLICT (player) DO UPDATE SET code = excluded.code, created = excluded.created RETURNING code', [c.id, newCode(), new Date(wall())]);
      return { code };
    },

    async 'invite.shared'(c, _, { allowed }) { if (!allowed(c, 'shared')) return { error: 'rate' }; tally.note(c.id, 'shared'); return {}; },

    async 'invite.open'(c, { code }, { allowed }) {
      if (!allowed(c, 'invite')) return { error: 'rate' };
      if (manager().inBattle(c.id)) return { error: 'in-battle' };
      const out = await db.transaction(async () => {
        const [from] = await db.query('SELECT player FROM invites i WHERE code = $1 AND NOT EXISTS (SELECT 1 FROM unfriended u WHERE u.player = i.player AND u.other = $2)', [code, c.id]);
        if (!from) return { error: 'no-invite' };
        const other = from.player;
        if (other === c.id) return { error: 'own' };
        if ((await players.read(c.id))?.setup !== 'done') return { error: 'setup' };
        if ((await db.query('SELECT 1 FROM friends WHERE player = $1 AND friend = $2', [c.id, other])).length) return { ...await keepYes(c.id, other), fresh: false };
        const [{ most }] = await db.query('SELECT coalesce(max(n), 0)::int AS most FROM (SELECT count(*) AS n FROM friends WHERE player IN ($1, $2) GROUP BY player) x', [c.id, other]);
        if (most >= MAX_FRIENDS) return { error: 'full' };
        await db.query('DELETE FROM unfriended WHERE player = $1 AND other = $2', [c.id, other]);
        await db.query('INSERT INTO friends (player, friend, since) VALUES ($1, $2, $3), ($2, $1, $3)', [c.id, other, new Date(wall())]);
        // #460: who came through a link, for the control room; players.js knows nothing of this column. New: made in the last day.
        await db.query('UPDATE players SET invited_by = $1 WHERE id = $2 AND invited_by IS NULL AND created > $3', [other, c.id, dayAgo()]);
        return { ...await keepYes(c.id, other), fresh: true };
      });
      if (out.fresh) tally.note(c.id, 'accepted');
      return sayYes(c, out);
    },

    async 'friend.remove'(c, { friend }, { allowed }) {
      if (!allowed(c, 'write')) return { error: 'rate' };
      if (manager().together(c.id, friend)) return { error: 'in-battle' };
      noYes(c.id, friend);
      const were = await db.transaction(async () => {
        const gone = await db.query('DELETE FROM friends WHERE (player = $1 AND friend = $2) OR (player = $2 AND friend = $1) RETURNING player', [c.id, friend]);
        if (!gone.length) return false;
        await db.query('DELETE FROM challenges WHERE a = least($1::text, $2::text) AND b = greatest($1::text, $2::text)', [c.id, friend]);
        await db.query('INSERT INTO unfriended (player, other) VALUES ($1, $2) ON CONFLICT DO NOTHING', [c.id, friend]);
        return true;
      });
      if (!were) return {}; // asked twice
      noYes(c.id, friend);
      later('a push', () => { tell(c.id, { type: 'friend', gone: friend }); tell(friend, { type: 'friend', gone: c.id }); });
      return {};
    },

    async 'challenge.send'(c, { friend }, { allowed }) {
      if (!allowed(c, 'challenge')) return { error: 'rate' };
      if (manager().inBattle(c.id)) return { error: 'in-battle' };
      if (shut(c)) return { error: shut(c) };
      const out = await keepYes(c.id, friend);
      if (!out.error) tally.note(c.id, 'challenge');
      return sayYes(c, out);
    },

    async 'challenge.answer'(c, { friend, yes }, { allowed }) {
      if (!allowed(c, 'challenge')) return { error: 'rate' };
      if (yes && shut(c)) return { error: shut(c) };
      if (yes) return manager().inBattle(c.id) ? { error: 'in-battle' } : sayYes(c, await keepYes(c.id, friend, true));
      if (manager().together(c.id, friend)) return { error: 'in-battle' };
      // Before the wait and after it: a Play now of the other one meanwhile finds no yes here, and its own goes with the challenge.
      noYes(c.id, friend);
      const me = await players.read(c.id); // first: when it fails, nothing has gone yet
      const [was] = await db.transaction(() => db.query('DELETE FROM challenges WHERE a = least($1::text, $2::text) AND b = greatest($1::text, $2::text) RETURNING yes_by, yes_at', [c.id, friend]));
      noYes(c.id, friend);
      if (!was || was.yes_at <= dayAgo()) return { error: 'over' };
      if (was.yes_by !== c.id) tell(friend, { type: 'friend.news', what: 'no', name: me.name });
      return { after: () => showPair(c.id, friend) };
    },
  };

  return {
    asks,
    here,
    /** Who sent the link with this code, for the page behind it (server/invite_page.js): {name, rank}, or null. */
    async inviteFrom(code) {
      const [p] = await db.query('SELECT p.name, p.rp FROM invites i JOIN players p ON p.id = i.player WHERE i.code = $1', [code]);
      return p ? { name: p.name, rank: rankOf(p.rp, catalog().ranks) } : null;
    },
    /** Whether one of `conns` (a Set) shows the app of `player` now. */
    front: (player, conns) => frontOf(player).some((c) => conns.has(c.conn)),
    /** A connection is gone. */
    close(c) {
      const player = c.frontAs, mine = pages.get(player);
      if (!mine?.has(c)) return;
      const was = frontOf(player).length > 0;
      mine.delete(c);
      if (!mine.size) pages.delete(player);
      count(player, was);
    },
    /** With the manager's tick. */
    tick() {
      for (const [player, at] of [...since]) if (now() - at >= AWAY) gone(player);
      for (const [player, m] of [...missed]) if (now() - m.at >= YES) missed.delete(player);
      for (const y of [...yeses.values()]) if (now() - y.at >= YES) takeBack(y.player, y.friend);
    },
    // From the manager: `player` went into a battle or out of one; a battle of two friends began; it did not begin (`leaver` or null left it).
    moved(player) { if (manager().inBattle(player)) takeBack(player); showState(player); },
    began([a, b]) { later('a challenge that is over', async () => { await db.query('DELETE FROM challenges WHERE a = least($1::text, $2::text) AND b = greatest($1::text, $2::text)', [a.player, b.player]); showPair(a.player, b.player); }); },
    fell(seats, leaver, battle) {
      seats.forEach((s, i) => {
        if (s.player === leaver) return;
        const news = { type: 'friend.news', what: 'fell', name: seats[1 - i].me.name, battle };
        tell(s.player, news);
        missed.set(s.player, { news, at: now(), told: new Set(pages.get(s.player)?.keys()) }); // also when it was told: that socket may be dead. The page takes one per battle
      });
      showPair(seats[0].player, seats[1].player);
    },
  };
}
