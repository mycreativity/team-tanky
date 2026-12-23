// /admin (also ?admin): the control room, a desktop page in place of the game (#462, design art/admin). One sign in for everything: the
// server's ADMIN_TOKEN, kept in this browser under 'wolfram.admin.token' or, without [Stay signed in], in this tab only. Every page is a
// module with `open(ctx)`; the address after # says which one and what is chosen: #players/new?days=7. What the pages need is in `ctx`.
import { ROOM_CSS } from './room_css.js';
import { button, esc, failed, hrefOf, icon } from './kit.js';
import { overviewPage } from './overview_page.js';
import { playersPage } from './players_page.js';
import { battlesPage } from './battles_page.js';
import { balancePage } from './balance_page.js';
import { speedPage } from './speed_page.js';
import { changedRules, rulesPage } from './rules_page.js';
import { progressPage } from './progress_page.js';
import { controlsPage } from './controls_page.js';
import { alertsPage } from './alerts_page.js';
import { auditPage } from './audit_page.js';
import { logsPage } from './logs_page.js';
import { releasesPage } from './releases_page.js';
import { soundsPage } from './sounds_page.js';
import { forgetRecords } from './records.js';

export const TOKEN_KEY = 'wolfram.admin.token';
/** The rail: [group, [[id, name, page]]]. */
export const PAGES = [
  ['Watch', [['overview', 'Overview', overviewPage], ['players', 'Players', playersPage], ['battles', 'Battles', battlesPage], ['balance', 'Balance', balancePage], ['speed', 'Speed', speedPage], ['alerts', 'Alerts', alertsPage]]],
  ['Steer', [['rules', 'Rules', rulesPage], ['progress', 'Progress', progressPage], ['controls', 'Controls', controlsPage]]],
  ['Trace', [['releases', 'Releases', releasesPage], ['logs', 'Logs', logsPage], ['audit', 'Change log', auditPage]]],
  ['Library', [['sounds', 'Sounds', soundsPage]]],
];
const OLD = { dash: 'balance' }; // links from before #462
const LOCAL = ['rules', 'progress', 'sounds']; // what works on a server without a token (a laptop)
const page = (id) => PAGES.flatMap(([, list]) => list).find((p) => p[0] === id);

