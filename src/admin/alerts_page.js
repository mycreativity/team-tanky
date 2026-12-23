// Alerts (#465, A07): what is outside its normal range and since when, and what is checked. The check itself: server/alerts.js.
import { button, card, chip, dayName, esc, icon, lines, nothing, plural, some, when } from './kit.js';
import { askWhy } from './publish_dialog.js';

const longDay = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'long' }).format(new Date(iso));
const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Amsterdam' }).format(new Date(iso));
/** "2 h ago", or the day. */
export const ago = (iso, now = Date.now()) => { const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : when(iso, { now }); };
const GO = { Speed: 'Open Speed', Balance: 'Open Balance', Battles: 'See the battles', Players: 'Open the player', Logs: 'See the errors' };
const ended = (a) => (a.until ? `Muted by you until ${longDay(a.until)}` : a.how === 'solved' ? `Solved by you, ${longDay(a.closed)}` : `Over by itself, ${longDay(a.closed)}`);

/** The line of an alert with its normal range; what is outside it gets a dot. */
export function lineHtml(l, changes) {
  const marks = new Map(), n = l.days.length, band = l.high === null ? null : { low: l.days.map(() => l.low), high: l.days.map(() => l.high) };
  for (const c of changes) { const at = l.days.indexOf(dayOf(c.at)); if (at >= 0) marks.set(at, { at, text: c.kind === 'release' ? `Release ${c.id}` : `${c.kind === 'rules' ? 'Rules' : 'Progress'} ${c.id}` }); }
  return lines(l.days.map(dayName), [{ name: l.what, tone: 'blue', values: l.values }], { h: 300, most: 5, band, bandText: band ? 'Normal range' : '', floor: l.unit === 'fps' ? { at: l.low, text: `The floor: ${l.low} fps` } : null,
    odd: (v) => (l.bad === 'high' ? v > l.high : l.bad === 'low' && v < l.low), marks: [...marks.values()].slice(-3), format: (v) => `${some(v, v < 10 && l.unit !== '%' ? 1 : 0)}${l.unit === '%' ? '%' : ''}`, label: l.what });
}
function detail(a, changes) {
  return `<header><div><h2>${esc(a.title)}</h2><p>${esc(a.line?.what ?? a.text)}</p></div><a class="iconbtn onlyphone" href="#alerts" aria-label="Back to the list">${icon('close', 20)}</a></header>${a.line ? lineHtml(a.line, changes) : ''}
    <h3>What we know</h3><ul class="know">${[a.line ? a.text : null, ...a.facts].filter(Boolean).map((f) => `<li>${esc(f)}</li>`).join('') || '<li>Nothing more than this.</li>'}</ul>
    <div class="acts line"><a class="btn go" href="${esc(a.to)}">${a.count ? `See the ${plural(a.count, 'battle')}` : GO[a.rule === 'fewer' ? '' : a.area] ?? 'Open Players'}</a>${a.area === 'Logs' ? '' : `<a class="btn" href="#logs?days=7">${icon('logs', 18)}See the logs</a>`}
      ${a.until || a.closed ? a.how === 'gone' && !a.until ? '' : button(a.until ? 'Listen again' : 'Open it again', { attrs: 'data-mark="" data-days=""' }) : `${button('Mute for a week', { attrs: 'data-mark="muted"' })}<span class="left"></span>${button('Solved', { ic: 'check', attrs: 'data-mark="solved"' })}`}</div>`;
}

