// The parts of the control room (#462, #463), as in art/admin (screens A01 to A14): icons, buttons, cards, tables and charts. Every
// function returns HTML text; what comes from outside goes through esc(). Corners are cut by style.css (corner-shape: bevel).

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const ICONS = { // 24 x 24, strokes
  overview: 'M3 12L12 4L21 12M6 10V20H18V10', players: 'M9 11A3.5 3.5 0 1 0 9 4A3.5 3.5 0 1 0 9 11M2.5 20C2.5 16 5 14 9 14S15.5 16 15.5 20M16 4.5A3.5 3.5 0 0 1 16 10.7M18 14.5C20.3 15.3 21.5 17.2 21.5 20',
  battles: 'M4 4L15 15M20 4L9 15M4 14L10 20M20 14L14 20M6 18L3.5 20.5M18 18L20.5 20.5', balance: 'M12 4V20M7 20H17M4 7H20M4 7L1.8 13H6.2ZM20 7L17.8 13H22.2Z',
  speed: 'M4 18A9 9 0 1 1 20 18M12 14L16.5 8.5', alerts: 'M12 3.5L22 20.5H2ZM12 10V14.5M12 17.3V17.5', rules: 'M4 6H12M17 6H20M4 12H6M11 12H20M4 18H13M18 18H20M14.5 3.7V8.3M8.5 9.7V14.3M15.5 15.7V20.3',
  progress: 'M4 20V15H9V10H14V5H20M16.5 2L20 5L16.5 8', releases: 'M12 2.5L20.5 7V17L12 21.5L3.5 17V7ZM3.5 7L12 11.5L20.5 7M12 11.5V21.5', audit: 'M12 7V12L15.5 14M4 12A8 8 0 1 0 6.5 6.2M4 3.5V7H7.5',
  controls: 'M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7ZM16 14.2A2.2 2.2 0 1 0 16 9.8A2.2 2.2 0 1 0 16 14.2', logs: 'M4 5H20M4 10H15M4 15H20M4 20H11',
  sounds: 'M4 9.5V14.5H7.5L12.5 18.5V5.5L7.5 9.5ZM16 9A4 4 0 0 1 16 15M18.5 6.5A8 8 0 0 1 18.5 17.5', search: 'M10.5 17A6.5 6.5 0 1 0 10.5 4A6.5 6.5 0 1 0 10.5 17M15.5 15.5L21 21',
  down: 'M6 9.5L12 15.5L18 9.5', right: 'M9.5 6L15.5 12L9.5 18', left: 'M14.5 6L8.5 12L14.5 18', check: 'M4.5 12.5L10 18L20 6.5', refresh: 'M19.5 12A7.5 7.5 0 1 1 17 6.4M17.5 2.5V6.8H13.2',
  undo: 'M8.5 4.5L4 9L8.5 13.5M4 9H14A5.5 5.5 0 0 1 14 20H9', copy: 'M8 8H20V20H8ZM16 8V4H4V16H8', lock: 'M5 11H19V20.5H5ZM8 11V7.5A4 4 0 0 1 16 7.5V11',
  loop: 'M4 11V9A3 3 0 0 1 7 6H20M16.5 2.5L20 6L16.5 9.5M20 13V15A3 3 0 0 1 17 18H4M7.5 14.5L4 18L7.5 21.5', download: 'M12 4V15M7 10.5L12 15.5L17 10.5M4 20H20', info: 'M12 21A9 9 0 1 0 12 3A9 9 0 1 0 12 21M12 11V16.5M12 7.5V7.7',
  menu: 'M4 6.5H20M4 12H20M4 17.5H20', close: 'M6 6L18 18M18 6L6 18', computer: 'M4 5H20V16H4ZM9 20H15M12 16V20', person: 'M12 11A3.5 3.5 0 1 0 12 4A3.5 3.5 0 1 0 12 11M5 20.5C5 16 8 14 12 14S19 16 19 20.5',
  play: 'M8 5L19 12L8 19Z', pause: 'M8 5V19M16 5V19',
};
export const ICON_NAMES = Object.keys(ICONS);
export const icon = (name, size = 20, cls = '') => `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;

// ---- numbers in words ----
export const whole = (n) => Math.round(n).toLocaleString('en-US').replace(/,/g, ' ');
export const some = (n, digits = 1) => (Math.abs(n) >= 1000 ? whole(n) : String(Number(n.toFixed(digits))));
export const clock = (s) => (Number.isFinite(s) ? `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}` : '-');
export const plural = (n, one, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
export const MIN_JUDGE = 20; // of so many a share says something
const pct = (n, of) => { const p = 100 * n / of; return `${p > 0 && p < 10 ? Number(p.toFixed(1)) : Math.round(p)}%`; };
/** A share {n, of} as "41%", or "7 of 12" when there is too little to judge. */
export const share = (x, min = MIN_JUDGE) => (!x?.of ? '-' : x.of < min ? `${whole(x.n)} of ${whole(x.of)}` : pct(x.n, x.of));
export const enough = (x, min = MIN_JUDGE) => (x?.of ?? 0) >= min;
const ZONE = { timeZone: 'Europe/Amsterdam' };
const dayKey = new Intl.DateTimeFormat('en-CA', { ...ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const hhmm = new Intl.DateTimeFormat('en-GB', { ...ZONE, hour: '2-digit', minute: '2-digit' }), dm = new Intl.DateTimeFormat('en-GB', { ...ZONE, day: 'numeric', month: 'short' });
/** '2026-12-23' as "23 Dec". */
export const dayName = (day) => dm.format(new Date(`${day}T12:00:00Z`));
/** A moment as "today 18:31", "yesterday" or "20 Dec"; `time`: always with the time. */
export function when(iso, { now = Date.now(), time = false } = {}) {
  if (!iso) return '-';
  const at = new Date(iso), key = dayKey.format(at);
  if (key === dayKey.format(now)) return `today ${hhmm.format(at)}`;
  const day = key === dayKey.format(now - 86400000) ? 'yesterday' : dm.format(at);
  return time ? `${day} ${hhmm.format(at)}` : day;
}
/** Every day from `first` to `last`. */
export function daysOf(first, last) {
  const out = [];
  for (let t = Date.parse(`${first}T12:00:00Z`); t <= Date.parse(`${last}T12:00:00Z`); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

/** The address of `path` with the choices `query` (an object; empty ones are left out). */
export function hrefOf(path, query = {}) {
  const text = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== '' && v !== null && v !== undefined)).toString();
  return `#${path}${text && `?${text}`}`;
}

