// The pages Logs and App crashes of the control room (#464), read from `logs` and `crashes`. Read only; a part of admin_numbers.js.
import { EVENTS, LEVELS, PARTS, SENTENCE, sentencesWith, textOf } from './log_lines.js';
import { KEEP_DAYS } from './log_book.js';

export const LINES = 50, MOST = 5000; // lines on a page, and in a download
const STEP = { 1: 1800, 7: 10800, 30: 86400 }; // seconds of a bar in the chart
const iso = (d) => new Date(d).toISOString();
const lineOut = (l) => ({ id: Number(l.id), at: iso(l.at), level: l.level, part: l.part, what: l.what, battle: l.battle, release: l.release, text: textOf(l) });
const BROKE = "(c.record->>'where' = 'battle' AND (c.record->>'kind' = 'closed' OR (c.record->>'kind' = 'picture' AND NOT coalesce((c.record->>'back')::boolean, false))))";
const SYSTEM = { iPhone: 'iOS', iPad: 'iPadOS', Android: 'Android' };

/** `q`, `one`, `period`, `from`: those of admin_numbers.js. */
export function createTrace({ q, one, period, from, now }) {
  const daysOf = (n) => (STEP[n] ? n : n > 7 ? 30 : 7);
  function logs(ask) {
    const p = period(daysOf(ask.days)), params = [p.first, p.end], where = [`l.at >= ${from('$1')} AND l.at < ${from('$2')}`], get = (k) => ask.search?.get(k) ?? '';
    const add = (sql, value) => { params.push(value); where.push(sql.replaceAll('?', `$${params.length}`)); };
    if (PARTS.includes(get('part'))) add('l.part = ?', get('part'));
    if (/^[\w. -]{1,64}$/.test(get('release'))) add('l.release = ?', get('release'));
    if (ask.battle) add('l.battle = ?', ask.battle);
    if (ask.find) { params.push(sentencesWith(ask.find), `${ask.find.replace(/[%_\\]/g, '\\$&')}%`); where.push(`(${SENTENCE} = ANY($${params.length - 1}) OR l.battle LIKE $${params.length} OR l.data->>'code' ILIKE $${params.length} OR l.data->>'error' ILIKE $${params.length})`); }
    const all = where.join(' AND '), allParams = [...params];
    const level = LEVELS.includes(get('grade')) ? get('grade') : null;
    if (level) add(level === 'warning' ? "l.level <> 'info' AND ? = 'warning'" : 'l.level = ?', level);
    return { p, all, allParams, sql: where.join(' AND '), params };
  }

  return {
    async 'logs/list'(ask) {
      const w = logs(ask), before = Number(ask.search?.get('before')), size = ask.search?.has('all') ? MOST : LINES, params = [...w.params];
      if (Number.isSafeInteger(before) && before > 0) params.push(before);
      const lines = await q(`SELECT l.* FROM logs l WHERE ${w.sql}${params.length > w.params.length ? ` AND l.id < $${params.length}` : ''} ORDER BY l.id DESC LIMIT ${size + 1}`, params);
      const out = { lines: lines.slice(0, size).map(lineOut), more: lines.length > size };
      if (ask.search?.has('all')) return out;
      const seconds = STEP[w.p.days];
      return {
        ...out, step: seconds, start: iso((await one(`SELECT ${from('$1')} AS at`, [w.p.first])).at), parts: PARTS,
        releases: (await q(`SELECT l.release FROM logs l WHERE l.release IS NOT NULL AND l.at >= ${from('$1')} GROUP BY 1 ORDER BY max(l.at) DESC LIMIT 20`, [w.p.first])).map((r) => r.release),
        ...await one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE l.level = 'error')::int AS errors, count(*) FILTER (WHERE l.level = 'warning')::int AS warnings FROM logs l WHERE ${w.all}`, w.allParams),
        bars: await q(`SELECT floor(extract(epoch FROM l.at - ${from('$1')}) / ${seconds})::int AS i, count(*) FILTER (WHERE l.level = 'info')::int AS info, count(*) FILTER (WHERE l.level = 'warning')::int AS warning,
          count(*) FILTER (WHERE l.level = 'error')::int AS error FROM logs l WHERE ${w.all} GROUP BY 1 ORDER BY 1`, w.allParams),
      };
    },

    async 'logs/one'(ask) {
      const id = Number(ask.search?.get('id'));
      if (!Number.isSafeInteger(id) || id < 1) return null;
      const l = await one('SELECT * FROM logs WHERE id = $1', [id]);
      if (!l) return null;
      const around = l.battle ? await q('SELECT * FROM logs WHERE battle = $1 ORDER BY id LIMIT 40', [l.battle]) : (await q('(SELECT * FROM logs WHERE id <= $1 ORDER BY id DESC LIMIT 5) UNION ALL (SELECT * FROM logs WHERE id > $1 ORDER BY id LIMIT 3)', [id])).sort((a, b) => a.id - b.id);
      const start = await one("SELECT at FROM logs WHERE what = 'server.start' AND at <= $1 ORDER BY id DESC LIMIT 1", [l.at]);
      const often = await one(`SELECT count(*)::int AS lines, coalesce(sum(coalesce((data->>'times')::int, 1)), 0)::int AS n, count(*) FILTER (WHERE $3::timestamptz IS NOT NULL AND at BETWEEN $3 AND $3 + interval '10 minutes')::int AS early
        FROM logs WHERE what = $1 AND at >= ${from('$2')} AND at < ${from('$2')} + interval '1 day'`, [l.what, new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(l.at), start?.at ?? null]);
      const phones = l.battle ? await q("SELECT side, record->'device' AS device FROM speeds WHERE battle = $1 ORDER BY side", [l.battle]) : [];
      const game = l.battle ? await one('SELECT id FROM games WHERE battle = $1', [l.battle]) : null;
      return { ...lineOut(l), data: l.data, until: iso(l.at.getTime() + KEEP_DAYS * 86400000), started: start ? iso(start.at) : null, often, around: around.map(lineOut), phones, game: game?.id ?? null, title: EVENTS[l.what]?.[3]({}) && textOf({ what: l.what, data: l.data }) };
    },

    async 'crashes/all'(ask) {
      const p = period(daysOf(ask.days === 1 ? 7 : ask.days)), params = [p.before, p.first, p.end], where = [`c.at >= ${from('$1')} AND c.at < ${from('$3')}`], release = ask.search?.get('release') ?? '';
      const add = (sql, value) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
      if (SYSTEM[ask.phone]) add("c.record->'device'->>'system' = ?", SYSTEM[ask.phone]);
      if (/^[\w. -]{1,64}$/.test(release)) add('c.release = ?', release);
      const base = `x AS (SELECT c.*, c.at >= ${from('$2')} AS now, ${BROKE} AS broke, c.record->'device' AS device FROM crashes c WHERE ${where.join(' AND ')})`;
      const sums = await one(`WITH ${base} SELECT count(*) FILTER (WHERE now)::int AS crashes, count(*) FILTER (WHERE NOT now)::int AS before, count(*) FILTER (WHERE now AND broke)::int AS broke,
        count(*) FILTER (WHERE now AND (record->>'first')::boolean)::int AS bad, count(*) FILTER (WHERE NOT now AND (record->>'first')::boolean)::int AS "badBefore" FROM x`, params);
      const opens = await one(`SELECT coalesce(sum(n) FILTER (WHERE day >= $2::date), 0)::int AS now, coalesce(sum(n) FILTER (WHERE day < $2::date), 0)::int AS before FROM day_counts WHERE what = 'app.open' AND day >= $1::date AND day < $3::date`, [p.before, p.first, p.end]);
      const kinds = await q(`WITH ${base}, first AS (SELECT DISTINCT ON (cause) cause, release, at FROM crashes ORDER BY cause, at), phone AS (SELECT DISTINCT ON (cause) cause, device FROM (SELECT cause, device, count(*) OVER (PARTITION BY cause, device->>'system', device->>'model', device->>'screenW') AS n FROM x WHERE now) y ORDER BY cause, n DESC)
        SELECT x.cause, count(*)::int AS n, count(*) FILTER (WHERE x.broke)::int AS broke, max(x.at) AS last, f.at AS first, f.release AS since, h.device, m.state, m.at AS marked,
          (array_agg(x.record ORDER BY x.at DESC))[1] AS record, (array_agg(x.battle ORDER BY x.at DESC) FILTER (WHERE x.battle IS NOT NULL))[1:20] AS battles
        FROM x JOIN first f USING (cause) JOIN phone h USING (cause) LEFT JOIN marks m ON m.subject = 'crash:' || x.cause WHERE x.now GROUP BY x.cause, f.at, f.release, h.device, m.state, m.at ORDER BY n DESC, last DESC LIMIT 50`, params);
      if (Date.parse(p.before) < now() - (KEEP_DAYS + 1) * 86400000) { sums.before = null; sums.badBefore = null; opens.before = 0; } // those reports are removed: nothing to compare with
      return {
        ...sums, opens, marks: await q(`SELECT id, (at AT TIME ZONE 'Europe/Amsterdam')::date::text AS day FROM releases WHERE at >= ${from('$1')} ORDER BY at`, [p.first]), solved: (await one("SELECT count(*)::int AS n FROM marks WHERE subject LIKE 'crash:%' AND state = 'solved' AND at >= " + from('$1'), [p.first])).n,
        battles: (await one(`SELECT count(*)::int AS n FROM games WHERE ended >= ${from('$1')} AND ended < ${from('$2')}`, [p.first, p.end])).n,
        kinds: kinds.map((k) => ({ ...k, last: iso(k.last), first: iso(k.first), marked: k.marked && iso(k.marked), solved: k.state === 'solved' && k.last <= k.marked })),
        days: await q(`WITH ${base} SELECT to_char(d, 'YYYY-MM-DD') AS day, count(x.id) FILTER (WHERE x.record->>'kind' = 'picture')::int AS picture, count(x.id) FILTER (WHERE x.record->>'kind' = 'closed')::int AS closed,
          count(x.id) FILTER (WHERE x.record->>'kind' NOT IN ('picture', 'closed'))::int AS other FROM generate_series($2::date, $3::date - 1, interval '1 day') d LEFT JOIN x ON x.now AND (x.at AT TIME ZONE 'Europe/Amsterdam')::date = d::date GROUP BY 1 ORDER BY 1`, params),
        phones: await q(`WITH ${base} SELECT device, count(*)::int AS n, (SELECT count(*)::int FROM speeds s WHERE s.at >= ${from('$2')} AND s.record->'device'->>'system' = x.device->>'system' AND s.record->'device'->>'model' IS NOT DISTINCT FROM x.device->>'model'
            AND s.record->'device'->>'screenW' IS NOT DISTINCT FROM x.device->>'screenW') AS battles
          FROM (SELECT now, jsonb_build_object('system', device->'system', 'model', device->'model', 'screenW', device->'screenW', 'screenH', device->'screenH', 'dpr', device->'dpr') AS device FROM x) x WHERE now GROUP BY device ORDER BY n DESC LIMIT 6`, params),
        releases: (await q(`SELECT release FROM crashes WHERE release IS NOT NULL AND at >= ${from('$1')} GROUP BY 1 ORDER BY max(at) DESC LIMIT 20`, [p.first])).map((r) => r.release),
      };
    },
  };
}
