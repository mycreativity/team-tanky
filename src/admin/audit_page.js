// Change log (#465, A13): everything that was changed, when and why, and how to go back. Lines are never changed or removed.
import { cleanOldDiff, migrateDiff } from '../sim/rules_diff.js';
import { unitName } from '../ui/names.js';
import { PERIOD, button, card, chip, csv, enough, esc, hrefOf, icon, nothing, pick, plural, saveFile, share, tabs, when, whole } from './kit.js';
import { insights } from './insights.js';
import { progressChanges } from './progress_page.js';
import { nameOf } from './releases_page.js';
import { DEFAULTS, rulesChanges } from './rules_page.js';

const TABS = [['', 'Everything'], ['rules', 'Rules'], ['progress', 'Progress'], ['controls', 'Controls'], ['players', 'Players'], ['releases', 'Releases']];
const ICON = { rules: 'rules', progress: 'progress', release: 'releases', mark: 'alerts', alerts: 'alerts', control: 'controls', player: 'players' };
const day = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Amsterdam', day: 'numeric', month: 'short' }).format(new Date(iso));

const CONTROL = { wait: 'Computer steps in', cap: 'Most battles at once', logs: 'Logs and crash reports', closed: 'The game', message: 'Message to players', off: 'Units that are off', ai: 'Play against the computer', oldest: 'Oldest version that may play' };
const SAID = { // of #480
  closed: (v) => (!v ? 'open' : v.at ? `closed, open again at about ${when(v.at, { time: true })}` : 'closed'), message: (v) => (!v ? 'none' : `"${v.text}"${v.from ? `, from ${when(v.from, { time: true })}` : ''}${v.until ? `, until ${when(v.until, { time: true })}` : ''}`),
  off: (v) => (v?.length ? v.map(unitName).join(', ') : 'none'), oldest: (v) => v ?? 'any',
};
export const controlText = (k, v) => (SAID[k] ? SAID[k](v) : k === 'wait' ? `after ${v} s` : k === 'cap' ? (v === null ? 'no limit' : String(v)) : v ? 'on' : 'off');
/** A line in words: [title, what stands on the right]. */
export function wordsOf(l) {
  const d = l.data ?? {};
  if (['release', 'rules', 'progress'].includes(l.kind)) return [nameOf(l), l.kind === 'release' ? l.id : plural(l.parts ?? 0, 'value')];
  if (l.what === 'mark') return [`${l.subject.startsWith('crash:') ? 'Crash' : 'Alert'} ${d.state === 'open' ? 'opened again' : d.state}: ${d.title || l.subject}`, d.until ? `until ${day(d.until)}` : ''];
  if (l.what === 'alerts') { const n = Object.keys(d.rules ?? {}).length; return ['Limits of the alerts', plural(n, 'rule')]; }
  if (l.what === 'control') { const [k, v] = Object.entries(d)[0] ?? []; return [k ? `${CONTROL[k] ?? k}: ${controlText(k, v.to)}` : 'Controls', '']; }
  if (l.what?.startsWith('player.')) {
    const [name, right] = { 'player.points': ['Points or parts corrected', d.rp && d.rp.from !== d.rp.to ? `${whole(d.rp.from)} to ${whole(d.rp.to)}` : d.parts ? `${whole(d.parts.from)} to ${whole(d.parts.to)} parts` : ''], 'player.name': ['Call sign changed', ''], 'player.download': ['Everything downloaded', ''], 'player.pause': [d.until?.to ? 'Paused' : 'Pause ended', d.until?.to ? `until ${day(d.until.to)}` : ''], 'player.delete': ['Player deleted', ''] }[l.what] ?? [l.what, ''];
    return [l.what === 'player.delete' ? name : `${name}: ${l.name ?? 'a deleted player'}`, right];
  }
  return [`${l.what}${l.name ? `: ${l.name}` : ''}`, ''];
}
/** What an action changed: [name, from, to]. */
export function partsOf(l) {
  const d = l.data ?? {}, say = (r) => (r.on ? `at ${r.limit}` : 'off'), amount = (n) => (typeof n === 'number' ? whole(n) : /^\d{4}-/.test(n ?? '') ? when(n, { time: true }) : n ?? '-');
  if (l.what === 'alerts') return Object.entries(d.rules ?? {}).map(([id, r]) => [id, say(r.from), say(r.to)]);
  if (l.what?.startsWith('player.')) return Object.entries(d).filter(([, v]) => v && v.from !== v.to).map(([k, v]) => [{ rp: 'Rank points', parts: 'Parts', road: 'Parts of the Tour of Duty', name: 'Call sign', until: 'Paused until' }[k] ?? k, amount(v.from), amount(v.to)]);
  if (l.what === 'control') return Object.entries(d).map(([k, v]) => [CONTROL[k] ?? k, controlText(k, v.from), controlText(k, v.to)]);
  return [];
}
const diffs = (list) => (list.length ? `<ul class="diffs tall">${list.map((c) => `<li>${c.pic ?? '<span></span>'}<span><b>${esc(c.title)}</b><small>${esc(c.sub)}</small></span><span class="soft">${esc(c.from)}</span>${icon('right', 16)}<span class="to">${esc(c.to)}</span><span class="d">${esc(c.by)}</span></li>`).join('')}</ul>` : '<p class="soft">No value is different from the version before it.</p>');

