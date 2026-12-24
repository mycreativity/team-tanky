// The rank road (J05h to J05k, J05m, J05z to J05ae; #453, #487), "Tour of Duty" to a player: one long line from the first rank to the highest and on without end, moved with a finger. It is
// the browser's own scroller, so a fling costs no script: the page only looks once a frame which stops come near (model.js near: a screen
// and a half to each side), makes those, at most MOST a frame, and takes the far ones out. A stop is made once and kept. The rail and the ground stand still behind
// it. The player stands on the line: his figure, its light and the ground that is lit behind him are pictures that move with it, and nothing on them moves by itself. When he is
// out of sight BACK TO YOU stands in the head (J05z). The hangar is covered and draws nothing (stage.still). Points that come while it is open: the road is laid out again and what the
// player looks at stays where it is; who stood at his own place goes along.

import { h, iconButton, grouped, rankFigure, setHead } from '../../ui/index.js';
import { rankInfo } from '../../data/ranks.js';
import { figureView } from '../hangar/model.js';
import { plan, goalsOf, distanceOf, near, leftFor, awayFrom, followerOf, aheadAndYours, underOf, giftWords } from './model.js';
import { img, coin, giftPicture, typeLine, mark, tick, way, calm } from './parts.js';
import { wanted } from './want.js';

const MOST = 3; // stops made in one frame of a scroll
const HOME_MS = 300; // BACK TO YOU
const FIGURES = 'assets/ui/journey/road/figure-';
const arrow = (d) => h('span', { class: 'road-arrow', 'aria-hidden': 'true', html: `<svg viewBox="0 0 9 16" width="9" height="16" style="overflow: visible" fill="none" stroke="currentColor" stroke-width="3.5"><path d="${d}"/></svg>` });
const BLOCK_TOP = 52, BLOCK_FOOT = 318; // the part of the line that must stay free of the head and the bar

