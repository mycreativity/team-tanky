// Battles (#463, A04 and A04b): how long they last, how they end, when they are played; and every battle with what happened in it.
import { MONEY_SCALE, RULES } from '../sim/rules.js';
import { formatMoney } from '../ui/money_format.js';
import { structureName, unitName } from '../ui/names.js';
import { rankInfo } from '../journey/data/ranks.js';
import { HOW, lengthBars, longer, marksOf } from './overview_page.js';
import { MIN_JUDGE, PERIOD, WHO, button, card, change, chip, clock, dayName, daysOf, enough, esc, face, hrefOf, icon, kpi, legend, lines, message, nothing, pick, plural, ring, share, table, tabs, unitPic, week, when, whole } from './kit.js';

const TONE = Object.fromEntries(HOW.map(([k, , tone]) => [k, tone])), NAME = Object.fromEntries(HOW.map(([k, name]) => [k, name]));
export const AGAINST = { person: ['Two people', 'blue'], 'stand-in': ['Computer filled in', 'violet'], computer: ['Chose the computer', 'steel'] };
const FILTERS = ['how', 'minute', 'weekday', 'hour', 'player', 'level'], DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const pager = (d, set) => { const from = d.page * d.size, last = from + d.rows.length; return `<div class="pager"><span>${d.total ? `${whole(from + 1)} to ${whole(last)} of ${whole(d.total)}` : ''}</span>${d.page > 0 ? `<a class="btn" href="${esc(set({ page: d.page - 1 || '' }))}">${icon('left', 16)}Previous</a>` : `<button class="btn" disabled>${icon('left', 16)}Previous</button>`}${last < d.total ? `<a class="btn" href="${esc(set({ page: d.page + 1 }))}">Next${icon('right', 16)}</a>` : `<button class="btn" disabled>Next${icon('right', 16)}</button>`}</div>`; };

export async function battlesPage(ctx) {
  const { route, draw, read, set } = ctx, query = route.query, days = Number(query.get('days') ?? 30), vs = query.get('vs') ?? (query.get('player') ? 'all' : 'person'), level = query.get('level') ?? '';
  const list = route.part === 'all', keep = { days: query.get('days'), vs: query.get('vs'), level };
  const head = { title: 'Battles', sub: 'How long battles last, how they end and when they are played' };
  const right = (levels) => tabs([[hrefOf('battles', keep), 'Charts', !list], [hrefOf('battles/all', keep), 'All battles', list]]) + pick('Period', 'days', PERIOD, days) + pick('Level', 'level', [['', 'All'], ...[...new Set([...levels, level])].filter(Boolean).map((l) => [l, l])], level) + pick('Who', 'vs', WHO, vs);
  head.right = right([]);
  const params = new URLSearchParams({ days, vs, ...(level && { level }) });
  if (list) return allBattles(ctx, { head, right, params, days, vs });
  const d = await read(`/admin/api/battles/charts?${params}`, head);
  if (!d) return;
  head.right = right(d.levels.map((l) => l.level));
  const { now, before } = d, all = daysOf(d.period.first, d.period.today), of = new Map(d.days.map((x) => [x.day, x])), per = (k) => all.map((day) => of.get(day)?.[k] ?? null), to = (more) => hrefOf('battles/all', { ...keep, vs, ...more });
  const part = (k, b = now) => ({ n: b[k], of: b.n }), total = d.vs.reduce((a, v) => a + v.n, 0), people = d.vs.find((v) => v.vs === 'person')?.n ?? 0;
  if (!now.n) { draw(head, `<section class="card">${nothing('No battle with these choices', 'Take a longer period or another opponent.')}</section>`); return; }
  draw(head, `${now.n < MIN_JUDGE ? message(`Only ${plural(now.n, 'battle')} with these choices`, 'Too few to judge: you see the numbers themselves.') : ''}<div class="kpis">
    ${kpi({ label: 'Battles', value: whole(now.n), delta: change(now.n, before.n), sub: `${(now.n / days).toFixed(now.n / days < 10 ? 1 : 0)} per day`, vals: per('n').map((n) => n ?? 0), href: to({}) })}
    ${kpi({ label: 'Usual length', value: clock(now.length), delta: longer(now, before), sub: 'half last longer', vals: per('length').filter((v) => v !== null) })}
    ${kpi({ label: 'Ended with an HQ', value: share(part('hq')), delta: change(part('hq'), part('hq', before), { points: true }), sub: `${share(part('time'))} on time`, href: to({ how: 'hq' }) })}
    ${kpi({ label: 'Left early', value: share(part('left')), delta: change(part('left'), part('left', before), { points: true, better: -1 }), sub: d.last3.n ? `${share(part('left', d.last3))} in 3 days` : '', href: to({ how: 'left' }) })}
    ${kpi({ label: 'First extension after', value: clock(now.extension), sub: 'usual start' })}</div>
  <div class="grid"><div class="s6">${card('How long a battle lasts', '', lengthBars(d.lengths, (m) => to({ minute: m })))}</div>
    <div class="s6">${card('Battle length over time', '', legend([['Usual length', 'blue'], ['Half of all battles', 'shade']]) + lines(all.map(dayName), [{ name: 'Usual length', tone: 'blue', values: per('length') }], { band: { low: per('low'), high: per('high') }, scale: [0, 120, 240, 360, 480, 600], format: clock, marks: marksOf(d.changes, all), label: 'Usual length per day' }))}</div>
    <div class="s4">${card('Is each level fair?', '', legend([['Side 1 wins', 'blue'], ['Side 2 wins', 'steel']]) + `<ul class="fair">${d.levels.map((l) => { const won = l.one + l.two, x = { n: l.one, of: won }, p = won ? l.one / won : 0.5, off = enough(x) && Math.abs(p - 0.5) > 0.07; return `<li><a href="${esc(to({ level: l.level }))}"><b>${esc(l.level)}</b><small>${plural(l.n, 'battle')}</small></a><span class="${off ? 'warn' : ''}">${share(x)}</span><span class="split" aria-hidden="true"><i class="${off ? 'amber' : 'blue'}" style="width:${100 * p}%"></i></span><span>${share({ n: l.two, of: won })}</span></li>`; }).join('')}</ul>`)}</div>
    <div class="s4">${card('Who they play against', d.waited.n ? `A person was found within ${Math.round(d.waited.s)} s, usually` : 'Of all battles in this period', `<div class="ringed">${ring(d.vs.map((v) => ({ n: v.n, tone: AGAINST[v.vs][1] })), share({ n: people, of: total }))}<ul class="legend col">${Object.entries(AGAINST).map(([k, [name, tone]]) => { const n = d.vs.find((v) => v.vs === k)?.n ?? 0; return `<li><i class="${tone}"></i><a href="${esc(to({ vs: k }))}"><b>${name}</b><small>${plural(n, 'battle')}, ${share({ n, of: total })}</small></a></li>`; }).join('')}</ul></div>`)}</div>
    <div class="s4">${card('When people play', 'Battles per hour of the week, Dutch time', week(d.hours, (weekday, hour) => to({ weekday, hour })))}</div></div><p class="dim">Every chart opens the battles behind it. Hover a bar for its number.</p>`);
}

