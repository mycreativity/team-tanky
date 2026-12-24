// What was changed and what it did (#465): the pages Alerts, Releases and Change log. Read only, like admin_numbers.js. A change is a release of
// the code (`releases`), a version of the values (`published`) or something the owner did in the control room (`actions`).
import { DAYS, RULES, rulesOf, settingOf } from './alerts.js';
import { KEEP_DAYS } from './log_book.js';
import { slimGame } from './game_log.js';
import { notesOf } from './release_notes.js';

export const AROUND = 3; // days before and after a change that are compared
export const REPORT = 50; // battles before a version of the rules is judged
const LISTED = 12, LINES = 30, MOST = 5000, MIN = 20;
const KINDS = { code: ['release'], values: ['rules', 'progress'] };
const TABS = { rules: ['rules'], progress: ['progress'], releases: ['release'], controls: ['alerts', 'control'], players: ['player'] };

const iso = (at) => (at ? new Date(at).toISOString() : null);
const HQ = "g.record->>'reason' IN ('base', 'draw')", LEFT = "g.record->>'reason' IN ('left', 'abandoned')";
/** Battles, how they ended, the frames and the errors of `a` to before `b` (SQL of moments). */
const sums = (a, b) => `(SELECT json_build_object('n', count(*), 'hq', count(*) FILTER (WHERE ${HQ}), 'left', count(*) FILTER (WHERE ${LEFT}), 'length', percentile_cont(0.5) WITHIN GROUP (ORDER BY (g.record->>'duration')::float8)) FROM games g WHERE g.ended >= ${a} AND g.ended < ${b})`;
const frames = (a, b) => `(SELECT json_build_object('n', count(s.fps), 'fps', avg(s.fps)) FROM speeds s WHERE s.at >= ${a} AND s.at < ${b})`;
/** Every release and published version. */
const CHANGES = "SELECT 'release' AS kind, id, at, NULL AS note, NULL::int AS parts FROM releases UNION ALL SELECT kind, id::text, at, note, (SELECT count(*) FROM jsonb_object_keys(diff))::int FROM published";

/** Whether two shares {n, of} differ by more than chance (two deviations): 1 more, -1 less, 0 not. */
export function moved(a, b) {
  if (a.of < MIN || b.of < MIN) return 0;
  const p = (a.n + b.n) / (a.of + b.of), d = b.n / b.of - a.n / a.of;
  return Math.abs(d) > 2 * Math.sqrt(p * (1 - p) * (1 / a.of + 1 / b.of)) ? Math.sign(d) : 0;
}
/** The word on a change: [text, tone]. `before` and `after` {n, hq, left, fps, fpsN}, `alerts` that opened after it and before the next change. */
export function verdict({ before, after, alerts, days }) {
  if (alerts) return [`${alerts} ${alerts === 1 ? 'alert' : 'alerts'}`, alerts === 1 ? 'warn' : 'bad'];
  const speed = before.fpsN >= 5 && after.fpsN >= 5, battles = before.n >= MIN && after.n >= MIN;
  if (!speed && !battles) return days < AROUND ? ['Too early to say', ''] : ['Too few battles to say', ''];
  const share = (key) => moved({ n: before[key], of: before.n }, { n: after[key], of: after.n }), fps = speed ? after.fps - before.fps : 0;
  const all = [battles ? share('hq') : 0, battles ? -share('left') : 0, Math.abs(fps) >= 2 ? Math.sign(fps) : 0], up = all.includes(1), down = all.includes(-1);
  return up && down ? ['Mixed', 'warn'] : down ? ['Worse', 'bad'] : up ? ['Better', 'good'] : ['No change', ''];
}

const flat = (o, at = '', out = {}) => { for (const [k, v] of Object.entries(o ?? {})) if (v && typeof v === 'object') flat(v, `${at}${k}.`, out); else out[at + k] = v; return out; };
/** How many values differ between two diffs. */
export const valuesChanged = (a, b) => { const x = flat(a), y = flat(b); return [...new Set([...Object.keys(x), ...Object.keys(y)])].filter((k) => x[k] !== y[k]).length; };
const keyOf = (text) => { const m = /^(release|rules|progress):([\w-]{1,40})$/.exec(text ?? ''); return m && { kind: m[1], id: m[2] }; };

