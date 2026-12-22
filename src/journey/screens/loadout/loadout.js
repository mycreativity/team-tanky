// The loadout (J04a to d, m, n; S2; #276, #380): every unit is one tile. Light, medium and heavy above hold what is not in the loadout;
// the rack below has six places that look like lit steel bays, so they never look like the list. A tile that changes its spot moves there.
// model.js says what is drawn and what a tap does; this file draws it and calls actions.setLoadout (saved at once: the store shows the new row
// before the answer and puts the old one back with a toast on an error). The three lists are one scroller over three panels, so they scroll
// together and the heads and the rack stay. The detail page is #277 (screens/unit).

import { h, plate, iconButton, partsPlate, unitTile, place, panel, levelBars } from '../../ui/index.js';
import { isKind } from '../../../sim/kinds.js';
import { TURNTABLE_KEY } from '../hangar/model.js';
import { view, tap, unitTable, SAY } from './model.js';
import { takePlace } from './ask.js';

const HOLD_MS = 500; // holding a tile opens the detail page
const MOVED = 8; // px: a finger that moved this far is a scroll, not a hold
const MOVE_MS = 250; // a tile to its new spot
const picture = (kind) => (isKind(kind) ? `assets/ui/units/${kind}.png` : null);
const remember = (kind) => { try { localStorage.setItem(TURNTABLE_KEY, kind); } catch { /* no storage: the hangar takes its own choice */ } };

