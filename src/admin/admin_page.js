// ?admin (polish task 22, t39): a desktop page in place of the game to tweak every number of RULES,
// start an offline test match against the bot with them, and publish them to the server for all NEW
// online matches. Built by walking the RULES defaults (a new number appears by itself; its group and
// explanation are in groups.js). The changes live in localStorage as a diff (overrides.js); only the
// offline match (?sandbox) applies them locally. [Publish] POSTs the diff to /admin/api/rules (token in
// localStorage 'wolfram.admin.token', asked once); the history of versions comes from GET /admin/api/rules.
import { RULES } from '../sim/rules.js';
import { LEVELS, DEFAULT_LEVEL } from '../net/levels.js';
import { snapshot, numberPaths, applyDiff, diffOf, loadDiff, saveDiff, publishBody } from './overrides.js';
import { setRules, cleanOldDiff } from '../sim/rules_diff.js';
import { describeLimit, limitError, isMoneyPath } from '../sim/rules_limits.js';
import { formatMoney } from '../ui/money_format.js';
import { groupOf, EXPLAIN } from './groups.js';
import { createSoundsSection, SOUNDS_CSS } from './sounds_section.js';
import { createDashboardSection, DASH_CSS } from './dashboard_section.js';
import { createProgressSection, PROGRESS_CSS } from './progress_section.js';

// The top-level sections of the app. Each owns the sidebar (`nav.side`), the `main` pane and the drawer
// (`aside.hist`) while it is current; a new section (Sounds) adds an entry here and its own builder.
export const SECTIONS = [{ id: 'rules', label: 'Rules' }, { id: 'sounds', label: 'Sounds' }, { id: 'dash', label: 'Dashboard' }, { id: 'progress', label: 'Progress' }]; // Progress: the player journey's ranks, prices and rewards (#270)

export const TOKEN_KEY = 'wolfram.admin.token';

