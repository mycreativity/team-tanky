// The rank road (J05h to J05k, J05m; #453): one long line from the first rank to the highest and on without end, moved with a finger. It is
// the browser's own scroller, so a fling costs no script: the page only looks once a frame which stops come near (model.js near: a screen
// and a half to each side), makes those, at most MOST a frame, and takes the far ones out. A stop is made once and kept. The rail and the ground stand still behind
// it. The hangar is covered and draws nothing (stage.still). Points that come while it is open: the road is laid out again and what the
// player looks at stays where it is; who stood at his own place goes along.

import { h, iconButton, glyph, grouped } from '../../ui/index.js';
import { rankInfo } from '../../data/ranks.js';
import { plan, goalsOf, near, leftFor, followerOf, forSale, alsoOf, underOf, giftWords } from './model.js';
import { img, coin, giftPicture, typeLine, unitPrice, mark, way, calm } from './parts.js';
import { wanted } from './want.js';

/** A gift in words, for who hears the road: a unit that is for sale before its stop says so. */
const said = (g) => `${giftWords(g)}${forSale(g) ? ` for sale for ${grouped(g.price)} parts` : ''}`;
const MOST = 3; // stops made in one frame of a scroll
const BLOCK_TOP = 52, BLOCK_FOOT = 318; // the part of the line that must stay free of the head and the bar

