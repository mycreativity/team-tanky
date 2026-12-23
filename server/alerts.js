// What is outside its normal range (#465): fixed rules over the battles, the speed, the players and the log of the last 30 days, each with a
// switch and a limit of the owner (`settings`, key 'alerts'). Every hour, in a thread of its own (alerts_worker.js) with a connection of its
// own: no battle waits for it. What is found is a row of `alerts`, open until it is not found any more or the owner calls it solved.
import { Worker } from 'node:worker_threads';
import { FAIR } from '../src/admin/fair.js';
import { insights } from '../src/admin/insights.js';
import { byPhone, firstSeen, waits } from '../src/admin/speed_numbers.js';
import { floorRule, lossRule, rareRule, sideRule, slowerRule, timeRule } from '../src/admin/stand_out.js';
import { slimGame } from './game_log.js';
import { slimSpeed } from './speed_log.js';
import { dayOf } from './tally.js';

const DAY = 86400000, HOUR = 3600000;
export const DAYS = 30, LINE = 21; // days that are judged, and that a line shows
const MOST = 5000; // records of each kind that are read
export const QUIET_DAYS = 7; // what the owner called solved comes back when it is still so after this
const RECENT = 3, MIN_BEFORE = 7; // days that are compared, with at least so many days before them
const MIN_BATTLES = 5, MIN_RECENT = 20; // battles a day to count in the normal range, and in the last days together
const MIN_SIDES = 50; // sides with a unit, or battles with a winner on a level

/**
 * The rules: `name`, `says(limit)` in words, the `limit` they start with, from `min` to `max`, and whether they are `on`. `area` and the page
 * it is about.
 */
export const RULES = {
  slower: { name: 'Speed falls after a release', says: (n) => `${n} fps or more`, limit: 5, min: 2, max: 30, area: 'Speed' },
  floor: { name: 'Under the floor of 30 fps', says: (n) => `${n}% of the seconds`, limit: 1, min: 1, max: 50, area: 'Speed' },
  unit: { name: 'Unit outside the fair band', says: (n) => `under ${50 - n} or over ${50 + n}% won`, limit: Math.round(100 * (FAIR[1] - 0.5)), min: 3, max: 40, area: 'Balance' },
  side: { name: 'One side of a level wins', says: (n) => `${n}% or more`, limit: 60, min: 55, max: 95, area: 'Balance' },
  quit: { name: 'Players leave early', says: (n) => `outside the normal range, ${n} points or more`, limit: 5, min: 2, max: 50, area: 'Battles' },
  fast: { name: 'A player wins unusually fast', says: (n) => `${n} times as fast as usual`, limit: 3, min: 2, max: 10, area: 'Players' },
  errors: { name: 'Errors or crashes', says: (n) => `${n} in an hour`, limit: 10, min: 1, max: 1000, area: 'Logs' },
  fewer: { name: 'Fewer players than normal', says: (n) => `${n}% under the usual`, limit: 30, min: 10, max: 90, off: true, area: 'Players' },
  time: { name: 'Battles run out of time', says: (n) => `${n}% or more`, limit: 60, min: 20, max: 100, area: 'Battles' },
  rare: { name: 'A unit is hardly bought', says: (n) => `under ${n}% of the sides`, limit: 10, min: 1, max: 50, area: 'Balance' },
  loss: { name: 'A unit is lost too often', says: (n) => `${n} points above the rest`, limit: 20, min: 5, max: 80, area: 'Balance' },
};

/** The rules as the owner set them: {id: {on, limit}}. */
export function rulesOf(set = {}) {
  return Object.fromEntries(Object.entries(RULES).map(([id, r]) => {
    const s = set?.[id] ?? {}, limit = Number.isFinite(s.limit) ? Math.min(r.max, Math.max(r.min, s.limit)) : r.limit;
    return [id, { on: typeof s.on === 'boolean' ? s.on : !r.off, limit }];
  }));
}

