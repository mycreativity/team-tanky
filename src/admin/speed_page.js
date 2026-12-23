// Speed (#462, A06): how smoothly the game runs on real phones, from the speed records (battles) and the hangar visits.
import { UNDER_FPS } from '../perf/battle_speed.js';
import { inPeriod } from './insights.js';
import { byPhone, firstSeen, shortPhone, waits, SLOW_SECOND_FPS } from './speed_numbers.js';
import { FLOOR_FPS, slowerRule } from './stand_out.js';
import { deviceName } from './speed_table.js';
import { levelsOf, readSpeeds } from './records.js';
import { MIN_JUDGE, PERIOD, button, card, clock, dayName, esc, failed, few, legend, lines, meters, nothing, pick, plural, share, some, table, when } from './kit.js';
import { dialog } from './publish_dialog.js';

const WAITS = [['chip', 'Graphics chip', 'blue'], ['script', 'Script of the game', 'violet'], ['process', 'Graphics process', 'teal'], ['unclear', 'No single cause', 'steel'], ['unmeasured', 'Not measured', 'steel']];
const TONES = ['blue', 'amber', 'teal', 'violet', 'steel'], VERSIONS = 12, PHONES = 5;
const fps = (v) => (Number.isFinite(v) ? `${Math.round(v)} fps` : '-');
const red = (v, text) => (Number.isFinite(v) && v < UNDER_FPS ? `<span class="bad">${text}</span>` : text);
const mean = (xs) => { const l = xs.filter(Number.isFinite); return l.length ? { v: l.reduce((a, b) => a + b, 0) / l.length, n: l.length } : null; };

/** The HTML of everything one record holds, in words. */
export function recordHtml(r, hangar) {
  const d = r.device ?? {}, x = r.display ?? {}, s = r.speed ?? {};
  const own = (y) => [Number.isFinite(y.work) && `script ${y.work} ms`, Number.isFinite(y.card) && `graphics process ${y.card} ms`, Number.isFinite(y.behind) && `chip ${y.behind} frames later`].filter(Boolean).join(', ');
  const size = (a, b) => (a && b ? `${a} x ${b}` : '-');
  const facts = [['Phone', deviceName(d)], ['Screen', `${size(d.screenW, d.screenH)} at ${d.dpr ?? '?'}x, window ${size(d.winW, d.winH)}`], ['Drawn at', `${size(x.drawW, x.drawH)}, ratio ${x.ratioStart ?? '?'} to ${x.ratioEnd ?? x.ratio ?? '?'}${x.ratioLow ? `, lowest ${x.ratioLow}` : ''}`], ['Setting', `${x.preset ?? '?'} (${x.chosen ?? '?'})${x.hz ? `, ${x.hz} Hz, 1 of ${x.divisor ?? '?'}` : ''}${x.reduced ? ', reduced motion' : ''}`],
    ['Layers', Object.entries(x.layers ?? {}).map(([k, v]) => `${k} ${v}`).join(', ') || '-'], ['Hardware', [d.gpu, d.cores && `${d.cores} cores`, d.memory && `${d.memory} GB`].filter(Boolean).join(', ') || '-'],
    ['Speed', `${fps(s.fps)}, slowest second ${fps(s.lowFps)}, ${s.under30 ?? '-'} of ${Math.round(s.secs ?? 0)} s under ${FLOOR_FPS} fps`], ['Frame time', s.p50 === undefined ? '-' : `p50 ${s.p50}, p95 ${s.p95}, p99 ${s.p99} ms${own(s) ? `; ${own(s)}` : ''}; ${s.stalls} stalls, longest ${s.stallMax} ms`],
    ...(r.start ? [['The start', `${r.start.secs} s at ${fps(r.start.fps)}, longest stall ${r.start.stallMax} ms`]] : []), ...(r.boom ? [['HQ explosion', `${fps(r.boom.fps)}, slowest second ${fps(r.boom.lowFps)}`]] : []),
    ...(hangar ? [['open', 'Opening'], ['arrive', 'A unit arriving'], ['turn', 'Turned by hand'], ['rest', 'The rest']].filter(([k]) => r[k]).map(([k, t]) => [t, fps(r[k].fps)]) : []), ...(r.openMs === undefined ? [] : [['Opened after', `${Math.round(r.openMs / 100) / 10} s`]]), ['Release', r.v ?? '-']];
  const slow = (r.slow ?? []).map((y) => ({ cells: [hangar ? `${y.t} s` : clock(y.t), `<b>${red(y.fps, fps(y.fps))}</b>`, esc(hangar ? `${y.stretch ?? ''}, ${y.parked ?? 0} parked` : `${y.units ?? '-'} units, view ${y.view ?? '-'} m`), esc(own(y) || '-')] }));
  return `<div class="dhead"><h1>${hangar ? 'A visit to the hangar' : 'A battle'}</h1>${button('Close', { attrs: 'data-close' })}</div><p class="soft">${esc(when(r.time, { time: true }))}${r.level ? ` on ${esc(r.level)}` : ''}</p>
    <dl class="facts2">${facts.map(([a, b]) => `<dt>${a}</dt><dd>${esc(b)}</dd>`).join('')}</dl>${slow.length ? `<h2>The slowest seconds</h2>${table([['At'], ['Speed'], ['What was there'], ['It waited for']], slow)}` : ''}${r.battle ? `<p><a class="link" href="#battles/all?battle=${esc(r.battle)}" data-close>Open the battle</a></p>` : ''}`;
}