export default {
  route: 'road', kind: 'screen', css: new URL('./road.css', import.meta.url).href, stage: { still: true },
  create({ router, store, actions, params = {} }) {
    const line = h('div', { class: 'road-line' }), pad = h('i', { class: 'road-pad', 'aria-hidden': 'true' }), yellow = h('div', { class: 'road-way', 'aria-hidden': 'true' });
    const scroll = h('div', { class: 'road-scroll', role: 'group', 'aria-label': 'The stops of the rank road' }, pad, line);
    const rail = h('div', { class: 'road-rail', 'aria-hidden': 'true' });
    const who = h('p', { class: 'road-who' }), parts = h('span', { class: 'road-number' }), face = h('img', { alt: '', class: 'road-face', width: 32, height: 32 });
    const goals = h('button', { type: 'button', class: 'road-goals', 'aria-label': 'To your own place on the road', onclick: () => home() });
    const you = h('button', { type: 'button', class: 'road-you', onclick: () => home() });
    const el = h('section', { class: 'road', 'aria-label': 'Rank road' },
      rail, scroll,
      h('div', { class: 'j-safe road-head' },
        h('div', { class: 'road-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('div', { class: 'road-title' }, h('h1', {}, 'Rank road'), who),
        h('div', { class: 'road-parts', role: 'group', 'aria-label': 'Parts' }, coin(19), parts),
        h('button', { type: 'button', class: 'road-profile', onclick: () => router.open('profile') }, face, h('span', {}, 'Profile'))),
      goals);
    const made = new Map(); // key -> the element of a stop
    let shown = new Set(), p = null, key = '', frame = 0, scale = 1, edge = 0, width = 0, watch = null, asking = false, left = 0, placed = false;

    function item(i) {
      const g = i.main, box = h('button', { type: 'button', class: `road-stop ${i.big ? 'is-rank' : `is-small is-${g.what}`} is-${i.state}`, 'data-key': i.key,
        'aria-label': `${i.big ? `${i.name}, rank ${i.rank}: ` : ''}${i.gives.map(said).join(', ')}, ${grouped(i.points)} rank points, ${i.state === 'done' ? (i.gives.some(forSale) ? 'reached' : 'yours') : `${grouped(i.points - p.rp)} to go`}`, onclick: (e) => tap(i, e) });
      const inside = h('span', { class: 'j-cut road-box' });
      if (i.big) rank(i, inside);
      else inside.append(giftPicture(g), ...(g.what === 'parts' ? [h('span', { class: 'road-plus' }, `+${grouped(g.parts)}`)] : g.what === 'unit' && !g.have ? [unitPrice(g)] : []));
      inside.append(...[mark(i.state)].filter(Boolean));
      box.append(inside);
      const out = h('div', { class: `road-item is-${i.state}` }, i.big ? null : h('i', { class: 'road-post' }), box, h('i', { class: 'road-bolt' }), h('span', { class: 'road-points' }, grouped(i.points)), h('span', { class: 'road-under' }, underOf(i)));
      out.style.cssText = `left:${i.x}px;width:${i.w}px`;
      return out;
    }

    /** A rank's stop: who you are then, the unit as the prize, the camo; without a unit the camo large, and the parts. */
    function rank(i, box) {
      const units = i.gives.filter((g) => g.what === 'unit'), camo = i.gives.find((g) => g.what === 'camo'), pin = i.gives.find((g) => g.what === 'sticker'), sum = i.gives.find((g) => g.what === 'parts');
      box.append(h('span', { class: 'road-light' }), img(i.figure, 'road-figure', rankInfo(i.rank).portrait), h('span', { class: 'road-floor' }), h('span', { class: 'road-name' }, i.name));
      if (units.length) {
        box.append(h('span', { class: 'road-units' }, ...units.map((g) => h('span', { class: 'road-unit', 'data-kind': g.kind }, giftPicture(g), h('span', { class: 'road-unit-name' }, h('b', {}, g.name), unitPrice(g)), typeLine(g)))),
          h('span', { class: 'road-also' }, camo && img(camo.src, 'road-cloth'), alsoOf(i)));
      } else box.append(h('span', { class: `road-camo${pin ? ' has-pin' : ''}` }, camo && giftPicture(camo), pin && camo && giftPicture(pin, 'road-with'), h('b', {}, camo ? giftWords(camo) : pin ? giftWords(pin) : ''),
        h('span', { class: 'road-sum' }, sum && h('span', { class: 'road-sum-parts' }, coin(16), `+${grouped(sum.parts)}`), camo && pin && pin.name)));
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
      const from = (left - edge) / scale, w = width / scale, want = near(p.items, from, w), next = new Set(want.map((i) => i.key));
      for (const k of shown) if (!next.has(k)) { made.get(k)?.remove(); shown.delete(k); }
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
    function go(to, { now = false } = {}) { left = to; scroll.scrollTo({ left: to, behavior: now || calm() ? 'instant' : 'smooth' }); }
    function home() { if (p) go(placeOf()); }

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
      if (p) { sizes(); if (was && placed) go(was.at * scale + edge, { now: true }); else start(); look(); }
    }
    function sizes() { line.style.width = `${p.end}px`; yellow.style.width = `${p.me.x + 200}px`; you.style.left = `${p.me.x}px`; }
    /** The first time it has a size: at the wanted stop, else at the player's own place. */
    function start() { placed = true; const k = params.key && p.items.some((i) => i.key === params.key) ? params.key : null; go(placeOf(k), { now: true }); }

    function draw(state) {
      const { player, catalog } = state;
      if (!player) return;
      const r = rankInfo(player.rank);
      who.textContent = `${r.name} \u00b7 ${grouped(player.rp)} RP`;
      parts.textContent = grouped(player.parts);
      if (face.getAttribute('src') !== r.portrait) face.src = r.portrait;
      const k = JSON.stringify([player.rp, player.rank, player.loopAt, player.paidAhead, catalog?.rev, catalog?.opens, player.units]);
      if (k === key) return;
      key = k;
      const old = p, held = old && width ? keepsAt(old) : null;
      p = plan(catalog, player);
      for (const e of made.values()) e.remove();
      made.clear(); shown.clear();
      line.replaceChildren(yellow, you);
      you.setAttribute('aria-label', `You, ${grouped(player.rp)} rank points`);
      you.replaceChildren(h('b', {}, 'You'), h('span', { class: 'road-you-face' }, h('img', { src: r.portrait, alt: '' })), h('i', { class: 'road-pole' }), h('strong', {}, grouped(player.rp)), h('small', {}, 'your points'));
      goals.replaceChildren(...goalsOf(p, catalog).map(goal));
      if (!width) return;
      sizes();
      if (held?.home) { look(); go(placeOf()); } else if (held) { const i = p.items.find((x) => x.key === held.key); if (i) go(i.x * scale + edge - held.at, { now: true }); }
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
        if (to && p?.items.some((i) => i.key === to)) { params = { key: to }; if (width) go(placeOf(to), { now: true }); }
        look();
      },
      unmount() { watch?.disconnect(); cancelAnimationFrame(frame); frame = 0; made.clear(); shown.clear(); },
      get place() { return { left, home: p && width ? placeOf() : 0, shown: shown.size, scale }; }, // tests and measuring
    };
  },
};