const pct = (x) => `${Math.round(100 * x)}%`, mean = (xs) => xs.reduce((a, b) => a + b, 0) / (xs.length || 1), plural = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
/** The text of a finding without its title in front. */
const short = (f) => { const t = f.text.startsWith(`${f.title}: `) ? f.text.slice(f.title.length + 2) : f.text; return t[0].toUpperCase() + t.slice(1); };
const nameOf = (text) => String(text).replace(/[^\w. -]+/g, '-').slice(0, 80);
/** The last `n` days up to `now`. */
const daysTo = (now, n) => { const noon = Date.parse(`${dayOf(now)}T12:00:00Z`); return Array.from({ length: n }, (_, i) => new Date(noon - (n - 1 - i) * DAY).toISOString().slice(0, 10)); };
/** The normal range of `values` (null: no value that day): two deviations round their mean; null with too few. */
export function normal(values) {
  const v = values.filter((x) => x !== null);
  if (v.length < MIN_BEFORE) return null;
  const m = mean(v), d = Math.sqrt(mean(v.map((x) => (x - m) ** 2)));
  return { mean: m, low: Math.max(0, m - 2 * d), high: m + 2 * d };
}
const words = (day) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
/** "It started on 21 December, one day after release abc1234.": the first of the days in a row that are `bad`, and what came just before it. */
function started(days, bad, changes) {
  let i = days.length - 1;
  while (i >= 0 && !bad(i)) i--;
  if (i < 0) return [];
  while (i > 0 && bad(i - 1)) i--;
  const last = changes.filter((c) => c.day <= days[i]).at(-1), ago = last && Math.round((Date.parse(days[i]) - Date.parse(last.day)) / DAY);
  return [`It started on ${words(days[i])}${last && ago <= RECENT ? `, ${ago ? `${plural(ago, 'day')} after` : 'the day of'} ${last.name}` : ''}.`];
}

/** Everything the rules read, of the last DAYS days. */
async function read(db, now) {
  const since = new Date(now - DAYS * DAY), day = (c) => `(${c} AT TIME ZONE 'Europe/Amsterdam')::date::text`;
  const games = (await db.query('SELECT record, battle FROM games WHERE ended >= $1 ORDER BY id DESC LIMIT $2', [since, MOST])).map((r) => ({ ...slimGame(r.record), battle: r.battle })).reverse();
  const battles = (await db.query('SELECT battle, at, level, record FROM speeds WHERE at >= $1 ORDER BY at DESC LIMIT $2', [since, MOST])).map((r) => ({ ...slimSpeed(r), battle: r.battle }));
  const hangar = (await db.query('SELECT at, record FROM hangar_speeds WHERE at >= $1 ORDER BY at DESC LIMIT $2', [since, MOST])).map(slimSpeed);
  return {
    now, games, battles, hangar,
    // released or published, the oldest first
    changes: (await db.query(`SELECT ${day('at')} AS day, name FROM (SELECT at, 'release ' || id AS name FROM releases UNION ALL SELECT at, initcap(kind) || ' version ' || id FROM published) c ORDER BY at`)),
    active: await db.query(`SELECT ${day('at')} AS day, count(DISTINCT player)::int AS n FROM plays WHERE at >= $1 GROUP BY 1`, [since]),
    errors: await db.query(`SELECT ${day('at')} AS day, sum(n)::int AS n, sum(n) FILTER (WHERE at >= $2)::int AS hour FROM (
      SELECT at, coalesce((data->>'times')::int, 1) AS n FROM logs WHERE level = 'error' AND at >= $1 UNION ALL SELECT at, 1 FROM crashes WHERE at >= $1) e GROUP BY 1`, [since, new Date(now - HOUR)]),
    worst: await db.query(`SELECT what, sum(coalesce((data->>'times')::int, 1))::int AS n FROM logs WHERE level = 'error' AND at >= $1 GROUP BY 1 ORDER BY 2 DESC LIMIT 1`, [new Date(now - HOUR)]),
    // wins against people, of who has at least 5
    wins: await db.query(`WITH w AS (SELECT player, seconds FROM plays WHERE vs = 'person' AND outcome = 'win' AND reason <> 'left' AND seconds > 0 AND at >= $1)
      SELECT player, count(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS s, (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FROM w) AS usual FROM w GROUP BY player HAVING count(*) >= 5`, [since]),
  };
}

