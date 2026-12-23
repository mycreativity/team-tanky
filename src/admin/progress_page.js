// Progress (#462, A09a and A09b): the ladder, the units and their price, and what a battle gives; published to the server like the rules.
// It counts from the next battle and never takes a unit, sticker or camo away from a player (server/journey/progress.js).
import { TUNING } from '../journey/data/progress.js';
import { RANKS, rankInfo } from '../journey/data/ranks.js';
import { unitName } from '../ui/names.js';
import { button, card, chip, esc, face, icon, plural, some, unitPic, whole } from './kit.js';
import { REWARDS, USUAL_DAMAGE, diffOf, flatTuning, isReal, limitsOf, nameOf, opensMoved } from './progress_values.js';
import { askPublish, byShare, changeBar, dialog, redo, showHistory } from './publish_dialog.js';

const rank = (n) => (n ? `${rankInfo(n).name} (${n})` : 'not opened');
/** The values `keys` of two flat sets, for a list with from and to. */
const listed = (keys, a, b) => keys.map((key) => { const [group, k] = key.split('.'); return { pic: group === 'opens' || group === 'prices' ? unitPic(k, 'm') : group === 'points' ? face(rankInfo(Number(k)).portrait, 'm') : null, title: group === 'points' ? rankInfo(Number(k)).name : group === 'rewards' ? 'A battle' : unitName(k), sub: { points: 'Points', opens: 'Opens at', prices: 'Price in parts' }[group] ?? REWARDS[k][0], from: group === 'opens' ? rank(a[key]) : whole(a[key]), to: group === 'opens' ? rank(b[key]) : whole(b[key]), by: group === 'opens' ? '' : byShare(a[key], b[key]) }; });
/** What differs between two published diffs (the change log). */
export function progressChanges(was, to) { const a = flatTuning(was), b = flatTuning(to); return listed(Object.keys(b).filter((k) => a[k] !== b[k] && k in a), a, b); }

