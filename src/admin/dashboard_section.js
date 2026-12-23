// The Dashboard section of ?admin (t43): insights from the game log (GET /admin/api/games, same token as publishing),
// as stat tiles and plain-HTML bars. The numbers come from insights.js.
import { formatMoney } from '../ui/money_format.js';
import { insights } from './insights.js';
import { structureName } from '../ui/names.js';
import { renderHangarSpeeds, renderSpeeds, SPEED_CSS } from './speed_table.js';

export const DASH_CSS = `
.adm .dash{max-width:1100px}
.adm .dash-bar{display:flex;gap:var(--space-4);align-items:center;padding:12px 0}
.adm .dash-msg{margin:12px 0;color:rgba(var(--ink-rgb),.75)}
.adm .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px;margin:8px 0 20px}
.adm .tile{padding:10px 12px;border:1px solid rgba(var(--ink-rgb),.2);border-radius:var(--radius-s);background:rgba(var(--ink-rgb),.05)}
.adm .tile b{display:block;font-size:var(--text-l)}
.adm .tile span{color:rgba(var(--ink-rgb),.65);font-size:var(--text-s)}
.adm .dash h2{font-size:var(--text-l);margin:18px 0 6px}
.adm .brow{display:grid;grid-template-columns:140px 1fr 90px;gap:10px;align-items:center;padding:3px 0;font-size:var(--text-s)}
.adm .brow i{display:block;height:12px;border-radius:2px;background:var(--you);min-width:1px}
.adm .brow i.b1{background:var(--warn)}
.adm .brow span:last-child{text-align:right;color:rgba(var(--ink-rgb),.7)}
.adm .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:0 32px}
.adm.dash-view .rules-only,.adm.dash-view #status,.adm.dash-view .side,.adm.dash-view .hist,.adm.dash-view #fields,.adm.dash-view .snd-only,.adm.dash-view #sounds{display:none}
.adm.dash-view{grid-template-columns:0 minmax(0,1fr) 0}
${SPEED_CSS}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n, of) => (of ? `${Math.round((100 * n) / of)}%` : '-');
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const secs = (s) => { const t = Math.round(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const tile = (v, label) => `<div class="tile"><b>${esc(v)}</b><span>${esc(label)}</span></div>`;
/** Rows [label, value, text?, cls?] as bars scaled to `max` (default the largest value). */
const bars = (rows, max = Math.max(1, ...rows.map((r) => r[1]))) => rows.length
  ? rows.map(([l, v, t, c = '']) => `<div class="brow"><span>${esc(l)}</span><i class="${c}" style="width:${Math.max(0, Math.min(100, (100 * v) / max))}%"></i><span>${esc(t ?? v)}</span></div>`).join('')
  : '<p class="dash-msg">None yet.</p>';
const counts = (o) => bars(Object.entries(o).sort((a, b) => b[1] - a[1]));

/** The HTML of the insights `r` (from insights()). */
export function renderInsights(r) {
  const w = r.wins, hv = r.humanVsBot;
  return `<div class="tiles">${tile(r.total, 'matches')}${tile(Object.entries(r.byMode).map(([k, n]) => `${k} ${n}`).join(', ') || '-', 'by mode')}
    ${tile(`${pct(w.sides[0], w.decided)} / ${pct(w.sides[1], w.decided)}`, `side 1 / side 2 wins (${w.decided} decided)`)}${tile(r.draws, 'draws or abandoned')}
    ${tile(`${secs(r.duration.avg)} / ${secs(r.duration.median)}`, 'duration average / median')}
    ${tile(hv.matches ? pct(hv.humanWins, hv.matches) : '-', `human wins vs the computer (${hv.humanWins} of ${hv.matches}, ${hv.draws} drawn)`)}</div>
  <div class="cols"><section><h2>Win share by level</h2>${bars(Object.entries(r.winsByLevel).map(([l, x]) => [l, x.sides[0], `${x.sides[0]}-${x.sides[1]} (${pct(x.sides[0], x.decided)})`]), Math.max(1, ...Object.values(r.winsByLevel).map((x) => x.decided)))}</section>
    <section><h2>How matches ended</h2>${counts(r.reasons)}</section>
    <section><h2>Units bought</h2>${counts(r.bought)}</section><section><h2>Units lost</h2>${counts(r.lost)}</section>
    <section><h2>Buildings</h2>${bars([...Object.entries(r.built ?? {}).sort((a, b) => b[1] - a[1]).map(([k, n]) => [`${structureName(k)} built`, n]), ...(r.buildingsLost ? [['lost', r.buildingsLost, r.buildingsLost, 'b1']] : []), ...(r.turretKills ? [['turret kills', r.turretKills, r.turretKills, 'b1']] : [])])}</section>
    <section><h2>First HQ extension (median time)</h2>${bars(['human', 'bot'].flatMap((k, i) => { const x = r.extension?.[k]; return x ? [[`${k} first extension (${x.n})`, x.at ?? 0, x.at === null ? '-' : secs(x.at), i ? 'b1' : '']] : []; }), 600)}</section>
    <section><h2>Average per match, per side</h2>${bars(r.perSide.flatMap((s, i) => [[`side ${i + 1} spent`, s.spent, formatMoney(s.spent), i ? 'b1' : ''], [`side ${i + 1} buildings`, s.buildSpent, formatMoney(s.buildSpent), i ? 'b1' : '']]), Math.max(1, ...r.perSide.map((s) => Math.max(s.spent, s.buildSpent))))}</section>
    <section><h2>Matches per day (14 days)</h2>${bars(r.perDay.map((d) => [d.day.slice(5), d.count]))}</section></div>`;
}

/** Builds the pane; returns {refresh}. The games are fetched on build and on [Refresh]. */
export function createDashboardSection({ pane, storage, tokenKey, fetchFn = (...a) => fetch(...a), ask = (t) => window.prompt(t) }) {
  pane.innerHTML = `<div class="dash"><div class="dash-bar"><select id="dmode" aria-label="Mode"><option value="">All modes</option><option>online</option><option>computer</option><option>auto-bot</option></select>
    <select id="dlvl" aria-label="Level"><option value="">All levels</option></select>
    <button id="dref">Refresh</button></div><div id="dbody" role="status"></div><section id="dspeed"></section></div>`;
  const $ = (id) => pane.querySelector(`#${id}`);
  let games = null, seq = 0; // seq: only the newest refresh may draw
  const draw = () => {
    if (games) $('dbody').innerHTML = games.length ? renderInsights(insights(games, { mode: $('dmode').value || null, level: $('dlvl').value || null })) : '<p class="dash-msg">No matches in the game log yet.</p>';
  };
  // withToken: the message gets a button that asks for the admin token here, keeps it and loads again
  const say = (n, t, withToken = false) => {
    if (n !== seq) return;
    games = null;
    $('dspeed').innerHTML = '';
    $('dbody').innerHTML = `<p class="dash-msg">${esc(t)}</p>${withToken ? '<p><button id="dtok">Enter admin token</button></p>' : ''}`;
    if (withToken) $('dtok').onclick = () => { const v = (ask('Admin token (kept in this browser)') ?? '').trim(); if (v) { try { storage.setItem(tokenKey, v); } catch { /* ignore */ } refresh(); } };
  };
  async function refresh() {
    const n = ++seq;
    const token = storage?.getItem?.(tokenKey);
    if (!token) return say(n, 'The Dashboard needs the admin token.', true);
    try {
      const r = await fetchFn('/admin/api/games', { headers: { Authorization: `Bearer ${token}` } });
      if (r.status === 401) { try { storage.removeItem(tokenKey); } catch { /* ignore */ } return say(n, 'Wrong token: it was forgotten. Enter it again.', true); }
      if (r.status === 503) return say(n, 'The server has no ADMIN_TOKEN (32+ characters), so the game log is not available here.');
      if (!r.ok) return say(n, `The server answered ${r.status}.`);
      const got = (await r.json()).games ?? [];
      if (n !== seq) return;
      games = got;
      const keep = $('dlvl').value; // the level options come from the games, so every logged level can be picked
      $('dlvl').innerHTML = '<option value="">All levels</option>' + [...new Set(games.map((g) => g.level).filter(Boolean))].sort().map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
      $('dlvl').value = games.some((g) => g.level === keep) ? keep : '';
      draw();
      await speeds(n, token);
    } catch { say(n, 'The server did not answer.'); }
  }
  // #384: its own request, after the games: when it fails the rest of the Dashboard stands. The mode and level filters are not for it.
  async function speeds(n, token) {
    let html = '<p class="dash-msg">The speed records could not be read.</p>', hangar = '';
    try {
      const r = await fetchFn('/admin/api/speeds', { headers: { Authorization: `Bearer ${token}` } });
      if (r.ok) {
        const got = await r.json();
        html = renderSpeeds(got.speeds ?? []);
        hangar = `<h2>Speed of the hangar (the latest visits)</h2>${renderHangarSpeeds(got.hangar ?? [])}`;
      }
    } catch { /* said above */ }
    if (n === seq) $('dspeed').innerHTML = `<h2>Speed (the latest battles)</h2>${html}${hangar}`;
  }
  $('dref').onclick = refresh;
  $('dmode').onchange = $('dlvl').onchange = draw;
  refresh();
  return { refresh };
}