/** What each rule finds: [{subject, rule, title, text, tone, area, to, facts, line?: {days, values, low, high, unit}}]. Pure. */
export function judge(d, rules) {
  const out = [], seen = firstSeen([...d.battles, ...d.hangar]), days = daysTo(d.now, LINE), at = (list) => { const m = new Map(list.map((x) => [x.day, x.n])); return days.map((x) => m.get(x) ?? 0); };
  const on = (id) => rules[id].on, limit = (id) => rules[id].limit;
  const add = (rule, key, title, text, more = {}) => out.push({ subject: `alert:${rule}:${nameOf(key)}`, rule, title, text, tone: 'amber', area: RULES[rule].area, facts: [], ...more });
  const people = insights(d.games, { mode: 'online', now: d.now });

  // speed: the rules of the page Speed, with the phone's line under it
  const speedLine = (records, phone) => { const p = byPhone(records, seen).find((x) => x.phone === phone), of = Map.groupBy(p?.records ?? [], (r) => dayOf(Date.parse(r.time))); return days.map((x) => { const v = (of.get(x) ?? []).map((r) => r.speed?.fps).filter(Number.isFinite); return v.length ? Math.round(mean(v) * 10) / 10 : null; }); };
  const speed = (rule, records, where) => (f) => {
    const w = waits(byPhone(records, seen).find((x) => x.phone === f.phone)?.records ?? []), most = [['chip', 'the graphics chip'], ['script', 'the script of the game'], ['process', 'the graphics process']].sort((a, b) => w[b[0]] - w[a[0]])[0];
    add(rule, `${where} ${f.level ? `${f.level} ` : ''}${f.title.split(' on the ')[0]} ${f.phone}`, f.title, short(f), { tone: 'red', to: '#speed', facts: w.total && w[most[0]] ? [`${w[most[0]]} of its ${w.total} slow seconds waited for ${most[1]}.`] : [], line: { days, values: speedLine(records, f.phone), low: 30, high: null, bad: 'low', unit: 'fps', what: 'Frames a second, per day' } });
  };
  for (const [records, where] of [[d.battles, 'battles'], [d.hangar, 'the hangar']]) {
    if (on('slower')) slowerRule(records, where, seen, limit('slower')).findings.forEach(speed('slower', records, where));
    if (on('floor')) floorRule(records, where, limit('floor') / 100).findings.forEach(speed('floor', records, where));
  }

  // balance: a share is judged when its distance from a half is no chance (two deviations)
  const sure = (n, of) => of >= MIN_SIDES && Math.abs(n / of - 0.5) > 2 * Math.sqrt(0.25 / of);
  if (on('unit')) for (const u of people.units) {
    const share = u.won / u.winSides;
    if (!sure(u.won, u.winSides) || Math.abs(share - 0.5) * 100 <= limit('unit')) continue;
    const levels = [...new Set(d.games.map((g) => g.level))].map((level) => [level, insights(d.games, { mode: 'online', level, now: d.now }).units.find((x) => x.kind === u.kind)]).filter(([, x]) => x?.winSides >= 20);
    add('unit', u.kind, `The ${u.name} wins too ${share > 0.5 ? 'often' : 'little'}`, `${pct(share)} of the ${u.winSides} sides with it won`, { to: `#balance?unit=${u.kind}`, facts: [...levels.map(([level, x]) => `On ${level}: ${pct(x.won / x.winSides)} of ${x.winSides}.`), `Bought by ${pct(u.sidesBought / u.sides)} of the sides.`] });
  }
  if (on('side')) {
    const known = new Set(Object.entries(people.winsByLevel).filter(([, l]) => sure(Math.max(...l.sides), l.decided)).map(([level]) => level));
    for (const f of sideRule(people, limit('side') / 100).findings) { const level = f.to.split('level=')[1]; if (known.has(level)) add('side', level, f.title, short(f), { to: `#battles?level=${encodeURIComponent(level)}&vs=person` }); }
  }
  for (const [rule, find] of [['time', timeRule], ['rare', rareRule], ['loss', lossRule]]) if (on(rule)) for (const f of find(people, limit(rule) / 100).findings) add(rule, f.title, f.title, short(f), { to: f.to });

  // left early: the last days against the range of the days before
  if (on('quit')) {
    const left = (g) => g.reason === 'left' || g.reason === 'abandoned', per = Map.groupBy(d.games, (g) => dayOf(Date.parse(g.ended)));
    const share = (list) => (list.length ? list.filter(left).length / list.length : 0), values = days.map((x) => { const l = per.get(x) ?? []; return l.length >= MIN_BATTLES ? share(l) : null; });
    const range = normal(values.slice(0, -RECENT)), now = days.slice(-RECENT).flatMap((x) => per.get(x) ?? []), s = share(now);
    if (range && now.length >= MIN_RECENT && s > range.high && (s - range.mean) * 100 >= limit('quit')) {
      const gone = now.filter(left), soon = gone.filter((g) => g.duration < 120).length, chosen = now.filter((g) => g.mode === 'computer'), phones = new Map(d.battles.map((b) => [b.battle, b.device?.model])), models = Map.groupBy(gone.map((g) => phones.get(g.battle)).filter(Boolean), (m) => m), top = [...models].sort((a, b) => b[1].length - a[1].length)[0];
      add('quit', 'all', 'More players leave early', `${pct(range.mean)} to ${pct(s)} in the last ${RECENT} days`, {
        to: `#battles/all?days=7&vs=all&how=left`, count: gone.length, line: { days, values: values.map((v) => (v === null ? null : 100 * v)), low: 100 * range.low, high: 100 * range.high, bad: 'high', unit: '%', what: 'Share of battles that a player left before the end, per day' },
        facts: [...started(days, (i) => values[i] !== null && values[i] > range.high, d.changes), `${soon} of the ${gone.length} left in the first 2 minutes${top && top[1].length >= 5 ? `, ${top[1].length} on the ${top[0]}` : ''}.`,
          ...(chosen.length >= 10 ? [share(chosen) > range.high ? 'Battles against the computer show it too.' : 'Battles against the computer do not show it.'] : [])],
      });
    }
  }

  if (on('fast')) for (const w of d.wins) if (w.usual / w.s >= limit('fast')) {
    const t = (s) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
    add('fast', w.player, 'A player wins unusually fast', `Usually in ${t(w.s)}, others in ${t(w.usual)}`, { player: w.player, tone: 'red', to: `#players/one?player=${encodeURIComponent(w.player)}`, facts: [`${w.n} wins against people in ${DAYS} days.`] });
  }

  if (on('errors')) {
    const hour = d.errors.reduce((a, e) => a + (e.hour ?? 0), 0);
    if (hour >= limit('errors')) add('errors', 'all', 'Many errors', `${hour} errors and crashes in an hour`, { tone: 'red', to: '#logs?days=1&grade=error', facts: d.worst.length ? [`Most of the server's lines are "${d.worst[0].what}": ${d.worst[0].n}.`] : [], line: { days, values: at(d.errors), low: null, high: null, unit: '', what: 'Errors and crashes per day' } });
  }

  if (on('fewer')) { // today is not over: up to yesterday
    const values = at(d.active).slice(0, -1), range = normal(values.slice(0, -RECENT)), now = mean(values.slice(-RECENT));
    if (range && range.mean >= 10 && now < range.low && (1 - now / range.mean) * 100 >= limit('fewer')) {
      add('fewer', 'all', 'Fewer players than normal', `${Math.round(range.mean)} to ${Math.round(now)} a day in the last ${RECENT} days`, { to: '#players', facts: started(days.slice(0, -1), (i) => values[i] < range.low, d.changes), line: { days: days.slice(0, -1), values, low: range.low, high: range.high, bad: 'low', unit: '', what: 'Players who played, per day' } });
    }
  }
  return out;
}

