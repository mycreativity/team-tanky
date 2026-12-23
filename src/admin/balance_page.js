// Balance (#462, A05): which units are taken, which win and what they cost. Over the sides a person played, not the computer's.
import { RULES } from '../sim/rules.js';
import { cleanOldDiff } from '../sim/rules_diff.js';
import { formatMoney } from '../ui/money_format.js';
import { structureName, unitName } from '../ui/names.js';
import { insights, newestLevel } from './insights.js';
import { applyDiff, snapshot } from './overrides.js';
import { MODE, levelsOf, readGames } from './records.js';
import { MIN_JUDGE, PERIOD, WHO, button, card, chip, enough, esc, failed, few, message, meters, nothing, pick, plotted, plural, share, some, table, unitPic } from './kit.js';

export const FAIR = [0.43, 0.57];
const out = (u) => u.winSides >= MIN_JUDGE && (u.won / u.winSides < FAIR[0] || u.won / u.winSides > FAIR[1]);
const mid = (xs) => { const s = xs.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? s[s.length >> 1] : null; };

/** Popular against strong: right is taken by more sides, up is won more often. */
const scatter = (units, chosen, set) => { const h = (globalThis.innerWidth ?? 1440) < 700 ? 420 : 500; return plotted(h, (w) => drawScatter(units, chosen, set, w, h)); };
function drawScatter(units, chosen, set, w, h) {
  const narrow = w < 560, l = 44, r = 14, t = 14, b = 44;
  const list = units.filter((u) => u.sides && u.winSides), ys = list.map((u) => 100 * u.won / u.winSides), xs = list.map((u) => 100 * u.sidesBought / u.sides);
  const lo = Math.max(0, Math.floor((Math.min(40, ...ys) - 4) / 10) * 10), hi = Math.min(100, Math.ceil((Math.max(60, ...ys) + 4) / 10) * 10), right = Math.min(100, Math.ceil((Math.max(40, ...xs) + 5) / 20) * 20);
  const x = (v) => l + 26 + (w - l - r - 52) * v / right, y = (v) => t + (h - t - b) * (hi - v) / (hi - lo);
  let s = `<rect style="fill:#1f2a19" x="${l}" y="${y(100 * FAIR[1])}" width="${w - l - r}" height="${y(100 * FAIR[0]) - y(100 * FAIR[1])}"/><text class="end" style="fill:var(--good)" x="${w - r - 8}" y="${y(100 * FAIR[1]) + 16}">Fair: 43 to 57% won</text>`;
  for (let v = lo; v <= hi; v += hi - lo > 60 ? 20 : 10) s += `<path class="grid" d="M${l} ${y(v)}H${w - r}"/><text class="end" x="${l - 8}" y="${y(v) + 4}">${v}%</text>`;
  for (let v = 0; v <= right; v += 20) s += `<text class="mid" x="${x(v)}" y="${h - 24}">${v}%</text>`;
  s += `<text class="mid" x="${(l + w - r) / 2}" y="${h - 5}">Share of sides that bought it</text>`;
  const pw = narrow ? 40 : 54, ph = narrow ? 28 : 38;
  const boxes = [], named = new Set(); // a name that would lie on a picture or on another name is left out: the table beside has them all
  const at = (u) => [x(100 * u.sidesBought / u.sides), y(100 * u.won / u.winSides)], free = (b) => boxes.every((o) => b[2] <= o[0] || o[2] <= b[0] || b[3] <= o[1] || o[3] <= b[1]);
  for (const u of list) { const [cx, cy] = at(u); boxes.push([cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2]); }
  for (const u of [...list].sort((a, c) => (c.kind === chosen) - (a.kind === chosen) || out(c) - out(a))) { const [cx, cy] = at(u), half = u.name.length * 3.6, box = [cx - half, cy + ph / 2 + 3, cx + half, cy + ph / 2 + 17]; if (u.kind === chosen || free(box)) { boxes.push(box); named.add(u.kind); } }
  for (const u of list.sort((a, c) => (a.kind === chosen) - (c.kind === chosen))) { // the chosen one on top
    const cx = x(100 * u.sidesBought / u.sides), cy = y(100 * u.won / u.winSides), tone = u.kind === chosen ? 'var(--accent)' : out(u) ? 'var(--orange)' : 'transparent';
    s += `<a href="${esc(set({ unit: u.kind }))}" opacity="${u.winSides < MIN_JUDGE ? 0.55 : 1}"><title>${esc(`${u.name}: ${share({ n: u.won, of: u.winSides })} won, bought by ${share({ n: u.sidesBought, of: u.sides })} of the sides`)}</title><rect style="fill:var(--steel);stroke:${tone};stroke-width:2.5" x="${cx - pw / 2}" y="${cy - ph / 2}" width="${pw}" height="${ph}" rx="5"/><image href="assets/ui/units/${esc(u.kind)}.png" x="${cx - pw * 0.44}" y="${cy - ph * 0.44}" width="${pw * 0.88}" height="${ph * 0.88}"/>${named.has(u.kind) ? `<text class="mid" style="fill:${out(u) ? 'var(--orange)' : 'var(--c1)'};font-weight:600" x="${cx}" y="${cy + ph / 2 + 14}">${esc(u.name)}</text>` : ''}</a>`;
  }
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="group" aria-label="Units by how often they are bought and won">${s}</svg>`;
}

export async function balancePage(ctx) {
  const { route, draw, set } = ctx, q = (k, d) => route.query.get(k) ?? d;
  const head = { title: 'Balance', sub: 'Which units are used, which win and what they cost' };
  const [g, rules] = await Promise.all([readGames(ctx), ctx.call('/admin/api/rules')]);
  if (!ctx.alive() || g.status === 401) return;
  if (!g.data) { draw(head, `<section class="card">${failed(g.status)}</section>`); return; }
  const live = snapshot(RULES);
  if (rules.ok && rules.data.current) applyDiff(live, RULES, cleanOldDiff(rules.data.current.diff, RULES).diff);
  const days = Number(q('days', 30)), who = q('vs', 'person'), level = q('level', newestLevel(g.data.filter((x) => !MODE[who] || x.mode === MODE[who])) ?? 'all');
  const r = insights(g.data, { mode: MODE[who] ?? null, level: level === 'all' ? null : level, days });
  head.right = pick('Period', 'days', PERIOD, days) + pick('Level', 'level', levelsOf(g.data), level) + pick('Who', 'vs', WHO, who);
  const units = r.units.filter((u) => u.sides);
  if (!units.length) { draw(head, `<section class="card">${nothing('No battle with these choices', 'Take a longer period, all levels or all battles.')}</section>`); return; }
  const won = (u) => ({ n: u.won, of: u.winSides }), by = (u) => ({ n: u.sidesBought, of: u.sides }), lost = (u) => ({ n: u.lost, of: u.boughtKnownLost }), rate = (x) => (x.of ? x.n / x.of : NaN);
  const worst = units.filter(out).sort((a, b) => Math.abs(rate(won(b)) - 0.5) - Math.abs(rate(won(a)) - 0.5))[0];
  const u = units.find((x) => x.kind === q('unit', '')) ?? worst ?? units[0], w = won(u), off = out(u), each = (x) => x.bought / (x.sidesBought || 1);
  const usual = (f, show) => { const v = mid(units.filter((x) => x.sidesBought).map(f)); return v === null ? '' : `usual ${show(v)}`; }, pc = (v) => `${Math.round(100 * v)}%`;
  const rows = [['Price', live.cost[u.kind] === undefined ? '-' : formatMoney(live.cost[u.kind]), usual((x) => live.cost[x.kind], formatMoney)], ['Bought by a side that takes it', u.sidesBought ? some(each(u)) : '-', usual(each, some)],
    ['Lost, of those bought', share(lost(u)), usual((x) => rate(lost(x)), pc)], ['Sides that bought it', share(by(u)), usual((x) => rate(by(x)), pc)]];
  const money = r.perSide.map((s, i) => (s.spent === null ? null : `side ${i + 1} ${formatMoney(s.spent)} on units and ${formatMoney(s.buildSpent ?? 0)} on buildings`)).filter(Boolean).join(', ');
  const hv = r.humanVsBot;
  draw(head, `${r.total < MIN_JUDGE ? message(`Only ${plural(r.total, 'battle')} with these choices`, 'Too few to change a unit on. "7 of 12" stands where a percentage would say too much.', { tone: 'warn', ic: 'alerts' }) : ''}
    <div class="grid"><div class="s8">${card('Popular against strong', 'Right: taken by more sides. Up: those sides win more often. Faint: too few to judge', scatter(units, u.kind, set))}</div>
    <div class="s4">${card('All units', '', table([['Unit'], ['Won', 'r'], ['Bought by', 'r'], ['Lost', 'r']], [...units].sort((a, b) => (rate(won(b)) || 0) - (rate(won(a)) || 0)).map((x) => ({ href: set({ unit: x.kind }), on: x === u, cells: [`<span class="cellunit">${unitPic(x.kind)}${esc(x.name)}</span>`, `<b class="${out(x) ? 'warn' : enough(won(x)) ? '' : 'dim'}">${share(won(x))}</b>`, share(by(x)), share(lost(x))] })), { cls: 'tight' }))}</div>
    <div class="s8">${card(off ? `The ${u.name} wins too ${rate(w) > 0.5 ? 'often' : 'little'}` : `The ${u.name}`, w.of ? enough(w) ? `${share(w)} of ${plural(w.of, 'side')} with it won` : `${w.n} of ${plural(w.of, 'side')} with it won` : 'No side with it in a battle that somebody won', `<div class="about">${unitPic(u.kind, 'l')}<table class="plain"><tbody>${rows.map(([a, b, c]) => `<tr><td class="soft">${a}</td><td><b>${esc(b)}</b></td><td class="dim">${esc(c)}</td></tr>`).join('')}</tbody></table>
      <div class="col"><a class="btn go" href="#rules?of=${esc(u.kind)}">Open its values</a><a class="btn" href="#battles/all?days=${days}&vs=${esc(who)}${level === 'all' ? '' : `&level=${esc(level)}`}">See battles</a></div></div>`, { right: off ? chip('Outside the fair range', 'warn') : enough(w) ? chip('Fair', 'good') : few(0) })}</div>
    <div class="s4">${card('Buildings', 'Share of sides that built it', (r.buildings.length ? meters(r.buildings.map((b) => ({ label: structureName(b.kind) === b.kind ? unitName(b.kind) : structureName(b.kind), n: b.sidesBuilt, of: b.sides, value: share({ n: b.sidesBuilt, of: b.sides }) }))) : '<p class="soft">None built.</p>') + `<p class="note">${plural(r.buildingsLost, 'building')} lost, ${plural(r.turretKills, 'kill')} by turrets.</p>`)}</div>
    ${money || hv.matches ? `<div class="s12">${card('Money and the computer', '', `<p class="soft">${money ? `On average a battle: ${esc(money)}.` : ''} ${hv.matches ? `Players won ${share({ n: hv.humanWins, of: hv.matches })} of ${plural(hv.matches, 'battle')} they chose against the computer; ${plural(hv.draws, 'draw')}.` : ''}</p>`)}</div>` : ''}</div>`);
}
