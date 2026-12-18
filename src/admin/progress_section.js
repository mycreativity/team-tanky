// The Progress section of ?admin (#270): the player journey's rank points, which rank opens which unit, prices in parts and the reward
// rates, published to the server (POST /admin/api/progress, the same token as the rules) like the battle rules. A change counts from the
// next battle and never takes a unit, sticker or camo away from a player (server/journey/progress.js). The rows come from TUNING, so a new
// kind appears by itself. fieldsOf and diffOf are pure (Node tests); the rest is a thin DOM layer.
import { TUNING, TUNING_LIMITS, checkTuning, tuningOf } from '../journey/data/progress.js';
import { RANKS } from '../journey/data/ranks.js';
import { isKind } from '../sim/kinds.js';
import { unitName } from '../ui/names.js';

export const PROGRESS_CSS = `
.adm .prog{max-width:820px}
.adm .prog .row input{width:100px;padding:4px 6px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.25);text-align:right}
.adm .prog .row input.bad{border-color:var(--warn)}
.adm .prog .row input.changed{border-color:var(--you)}
.adm .prog .why{grid-column:1 / -1;font-size:var(--text-xs);color:rgba(var(--ink-rgb),.6)}
.adm .prog-bar{display:flex;gap:var(--space-4);align-items:center;padding:12px 0;flex-wrap:wrap}
.adm .prog-bar input{width:260px;padding:6px 8px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.25)}
.adm .prog-msg{color:var(--late);font-size:var(--text-s)}
.adm .prog-hist p{margin:4px 0;font-size:var(--text-s)}
.adm.prog-view .rules-only,.adm.prog-view #status,.adm.prog-view .side,.adm.prog-view .hist,.adm.prog-view #fields,.adm.prog-view .snd-only,.adm.prog-view #sounds,.adm.prog-view #dash{display:none}
.adm.prog-view{grid-template-columns:0 minmax(0,1fr) 0}
`;

const GROUPS = {
  rewards: { title: 'Rewards of a battle', why: 'Measured on 54 bot battles (valley_01 with base building, December 2026): a side does about 2 600 damage. When the battle changes, measure again with tools/reward_rates.mjs and set damage a part and damage a rank point here.' },
  points: { title: 'Rank points of the ladder', why: 'Rank points never go down. The rank follows the ladder of now; what a rank gave stays.' },
  opens: { title: 'Rank that opens a unit', why: 'Free when the unit has no price, for sale from that rank when it has one; 0: not opened. Given once and for good, never put in the loadout by itself.' },
  prices: { title: 'Price in parts', why: '0: not for sale. A unit a player owns stays when its price or rank changes.' },
};
const LABELS = { win: 'Win: rank points', draw: 'Draw: rank points', rpPer: 'Damage for one score point', partsPer: 'Damage for one part' };

/** The rows of the form for the published `diff`: [{group, title, why, rows: [{key, label, def, value, min, max, later}]}]. */
export function fieldsOf(diff = {}) {
  const now = tuningOf(diff);
  return Object.entries(GROUPS).map(([group, g]) => ({
    group, ...g,
    rows: Object.entries(TUNING[group]).map(([k, def]) => {
      const [min, max] = TUNING_LIMITS[`${group}.${k}`] ?? TUNING_LIMITS[group];
      const label = group === 'rewards' ? LABELS[k] ?? k : group === 'points' ? `${RANKS[Number(k) - 1]?.name ?? k} (rank ${k})` : unitName(k);
      return { key: `${group}.${k}`, label, def, value: now[group][k], min, max, later: (group === 'opens' || group === 'prices') && !isKind(k) };
    }),
  }));
}

/** The diff of the form's values {'group.key': number}: {diff, problems} (checkTuning). */
export function diffOf(values) {
  const diff = {};
  for (const [key, v] of Object.entries(values)) { const [group, k] = key.split('.'); (diff[group] ??= {})[k] = v; }
  return checkTuning(diff);
}

/** The units whose opening rank `next` changes against the published `now` (both diffs), by name. */
export function opensMoved(now, next) {
  const a = tuningOf(now).opens, b = tuningOf(next).opens;
  return Object.keys(b).filter((k) => a[k] !== b[k]).map((k) => `${unitName(k)}: rank ${a[k] || 'none'} -> ${b[k] || 'none'}`);
}