async function allBattles(ctx, { head, right, params, days, vs }) {
  const { route, draw, read, set, call } = ctx, query = route.query;
  for (const k of [...FILTERS, 'page']) if (query.get(k)) params.set(k, query.get(k));
  const d = await read(`/admin/api/battles/list?${params}`, head);
  if (!d) return;
  head.right = right(d.rows.map((r) => r.level)); head.sub = `${plural(d.total, 'battle')}, the newest first`;
  const chosen = query.get('battle') ? `battle=${encodeURIComponent(query.get('battle'))}` : query.get('game') ? `game=${encodeURIComponent(query.get('game'))}` : d.rows[0] ? `game=${d.rows[0].id}` : null;
  const one = chosen ? await call(`/admin/api/battles/one?${chosen}`) : null;
  if (!ctx.alive() || one?.status === 401) return;
  const g = one?.ok ? one.data : null, picked = query.get('game') || query.get('battle');
  const side = (r, i) => r.names[i]?.name ?? (r.mode === 'online' ? `Player ${i + 1}` : 'Computer');
  const cell = (r, i) => (r.winner === i ? `<b>${esc(side(r, i))}</b><small class="good">won</small>` : `<span class="soft">${esc(side(r, i))}</span>`);
  const said = { how: (v) => NAME[v], minute: (v) => `${v} to ${Number(v) + 1} minutes`, weekday: (v) => DAYS[v], hour: (v) => `${v}:00 to ${Number(v) + 1}:00`, player: () => `Of ${Object.values(d.rows[0]?.names ?? {}).find((n) => n.id === query.get('player'))?.name ?? 'one player'}` };
  const on = Object.keys(said).filter((k) => query.get(k));
  draw(head, `${on.length ? `<div class="bar2">${on.map((k) => `<a class="chip accent" href="${esc(set({ [k]: '', page: '', game: '' }))}" aria-label="Remove this choice">${esc(said[k](query.get(k)))} ×</a>`).join('')}</div>` : ''}
    <div class="grid split2${picked ? ' picked' : ''}"><div class="s7"><section class="card">${d.rows.length ? table([['Ended'], ['Side 1'], ['Side 2'], ['How'], ['Length']], d.rows.map((r) => ({ href: set({ game: r.id, battle: '' }), on: g?.id === r.id, cells: [esc(when(r.at)), cell(r, 0), cell(r, 1), `<span class="${r.how === 'left' ? 'bad' : ''}">${r.winner === null && r.how !== 'left' ? 'Draw' : NAME[r.how]}</span>`, `<span class="len"><b>${clock(r.seconds)}</b><span class="bar"><i class="${TONE[r.how]}" style="width:${Math.min(100, r.seconds / 6)}%"></i></span></span>`] })), { cls: 'edge two' }) : nothing('No battle with these choices', 'Take a longer period or remove a choice.')}</section>${pager(d, (m) => set({ ...m, game: '', battle: '' }))}</div>
    <div class="s5 one">${g ? battle(g, side, set) : `<section class="card">${nothing(chosen ? 'This battle is not there any more' : 'No battle to show')}</section>`}</div></div>`);
  const copy = ctx.wrap.querySelector('#seed');
  if (copy) copy.onclick = async () => { try { await navigator.clipboard.writeText(String(g.record.seed)); ctx.toast('The seed is copied'); } catch { ctx.toast('The browser refused to copy'); } };
}

