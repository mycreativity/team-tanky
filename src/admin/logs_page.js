// Logs (#464, A12 and A12b): what the server saw, line by line, and what went wrong on the phones of players. No line holds a player.
import { button, card, change, chip, dayName, esc, hrefOf, icon, bars, csv, kpi, legend, meters, nothing, pick, plural, saveFile, share, some, table, when, whole } from './kit.js';
import { askWhy } from './publish_dialog.js';
import { deviceName } from './speed_table.js';
import { shortPhone } from './speed_numbers.js';

const DAYS = [['1', 'Today'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
const GRADE = { info: ['Info', ''], warning: ['Warning', 'warn'], error: ['Error', 'bad'] };
const ISSUES = 'https://git.home.mycreativity.nl/mycreativity/team-tanky/issues/new';
const time = (at) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date(at));
const dayTime = (at, days) => (days === '1' ? time(at) : `${dayName(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(at)))} ${time(at)}`);
const parts = (on) => `<nav class="tabs" aria-label="Part of Logs"><a href="#logs"${on ? '' : ' aria-current="page"'}>Server</a><a href="#logs/crashes"${on ? ' aria-current="page"' : ''}>App crashes</a></nav>`;
const issue = (title, body) => `<a class="btn go wide" target="_blank" rel="noopener" href="${esc(`${ISSUES}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`)}">Make an issue of it</a>`;
const code = (b) => b.slice(0, 5);

export function logsPage(ctx) { return ctx.route.part === 'crashes' ? crashes(ctx) : lines(ctx); }

/** One line opened: what is known of it, how often it comes, and what is around it. */
function lineHtml(l, { days, close }) {
  const [name, tone] = GRADE[l.level], again = l.often.n > 1 ? `${plural(l.often.n, 'time')} that day${l.often.early > 1 ? `, ${l.often.early === l.often.lines ? 'all' : some(l.often.early)} of them within 10 minutes of the restart at ${time(l.started).slice(0, 5)}` : ''}` : 'Only this time that day';
  const rows = [['Time', `${dayTime(l.at, '30')}`], l.battle && ['Battle', l.battle], ...l.phones.map((p) => ['Phone', `${deviceName(p.device ?? {})}, side ${p.side + 1}`]), l.release && ['Release', l.release], l.data.place && ['Place', l.data.place], ['Kept until', when(l.until)]].filter(Boolean);
  const around = l.around.map((x) => `${time(x.at)} ${x.text}`);
  return `<div class="top">${chip(name, tone)}<a class="iconbtn" href="${esc(close)}" aria-label="Close this line">${icon('close', 20)}</a></div><h2>${esc(l.text)}</h2>
    <dl class="facts2">${rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd class="mono">${esc(b)}</dd>`).join('')}</dl>
    <h3>How often</h3><p class="soft">${esc(again)}</p><h3>${l.battle ? 'This battle' : 'Around it'}</h3><pre class="mono around">${l.around.map((x, i) => `<span${x.id === l.id ? ' class="me"' : ''}>${esc(around[i])}</span>`).join('\n')}</pre>
    <div class="acts col">${l.game ? `<a class="btn" href="${esc(hrefOf('battles/all', { days: days === '1' ? '7' : days, vs: 'all', battle: l.game }))}">${icon('battles', 18)}This battle</a>` : ''}${issue(l.text, `From the log of the server.\n\n${rows.map(([a, b]) => `- ${a}: ${b}`).join('\n')}\n\n${again}.\n\n\`\`\`\n${around.join('\n')}\n\`\`\``)}</div>`;
}

async function lines({ draw, route, read, call, set, alive, wrap, toast, again }) {
  const q = route.query, get = (k) => q.get(k) ?? '', days = DAYS.some(([d]) => d === get('days')) ? get('days') : '1', live = get('live') === '1', find = get('find'), id = get('id');
  const params = new URLSearchParams({ days }); for (const k of ['grade', 'part', 'release', 'find', 'battle']) if (get(k)) params.set(k, get(k));
  const head = { title: 'Logs', sub: 'What the server saw, line by line', right: '' };
  const [d, one] = await Promise.all([read(`/admin/api/logs/list?${params}`, head), id ? call(`/admin/api/logs/one?id=${encodeURIComponent(id)}`) : null]);
  if (!d) return;
  head.right = `${parts(false)}${pick('Period', 'days', DAYS, days)}<a class="switch${live ? ' on' : ''}" role="switch" aria-checked="${live}" href="${esc(set({ live: live ? '' : '1' }))}"><i></i>Live</a>${button('Download', { id: 'down', ic: 'download' })}`;
  const n = days === '1' ? 48 : days === '7' ? 56 : 30, at = (i) => new Date(Date.parse(d.start) + i * d.step * 1000), of = new Map(d.bars.map((b) => [b.i, b]));
  const names = Array.from({ length: n }, (_, i) => (days === '1' ? time(at(i)).slice(0, 5) : dayName(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(at(i).getTime() + 3600000)))));
  const col = (k) => names.map((_, i) => of.get(i)?.[k] ?? 0), typing = document.activeElement?.id === 'q' ? document.activeElement.selectionStart : null;
  const row = (l) => { const [name, tone] = GRADE[l.level]; return { href: set({ id: l.id }), on: String(l.id) === id, cells: [`<span class="mono">${esc(dayTime(l.at, days))}</span>`, chip(name, tone), `<span class="soft">${esc(l.part)}</span>`, `<b class="say">${esc(l.text)}</b>`, l.battle ? `<a class="mono" href="${esc(set({ battle: l.battle, id: '' }))}" title="Every line of this battle">${esc(code(l.battle))}</a>` : ''] }; };
  const list = (rows) => table([['Time'], ['Level'], ['Part'], ['What happened'], ['Battle']], rows.map(row), { cls: 'log' });
  if (!draw(head, `<div class="bar2"><span class="field" style="flex:0 1 420px">${icon('search', 16)}<input type="search" id="q" placeholder="Search text or battle ( / )" aria-label="Search text or battle" value="${esc(find)}"></span>
      ${pick('Level', 'grade', [['', 'All'], ['warning', 'Warnings and errors'], ['error', 'Errors']], get('grade'))}${pick('Part', 'part', [['', 'All'], ...d.parts.map((p) => [p, p])], get('part'))}${pick('Release', 'release', [['', 'All'], ...d.releases.map((r) => [r, r])], get('release'))}
      ${get('battle') ? `<a class="chip" href="${esc(set({ battle: '' }))}">Battle ${esc(code(get('battle')))} ${icon('close', 14)}</a>` : ''}<span class="soft" id="sums">${esc(`${plural(d.total, 'line')}, ${plural(d.errors, 'error')}`)}</span></div>
    ${card('', '', bars(names, [{ tone: 'blue', name: 'Info', values: col('info') }, { tone: 'amber', name: 'Warnings', values: col('warning') }, { tone: 'red', name: 'Errors', values: col('error') }], { h: 170, most: 7, label: 'Lines over time' }))}
    <div class="grid split2${id ? ' picked' : ''}"><div class="${id ? 's8' : 's12'}">${card('', '', d.lines.length ? `<div id="lines">${list(d.lines)}</div>${d.more ? `<p class="more">${button('Older lines', { id: 'older' })}</p>` : ''}` : nothing(d.total ? 'No line with these choices' : 'No lines yet', 'The server writes here what it does. Lines go after 30 days.'))}</div>
    ${id ? `<div class="s4">${card('', '', one?.ok ? lineHtml(one.data, { days, close: set({ id: '' }) }) : nothing('This line is gone', 'Lines are kept for 30 days.'), { cls: 'line1' })}</div>` : ''}</div>
    <p class="dim">No line holds a name, a player id or an address. The code of a battle goes with its line after 30 days.</p>`)) return;
  const $ = (x) => wrap.querySelector(`#${x}`), input = $('q');
  if (typing !== null) { input.focus(); input.setSelectionRange(typing, typing); }
  let wait = 0;
  input.oninput = () => { clearTimeout(wait); wait = setTimeout(() => { if (alive()) location.hash = set({ find: input.value.trim(), id: '' }); }, 350); };
  let last = d.lines.at(-1)?.id, all = d.lines;
  if ($('older')) $('older').onclick = async () => { const r = await call(`/admin/api/logs/list?${params}&before=${last}`); if (!alive()) return; if (!r.ok) { toast('Not read. Try again.'); return; } all = [...all, ...r.data.lines]; last = all.at(-1).id; $('lines').innerHTML = list(all); $('older').hidden = !r.data.more; };
  $('down').onclick = async () => { const r = await call(`/admin/api/logs/list?${params}&all`); if (!r.ok) { toast('Not read. Try again.'); return; } saveFile('logs.csv', 'text/csv', csv([['time', 'level', 'part', 'text', 'battle', 'release'], ...r.data.lines.map((l) => [l.at, l.level, l.part, l.text, l.battle, l.release])])); if (r.data.more) toast(`The newest ${whole(r.data.lines.length)} lines`); };
  const next = () => setTimeout(() => { if (!alive()) return; if (document.hidden || document.activeElement?.id === 'q' || all.length > d.lines.length) next(); else again(); }, 5000);
  if (live) next();
}

