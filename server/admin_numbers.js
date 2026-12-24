// The numbers of the control room (/admin, #461), summed in the database. Read only, one query after the other: a page of the admin never
// holds more than one connection, so a result is stored at once all the same. A share is sent as {n, of}: the page decides whether that is
// enough to judge. Days and weeks (from Monday) are the owner's (Europe/Amsterdam). Played = a row in `plays`; gone = GONE days without.
// Nothing of `tokens`, and of `account` only whether there is one.
import { RANK_COUNT, rankOf } from '../src/journey/data/progress.js';
import { RANKS } from '../src/journey/data/ranks.js';
import { createChanges } from './admin_changes.js';
import { createTrace } from './admin_trace.js';
import { dayOf } from './tally.js';

export const GONE = 14, QUIET = 7; // days without a battle
export const REGULAR = 10; // battles of a player who comes often
export const PAGE = 10, MAX_PAGE = 100;
export const PERIODS = [1, 7, 30, 90, 365];
export const VS = ['person', 'stand-in', 'computer'];
const MODE = { person: 'online', 'stand-in': 'auto-bot', computer: 'computer' }; // `mode` in games.record
export const STOPS = [1, 2, 3, 5, 8, 10, 20, 50];

const ZONE = "'Europe/Amsterdam'";
const day = (at) => `(${at} AT TIME ZONE ${ZONE})::date`;
const from = (date) => `(${date}::date::timestamp AT TIME ZONE ${ZONE})`; // the moment a day begins
/** As from(), of a day or of a moment ('...T...Z'): the period before ends at the same time of day as now, or today's first hours look like a fall. */
const till = (x) => `(CASE WHEN length(${x}::text) > 10 THEN ${x}::text::timestamptz ELSE ${from(`${x}::text`)} END)`;
const week = (at) => `date_trunc('week', ${at} AT TIME ZONE ${ZONE})::date`;
const moment = (at) => `to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
// `reason` in games.record is the match's own word (src/sim/result.js, lobby.js): base, draw (both HQs), damage (the clock), left, abandoned. In `plays` it is the journey's: buildings, time, left
const HOW = `CASE WHEN g.record->>'reason' = 'damage' THEN 'time' WHEN g.record->>'reason' IN ('base', 'draw') THEN 'hq' ELSE 'left' END`;
const LENGTH = "(g.record->>'duration')::float8";
const median = (x) => `percentile_cont(0.5) WITHIN GROUP (ORDER BY ${x})`;
const PHONE = `CASE s.record->'device'->>'system' WHEN 'iOS' THEN 'iPhone' WHEN 'iPadOS' THEN 'iPad' WHEN 'Android' THEN 'Android' ELSE 'Computer' END`;

/** `dates`: 'YYYY-MM-DD' + n days. */
const plus = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** What a request asks for, from its search; anything unknown is the default. */
export function askOf(search) {
  const one = (key, values, other) => (values.includes(search.get(key)) ? search.get(key) : other);
  const whole = (key, min, max, other) => { const n = Number(search.get(key) || NaN); return Number.isInteger(n) && n >= min && n <= max ? n : other; };
  return {
    days: PERIODS.includes(Number(search.get('days'))) ? Number(search.get('days')) : 30,
    vs: one('vs', VS, null),
    level: /^[a-z0-9_]{1,40}$/.test(search.get('level') ?? '') ? search.get('level') : null,
    phone: one('phone', ['iPhone', 'iPad', 'Android', 'Computer'], null),
    rank: whole('rank', 1, RANK_COUNT, null),
    show: one('show', ['active', 'new', 'quiet', 'gone', 'look', 'invited'], null),
    sort: one('sort', ['last', 'name', 'rp', 'battles', 'won', 'length', 'joined'], 'last'),
    up: search.get('up') === '1',
    find: (search.get('find') ?? '').replaceAll('\0', '').trim().slice(0, 40),
    how: one('how', ['hq', 'time', 'left'], null),
    minute: whole('minute', 0, 60, null),
    hour: whole('hour', 0, 23, null),
    weekday: whole('weekday', 1, 7, null),
    player: /^[\w-]{1,64}$/.test(search.get('player') ?? '') ? search.get('player') : null,
    page: whole('page', 0, 1e6, 0),
    size: whole('size', 1, MAX_PAGE, PAGE),
  };
}

/** `catalog()` the progress that counts now (the points of the ranks). `now()` in ms. */
export function createNumbers(db, { catalog, now = Date.now, release = null }) {
  const q = (sql, params = []) => db.query(sql, params);
  const one = async (sql, params) => (await q(sql, params))[0];
  const points = () => catalog().ranks.map((r) => r.points);
  /** The first and last day of the period and of the one before it. */
  function period(days) {
    const today = dayOf(now());
    return { days, today, first: plus(today, 1 - days), before: plus(today, 1 - 2 * days), end: plus(today, 1), until: new Date(now() - days * 86400000).toISOString() };
  }
  /** Everything of `games` that is asked for, as g: {where, params}; the period from `a` to before `b`. */
  function games(ask, a, b) {
    const params = [a, b], where = [`g.ended >= ${from('$1')} AND g.ended < ${till('$2')}`];
    const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
    if (ask.vs) add("g.record->>'mode' = ?", MODE[ask.vs]);
    if (ask.level) add("g.record->>'level' = ?", ask.level);
    return { where, params, add, get sql() { return where.join(' AND '); } };
  }
  /** Players of one kind of phone: the phone of the last speed record of each. */
  const PHONES = `phones AS (SELECT DISTINCT ON (y.player) y.player, ${PHONE} AS phone, s.record->'device'->>'model' AS model
    FROM plays y JOIN speeds s ON s.battle = y.battle AND s.side = y.side ORDER BY y.player, s.at DESC)`;
  /** The players that are asked for, as `who`: everybody, or those with that phone. $n of `params`. */
  const people = (ask, n) => `${PHONES}, who AS (SELECT p.* FROM players p LEFT JOIN phones f ON f.player = p.id WHERE $${n}::text IS NULL OR f.phone = $${n})`;

  const since = async () => (await one('SELECT min(day)::text AS day FROM player_days')).day;

  /** Of the players that joined from `a` to before `b`: who played again on a later day within 7 days. Whose 7 days are not over do not count. */
  const back = (ask, a, b) => one(`WITH ${people(ask, 3)}
    SELECT count(*)::int AS of, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM plays y WHERE y.player = w.id AND ${day('y.at')} > ${day('w.created')} AND ${day('y.at')} <= ${day('w.created')} + 7))::int AS n
    FROM who w WHERE w.created >= ${from('$1')} AND w.created < ${from('$2')}`, [a, b, ask.phone]);

  const lengths = async (ask, a, b) => {
    const g = games(ask, a, b);
    return q(`SELECT least(floor(${LENGTH} / 60), 60)::int AS minute, ${HOW} AS how, count(*)::int AS n FROM games g WHERE ${g.sql} AND ${LENGTH} IS NOT NULL GROUP BY 1, 2 ORDER BY 1, 2`, g.params);
  };
  const sums = async (ask, a, b) => {
    const g = games(ask, a, b);
    return one(`SELECT count(*)::int AS n, ${median(LENGTH)} AS length, count(*) FILTER (WHERE ${HOW} = 'hq')::int AS hq, count(*) FILTER (WHERE ${HOW} = 'time')::int AS time,
      count(*) FILTER (WHERE ${HOW} = 'left')::int AS left, (SELECT ${median('(x->>\'extensionAt\')::float8')} FROM games g, jsonb_array_elements(g.record->'sides') x WHERE ${g.sql} AND x->>'player' = 'human') AS extension
      FROM games g WHERE ${g.sql}`, g.params);
  };
  const perDay = async (ask, a, b) => {
    const g = games(ask, a, b);
    return q(`SELECT ${day('g.ended')}::text AS day, count(*)::int AS n, ${median(LENGTH)} AS length, percentile_cont(0.25) WITHIN GROUP (ORDER BY ${LENGTH}) AS low, percentile_cont(0.75) WITHIN GROUP (ORDER BY ${LENGTH}) AS high,
      count(*) FILTER (WHERE ${HOW} = 'hq')::int AS hq, count(*) FILTER (WHERE ${HOW} = 'left')::int AS left FROM games g WHERE ${g.sql} GROUP BY 1 ORDER BY 1`, g.params);
  };
  const slow = (a, b) => one(`SELECT coalesce(sum(s.under30), 0)::int AS n, coalesce(round(sum((s.record->'speed'->>'secs')::numeric)), 0)::int AS of FROM speeds s
    WHERE s.under30 IS NOT NULL AND s.record->'speed'->>'secs' IS NOT NULL AND s.at >= ${from('$1')} AND s.at < ${till('$2')}`, [a, b]);

  /** What was published and the first battle of each release, the newest first. */
  const changes = async (limit = 20) => q(`SELECT * FROM (
      SELECT kind, ${moment('at')} AS at, id::text AS id, note, (SELECT count(*) FROM jsonb_object_keys(diff))::int AS parts FROM published
      UNION ALL SELECT 'release', ${moment('at')}, id, NULL, NULL FROM releases) c ORDER BY at DESC LIMIT $1`, [limit]);

  const numbers = {
    ...createTrace({ q, one, period, from, now }),
    ...createChanges({ q, one, now, release }),

    async overview(ask) {
      const p = period(ask.days);
      const active = async (a, b) => one(`SELECT count(DISTINCT y.player)::int AS n FROM plays y WHERE y.at >= ${from('$1')} AND y.at < ${till('$2')}`, [a, b]);
      const joined = async (a, b) => one(`SELECT count(*)::int AS n FROM players WHERE created >= ${from('$1')} AND created < ${till('$2')}`, [a, b]);
      const part = async (a, b, last = b) => ({ // `last`: the first day after it
       
        active: (await active(a, b)).n, joined: (await joined(a, b)).n, back: await back({ phone: null }, plus(a, -8), plus(last, -8)), battles: await sums(ask, a, b), slow: await slow(a, b),
      });
      return {
        period: p, since: await since(), release, now: await part(p.first, p.end), before: await part(p.before, p.until, p.first),
        days: await q(`SELECT ${day('y.at')}::text AS day, count(DISTINCT y.player)::int AS all, count(DISTINCT y.player) FILTER (WHERE ${day('y.at')} = ${day('p.created')})::int AS fresh
          FROM plays y JOIN players p ON p.id = y.player WHERE y.at >= ${from('$1')} GROUP BY 1 ORDER BY 1`, [p.first]),
        perDay: await perDay(ask, p.first, p.end),
        slowDays: await q(`SELECT ${day('s.at')}::text AS day, sum(s.under30)::int AS n, round(sum((s.record->'speed'->>'secs')::numeric))::int AS of FROM speeds s
          WHERE s.under30 IS NOT NULL AND s.record->'speed'->>'secs' IS NOT NULL AND s.at >= ${from('$1')} GROUP BY 1 ORDER BY 1`, [p.first]),
        lengths: await lengths(ask, p.first, p.end), changes: await changes(),
      };
    },

    async 'players/growth'(ask) {
      const p = period(ask.days), marks = points();
      const steps = await one(`WITH ${people(ask, 2)}, n AS (SELECT w.id, w.setup, w.created, (SELECT count(*) FROM plays y WHERE y.player = w.id) AS battles,
          EXISTS (SELECT 1 FROM plays y WHERE y.player = w.id AND ${day('y.at')} > ${day('w.created')}) AS later FROM who w WHERE w.created >= ${from('$1')})
        SELECT count(*)::int AS named, count(*) FILTER (WHERE setup = 'done')::int AS looked, count(*) FILTER (WHERE battles > 0)::int AS played, count(*) FILTER (WHERE battles > 1)::int AS second,
          count(*) FILTER (WHERE battles > 1 AND later)::int AS later FROM n`, [p.first, ask.phone]);
      const much = (a, b) => q(`WITH ${people(ask, 3)} SELECT count(*)::int AS battles FROM plays y JOIN who w ON w.id = y.player WHERE y.at >= ${from('$1')} AND y.at < ${till('$2')} GROUP BY y.player ORDER BY 1 DESC`, [a, b, ask.phone]);
      const plays = (await much(p.first, p.end)).map((r) => r.battles), earlier = (await much(p.before, p.until)).map((r) => r.battles);
      const all = plays.reduce((a, b) => a + b, 0);
      let half = 0;
      for (let sum = 0; sum * 2 < all; half++) sum += plays[half];
      return {
        period: p, since: await since(), steps,
        total: (await one(`WITH ${people(ask, 1)} SELECT count(*)::int AS n FROM who`, [ask.phone])).n, joined: steps.named,
        back: await back(ask, plus(p.first, -8), plus(p.end, -8)), backBefore: await back(ask, plus(p.before, -8), plus(p.first, -8)), // the last day whose 7 days are over: 8 days ago
        // each week's new players, and how many of them played in the weeks after it (0: the week itself)
        weeks: await q(`WITH ${people(ask, 2)}, c AS (SELECT id, ${week('created')} AS joined FROM who WHERE created >= ${from("(date_trunc('week', $1::date)::date - 28)")}),
            w AS (SELECT c.joined, (${week('y.at')} - c.joined) / 7 AS k, count(DISTINCT c.id)::int AS n FROM c JOIN plays y ON y.player = c.id GROUP BY 1, 2)
          SELECT m.week::text AS week, (SELECT count(*)::int FROM c WHERE c.joined = m.week) AS players, coalesce((SELECT json_object_agg(w.k, w.n) FROM w WHERE w.joined = m.week), '{}') AS back
          FROM (SELECT date_trunc('week', $1::date)::date - 7 * k AS week FROM generate_series(0, 4) k) m WHERE m.week >= (SELECT min(joined) FROM c) ORDER BY 1`, [p.today, ask.phone]),
        ladder: await q(`WITH ${people(ask, 3)} SELECT greatest(width_bucket(w.rp, $1::int[]), 1) AS rank, count(*)::int AS n FROM who w
          WHERE EXISTS (SELECT 1 FROM plays y WHERE y.player = w.id AND y.at >= ${from('$2')}) GROUP BY 1 ORDER BY 1`, [marks, p.first, ask.phone]),
        sergeant: await one(`WITH ${people(ask, 2)}, r AS (SELECT w.id, extract(epoch FROM min(y.at) - w.created) / 86400 AS days FROM who w JOIN plays y ON y.player = w.id AND y.rp >= $1 GROUP BY w.id, w.created)
          SELECT count(*)::int AS n, ${median('days')} AS days FROM r`, [marks[RANKS.findIndex((r) => r.stop === 'sergeant')], ask.phone]),
        much: { plays: histogram(plays, [1, 2, 4, 7, 12, 20, 30]), players: plays.length, battles: all, half, before: { players: earlier.length, battles: earlier.reduce((a, b) => a + b, 0) } },
      };
    },

    async 'players/new'(ask) {
      const p = period(ask.days);
      const FIRST = `first AS (SELECT DISTINCT ON (y.player) y.player, y.outcome, y.reason FROM plays y ORDER BY y.player, y.at)`;
      const fresh = `${people(ask, 2)}, ${FIRST}, n AS (SELECT w.id, w.name, w.created, w.invited_by, w.battles, CASE WHEN f.outcome = 'loss' AND f.reason = 'left' THEN 'left' ELSE f.outcome END AS first,
        EXISTS (SELECT 1 FROM plays y WHERE y.player = w.id AND ${day('y.at')} > ${day('w.created')}) AS later FROM who w LEFT JOIN first f ON f.player = w.id WHERE w.created >= ${from('$1')})`;
      return {
        period: p, since: await since(),
        days: await q(`WITH ${people(ask, 2)} SELECT ${day('created')}::text AS day, count(*)::int AS n FROM who WHERE created >= ${from('$1')} GROUP BY 1 ORDER BY 1`, [plus(p.first, p.days === 1 ? -1 : 0), ask.phone]),
        all: await one(`WITH ${fresh} SELECT count(*)::int AS of, count(first)::int AS played, count(*) FILTER (WHERE ${day('created')} < $3::date)::int AS known, count(*) FILTER (WHERE later)::int AS later FROM n`, [p.first, ask.phone, p.today]),
        // who joined today cannot have come back another day
        first: await q(`WITH ${fresh} SELECT first, count(*)::int AS of, count(*) FILTER (WHERE later)::int AS n FROM n WHERE first IS NOT NULL AND ${day('created')} < $3::date GROUP BY 1`, [p.first, ask.phone, p.today]),
        invited: await q(`WITH ${fresh} SELECT invited_by IS NOT NULL AS invited, count(*)::int AS players, count(*) FILTER (WHERE ${day('created')} < $3::date)::int AS of, count(*) FILTER (WHERE later)::int AS n FROM n GROUP BY 1`, [p.first, ask.phone, p.today]),
        newest: await q(`WITH ${fresh} SELECT n.id, n.name, ${moment('n.created')} AS joined, f.phone, n.first, n.battles, (SELECT i.name FROM players i WHERE i.id = n.invited_by) AS inviter
          FROM n LEFT JOIN phones f ON f.player = n.id ORDER BY n.created DESC LIMIT 6`, [p.first, ask.phone]),
      };
    },

    async 'players/leaving'(ask) {
      const p = period(ask.days), marks = points();
      const LAST = `last AS (SELECT w.id, w.name, w.rp, w.battles, w.created, max(y.at) AS at, count(DISTINCT ${day('y.at')})::int AS days, $1::date - max(${day('y.at')}) AS quiet FROM who w LEFT JOIN plays y ON y.player = w.id GROUP BY w.id, w.name, w.rp, w.battles, w.created)`;
      const base = `WITH ${people(ask, 2)}, ${LAST}`, params = [p.today, ask.phone];
      return {
        period: p, since: await since(), gone: GONE, quiet: QUIET,
        // of the players of a week: how many never played again. Known once GONE days have passed since its Sunday
        weeks: await q(`${base} SELECT ${week('y.at')}::text AS week, count(DISTINCT y.player)::int AS of, count(DISTINCT y.player) FILTER (WHERE ${week('l.at')} = ${week('y.at')})::int AS n,
            ${week('y.at')} + 6 + ${GONE} <= $1::date AS known FROM plays y JOIN last l ON l.id = y.player WHERE y.at >= ${from("(date_trunc('week', $1::date)::date - 84)")} GROUP BY ${week('y.at')} ORDER BY 1`, params),
        now: await one(`${base} SELECT count(*)::int AS all, count(*) FILTER (WHERE quiet < ${QUIET})::int AS week, count(*) FILTER (WHERE quiet >= ${QUIET} AND quiet < ${GONE})::int AS quiet,
            count(*) FILTER (WHERE quiet >= ${GONE})::int AS gone, count(*) FILTER (WHERE quiet IS NULL)::int AS never FROM last`, params),
        returned: (await one(`WITH ${people(ask, 2)}, d AS (SELECT y.player, y.at, ${day('y.at')} - lag(${day('y.at')}) OVER (PARTITION BY y.player ORDER BY y.at) AS gap FROM plays y JOIN who w ON w.id = y.player)
          SELECT count(DISTINCT player)::int AS n FROM d WHERE gap >= ${GONE} AND at >= ${from('$1')}`, [p.first, ask.phone])).n,
        // who reached so many battles, of those who did or are gone: the others may still get there
        stops: await q(`${base} SELECT s.n AS battles, count(*) FILTER (WHERE l.battles >= s.n)::int AS n, count(*) FILTER (WHERE l.battles >= s.n OR l.quiet >= ${GONE})::int AS of
          FROM last l CROSS JOIN unnest($3::int[]) AS s (n) WHERE l.battles > 0 AND l.at IS NOT NULL GROUP BY 1 ORDER BY 1`, [...params, STOPS]),
        // the last day of the players who are gone, against every other day a player played
        before: await q(`${base}, y AS (SELECT y.*, y.outcome = 'loss' AND lag(y.outcome) OVER o = 'loss' AND lag(y.outcome, 2) OVER o = 'loss' AS third FROM plays y JOIN who w ON w.id = y.player WINDOW o AS (PARTITION BY y.player ORDER BY y.at)),
            d AS (SELECT y.player, ${day('y.at')} AS day, bool_or(y.outcome = 'loss' AND y.reason = 'left') AS left, bool_or(coalesce(y.third, false)) AS lost, count(y.waited) > 0 AS waits, coalesce(bool_or(y.waited > 30), false) AS waited,
              sum(s.under30) AS under30, sum((s.record->'speed'->>'secs')::float8) FILTER (WHERE s.under30 IS NOT NULL) AS secs
              FROM y LEFT JOIN speeds s ON s.battle = y.battle AND s.side = y.side GROUP BY 1, 2)
          SELECT coalesce(l.quiet >= ${GONE} AND d.day = ${day('l.at')}, false) AS last, count(*)::int AS of, count(*) FILTER (WHERE d.left)::int AS left, count(*) FILTER (WHERE d.lost)::int AS lost,
            count(*) FILTER (WHERE d.waits)::int AS waits, count(*) FILTER (WHERE d.waited)::int AS waited, coalesce(sum(d.under30), 0)::int AS slow, coalesce(round(sum(d.secs)::numeric), 0)::int AS secs
          FROM d JOIN last l ON l.id = d.player GROUP BY 1`, params),
        regulars: await q(`${base} SELECT id, name, greatest(width_bucket(rp, $3::int[]), 1) AS rank, battles, days, ${day('at')} - ${day('created')} + 1 AS span, quiet, count(*) OVER ()::int AS total FROM last
          WHERE battles >= ${REGULAR} AND quiet >= ${QUIET} AND quiet < ${GONE} ORDER BY battles DESC LIMIT 3`, [...params, marks]),
        ranks: await q(`${base} SELECT greatest(width_bucket(rp, $3::int[]), 1) AS rank, count(*)::int AS n FROM last WHERE quiet >= ${GONE} GROUP BY 1 ORDER BY 1`, [...params, marks]),
      };
    },

    async 'players/friends'(ask) {
      const p = period(ask.days), marks = points();
      const base = `WITH ${people(ask, 1)}, f AS (SELECT w.id, w.name, w.rp, w.created, w.battles, w.account IS NOT NULL AS signed, (SELECT count(*) FROM friends x WHERE x.player = w.id)::int AS friends,
        $2::date - (SELECT max(${day('y.at')}) FROM plays y WHERE y.player = w.id) AS quiet,
        EXISTS (SELECT 1 FROM plays y WHERE y.player = w.id AND ${day('y.at')} BETWEEN ${day('w.created')} + 7 AND ${day('w.created')} + 13) AS second FROM who w)`;
      const params = [ask.phone, p.today];
      // week 2 is known of who joined 14 days ago or more
      const group = (what) => q(`${base} SELECT ${what} AS yes, count(*)::int AS players, sum(battles)::int AS battles, count(*) FILTER (WHERE quiet >= ${GONE})::int AS gone, count(quiet) FILTER (WHERE ${day('created')} <= $2::date - ${GONE})::int AS played,
        count(*) FILTER (WHERE ${day('created')} <= $2::date - 14)::int AS of, count(*) FILTER (WHERE second AND ${day('created')} <= $2::date - 14)::int AS second FROM f GROUP BY 1`, params);
      const counted = (await q(`WITH ${people(ask, 2)} SELECT d.what, sum(d.n)::int AS n, count(DISTINCT d.player)::int AS players FROM player_days d JOIN who w ON w.id = d.player WHERE d.day >= $1 GROUP BY 1`, [p.first, ask.phone]));
      const of = (what) => { const r = counted.find((c) => c.what === what); return { n: r?.n ?? 0, players: r?.players ?? 0 }; };
      return {
        period: p, since: await since(), signed: await group('signed'), friends: await group('friends > 0'),
        many: await q(`${base} SELECT friends AS k, count(*)::int AS n FROM f GROUP BY 1 ORDER BY 1`, params),
        // friendships of who is still here, from their first day: the average of the period before
        manyBefore: await one(`WITH ${people(ask, 1)} SELECT count(*)::int AS players, (SELECT count(*)::int FROM friends x JOIN who w ON w.id = x.player WHERE x.since < ${from('$2')}) AS friends FROM who WHERE created < ${from('$2')}`, [ask.phone, p.first]),
        shared: of('shared'), opened: (await one("SELECT coalesce(sum(n), 0)::int AS n FROM day_counts WHERE what = 'link.opened' AND day >= $1", [p.first])).n, accepted: of('accepted'), challenges: of('challenge'),
        fresh: (await one(`WITH ${people(ask, 2)} SELECT count(*)::int AS n FROM who WHERE invited_by IS NOT NULL AND created >= ${from('$1')}`, [p.first, ask.phone])).n,
        together: (await one(`WITH ${people(ask, 2)} SELECT count(DISTINCT d.player)::int AS n FROM player_days d JOIN who w ON w.id = d.player JOIN plays y ON y.player = d.player AND y.direct AND ${day('y.at')} >= d.day WHERE d.what = 'accepted' AND d.day >= $1`, [p.first, ask.phone])).n,
        ...(await one(`WITH ${people(ask, 2)} SELECT count(DISTINCT y.battle)::int AS battles, count(DISTINCT y.battle) FILTER (WHERE y.direct)::int AS direct FROM plays y JOIN who w ON w.id = y.player WHERE y.at >= ${from('$1')}`, [p.first, ask.phone])),
        inviters: await q(`${base}, s AS (SELECT player, sum(n)::int AS shared FROM player_days WHERE what = 'shared' AND day >= $3 GROUP BY 1)
          SELECT f.id, f.name, greatest(width_bucket(f.rp, $4::int[]), 1) AS rank, coalesce(s.shared, 0) AS shared, f.friends, i.n AS fresh, count(*) OVER ()::int AS total FROM f LEFT JOIN s ON s.player = f.id
          CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM players x WHERE x.invited_by = f.id AND x.created >= ${from('$3')}) i WHERE s.shared > 0 OR i.n > 0 ORDER BY 4 DESC, i.n DESC, f.name LIMIT 3`, [...params, p.first, marks]),
      };
    },

    /** How many players there are of each rank, also who never came back: who a new rank for a unit reaches (the Progress page). */
    async 'players/ranks'() {
      return { ranks: await q('SELECT greatest(width_bucket(rp, $1::int[]), 1) AS rank, count(*)::int AS n FROM players GROUP BY 1 ORDER BY 1', [points()]) };
    },

    async 'players/looks'(ask) {
      const p = period(30);
      const base = `w AS (SELECT p.id, p.sticker, p.camo FROM players p WHERE ($1::int IS NULL OR greatest(width_bucket(p.rp, $2::int[]), 1) = $1)
        AND (NOT $3 OR EXISTS (SELECT 1 FROM plays y WHERE y.player = p.id AND y.at >= ${from('$4')})))`;
      const params = [ask.rank, points(), ask.show === 'active', p.first];
      return {
        players: (await one(`WITH ${base} SELECT count(*)::int AS n FROM w`, params)).n,
        looks: await q(`WITH ${base}, worn AS (SELECT 'camo' AS what, camo AS id, count(*)::int AS n FROM w GROUP BY 2 UNION ALL SELECT 'sticker', sticker, count(*)::int FROM w GROUP BY 2),
            have AS (SELECT o.what, o.id, count(*)::int AS n FROM owned o JOIN w ON w.id = o.player WHERE o.what <> 'unit' GROUP BY 1, 2)
          SELECT what, id, coalesce(worn.n, 0) AS n, greatest(coalesce(have.n, 0), coalesce(worn.n, 0)) AS of FROM have FULL JOIN worn USING (what, id) ORDER BY 3 DESC, 4 DESC, 2`, params),
      };
    },

    async 'players/all'(ask) {
      const p = period(ask.days), marks = points(), usual = await one(`SELECT ${median('seconds')} AS s FROM plays`);
      const where = ['true'], params = [p.today, marks, usual.s ?? 0];
      const add = (sql, value) => { params.push(value); where.push(sql.replaceAll('?', `$${params.length}`)); };
      if (ask.find) add('strpos(lower(name), lower(?)) > 0', ask.find);
      if (ask.phone) add('phone = ?', ask.phone);
      if (ask.rank) add('rank = ?', ask.rank);
      if (ask.show === 'active') add('quiet < ?', ask.days);
      if (ask.show === 'new') add('$1::date - joined_day < ?', ask.days);
      if (ask.show === 'quiet') where.push(`quiet >= ${QUIET} AND quiet < ${GONE}`);
      if (ask.show === 'gone') where.push(`quiet >= ${GONE}`);
      if (ask.show === 'invited') where.push('invited');
      if (ask.show === 'look') where.push('look IS NOT NULL');
      const order = { last: 'last', name: 'lower(name)', rp: 'rp', battles: 'battles', won: 'won::float8 / nullif(kept, 0)', length: 'length', joined: 'created' }[ask.sort];
      const rows = await q(`WITH ${PHONES}, y AS (SELECT player, max(at) AS last, count(*)::int AS kept, count(*) FILTER (WHERE outcome = 'win')::int AS won, ${median('seconds')} AS length, count(*) FILTER (WHERE outcome = 'loss' AND reason = 'left')::int AS walked FROM plays GROUP BY 1),
          a AS (SELECT p.id, p.name, p.rp, p.battles, coalesce(y.won, 0) AS won, p.created, ${day('p.created')} AS joined_day, p.invited_by IS NOT NULL AS invited, greatest(width_bucket(p.rp, $2::int[]), 1) AS rank, y.last, y.length, y.walked, coalesce(y.kept, 0) AS kept,
            f.phone, $1::date - ${day('y.last')} AS quiet FROM players p LEFT JOIN y ON y.player = p.id LEFT JOIN phones f ON f.player = p.id),
          b AS (SELECT a.*, CASE WHEN kept >= 20 AND won >= 0.65 * kept AND length < 0.75 * $3 THEN 'fast' WHEN walked >= 3 AND walked * 2 >= kept THEN 'left'
            WHEN battles >= ${REGULAR} AND quiet >= ${QUIET} AND quiet < ${GONE} THEN 'quiet' END AS look FROM a)
        SELECT id, name, rank, rp, battles, won, length, walked, kept, phone, quiet, look, ${moment('last')} AS last, ${moment('created')} AS joined, count(*) OVER ()::int AS total FROM b
        WHERE ${where.join(' AND ')} ORDER BY ${order} ${ask.up ? 'ASC' : 'DESC'} NULLS LAST, id LIMIT ${ask.size} OFFSET ${ask.page * ask.size}`, params);
      if (!rows.length && ask.page) return numbers['players/all']({ ...ask, page: 0 }); // past the end: the first page
      const all = (await one('SELECT count(*)::int AS n FROM players')).n;
      return { all, total: rows[0]?.total ?? 0, page: ask.page, size: ask.size, rows: rows.map(({ total, ...r }) => r) };
    },

    /** Everything about one player, null for nobody. */
    async 'players/one'(ask) {
      const p = await one(`SELECT id, name, greatest(width_bucket(rp, $2::int[]), 1) AS rank, rp, parts, battles, destroyed, coalesce((counts->>'hits')::bigint, 0)::float8 AS hits, coalesce((counts->>'hitsTaken')::bigint, 0)::float8 AS "hitsTaken",
        coalesce((counts->>'built')::bigint, 0)::float8 AS built, sticker, camo, ${moment('CASE WHEN paused_until > now() THEN paused_until END')} AS paused, account IS NOT NULL AS signed, ${moment('created')} AS joined, $3::date - ${day('created')} + 1 AS span,
        (SELECT i.name FROM players i WHERE i.id = p.invited_by) AS inviter, (SELECT count(*)::int FROM friends f WHERE f.player = p.id) AS friends FROM players p WHERE id = $1`, [ask.player, points(), dayOf(now())]);
      if (!p) return null;
      const numbersOf = (who) => one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE outcome = 'win')::int AS won, count(*) FILTER (WHERE outcome = 'loss' AND reason = 'left')::int AS walked, ${median('seconds')} AS length, ${moment('max(at)')} AS last
        FROM plays WHERE ${who}`, [ask.player]);
      return {
        player: p, own: await numbersOf('player = $1'), usual: await numbersOf('player <> $1'),
        speed: await one(`SELECT count(*)::int AS n, sum(s.fps * (s.record->'speed'->>'secs')::float8) / nullif(sum((s.record->'speed'->>'secs')::float8), 0) AS fps, (array_agg(s.record->'device'->>'model' ORDER BY s.at DESC))[1] AS model,
          (array_agg(${PHONE} ORDER BY s.at DESC))[1] AS phone FROM plays y JOIN speeds s ON s.battle = y.battle AND s.side = y.side WHERE y.player = $1`, [ask.player]),
        ranks: points(),
        line: await q(`SELECT DISTINCT ON (${day('at')}) ${day('at')}::text AS day, rp FROM plays WHERE player = $1 AND rp IS NOT NULL ORDER BY ${day('at')}, at DESC`, [ask.player]),
        units: await q(`WITH g AS (SELECT g.record->'sides'->y.side->'bought' AS bought FROM plays y JOIN games g ON g.battle = y.battle WHERE y.player = $1 AND y.side IS NOT NULL ORDER BY y.at DESC LIMIT 50)
          SELECT k AS id, count(*)::int AS n, (SELECT count(*)::int FROM g) AS of FROM g, jsonb_object_keys(g.bought) k WHERE (g.bought->>k)::int > 0 GROUP BY k ORDER BY 2 DESC, 1`, [ask.player]),
        last: await q(`SELECT y.battle, ${moment('y.at')} AS at, y.outcome, y.reason, y.seconds, y.points, y.vs, (SELECT o.name FROM plays z JOIN players o ON o.id = z.player WHERE z.battle = y.battle AND z.player <> y.player LIMIT 1) AS foe
          FROM plays y WHERE y.player = $1 ORDER BY y.at DESC LIMIT 5`, [ask.player]),
      };
    },

    async 'battles/charts'(ask) {
      const p = period(ask.days), g = games(ask, p.first, p.end), any = games({ ...ask, vs: null }, p.first, p.end);
      const found = `SELECT count(waited)::int AS n, ${median('waited')} AS s FROM plays WHERE vs = 'person' AND NOT direct AND waited IS NOT NULL AND at >= ${from('$1')}`;
      return {
        period: p, since: await since(), now: await sums(ask, p.first, p.end), before: await sums(ask, p.before, p.until), last3: await sums(ask, plus(p.today, -2), p.end),
        lengths: await lengths(ask, p.first, p.end), days: await perDay(ask, p.first, p.end), changes: await changes(),
        levels: await q(`SELECT g.record->>'level' AS level, count(*)::int AS n, count(*) FILTER (WHERE g.record->>'winner' = '0')::int AS one, count(*) FILTER (WHERE g.record->>'winner' = '1')::int AS two FROM games g WHERE ${g.sql} GROUP BY 1 ORDER BY 2 DESC`, g.params),
        vs: await q(`SELECT CASE g.record->>'mode' WHEN 'online' THEN 'person' WHEN 'auto-bot' THEN 'stand-in' ELSE 'computer' END AS vs, count(*)::int AS n FROM games g WHERE ${any.sql} GROUP BY 1`, any.params),
        waited: await one(found, [p.first]),
        hours: await q(`SELECT extract(isodow FROM g.ended AT TIME ZONE ${ZONE})::int AS weekday, extract(hour FROM g.ended AT TIME ZONE ${ZONE})::int AS hour, count(*)::int AS n FROM games g WHERE ${g.sql} GROUP BY 1, 2`, g.params),
      };
    },

    async 'battles/list'(ask) {
      const p = period(ask.days), g = games(ask, p.first, p.end);
      if (ask.how) g.add(`${HOW} = ?`, ask.how);
      if (ask.minute !== null) g.add(`least(floor(${LENGTH} / 60), 60) = ?`, ask.minute);
      if (ask.weekday) g.add(`extract(isodow FROM g.ended AT TIME ZONE ${ZONE}) = ?`, ask.weekday);
      if (ask.hour !== null) g.add(`extract(hour FROM g.ended AT TIME ZONE ${ZONE}) = ?`, ask.hour);
      if (ask.player) g.add('EXISTS (SELECT 1 FROM plays y WHERE y.battle = g.battle AND y.player = ?)', ask.player);
      const rows = await q(`SELECT g.id, ${moment('g.ended')} AS at, g.record->>'level' AS level, g.record->>'mode' AS mode, (g.record->>'winner')::int AS winner, ${HOW} AS how, ${LENGTH} AS seconds, ${NAMES} AS names, count(*) OVER ()::int AS total
        FROM games g WHERE ${g.sql} ORDER BY g.ended DESC, g.id DESC LIMIT ${ask.size} OFFSET ${ask.page * ask.size}`, g.params);
      if (!rows.length && ask.page) return numbers['battles/list']({ ...ask, page: 0 });
      return { total: rows[0]?.total ?? 0, page: ask.page, size: ask.size, rows: rows.map(({ total, ...r }) => r) };
    },

    /** One battle by its number in `games` (?page=) or its code (?player= is not it): `ask.game`. */
    async 'battles/one'(ask) {
      const g = await one(`SELECT g.id, g.battle, ${moment('g.ended')} AS at, g.release, g.rules, g.record, ${HOW} AS how, ${NAMES} AS names FROM games g WHERE ${ask.battle ? 'g.battle = $1' : 'g.id = $1'}`, [ask.battle ?? ask.game]);
      if (!g) return null;
      for (const p of Object.values(g.names)) p.rank = rankOf(p.rp, catalog().ranks);
      return { ...g, speeds: g.battle ? await q("SELECT side, fps, under30, record->'slow' AS slow, record->'device'->>'model' AS model FROM speeds WHERE battle = $1 ORDER BY side", [g.battle]) : [] };
    },
  };
  return numbers;
}

/** The players of battle g by side: {"0": {id, name, rp}}; a side without one is the computer, or a battle from before #460. */
const NAMES = `(SELECT coalesce(json_object_agg(y.side, json_build_object('id', o.id, 'name', o.name, 'rp', o.rp)), '{}') FROM plays y JOIN players o ON o.id = y.player WHERE y.battle = g.battle AND y.side IS NOT NULL)`;

/** How many of `values` are at most each of `tops` and above the one before; the last: above all. */
export function histogram(values, tops) {
  const out = Array(tops.length + 1).fill(0);
  for (const v of values) { const i = tops.findIndex((t) => v <= t); out[i < 0 ? tops.length : i]++; }
  return tops.map((to, i) => ({ to, n: out[i] })).concat({ to: null, n: out[tops.length] });
}