// ---- controls ----
export const button = (text, { id = '', kind = '', ic = '', attrs = '' } = {}) => `<button type="button" class="btn ${kind}"${id && ` id="${id}"`} ${attrs}>${ic && icon(ic, 18)}<span>${esc(text)}</span></button>`;
/** `options`: [value, text]. `key`: the part of the address it changes. */
export const pick = (label, key, options, value) => `<label class="pick"><span>${esc(label)}</span><select data-key="${key}">${options.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>${icon('down', 16)}</label>`;
export const PERIOD = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last year']];
export const WHO = [['person', 'Two people'], ['stand-in', 'Computer filled in'], ['computer', 'Chose the computer'], ['all', 'All battles']];
export const PHONE = [['', 'All'], ['iPhone', 'iPhone'], ['iPad', 'iPad'], ['Android', 'Android'], ['Computer', 'Computer']];
/** `items`: [href, text, current]. */
export const tabs = (items, label = 'Parts') => `<nav class="tabs" aria-label="${label}">${items.map(([href, text, on]) => `<a href="${esc(href)}"${on ? ' aria-current="page"' : ''}>${esc(text)}</a>`).join('')}</nav>`;
export const chip = (text, tone = '', dot = false) => `<span class="chip ${tone}">${dot ? '<i class="dot"></i>' : ''}${esc(text)}</span>`;
export const few = (n, min = MIN_JUDGE) => (n < min ? ` ${chip('Few', 'warn')}` : '');
export const unitPic = (kind, cls = '') => `<span class="unit ${cls}"><img src="assets/ui/units/${esc(kind)}.png" alt="" loading="lazy" onerror="this.remove()"></span>`;
export const face = (portrait, cls = '') => `<img class="face ${cls}" src="${esc(portrait)}" alt="" loading="lazy">`;

