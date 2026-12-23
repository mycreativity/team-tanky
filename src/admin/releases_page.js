// Releases (#465, A11): every release of the code and every published version, and what each did to the game.
import { change, card, chip, clock, dayName, daysOf, enough, esc, hrefOf, icon, lines, nothing, pick, plotted, plural, share, some, when } from './kit.js';
import { longer } from './overview_page.js';
import { shortPhone } from './speed_numbers.js';

const REPO = 'https://git.home.mycreativity.nl/mycreativity/team-tanky';
const SHOW = [['', 'Code and values'], ['code', 'Code'], ['values', 'Values']];
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
export const nameOf = (c) => (c.kind === 'release' ? `Release ${c.id}` : `${c.kind === 'rules' ? 'Rules' : 'Progress'} version ${c.id}`);
const keyOf = (c) => `${c.kind}:${c.id}`;

/** A small line of a value per day, with where the change came. */
function trend(values, at, tone) {
  const known = values.filter((v) => v !== null);
  if (known.length < 2) return '<span class="dim">Too few days</span>';
  return plotted(44, (w) => {
    const lo = Math.min(...known), hi = Math.max(...known), x = (i) => 4 + (w - 12) * i / (values.length - 1), y = (v) => (hi > lo ? 36 - 28 * (v - lo) / (hi - lo) : 22), pts = values.map((v, i) => (v === null ? null : [x(i), y(v)])).filter(Boolean);
    return `<svg class="chart" viewBox="0 0 ${w} 44" aria-hidden="true"><path class="flag" d="M${x(at)} 2V42"/><path class="line ${tone}" d="M${pts.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join('L')}"/><circle class="end ${tone}" cx="${pts.at(-1)[0]}" cy="${pts.at(-1)[1]}" r="4"/></svg>`;
  });
}
const mean = (list) => { const n = list.reduce((a, x) => a + x.n, 0); return { n, fps: n ? list.reduce((a, x) => a + x.fps * x.n, 0) / n : null }; };
const TONE = { good: 'green', bad: 'red' };

/** The rows of the table: [name, before, after, [change, tone] or null, values per day]. */
export function rowsOf(d) {
  const days = daysOf(dayOf(d.first), dayOf(new Date(Date.parse(d.last) - 1).toISOString())), of = (list, value) => { const m = new Map(list.map((x) => [x.day, x])); return days.map((x) => (m.has(x) ? value(m.get(x)) : null)); };
  const { before: b, after: a } = d, seen = new Map();
  for (const s of d.speeds) seen.set(shortPhone(s.device), (seen.get(shortPhone(s.device)) ?? 0) + s.n);
  const rows = [...seen].sort((x, y) => y[1] - x[1]).slice(0, 2).map(([phone]) => {
    const own = (list) => list.filter((s) => shortPhone(s.device) === phone), was = mean(own(b.phones)), now = mean(own(a.phones)), diff = was.n && now.n ? Math.round((now.fps - was.fps) * 10) / 10 : null, per = Map.groupBy(own(d.speeds), (s) => s.day);
    return [`Speed, ${phone}`, was.n ? `${some(was.fps, 0)} fps` : '-', now.n ? `${some(now.fps, 0)} fps` : '-', diff === null ? null : [`${diff > 0 ? '+' : ''}${some(diff)}`, Math.abs(diff) < 2 ? '' : diff > 0 ? 'good' : 'bad'], days.map((x) => (per.has(x) ? mean(per.get(x)).fps : null))];
  });
  const part = (s, key) => ({ n: s[key], of: s.n }), of5 = (x, key) => (x.n >= 5 ? x[key] / x.n : null);
  rows.push(['Usual battle length', clock(b.length), clock(a.length), longer(a, b), of(d.perDay, (x) => x.length)]);
  rows.push(['Ended with an HQ', share(part(b, 'hq')), share(part(a, 'hq')), change(part(a, 'hq'), part(b, 'hq'), { points: true }), of(d.perDay, (x) => of5(x, 'hq'))]);
  rows.push(['Left early', share(part(b, 'left')), share(part(a, 'left')), change(part(a, 'left'), part(b, 'left'), { points: true, better: -1 }), of(d.perDay, (x) => of5(x, 'left'))]);
  rows.push(['Back the next day', share(b.back), share(a.back), change(a.back, b.back, { points: true }), of(d.backs, (x) => (x.of >= 5 ? x.n / x.of : null))]);
  const rate = (s) => s.errors / Math.max(s.days, 1 / 24), e = a.errors === null || b.errors === null || !a.days ? null : Math.round((rate(a) - rate(b)) * 10) / 10, faults = new Map(d.faults.map((x) => [x.day, x.n]));
  rows.push(['Server errors a day', b.errors === null ? '-' : some(rate(b)), a.days && a.errors !== null ? some(rate(a)) : '-', e !== null ? [`${e > 0 ? '+' : ''}${some(e)}`, Math.abs(e) < 1 ? '' : e < 0 ? 'good' : 'bad'] : null, days.map((x) => faults.get(x) ?? (x <= dayOf(d.kept) ? null : 0))]);
  return { rows, at: Math.max(0, days.indexOf(dayOf(d.at))) };
}

