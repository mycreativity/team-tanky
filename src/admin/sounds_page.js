// Sounds (#462, A14): every sound of assets/audio/catalogue.json (tools/audio/catalogue.mjs) by group, with search. One sound a row, its variants as
// numbers; several can play at once. The bar below is of the last one: where it is, repeat, a volume for listening here only (kept in
// this browser, not in the game), its id and its source.
import { button, chip, esc, icon, nothing, whole } from './kit.js';

const SOUNDS_KEY = 'wolfram.admin.sounds'; // { vol: {id: 0..1}, loop: {id: true} }
export const fmtTime = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '-:--');

/** The catalogue entries that match `query` (every word, in name, id, file, use or source) and `mode` ('all', 'used', 'unused'). */
export function filterSounds(list, query, mode = 'all') {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((s) => {
    if (mode === 'used' && !s.used) return false;
    if (mode === 'unused' && s.used) return false;
    const text = `${s.name} ${s.id} ${s.file} ${s.usedBy.join(' ')} ${s.group} ${typeof s.source === 'string' ? s.source : s.source.map((x) => `${x.title} ${x.author} ${x.licence}`).join(' ')}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}
/** The variants of a sound together: [{key, name, list}]; "Shot, Jackal (variant 2)" goes with variant 1. */
export function families(list) {
  const out = new Map();
  for (const s of list) { const name = s.name.replace(/\s*\(variant \d+\)/i, ''), key = `${s.group}|${s.id.replace(/\d+$/, '')}|${name}`; if (!out.has(key)) out.set(key, { key, name, list: [] }); out.get(key).list.push(s); }
  return [...out.values()];
}

export function soundsPage(ctx, makeAudio = (src) => new Audio(src)) {
  const { storage, wrap, draw, route } = ctx;
  const saved = (() => { try { return JSON.parse(storage?.getItem?.(SOUNDS_KEY) ?? '{}') ?? {}; } catch { return {}; } })();
  saved.vol ??= {}; saved.loop ??= {};
  const keep = () => { try { storage?.setItem?.(SOUNDS_KEY, JSON.stringify(saved)); } catch { /* not kept */ } };
  let all = [], find = '', mode = 'all', last = null, raf = 0, gone = false;
  let group = route.query.get('group') ?? '';
  const audio = new Map(), chosen = new Map(); // id -> element; family -> the id of its variant
  const $ = (q) => wrap.querySelector(q);
  const of = (s) => {
    if (!audio.has(s.id)) { const a = makeAudio(`assets/audio/${s.file}`); a.preload = 'none'; a.loop = !!saved.loop[s.id]; a.volume = saved.vol[s.id] ?? 1; a.addEventListener('ended', () => { a.currentTime = 0; marks(); }); audio.set(s.id, a); }
    return audio.get(s.id);
  };
  const playing = (id) => { const a = audio.get(id); return !!a && !a.paused; };
  const secs = (s) => { const a = audio.get(s.id); return Number.isFinite(a?.duration) && a.duration > 0 ? a.duration : s.duration; };
  const stopAll = () => { for (const a of audio.values()) { a.pause(); a.currentTime = 0; } marks(); };

  function toggle(s) {
    const a = of(s);
    last = s;
    if (!a.paused) { a.pause(); marks(); return; }
    a.play().then(marks, (e) => { if (e?.name !== 'AbortError') ctx.toast(`${s.id} cannot play in this browser`); }); // stopped before it began: no failure
    marks();
  }
  function tick() { raf = 0; if (gone) return; const s = last, t = $('#ptime'), k = $('#pseek'); if (s && t) { const a = of(s); t.textContent = `${fmtTime(a.currentTime)} / ${fmtTime(secs(s))}`; if (document.activeElement !== k) k.value = String(1000 * a.currentTime / (secs(s) || 1)); } if ([...audio.values()].some((a) => !a.paused)) raf = requestAnimationFrame(tick); }
  function marks() { // what plays, without drawing the list again
    if (gone) return;
    for (const li of wrap.querySelectorAll('[data-sound]')) { const on = playing(li.dataset.sound); li.classList.toggle('on', on); const b = li.querySelector('.play'); b.innerHTML = icon(on ? 'pause' : 'play', 22, on ? '' : 'full'); b.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} ${li.dataset.sound}`); }
    player();
    if (!raf) raf = requestAnimationFrame(tick);
  }
  const sourceOf = (s) => (typeof s.source === 'string' ? esc(s.source) : s.source.map((x) => `<a class="link" href="${esc(x.page)}" target="_blank" rel="noopener">${esc(x.title)}</a> <span class="soft">by ${esc(x.author)} (${esc(x.licence)})</span>`).join(', '));
  function player() {
    const el = $('#player');
    if (!el) return;
    el.hidden = !last;
    if (!last || el.dataset.of === `${last.id} ${playing(last.id)} ${!!saved.loop[last.id]}`) return;
    const s = last, on = playing(s.id);
    el.dataset.of = `${s.id} ${on} ${!!saved.loop[s.id]}`;
    el.innerHTML = `<div class="bar2"><button type="button" class="play on" id="pplay" aria-label="${on ? 'Pause' : 'Play'}">${icon(on ? 'pause' : 'play', 26, on ? '' : 'full')}</button><div class="grow"><b>${esc(s.name)}</b><p class="soft">${esc(s.file)}, ${esc(s.bus ?? 'no')} channel</p></div><input type="range" id="pseek" min="0" max="1000" value="0" aria-label="Position"><span class="mono" id="ptime"></span>${button('Stop all', { id: 'pstop' })}</div>
      <div class="bar2 second">${button('Repeat', { id: 'ploop', ic: 'loop', attrs: `aria-pressed="${!!saved.loop[s.id]}"` })}<label class="bar2 soft">Volume, only for listening here <input type="range" id="pvol" min="0" max="1" step="0.01" value="${saved.vol[s.id] ?? 1}"></label><div class="grow"><small class="dim">Source</small><p>${sourceOf(s)}</p></div></div>`;
    $('#pplay').onclick = () => toggle(s); $('#pstop').onclick = stopAll;
    $('#pseek').oninput = (e) => { of(s).currentTime = Number(e.target.value) / 1000 * secs(s); };
    $('#pvol').oninput = (e) => { of(s).volume = Number(e.target.value); saved.vol[s.id] = Number(e.target.value); keep(); };
    $('#ploop').onclick = () => { of(s).loop = !of(s).loop; saved.loop[s.id] = of(s).loop; keep(); player(); };
  }
  function row(f) {
    const s = f.list.find((x) => x.id === chosen.get(f.key)) ?? f.list[0];
    return `<li class="snd" data-sound="${esc(s.id)}" data-family="${esc(f.key)}"><button type="button" class="play" aria-label="Play ${esc(s.id)}">${icon('play', 22, 'full')}</button><div class="grow"><b>${esc(f.name)}</b><p class="soft">${esc(s.used ? s.usedBy.join('; ') : 'A spare file or a candidate')}</p><button type="button" class="code mono" data-copy="${esc(s.id)}" title="Copy the id">${esc(s.id)}${icon('copy', 14)}</button></div>
      <span class="mono soft">${Number(s.duration.toFixed(1))} s</span><span class="nums">${f.list.length > 1 ? f.list.map((x, i) => `<button type="button" data-variant="${esc(x.id)}" aria-pressed="${x === s}" aria-label="Variant ${i + 1}">${i + 1}</button>`).join('') : ''}</span>${chip(s.used ? 'In the game' : 'Spare', s.used ? 'good' : '')}</li>`;
  }
  function list() {
    const hit = filterSounds(all, find, mode), shown = hit.filter((s) => !group || s.group === group), groups = [...new Set(all.map((s) => s.group))];
    $('#slist').innerHTML = shown.length ? `<header><h2>${esc(group || 'All sounds')} <span class="dim">${whole(shown.length)} sounds</span></h2></header><ul class="sndlist">${families(shown).map(row).join('')}</ul>` : nothing('No sound matches', 'Try another word, or show all sounds.');
    $('#sgroups').innerHTML = [['', 'All'], ...groups.map((g) => [g, g])].map(([g, name]) => `<li><a href="${g ? `#sounds?group=${encodeURIComponent(g)}` : '#sounds'}"${g === group ? ' aria-current="true"' : ''}><span>${esc(name)}</span><span class="dim">${hit.filter((s) => !g || s.group === g).length}</span></a></li>`).join('');
    $('#sgroup').innerHTML = [['', 'All'], ...groups.map((g) => [g, g])].map(([g, name]) => `<option value="${esc(g)}"${g === group ? ' selected' : ''}>${esc(name)} (${hit.filter((s) => !g || s.group === g).length})</option>`).join('');
    marks();
  }
  (async () => {
    try { const r = await ctx.fetchFn('assets/audio/catalogue.json', { cache: 'no-store' }); all = (await r.json()).sounds; } catch { draw({ title: 'Sounds', sub: '' }, `<section class="card">${nothing('The list of sounds did not load', 'assets/audio/catalogue.json', { ic: 'alerts', tone: 'warn' })}</section>`); return; }
    if (!draw({ title: 'Sounds', sub: `${whole(all.length)} sounds, ${whole(all.filter((s) => s.used).length)} of them in the game` }, `<div class="bar2"><span class="field" style="flex:0 1 420px">${icon('search', 16)}<input type="search" id="q" placeholder="Search name, id, use or source ( / )" aria-label="Search sounds"></span></div>
      <label class="pick narrow"><span>Group</span><select id="sgroup"></select>${icon('down', 16)}</label><div class="rules sounds"><nav class="card list" aria-label="Groups"><ul id="sgroups"></ul><h3>Show</h3>${[['all', 'All'], ['used', 'In the game'], ['unused', 'Spare']].map(([v, t]) => `<label class="tick"><input type="radio" name="smode" value="${v}"${v === mode ? ' checked' : ''}>${t}</label>`).join('')}</nav><section class="card" id="slist"></section></div><section class="pub player" id="player" hidden></section>`)) return;
    list();
    const q = $('#q');
    // the group is chosen here, not by opening the page again: the search and what plays stay
    const choose = (g) => { group = g; history.replaceState(null, '', `${location.pathname}${location.search}#sounds${g ? `?group=${encodeURIComponent(g)}` : ''}`); list(); };
    $('#sgroups').onclick = (e) => { const a = e.target.closest('a'); if (a && !e.metaKey && !e.ctrlKey) { e.preventDefault(); choose(new URLSearchParams(a.getAttribute('href').split('?')[1] ?? '').get('group') ?? ''); } };
    $('#sgroup').onchange = (e) => choose(e.target.value);
    q.oninput = () => { find = q.value; list(); };
    q.onkeydown = (e) => { if (e.key === 'Escape') { q.value = find = ''; list(); q.blur(); } };
    for (const r of wrap.querySelectorAll('[name=smode]')) r.onchange = () => { mode = r.value; list(); };
    $('#slist').onclick = async (e) => {
      const li = e.target.closest('[data-sound]'), v = e.target.closest('[data-variant]')?.dataset.variant, copy = e.target.closest('[data-copy]')?.dataset.copy;
      if (!li) return;
      if (copy) { try { await navigator.clipboard.writeText(copy); ctx.toast(`${copy} is copied`); } catch { ctx.toast('The browser refused to copy'); } return; }
      if (v) { chosen.set(li.dataset.family, v); const t = document.createElement('template'); t.innerHTML = row(families(all).find((f) => f.key === li.dataset.family)); li.replaceWith(t.content); if (!playing(v)) toggle(all.find((s) => s.id === v)); else marks(); return; }
      if (e.target.closest('.play')) toggle(all.find((s) => s.id === li.dataset.sound));
    };
  })();
  return () => { gone = true; cancelAnimationFrame(raf); for (const a of audio.values()) a.pause(); };
}
