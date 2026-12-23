// Rules (#462, A08a to A08d): every number of RULES, a unit at a time or all units side by side. A change stays in this browser
// (overrides.js) and counts in the test match here; [Publish] sends the difference with the defaults to every new battle.
import { RULES } from '../sim/rules.js';
import { cleanOldDiff, setRules } from '../sim/rules_diff.js';
import { describeLimit, limitError } from '../sim/rules_limits.js';
import { GROUND_SPEED } from '../world/level.js';
import { DEFAULT_LEVEL, LEVELS } from '../net/levels.js';
import { formatMoney } from '../ui/money_format.js';
import { unitName } from '../ui/names.js';
import { applyDiff, diffOf, loadBase, loadDiff, numberPaths, publishBody, saveDiff, snapshot } from './overrides.js';
import { button, chip, esc, icon, plural, unitPic } from './kit.js';
import { BATTLE, SECTIONS, kindsOf, valuesOf } from './rule_values.js';
import { askPublish, byShare, changeBar, redo, showHistory } from './publish_dialog.js';

const defaults = snapshot(RULES);
export { defaults as DEFAULTS };
const VALUES = valuesOf(defaults), BY = new Map(VALUES.map((v) => [v.key, v]));
const get = (o, path) => path.reduce((a, k) => a?.[k], o);
const flat = (diff) => numberPaths(diff ?? {}).map(([p, v]) => [p.join('.'), v]);
/** The rules with `diff` on top of the defaults. */
const rulesWith = (diff) => { const r = snapshot(defaults); applyDiff(r, defaults, diff ?? {}); return r; };
const text = (v, n) => (v.money ? formatMoney(n) : `${n}${v.measure && /^(s|m|m\/s)$/.test(v.measure) ? ` ${v.measure}` : ''}`);
/** How many numbers in this browser differ from what is live (`current`, the published version or null); for the rail. Nothing kept: none. */
export function changedRules(storage, current) {
  const mine = loadDiff(storage), on = loadBase(storage);
  if (!Object.keys(mine).length) return 0;
  const live = rulesWith(cleanOldDiff(current?.diff ?? {}, defaults).diff), a = on ? moved(rulesWith(mine), rulesWith(on), live) : rulesWith(mine);
  return VALUES.filter((v) => get(a, v.path) !== get(live, v.path)).length;
}
/** What differs between two sets of rules, for a list with from and to. */
const listed = (list, a, b) => list.map((v) => ({ unit: v.unit, pic: v.unit ? unitPic(v.unit, 'm') : null, title: v.unit ? unitName(v.unit) : v.section, sub: v.name, from: text(v, get(a, v.path)), to: text(v, get(b, v.path)), by: byShare(get(a, v.path), get(b, v.path)) }));
/** The same of two published diffs (the change log). */
export function rulesChanges(was, to) { const a = rulesWith(was), b = rulesWith(to); return listed(VALUES.filter((v) => get(a, v.path) !== get(b, v.path)), a, b); }
const putIn = (rules, path, n) => { let o = rules; for (const k of path.slice(0, -1)) o = o[k]; o[path.at(-1)] = n; };
/** What `mine` changed on `on`, done on `live` instead: only the changes of this browser move along. */
export function moved(mine, on, live) {
  const out = snapshot(live);
  for (const v of VALUES) if (get(mine, v.path) !== get(on, v.path)) putIn(out, v.path, get(mine, v.path));
  return out;
}

/** Damage a second of a unit with a gun, or null. */
export const perSecond = (r) => (r?.damage > 0 && r.reload > 0 && r.range > 0 ? r.damage * (r.salvo ?? r.rockets ?? 1) / (r.reload + ((r.salvo ?? 1) - 1) * (r.salvoGap ?? 0)) : null);
/** "2nd of 13": the place of `n` in `all`, the highest first. */
export function place(n, all) {
  const k = 1 + all.filter((x) => x > n).length, end = k % 100 > 10 && k % 100 < 14 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[k % 10] ?? 'th';
  return `${k}${end} of ${all.length}`;
}