/** What a version of the rules did to the units it changed: in the battles on it, against those on the version before. */
function did(d, kinds) {
  const n = d.after.length, a = insights(d.after), b = insights(d.before), unit = (i, k) => i.units.find((u) => u.kind === k), so = n < d.report ? ' so far' : '';
  const rows = kinds.slice(0, 4).flatMap((k) => { const x = unit(b, k), y = unit(a, k); return y || x ? [[`Won with the ${(y ?? x).name}`, { n: x?.won ?? 0, of: x?.winSides ?? 0 }, { n: y?.won ?? 0, of: y?.winSides ?? 0 }], [`${(y ?? x).name} lost, of those bought`, { n: x?.lost ?? 0, of: x?.boughtKnownLost ?? 0 }, { n: y?.lost ?? 0, of: y?.boughtKnownLost ?? 0 }]] : []; });
  return `<h3>What it did</h3><p class="soft">${n < d.report ? `${n} of the ${d.report} battles for the report are played` : `Over the last ${plural(n, 'battle')} on it`}</p><span class="bar"><i class="accent" style="width:${Math.min(100, 100 * n / d.report)}%"></i></span>
    ${rows.length ? `<dl class="before">${rows.map(([name, x, y]) => `<dt>${esc(name)}</dt><dd class="soft">${share(x)}</dd><dd><b>${share(y)}${enough(y) ? so : ''}</b></dd>`).join('')}</dl>` : ''}`;
}
function detail(d, set) {
  const top = (title) => `<header><div><h2>${esc(title)}</h2><p>${esc(when(d.at, { time: true }))}, from the control room</p></div><a class="iconbtn onlyphone" href="${esc(set({ id: '' }))}" aria-label="Back to the list">${icon('close', 20)}</a></header><div class="why"><small>Why</small><p>${esc(d.note || 'No reason given')}</p></div>`;
  if (d.kind === 'action') { const [title] = wordsOf(d), parts = partsOf(d); return `${top(title)}${parts.length ? diffs(parts.map(([t, from, to]) => ({ title: t, sub: '', from, to, by: '' }))) : ''}${d.player && d.name ? `<div class="acts col"><a class="btn" href="${esc(hrefOf('players/one', { player: d.player }))}">Open the player</a></div>` : ''}`; }
  const rules = d.kind === 'rules', clean = (diff, scale) => (rules ? cleanOldDiff(migrateDiff(diff, scale), DEFAULTS).diff : diff), list = (rules ? rulesChanges : progressChanges)(clean(d.was.diff, d.was.scale), clean(d.diff, d.scale));
  const page = rules ? 'rules' : 'progress', to = (n) => hrefOf(page, { load: n, ask: 1 });
  return `${top(nameOf(d))}${diffs(list)}${rules ? did(d, [...new Set(list.map((c) => c.unit).filter(Boolean))]) : ''}<p><a class="link" href="${esc(hrefOf('releases', { id: `${d.kind}:${d.id}` }))}">The game before and after it</a></p>
    <div class="acts col"><a class="btn" href="${esc(hrefOf(page, { load: d.id }))}">${icon(page, 18)}Load these values in ${rules ? 'Rules' : 'Progress'}</a>${d.live ? `<a class="btn" href="${esc(to(d.was.id))}">${icon('undo', 18)}Go back to ${d.was.id ? `version ${d.was.id}` : 'the defaults'}</a>` : `<a class="btn" href="${esc(to(d.id))}">${icon('undo', 18)}Go back to version ${d.id}</a>`}</div>
    <div class="danger"><a class="btn danger" href="${esc(to(0))}">Publish the defaults</a><span class="soft">Live for everybody.<br>Asks to confirm</span></div>`;
}