export function progressPage(ctx) {
  const { wrap, draw } = ctx;
  let server = { online: false, enabled: false, current: null, history: [] }, live = flatTuning(), now = { ...live }, usual = null;
  const typed = new Map(); // key -> the text of a field that is no number
  const changed = () => Object.keys(now).filter((k) => now[k] !== live[k]);
  const check = () => (typed.size ? ['a field is empty or not a whole number'] : diffOf(now).problems);
  ctx.guard(() => changed().length > 0 || typed.size > 0);

  const field = (key, cls = '') => { const [min, max] = limitsOf(key); return `<input class="num ${cls} ${typed.has(key) ? 'bad' : now[key] !== live[key] ? 'changed' : ''}" data-value="${key}" inputmode="numeric" autocomplete="off" aria-label="${esc(nameOf(key))}" title="${min} to ${whole(max)}. Default ${TUNING[key.split('.')[0]][key.split('.')[1]]}" value="${esc(typed.get(key) ?? now[key])}">`; };
  const perWin = () => Math.floor(now['rewards.win'] + USUAL_DAMAGE / now['rewards.rpPer']), perBattle = () => Math.max(1, (now['rewards.win'] / 2) + USUAL_DAMAGE / now['rewards.rpPer']); // half of all battles is won
  const under = (i) => { const key = `points.${i}`; return i > 1 && now[key] !== live[key] ? `<small class="changedtext">was ${whole(live[key])}</small>` : `<small class="dim">${i === 1 ? 'start' : plural(Math.ceil(now[key] / perBattle()), 'battle')}</small>`; };
  const kinds = Object.keys(TUNING.opens);
  const tile = (k) => { const o = `opens.${k}`, p = `prices.${k}`, moved = now[o] !== live[o], priced = now[p] !== live[p]; return `<button type="button" class="tile${moved || priced ? ' changed' : ''}" draggable="true" data-kind="${k}">${unitPic(k, 'w')}<b>${esc(unitName(k))}</b><small class="${moved || priced ? 'changedtext' : 'soft'}">${moved ? `was ${live[o] ? `rank ${live[o]}` : 'not opened'}` : priced ? `${whole(now[p] ?? 0)} parts, was ${whole(live[p] ?? 0)}` : isReal(k) ? (now[p] > 0 ? `${whole(now[p])} parts` : 'Free') : 'Not in the game yet'}</small></button>`; };

  function body() {
    const ranks = [...new Set(kinds.map((k) => now[`opens.${k}`]))].sort((a, b) => (a || 99) - (b || 99));
    return `${card('The ladder', `Points needed for each rank. Under it: battles it takes at the usual ${some(perBattle(), 0)} points a battle`, `<ol class="ladder">${RANKS.map((r) => `<li>${face(r.portrait, 'lad')}<b>${r.name}</b>${r.id === 1 ? '<input class="num" value="0" disabled aria-label="Rookie: points">' : field(`points.${r.id}`)}${under(r.id)}</li>`).join('')}</ol>`)}
    ${card('Units and their price', 'Drag a unit to another rank, or tap it to change its rank and price', `<div class="ranks">${ranks.map((r) => `<div class="drop" data-rank="${r}"><h3>${r === 1 ? 'From the start' : r ? esc(rankInfo(r).name) : 'Not opened'}</h3><div class="tiles">${kinds.filter((k) => now[`opens.${k}`] === r).map(tile).join('')}</div></div>`).join('')}
      <div class="drop empty"><p>Drag a unit here to open it at another rank</p></div></div>`)}
    ${card('What a battle gives', '', `<div class="gives">${Object.entries(REWARDS).map(([k, [name, what]]) => `<label><b>${name}</b><span>${field(`rewards.${k}`)}<span class="dim">${what}</span></span></label>`).join('')}</div>`, { right: `<b>A usual win: ${plural(perWin(), 'point')} and ${plural(Math.floor(USUAL_DAMAGE / now['rewards.partsPer']), 'part')}</b>` })}`;
  }
  const words = (key) => { const [group, k] = key.split('.'); return group === 'points' ? `${rankInfo(Number(k)).name} from ${whole(now[key])} points` : group === 'opens' ? `${unitName(k)} ${now[key] ? `from ${rankInfo(now[key]).name}` : 'not opened'}` : nameOf(key); };
  const bar = () => { const c = changed(), wrong = c.length || typed.size ? check() : []; return changeBar({ n: Math.max(c.length, typed.size), text: c.map(words).join(', '), bad: wrong[0] ?? '', right: `${button('Undo all', { id: 'undoall', kind: 'quiet', ic: 'undo' })}${button('Review and publish', { id: 'pub', kind: 'go', attrs: wrong.length || !server.enabled ? 'disabled' : '' })}` }); };
  const $ = (id) => wrap.querySelector(`#${id}`);
  const paint = () => { $('body').innerHTML = body(); $('bar').innerHTML = bar(); ctx.count('progress', changed().length); };
  function show() {
    if (!draw({ title: 'Progress', sub: 'What players earn, when they rise and what that opens', right: `${chip(server.online ? (server.current ? `Live: version ${server.current.id}` : 'Live: the defaults') : 'Server not reachable', server.online ? 'good' : 'warn', true)}${button('History', { id: 'hist', ic: 'audit' })}` }, '<div class="wrap" id="body"></div><div id="bar"></div>')) return;
    paint();
    const el = $('body');
    el.addEventListener('input', (e) => {
      const key = e.target.dataset.value;
      if (!key) return;
      const n = Number(e.target.value.replace(/\s/g, '')), [min, max] = limitsOf(key), good = e.target.value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max;
      if (good) { typed.delete(key); now[key] = n; } else typed.set(key, e.target.value);
      e.target.className = `num ${good ? (n !== live[key] ? 'changed' : '') : 'bad'}`;
      $('bar').innerHTML = bar(); ctx.count('progress', changed().length);
    });
    el.addEventListener('change', (e) => { const key = e.target.dataset.value; if (!key) return; if (!typed.has(key)) e.target.value = now[key]; redo(el, body(), '.ladder small, header'); }); // the fields stay: the click or the Tab that ends the typing goes on
    el.addEventListener('click', (e) => { const k = e.target.closest('[data-kind]')?.dataset.kind; if (k) edit(k); });
    el.addEventListener('dragstart', (e) => { const k = e.target.closest?.('[data-kind]')?.dataset.kind; if (k) { e.dataTransfer.setData('text/plain', k); e.dataTransfer.effectAllowed = 'move'; } });
    el.addEventListener('dragover', (e) => { const d = e.target.closest?.('.drop'); for (const x of el.querySelectorAll('.drop.over')) if (x !== d) x.classList.remove('over'); if (d) { e.preventDefault(); d.classList.add('over'); } });
    el.addEventListener('drop', (e) => { const d = e.target.closest?.('.drop'), k = e.dataTransfer.getData('text/plain'); if (!d || !kinds.includes(k)) return; e.preventDefault(); if (d.dataset.rank === undefined) { paint(); edit(k); } else { now[`opens.${k}`] = Number(d.dataset.rank); paint(); } });
    $('bar').addEventListener('click', (e) => { const id = e.target.closest('button')?.id; if (id === 'undoall') { now = { ...live }; typed.clear(); paint(); } if (id === 'pub') review(); });
    $('hist').onclick = () => showHistory(wrap, { history: server.history, current: server.current?.id, lines: (v) => { const all = flatTuning(v.diff), def = flatTuning(); return Object.keys(all).filter((k) => all[k] !== def[k]).map((k) => `${nameOf(k)}: ${def[k]} > ${all[k]}`); }, load });
  }
  /** Puts version `v` in the form. */
  function load(v) { now = flatTuning(v.diff); typed.clear(); paint(); ctx.toast(`${v.id ? `Version ${v.id} is` : 'The defaults are'} in the form`); }
  /** The rank and the price of one unit. */
  function edit(k) {
    const o = `opens.${k}`, p = `prices.${k}`, [min, max] = limitsOf(p);
    const el = dialog(wrap, `<form method="dialog"><div style="display:flex;gap:18px;align-items:center">${unitPic(k, 'l')}<h1>${esc(unitName(k))}</h1></div>
      <label>Opens at<span class="pick"><select name="rank"><option value="0">Not opened</option>${RANKS.map((r) => `<option value="${r.id}"${now[o] === r.id ? ' selected' : ''}>${r.id === 1 ? 'The start' : `${r.name} (${r.id})`}</option>`).join('')}</select>${icon('down', 16)}</span></label>
      ${p in now ? `<label>Price in parts <span>0: free, or not for sale</span><input class="num" name="price" inputmode="numeric" value="${now[p]}"></label>` : ''}<p class="err" role="alert"></p><div class="acts">${button('Back', { kind: 'quiet', attrs: 'data-close' })}<button class="btn go" type="submit">Put in the form</button></div></form>`, { label: unitName(k) });
    const form = el.querySelector('form');
    form.onsubmit = (e) => {
      e.preventDefault();
      const n = p in now ? Number(form.elements.price.value) : 0;
      if (p in now && (form.elements.price.value.trim() === '' || !Number.isInteger(n) || n < min || n > max)) { el.querySelector('.err').textContent = `A whole number from ${min} to ${whole(max)}.`; return; }
      now[o] = Number(form.elements.rank.value); if (p in now) now[p] = n;
      el.close(); paint();
    };
  }
  async function review() {
    const before = server.current?.id ?? 0;
    await refresh(); // what is live may be newer than this page
    if (!ctx.alive() || !server.online || !changed().length || check().length) return;
    if ((server.current?.id ?? 0) !== before) ctx.toast(`Version ${server.current?.id ?? 0} was published meanwhile: your changes are on top of it now`);
    const { diff } = diffOf(now), moved = opensMoved(server.current?.diff ?? {}, diff), free = (k) => !(now[`prices.${k}`] > 0), c = changed(), base = server.current?.id ?? 0;
    // given away: opened at a rank for nothing, or its price goes to nothing
    const given = [...moved.filter((m) => m.to && free(m.kind)).map((m) => (live[`prices.${m.kind}`] > 0 ? { ...m, from: 0 } : m)), ...kinds.filter((k) => now[`opens.${k}`] && live[`prices.${k}`] > 0 && free(k) && !moved.some((m) => m.kind === k)).map((kind) => ({ kind, from: 0, to: now[`opens.${kind}`] }))];
    // who gets a unit at once: the players between the two ranks
    let extra = '';
    if (given.length) {
      const r = await ctx.call('/admin/api/players/ranks');
      if (r.ok) extra = given.map((m) => { const n = r.data.ranks.filter((x) => x.rank >= m.to && (!m.from || x.rank < m.from)).reduce((a, x) => a + x.n, 0); return `<p>${n ? `${plural(n, 'player')} ${n === 1 ? 'is' : 'are'} at the rank for it. They get the ${esc(unitName(m.kind))} at once.` : `Nobody is at the rank for it now. Who gets there keeps the ${esc(unitName(m.kind))} for good.`}</p>`; }).join('');
    }
    askPublish(wrap, { title: `Publish ${plural(c.length, 'change')}`, sub: 'It counts from the next battle. Nobody loses what they have.', extra,
      changes: listed(c, live, now),
      gift: given.length ? { title: 'This gives units away for good', text: 'A unit that a player has got can never be taken back.', word: unitName(given[0].kind).toUpperCase() } : null,
      publish: async (note) => {
        const r = await ctx.call('/admin/api/progress', { method: 'POST', body: JSON.stringify({ diff, note, base }) });
        if (r.status === 409 && /meanwhile/.test(r.data?.error)) { review(); return null; }
        if (!r.ok) return r.status ? `Not published: ${r.data?.error ?? r.status}` : 'Not published: the server did not answer.';
        ctx.toast(`Version ${r.data.version.id} counts from the next battle`);
        await refresh();
        return null;
      } });
  }
  async function refresh() {
    const r = await ctx.call('/admin/api/progress');
    if (!ctx.alive()) return;
    server = r.ok ? { online: true, enabled: !!r.data.enabled && !ctx.local(), current: r.data.current ?? null, history: r.data.history ?? [] } : { online: false, enabled: false, current: null, history: [] };
    if (server.online) { const mine = changed().map((k) => [k, now[k]]); live = flatTuning(server.current?.diff ?? {}); now = { ...live, ...Object.fromEntries(mine) }; }
    show();
  }
  refresh().then(() => ctx.fromLog(() => server, load, review));
  return () => ctx.count('progress', 0);
}