function battle(g, side, set) {
  const r = g.record, start = new Date(Date.parse(g.at) - 1000 * (r.duration ?? 0)).toISOString(), row = { names: g.names, mode: r.mode }, name = (i) => side(row, i), k = MONEY_SCALE / (r.moneyScale > 0 ? r.moneyScale : 1);
  const fact = (a, b) => `<div><small>${a}</small><b class="big">${esc(b)}</b></div>`, hq = RULES.structure.hq.hp;
  const col = (i) => {
    const s = r.sides?.[i] ?? {}, p = g.names[i], v = g.speeds.find((x) => x.side === i), bought = Object.entries(s.bought ?? {}).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]), built = Object.entries(s.built ?? {}).filter(([, n]) => n > 0);
    const won = r.winner === i, rows = [['HQ left', Number.isFinite(s.hq) ? `${Math.max(0, Math.min(100, Math.round(100 * s.hq / hq)))}%` : '-'], ['Spent', Number.isFinite(s.spent) ? formatMoney(k * (s.spent + (s.buildSpent ?? 0))) : '-'], ['First extension', Number.isFinite(s.extensionAt) ? clock(s.extensionAt) : 'none'], ['Speed', v ? `${Math.round(v.fps)} fps` : s.player === 'bot' ? '-' : 'not measured']];
    return `<div class="side1"><div class="who">${p ? face(rankInfo(p.rank).portrait, 'm') : `<span class="face m none">${icon(s.player === 'bot' ? 'computer' : 'players', 20)}</span>`}<div>${p ? `<a href="#players/one?player=${esc(p.id)}"><b>${esc(name(i))}</b></a>` : `<b>${esc(name(i))}</b>`}<small class="${won ? 'good' : 'soft'}">Side ${i + 1}, ${won ? 'won' : r.winner === null ? 'draw' : 'lost'}</small></div></div>
      <dl class="rows">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl><small class="soft">Bought and lost</small><ul class="kinds">${bought.map(([u, n]) => `<li>${unitPic(u)}<span>${esc(unitName(u))}</span><small>${n}, ${s.lost?.[u] ?? 0} lost</small></li>`).join('') || '<li class="soft">Nothing</li>'}</ul>${built.length ? `<small class="soft">Built: ${esc(built.map(([b, n]) => `${structureName(b)}${n > 1 ? ` ${n}x` : ''}`).join(', '))}${s.structuresLost ? `; ${s.structuresLost} lost` : ''}</small>` : ''}</div>`;
  };
  const slow = g.speeds.map((v) => { const worst = Array.isArray(v.slow) ? v.slow[0] : null; return `${name(v.side)}: ${v.under30 ? `${v.under30}${worst ? `, the slowest at ${clock(worst.t)} with ${worst.units ?? '?'} units in view` : ''}` : 'none'}.`; }).join(' ');
  return `<section class="card battle"><a class="back narrow" href="${esc(set({ game: '', battle: '' }))}">${icon('left', 16)}All battles</a><header><div><h2 class="h">${esc(name(0))} against ${esc(name(1))}</h2><p>${esc(when(start, { time: true }))} to ${esc(when(g.at, { time: true }).split(' ').at(-1))} on ${esc(r.level)}. ${r.winner === null || r.winner === undefined ? 'Nobody won' : `${esc(name(r.winner))} won`}: ${NAME[g.how].toLowerCase()}</p></div>${r.mode !== 'online' ? chip(r.mode === 'computer' ? `Computer, ${r.difficulty ?? 'normal'}` : 'Computer filled in') : ''}</header>
    <div class="three">${fact('Length', clock(r.duration))}${fact('Release', g.release ?? 'not kept')}${fact('Rules', g.rules === null ? 'not kept' : g.rules ? `Version ${g.rules}` : 'Defaults')}</div><div class="sides">${col(0)}${col(1)}</div>
    <div><b>Seconds under 30 fps</b><p class="soft">${esc(slow || 'Not measured in this battle.')}</p></div><div class="acts two">${g.battle && Date.now() - Date.parse(g.at) < 30 * 86400000 ? `<a class="btn go" href="${esc(hrefOf('logs', { days: 30, battle: g.battle }))}">${icon('logs', 18)}Logs of this battle</a>` : ''}${r.seed === undefined ? '' : button('Copy the seed', { id: 'seed', ic: 'copy' })}</div>${r.seed === undefined ? '' : `<p class="dim">With the seed the same map is played again in a test. A battle itself cannot be watched back: orders are not kept.</p>`}</section>`;
}