export async function alertsPage({ draw, route, read, wrap, act, call, again, toast, count, set, alive }) {
  const head = { title: 'Alerts', sub: 'What is outside its normal range, and since when', right: '' }, d = await read('/admin/api/alerts/all', head);
  if (!d) return;
  count('alerts', d.open.length);
  const id = route.query.get('of'), all = [...d.open, ...d.rest], one = all.find((a) => a.subject === id) ?? d.open[0] ?? null;
  head.right = `${chip(d.checked ? `Last check ${when(d.checked, { time: true })}` : 'Not checked yet', d.checked && Date.now() - Date.parse(d.checked) < 2 * 3600000 ? 'good' : 'warn', true)}${button('Check now', { id: 'check', ic: 'refresh' })}`;
  if (!draw(head, `<div class="grid split3${id && one ? ' picked' : ''}"><div class="s4 stackcol"><section class="card"><header><div><h2>Open</h2><p>${plural(d.open.length, 'alert')}</p></div></header>
      ${d.open.length ? `<ul class="needs own">${d.open.map((a) => `<li class="${a.tone}"><a href="${esc(set({ of: a.subject }))}"${a === one ? ' aria-current="true"' : ''}><span><b>${esc(a.title)}</b><small>${esc(a.text)}</small><small class="ends"><b>${esc(a.area)}</b><span>${esc(ago(a.opened))}</span></small></span></a></li>`).join('')}</ul>` : nothing(d.checked ? 'Nothing stands out' : 'The first check comes within a few minutes', d.checked ? 'Everything is in its normal range, or there is too little to judge.' : '', { ic: d.checked ? 'check' : 'info', tone: d.checked ? 'good' : '' })}
      ${d.rest.length ? `<h3>Over or muted this month</h3><ul class="over">${d.rest.map((a) => `<li><span class="goodtext">${icon(a.until ? 'pause' : 'check', 20)}</span><a href="${esc(set({ of: a.subject }))}"${a === one ? ' aria-current="true"' : ''}><b>${esc(a.title)}</b><small>${esc(ended(a))}</small></a></li>`).join('')}</ul>` : ''}</section></div>
    <div class="s8"><section class="card alert">${one ? detail(one, d.changes) : nothing('No alert is open')}</section></div></div>
    ${card('What is checked', 'Every hour, by fixed rules. A rule waits until there is enough to judge', `<ul class="checks">${d.rules.map((r) => `<li><span><b>${esc(r.name)}</b><small>Speaks at: ${esc(r.says)}</small></span><button type="button" class="switch${r.on ? ' on' : ''}" role="switch" aria-checked="${r.on}" aria-label="${esc(r.name)}" data-rule="${r.id}"><i></i></button></li>`).join('')}</ul>`, { right: '<button type="button" class="link" id="limits">Change the limits</button>' })}`)) return;

  wrap.querySelector('#check').onclick = async (e) => {
    const b = e.currentTarget;
    b.disabled = true; b.querySelector('span').textContent = 'Checking';
    const r = await call('/admin/api/act', { method: 'POST', body: JSON.stringify({ do: 'check' }) });
    if (!alive()) return;
    toast(r.ok && r.data.ok ? 'Checked just now' : 'The check did not work: look in the logs');
    again();
  };
  const change = (rules, title, text, body, collect) => askWhy(wrap, { title, text, body, go: 'Change it', run: async (reason, form) => { const wrong = await act({ do: 'alerts', reason, rules: collect ? collect(form) : rules }); if (!wrong) again(); return wrong; } });
  for (const b of wrap.querySelectorAll('[data-rule]')) b.onclick = () => { const r = d.rules.find((x) => x.id === b.dataset.rule); change({ [r.id]: { on: !r.on, limit: r.limit } }, `${r.on ? 'Stop' : 'Start'} checking: ${r.name}`, 'It counts from the next check, within the hour.'); };
  wrap.querySelector('#limits').onclick = () => change(null, 'The limits', 'They count from the next check, within the hour.', `<div class="limits">${d.rules.map((r) => `<label>${esc(r.name)}<span>${esc(r.says.replace(/\d+/, 'N').replace(/over \d+/, 'over 50 + N').replace('under N', r.id === 'unit' ? 'under 50 - N' : 'under N'))}, ${r.min} to ${r.max}</span><input class="num" type="number" min="${r.min}" max="${r.max}" step="any" name="${r.id}" value="${r.limit}" required></label>`).join('')}</div>`,
    (form) => Object.fromEntries(d.rules.map((r) => [r.id, { on: r.on, limit: Number(form.elements[r.id].value) }])));
  for (const b of wrap.querySelectorAll('[data-mark]')) b.onclick = () => {
    const state = b.dataset.mark || null, title = state === 'solved' ? 'This is solved' : state ? 'Mute it for a week' : 'Listen to it again';
    askWhy(wrap, { title, text: `${one.title}. ${state === 'solved' ? 'When it is still so after a week it comes back.' : state ? 'It stays in the list below, and speaks again after 7 days.' : 'It is open again.'}`, go: state === 'solved' ? 'Solved' : state ? 'Mute' : 'Open it', run: async (reason) => { const wrong = await act({ do: 'mark', reason, subject: one.subject, title: one.title, state, days: 7 }); if (!wrong) again(); return wrong; } });
  };
}