export default {
  route: 'road', kind: 'screen', css: new URL('./road.css', import.meta.url).href, stage: { still: true },
  create({ router, store, actions, params = {} }) {
    const line = h('div', { class: 'road-line' }), pad = h('i', { class: 'road-pad', 'aria-hidden': 'true' }), yellow = h('div', { class: 'road-way', 'aria-hidden': 'true' }), lit = h('div', { class: 'road-lit', 'aria-hidden': 'true' }), dark = h('div', { class: 'road-dark', 'aria-hidden': 'true' });
    const scroll = h('div', { class: 'road-scroll', role: 'group', 'aria-label': 'The stops of your Tour of Duty' }, pad, line);
    const rail = h('div', { class: 'road-rail', 'aria-hidden': 'true' });
    const who = h('p', { class: 'road-who' }), parts = h('span', { class: 'road-number' }), face = h('img', { alt: '', class: 'road-face', width: 32, height: 32 });
    const goals = h('button', { type: 'button', class: 'road-goals', 'aria-label': 'Back to your own place', onclick: () => home() });
    const you = h('div', { class: 'road-you', role: 'img' });
    const mine = h('img', { alt: '', width: 32, height: 32 });
    const back = h('button', { type: 'button', class: 'road-home', hidden: true, onclick: () => home() }, arrow('M9 0L0 8L9 16'), mine, h('span', {}, 'Back to you'), arrow('M0 0L9 8L0 16'));
    const el = h('section', { class: 'road', 'aria-label': 'Tour of Duty' },
      rail, scroll,
      h('div', { class: 'j-safe road-head' },
        h('div', { class: 'road-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('div', { class: 'road-title' }, h('h1', {}, 'Tour of Duty'), who),
        back,
        h('div', { class: 'road-parts', role: 'group', 'aria-label': 'Parts' }, coin(19), parts),
        h('button', { type: 'button', class: 'road-profile', onclick: () => router.open('profile') }, face, h('span', {}, 'Profile'))),
      goals);
    const made = new Map(); // key -> the element of a stop
    let shown = new Set(), p = null, key = '', frame = 0, scale = 1, edge = 0, width = 0, watch = null, asking = false, left = 0, placed = false, run = 0, side = null;

    function item(i) {
      const g = i.main, box = h('button', { type: 'button', class: `road-stop ${i.big ? 'is-rank' : `is-small is-${g.what}`} is-${i.state}`, 'data-key': i.key,
        'aria-label': `${i.big ? `${i.name}, rank ${i.rank}: ` : ''}${i.gives.map(giftWords).join(', ')}, ${grouped(i.points)} rank points, ${i.state === 'done' ? 'yours' : `${grouped(i.points - p.rp)} to go`}`, onclick: (e) => tap(i, e) });
      const inside = h('span', { class: 'j-cut road-box' });
      if (i.big) rank(i, inside);
      else inside.append(giftPicture(g), ...(g.what === 'parts' ? [h('span', { class: 'road-plus' }, `+${grouped(g.parts)}`)] : []));
      inside.append(...[mark(i.state)].filter(Boolean));
      box.append(inside);
      const out = h('div', { class: `road-item is-${i.state}` }, i.big ? null : h('i', { class: 'road-post' }), box, h('i', { class: 'road-bolt' }, i.state === 'done' && tick()), h('span', { class: 'road-points' }, grouped(i.points)), h('span', { class: `road-under${aheadAndYours(i) ? ' is-yours' : ''}` }, underOf(i)));
      out.style.cssText = `left:${i.x}px;width:${i.w}px`;
      return out;
    }

    /** A rank's stop: its face and name, the unit on steel, the camo as a field of its pattern; without a unit the parts large, and an insignia. The only figure on the line is the player's. */
    function rank(i, box) {
      const all = (what) => i.gives.filter((g) => g.what === what), units = all('unit'), [camo] = all('camo'), pins = all('sticker'), [sum] = all('parts');
      box.append(img(i.portrait, 'road-portrait'), h('span', { class: 'road-name' }, i.name));
      if (camo) box.append(h('span', { class: 'road-camo' }, giftPicture(camo), h('span', { class: 'road-plank' }, h('b', {}, camo.name), h('small', {}, units.length && pins.length ? `+ ${pins.length} insignia` : 'camo'))));
      if (units.length) box.append(h('span', { class: `road-units${units.length > 1 ? ' is-many' : ''}` }, ...units.map((g) => h('span', { class: 'road-unit', 'data-kind': g.kind }, giftPicture(g), h('b', {}, g.name), typeLine(g)))));
      else box.append(h('span', { class: `road-sum${pins.length ? ' has-pin' : ''}` },
        pins.length > 0 && h('span', { class: 'road-sum-pin' }, giftPicture(pins[0]), h('b', {}, pins[0].name), h('small', {}, 'insignia')),
        sum && h('span', { class: 'road-sum-parts' }, coin(pins.length ? 19 : 58), h('b', {}, `+${grouped(sum.parts)}`), h('small', {}, 'parts'))));
    }

    async function tap(i, e) {
      if (asking) return;
      asking = true; // two quick taps: one dialog
      const kind = e.target.closest?.('.road-unit')?.dataset.kind ?? null;
      const go = await router.dialog('road_stop', { key: i.key, kind });
      asking = false;
      if (go?.route) router.open(go.route, go.params ?? {}).then((ok) => { if (ok && go.route === 'loadout' && store.get().player?.news?.loadout) actions?.seen?.('loadout'); });
    }

    /** The stops near the screen into the document, `most` at a time, the nearest first; the far ones out. */
    function look(most = Infinity) {
      frame = 0;
      if (!p || !width) return;
      left = scroll.scrollLeft;
      const from = (left - edge) / scale, w = width / scale, now = awayFrom(p, from, w), want = near(p.items, from, w), next = new Set(want.map((i) => i.key));
      for (const k of shown) if (!next.has(k)) { made.get(k)?.remove(); shown.delete(k); }
      if (now !== side) { side = now; back.hidden = !now; back.dataset.side = now ?? ''; }
      const mid = from + w / 2, fresh = want.filter((i) => !shown.has(i.key)).sort((a, b) => Math.abs(a.x + a.w / 2 - mid) - Math.abs(b.x + b.w / 2 - mid));
      const seen = fresh.filter((i) => i.x < from + w && i.x + i.w > from).length; // what is in sight already is never put off
      for (const i of fresh.slice(0, Math.max(most, seen))) {
        if (!made.has(i.key)) made.set(i.key, item(i));
        const before = followerOf(p, i, shown);
        line.insertBefore(made.get(i.key), before === 'you' ? you : made.get(before) ?? null);
        shown.add(i.key);
      }
      if (fresh.length > Math.max(most, seen)) frame = requestAnimationFrame(() => look(most));
    }
    scroll.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(() => look(MOST)); }, { passive: true });

    const placeOf = (k = null) => { const at = leftFor({ ...p, end: Infinity }, width / scale, k) * scale + edge; return Math.max(0, Math.min(scroll.scrollWidth - width, at)); };
    function go(to) { cancelAnimationFrame(run); run = 0; left = to; scroll.scrollTo({ left: to, behavior: 'instant' }); }
    /** Back to the player in HOME_MS, at once with reduced motion. From far away it starts a screen and a half off, so nothing in between has to be made. */
    function home() {
      if (!p || !width) return;
      const to = placeOf(), far = width * 1.5;
      if (calm()) { go(to); return; }
      if (Math.abs(scroll.scrollLeft - to) > far) go(to + Math.sign(scroll.scrollLeft - to) * far);
      const from = scroll.scrollLeft, t0 = performance.now();
      cancelAnimationFrame(run);
      const move = (t) => {
        const k = Math.min(1, Math.max(0, (t - t0) / HOME_MS));
        scroll.scrollLeft = from + (to - from) * (1 - (1 - k) ** 3);
        run = k < 1 ? requestAnimationFrame(move) : 0;
      };
      run = requestAnimationFrame(move);
    }
    for (const type of ['pointerdown', 'touchstart', 'wheel']) scroll.addEventListener(type, () => { cancelAnimationFrame(run); run = 0; }, { passive: true }); // a finger takes over

    /** The size of the screen: a low one makes the line smaller, a high one puts it in the middle. */
    function fit() {
      const w = scroll.clientWidth, free = scroll.clientHeight; // above the bar and the unsafe edge under it
      if (!w || !free) return;
      const was = width ? { at: (left - edge) / scale } : null;
      scale = Math.min(1, (free - BLOCK_TOP) / (BLOCK_FOOT - BLOCK_TOP));
      const top = scale < 1 ? BLOCK_TOP * (1 - scale) : Math.max(0, (free - 336) / 2);
      for (const e of [line, rail]) { e.style.zoom = scale; e.style.top = `${top / scale}px`; }
      width = w;
      edge = pad.offsetLeft;
      line.style.left = `${edge / scale}px`;
      if (p) { sizes(); if (was && placed) go(was.at * scale + edge); else start(); look(); }
    }
    function sizes() { line.style.width = `${p.end}px`; yellow.style.width = lit.style.width = `${p.me.x + 200}px`; dark.style.left = you.style.left = `${p.me.x}px`; }
    /** The first time it has a size: at the wanted stop, else at the player's own place. */
    function start() { placed = true; const k = params.key && p.items.some((i) => i.key === params.key) ? params.key : null; go(placeOf(k)); }

    function draw(state) {
      const { player, catalog } = state;
      if (!player) return;
      const r = rankInfo(player.rank);
      who.textContent = `${r.name} \u00b7 ${grouped(player.rp)} RP`;
      parts.textContent = grouped(player.parts);
      const f = figureView(state)?.is ?? { rank: r.id, look: 1 }; // the look he wears (#484); no fire here
      for (const i of [face, mine]) setHead(i, i, f.rank, f.look);
      const k = JSON.stringify([f.rank, f.look, f.sticker,player.rp, player.rank, player.loopAt, player.paidAhead, catalog?.rev, player.units, player.stickers, player.camos, player.emotes]);
      if (k === key) return;
      key = k;
      const old = p, held = old && width ? keepsAt(old) : null;
      p = plan(catalog, player);
      for (const e of made.values()) e.remove();
      made.clear(); shown.clear();
      line.replaceChildren(lit, dark, yellow, you);
      const d = distanceOf(p);
      you.setAttribute('aria-label', `You, ${grouped(player.rp)} rank points${d ? `, ${grouped(d.toGo)} ${d.to}` : ''}`);
      you.replaceChildren(h('i', { class: 'road-glow' }), f.look > 1 ? rankFigure('road-rf').show({ ...f, fire: 0 }) : img(`${FIGURES}${r.name.toLowerCase()}.webp`, 'road-figure', r.portrait), h('i', { class: 'road-stand' }), h('span', { class: 'road-you-points' }, `You \u00b7 ${grouped(player.rp)} RP`),
        d && h('span', { class: 'road-distance' }, h('strong', {}, `${grouped(d.toGo)} RP`), h('span', {}, d.to)));
      goals.replaceChildren(...goalsOf(p, catalog).map(goal));
      if (!width) return;
      sizes();
      if (held?.home) go(placeOf()); else if (held) { const i = p.items.find((x) => x.key === held.key); if (i) go(i.x * scale + edge - held.at); }
      look();
    }
    /** What the player looks at: his own place, or the stop nearest to the middle and where it stands on the screen. */
    function keepsAt(q) {
      const at = scroll.scrollLeft, me = q.me.x * scale + edge - at;
      if (me > 0 && me < width) return { home: true };
      const i = q.items.reduce((a, b) => (Math.abs(b.x * scale + edge - at - width / 2) < Math.abs(a.x * scale + edge - at - width / 2) ? b : a));
      return { key: i.key, at: i.x * scale + edge - at };
    }

    function goal(c) {
      return h('span', { class: `road-goal${c.toGo === undefined ? ' is-on' : ''}` }, h('span', { class: 'road-goal-art' }, c.art && giftPicture(c.art)),
        h('span', { class: 'road-goal-words' }, h('small', {}, c.head), h('span', {}, h('b', {}, c.name), c.note && h('i', {}, c.note))),
        c.toGo !== undefined && h('span', { class: 'road-goal-go' }, h('strong', {}, `${grouped(c.toGo)} RP`), h('small', {}, 'to go')), c.share !== undefined && way(c.share));
    }

    return {
      el,
      mount() { if (globalThis.ResizeObserver) { watch = new ResizeObserver(fit); watch.observe(el); } },
      refresh(state) {
        draw(state);
        if (el.hidden) return;
        const to = wanted();
        if (width && placed && Math.abs(scroll.scrollLeft - left) > 2 && !frame) scroll.scrollLeft = left; // a hidden scroller may have lost its place
        if (to && p?.items.some((i) => i.key === to)) { params = { key: to }; if (width) go(placeOf(to)); }
        look();
      },
      unmount() { watch?.disconnect(); cancelAnimationFrame(frame); cancelAnimationFrame(run); frame = run = 0; made.clear(); shown.clear(); },
      get place() { return { left, home: p && width ? placeOf() : 0, shown: shown.size, scale, side }; }, // tests and measuring
    };
  },
};