function detail(d, list, set) {
  const { rows, at } = rowsOf(d), long = plural(Math.max(1, Math.round(d.after.days * (d.after.days < 1 ? 24 : 1))), d.after.days < 1 ? 'hour' : 'day'), little = d.after.n < 20 || d.before.n < 20;
  const against = pick('Against', 'with', [['', 'The days before it'], ...list.filter((c) => keyOf(c) !== keyOf(d)).map((c) => [keyOf(c), `The days after ${nameOf(c)}`])], d.other ? keyOf(d.other) : '');
  const table = `<div class="scroll"><table class="versus plain"><thead><tr><th></th><th class="r">${d.other ? esc(d.other.id) : 'Before'}</th><th class="r">${d.other ? esc(d.id) : 'After'}</th><th class="r">Change</th><th class="per">Per day</th></tr></thead><tbody>${rows.map(([name, b, a, c, v]) => `<tr><td><b>${esc(name)}</b></td><td class="r soft">${esc(b)}</td><td class="r"><b>${esc(a)}</b></td><td class="r"><b class="${c?.[1] ? c[1] : 'soft'}">${esc(c?.[0] ?? '-')}</b></td><td class="per">${trend(v, at, TONE[c?.[1]] ?? 'steel')}</td></tr>`).join('')}</tbody></table></div>`;
  const about = `${d.kind === 'release' ? 'Released' : 'Published'} ${when(d.at, { time: true })}. ${d.other ? `The ${long} after it against the days after ${nameOf(d.other)}` : `The 3 days before it against the ${long} after`}${little ? `. Few battles: ${d.before.n} and ${d.after.n}` : ''}`;
  const main = `<section class="card release"><a class="link onlyphone" href="${esc(set({ id: '', with: '' }))}">${icon('left', 16)}All releases</a><header><div><h2 class="big">${esc(nameOf(d))}</h2><p>${esc(about)}</p></div>${against}</header>${table}</section>`;
  if (d.kind !== 'release') return `${main}${card('Why', '', `<p>${esc(d.note || 'No reason given')}</p><p class="note"><a class="link" href="#audit?id=${esc(keyOf(d))}">What it changed</a></p>`)}`;
  const x = d.out, all = d.was ? `${REPO}/compare/${d.was}...${d.id}` : `${REPO}/commit/${d.id}`;
  return `${main}<div class="grid"><div class="s6">${card('What was in it', d.notes ? `${plural(d.notes.commits, 'change')}, ${plural(d.notes.lines.length, 'issue')}` : '', `${d.notes?.lines.length ? `<ul class="issues">${d.notes.lines.slice(0, 12).map((l) => `<li><a class="link" target="_blank" rel="noopener" href="${REPO}/issues/${l.issue}">#${l.issue}</a><span>${esc(l.title)}</span></li>`).join('')}</ul>` : `<p class="soft">The list of changes is in Forgejo: this server has no FORGEJO_TOKEN to show it here.</p>`}<p class="note"><a class="link" target="_blank" rel="noopener" href="${esc(all)}">All changes in Forgejo</a></p>`)}</div>
    <div class="s6">${card('Is it out everywhere?', d.next ? `Of the last battles before release ${d.next.id}` : 'Of the battles of the last day', `${x.of ? `<p class="huge"><b>${share(x)}</b> of the battles ran it</p>` : '<p class="soft">No battle was measured since.</p>'}${enough(x) ? `<span class="bar out"><i class="blue" style="width:${100 * x.n / x.of}%"></i></span>` : ''}<p class="soft">Website: at once. App: at the next start.</p><p class="note"><i class="dot good"></i> Tests and deploy succeeded</p>`)}</div></div>`;
}

export async function releasesPage({ draw, route, read, call, set }) {
  const show = route.query.get('show') ?? '', id = route.query.get('id'), page = Number(route.query.get('page')) || 0;
  const head = { title: 'Releases', sub: 'What each release did to the game', right: pick('Show', 'show', SHOW, show) }, d = await read(`/admin/api/releases/all?show=${show}&page=${page}`, head);
  if (!d) return;
  const chosen = id ?? (d.list[0] && keyOf(d.list[0])), r = chosen ? await call(`/admin/api/releases/one?id=${encodeURIComponent(chosen)}&with=${encodeURIComponent(route.query.get('with') ?? '')}`) : null;
  const all = d.speed.length ? daysOf(d.speed[0].day, d.speed.at(-1).day) : [], speed = new Map(d.speed.map((s) => [s.day, s.fps])), marks = new Map();
  for (const x of d.releases) { const at = all.indexOf(dayOf(x.at)); if (at >= 0) marks.set(at, { at, text: dayName(all[at]) }); }
  const row = (c) => `<li class="${c.kind === 'release' ? '' : 'values'}"><a href="${esc(set({ id: keyOf(c), with: '' }))}"${keyOf(c) === chosen ? ' aria-current="true"' : ''}><b>${esc(nameOf(c))}</b>${d.live[c.kind] === c.id ? ` ${chip('Live', 'good')}` : ''}<small><span>${esc(c.kind === 'release' ? 'code' : c.note || 'values')}</span><span>${esc(when(c.at, { time: true }))}</span></small>${chip(...c.word)}</a></li>`;
  draw(head, d.list.length ? `<div class="grid split3${id ? ' picked' : ''}"><div class="s4 stackcol">${card('All releases', 'Code and published values', `<ol class="road">${d.list.map(row).join('')}</ol>${page || d.more ? `<div class="pager">${page ? `<a class="btn" href="${esc(set({ page: page - 1 || '', id: '' }))}">Newer</a>` : ''}${d.more ? `<a class="btn" href="${esc(set({ page: page + 1, id: '' }))}">Older</a>` : ''}</div>` : ''}`)}</div>
    <div class="s8 stackcol">${r?.ok ? detail(r.data, d.list, set) : `<section class="card">${nothing('This release could not be read')}</section>`}</div></div>
    ${card('Speed on all phones, with every release', 'Frames a second in battles, per day', all.length > 1 ? lines(all.map(dayName), [{ name: 'All phones', tone: 'blue', values: all.map((x) => speed.get(x) ?? null) }], { h: 200, marks: [...marks.values()], format: (v) => some(v, 0), label: 'Frames a second per day' }) : nothing('Not measured on enough days yet'))}`
    : `<section class="card">${nothing('No release yet', 'The first one is noted when a server starts with a version.')}</section>`);
}