/** The question before a publish that changes which rank opens a unit. */
export const OPENS_WARNING = (moved) => `This changes which rank opens a unit:\n${moved.join('\n')}\n\nEvery player who reaches that rank, also the players online now, gets the unit for good. A later publish NEVER takes a unit back. Publish?`;

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Builds the pane; returns {refresh}. */
export function createProgressSection({ pane, storage, tokenKey, fetchFn = (...a) => fetch(...a), ask = (t) => window.prompt(t), confirm = (t) => window.confirm(t) }) {
  pane.innerHTML = '<div class="prog"><div class="prog-bar"><input id="gnote" maxlength="200" placeholder="Note for this version (optional)" aria-label="Note"><button class="pub" id="gpub">Publish</button><button id="gref">Reload</button><span class="prog-msg" id="gmsg" role="status"></span></div><div id="gform"></div><section class="prog-hist"><h2>History</h2><div id="ghist"></div></section></div>';
  const $ = (id) => pane.querySelector(`#${id}`);
  const say = (t) => { $('gmsg').textContent = t; };
  let current = {};
  const inputs = () => [...pane.querySelectorAll('#gform input')];
  const values = () => Object.fromEntries(inputs().map((i) => [i.dataset.key, Number(i.value)]));

  function check() {
    const { problems } = diffOf(values());
    for (const i of inputs()) {
      const v = Number(i.value);
      i.classList.toggle('bad', !Number.isInteger(v) || v < Number(i.min) || v > Number(i.max) || problems.some((p) => p.startsWith(i.dataset.key)));
      i.classList.toggle('changed', v !== Number(i.dataset.def));
    }
    say(problems[0] ?? '');
    return problems;
  }

  function draw(diff) {
    $('gform').innerHTML = fieldsOf(diff).map((g) => `<fieldset><legend>${esc(g.title)}</legend><p class="why">${esc(g.why)}</p>${g.rows.map((r) => `<label class="row"><span>${esc(r.label)}${r.later ? ' (not in the game yet)' : ''}</span><input type="number" step="1" min="${r.min}" max="${r.max}" value="${r.value}" data-key="${r.key}" data-def="${r.def}"><span>default ${r.def}</span></label>`).join('')}</fieldset>`).join('');
    for (const i of inputs()) i.oninput = check;
    check();
  }

  async function refresh() {
    try {
      const r = await fetchFn('/admin/api/progress', { cache: 'no-store' });
      const got = await r.json();
      current = got.current?.diff ?? {};
      draw(current);
      $('ghist').innerHTML = (got.history ?? []).map((v) => `<p>#${v.id} ${esc(v.time?.slice(0, 16).replace('T', ' ') ?? '')} ${esc(v.note || '')} <button data-id="${v.id}">Load into form</button></p>`).join('') || '<p>Nothing published: the defaults count.</p>';
      for (const b of pane.querySelectorAll('#ghist button')) b.onclick = () => draw(got.history.find((v) => String(v.id) === b.dataset.id)?.diff ?? {});
      if (!got.enabled) say('Publishing is off: the server has no ADMIN_TOKEN of 32 characters or more.');
    } catch { say('The server did not answer.'); }
  }

  $('gpub').onclick = async () => {
    const problems = check();
    if (problems.length) return;
    let token = storage?.getItem?.(tokenKey);
    if (!token) { token = (ask('Admin token (kept in this browser)') ?? '').trim(); if (!token) return; try { storage.setItem(tokenKey, token); } catch { /* ignore */ } }
    const { diff } = diffOf(values());
    const moved = opensMoved(current, diff);
    if (moved.length && !confirm(OPENS_WARNING(moved))) return say('Not published.');
    try {
      const r = await fetchFn('/admin/api/progress', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ diff, note: $('gnote').value }) });
      const body = await r.json().catch(() => ({}));
      if (r.status === 401) { try { storage.removeItem(tokenKey); } catch { /* ignore */ } return say('Wrong token: it was forgotten. Publish again to enter it.'); }
      if (!r.ok) return say(body.error ?? `The server answered ${r.status}.`);
      $('gnote').value = '';
      await refresh();
      say(`Published as version ${body.version.id}: it counts from the next battle.`);
    } catch { say('The server did not answer.'); }
  };
  $('gref').onclick = refresh;
  refresh();
  return { refresh };
}