const KIND = { picture: 'Picture lost: the graphics chip stopped', closed: 'Closed by the phone', script: 'Script error', file: 'A file did not load' };
const AT = { battle: 'in a battle', hangar: 'in the hangar', start: 'at the start' };
const STEP = { open: 'the app opened', hangar: 'in the hangar', battle: 'a battle', away: 'put away', back: 'back on the screen', script: 'script error', picture: 'picture lost', file: 'a file did not load' };
export const crashTitle = (r) => (r.kind === 'closed' ? `${KIND.closed} ${AT[r.where]}` : r.kind === 'script' ? `${KIND.script} ${AT[r.where]}` : KIND[r.kind] ?? 'A crash');
const crashSub = (r) => (r.kind === 'script' ? `${r.error ?? 'Error'}${r.places?.[0] ? `, ${r.places[0]}` : ''}` : r.kind === 'file' ? r.file ?? '' : '');

async function crashes({ draw, route, read, set, wrap, again, act }) {
  const q = route.query, days = q.get('days') === '7' ? '7' : '30', phone = q.get('phone') ?? '', release = q.get('release') ?? '', params = new URLSearchParams({ days, ...(phone && { phone }), ...(release && { release }) });
  const head = { title: 'Logs', sub: 'What went wrong on the phones of players', right: parts(true) };
  const d = await read(`/admin/api/crashes/all?${params}`, head);
  if (!d) return;
  head.right = `${parts(true)}${pick('Period', 'days', DAYS.slice(1), days)}${pick('Platform', 'phone', [['', 'All'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android']], phone)}${pick('Release', 'release', [['', 'All'], ...d.releases.map((r) => [r, r])], release)}`;
  const filtered = phone || release, good = { n: Math.max(0, d.opens.now - d.bad), of: d.opens.now }, was = { n: Math.max(0, d.opens.before - d.badBefore), of: d.opens.before };
  const fresh = d.kinds.filter((k) => Date.now() - Date.parse(k.first) < 3 * 86400000), at = d.kinds.find((k) => k.cause === q.get('cause')) ?? d.kinds[0];
  const top = Math.max(1, ...d.phones.map((p) => p.n));
  const r = at?.record;
  if (!draw(head, `<div class="kpis">${kpi({ label: 'Sessions without a crash', value: filtered || !good.of ? '-' : share(good), delta: filtered ? null : change(good, was, { points: true }), sub: filtered ? 'only for all phones together' : good.of ? `${whole(good.n)} of ${whole(good.of)}` : 'none counted yet' })}
      ${kpi({ label: 'Crashes', value: whole(d.crashes), delta: d.before === null ? null : change(d.crashes, d.before, { better: -1 }), sub: `in ${days} days` })}${kpi({ label: 'Battles broken off', value: whole(d.broke), sub: d.battles ? `of ${plural(d.battles, 'battle')}` : 'no battles' })}
      ${kpi({ label: 'Kinds', value: whole(d.kinds.length), delta: fresh.length ? [`${fresh.length} new`, 'warn'] : null, sub: fresh.length ? 'in the last 3 days' : 'none new in 3 days' })}${kpi({ label: 'Solved', value: whole(d.solved), sub: `in ${days} days` })}</div>
    <div class="grid"><div class="s8">${card('Crashes per day', '', legend([['Picture lost', 'red'], ['Closed by the phone', 'amber'], ['Other', 'violet']]) + bars(d.days.map((x) => dayName(x.day)), [{ tone: 'red', name: 'Picture lost', values: d.days.map((x) => x.picture) }, { tone: 'amber', name: 'Closed by the phone', values: d.days.map((x) => x.closed) }, { tone: 'violet', name: 'Other', values: d.days.map((x) => x.other) }], { label: 'Crashes per day', marks: [...new Map(d.marks.map((m) => [m.day, { at: d.days.findIndex((x) => x.day === m.day), text: `Release ${m.id}` }])).values()].filter((m) => m.at >= 0).slice(-3) }))}</div>
    <div class="s4">${card('Which phones', plural(d.crashes, 'crash', 'crashes'), d.phones.length ? meters(d.phones.map((p, i) => ({ label: shortPhone(p.device), n: p.n, of: top, value: p.battles ? `${p.n}, in ${plural(p.battles, 'battle')}` : whole(p.n), tone: i ? 'blue' : 'red' })), { cls: 'tall' }) : nothing('No crash', 'Nothing was reported.'))}</div>
    <div class="s8">${card('What goes wrong', '', d.kinds.length ? table([['What'], ['Times', 'r'], ['Broke off', 'r'], ['Since release'], ['']], d.kinds.map((k) => ({ href: set({ cause: k.cause }), on: k === at, cells: [`<b>${esc(crashTitle(k.record))}</b><small>${esc([crashSub(k.record), `Mostly on the ${shortPhone(k.device ?? {})}`].filter(Boolean).join('. '))}</small>`, whole(k.n), whole(k.broke), `<span class="mono">${esc(k.since ?? '-')}</span>`, k.solved ? chip('Solved', 'good') : fresh.includes(k) ? chip('New', 'warn') : ''] }))) : nothing('Nothing went wrong', d.opens.now ? 'No crash with these choices.' : 'Apps report from this release on.'))}</div>
    <div class="s4">${r ? card(crashTitle(r), at.broke ? `It ended the battle ${plural(at.broke, 'time')} of the ${at.n}` : 'It broke off no battle', `<dl class="facts2">${[['First seen', when(at.first, { time: true })], ['Last seen', when(at.last, { time: true })], ['Phone', deviceName(r.device ?? {})], ['Setting', [r.preset, r.units !== undefined && plural(r.units, 'unit')].filter(Boolean).join(', ') || '-'], ...(r.places ?? []).map((p, i) => [i ? '' : 'Place', p]), ...(r.file ? [['File', r.file]] : [])].map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
      ${r.steps?.length ? `<h3>Just before it</h3><pre class="mono around">${esc(r.steps.map((s) => `${s.s ? `${s.s} s before` : 'then'}  ${STEP[s.what] ?? s.what}`).join('\n'))}</pre>` : '<p class="soft">What came just before is not known: the phone closed the app.</p>'}
      <div class="acts two">${at.battles?.length ? `<a class="btn" href="${esc(hrefOf('logs', { days: '30', battle: at.battles[0] }))}">${icon('logs', 18)}See its last battle</a>` : ''}${button(at.solved ? 'Open again' : 'Solved', { id: 'solve', ic: 'check' })}</div>
      <div class="acts col">${issue(crashTitle(r), `From the crash reports of the app.\n\n- Times: ${at.n} in ${days} days, ${at.broke} broke off a battle\n- First seen: ${at.first}, release ${at.since ?? '?'}\n- Last seen: ${at.last}\n- Mostly on: ${deviceName(at.device ?? {})}\n- ${crashSub(r) || 'No more is known'}\n${(r.places ?? []).map((p) => `- ${p}`).join('\n')}`)}</div>`) : ''}</div></div>
    <p class="dim">The same crash is counted as one line, so one broken phone does not fill the list. An app that was put away in a battle and closed later is not seen.</p>`)) return;
  const b = wrap.querySelector('#solve');
  if (b) b.onclick = () => askWhy(wrap, { title: at.solved ? 'Open it again' : 'Is this solved?', text: at.solved ? `"${crashTitle(r)}" is on the list again.` : `"${crashTitle(r)}" opens again by itself when it comes back.`, go: at.solved ? 'Open again' : 'Solved', run: async (reason) => { const wrong = await act({ do: 'mark', subject: `crash:${at.cause}`, state: at.solved ? null : 'solved', title: crashTitle(r), reason }); if (!wrong) again(); return wrong; } });
}
