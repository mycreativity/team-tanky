// The Dashboard section of ?admin (t43, #448): insights from the game log (GET /admin/api/games?dash) and the speed records
// (GET /admin/api/speeds?all), same token as publishing. The numbers come from insights.js and speed_numbers.js, the sentences
// on top from stand_out.js, the HTML from dashboard_views.js. Each of the three parts stands when another fails.
import { DAY, inPeriod, insights, newestLevel } from './insights.js';
import { firstSeen } from './speed_numbers.js';
import { standOut } from './stand_out.js';
import { counted, renderBattles, renderSpeed, renderStandOut } from './dashboard_views.js';
import { SPEED_CSS } from './speed_table.js';

export const DASH_CSS = `
.adm .dash{max-width:1100px;padding-bottom:20px}
.adm .dash-bar{display:flex;flex-wrap:wrap;gap:var(--space-4);align-items:center;padding:0 0 12px}
.adm .dash-bar label{display:flex;gap:6px;align-items:center;font-size:var(--text-s)}
.adm .dash-msg{margin:6px 0;color:rgba(var(--ink-rgb),.7);font-size:var(--text-s)}
.adm .tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin:8px 0}
.adm .tile{padding:10px 12px;border:1px solid rgba(var(--ink-rgb),.2);border-radius:var(--radius-s);background:rgba(var(--ink-rgb),.05)}
.adm .tile b{display:block;font-size:var(--text-l)}
.adm .tile span{color:rgba(var(--ink-rgb),.65);font-size:var(--text-s)}
.adm .dash h2{font-size:var(--text-l);margin:28px 0 8px;padding-top:12px;border-top:1px solid rgba(var(--ink-rgb),.25)}
.adm .dash #dstand h2{margin-top:0}
.adm .dash h3{font-size:var(--text-m);margin:18px 0 6px}
.adm .dash h4{font-size:var(--text-s);margin:12px 0 4px}
.adm .stand{margin:0;padding:12px 16px 12px 36px;border:1px solid var(--warn);border-radius:var(--radius-m);background:rgba(var(--panel-rgb),.55);max-width:900px}
.adm .stand li{padding:3px 0}
.adm .stand-none{margin:0;padding:12px 16px;border:1px solid rgba(var(--ink-rgb),.3);border-radius:var(--radius-m);max-width:900px}
.adm .unjudged{margin:6px 0;font-size:var(--text-s);color:rgba(var(--ink-rgb),.7)}
.adm .unjudged summary{cursor:pointer}
.adm .few{font-style:normal;font-size:var(--text-xs);color:rgba(var(--ink-rgb),.55);border:1px dashed rgba(var(--ink-rgb),.35);border-radius:99px;padding:0 6px;white-space:nowrap}
.adm .dim{opacity:.7}
.adm .dash small{color:rgba(var(--ink-rgb),.6)}
.adm .brow{display:grid;grid-template-columns:150px minmax(60px,1fr) minmax(190px,auto);gap:10px;align-items:center;padding:3px 0;font-size:var(--text-s)}
.adm .brow i{display:block;height:12px;border-radius:0 4px 4px 0;background:var(--you)}
.adm .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(460px,1fr));gap:0 32px}
.adm .days{display:flex;align-items:flex-end;gap:2px;height:80px;border-bottom:1px solid rgba(var(--ink-rgb),.3);max-width:900px}
.adm .days span{flex:1;height:100%;display:flex;align-items:flex-end;justify-content:center;min-width:0}
.adm .days i{display:block;width:100%;max-width:24px;border-radius:4px 4px 0 0;background:var(--you)}
.adm .days-x{display:flex;justify-content:space-between;max-width:900px;font-size:var(--text-xs);color:rgba(var(--ink-rgb),.6)}
.adm .meter{display:block;position:relative;width:120px;height:10px;background:rgba(var(--ink-rgb),.1)}
.adm .meter i{display:block;height:100%;background:var(--you);border-radius:0 4px 4px 0}
.adm .meter b{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--warn)}
.adm .waits{margin:0;padding-left:18px;font-size:var(--text-s)}
.adm.dash-view .rules-only,.adm.dash-view #status,.adm.dash-view .side,.adm.dash-view .hist,.adm.dash-view #fields,.adm.dash-view .snd-only,.adm.dash-view #sounds{display:none}
.adm.dash-view{grid-template-columns:0 minmax(0,1fr) 0}
${SPEED_CSS}`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const WHO = [['online', 'Two people'], ['auto-bot', 'The computer filled in'], ['computer', 'Against the computer (tests)'], ['', 'All matches']];
const PERIODS = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['', 'All']];
const options = (list, pick) => list.map(([v, t]) => `<option value="${v}"${v === pick ? ' selected' : ''}>${t}</option>`).join('');

