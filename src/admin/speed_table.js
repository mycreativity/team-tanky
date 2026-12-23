// The table "Speed" of the Dashboard (#384): the latest battles from GET /admin/api/speeds, one row per player and battle.
// Under it the latest visits to the hangar (#445). Every text in them comes from a player's page: each cell is escaped.
import { UNDER_FPS } from '../perf/battle_speed.js';

export const SPEED_CSS = `
.adm .speeds{overflow-x:auto}
.adm .speeds table{border-collapse:collapse;font-size:var(--text-s);white-space:nowrap}
.adm .speeds th,.adm .speeds td{padding:3px 10px 3px 0;text-align:left;border-bottom:1px solid rgba(var(--ink-rgb),.15)}
.adm .speeds th{color:rgba(var(--ink-rgb),.65);font-weight:normal;white-space:normal;vertical-align:bottom}
.adm .speeds td.wrap{white-space:normal;min-width:180px}
.adm .speeds td.num,.adm .speeds th.num{text-align:right}
.adm .speeds td.slow{color:var(--warn);font-weight:bold}
`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Screen in points and pixel ratio -> the iPhones with exactly that screen.
const IPHONES = {
  '375x667@2': 'iPhone 8 or SE (2nd or 3rd)', '375x812@3': 'iPhone X, XS, 11 Pro, 12 mini or 13 mini', '414x896@2': 'iPhone XR or 11',
  '414x896@3': 'iPhone XS Max or 11 Pro Max', '390x844@3': 'iPhone 12, 13, 14 or 16e', '428x926@3': 'iPhone 12 or 13 Pro Max, or 14 Plus',
  '393x852@3': 'iPhone 14 Pro, 15 or 16', '430x932@3': 'iPhone 14 Pro Max, 15 Plus, 15 Pro Max or 16 Plus', '402x874@3': 'iPhone 16 Pro, 17 or 17 Pro',
  '440x956@3': 'iPhone 16 Pro Max or 17 Pro Max', '420x912@3': 'iPhone Air',
};

/** What the record says of the device: the model, or for an iPhone the likely ones by its screen. */
export function deviceName(d = {}) {
  const system = `${d.system ?? '?'} ${d.version ?? ''}`.trim();
  let model = d.model;
  if (model === 'iPhone' && d.screenW && d.screenH) {
    const likely = IPHONES[`${Math.min(d.screenW, d.screenH)}x${Math.max(d.screenW, d.screenH)}@${d.dpr}`];
    if (likely) model = `likely ${likely}`;
  }
  return `${model ? `${model}, ` : ''}${system}, ${d.browser ?? '?'}`;
}

const size = (w, h) => (w && h ? `${w} x ${h}` : '-');
const cell = (text, title, cls = '') => `<td${cls ? ` class="${cls}"` : ''}${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</td>`;
const figure = (v, red = false, title = '') => cell(v ?? '-', title, red ? 'num slow' : 'num');
const rate = (s, title) => figure(s?.fps, s?.fps < UNDER_FPS, title);

/** What its frames waited for: the script when its work is near the frame time, else the graphics process, or the chip when that is 2 or more frames behind, 3 in Chrome (perf/card_probe.js). */
const ofIt = (s) => (s.work === undefined ? '' : `, ${s.work} ms of it the page's own work`)
  + (s.card === undefined ? '' : `, the graphics process ${s.card} ms more`) + (s.behind === undefined ? '' : `, the chip done ${s.behind} frames later`);

function row(r) {
  const s = r.speed ?? {}, d = r.display ?? {}, dev = r.device ?? {};
  const times = s.p50 === undefined ? '' : `frame time p50 ${s.p50}, p95 ${s.p95}, p99 ${s.p99} ms${ofIt(s)}; ${s.stalls} stalls, longest ${s.stallMax} ms; ${s.secs} s drawn${r.start ? `; before that the start: ${r.start.secs} s at ${r.start.fps} fps, longest stall ${r.start.stallMax} ms` : ''}`;
  const slow = (r.slow ?? []).map((x) => `${x.fps} fps at ${x.t} s: view ${x.view} m, ${x.units} units${ofIt(x)}`).join('\n');
  return `<tr>${cell(String(r.time ?? '').slice(5, 16).replace('T', ' '), `battle ${r.battle}, side ${r.side + 1}, ${r.level}, version ${r.v ?? '?'}`)}
    ${cell(deviceName(dev), [dev.gpu, dev.cores && `${dev.cores} cores`, dev.memory && `${dev.memory} GB`].filter(Boolean).join(', '), 'wrap')}
    ${cell(`${size(dev.screenW, dev.screenH)} at ${dev.dpr ?? '?'}x`, `window ${size(dev.winW, dev.winH)}, safe edges ${dev.safe?.join(' ') ?? '-'}`)}
    ${cell(`${size(d.drawW, d.drawH)} (${d.ratioEnd ?? '?'}x)`, `ratio ${d.ratioStart} at the start, lowest ${d.ratioLow}`)}
    ${cell(`${d.preset ?? '?'} (${d.chosen ?? '?'})`, `${Object.entries(d.layers ?? {}).map(([k, v]) => `${k}:${v}`).join(' ')}; ${d.hz ?? '?'} Hz, 1 of ${d.divisor ?? '?'}${d.reduced ? '; reduced motion' : ''}`)}
    ${rate(s, times)}${figure(s.lowFps, false, slow)}${figure(s.under30)}${rate(r.boom, r.boom?.p50 === undefined ? '' : `frame time p50 ${r.boom.p50}, p95 ${r.boom.p95} ms${ofIt(r.boom)}; lowest second ${r.boom.lowFps ?? '-'} fps`)}</tr>`;
}