const SETTING = 'alerts';
export const settingOf = async (db, key) => (await db.query('SELECT value FROM settings WHERE key = $1', [key]))[0]?.value ?? null;

/** One check: reads, judges and keeps. Resolves how many are open and not muted. */
export async function check(db, { now = Date.now() } = {}) {
  const rules = rulesOf(await settingOf(db, SETTING)), found = judge(await read(db, now), rules), at = new Date(now);
  await db.transaction(async () => {
    const solved = new Set((await db.query("SELECT subject FROM marks WHERE subject LIKE 'alert:%' AND state = 'solved' AND at > $1", [new Date(now - QUIET_DAYS * DAY)])).map((m) => m.subject));
    const there = new Set((await db.query('SELECT id FROM players WHERE id = ANY ($1)', [found.flatMap((f) => f.player ?? [])])).map((p) => p.id)); // deleted since it was read: no line about it
    const list = found.filter((f) => !solved.has(f.subject) && (!f.player || there.has(f.player)));
    for (const { subject, rule, player, ...data } of list) {
      await db.query(`INSERT INTO alerts (subject, rule, opened, seen, data) VALUES ($1, $2, $3, $3, $4)
        ON CONFLICT (subject) WHERE closed IS NULL DO UPDATE SET seen = excluded.seen, data = excluded.data`, [subject, rule, at, JSON.stringify(data)]);
    }
    await db.query("UPDATE alerts SET closed = $1, how = 'gone' WHERE closed IS NULL AND NOT subject = ANY ($2)", [at, list.map((f) => f.subject)]);
    await db.query('DELETE FROM alerts WHERE closed < $1', [new Date(now - 365 * DAY)]);
    await db.query("INSERT INTO settings (key, at, value) VALUES ('alerts.checked', $1, '{}') ON CONFLICT (key) DO UPDATE SET at = excluded.at", [at]);
  });
  return openAlerts(db, now);
}
/** Open, and not muted now. */
export const openAlerts = async (db, now = Date.now()) => (await db.query("SELECT count(*)::int AS n FROM alerts a WHERE closed IS NULL AND NOT EXISTS (SELECT 1 FROM marks m WHERE m.subject = a.subject AND m.state = 'muted' AND m.until > $1)", [new Date(now)]))[0].n;