export function createChanges({ q, one, now, release }) {
  const find = (key) => key && one(`SELECT * FROM (${CHANGES}) c WHERE kind = $1 AND id = $2`, [key.kind, key.id]);
  const live = async () => ({ release, ...Object.fromEntries((await q('SELECT kind, max(id)::text AS id FROM published GROUP BY kind')).map((r) => [r.kind, r.id])) });

  return {
    async 'alerts/all'() {
      const rows = await q(`SELECT a.*, m.state, m.until FROM alerts a LEFT JOIN marks m ON m.subject = a.subject AND m.state = 'muted' AND m.until > $1
        WHERE a.closed IS NULL OR a.closed >= $2 ORDER BY a.closed DESC NULLS FIRST, a.opened DESC LIMIT 60`, [new Date(now()), new Date(now() - 30 * 86400000)]);
      const out = (r) => ({ ...r.data, subject: r.subject, rule: r.rule, opened: iso(r.opened), closed: iso(r.closed), how: r.how, until: iso(r.until) });
      const set = rulesOf(await settingOf({ query: q }, 'alerts'));
      return {
        checked: iso((await one("SELECT at FROM settings WHERE key = 'alerts.checked'"))?.at), days: DAYS,
        open: rows.filter((r) => !r.closed && !r.state).map(out), rest: rows.filter((r) => r.closed || r.state).map(out).slice(0, 12),
        rules: Object.entries(RULES).map(([id, r]) => ({ id, name: r.name, says: r.says(set[id].limit), min: r.min, max: r.max, ...set[id] })),
        // the marks on the line of an alert
        changes: (await q(`SELECT kind, id, at, note FROM (${CHANGES}) c WHERE at >= $1 ORDER BY at`, [new Date(now() - DAYS * 86400000)])).map((c) => ({ ...c, at: iso(c.at) })),
      };
    },

    async 'releases/all'(ask) {
      // the alerts of the very first check are left out: they were so for longer, and are not the work of the release of that day
      const show = KINDS[ask.search?.get('show')] ?? ['release', 'rules', 'progress'], t = new Date(now());
      const rows = await q(`WITH c AS (${CHANGES}), x AS (SELECT c.*, lead(at) OVER (ORDER BY at) AS next FROM c), y AS (SELECT * FROM x WHERE kind = ANY ($1) ORDER BY at DESC OFFSET $2 LIMIT ${LISTED + 1})
        SELECT y.*, (SELECT count(*)::int FROM alerts a WHERE a.opened > (SELECT min(opened) FROM alerts) AND a.opened >= y.at AND a.opened < coalesce(y.next, 'infinity')) AS alerts,
          ${sums(`y.at - interval '${AROUND} days'`, 'y.at')} AS b, ${sums('y.at', `y.at + interval '${AROUND} days'`)} AS a,
          ${frames(`y.at - interval '${AROUND} days'`, 'y.at')} AS bf, ${frames('y.at', `y.at + interval '${AROUND} days'`)} AS af FROM y ORDER BY y.at DESC`, [show, ask.page * LISTED]);
      return {
        more: rows.length > LISTED, live: await live(),
        list: rows.slice(0, LISTED).map((r) => ({ kind: r.kind, id: r.id, at: iso(r.at), note: r.note, parts: r.parts,
          word: verdict({ before: { ...r.b, fps: r.bf.fps, fpsN: r.bf.n }, after: { ...r.a, fps: r.af.fps, fpsN: r.af.n }, alerts: r.alerts, days: (t - r.at) / 86400000 }) })),
        speed: await q(`SELECT (at AT TIME ZONE 'Europe/Amsterdam')::date::text AS day, avg(fps)::float8 AS fps, count(fps)::int AS n FROM speeds WHERE at >= $1 GROUP BY 1 ORDER BY 1`, [new Date(now() - 30 * 86400000)]),
        releases: (await q(`SELECT id, at FROM releases WHERE at >= $1 ORDER BY at`, [new Date(now() - 30 * 86400000)])).map((r) => ({ id: r.id, at: iso(r.at) })),
      };
    },

    /** One change against the days before it, or against another one (`with`: the days after that one). */
    async 'releases/one'(ask) {
      const c = await find(keyOf(ask.search?.get('id')));
      if (!c) return null;
      const other = await find(keyOf(ask.search?.get('with'))), day = AROUND * 86400000, t = now();
      const windows = [other ? [other.at.getTime(), other.at.getTime() + day] : [c.at.getTime() - day, c.at.getTime()], [c.at.getTime(), c.at.getTime() + day]].map(([a, b]) => [new Date(a), new Date(Math.min(b, t))]);
      const back = `SELECT count(DISTINCT (p.player, p.day))::int AS of, count(DISTINCT (p.player, p.day)) FILTER (WHERE EXISTS (SELECT 1 FROM player_days n WHERE n.player = p.player AND n.day = p.day + 1))::int AS n FROM player_days p
        WHERE p.day >= ($1::timestamptz AT TIME ZONE 'Europe/Amsterdam')::date AND p.day < ($2::timestamptz AT TIME ZONE 'Europe/Amsterdam')::date AND p.day < ($3::timestamptz AT TIME ZONE 'Europe/Amsterdam')::date - 1`; // of whom the next day is over
      const errors = "SELECT coalesce(sum(coalesce((data->>'times')::int, 1)), 0)::int AS n FROM logs WHERE level = 'error' AND at >= $1 AND at < $2";
      const phones = "SELECT record->'device' AS device, avg(fps)::float8 AS fps, count(fps)::int AS n FROM speeds WHERE at >= $1 AND at < $2 GROUP BY 1";
      const sides = [], kept = new Date(t - KEEP_DAYS * 86400000); // older log lines are removed: not known, and not 0
      for (const [a, b] of windows) sides.push({ days: (b - a) / 86400000, ...(await one(`SELECT ${sums('$1', '$2')} AS s`, [a, b])).s, back: await one(back, [a, b, new Date(t)]), errors: a < kept ? null : (await one(errors, [a, b])).n, phones: await q(phones, [a, b]) });
      const first = new Date(c.at.getTime() - 10 * 86400000), last = new Date(Math.min(t, c.at.getTime() + 4 * 86400000)), per = (at) => `(${at} AT TIME ZONE 'Europe/Amsterdam')::date::text`;
      const next = c.kind === 'release' && await one('SELECT id, at FROM releases WHERE at > $1 ORDER BY at LIMIT 1', [c.at]), was = c.kind === 'release' && await one('SELECT id FROM releases WHERE at < $1 ORDER BY at DESC LIMIT 1', [c.at]);
      return {
        kept: iso(kept), kind: c.kind, id: c.id, at: iso(c.at), note: c.note, parts: c.parts, before: sides[0], after: sides[1], other: other ? { kind: other.kind, id: other.id, at: iso(other.at) } : null,
        first: iso(first), last: iso(last),
        perDay: await q(`SELECT ${per('g.ended')} AS day, count(*)::int AS n, count(*) FILTER (WHERE ${HQ})::int AS hq, count(*) FILTER (WHERE ${LEFT})::int AS left, percentile_cont(0.5) WITHIN GROUP (ORDER BY (g.record->>'duration')::float8) AS length FROM games g WHERE g.ended >= $1 AND g.ended < $2 GROUP BY 1 ORDER BY 1`, [first, last]),
        speeds: await q(`SELECT ${per('at')} AS day, record->'device' AS device, avg(fps)::float8 AS fps, count(fps)::int AS n FROM speeds WHERE at >= $1 AND at < $2 GROUP BY 1, 2 ORDER BY 1`, [first, last]),
        backs: await q(`SELECT p.day::text AS day, count(DISTINCT p.player)::int AS of, count(DISTINCT n.player)::int AS n FROM player_days p LEFT JOIN player_days n ON n.player = p.player AND n.day = p.day + 1 WHERE p.day >= $1::date AND p.day < $2::date - 1 GROUP BY 1 ORDER BY 1`, [first, last]),
        faults: await q(`SELECT ${per('at')} AS day, sum(coalesce((data->>'times')::int, 1))::int AS n FROM logs WHERE level = 'error' AND at >= $1 AND at < $2 GROUP BY 1`, [first, last]),
        // the version that the phones run, until the next release: the website says the commit, the app the id of its files
        ...(c.kind === 'release' && {
          live: c.id === release, next: next ? { id: next.id, at: iso(next.at) } : null, was: was?.id ?? null,
          out: await one(`SELECT count(*)::int AS of, count(*) FILTER (WHERE s.record->>'v' = $3 OR s.record->>'v' = (SELECT app FROM releases WHERE id = $3))::int AS n FROM speeds s WHERE s.at >= $1 AND s.at < $2 AND s.record->>'v' IS NOT NULL`, [new Date(Math.max(c.at.getTime(), (next?.at.getTime() ?? t) - 86400000)), next?.at ?? new Date(t), c.id]),
          notes: was ? await notesOf(was.id, c.id) : null,
        }),
      };
    },

    /** The versions the players had in their last measured battle of the last 7 days, the newest release first (#467); `releases`: those that can be the oldest that may play (#480). */
    async 'controls/all'() {
      return { releases: (await q('SELECT id, at FROM releases ORDER BY at DESC LIMIT 12')).map((r) => ({ id: r.id, at: iso(r.at) })), versions: await q(`SELECT r.id, max(r.at) AS at, count(*)::int AS n FROM (SELECT DISTINCT ON (p.player) s.record->>'v' AS v FROM speeds s JOIN plays p USING (battle, side) WHERE s.at >= $1 AND s.record->>'v' IS NOT NULL ORDER BY p.player, s.at DESC) x
        LEFT JOIN LATERAL (SELECT id, at FROM releases WHERE id = x.v OR app = x.v ORDER BY at DESC LIMIT 1) r ON true GROUP BY r.id, r.at ORDER BY r.at DESC NULLS LAST LIMIT 8`, [new Date(now() - 7 * 86400000)]) };
    },

    /** The change log: everything, the newest first. */
    async 'changes/all'(ask) {
      const tab = TABS[ask.search?.get('tab')], all = ask.search?.has('all'), params = [new Date(now() - ask.days * 86400000), all ? MOST : LINES + 1, all ? 0 : ask.page * LINES];
      const rows = await q(`SELECT * FROM (SELECT 'release' AS kind, id, at, NULL AS note, NULL::jsonb AS diff, NULL::jsonb AS was, NULL::jsonb AS data, NULL AS what, NULL AS subject, NULL AS name FROM releases
          UNION ALL SELECT kind, id::text, at, note, diff, lag(diff) OVER (PARTITION BY kind ORDER BY id), NULL, NULL, NULL, NULL FROM published
          UNION ALL SELECT CASE WHEN a.what LIKE 'player.%' THEN 'player' WHEN a.what LIKE 'control%' THEN 'control' ELSE a.what END, a.id::text, a.at, a.reason, NULL, NULL, a.data, a.what, a.subject, p.name FROM actions a LEFT JOIN players p ON p.id = a.player) x
        WHERE at >= $1 ${tab ? 'AND kind = ANY ($4)' : ''} ORDER BY at DESC, id DESC LIMIT $2 OFFSET $3`, tab ? [...params, tab] : params);
      return { lines: rows.slice(0, all ? MOST : LINES).map(({ diff, was, ...r }) => ({ ...r, at: iso(r.at), parts: diff ? valuesChanged(was, diff) : null })), more: !all && rows.length > LINES, live: await live() };
    },

    /** One line: what it changed, and of the rules what it did in the battles since. */
    async 'changes/one'(ask) {
      const [, kind, id] = /^(rules|progress|action):(\d{1,9})$/.exec(ask.search?.get('id') ?? '') ?? [];
      if (!kind) return null;
      if (kind === 'action') { const a = await one('SELECT a.*, p.name FROM actions a LEFT JOIN players p ON p.id = a.player WHERE a.id = $1', [id]); return a && { kind, id, at: iso(a.at), what: a.what, note: a.reason, subject: a.subject, data: a.data, player: a.player, name: a.name }; }
      const v = await one('SELECT id, at, note, diff, money_scale FROM published WHERE kind = $1 AND id = $2', [kind, id]);
      if (!v) return null;
      const was = await one('SELECT id, diff, money_scale FROM published WHERE kind = $1 AND id < $2 ORDER BY id DESC LIMIT 1', [kind, id]), games = {};
      if (kind === 'rules') for (const [key, n] of [['before', was?.id ?? 0], ['after', v.id]]) games[key] = (await q('SELECT record FROM games WHERE rules = $1 ORDER BY id DESC LIMIT 200', [n])).map((g) => slimGame(g.record));
      return { kind, id: String(v.id), at: iso(v.at), note: v.note, diff: v.diff, scale: v.money_scale, was: { id: was?.id ?? 0, diff: was?.diff ?? {}, scale: was?.money_scale ?? v.money_scale }, live: (await live())[kind] === String(v.id), report: REPORT, ...games };
    },
  };
}
