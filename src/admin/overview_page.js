// Overview (#463, A02a to A02c): how the game is doing, against the period before.
import { inPeriod, insights } from './insights.js';
import { readGames, readSpeeds, MODE } from './records.js';
import { firstSeen } from './speed_numbers.js';
import { standOut } from './stand_out.js';
import { MIN_JUDGE, PERIOD, WHO, bars, button, card, change, clock, dayName, daysOf, esc, failed, icon, kpi, legend, message, nothing, pick, plural, share, when, whole } from './kit.js';

export const HOW = [['hq', 'HQ destroyed', 'blue'], ['time', 'Time ran out', 'violet'], ['left', 'Player left', 'red']];
/** What was published, as marks on a chart of `days`: one a day at most. */
export function marksOf(changes, days) {
  const out = new Map();
  for (const c of changes) if (c.kind !== 'release') { const at = days.indexOf(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(c.at))); if (at >= 0 && !out.has(at)) out.set(at, { at, text: c.note || (c.kind === 'rules' ? 'Rules' : 'Progress') }); }
  return [...out.values()].sort((a, b) => a.at - b.at);
}
/** The bars of "How long a battle lasts"; `href(minute)` opens the battles of that minute. */
export function lengthBars(lengths, href) {
  const top = Math.max(10, ...lengths.map((l) => l.minute)), minutes = Array.from({ length: top + 1 }, (_, i) => i), n = (m, how) => lengths.find((l) => l.minute === m && l.how === how)?.n ?? 0;
  return legend(HOW.map(([, text, tone]) => [text, tone])) + bars(minutes.map((m) => (m === top ? `${m} min` : String(m))), HOW.map(([how, name, tone]) => ({ name, tone, values: minutes.map((m) => n(m, how)) })), { most: 12, href, titles: minutes.map((m) => `From ${m} minutes`), label: 'Battles by their length in minutes' });
}
/** A difference in seconds: "-0:31". */
export const longer = (now, before) => (now.n >= 5 && before.n >= 5 && Number.isFinite(now.length) && Number.isFinite(before.length) ? [`${now.length < before.length ? '-' : '+'}${clock(Math.abs(now.length - before.length))}`, ''] : null);
const CHANGE = { release: ['releases', 'changedtext'], rules: ['rules', 'bluetext'], progress: ['progress', 'bluetext'] };
/** The list "What changed last". */
export const changeList = (changes) => (changes.length ? `<ul class="changes">${changes.map((c) => `<li><span class="${CHANGE[c.kind][1]}">${icon(CHANGE[c.kind][0], 22)}</span><div><b>${c.kind === 'release' ? `Release ${esc(c.id)}` : esc(c.note || 'No reason given')}</b><p>${c.kind === 'release' ? 'First start of it' : `${plural(c.parts, 'group')} of values, ${c.kind} version ${esc(c.id)}`}</p></div><small>${esc(when(c.at))}</small></li>`).join('')}</ul>` : nothing('Nothing changed yet'));

