// The Sounds section of ?admin (t42): every sound in assets/audio/catalogue.json (tools/audio/catalogue.mjs),
// grouped by category, with search. Each sound has its own player row: Play/Pause, Stop, a seekable progress bar,
// Loop, its own volume (for listening here only: it is not saved to the game; kept in localStorage for this page)
// and its name and id (click the id to copy it). Rows play on their own <audio> element, so several sounds can
// play at once; [Stop all] sits in the top bar. This replaces the old ?sounds board.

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

export const SOUNDS_CSS = `
.adm .snd-main{grid-area:main;overflow:auto;padding:0 24px 60px}
.adm .snd-bar{position:sticky;top:0;z-index:1;display:flex;gap:var(--space-4);align-items:center;padding:12px 0;background:rgb(var(--shade-rgb))}
.adm .snd-bar input{flex:1;max-width:420px;padding:7px 8px;border:1px solid rgba(var(--ink-rgb),.35);border-radius:var(--radius-s);background:rgba(var(--black-rgb),.25)}
.adm .snd-bar .count{color:rgba(var(--ink-rgb),.65);font-size:var(--text-s)}
.adm .snd-group{margin:0 0 16px;max-width:1100px}
.adm .snd-group h2{font-size:var(--text-l);margin:12px 0 6px}
.adm .snd{display:grid;grid-template-columns:auto auto minmax(180px,1.2fr) minmax(160px,1.5fr) auto 110px;gap:4px 12px;align-items:center;padding:8px 0;border-top:1px solid rgba(var(--ink-rgb),.1)}
.adm .snd.playing{background:rgba(var(--ink-rgb),.06)}
.adm .snd .play{min-width:68px}
.adm .snd .nm{min-width:0}
.adm .snd .nm b{font-weight:600;display:block;overflow-wrap:anywhere}
.adm .snd .sid{padding:1px 6px;font:var(--text-xs) var(--font-mono);background:none;border-color:rgba(var(--ink-rgb),.25)}
.adm .snd .sid.done{border-color:var(--you);color:var(--you)}
.adm .snd .bar{display:flex;gap:8px;align-items:center}
.adm .snd .bar input{flex:1;min-width:0}
.adm .snd .time{font:var(--text-xs) var(--font-mono);color:rgba(var(--ink-rgb),.7);white-space:nowrap}
.adm .snd input[type=range]{accent-color:var(--ink);width:100%}
.adm .snd .why{grid-column:1/-1;margin:0;color:rgba(var(--ink-rgb),.7);font-size:var(--text-s)}
.adm .snd .why a{color:inherit}
.adm .snd .tag{display:inline-block;padding:0 7px;margin-right:6px;border-radius:99px;border:1px solid rgba(var(--ink-rgb),.3);font-size:var(--text-xs)}
.adm .snd .tag.in{border-color:var(--you);color:var(--you)}
.adm button[aria-pressed=true]{background:var(--ink);color:var(--ink-dark);border-color:var(--ink)}
.adm.rules-view .snd-main,.adm.rules-view .snd-only{display:none}
.adm.snd-view .rules-only,.adm.snd-view #status,.adm.snd-view .side,.adm.snd-view .hist,.adm.snd-view #fields{display:none}
.adm.snd-view{grid-template-columns:0 minmax(0,1fr) 0}
`;

/**
 * Builds the section's pane into `pane` and returns {stopAll, playing}. `fetchFn` loads the catalogue,
 * `storage` keeps the volumes and loops of this page.
 */