export default {
  route: 'loadout', kind: 'screen', css: new URL('./loadout.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ router, store, actions, toast = () => {}, params = {} }) {
    const table = unitTable(params.units ?? []).map((u) => ({ ...u, src: u.src ?? picture(u.kind) }));
    let local = { ...(params.chosen !== undefined && { chosen: params.chosen }), pending: params.pending ?? null }; // {chosen, pending}: model.js; the params only in made-up states
    let key = '';
    const parts = partsPlate({ parts: 0 });
    const needs = h('span', { class: 'lo-needs' }), first = h('span', { class: 'lo-first' });
    const lists = h('div', { class: 'lo-scroll' });
    const heads = h('div', { class: 'lo-heads' });
    const rackEl = panel({ tone: 'steel', class: 'lo-rack' });
    const sideTitle = h('h2', { class: 'lo-side-title' }), sideBody = h('p', { class: 'lo-side-body' }), sideButtons = h('div', { class: 'lo-buttons' });
    const side = h('div', { class: 'lo-side' }, sideTitle, sideBody, sideButtons);
    const board = h('div', { class: 'lo-board' }, heads, lists);
    const body = h('div', { class: 'lo-body' }, board, rackEl);
    const el = h('section', { class: 'loadout', 'aria-label': 'Loadout' },
      h('div', { class: 'j-safe' },
        h('div', { class: 'lo-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
        h('h1', { class: 'lo-title' }, 'Loadout'),
        h('p', { class: 'lo-lines' }, needs, first),
        h('div', { class: 'lo-parts' }, parts),
        body));
    const off = [];
    const fly = h('div', { class: 'lo-fly', 'aria-hidden': 'true' });
    el.append(fly);
    const flying = new Map(); // kind -> {ghost, anim}: the tiles on their way
    let spots = null; // kind -> the place it stands in, as last drawn
    let held = null; // the kind of a tile that was held: its click is not a tap
    const hold = { timer: 0, from: null }; // the one running hold: a new press, a cancel, a redraw and unmount all end it
    const stop = () => { clearTimeout(hold.timer); hold.timer = 0; hold.from = null; };

    function go(what) {
      const state = store.get();
      const r = tap(state, local, what, table);
      if (!r) return;
      if (r.say) { toast(SAY[r.say]); return; }
      if (r.open) { router.open(r.open.route, { ...r.open.params, ...(params.units && { units: params.units }) }); return; } // made-up units go along (debug states)
      if (r.local) local = r.local;
      if (r.loadout) {
        if (r.placed) remember(r.placed);
        actions.setLoadout(r.loadout); // at once; an error brings the old row back and toasts (app.js)
      }
      draw(store.get());
    }

    function tileOf(t) {
      const el = unitTile({
        name: t.name, kind: isKind(t.kind) ? t.kind : null, src: t.src, status: t.status, line: t.line, selected: t.selected, state: t.status === 'buy' && !t.canPay ? 'is-short' : '', // a price out of reach is grey (#342)
        onTap: () => { if (held === t.kind) { held = null; return; } go({ unit: t.kind }); },
        onInfo: () => go({ info: t.kind }),
      });
      el.dataset.lo = t.kind;
      const main = el.querySelector('.tile-main');
      main.addEventListener('pointerdown', (e) => {
        stop();
        if (e.button !== 0) return; // a hold starts with the primary button only
        hold.from = [e.clientX, e.clientY]; held = null;
        hold.timer = setTimeout(() => { hold.timer = 0; held = t.kind; go({ info: t.kind }); }, HOLD_MS);
      });
      main.addEventListener('pointermove', (e) => { if (hold.from && Math.hypot(e.clientX - hold.from[0], e.clientY - hold.from[1]) > MOVED) stop(); });
      for (const type of ['pointerup', 'pointercancel', 'pointerleave']) main.addEventListener(type, stop);
      main.addEventListener('contextmenu', (e) => e.preventDefault());
      return el;
    }

    const still = () => !!el.closest('.is-reduced') || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    /** The tile of `kind` as it is drawn now: its place in the rack, else its tile in the lists. */
    const tileAt = (kind) => el.querySelector(`[data-lo="${kind}"]`);
    function land(kind) {
      const f = flying.get(kind);
      if (!f) return;
      flying.delete(kind);
      f.anim.cancel();
      f.ghost.remove();
      const to = tileAt(kind);
      if (to) to.style.opacity = '';
    }
    /** `kind` comes from the rect `from` to where it is now. A spot scrolled out of the lists: to its edge, fading. */
    function move(kind, from) {
      land(kind);
      const to = tileAt(kind);
      if (!to || !from.width || typeof to.animate !== 'function') return;
      const at = el.getBoundingClientRect(), view = lists.getBoundingClientRect(), end = to.getBoundingClientRect();
      if (!end.width) return;
      const inList = lists.contains(to);
      const top = inList ? Math.min(Math.max(end.top, view.top), view.bottom - end.height) : end.top;
      const ghost = to.cloneNode(true);
      ghost.removeAttribute('data-lo');
      ghost.style.width = `${end.width}px`;
      ghost.style.height = `${end.height}px`;
      const spot = (r, y = r.top) => `translate(${r.left - at.left}px, ${y - at.top}px)`;
      const there = spot(end, top);
      fly.append(ghost);
      to.style.opacity = '0'; // still there for a finger
      const anim = ghost.animate([
        { transform: `${spot(from)} scale(${from.width / end.width}, ${from.height / end.height})`, opacity: 1 },
        { transform: `${there} scale(1, 1)`, opacity: top === end.top ? 1 : 0 },
      ], { duration: MOVE_MS, easing: 'cubic-bezier(0.25, 0.7, 0.3, 1)', fill: 'forwards' });
      flying.set(kind, { ghost, anim });
      anim.onfinish = () => land(kind);
    }

    function draw(state) {
      const v = view(state, local, table);
      if (v.empty) return;
      parts.set(v.parts);
      needs.textContent = v.needs;
      needs.hidden = !v.needs; // no line before the first battle (#342)
      first.textContent = v.first;
      first.classList.toggle('is-slow', v.marked);
      const next = JSON.stringify([v.columns.map((c) => [c.range, c.tiles.map((t) => [t.kind, t.status, t.line, t.selected, t.canPay])]), v.places, v.side, v.offline]);
      if (next === key) return;
      key = next;
      stop(); // a tile that is about to be replaced must not open a page afterwards
      // what changes its spot, and what is still on its way: where each is now, before the tiles are replaced
      const next_spots = new Map(v.places.filter((p) => p.kind).map((p) => [p.kind, p.n]));
      const from = new Map();
      if (spots && !still()) {
        for (const kind of new Set([...spots.keys(), ...next_spots.keys(), ...flying.keys()])) {
          if (spots.get(kind) === next_spots.get(kind) && !flying.has(kind)) continue;
          const now = flying.get(kind)?.ghost ?? tileAt(kind);
          if (now) from.set(kind, now.getBoundingClientRect());
        }
      }
      spots = next_spots;
      const top = lists.scrollTop;
      heads.replaceChildren(...v.columns.map((c) => panel({ tone: 'glass', class: 'lo-col' }, h('div', { class: 'lo-head' }, levelBars(c.bars), h('h2', { class: 'lo-level' }, c.name), h('span', { class: 'lo-range' }, c.range && `${c.range} in battle`)))));
      lists.replaceChildren(...v.columns.map((c) => h('div', { class: c.empty ? 'lo-list is-empty' : 'lo-list', 'data-level': c.level }, ...(c.empty ? [h('p', { class: 'lo-empty' }, c.empty)] : c.tiles.map(tileOf)))));
      lists.scrollTop = top;
      rackEl.querySelector('.lo-places')?.remove();
      const slots = h('div', { class: 'lo-places' },
        ...v.places.map((p) => {
          const bay = place({ n: p.n, name: p.kind ? p.name : null, kind: isKind(p.kind) ? p.kind : null, src: p.src, level: p.level, selected: p.selected, state: p.pulse ? 'is-pulse' : p.offer ? 'is-open' : '', onTap: () => go({ place: p.n }) });
          if (p.kind) bay.dataset.lo = p.kind;
          return bay;
        }),
        side);
      rackEl.append(slots);
      sideTitle.textContent = v.side.title;
      sideTitle.className = `lo-side-title is-${v.side.mode}`;
      sideBody.textContent = v.side.body;
      sideButtons.replaceChildren(...v.side.buttons.map((b) => plate({ label: b.label, size: 's', disabled: !!b.disabled, onTap: () => go({ button: b.id }) })));
      sideButtons.dataset.count = String(v.side.buttons.length);
      for (const kind of [...flying.keys()]) land(kind);
      for (const [kind, rect] of from) move(kind, rect);
    }

    /** The columns and the places shrink on a narrow screen (a phone with a notch, S2): never below what a finger needs. */
    function fit() {
      const w = body.clientWidth;
      if (!w) return;
      const tilesIn = (px) => ((px - 20) / 3 - 23) / 3 / 82; // three tiles in a column
      const tiles = tilesIn(w);
      const rack = (w - 16 - 150 - 14 - 6 * 6) / (7 * 82); // seven places and a text of 150 px: a name as long as Scorpion fits its place at 667 px (#380)
      const fits = Math.min(tiles, rack);
      const zoom = fits >= 1 ? 1 : Math.max(44 / 82, Math.min(0.84, fits)); // S2: 84 %, narrower only if even that does not fit; a place is never under 44 px
      el.style.setProperty('--lo-zoom', String(Math.round(zoom * 1000) / 1000));
      const tile = Math.max(44 / 82, Math.min(zoom, tilesIn(board.clientWidth))); // beside the camera island only the list is narrower (#324)
      el.style.setProperty('--lo-tile', String(Math.floor(tile * 1000) / 1000));
      el.classList.toggle('is-tight', zoom < 0.7);
      el.classList.toggle('is-narrow', zoom < 0.9); // notch and 667 px: no extra space between the letters, so no name is cut
    }
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { for (const kind of [...flying.keys()]) land(kind); fit(); }) : null; // another width: what flies lands at once

    // a tap beside the places stops a seventh unit's choice (J04m)
    el.addEventListener('pointerdown', (e) => { if (local.pending && !e.target.closest('.place, .unit-tile, .lo-buttons')) { const r = tap(store.get(), local, { outside: true }, table); if (r?.local) { local = r.local; draw(store.get()); } } });

    return {
      el,
      mount() { resize?.observe(board); fit(); draw(store.get()); },
      refresh(state) { const k = takePlace(); if (k) local = { chosen: null, pending: k }; fit(); draw(state); }, // the unit page asked for a place (J04m)
      back() { if (local.pending || local.chosen) { local = { chosen: null, pending: null }; draw(store.get()); return true; } return false; }, // first let go of what is picked
      unmount() { stop(); resize?.disconnect(); for (const kind of [...flying.keys()]) land(kind); for (const f of off.splice(0)) f(); },
    };
  },
};