/** One phone, release by release, the newest first. */
const phoneHtml = (p) => `<div class="dhead"><h1>${esc(p.phone)}</h1>${button('Close', { attrs: 'data-close' })}</div><p class="soft">Release by release, the newest first</p>${table([['Release'], ['First seen'], ['Records', 'r'], ['Usual speed', 'r'], ['Slowest second', 'r'], ['Under 30 fps', 'r'], ['HQ explosion', 'r']],
  [...p.versions].reverse().map((v) => ({ cells: [`<span class="mono">${esc(v.v)}</span>`, v.first ? esc(when(v.first)) : '-', `${v.n}${few(v.n, 5)}`, `<b>${red(v.fps, fps(v.fps))}</b>`, red(v.lowFps, fps(v.lowFps)), v.under30 ? share(v.under30) : '-', red(v.boom, fps(v.boom))] })))}`;

export async function speedPage(ctx) {
  const { route, draw, set, wrap } = ctx, q = (k, d) => route.query.get(k) ?? d;
  const head = { title: 'Speed', sub: 'How smoothly the game runs on real phones' };
  const s = await readSpeeds(ctx);
  if (!ctx.alive() || s.status === 401) return;
  if (!s.data) { draw(head, `<section class="card">${failed(s.status)}</section>`); return; }
  const days = Number(q('days', 30)), level = q('level', 'all'), where = q('where', 'both'), d = s.data;
  head.right = pick('Period', 'days', PERIOD, days) + pick('Level', 'level', levelsOf(d.all), level) + pick('Where', 'where', [['both', 'Battles and hangar'], ['battles', 'Battles'], ['hangar', 'Hangar']], where);
  const now = (x) => inPeriod(x.time, days), on = (x) => level === 'all' || x.level === level;
  const inB = where !== 'hangar', inH = where !== 'battles', battles = inB ? d.all.filter((x) => now(x) && on(x)) : [], hangar = inH ? d.allHangar.filter(now) : [], records = [...battles, ...hangar];
  const lastB = inB ? d.speeds.filter((x) => now(x) && on(x)) : [], lastH = inH ? d.hangar.filter(now) : [];
  if (!records.length) { draw(head, `<section class="card">${nothing('Nothing measured with these choices', 'The app measures every battle and every visit to the hangar.')}</section>`); return; }
  const seen = firstSeen([...d.all, ...d.allHangar]), phones = byPhone(records, seen, shortPhone);
  // the versions that were measured, in the order they were first seen
  const versions = [...new Set(records.map((r) => r.v).filter((v) => typeof v === 'string'))].sort((a, b) => (seen.get(a) < seen.get(b) ? -1 : 1)).slice(-VERSIONS);
  const lined = phones.slice(0, PHONES).map((p, i) => ({ name: p.phone, tone: TONES[i], values: versions.map((v) => { const x = p.versions.find((y) => y.v === v); return x?.fps ?? null; }) }));
  let last = null; // a version in which a phone was not measured does not break its line
  for (const l of lined) { last = null; l.values = l.values.map((v, i, all) => { if (v !== null) { last = v; return v; } return last !== null && all.slice(i).some((x) => x !== null) ? last : null; }); }
  const slower = [...slowerRule(battles, 'battles', seen).findings, ...slowerRule(hangar, 'the hangar', seen).findings].sort((a, b) => b.weight - a.weight)[0];
  const moment = (label, list, get) => { const m = mean(list.map(get)); return m && { label, n: m.v, of: 60, value: fps(m.v), tone: m.v < UNDER_FPS ? 'red' : m.v < 48 ? 'amber' : 'blue', note: m.n < MIN_JUDGE ? `${plural(m.n, 'time')} measured` : '' }; };
  const moments = [moment('The battle', lastB, (r) => r.speed?.fps), moment('Its first seconds', lastB, (r) => r.start?.fps), moment('HQ explosion', lastB, (r) => r.boom?.fps), moment('Hangar opens', lastH, (r) => r.open?.fps), moment('A unit arrives', lastH, (r) => r.arrive?.fps), moment('Turned by hand', lastH, (r) => r.turn?.fps), moment('Hangar, the rest', lastH, (r) => r.rest?.fps)].filter(Boolean);
  const w = waits(records), why = (p) => (p.waits.total ? WAITS.find(([k]) => k === Object.entries(p.waits).filter(([x]) => x !== 'total').sort((a, b) => b[1] - a[1])[0][0])[1] : 'Nothing');
  const all = [...lastB.map((r) => [r, false]), ...lastH.map((r) => [r, true])].sort((a, b) => (a[0].time < b[0].time ? 1 : -1)), more = q('more', '') === '1', shown = more ? all : all.slice(0, 8);
  if (!draw(head, `<div class="grid"><div class="s8">${card('Speed per phone, release by release', '', legend(lined.map((l) => [l.name, l.tone])) + lines(versions.map((v) => dayName(seen.get(v).slice(0, 10))), lined, { scale: [0, 15, 30, 45, 60], floor: { at: FLOOR_FPS, text: `Floor: ${FLOOR_FPS} fps` }, h: 300, format: (v) => String(Math.round(v)), label: 'Frames a second per phone and release' }))}</div>
    <div class="s4 stackcol">${card('Which moment is slow', 'Of the last 50 battles and 50 visits', moments.length ? meters(moments) : '<p class="soft">Nothing measured.</p>')}${slower ? `<section class="card edgebad"><b>${esc(slower.title)}</b><p class="soft">${esc(slower.text)}</p></section>` : ''}</div>
    <div class="s8">${card('Phones, the slowest first', 'A row opens the phone release by release', table([['Phone'], ['Records', 'r'], ['Usual speed', 'r'], ['Slowest second', 'r'], ['Under 30 fps', 'r'], ['HQ explosion', 'r'], ['Waits for', 'n']], [...phones].sort((a, b) => (a.fps ?? 99) - (b.fps ?? 99)).map((p) => ({ href: `~${phones.indexOf(p)}`, cells: [`<b>${esc(p.phone)}</b>`, `${p.n}${few(p.n, 5)}`, `<b>${red(p.fps, fps(p.fps))}</b>`, red(p.lowFps, fps(p.lowFps)), p.under30 ? `<span class="${p.under30.n / p.under30.of > 0.01 ? 'bad' : ''}">${share(p.under30)}</span>` : '-', red(p.boom, fps(p.boom)), why(p)] }))))}</div>
    <div class="s4">${card('What slow phones wait for', `${plural(w.total, 'second')} under ${SLOW_SECOND_FPS} fps`, w.total ? meters(WAITS.filter(([k]) => w[k]).map(([k, label, tone]) => ({ label, n: w[k], of: w.total, value: share({ n: w[k], of: w.total }), tone })), { cls: 'tall' }) : '<p class="soft">No slow second.</p>')}</div>
    <div class="s12">${card('Single battles and visits', 'Newest first, of the last 50 of each. A row opens everything that was measured', table([['Time'], ['Where'], ['Phone'], ['Setting'], ['Drawn at'], ['Speed', 'r'], ['Slowest second', 'r'], ['Release']], shown.map(([r, h], i) => ({ href: `!${i}`, cells: [esc(when(r.time, { time: true })), h ? 'Hangar' : esc(r.level ?? 'Battle'), esc(shortPhone(r.device)), esc(r.display?.preset ?? '-'), r.display?.drawW ? `${r.display.drawW} x ${r.display.drawH}` : '-', `<b>${red(r.speed?.fps, fps(r.speed?.fps))}</b>`, red(r.speed?.lowFps, fps(r.speed?.lowFps)), `<span class="mono dim">${esc(r.v ?? '-')}</span>`] }))), { right: all.length > shown.length ? `<a class="link" href="${esc(set({ more: 1 }))}">All ${all.length}</a>` : '' })}</div></div>`)) return;
  // a row opens its record or its phone here, not another address
  for (const tr of wrap.querySelectorAll('tr[data-href^="~"]')) {
    const p = phones[Number(tr.dataset.href.slice(1))], open = (e) => { e.stopPropagation(); dialog(wrap, phoneHtml(p), { label: p.phone }); };
    delete tr.dataset.href; tr.className = 'go'; tr.onclick = open; tr.onkeydown = (e) => { if (e.key === 'Enter') open(e); };
  }
  for (const tr of wrap.querySelectorAll('tr[data-href^="!"]')) {
    const [r, h] = shown[Number(tr.dataset.href.slice(1))], open = (e) => { e.stopPropagation(); dialog(wrap, recordHtml(r, h), { label: 'Speed record' }); };
    delete tr.dataset.href; tr.className = 'go'; tr.onclick = open; tr.onkeydown = (e) => { if (e.key === 'Enter') open(e); };
  }
}