/** The changed numbers of a diff as [dotted path, value], sorted. */
export const flat = (diff) => numberPaths(diff).map(([p, v]) => [p.join('.'), v]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
export const sameDiff = (a, b) => JSON.stringify(flat(a)) === JSON.stringify(flat(b));

const CSS = `
.adm{position:fixed;inset:0;display:grid;grid-template-rows:auto minmax(0,1fr);grid-template-columns:220px minmax(0,1fr) 340px;grid-template-areas:"top top top" "side main hist";
  background:rgb(var(--shade-rgb));color:var(--ink);font:var(--text-m)/1.4 var(--font-ui);min-width:1000px;-webkit-user-select:text;user-select:text}
.adm.nohist{grid-template-columns:220px minmax(0,1fr) 0}
.adm *{box-sizing:border-box}
.adm button,.adm select,.adm input{font:inherit;color:inherit}
.adm button,.adm select{padding:6px 12px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--ink-rgb),.08);cursor:pointer}
.adm button:hover{background:rgba(var(--ink-rgb),.16)}
.adm select option{color:var(--ink-dark)}
.adm button.go{background:var(--ink);color:var(--ink-dark);border-color:var(--ink);font-weight:600}
.adm button.pub{background:var(--warn);color:var(--ink-dark);border-color:var(--warn);font-weight:600}
.adm button:disabled{opacity:.4;cursor:default}
.adm :focus-visible{outline:2px solid var(--late);outline-offset:1px}
.adm .top{grid-area:top;display:flex;gap:var(--space-4);align-items:center;padding:10px 16px;background:rgb(var(--panel-rgb));border-bottom:1px solid rgba(var(--ink-rgb),.2)}
.adm .top h1{margin:0;font-size:var(--text-l);font-weight:600;letter-spacing:.02em;white-space:nowrap}
.adm .tabs{display:flex;gap:4px}
.adm .tab{border-color:transparent;background:none}
.adm .tab[aria-current=true]{background:rgba(var(--ink-rgb),.16);border-color:rgba(var(--ink-rgb),.35)}
.adm .pill{padding:3px 10px;border-radius:99px;font-size:var(--text-s);border:1px solid rgba(var(--ink-rgb),.3);white-space:nowrap}
.adm .pill.live{border-color:var(--you);color:var(--you)} .adm .pill.dirty{border-color:var(--warn);color:var(--warn)} .adm .pill.off{color:rgba(var(--ink-rgb),.6)}
.adm .grow{flex:1;min-width:0}
.adm .top input{width:220px;padding:6px 8px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.25)}
.adm #note{color:var(--late);font-size:var(--text-s);margin:10px 2px 0}
.adm .side{grid-area:side;overflow:auto;padding:12px;border-right:1px solid rgba(var(--ink-rgb),.15);background:rgba(var(--panel-rgb),.45)}
.adm .side input{width:100%;padding:7px 8px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.25);margin-bottom:10px}
.adm .side a{display:flex;justify-content:space-between;align-items:center;padding:7px 10px;border-radius:var(--radius-s);color:var(--ink);text-decoration:none;cursor:pointer}
.adm .side a:hover,.adm .side a:focus-visible{background:rgba(var(--ink-rgb),.12)}
.adm .badge{min-width:22px;text-align:center;padding:0 7px;border-radius:99px;background:var(--warn);color:var(--ink-dark);font-size:var(--text-xs);font-weight:700}
.adm .badge.zero{visibility:hidden}
.adm .side .hint{margin:12px 4px 0;font-size:var(--text-xs);color:rgba(var(--ink-rgb),.6)}
.adm .main{grid-area:main;overflow:auto;padding:16px 24px 60px}
.adm fieldset{border:1px solid rgba(var(--ink-rgb),.18);border-radius:var(--radius-m);background:rgba(var(--panel-rgb),.55);margin:0 0 16px;padding:6px 16px 10px;max-width:820px;min-width:0}
.adm legend{font-size:var(--text-l);font-weight:600;padding:0 8px}
.adm .row{display:grid;grid-template-columns:minmax(0,1fr) 110px 110px;gap:2px 12px;align-items:center;padding:8px 0;border-top:1px solid rgba(var(--ink-rgb),.1)}
.adm .row[hidden]{display:none}
.adm .row .name{font-family:var(--font-mono);font-size:var(--text-s)}
.adm .row input{width:100%;padding:5px 7px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.3);font-family:var(--font-mono)}
.adm .row input.changed{background:rgba(227,163,63,.2);border-color:var(--warn);box-shadow:inset 3px 0 var(--warn)}
.adm .row input.bad{border-color:var(--danger);background:rgba(217,72,59,.25)}
.adm .row .def{color:rgba(var(--ink-rgb),.55);font-size:var(--text-s);text-align:right}
.adm .row .why{grid-column:1/-1;margin:0;color:rgba(var(--ink-rgb),.7);font-size:var(--text-s)}
.adm .empty{color:rgba(var(--ink-rgb),.6);padding:8px 0}
.adm .hist{grid-area:hist;overflow:auto;border-left:1px solid rgba(var(--ink-rgb),.15);background:rgba(var(--panel-rgb),.45);padding:12px}
.adm.nohist .hist{display:none}
.adm .hist h2{font-size:var(--text-l);margin:0 0 8px;display:flex;justify-content:space-between;align-items:center}
.adm .hist h2 button{font-size:var(--text-s);padding:3px 9px;font-weight:400}
.adm .ver{border:1px solid rgba(var(--ink-rgb),.18);border-radius:var(--radius-m);padding:8px 10px;margin:8px 0;background:rgba(var(--black-rgb),.2)}
.adm .ver.cur{border-color:var(--you)}
.adm .ver .meta{font-size:var(--text-s);color:rgba(var(--ink-rgb),.65)}
.adm .ver .vnote{margin:2px 0;word-break:break-word}
.adm .ver pre{margin:6px 0;font:var(--text-xs)/1.5 var(--font-mono);white-space:pre-wrap}
.adm .ver .acts{display:flex;gap:6px;margin-top:6px}
.adm .ver button{padding:3px 9px;font-size:var(--text-s)}
.adm .ver summary{cursor:pointer;font-size:var(--text-s)}
${SOUNDS_CSS}${DASH_CSS}${PROGRESS_CSS}`;

export function openAdminPage({ storage, section = 'rules', fetchFn = (...a) => fetch(...a), ask = (t) => window.prompt(t) }) {
  const defaults = snapshot(RULES);
  const rules = snapshot(RULES);
  applyDiff(rules, defaults, loadDiff(storage));

  document.title = 'Wolfram Valley admin';
  // style.css fixes html and body to the screen with overflow hidden, user-select none and
  // overscroll-behavior none; the last one stopped the wheel from scrolling the page (found with a
  // real mouse wheel in Chrome). The page below fills the screen itself and its panes scroll on their own.
  document.documentElement.style.cssText = 'overscroll-behavior:auto';
  document.body.style.cssText = 'overscroll-behavior:auto;touch-action:auto;-webkit-user-select:text;user-select:text;background:rgb(var(--shade-rgb))';
  document.getElementById('view')?.remove();
  const root = document.body.appendChild(document.createElement('div'));
  root.className = 'adm rules-view';
  root.innerHTML = `<style>${CSS}</style>
  <header class="top"><h1>Wolfram Valley admin</h1><nav class="tabs" aria-label="Sections">${SECTIONS.map((x) => `<button class="tab" data-section="${x.id}" aria-current="${x.id === 'rules'}">${x.label}</button>`).join('')}</nav><span class="grow"></span><button class="snd-only" id="stopAll" title="Stop every sound that is playing">Stop all</button>
    <span class="pill off rules-only" id="status">checking server</span>
    <select class="rules-only" id="lvl" aria-label="Level for the test match"></select><button class="go rules-only" id="go">Test starten</button>
    <input class="rules-only" id="pnote" maxlength="200" placeholder="Note for this version (optional)" aria-label="Note"><button class="pub rules-only" id="pub">Publish</button>
    <button class="rules-only" id="tok" title="Admin token for publishing">Token</button><button class="rules-only" id="histBtn" aria-pressed="true">History</button></header>
  <nav class="side" aria-label="Groups"><input id="q" type="search" placeholder="Search ( / )" aria-label="Search values"><div id="nav"></div>
    <p class="hint">Changes are kept in this browser and used by the test match here. [Publish] sends them to the server for all new online matches.</p>
    <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap"><button id="reset">Standaard terug</button><button id="copy">Kopieer</button></div><p id="note" role="status"></p></nav>
  <main class="main" id="fields"></main><main class="snd-main" id="sounds" hidden></main><main class="snd-main" id="dash" hidden></main><main class="snd-main" id="prog" hidden></main>
  <aside class="hist" aria-label="History"><h2>History <button id="rev0" title="Publish an empty diff as a new version">Revert to defaults</button></h2><div id="list"></div></aside>`;

  const $ = (id) => root.querySelector(`#${id}`);
  const note = (t) => { $('note').textContent = t; };
  const sel = $('lvl');
  for (const l of LEVELS) sel.add(new Option(`${l.label} (${l.name})`, l.name));
  sel.value = DEFAULT_LEVEL;

  // ---- the form ----
  const fields = []; // {input, row, path, def, group, text}
  const groups = new Map(); // name -> {fs, badge, link}
  for (const [path, def] of numberPaths(defaults)) {
    const name = groupOf(path[0], path[1]);
    if (!groups.has(name)) {
      const fs = $('fields').appendChild(document.createElement('fieldset'));
      fs.innerHTML = `<legend>${name}</legend>`;
      const link = $('nav').appendChild(document.createElement('a'));
      link.tabIndex = 0; link.innerHTML = '<span></span><span class="badge zero">0</span>';
      link.firstChild.textContent = name;
      link.onclick = () => fs.scrollIntoView({ block: 'start' });
      link.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); link.onclick(); } };
      groups.set(name, { fs, link, badge: link.lastChild });
    }
    const key = path.join('.');
    const row = groups.get(name).fs.appendChild(document.createElement('div'));
    row.className = 'row';
    const input = document.createElement('input');
    input.type = 'text'; input.inputMode = 'decimal'; input.dataset.path = key; input.id = `f-${key}`;
    input.setAttribute('aria-describedby', `w-${key}`);
    const label = document.createElement('label'); label.className = 'name'; label.htmlFor = input.id; label.textContent = path.join(' ');
    const dflt = document.createElement('span'); dflt.className = 'def'; dflt.textContent = `default ${def}${isMoneyPath(key) ? ` (${formatMoney(def)})` : ''}, allowed: ${describeLimit(key)}`; // money with K too (issue #32)
    const why = document.createElement('p'); why.className = 'why'; why.id = `w-${key}`; why.textContent = EXPLAIN[key] ?? '';
    row.append(label, input, dflt, why);
    fields.push({ input, row, path, def, group: name, text: `${key} ${path.join(' ')} ${EXPLAIN[key] ?? ''}`.toLowerCase() });
  }
  const empty = $('fields').appendChild(document.createElement('p'));
  empty.className = 'empty'; empty.textContent = 'No value matches the search.'; empty.hidden = true;

  const get = (path, o) => path.reduce((a, k) => a[k], o);
  const local = () => diffOf(rules, defaults);
  const paint = () => {
    const counts = new Map();
    for (const f of fields) {
      const ch = get(f.path, rules) !== f.def;
      f.input.classList.toggle('changed', ch);
      if (ch) counts.set(f.group, (counts.get(f.group) ?? 0) + 1);
    }
    for (const [name, g] of groups) { const n = counts.get(name) ?? 0; g.badge.textContent = n; g.badge.classList.toggle('zero', n === 0); }
    status();
  };
  const show = () => { for (const f of fields) { f.input.value = String(get(f.path, rules)); f.input.classList.remove('bad'); } paint(); };

  for (const f of fields) {
    f.input.addEventListener('input', () => {
      const t = f.input.value.trim();
      const v = t === '' ? NaN : Number(t);
      const key = f.path.join('.');
      const bad = t === '' ? 'needs a number' : limitError(key, v);
      f.input.classList.toggle('bad', !!bad);
      if (bad) { note(`${f.path.join(' ')} ${bad} (allowed: ${describeLimit(key)})`); return; }
      note('');
      let o = rules;
      for (const k of f.path.slice(0, -1)) o = o[k];
      o[f.path[f.path.length - 1]] = v;
      saveDiff(storage, local());
      paint();
    });
  }

  // search: hides rows that do not match name or explanation, and groups left empty
  const search = $('q');
  const filter = () => {
    const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
    let any = false;
    for (const f of fields) { const hit = words.every((w) => f.text.includes(w)); f.row.hidden = !hit; any ||= hit; }
    for (const g of groups.values()) g.fs.hidden = [...g.fs.querySelectorAll('.row')].every((r) => r.hidden);
    empty.hidden = any;
  };
  search.addEventListener('input', filter);
  search.addEventListener('keydown', (e) => { if (e.key === 'Escape') { search.value = ''; filter(); search.blur(); } });
  root.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); search.focus(); } });

  // ---- the server ----
  let server = { enabled: false, current: null, history: [], online: false };
  const stamp = (t) => new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  function status() {
    const el = $('status'), pub = $('pub');
    if (!server.online) { el.textContent = 'server not reachable'; el.className = 'pill off'; }
    else {
      const live = server.current ? `live v${server.current.id}` : 'live: defaults';
      const dirty = !sameDiff(local(), server.current?.diff ?? {});
      el.textContent = `${live}${server.enabled ? '' : ' (publishing disabled)'}${dirty ? ' · differs from live' : ''}`;
      el.className = `pill ${dirty ? 'dirty' : 'live'}`;
    }
    pub.disabled = !server.online || !server.enabled;
    pub.title = !server.online ? 'The server did not answer' : server.enabled ? 'Use these values in all new online matches' : 'The server has no ADMIN_TOKEN, so publishing is disabled';
    $('tok').textContent = storage?.getItem?.(TOKEN_KEY) ? 'Token set' : 'Token';
    $('rev0').disabled = pub.disabled;
  }
  const leftOut = (l) => (l.length ? ` (${l.length} old rule${l.length === 1 ? '' : 's'} left out: ${l.join(', ')})` : '');
  const line = ([k, v]) => `${k.replace(/\./g, ' ')}: ${get(k.split('.'), defaults)} → ${v}`;
  function renderHistory() {
    const list = $('list');
    list.textContent = '';
    if (!server.history.length) { const p = list.appendChild(document.createElement('p')); p.className = 'empty'; p.textContent = server.online ? 'Nothing published yet: the game uses the defaults.' : 'The server did not answer.'; return; }
    for (const v of server.history) {
      const n = flat(v.diff).length;
      const d = list.appendChild(document.createElement('div'));
      d.className = `ver${v.id === server.current?.id ? ' cur' : ''}`;
      const meta = document.createElement('div'); meta.className = 'meta';
      meta.textContent = `v${v.id} · ${stamp(v.time)} · ${n} change${n === 1 ? '' : 's'}${v.id === server.current?.id ? ' · live' : ''}`;
      const nt = document.createElement('div'); nt.className = 'vnote'; nt.textContent = v.note || '(no note)';
      const det = document.createElement('details');
      det.innerHTML = '<summary>Diff</summary><pre></pre>';
      det.querySelector('pre').textContent = n ? flat(v.diff).map(line).join('\n') : 'The defaults (no changes).';
      const acts = document.createElement('div'); acts.className = 'acts';
      const load = document.createElement('button'); load.textContent = 'Load into form';
      load.onclick = () => { const o = cleanOldDiff(v.diff, defaults); setRules(rules, defaults, o.diff); saveDiff(storage, local()); show(); note(`Loaded v${v.id} into the form${leftOut(o.left)}`); };
      const rev = document.createElement('button'); rev.textContent = 'Revert to this'; rev.disabled = !server.enabled;
      rev.onclick = () => { const o = cleanOldDiff(v.diff, defaults); publish(o.diff, `Revert to v${v.id}`, leftOut(o.left)); };
      acts.append(load, rev);
      d.append(meta, nt, det, acts);
    }
  }
  async function refresh() {
    try {
      const r = await fetchFn('/admin/api/rules', { cache: 'no-store' });
      const j = await r.json();
      server = { enabled: !!j.enabled, current: j.current ?? null, history: Array.isArray(j.history) ? j.history : [], online: r.ok };
    } catch { server = { enabled: false, current: null, history: [], online: false }; }
    renderHistory(); status();
  }
  async function publish(diff, text, extra = '') {
    let token = storage?.getItem?.(TOKEN_KEY);
    if (!token) {
      token = (ask('Admin token (kept in this browser)') ?? '').trim();
      if (!token) { note('No token: not published'); return; }
      try { storage.setItem(TOKEN_KEY, token); } catch { /* kept for this publish only */ }
    }
    note('Publishing…');
    try {
      const r = await fetchFn('/admin/api/rules', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: publishBody(diff, text) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 401) { try { storage.removeItem(TOKEN_KEY); } catch { /* ignore */ } note('Wrong token: forgotten, press Publish again'); }
      else if (!r.ok) note(`Not published: ${j.error ?? r.status}`);
      else { note(`Published v${j.version.id}: used by every new match${extra}`); $('pnote').value = ''; }
    } catch { note('Not published: the server did not answer'); }
    await refresh();
  }
  $('pub').onclick = () => {
    if (root.querySelector('input.bad')) { note('Fix the red fields first'); return; }
    publish(local(), $('pnote').value);
  };
  $('rev0').onclick = () => publish({}, 'Revert to defaults');
  $('tok').onclick = () => {
    if (storage?.getItem?.(TOKEN_KEY)) { try { storage.removeItem(TOKEN_KEY); } catch { /* ignore */ } note('Token forgotten'); status(); }
    else { const t = (ask('Admin token (kept in this browser)') ?? '').trim(); if (t) { try { storage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } note('Token kept'); status(); } }
  };
  $('histBtn').onclick = (e) => { const off = root.classList.toggle('nohist'); e.currentTarget.setAttribute('aria-pressed', String(!off)); };

  $('reset').onclick = () => { saveDiff(storage, {}); Object.assign(rules, snapshot(defaults)); show(); note('Defaults restored'); };
  $('copy').onclick = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify(local(), null, 2)); note('Copied'); } catch { note('Copy refused by the browser'); }
  };
  $('go').onclick = () => {
    if (root.querySelector('input.bad')) { note('Fix the red fields first'); return; }
    location.href = `${new URL('.', location.href).pathname}?sandbox&vsbot&level=${sel.value}`;
  };
  // ---- the sections: Rules (everything above) and Sounds (sounds_section.js, built on first use) ----
  let sounds = null, dash = null, prog = null;
  const open = (id) => {
    const snd = id === 'sounds', dsh = id === 'dash', prg = id === 'progress';
    root.classList.toggle('snd-view', snd); root.classList.toggle('dash-view', dsh); root.classList.toggle('prog-view', prg); root.classList.toggle('rules-view', !snd && !dsh && !prg);
    $('sounds').hidden = !snd; $('dash').hidden = !dsh; $('prog').hidden = !prg;
    for (const b of root.querySelectorAll('.tab')) b.setAttribute('aria-current', String(b.dataset.section === id));
    if (snd) { sounds ??= createSoundsSection({ pane: $('sounds'), stopButton: $('stopAll'), storage, fetchFn }); document.title = 'Wolfram Valley admin: Sounds'; }
    else if (dsh) { if (dash) dash.refresh(); else dash = createDashboardSection({ pane: $('dash'), storage, tokenKey: TOKEN_KEY, fetchFn, ask }); sounds?.stopAll(); document.title = 'Wolfram Valley admin: Dashboard'; }
    else if (prg) { if (prog) prog.refresh(); else prog = createProgressSection({ pane: $('prog'), storage, tokenKey: TOKEN_KEY, fetchFn, ask }); sounds?.stopAll(); document.title = 'Wolfram Valley admin: Progress'; }
    else { sounds?.stopAll(); document.title = 'Wolfram Valley admin'; }
    try { history.replaceState(null, '', id === 'rules' ? location.pathname + location.search : `${location.pathname}${location.search}#${id}`); } catch { /* no history */ }
  };
  for (const b of root.querySelectorAll('.tab')) b.onclick = () => open(b.dataset.section);
  show();
  refresh();
  open(SECTIONS.some((x) => x.id === section) ? section : 'rules');
  return { refresh, open };
}