export function rulesPage(ctx) {
  const { storage, route, wrap, draw, set } = ctx;
  let server = { online: false, enabled: false, current: null, history: [] }, live = rulesWith(loadBase(storage)), bad = new Map(); // key -> what was typed
  const rules = rulesWith(loadDiff(storage));
  let bare = Object.keys(loadDiff(storage)).length > 0 && !loadBase(storage); // kept before `on` was: the whole diff is taken as changed here
  const side = route.part === 'side', open = new Set(['survive', 'shoot']);
  const at = route.query.get('of') ?? 'light', kinds = kindsOf(VALUES), of = kinds.includes(at) || BATTLE.some(([id]) => id === at) ? at : 'light';
  let find = route.query.get('find') ?? '', level = DEFAULT_LEVEL;
  const now = (v) => get(rules, v.path), was = (v) => get(live, v.path);
  const changed = () => VALUES.filter((v) => now(v) !== was(v));
  const href = (id) => `#rules?of=${id}`;

  const marks = (v) => { // the same number of the other units on a line, live as a white dot, the change as a yellow one
    if (!v.unit) return '';
    const others = VALUES.filter((o) => o.unit && o.own === v.own && o.unit !== v.unit).map((o) => now(o)), all = [...others, now(v), was(v)], lo = Math.min(...all), hi = Math.max(...all), x = (n) => 6 + 228 * (hi > lo ? (n - lo) / (hi - lo) : 0.5);
    return `<svg width="240" height="22" viewBox="0 0 240 22" aria-hidden="true"><rect x="0" y="9" width="240" height="4" rx="2" fill="#262A2E"/>${others.map((n) => `<rect x="${x(n) - 1}" y="5" width="2" height="12" fill="#989287"/>`).join('')}<circle cx="${x(was(v))}" cy="11" r="6" fill="#F1ECE2"/>${now(v) !== was(v) ? `<circle cx="${x(now(v))}" cy="11" r="7" fill="#F5C400"/>` : ''}</svg>`;
  };
  const limits = (v) => `Allowed: ${describeLimit(v.key)}. Default ${v.def}${v.money ? ` (${formatMoney(v.def)})` : ''}`;
  const right = (v) => (bad.has(v.key) ? `<span class="bad">${esc(bad.get(v.key).why)}</span>` : now(v) !== was(v) ? `<span class="soft">was ${esc(text(v, was(v)))}</span><br><button type="button" class="link" data-undo="${v.key}">Undo</button>` : '');
  const row = (v, { long = false } = {}) => `<li class="val" data-row="${v.key}">${long ? (v.unit ? unitPic(v.unit, 'm') : '<span></span>') : ''}<label for="f-${v.key}" title="${esc(`${v.why}\n${limits(v)}`)}"><b>${esc(long ? v.title : v.name)}</b>${long ? `<small class="mono dim">${v.key}</small><small>${esc(limits(v))}</small>` : `<small>${esc(v.hint)}</small>`}</label><span class="marks">${marks(v)}</span>
    <input class="num ${bad.has(v.key) ? 'bad' : now(v) !== was(v) ? 'changed' : ''}" id="f-${v.key}" data-value="${v.key}" inputmode="decimal" autocomplete="off" value="${esc(bad.get(v.key)?.text ?? now(v))}"><span class="soft">${v.money ? esc(formatMoney(now(v))) : esc(v.measure)}</span><span class="was">${right(v)}</span></li>`;
  const listOf = (values, o) => `<ul class="vals${o?.long ? ' long' : ''}">${values.map((v) => row(v, o)).join('')}</ul>`;

  function unitHead(kind) {
    const r = rules[kind], l = live[kind], mine = VALUES.filter((v) => v.unit === kind), guns = kinds.filter((k) => perSecond(rules[k]) !== null), ps = perSecond(r), psWas = perSecond(l);
    const fact = (name, a, b, shown, rank) => `<div><small>${name}</small><b class="big ${a !== b ? 'changedtext' : ''}">${esc(shown(a))}</b><small>${a !== b ? `was ${esc(shown(b))}` : esc(rank)}</small></div>`;
    const list = kinds.filter((k) => rules.cost[k] !== undefined);
    return `<section class="card unithead">${unitPic(kind, 'l')}<div><b class="big">${esc(unitName(kind))}</b><small>${mine.length} values</small></div>
      ${fact('Health', r.hp, l.hp, String, place(r.hp, kinds.map((k) => rules[k].hp)))}
      ${ps === null ? '' : fact('Damage a second', ps, psWas, (n) => String(Math.round(n * 10) / 10), place(ps, guns.map((k) => perSecond(rules[k])))) + fact('Range', r.range, l.range, (n) => `${n} m`, place(r.range, guns.map((k) => rules[k].range)))}
      ${fact('Top speed', r.speedFactor, l.speedFactor, (n) => `${Math.round(n * GROUND_SPEED.grass * 10) / 10} m/s`, place(r.speedFactor, kinds.map((k) => rules[k].speedFactor)))}
      ${rules.cost[kind] === undefined ? '' : fact('Price', rules.cost[kind], live.cost[kind], formatMoney, place(rules.cost[kind], list.map((k) => rules.cost[k])))}</section>`;
  }
  function fold(id, title, sub, values) {
    if (!values.length) return '';
    const n = values.filter((v) => now(v) !== was(v)).length;
    return `<details class="card fold" data-fold="${id}"${open.has(id) || n ? ' open' : ''}><summary>${icon('down', 18)}<h2>${esc(title)}</h2><span class="soft">${esc(sub)}</span><span class="dim">${n ? chip(`${n} changed`, 'accent') : plural(values.length, 'value')}</span></summary>${listOf(values)}</details>`;
  }
  function oneByOne() {
    const group = BATTLE.find(([id]) => id === of), n = (id) => VALUES.filter((v) => v.page === id && now(v) !== was(v)).length;
    const link = (id, name, pic) => `<li><a href="${href(id)}"${id === of ? ' aria-current="true"' : ''}>${pic}<span>${esc(name)}</span><span class="count">${n(id) || ''}</span></a></li>`;
    const body = group ? group[2].map((g) => { const list = VALUES.filter((v) => v.page === of && v.section === g); open.add(g); return fold(g, g, '', list); }).join('')
      : unitHead(of) + SECTIONS.map((s) => { const list = VALUES.filter((v) => v.unit === of && v.section === s.id); return fold(s.id, s.title, s.sub, s.keys ? list.sort((a, b) => s.keys.indexOf(a.own) - s.keys.indexOf(b.own)) : list); }).join('');
    const choose = (id, name) => `<option value="${id}"${id === of ? ' selected' : ''}>${esc(name)}${n(id) ? `, ${n(id)} changed` : ''}</option>`;
    return `<label class="pick narrow"><span>Show</span><select data-key="of"><optgroup label="Units">${kinds.map((k) => choose(k, unitName(k))).join('')}</optgroup><optgroup label="The battle">${BATTLE.map(([id, name]) => choose(id, name)).join('')}</optgroup></select>${icon('down', 16)}</label><div class="rules"><nav class="card list" aria-label="Units and the battle"><h3>UNITS</h3><ul>${kinds.map((k) => link(k, unitName(k), unitPic(k))).join('')}</ul><h3>THE BATTLE</h3><ul>${BATTLE.map(([id, name]) => link(id, name, '')).join('')}</ul></nav><div class="wrap" style="align-content:start">${body}</div></div>`;
  }
  const COLUMNS = [['Health', 'hp'], ['Damage', 'damage'], ['Reload', 'reload'], ['A second', null], ['Range', 'range'], ['Speed', 'speedFactor'], ['Price', 'cost'], ['Aim', 'accuracy'], ['Size', 'size']];
  function sideBySide() {
    const sort = route.query.get('sort') ?? 'cost', value = (k, own, r = rules) => (own === null ? perSecond(r[k]) : own === 'cost' ? r.cost[k] : ['damage', 'reload', 'range', 'accuracy'].includes(own) && perSecond(r[k]) === null ? undefined : r[k][own]) ?? null;
    const key = COLUMNS.find(([, own]) => (own ?? 'second') === sort) ?? COLUMNS[6], tops = COLUMNS.map(([, own]) => Math.max(...kinds.map((k) => value(k, own) ?? 0)));
    const list = [...kinds].sort((a, b) => (value(a, key[1]) ?? Infinity) - (value(b, key[1]) ?? Infinity));
    return `<section class="card"><div class="scroll"><table class="side"><thead><tr><th>Unit</th>${COLUMNS.map((c) => `<th class="r"><a href="${esc(set({ sort: c[1] ?? 'second' }))}" class="${c === key ? '' : 'dim'}">${c[0]}</a></th>`).join('')}</tr></thead><tbody>
      ${list.map((k) => `<tr data-href="${href(k)}" tabindex="0"><td><span class="cellunit">${unitPic(k, 'm')}${esc(unitName(k))}</span></td>${COLUMNS.map(([, own], i) => { const v = value(k, own), c = v !== null && v !== value(k, own, live); return `<td class="r ${c ? 'ch' : ''}"><b>${v === null ? '-' : own === 'cost' ? esc(formatMoney(v)) : Math.round(v * 100) / 100}</b>${v === null ? '' : `<span class="bar"><i class="${c ? 'yellow' : own === null ? 'steel' : 'blue'}" style="width:${100 * v / (tops[i] || 1)}%"></i></span>`}</td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>`;
  }
  const found = () => { const words = find.toLowerCase().split(/\s+/).filter(Boolean); return VALUES.filter((v) => { const t = `${v.title} ${v.name} ${v.key} ${v.why} ${v.section}`.toLowerCase(); return words.every((w) => t.includes(w)); }).sort((a, b) => ((w) => w(b) - w(a))((v) => words.filter((x) => `${v.title} ${v.key}`.toLowerCase().includes(x)).length)); };
  const results = () => { const list = found(), shown = list.slice(0, 80); return `<section class="card">${list.length ? listOf(shown, { long: true }) + (list.length > shown.length ? `<p class="note">${list.length - shown.length} more: type more words.</p>` : '') : '<p class="soft">No value matches the search.</p>'}</section>`; };

  const bar = () => { const c = changed(); return changeBar({ n: c.length + [...bad.keys()].filter((k) => !c.some((v) => v.key === k)).length, text: c.map((v) => v.title).join(', '), bad: bad.size ? `${bad.size === 1 ? 'One value is' : `${bad.size} values are`} not allowed: fix the red field first` : '',
    right: `${button('Undo all', { id: 'undoall', kind: 'quiet', ic: 'undo' })}${tools()}${button('Review and publish', { id: 'pub', kind: 'go', attrs: bad.size || !server.enabled || !c.length ? `disabled title="${server.enabled ? '' : 'The server has no ADMIN_TOKEN, or did not answer'}"` : '' })}` }); };
  /** A match with these values, on a level: in the bar, or next to the search while nothing is changed. */
  const tools = () => `<label class="pick"><span>Level</span><select id="lvl">${LEVELS.map((l) => `<option value="${esc(l.name)}"${l.name === level ? ' selected' : ''}>${esc(`${l.label} (${l.name})`)}</option>`).join('')}</select>${icon('down', 16)}</label>${button('Test', { id: 'test', ic: 'battles', attrs: bad.size ? 'disabled' : '' })}`;
  const badge = () => ctx.count('rules', changed().length);

  function body() { return find ? results() : side ? sideBySide() : oneByOne(); }
  function show() {
    const version = server.online ? (server.current ? `Live: version ${server.current.id}` : 'Live: the defaults') : 'Server not reachable';
    if (!draw({ title: 'Rules', sub: side ? 'All units next to each other' : 'Every number of a battle', right: `${chip(version, server.online ? 'good' : 'warn', true)}<nav class="tabs" aria-label="View"><a href="${href(of)}"${side ? '' : ' aria-current="page"'}>One by one</a><a href="#rules/side"${side ? ' aria-current="page"' : ''}>Side by side</a></nav>${button('Copy changes', { id: 'copy', ic: 'copy' })}${button('History', { id: 'hist', ic: 'audit' })}` },
      `<div class="bar2"><span class="field" style="flex:0 1 420px">${icon('search', 16)}<input type="search" id="q" placeholder="Search a value ( / )" aria-label="Search a value" value="${esc(find)}"></span><span class="soft" id="legend">White: live now. Yellow: your change. Lines: the other units</span><span class="grow"></span><span class="bar2" id="tools"></span></div><div id="body">${body()}</div><div id="bar">${bar()}</div>`)) return;
    paintBar(); wire();
  }
  const $ = (id) => wrap.querySelector(`#${id}`);
  const paintBar = () => { $('bar').innerHTML = bar(); $('tools').innerHTML = changed().length || bad.size ? '' : tools(); badge(); };
  const repaint = () => { $('body').innerHTML = body(); paintBar(); };
  /** What is typed stays in this browser; the same as live: nothing to keep, so the next version published elsewhere shows as it is. */
  const keep = () => saveDiff(storage, changed().length ? diffOf(rules, defaults) : {}, diffOf(live, defaults));
  const put = (v, n) => putIn(rules, v.path, n);

  function wire() {
    const q = $('q');
    q.oninput = () => { find = q.value; $('body').innerHTML = body(); };
    q.onkeydown = (e) => { if (e.key === 'Escape') { q.value = find = ''; repaint(); q.blur(); } };
    $('body').addEventListener('input', (e) => {
      const v = BY.get(e.target.dataset.value);
      if (!v) return;
      const typed = e.target.value.trim(), n = typed === '' ? NaN : Number(typed), why = typed === '' ? 'needs a number' : limitError(v.key, n);
      if (why) bad.set(v.key, { text: e.target.value, why: `${v.name} ${why}. Allowed: ${describeLimit(v.key)}` }); else { bad.delete(v.key); put(v, n); keep(); }
      const li = e.target.closest('li'); // the row round the field, so the caret stays where it is
      e.target.className = `num ${why ? 'bad' : n !== was(v) ? 'changed' : ''}`;
      li.querySelector('.was').innerHTML = right(v); li.querySelector('.marks').innerHTML = marks(v);
      paintBar();
    });
    $('body').addEventListener('change', (e) => { if (e.target.dataset.value && !find) redo($('body'), body(), '.unithead, .list .count, summary .dim'); }); // the sums: the fields stay, so a click or a Tab that ends the typing goes where it was going
    $('body').addEventListener('toggle', (e) => { const id = e.target.dataset?.fold; if (id) open[e.target.open ? 'add' : 'delete'](id); }, true);
    $('body').addEventListener('click', (e) => { const key = e.target.dataset?.undo; if (key) { bad.delete(key); put(BY.get(key), was(BY.get(key))); keep(); repaint(); } });
    wrap.querySelector('#tools').onclick = (e) => { if (e.target.closest('#test')) test(); };
    for (const id of ['bar', 'tools']) $(id).addEventListener('change', (e) => { if (e.target.id === 'lvl') level = e.target.value; });
    $('bar').addEventListener('click', (e) => {
      const id = e.target.closest('button')?.id;
      if (id === 'undoall') { bad = new Map(); setRules(rules, defaults, server.current?.diff ?? {}); keep(); repaint(); ctx.toast('Everything is as it is live'); }
      if (id === 'test') test();
      if (id === 'pub') review();
    });
    $('copy').onclick = async () => { try { await navigator.clipboard.writeText(JSON.stringify(diffOf(rules, defaults), null, 2)); ctx.toast('Copied: what differs from the defaults'); } catch { ctx.toast('The browser refused to copy'); } };
    $('hist').onclick = () => showHistory(wrap, { history: [...server.history], current: server.current?.id, lines: (v) => flat(v.diff).map(([k, n]) => `${BY.get(k)?.title ?? k}: ${BY.has(k) ? BY.get(k).def : '?'} > ${n}`), load });
  }
  /** Puts version `v` in the form; false when there are changes that the owner wants to keep. */
  function load(v) {
    const own = changed().length;
    if (own && !window.confirm(`${plural(own, 'change')} of yours in the form ${own === 1 ? 'is' : 'are'} not published and will be lost. Go on?`)) return false;
    const o = cleanOldDiff(v.diff, defaults); bad = new Map(); setRules(rules, defaults, o.diff); keep(); repaint();
    ctx.toast(`${v.id ? `Version ${v.id} is` : 'The defaults are'} in the form${o.left.length ? `; ${plural(o.left.length, 'old rule')} left out: ${o.left.join(', ')}` : ''}`);
    return true;
  }
  const test = () => { saveDiff(storage, diffOf(rules, defaults), diffOf(live, defaults)); window.location.href = `${new URL('.', window.location.href).pathname}?sandbox&vsbot&level=${level}`; };
  async function review() {
    const was_ = server.current?.id ?? 0;
    await refresh(); // what is live may be newer than this page
    if (!ctx.alive() || !server.online) return;
    if ((server.current?.id ?? 0) !== was_) ctx.toast(`Version ${server.current?.id ?? 0} was published meanwhile: your changes are on top of it now`);
    const c = changed(), base = server.current?.id ?? 0, next = (server.history[0]?.id ?? server.current?.id ?? 0) + 1;
    if (!c.length || bad.size) return;
    askPublish(wrap, { title: `Publish ${plural(c.length, 'change')}`, sub: `${c.length === 1 ? 'It becomes' : 'They become'} version ${next}, for every new battle. Running battles do not change.`, test,
      changes: listed(c, live, rules),
      publish: async (note) => {
        const r = await ctx.call('/admin/api/rules', { method: 'POST', body: publishBody(diffOf(rules, defaults), note, base) });
        if (r.status === 409 && /meanwhile/.test(r.data?.error)) { review(); return null; }
        if (!r.ok) return r.status ? `Not published: ${r.data?.error ?? r.status}` : 'Not published: the server did not answer.';
        ctx.toast(`Version ${r.data.version.id} is live for every new battle`);
        await refresh();
        return null;
      } });
  }
  async function refresh() {
    const r = await ctx.call('/admin/api/rules');
    if (!ctx.alive()) return;
    server = r.ok ? { online: true, enabled: !!r.data.enabled && !ctx.local(), current: r.data.current ?? null, history: Array.isArray(r.data.history) ? r.data.history : [] } : { online: false, enabled: false, current: null, history: [] };
    if (server.online) {
      const next = rulesWith(cleanOldDiff(server.current?.diff ?? {}, defaults).diff);
      if (!bare) setRules(rules, defaults, diffOf(moved(rules, live, next), defaults));
      live = next; bare = false; keep();
    }
    show();
  }
  refresh().then(() => ctx.fromLog(() => server, load, review));
}