/** Gives `text` to the browser as a file; a .csv says that it is UTF-8, or Excel guesses. */
export function saveFile(name, type, text) {
  const a = document.createElement('a'), url = URL.createObjectURL(new Blob([type === 'text/csv' ? `\ufeff${text}` : text], { type }));
  a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Rows as the text of a .csv; what a spreadsheet would run as a formula stays text. */
export const csv = (rows) => rows.map((r) => r.map((v) => { const t = String(v ?? '').replaceAll('"', '""'); return `"${/^[=+\-@\t\r]/.test(t) ? "'" : ''}${t}"`; }).join(',')).join('\r\n');

// ---- blocks ----
/** `body` is HTML; `title` and `sub` are text. */
export const card = (title, sub, body, { cls = '', right = '', href = '' } = {}) => `<section class="card ${cls}"><header><div><h2>${href ? `<a href="${esc(href)}">${esc(title)}</a>` : esc(title)}</h2>${sub ? `<p>${esc(sub)}</p>` : ''}</div>${right}</header>${body}</section>`;
export const message = (title, text, { tone = 'blue', ic = 'info' } = {}) => `<div class="msg ${tone}" role="status">${icon(ic, 22)}<div><b>${esc(title)}</b><p>${esc(text)}</p></div></div>`;
export const nothing = (title, text = '', { ic = 'info', tone = '' } = {}) => `<div class="nothing"><span class="mark ${tone}">${icon(ic, 32)}</span><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ''}</div>`;
/** In place of what could not be read (A02c). */
export const failed = (status) => `<div class="nothing"><span class="mark warn">${icon('alerts', 32)}</span><b>This part could not be read</b><p>${status ? `The server answered ${status}.` : 'The server did not answer.'}</p><button type="button" class="btn" data-again>${icon('refresh', 18)}<span>Try again</span></button></div>`;
export const legend = (items) => `<ul class="legend">${items.map(([text, tone]) => `<li><i class="${tone}"></i>${esc(text)}</li>`).join('')}</ul>`;
/** A big number: {label, value, delta: [text, tone], sub, vals, tone, href}. */
export const kpi = ({ label, value, delta = null, sub = '', vals = null, tone = 'blue', href = '' }) => `<${href ? `a href="${esc(href)}"` : 'div'} class="card kpi"><span>${esc(label)}</span><p><b>${esc(value)}</b>${delta ? `<em class="${delta[1]}">${esc(delta[0])}</em>` : ''}</p><small>${esc(sub)}</small>${vals && vals.filter((v) => v !== null).length > 2 ? spark(vals, tone) : ''}</${href ? 'a' : 'div'}>`;
/** The change of `now` against `before`: ['+38%', tone]; null when there was nothing before. `better`: 1 more is better, -1 less, 0 neither. */
export function change(now, before, { better = 1, points = false, min = MIN_JUDGE } = {}) {
  if (points) { // two shares {n, of}
    if (!enough(now, min) || !enough(before, min)) return null;
    const d = 100 * (now.n / now.of - before.n / before.of), r = Math.abs(d) < 10 ? Number(d.toFixed(1)) : Math.round(d);
    return [`${r > 0 ? '+' : ''}${r} pt`, r === 0 || !better ? '' : r * better > 0 ? 'good' : 'bad'];
  }
  if (!(before >= Math.min(min, 5))) return null;
  const r = Math.round(100 * (now - before) / before);
  return [`${r > 0 ? '+' : ''}${r}%`, r === 0 || !better ? '' : r * better > 0 ? 'good' : 'bad'];
}
/** Rows with a bar: [{label, n, of?, value, tone, note, href}]; the longest is full when there is no `of`. */
export function meters(rows, { cls = '' } = {}) {
  const top = Math.max(1, ...rows.map((r) => r.n));
  return `<ul class="meters ${cls}">${rows.map((r) => `<li><span class="l">${r.pic ?? ''}${r.href ? `<a href="${esc(r.href)}">${esc(r.label)}</a>` : esc(r.label)}</span><span class="bar"><i class="${r.tone ?? 'blue'}" style="width:${Math.min(100, 100 * r.n / (r.of ?? top)) || 0}%"></i></span><b>${esc(r.value ?? whole(r.n))}</b>${r.note ? `<small class="${r.noteTone ?? ''}">${esc(r.note)}</small>` : ''}</li>`).join('')}</ul>`;
}
/** Two bars under each other: [{label, a, b, as, bs}] (0 to 1, and their texts). */
export const pairs = (rows, tones = ['blue', 'steel']) => `<ul class="pairs">${rows.map((r) => `<li><span class="l">${esc(r.label)}</span><span class="two"><span class="bar"><i class="${tones[0]}" style="width:${100 * Math.min(1, r.a || 0)}%"></i></span><span class="bar"><i class="${tones[1]}" style="width:${100 * Math.min(1, r.b || 0)}%"></i></span></span><span class="v"><b>${esc(r.as)}</b><small>${esc(r.bs)}</small></span></li>`).join('')}</ul>`;
/** `head`: [text, class]; `rows`: [{cells: [html], href}]. */
export const table = (head, rows, { cls = '' } = {}) => `<div class="scroll"><table class="${cls}"><thead><tr>${head.map(([t, c = '']) => `<th class="${c}">${t}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr${r.href ? ` data-href="${esc(r.href)}" tabindex="0"` : ''}${r.on ? ' aria-current="true"' : ''}>${r.cells.map((c, i) => `<td class="${head[i]?.[1] ?? ''}" data-l="${esc(String(head[i]?.[0] ?? '').replace(/<[^>]*>/g, ''))}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;

// ---- charts: each draws itself at the width it gets on the page, and again when that changes, so its text keeps its size (#471) ----
const waiting = new Map(); // id -> draw(width), until its element is on the page
let plots = 0;
/** The HTML of a chart of height `h`; `draw(w)` gives its SVG. */
export function plotted(h, draw) { const id = String(++plots); waiting.set(id, draw); if (waiting.size > 200) waiting.delete(waiting.keys().next().value); return `<room-plot data-plot="${id}" style="height:${h}px"></room-plot>`; }
if (globalThis.customElements && !customElements.get('room-plot')) {
  customElements.define('room-plot', class extends HTMLElement {
    connectedCallback() {
      this.make ??= waiting.get(this.dataset.plot); waiting.delete(this.dataset.plot);
      this.seen = new ResizeObserver(() => { const w = Math.round(this.clientWidth); if (w > 0 && w !== this.was && this.make) { this.was = w; this.innerHTML = this.make(w); } });
      this.seen.observe(this);
    }
    disconnectedCallback() { this.seen?.disconnect(); }
  });
}
/** Round numbers from 0 to at least `top`: at most 5. */
export function ticks(top, most = 4) {
  if (!(top > 0)) return [0, 1];
  const raw = top / most, e = 10 ** Math.floor(Math.log10(raw)), step = Math.max(top < 4 && Number.isInteger(top) ? 1 : 0, [1, 2, 2.5, 5, 10].map((k) => k * e).find((s) => s * most >= top - 1e-9));
  const out = [];
  for (let v = 0; ; v += step) { out.push(Number(v.toFixed(6))); if (v >= top - 1e-9) return out; }
}
const PAD = { l: 48, r: 12, t: 34, b: 26 };
function plot(w, h, scale, format, { left = PAD.l, top = PAD.t } = {}) {
  const [lo, hi] = [scale[0], scale.at(-1)], x0 = left, x1 = w - PAD.r, y0 = h - PAD.b, y = (v) => y0 - (y0 - top) * (Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo || 1);
  return { x0, x1, y0, top, y, grid: scale.map((v) => `<path class="grid" d="M${x0} ${y(v)}H${x1}"/><text x="${x0 - 8}" y="${y(v) + 4}" class="ax end">${esc(format(v))}</text>`).join('') };
}
const svg = (w, h, body, label) => `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
/** The names under a chart: at most `most` of them and as many as fit, evenly. */
function under(names, x, y, most, right) {
  const long = Math.max(...names.map((n) => n.length)) * 7 + 14, room = names.length < 2 ? 1 : Math.floor((x(names.length - 1) - x(0)) / long) + 1, step = Math.max(1, Math.ceil(names.length / Math.max(1, Math.min(most, room))));
  return names.map((n, i) => (i % step ? '' : `<text x="${Math.min(x(i), right - n.length * 3.4)}" y="${y}" class="ax mid">${esc(n)}</text>`)).join('');
}
/** Marks with a name on top; where names would lie on each other the later one is only a line. */
function flags(marks, x, top, y0, right) {
  let free = -Infinity;
  return marks.map(({ at, text }) => {
    const name = text.length > 16 ? `${text.slice(0, 15).trim()}…` : text, w = 14 + name.length * 6.6, left = Math.min(right - w, x(at) - w / 2), shown = left > free;
    if (shown) free = left + w + 4;
    return `<g><title>${esc(text)}</title><path class="flag" d="M${x(at)} ${top - 4}V${y0}"/>${shown ? `<rect class="flagbox" x="${left}" y="${top - 26}" width="${w}" height="20" rx="4"/><text class="flagtext mid" x="${left + w / 2}" y="${top - 12}">${esc(name)}</text>` : ''}</g>`;
  }).join('');
}
/** Bars on each other: `names` under them, `series` [{tone, name, values}], `marks` [{at: index, text}], `href(i)` where a bar leads. */
export const bars = (names, series, o = {}) => plotted(o.h ?? 280, (w) => drawBars(names, series, { ...o, w }));
export function drawBars(names, series, { w = 720, h = 280, most = 6, format = some, marks = [], href = null, label = '', numbers = false, titles = names } = {}) {
  const sums = names.map((_, i) => series.reduce((a, s) => a + (s.values[i] ?? 0), 0)), scale = ticks(Math.max(...sums, 0)), p = plot(w, h, scale, format);
  const step = (p.x1 - p.x0) / names.length, bw = Math.min(56, step * 0.72), x = (i) => p.x0 + step * (i + 0.5);
  const body = names.map((name, i) => {
    let y = p.y0;
    const parts = series.map((s) => { const v = s.values[i] ?? 0, hh = p.y0 - p.y(v); y -= hh; return v ? `<rect class="${s.tone}" x="${x(i) - bw / 2}" y="${y}" width="${bw}" height="${hh}"/>` : ''; }).join('');
    const text = `${titles[i]}: ${series.length > 1 ? series.map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(', ') : format(sums[i])}`;
    const g = `<g class="hit"><title>${esc(text)}</title><rect class="ghost" x="${x(i) - step / 2}" y="${p.top}" width="${step}" height="${p.y0 - p.top}"/>${parts}${numbers && sums[i] ? `<text x="${x(i)}" y="${y - 6}" class="num mid">${esc(format(sums[i]))}</text>` : ''}</g>`;
    return href && sums[i] ? `<a href="${esc(href(i))}">${g}</a>` : g;
  }).join('');
  return svg(w, h, p.grid + body + under(names, x, h - 6, most, w) + flags(marks, x, p.top, p.y0, w - 4), label);
}
/** Lines over the same `names`; a value null leaves a hole. `series` [{tone, name, values}], `band` {low, high}, `floor` {at, text}, `scale` its marks. */
export const lines = (names, series, o = {}) => plotted(o.h ?? 280, (w) => drawLines(names, series, { ...o, w }));
export function drawLines(names, series, { w = 720, h = 280, most = 6, format = some, marks = [], band = null, floor = null, scale = null, bandText = '', odd = null, area = false, open = 0, label = '' } = {}) {
  const all = [...series.flatMap((s) => s.values), ...(band ? band.high : [])].filter((v) => v !== null && v !== undefined);
  const p = plot(w, h, scale ?? ticks(Math.max(...all, 0)), format), x = (i) => (names.length < 2 ? (p.x0 + p.x1) / 2 : p.x0 + (p.x1 - p.x0) * i / (names.length - 1));
  const runs = (values) => { const out = [[]]; values.forEach((v, i) => { if (v === null || v === undefined) out.push([]); else out.at(-1).push([x(i), p.y(v)]); }); return out.filter((r) => r.length); };
  const path = (run) => `M${run.map((q) => q.map((n) => n.toFixed(1)).join(' ')).join('L')}`;
  let body = p.grid;
  if (open) body += `<rect class="open" x="${x(names.length - 1 - open)}" y="${p.top}" width="${x(names.length - 1) - x(names.length - 1 - open)}" height="${p.y0 - p.top}"/><text class="ax mid" x="${(x(names.length - 1) + x(names.length - 1 - open)) / 2}" y="${(p.y0 + p.top) / 2}">Not known yet</text>`;
  if (band) for (const [hi, lo] of runs(band.high).map((r, k) => [r, runs(band.low)[k]])) body += `<path class="band${bandText ? ' normal' : ''}" d="${path(hi)}L${path([...lo].reverse()).slice(1)}Z"/>`;
  if (band && bandText) body += `<text class="bandtext" x="${p.x0 + 8}" y="${p.y(band.high[0]) + 18}">${esc(bandText)}</text>`;
  if (floor) body += `<path class="floor" d="M${p.x0} ${p.y(floor.at)}H${p.x1}"/><text class="floortext" x="${p.x0 + 6}" y="${p.y(floor.at) + 16}">${esc(floor.text)}</text>`;
  for (const s of series) {
    for (const run of runs(s.values)) {
      if (area) body += `<path class="area ${s.tone}" d="${path(run)}L${run.at(-1)[0]} ${p.y0}L${run[0][0]} ${p.y0}Z"/>`;
      body += `<path class="line ${s.tone}" d="${path(run)}"/>`;
    }
    const last = runs(s.values).at(-1)?.at(-1);
    if (last) body += `<circle class="end ${s.tone}" cx="${last[0]}" cy="${last[1]}" r="4.5"/>`;
    s.values.forEach((v, i) => { if (odd && v !== null && v !== undefined && odd(v)) body += `<circle class="end amber" cx="${x(i)}" cy="${p.y(v)}" r="5"/>`; if (v !== null && v !== undefined) body += `<circle class="hover ${s.tone}" cx="${x(i)}" cy="${p.y(v)}" r="7"><title>${esc(`${s.name ? `${s.name}, ` : ''}${names[i]}: ${format(v)}`)}</title></circle>`; });
  }
  return svg(w, h, body + under(names, x, h - 6, most, w) + flags(marks, x, p.top, p.y0, w - 4), label);
}
export function spark(vals, tone = 'blue') {
  const v = vals.map((x) => x ?? 0), lo = Math.min(...v), hi = Math.max(...v), pts = v.map((y, i) => `${(3 + 78 * i / (v.length - 1)).toFixed(1)} ${(23 - 18 * (y - lo) / (hi - lo || 1)).toFixed(1)}`);
  return `<svg class="spark" width="88" height="28" viewBox="0 0 88 28" aria-hidden="true"><path class="area ${tone}" d="M${pts.join('L')}L81 26L3 26Z"/><path class="line ${tone}" d="M${pts.join('L')}"/><circle class="end ${tone}" cx="81" cy="${pts.at(-1).split(' ')[1]}" r="3.5"/></svg>`;
}
/** A ring of [{n, tone}] with `text` in it. */
export function ring(parts, text) {
  const sum = parts.reduce((a, p) => a + p.n, 0) || 1, r = 58, round = 2 * Math.PI * r;
  let at = 0;
  return `<svg class="ring" width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">${parts.filter((p) => p.n).map((p) => { const len = round * p.n / sum, s = `<circle class="${p.tone}" cx="75" cy="75" r="${r}" stroke-dasharray="${Math.max(1, len - (len < round ? 3 : 0))} ${round}" stroke-dashoffset="${-at}" transform="rotate(-90 75 75)"/>`; at += len; return s; }).join('')}<text x="75" y="82" class="mid">${esc(text)}</text></svg>`;
}
/** Weekdays by hours; `cells` [{weekday 1-7, hour, n}]. */
export function week(cells, href) {
  const top = Math.max(1, ...cells.map((c) => c.n)), of = new Map(cells.map((c) => [`${c.weekday} ${c.hour}`, c.n]));
  return `<div class="week">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => `<span>${d}</span>${Array.from({ length: 24 }, (_, h) => { const n = of.get(`${i + 1} ${h}`) ?? 0; return `<a ${n ? `href="${esc(href(i + 1, h))}"` : ''} title="${d} ${h}:00, ${plural(n, 'battle')}" style="--k:${n ? 0.18 + 0.82 * n / top : 0}"></a>`; }).join('')}`).join('')}<span></span>${Array.from({ length: 24 }, (_, h) => `<small>${h % 6 ? '' : `${h}:00`}</small>`).join('')}</div>`;
}