/** 'players/new?days=7' -> {id, part, query}; anything unknown: the overview. */
export function routeOf(hash) {
  const [path, search = ''] = String(hash).replace(/^#/, '').split('?'), [first, ...rest] = path.split('/'), id = OLD[first] ?? first;
  return page(id) ? { id, part: rest.join('/'), query: new URLSearchParams(search) } : { id: 'overview', part: '', query: new URLSearchParams() };
}
export function openAdminPage({ storage, section = null, fetchFn = (...a) => fetch(...a) }) {
  document.title = 'Wolfram Valley control room';
  // style.css fixes html and body to the screen; the panes below scroll on their own, and text can be selected
  document.documentElement.style.cssText = 'overscroll-behavior:auto';
  document.body.style.cssText = 'overscroll-behavior:auto;touch-action:auto;-webkit-user-select:text;user-select:text;background:#121416';
  for (const id of ['view', 'rotate']) document.getElementById(id)?.remove(); // the game's canvas, and its "turn your phone": this page works upright (#471)
  document.head.appendChild(document.createElement('style')).textContent = ROOM_CSS;
  const root = document.body.appendChild(document.createElement('div'));
  let tab = null; // the token of this tab only
  const kept = () => { try { return storage?.getItem?.(TOKEN_KEY) || null; } catch { return null; } };
  const token = () => tab ?? kept();
  const forget = () => { tab = null; forgetRecords(); try { storage?.removeItem?.(TOKEN_KEY); } catch { /* not kept */ } };
  let local = false, leave = null, timer = 0, turn = 0;

  /** The answer of the server: {ok, status, data}; status 0 when there is none. 401 leads to signing in. */
  async function ask(path, { method = 'GET', body = null, auth = token() } = {}) {
    let r;
    try { r = await fetchFn(path, { method, cache: 'no-store', headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body }) }); } catch { return { ok: false, status: 0, data: null }; }
    const data = await r.json().catch(() => null);
    return { ok: r.ok && data !== null, status: r.status, data };
  }
  /** As ask(), for a page: signed out when the token is not right any more. */
  async function call(path, options) {
    const out = await ask(path, options);
    if (out.status === 401) { forget(); signIn('wrong'); }
    return out;
  }

  // ---- signing in (A01a to A01c) ----
  function signIn(state = 'new') {
    clearInterval(timer); leave?.(); leave = null; turn++;
    root.className = 'room closed';
    const off = state === 'off';
    root.innerHTML = `<form class="signin"><img src="assets/icons/icon-192.png" alt=""><h1>Sign in</h1><p>The control room is only for the owner of the game.</p>
      ${off ? `<div class="msg warn">${icon('alerts', 22)}<div><b>The server has no admin token</b><p>Set ADMIN_TOKEN (32 characters or more) in Coolify and restart the game.</p></div></div>
        ${button('Try again', { id: 'again', kind: 'go', ic: 'refresh' })}${button('Go on without the numbers of the server', { id: 'without', kind: 'quiet' })}`
    : `<label class="t">Admin token<span class="field"><input type="password" name="token" autocomplete="current-password" placeholder="Paste the token" aria-describedby="terr"></span></label><p class="err" id="terr" role="alert"></p>
        <label class="tick"><input type="checkbox" name="stay" checked>Stay signed in on this browser</label><button class="btn go" type="submit">Sign in</button>`}
      <p class="last">Lost the token? The README of the game says where it is kept.</p></form>`;
    const form = root.querySelector('form'), input = form.elements.token, err = root.querySelector('#terr');
    const say = (text) => { err.textContent = text; input.closest('.field').classList.toggle('bad', !!text); };
    if (state === 'wrong') say('This token is not right. Copy the whole line and try again.');
    input?.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const text = input?.value.trim();
      if (!text) { if (input) say('Paste the token first.'); return; }
      say('');
      const r = await ask('/admin/api/now', { auth: text });
      if (r.status === 503) signIn('off');
      else if (r.status === 401) say('This token is not right. Copy the whole line and try again.');
      else if (!r.ok) say(r.status ? `The server answered ${r.status}. Try again.` : 'The server did not answer. Try again.');
      else { tab = text; if (form.elements.stay.checked) try { storage.setItem(TOKEN_KEY, text); } catch { /* this tab only */ } open(r.data); }
    };
    if (off) { root.querySelector('#again').onclick = start; root.querySelector('#without').onclick = () => { local = true; open(null); }; }
  }

  // ---- the frame ----
  let shown = '', frame = null, at_ = '', menu = () => {}; // on a phone the rail is a bar with a menu (#471)
  function open(live) {
    root.className = 'room'; shown = '';
    root.innerHTML = `<nav class="rail" aria-label="Pages"><div class="brand"><img src="assets/icons/icon-192.png" alt=""><div><span class="big">Wolfram Valley</span>Control room</div></div><b class="at big" id="at"></b><span class="count" id="sum"></span><button type="button" class="menubtn" id="menu" aria-label="Menu" aria-expanded="false" aria-controls="nav">${icon('menu', 24)}</button>
      <div class="nav" id="nav">${PAGES.map(([group, list]) => { const shown = list.filter(([id]) => !local || LOCAL.includes(id)); return shown.length ? `<h3>${group.toUpperCase()}</h3><ul>${shown.map(([id, name]) => `<li><a href="#${id}" data-page="${id}">${icon(id)}${name}<span class="count" data-count="${id}"></span></a></li>`).join('')}</ul>` : ''; }).join('')}
      <div class="foot"><p><i class="dot" id="up"></i><span id="uptext" role="status"></span></p><span class="mono" id="live"></span><p>${icon('lock', 16)}<span>${local ? 'Not signed in' : 'Signed in'}</span><button type="button" id="out">${local ? 'Sign in' : 'Sign out'}</button></p></div></div></nav>
      <main class="page" id="page"></main><div class="toast" role="status"></div>`;
    const $ = (id) => root.querySelector(`#${id}`);
    frame = { main: $('page') };
    menu = (on) => { root.classList.toggle('menu', on); const b = $('menu'); if (!b) return; b.innerHTML = icon(on ? 'close' : 'menu', 24); b.setAttribute('aria-expanded', String(on)); b.setAttribute('aria-label', on ? 'Close the menu' : 'Menu'); $('at').textContent = on ? 'Menu' : at_; };
    $('menu').onclick = () => menu(!root.classList.contains('menu'));
    $('nav').onclick = (e) => { if (e.target.closest('a')) menu(false); };
    $('out').onclick = () => { if (!mayLeave()) return; forget(); local = false; signIn(); };
    const state = (r) => { const ok = r !== null; $('up').className = `dot${ok ? '' : ' off'}`; $('uptext').textContent = ok ? 'Server is up' : 'Server does not answer'; if (r?.release) $('live').textContent = `live ${r.release}`; if (Number.isInteger(r?.alerts)) count('alerts', r.alerts); };
    state(live ?? {});
    clearInterval(timer);
    if (!local) timer = setInterval(async () => { if (document.hidden) return; const r = await call('/admin/api/now'); if (r.status === 401 || !root.contains($('up'))) return; state(r.ok ? r.data : null); if (r.ok) ctx.onLive?.(r.data); }, 10000);
    ask('/admin/api/rules').then((r) => { if (r.ok && root.contains($('up')) && routeOf(location.hash).id !== 'rules') count('rules', changedRules(storage, r.data.current)); });
    show();
  }
  const count = (id, n) => { const el = root.querySelector(`[data-count="${id}"]`); if (el) el.textContent = n || ''; const sum = root.querySelector('#sum'); if (sum) sum.textContent = [...root.querySelectorAll('[data-count]')].reduce((a, x) => a + Number(x.textContent), 0) || ''; };
  let toastTimer = 0;
  function toast(text) { const el = root.querySelector('.toast'); if (!el) return; el.textContent = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.textContent = ''; }, 4000); }
  const mayLeave = () => !ctx.unsaved?.() || window.confirm('What you changed here is not published and will be lost. Leave this page?');

  /** Does an action (server/admin_act.js) with its reason: null, or what went wrong. `answer(data)` gets what it gives back. */
  async function act(body, answer = null) {
    const r = await call('/admin/api/act', { method: 'POST', body: JSON.stringify(body) });
    if (r.ok) { answer?.(r.data); toast('Done. It is in the change log'); return null; }
    return r.status ? `Not done: ${r.data?.error ?? `the server answered ${r.status}`}.` : 'Not done: the server did not answer.';
  }
  const ctx = { storage, call, act, count, toast, go: (href) => { location.hash = href; }, local: () => local, fetchFn };
  function show() {
    if (!frame?.main.isConnected) return;
    let route = routeOf(location.hash);
    if (local && !LOCAL.includes(route.id)) route = routeOf('rules');
    leave?.(); leave = null; ctx.onLive = null; ctx.unsaved = null;
    const mine = ++turn, main = frame.main, next = `${route.id}/${route.part}`;
    for (const a of root.querySelectorAll('[data-page]')) { if (a.dataset.page === route.id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
    if (shown !== next) { main.scrollTop = 0; main.innerHTML = '<div class="wrap"></div>'; } // another choice on the same page: what is there stays until the new numbers are in
    shown = next;
    const [, name, build] = page(route.id);
    at_ = name; menu(false);
    document.title = `${name} · Wolfram Valley control room`;
    const wrap = main.firstElementChild;
    wrap.classList.add('wait');
    /** Draws the page: `head` {title, sub, right} and the HTML of its body. False when another page was opened meanwhile. */
    const draw = (head, body) => {
      if (mine !== turn) return false;
      wrap.classList.remove('wait');
      wrap.innerHTML = `<header class="head${head.back ? ' own' : ''}"><div>${head.back ?? ''}<div class="named">${head.pic ?? ''}<div><h1>${esc(head.title)}</h1><p>${esc(head.sub)}</p></div></div></div>${head.right ?? ''}</header>${body}`;
      const part = wrap.querySelector('.tabs [aria-current]'), row = part?.parentElement; if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = part.offsetLeft - (row.clientWidth - part.offsetWidth) / 2;
      return true;
    };
    /** Reads `path` for this page; draws the whole page as failed when it cannot be read, and returns null. */
    const read = async (path, head) => {
      const r = await call(path);
      if (mine !== turn || r.status === 401) return null;
      if (r.ok) return r.data;
      draw(head, `<section class="card">${failed(r.status)}</section>`);
      return null;
    };
    const set = (more) => hrefOf(route.part ? `${route.id}/${route.part}` : route.id, { ...Object.fromEntries(route.query), ...more });
    /** A version chosen in the change log (#rules?load=12&ask=1): `load(version)` puts it in the form, `ask`: with the question to publish it. Once. */
    const fromLog = (server, load, review) => {
      const id = route.query.get('load'), v = id === '0' ? { id: 0, diff: {} } : server().history.find((x) => String(x.id) === id);
      if (id === null || mine !== turn) return;
      history.replaceState(null, '', set({ load: '', ask: '' })); at = location.hash;
      if (!v) toast('That version is not here any more'); else if (load(v) !== false && route.query.get('ask')) review();
    };
    leave = build({ ...ctx, fromLog, route, wrap, draw, read, set, again: show, alive: () => mine === turn, live: (fn) => { ctx.onLive = fn; }, guard: (fn) => { ctx.unsaved = fn; } }) ?? null;
    if (leave?.then) leave = null; // an async page has nothing to clean up
  }
  root.addEventListener('change', (e) => { const key = e.target.dataset?.key; if (key && frame?.main.contains(e.target)) { const r = routeOf(location.hash); location.hash = hrefOf(r.part ? `${r.id}/${r.part}` : r.id, { ...Object.fromEntries(r.query), page: '', [key]: e.target.value }); } });
  const follow = (e) => { const row = e.target.closest?.('tr[data-href]'); if (row && !e.target.closest('a,button,input,select')) location.hash = row.dataset.href; };
  root.addEventListener('click', (e) => { if (e.target.closest?.('[data-again]')) show(); else follow(e); });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches?.('tr[data-href]')) follow(e);
    if (e.key === '/' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) focusSearch(e);
  });
  document.addEventListener('keydown', (e) => { if (e.key === '/' && e.target === document.body) focusSearch(e); });
  const focusSearch = (e) => { const q = root.querySelector('input[type=search]'); if (q) { e.preventDefault(); q.focus(); } };
  let back = false, at = location.hash;
  window.addEventListener('hashchange', () => { // a page with changes that are kept nowhere asks first
    if (back) { back = false; return; }
    if (routeOf(at).id !== routeOf(location.hash).id && !mayLeave()) { back = true; location.hash = at || '#overview'; return; }
    at = location.hash; show();
  });

  async function start() {
    if (!token()) { const r = await ask('/admin/api/now', { auth: null }); signIn(r.status === 503 ? 'off' : 'new'); return; }
    const r = await ask('/admin/api/now');
    if (r.status === 401) { forget(); signIn('wrong'); } else if (r.status === 503) signIn('off'); else open(r.ok ? r.data : null);
  }
  if (section && !location.hash) { try { history.replaceState(null, '', `${location.pathname}${location.search}#${section}`); } catch { /* no history */ } }
  start();
}