export function createSoundsSection({ pane, stopButton, storage, fetchFn = (...a) => fetch(...a), makeAudio = (src) => new Audio(src) }) {
  const saved = (() => { try { return JSON.parse(storage?.getItem?.(SOUNDS_KEY) ?? '{}'); } catch { return {}; } })();
  saved.vol ??= {}; saved.loop ??= {};
  const keep = () => { try { storage?.setItem?.(SOUNDS_KEY, JSON.stringify(saved)); } catch { /* not kept */ } };
  pane.innerHTML = `<div class="snd-bar"><input type="search" id="sq" placeholder="Search name, id, use, source ( / )" aria-label="Search sounds">
    <select id="smode" aria-label="Show"><option value="all">All sounds</option><option value="used">In the game</option><option value="unused">Not in the game</option></select>
    <span class="count" id="scount" role="status"></span></div><div id="slist"></div>`;
  const q = pane.querySelector('#sq'), mode = pane.querySelector('#smode'), list = pane.querySelector('#slist'), count = pane.querySelector('#scount');
  const rows = []; // {entry, el, audio}
  let all = [];
  const players = new Set(); // rows playing now
  let raf = 0;

  const tick = () => {
    for (const r of players) r.paint();
    raf = players.size ? requestAnimationFrame(tick) : 0;
  };
  const stopAll = () => { for (const r of [...players]) r.stop(); };
  stopButton.onclick = stopAll;

  function build(entry) {
    const a = makeAudio(`assets/audio/${entry.file}`);
    a.preload = 'none';
    a.loop = !!saved.loop[entry.id];
    a.volume = saved.vol[entry.id] ?? 1;
    const el = document.createElement('div');
    el.className = 'snd';
    el.dataset.id = entry.id;
    const src = typeof entry.source === 'string' ? entry.source : entry.source.map((x) => `<a href="${x.page}" target="_blank" rel="noopener">${x.title.replace(/</g, '&lt;')}</a> by ${x.author.replace(/</g, '&lt;')} (${x.licence})`).join(', ');
    const use = entry.used ? `<span class="tag in">In the game</span>${entry.usedBy.join('; ').replace(/</g, '&lt;')}` : '<span class="tag">Not in the game</span>candidate or spare file';
    el.innerHTML = `<button class="play" aria-label="Play ${entry.id}">Play</button><button class="stop" aria-label="Stop ${entry.id}">Stop</button>
      <div class="nm"><b></b><button class="sid" title="Copy the id"></button></div>
      <div class="bar"><input type="range" class="seek" min="0" max="1000" value="0" aria-label="Position of ${entry.id}"><span class="time"></span></div>
      <button class="loop" aria-pressed="${a.loop}" aria-label="Loop ${entry.id}">Loop</button>
      <input type="range" class="vol" min="0" max="1" step="0.01" aria-label="Volume of ${entry.id} (listening only)" title="Volume (listening only, not saved to the game)">
      <p class="why">${use} · ${entry.file} · ${entry.bus ?? 'no bus'} · ${src}</p>`;
    el.querySelector('b').textContent = entry.name;
    const sid = el.querySelector('.sid'); sid.textContent = entry.id;
    const play = el.querySelector('.play'), seek = el.querySelector('.seek'), time = el.querySelector('.time'), vol = el.querySelector('.vol');
    vol.value = String(a.volume);
    const dur = () => (Number.isFinite(a.duration) && a.duration > 0 ? a.duration : entry.duration);
    const row = {
      entry, el, audio: a,
      paint() {
        const d = dur();
        if (document.activeElement !== seek) seek.value = String(d ? Math.min(1000, (a.currentTime / d) * 1000) : 0);
        time.textContent = `${fmtTime(a.currentTime)} / ${fmtTime(d)}`;
        play.textContent = a.paused ? 'Play' : 'Pause';
        play.setAttribute('aria-label', `${a.paused ? 'Play' : 'Pause'} ${entry.id}`);
        el.classList.toggle('playing', !a.paused);
      },
      stop() { a.pause(); a.currentTime = 0; players.delete(row); row.paint(); },
    };
    play.onclick = () => {
      if (!a.paused) { a.pause(); players.delete(row); row.paint(); return; }
      // Stop before play() settles pauses the element: resolved-but-paused and AbortError are not failures.
      a.play().then(() => { if (a.paused) return; players.add(row); if (!raf) raf = requestAnimationFrame(tick); row.paint(); }, (e) => { if (e?.name !== 'AbortError') time.textContent = 'cannot play'; });
    };
    el.querySelector('.stop').onclick = row.stop;
    a.addEventListener('ended', () => { players.delete(row); a.currentTime = 0; row.paint(); });
    seek.oninput = () => { a.currentTime = (Number(seek.value) / 1000) * dur(); row.paint(); };
    vol.oninput = () => { a.volume = Number(vol.value); saved.vol[entry.id] = a.volume; keep(); };
    el.querySelector('.loop').onclick = (e) => { a.loop = !a.loop; saved.loop[entry.id] = a.loop; keep(); e.currentTarget.setAttribute('aria-pressed', String(a.loop)); };
    sid.onclick = async () => {
      let ok = true;
      try { await navigator.clipboard.writeText(entry.id); } catch { ok = false; }
      sid.textContent = ok ? 'Copied' : 'Copy refused'; sid.classList.add('done');
      setTimeout(() => { sid.textContent = entry.id; sid.classList.remove('done'); }, 1200);
    };
    row.paint();
    return row;
  }

  function render() {
    const shown = new Set(filterSounds(all, q.value, mode.value).map((s) => s.id));
    for (const r of rows) r.el.hidden = !shown.has(r.entry.id);
    for (const g of list.querySelectorAll('.snd-group')) g.hidden = ![...g.querySelectorAll('.snd')].some((e) => !e.hidden);
    count.textContent = `${shown.size} of ${all.length} sounds`;
  }
  q.addEventListener('input', render);
  mode.addEventListener('change', render);
  q.addEventListener('keydown', (e) => { if (e.key === 'Escape') { q.value = ''; render(); q.blur(); } });
  pane.addEventListener('keydown', (e) => { if (e.key === '/' && !/INPUT|SELECT/.test(e.target.tagName)) { e.preventDefault(); q.focus(); } });

  (async () => {
    try {
      const r = await fetchFn('assets/audio/catalogue.json', { cache: 'no-store' });
      all = (await r.json()).sounds;
    } catch { list.innerHTML = '<p class="empty">The sound catalogue did not load (assets/audio/catalogue.json).</p>'; return; }
    const groups = new Map();
    for (const e of all) {
      if (!groups.has(e.group)) {
        const g = list.appendChild(document.createElement('section'));
        g.className = 'snd-group'; g.innerHTML = '<h2></h2>'; g.firstChild.textContent = e.group;
        groups.set(e.group, g);
      }
      const row = build(e);
      rows.push(row);
      groups.get(e.group).appendChild(row.el);
    }
    render();
  })();

  return { stopAll, get playing() { return players.size; } };
}