/** The doer `alerts` of admin_act.js: the switch and the limit of each rule. */
export async function setRules({ rules }, { db, now }) {
  if (!rules || typeof rules !== 'object' || !Object.entries(rules).every(([id, r]) => Object.hasOwn(RULES, id) && r && typeof r.on === 'boolean' && Number.isFinite(r.limit) && r.limit >= RULES[id].min && r.limit <= RULES[id].max)) return { error: 'a limit is not allowed' };
  const was = rulesOf(await settingOf(db, SETTING)), next = rulesOf({ ...was, ...rules });
  const changed = Object.keys(RULES).filter((id) => was[id].on !== next[id].on || was[id].limit !== next[id].limit);
  if (!changed.length) return { error: 'nothing is changed' };
  await db.query('INSERT INTO settings (key, at, value) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET at = excluded.at, value = excluded.value', [SETTING, new Date(now()), JSON.stringify(next)]);
  return { subject: 'alerts', data: { rules: Object.fromEntries(changed.map((id) => [id, { from: was[id], to: next[id] }])) } };
}

/** The check in a thread of its own on the database at `url`. */
const inThread = (url) => new Promise((resolve, reject) => {
  const w = new Worker(new URL('./alerts_worker.js', import.meta.url), { workerData: { url }, resourceLimits: { maxOldGenerationSizeMb: 256 } });
  w.once('message', ({ open, error }) => (error ? reject(Object.assign(new Error(error.message), error)) : resolve(open)));
  w.once('error', reject);
  w.once('exit', (code) => reject(new Error(`the check stopped (${code})`))); // after a message: nothing any more
});

/** The hourly check. {run(): resolves when a check is done, count(): how many are open, recount(), close()}. `url`: null checks in this thread (a test). */
export function createAlerts({ db, url = null, now = Date.now, log = () => {}, first = 2 * 60000, every = HOUR }) {
  let open = 0, busy = null, timer = null, closed = false;
  const run = () => (busy ??= (url ? inThread(url) : check(db, { now: now() })).then((n) => { open = n; return true; }, (err) => { if (!closed) log(`the alerts were not checked: ${err.message}`, 'alerts.failed', { err }); return false; }).finally(() => { busy = null; }));
  const plan = (ms) => { timer = setTimeout(async () => { await run(); if (!closed) plan(every); }, ms); timer.unref(); };
  if (db) plan(first);
  return { run, count: () => open, async recount() { open = await openAlerts(db, now()); }, close() { closed = true; clearTimeout(timer); return busy; } };
}