export async function overviewPage(ctx) {
  const { route, draw, read, wrap } = ctx, days = Number(route.query.get('days') ?? 30), who = route.query.get('vs') ?? 'person';
  const head = { title: 'Overview', sub: `How the game is doing, compared with the ${plural(days, 'day')} before`, right: pick('Period', 'days', PERIOD, days) + pick('Who', 'vs', WHO, who) + button('Refresh', { ic: 'refresh', attrs: 'data-again' }) };
  const d = await read(`/admin/api/overview?days=${days}&vs=${who}`, head);
  if (!d) return;
  const { now, before } = d, all = daysOf(d.period.first, d.period.today), by = (list, key) => { const m = new Map(list.map((x) => [x.day, x])); return all.map((day) => m.get(day)?.[key] ?? 0); };
  const old = by(d.days, 'all').map((n, i) => n - by(d.days, 'fresh')[i]), week = (list, f) => { const out = []; for (let i = 0; i < all.length; i += Math.ceil(all.length / 10)) { const set = new Set(all.slice(i, i + Math.ceil(all.length / 10))), rows = list.filter((x) => set.has(x.day)); out.push(rows.length ? f(rows) : null); } return out; };
  const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0), little = now.battles.n < MIN_JUDGE || now.active < MIN_JUDGE, to = (page, more = '') => `#${page}?days=${days}${more}`;
  head.sub = little ? 'How the game is doing. There is still little to compare with' : head.sub;
  if (!draw(head, `${little ? message(`The game is just starting: ${plural(now.active, 'player')} and ${plural(now.battles.n, 'battle')} in this period`, 'With too little to judge you see the numbers themselves, like "7 of 12", and no percentage.') : ''}
    <div class="kpis">${kpi({ label: 'Active players', value: whole(now.active), delta: change(now.active, before.active), sub: `${whole(now.joined)} are new`, vals: by(d.days, 'all'), href: to('players') })}
      ${kpi({ label: 'Come back within 7 days', value: share(now.back), delta: change(now.back, before.back, { points: true }), sub: 'of new players', href: to('players') })}
      ${kpi({ label: 'Battles', value: whole(now.battles.n), delta: change(now.battles.n, before.battles.n), sub: `${(now.battles.n / days).toFixed(now.battles.n / days < 10 ? 1 : 0)} per day`, vals: by(d.perDay, 'n'), href: to('battles', `&vs=${who}`) })}
      ${kpi({ label: 'Usual battle length', value: clock(now.battles.length), delta: longer(now.battles, before.battles), sub: 'half last longer', vals: week(d.perDay, (r) => sum(r, 'length') / r.length), href: to('battles', `&vs=${who}`) })}
      ${kpi({ label: 'Seconds under 30 fps', value: share(now.slow, 60), delta: change(now.slow, before.slow, { points: true, better: -1, min: 60 }), sub: 'on all phones', vals: week(d.slowDays, (r) => sum(r, 'n') / (sum(r, 'of') || 1)), tone: now.slow.of && now.slow.n / now.slow.of > 0.01 ? 'red' : 'blue', href: to('speed') })}</div>
    <div class="grid"><div class="s8">${card('Active players per day', '', legend([['Came back', 'blue'], ['New', 'teal']]) + bars(all.map(dayName), [{ name: 'Came back', tone: 'blue', values: old }, { name: 'New', tone: 'teal', values: by(d.days, 'fresh') }], { marks: marksOf(d.changes, all), h: 300, label: 'Active players per day' }), { href: to('players') })}</div>
      <div class="s4" id="need">${card('Needs your attention', 'Checking', '')}</div>
      <div class="s5">${card('How long a battle lasts', '', lengthBars(d.lengths, (m) => to('battles/all', `&vs=${who}&minute=${m}`)), { href: to('battles', `&vs=${who}`) })}</div>
      <div class="s3" id="playing">${card('Playing now', 'Refreshed every 10 seconds', '')}</div>
      <div class="s4">${card('What changed last', 'Releases and published values', changeList(d.changes.slice(0, 4)))}</div></div>`)) return;

  const playing = (n) => { const room = !n.cap || n.battles < n.cap * 0.8, el = wrap.querySelector('#playing'); if (el) el.innerHTML = card('Playing now', 'Refreshed every 10 seconds', `<p class="huge"><b>${whole(n.online)}</b> ${n.online === 1 ? 'player' : 'players'} online</p><dl class="rows">${[['In battle', n.playing], ['In the hangar', Math.max(0, n.online - n.playing - n.searching)], ['Searching', n.searching], ['Battles running', n.battles], ['Longest search', clock(n.longest)]].map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl><p class="${room ? 'good' : 'warn'} roomleft"><i class="dot"></i><span class="soft">${room ? 'Server has room to spare' : `Server is nearly full: ${n.battles} of ${n.cap} battles`}</span></p>`); };
  ctx.live(playing);
  const live = await ctx.call('/admin/api/now');
  if (!ctx.alive()) return;
  if (live.ok) playing(live.data);
  const [g, s] = await Promise.all([readGames(ctx), readSpeeds(ctx)]);
  const el = wrap.querySelector('#need');
  if (!ctx.alive() || !el || g.status === 401) return;
  if (!g.data && !s.data) { el.innerHTML = card('Needs your attention', '', failed(g.status)); return; }
  const when7 = (x) => inPeriod(x.time, days);
  const r = standOut({ matches: g.data && insights(g.data, { mode: MODE[who] ?? null, days }), battles: s.data && s.data.all.filter(when7), hangar: s.data && s.data.allHangar.filter(when7), seen: s.data ? firstSeen([...s.data.all, ...s.data.allHangar]) : undefined });
  const waiting = r.unjudged.length ? `<details class="waiting"><summary class="link">${plural(r.unjudged.length, 'check')} ${r.unjudged.length === 1 ? 'has' : 'have'} too little to judge</summary><ul>${r.unjudged.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></details>` : '';
  el.innerHTML = card('Needs your attention', r.found.length ? `${plural(r.found.length, 'thing')} outside the normal range` : '', (r.found.length ? `<ul class="needs">${r.found.map((f) => `<li class="${f.weight >= 5 ? 'red' : 'amber'}"><a href="${esc(f.to)}"><span><b>${esc(f.title)}</b><small>${esc(f.text)}</small></span>${icon('right', 18)}</a></li>`).join('')}</ul>` : nothing(r.judged ? 'Nothing stands out' : 'Too little to judge', r.judged ? '' : 'The checks start by themselves when there are enough battles.', { ic: r.judged ? 'check' : 'info', tone: r.judged ? 'good' : '' })) + waiting, { right: '<a class="link" href="#alerts">All alerts</a>' });
}