export async function auditPage({ draw, route, read, call, set, wrap, toast }) {
  const get = (k) => route.query.get(k) ?? '', tab = TABS.some(([t]) => t === get('tab')) ? get('tab') : '', days = PERIOD.some(([d]) => String(d) === get('days')) ? get('days') : '30', page = Number(get('page')) || 0, id = get('id');
  const head = { title: 'Change log', sub: 'Everything that was changed, when, why, and how to go back', right: `${pick('Period', 'days', PERIOD, days)}${button('Download', { id: 'down', ic: 'download' })}` };
  const search = `days=${days}&tab=${tab}`, d = await read(`/admin/api/changes/all?${search}&page=${page}`, head);
  if (!d) return;
  const keyOf = (l) => (l.what ? `action:${l.id}` : `${l.kind}:${l.id}`), href = (l) => (l.kind === 'release' ? hrefOf('releases', { id: keyOf(l) }) : set({ id: keyOf(l) })), first = d.lines.find((l) => l.kind !== 'release'), chosen = id || (first && keyOf(first));
  const one = chosen ? await call(`/admin/api/changes/one?id=${encodeURIComponent(chosen)}`) : null;
  const row = (l) => { const [title, right] = wordsOf(l); return `<li><a href="${esc(href(l))}"${keyOf(l) === chosen ? ' aria-current="true"' : ''}>${icon(ICON[l.kind] ?? 'audit', 22)}<span><b>${esc(title)}</b>${!l.what && d.live[l.kind] === l.id ? ` ${chip('Live', 'good')}` : ''}<small class="t">${esc(l.kind === 'release' ? 'First start of this version' : l.note || 'No reason given')}</small><small>${esc(when(l.at, { time: true }))}</small></span><b>${esc(right)}</b>${icon('right', 18)}</a></li>`; };
  if (!draw(head, `${tabs(TABS.map(([t, name]) => [hrefOf('audit', { days: days === '30' ? '' : days, tab: t }), name, t === tab]), 'Kind of change')}
    <div class="grid split2${id ? ' picked' : ''}"><div class="s7 stackcol"><section class="card lined">${d.lines.length ? `<ul class="audit">${d.lines.map(row).join('')}</ul>${page || d.more ? `<div class="pager">${page ? `<a class="btn" href="${esc(set({ page: page - 1 || '', id: '' }))}">Newer</a>` : ''}${d.more ? `<a class="btn" href="${esc(set({ page: page + 1, id: '' }))}">Older</a>` : ''}</div>` : ''}` : nothing('Nothing was changed in this period', 'Choose a longer period.')}</section></div>
      <div class="s5 stackcol"><section class="card">${one?.ok ? detail(one.data, set) : nothing(chosen ? 'This line could not be read' : 'Choose a line', '')}</section></div></div>
    <p class="soft locked">${icon('lock', 18)}Lines cannot be changed or removed. They stay as long as the game exists; only the name of a deleted player is taken out.</p>`)) return;
  wrap.querySelector('#down').onclick = async () => {
    const r = await call(`/admin/api/changes/all?${search}&all`);
    if (!r.ok) { toast('The change log could not be read'); return; }
    saveFile(`change-log-${new Date().toISOString().slice(0, 10)}.csv`, 'text/csv', csv([['Time', 'What', 'Why', 'How much'], ...r.data.lines.map((l) => { const [title, right] = wordsOf(l); return [l.at, title, l.note ?? '', right]; })]));
  };
}