/** Builds the pane; returns {refresh}. The records are fetched on build and on [Refresh]; a filter draws what is there. */
export function createDashboardSection({ pane, storage, tokenKey, fetchFn = (...a) => fetch(...a), ask = (t) => window.prompt(t), now = Date.now }) {
  pane.innerHTML = `<div class="dash"><div class="dash-bar"><label>Period <select id="dper">${options(PERIODS, '30')}</select></label>
    <label>Level <select id="dlvl"><option value="">All levels</option></select></label><label>Who played <select id="dmode">${options(WHO, 'online')}</select></label>
    <button id="dref">Refresh</button></div><div id="dbody" role="status"></div><section id="dstand"></section><section id="dbattles"></section><section id="dspeed"></section></div>`;
  const $ = (id) => pane.querySelector(`#${id}`);
  // null: not read; `levelPicked`: until the owner picks a level it follows the newest match
  let games = null, speeds = null, seq = 0, levelPicked = false;

  const part = (id, make) => {
    try { $(id).innerHTML = make(); } catch (err) { console.error(err); $(id).innerHTML = '<p class="dash-msg">This part could not be drawn.</p>'; }
  };
  function draw() {
    const days = Number($('dper').value) || null, level = $('dlvl').value || null, mode = $('dmode').value || null, t = now();
    const first = games?.reduce((a, g) => (typeof g?.ended === 'string' && g.ended < a ? g.ended : a), new Date(t).toISOString());
    const dayCount = days ?? Math.floor(t / DAY) - Math.floor(Date.parse(first ?? '') / DAY) + 1;
    let r = null;
    try { r = games && insights(games, { mode, level, days, dayCount: Number.isFinite(dayCount) ? dayCount : 30, now: t }); } catch (err) { console.error(err); }
    const when = (x) => inPeriod(x.time, days, t);
    const battles = speeds && speeds.all.filter((x) => when(x) && (!level || x.level === level)), hangar = speeds && speeds.allHangar.filter(when);
    const seen = speeds && firstSeen([...speeds.all, ...speeds.allHangar]);
    part('dstand', () => renderStandOut(standOut({ matches: r, battles, hangar, seen }),
      [r && `${r.total} ${r.total === 1 ? 'match' : 'matches'}`, battles && counted(battles.length, 'battle speed record'), hangar && counted(hangar.length, 'hangar visit')].filter(Boolean).join(', ') || 'nothing'));
    part('dbattles', () => (r ? renderBattles(r) : `<h2>Battles</h2><p class="dash-msg">${esc(games === null ? gamesError : 'This part could not be drawn.')}</p>`));
    part('dspeed', () => (speeds ? renderSpeed({ battles, hangar, seen, latest: speeds.speeds.filter((x) => when(x) && (!level || x.level === level)), latestHangar: speeds.hangar.filter(when) }) : `<h2>Speed</h2><p class="dash-msg">${esc(speedsError)}</p>`));
  }
  let gamesError = '', speedsError = '';

  // withToken: the message gets a button that asks for the admin token here, keeps it and loads again
  const say = (t, withToken = false) => {
    games = speeds = null;
    for (const id of ['dstand', 'dbattles', 'dspeed']) $(id).innerHTML = '';
    $('dbody').innerHTML = `<p class="dash-msg">${esc(t)}</p>${withToken ? '<p><button id="dtok">Enter admin token</button></p>' : ''}`;
    if (withToken) $('dtok').onclick = () => { const v = (ask('Admin token (kept in this browser)') ?? '').trim(); if (v) { try { storage.setItem(tokenKey, v); } catch { /* ignore */ } refresh(); } };
  };
  /** {status, body} of an admin request; `body` null when it is not there to read. */
  async function get(url, token) {
    try {
      const r = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` } });
      return { status: r.status, body: r.ok ? await r.json() : null };
    } catch { return { status: 0, body: null }; }
  }
  const failed = (status, what) => (status && status !== 200 ? `${what} could not be read: the server answered ${status}.` : `${what} could not be read: the server did not answer.`);

  async function refresh() {
    const n = ++seq; // only the newest refresh may draw
    const token = storage?.getItem?.(tokenKey);
    if (!token) return say('The Dashboard needs the admin token.', true);
    const [g, s] = await Promise.all([get('/admin/api/games?dash', token), get('/admin/api/speeds?all', token)]);
    if (n !== seq) return;
    if (g.status === 401 || s.status === 401) { try { storage.removeItem(tokenKey); } catch { /* ignore */ } return say('Wrong token: it was forgotten. Enter it again.', true); }
    if (g.status === 503 && s.status === 503) return say('The server has no ADMIN_TOKEN (32+ characters), so the logs are not available here.');
    const list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : []);
    games = g.body ? list(g.body.games) : null;
    speeds = s.body ? Object.fromEntries(['speeds', 'hangar', 'all', 'allHangar'].map((k) => [k, list(s.body[k])])) : null;
    gamesError = failed(g.status, 'The game log');
    speedsError = failed(s.status, 'The speed records');
    $('dbody').innerHTML = '';
    // the level options come from the records, so every logged level can be picked
    const levels = [...new Set([...(games ?? []), ...(speeds?.all ?? [])].map((x) => x.level).filter((l) => typeof l === 'string' && l))].sort();
    const want = levelPicked ? $('dlvl').value : newestLevel(games) ?? '';
    $('dlvl').innerHTML = '<option value="">All levels</option>' + levels.map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join('');
    $('dlvl').value = levels.includes(want) ? want : '';
    draw();
  }
  $('dref').onclick = refresh;
  $('dper').onchange = $('dmode').onchange = draw;
  $('dlvl').onchange = () => { levelPicked = true; draw(); };
  refresh();
  return { refresh };
}