const STRETCHES = [['open', 'the first seconds'], ['arrive', 'a unit arriving, or the door'], ['turn', 'turned by hand'], ['rest', 'the rest']];
const frameTimes = (s) => (s?.p50 === undefined ? '' : `frame time p50 ${s.p50}, p95 ${s.p95}, p99 ${s.p99} ms${ofIt(s)}; lowest second ${s.lowFps ?? '-'} fps, ${s.under30} seconds under 30; ${s.stalls} stalls, longest ${s.stallMax} ms; ${s.secs} s drawn`);

function hangarRow(r) {
  const s = r.speed ?? {}, d = r.display ?? {}, dev = r.device ?? {};
  const slow = (r.slow ?? []).map((x) => `${x.fps} fps at ${x.t} s: ${x.stretch}, screen ${x.screen}, ${x.kind ?? 'no unit'}, ${x.parked} parked${ofIt(x)}`).join('\n');
  return `<tr>${cell(String(r.time ?? '').slice(5, 16).replace('T', ' '), `version ${r.v ?? '?'}`)}
    ${cell(deviceName(dev), [dev.gpu, dev.cores && `${dev.cores} cores`, dev.memory && `${dev.memory} GB`].filter(Boolean).join(', '), 'wrap')}
    ${cell(`${size(dev.screenW, dev.screenH)} at ${dev.dpr ?? '?'}x`, `window ${size(dev.winW, dev.winH)}, safe edges ${dev.safe?.join(' ') ?? '-'}`)}
    ${cell(`${size(d.drawW, d.drawH)} (${d.ratio ?? '?'}x)`, d.ratioStart === undefined ? '' : `ratio ${d.ratioStart} at the start of the visit`)}
    ${cell(`${d.preset ?? '?'} (${d.chosen ?? '?'})`, `${Object.entries(d.layers ?? {}).map(([k, v]) => `${k}:${v}`).join(' ')}${d.reduced ? '; reduced motion' : ''}`)}
    ${rate(r.speed, frameTimes(s))}${figure(s.lowFps, false, slow)}${figure(s.under30)}${STRETCHES.map(([k]) => rate(r[k], frameTimes(r[k]))).join('')}${figure(r.openMs === undefined ? undefined : Math.round(r.openMs / 100) / 10)}</tr>`;
}

/** The HTML of the hangar's rows from /admin/api/speeds. */
export function renderHangarSpeeds(rows) {
  if (!rows.length) return '<p class="dash-msg">No visit to the hangar measured yet.</p>';
  return `<div class="speeds"><table><thead><tr><th>Time (UTC)</th><th>Device</th><th>Screen</th><th>Drawn</th><th>Setting</th>
    <th class="num">Mean fps</th><th class="num">Lowest second</th><th class="num">Seconds under 30</th>${STRETCHES.map(([, label]) => `<th class="num">fps, ${label}</th>`).join('')}<th class="num">Opened after s</th></tr></thead>
    <tbody>${rows.map(hangarRow).join('')}</tbody></table></div>`;
}

/** The HTML of the rows from /admin/api/speeds. */
export function renderSpeeds(rows) {
  if (!rows.length) return '<p class="dash-msg">No battle measured yet.</p>';
  return `<div class="speeds"><table><thead><tr><th>Time (UTC)</th><th>Device</th><th>Screen</th><th>Drawn</th><th>Setting</th>
    <th class="num">Mean fps</th><th class="num">Lowest second</th><th class="num">Seconds under 30</th><th class="num">HQ explosion fps</th></tr></thead>
    <tbody>${rows.map(row).join('')}</tbody></table></div>`;
}
