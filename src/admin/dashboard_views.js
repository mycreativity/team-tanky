// The HTML of the Dashboard's three parts (#448), no DOM and no requests: "What stands out", Battles and Speed.
// Every text that comes from a record is escaped. A share says what it rests on; under MIN_JUDGE matches or records it is marked.
import { formatMoney } from '../ui/money_format.js';
import { structureName } from '../ui/names.js';
import { UNDER_FPS } from '../perf/battle_speed.js';
import { renderHangarSpeeds, renderSpeeds } from './speed_table.js';
import { byPhone, firstSeen, SLOW_SECOND_FPS } from './speed_numbers.js';
import { FLOOR_FPS } from './stand_out.js';

export const MIN_JUDGE = 5; // matches (or speed records) under which a share is marked as too few
export const VERSIONS_SHOWN = 8; // per phone, the newest

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const one = (n) => (n === null || n === undefined ? '-' : String(Math.round(n * 10) / 10));
const whole = (n) => Math.round(n).toLocaleString('en-US');
const pct = (n, of) => {
  const p = (100 * n) / of;
  return `${p > 0 && p < 1 ? p.toFixed(1) : Math.round(p)}%`;
};
const secs = (s) => { if (s === null) return '-'; const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const FEW = ' <em class="few">too few to judge</em>';
const few = (n) => (n < MIN_JUDGE ? FEW : '');
/** "60% (6 of 10)"; `rests`: the matches or records it rests on, when that is not `of`. */
const share = (n, of, rests = of) => (of ? `${pct(n, of)} <small>(${whole(n)} of ${whole(of)})</small>${few(rests)}` : '-');
const table = (head, rows) => `<div class="speeds"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
const tile = (v, label) => `<div class="tile"><b>${v}</b><span>${label}</span></div>`;
/** Rows [label, value, text (HTML)] as bars scaled to `max`. */
const bars = (rows, max = Math.max(1, ...rows.map((r) => r[1]))) => (rows.length
  ? rows.map(([l, v, t]) => `<div class="brow"><span>${esc(l)}</span><span class="track"><i style="width:${Math.max(0, Math.min(100, (100 * v) / max))}%"></i></span><span>${t}</span></div>`).join('')
  : '<p class="dash-msg">None.</p>');
const msg = (t) => `<p class="dash-msg">${t}</p>`;

/** `result` of standOut(), `basis` what was looked at, in words. */
export function renderStandOut({ lines, unjudged, judged }, basis) {
  const body = lines.length ? `<ol class="stand">${lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ol>`
    : `<p class="stand-none">${judged ? 'Nothing stands out in what could be judged.' : 'Too little to judge: no rule has enough matches or records in this selection.'}</p>`;
  return `<h2>What stands out</h2>${body}${msg(`Looked at ${esc(basis)}.`)}${unjudged.length ? `<details class="unjudged"><summary>Too little to judge for ${unjudged.length} of the checks</summary><ul>${unjudged.map((u) => `<li>${esc(u)}</li>`).join('')}</ul></details>` : ''}`;
}

const REASONS = { base: 'an HQ destroyed', damage: 'time ran out', draw: 'both HQs destroyed', left: 'a player left', abandoned: 'both players left', unknown: 'not logged' };

/** Columns, one a day. */
function perDay(days) {
  const max = Math.max(1, ...days.map((d) => d.count));
  return `<div class="days" role="img" aria-label="Matches per day, ${esc(days[0]?.day)} to ${esc(days.at(-1)?.day)}, at most ${max} on a day">${days.map((d) => `<span title="${esc(d.day)}: ${d.count}"><i style="height:${(100 * d.count) / max}%"></i></span>`).join('')}</div>
    <div class="days-x"><span>${esc(days[0]?.day.slice(5) ?? '')}</span><span>the highest column: ${days.some((d) => d.count) ? max : 0}</span><span>${esc(days.at(-1)?.day.slice(5) ?? '')}</span></div>`;
}

function unitTable(units) {
  if (!units.length) return msg('No unit bought or listed in these matches.');
  // with fewer than MIN_JUDGE matches in all, the whole table says it once and not in every cell
  const all = Math.max(...units.map((u) => u.matches)), none = all < MIN_JUDGE;
  const mark = (html) => (none ? html.replaceAll(FEW, '') : html);
  const rows = units.map((u) => mark(`<tr><td>${esc(u.name)}</td>
    <td>${one(u.bought / u.matches)} <small>(${whole(u.bought)} in ${u.matches} ${u.matches === 1 ? 'match' : 'matches'})</small>${few(u.matches)}</td>
    <td>${share(u.sidesBought, u.sides, u.matches)}</td>
    <td>${share(u.lost, u.boughtKnownLost, u.lostMatches)}</td>
    <td>${share(u.won, u.winSides, u.winMatches)}</td></tr>`));
  const head = ['Unit', 'Bought per match', 'Sides that bought it', 'Lost, of those bought', 'Sides with it that won'];
  return `${none ? `<p class="dash-msg"><em class="few">too few to judge</em> Every figure in this table rests on fewer than ${MIN_JUDGE} matches.</p>` : ''}<div${none ? ' class="dim"' : ''}>${table(head, rows)}</div>`;
}

/** `r`: insights() of the filtered matches. */
export function renderBattles(r) {
  const head = '<h2>Battles</h2>';
  if (!r.total) return `${head}${msg('No match with these filters.')}`;
  const hv = r.humanVsBot, ext = r.extension.human;
  const reasons = Object.entries(r.reasons).sort((a, b) => b[1] - a[1]);
  const built = Object.entries(r.built).sort((a, b) => b[1] - a[1]);
  const money = r.perSide.map((s, i) => `side ${i + 1} ${s.spent === null ? '-' : formatMoney(s.spent)} on units, ${s.buildSpent === null ? '-' : formatMoney(s.buildSpent)} on buildings`).join('; ');
  return `${head}<div class="tiles">${tile(r.total, `matches${few(r.total)}`)}
    ${tile(secs(r.duration.median), `median length; average ${secs(r.duration.avg)} (${r.duration.n} matches)${few(r.duration.n)}`)}
    ${tile(secs(ext.at), `first HQ extension of a player, median (${ext.n} sides in ${r.extensionMatches} matches)${few(r.extensionMatches)}`)}
    ${hv.matches ? tile(pct(hv.humanWins, hv.matches), `players win against the computer (${hv.humanWins} of ${hv.matches}, ${hv.draws} without a winner)${few(hv.matches)}`) : ''}</div>
  <h3>Matches per day</h3>${perDay(r.perDay)}
  <div class="cols"><section><h3>How they ended</h3>${bars(reasons.map(([k, n]) => [REASONS[k] ?? k, n, share(n, r.total)]), r.total)}</section>
    <section><h3>Wins per side of the level</h3>${bars(Object.entries(r.winsByLevel).flatMap(([level, l]) => [0, 1].map((i) => [`${level}, side ${i + 1}`, l.sides[i] / l.decided, share(l.sides[i], l.decided)])), 1)}${msg(`${r.draws} of ${r.total} matches have no winner.`)}</section></div>
  <h3>Units</h3>${msg('Over the sides a person played, not the computer\'s. A share of sides counts only matches from after the unit came.')}${unitTable(r.units)}
  <details class="unjudged"><summary>Buildings and money</summary>${bars([...built.map(([k, n]) => [`${structureName(k)} built`, n, n]), ...(r.buildingsLost ? [['buildings lost', r.buildingsLost, r.buildingsLost]] : []), ...(r.turretKills ? [['turret kills', r.turretKills, r.turretKills]] : [])])}${msg(`Mean a match: ${money}.`)}</details>`;
}

const underText = (u) => (u ? `${pct(u.n, u.of)} <small>(${whole(u.n)} of ${whole(u.of)} s)</small>` : '-');
const fpsCell = (v) => `<td class="num${v !== null && v < UNDER_FPS ? ' slow' : ''}">${one(v)}</td>`;
/** A mean frame rate as a bar to 60, with the floor marked. */
const meter = (v) => (v === null ? '' : `<span class="meter" aria-hidden="true"><i style="width:${Math.min(100, (100 * v) / 60)}%"></i><b style="left:${(100 * FLOOR_FPS) / 60}%"></b></span>`);
const stats = (s) => `<td class="num">${s.n}${few(s.n)}</td>${fpsCell(s.fps)}${fpsCell(s.lowFps)}<td class="num">${underText(s.under30)}</td><td class="num${s.boom !== null && s.boom < UNDER_FPS ? ' slow' : ''}">${s.booms ? `${one(s.boom)} <small>(${s.booms})</small>` : '-'}</td>`;
const HEAD = ['Records', 'Mean fps', 'Slowest second', 'Seconds under 30', 'HQ explosion fps'];

function versions(p, what) {
  const shown = p.versions.slice(-VERSIONS_SHOWN), cut = p.versions.length - shown.length;
  const rows = shown.map((v, i) => {
    const before = p.versions[cut + i - 1]?.fps, d = before == null || v.fps === null ? null : Math.round((v.fps - before) * 10) / 10;
    return `<tr><td>${esc(v.v)}</td><td>${esc(v.first.slice(0, 10))}</td><td class="num">${v.n}${few(v.n)}</td>${fpsCell(v.fps)}<td>${meter(v.fps)}</td>
      <td class="num">${d === null ? '-' : `${d > 0 ? '+' : ''}${d}`}</td>${fpsCell(v.lowFps)}<td class="num">${underText(v.under30)}</td>${what === 'battles' ? `<td class="num">${one(v.boom)}</td>` : ''}</tr>`;
  });
  return `<h4>${esc(p.phone)}: ${what}</h4>${cut ? msg(`${cut} older versions not shown.`) : ''}${table(['Version', 'First seen', 'Records', 'Mean fps', '0 to 60, mark at 30', 'Change', 'Slowest second', 'Seconds under 30', ...(what === 'battles' ? ['HQ explosion fps'] : [])], rows)}`;
}

const WAITS = { script: 'for the page\'s own script', chip: 'for the graphics chip (pixels, triangles, shaders)', process: 'for the graphics process (draw calls, uploads)', unclear: 'with no single cause in the numbers', unmeasured: 'not looked at' };

function waited(p, what) {
  const w = p.waits, head = `<b>${esc(p.phone)}, ${what}:</b>`;
  if (!w.total) return `<li>${head} no slow second under ${SLOW_SECOND_FPS} fps in ${p.n} records.</li>`;
  const parts = Object.entries(WAITS).filter(([k]) => w[k]).sort((a, b) => w[b[0]] - w[a[0]]).map(([k, text]) => `${w[k]} ${text}`);
  return `<li>${head} of ${w.total} slow seconds under ${SLOW_SECOND_FPS} fps: ${parts.join(', ')}.${few(p.n)}</li>`;
}

/**
 * `battles`, `hangar`: the filtered summary records; `latest`, `latestHangar`: the newest single records, filtered; `seen`: firstSeen of
 * all records, so the order of the versions does not hang on the filters.
 */
export function renderSpeed({ battles, hangar, latest, latestHangar, seen = firstSeen([...battles, ...hangar]) }) {
  const phones = [['battles', byPhone(battles, seen)], ['hangar', byPhone(hangar, seen)]];
  const names = [...new Set(phones.flatMap(([, list]) => list.map((p) => p.phone)))];
  const perPhone = names.length ? table(['Phone', 'Measured in', ...HEAD], names.flatMap((name) => phones.flatMap(([what, list]) => list.filter((p) => p.phone === name).map((p) => `<tr><td>${esc(name)}</td><td>${what}</td>${stats(p)}</tr>`)))) : msg('No speed record with these filters.');
  const over = phones.flatMap(([what, list]) => list.map((p) => versions(p, what))).join('');
  const waits = phones.flatMap(([what, list]) => list.map((p) => waited(p, what))).join('');
  return `<h2>Speed</h2>${msg('"Who played" does not count here: a speed record does not say who was played. A hangar record has no level either: the level filter counts for battles only.')}
    <h3>Per phone</h3>${perPhone}
    ${over ? `<h3>Over the game versions</h3>${msg('Oldest first, in the order each version was first seen; "change" is in mean fps against the row above.')}${over}` : ''}
    ${waits ? `<h3>What the phone waited for</h3><ul class="waits">${waits}</ul>` : ''}
    <h3>Single battles</h3>${msg('Of the latest 50; hover a cell for more.')}${renderSpeeds(latest)}
    <h3>Single visits to the hangar</h3>${msg('Of the latest 50.')}${renderHangarSpeeds(latestHangar)}`;
}

/** "3 battle records and 1 hangar visit". */
export const counted = (n, what) => `${n} ${what}${n === 1 ? '' : 's'}`;
