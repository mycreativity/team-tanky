// The hangar, the home screen (J03a, b, d, g; #274): the rank's figure, the parts and the player top right, Change look, Loadout and
// Into battle, and the menu. The 3D behind it is the stage's (stage/, #272): this file tells it what to show through its interface
// only and never waits for it, so every button works from the first frame and the drive-in never holds anything up.
// The DOM is made once and then updated where something changed, so a focus or a drag in a sheet over it is never lost.

import { h, plate, iconButton, loadoutBay, playerBlock, battleBay, badge, glyph, rankFigure } from '../../ui/index.js';
import { view, figureView, tap, tapUnit, isTap, stageOf, arrival, SAY, TURNTABLE_KEY } from './model.js';

const FIRE_MS = 30000; // how often the fire looks at the clock: it dies down over hours
const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** A grey button that can still be tapped: the tap says why. */
const grey = (el, off) => { el.classList.toggle('is-off', !!off); if (off) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled'); };
const flag = (el, on) => { const old = el.querySelector(':scope > .j-badge'); if (on && !old) el.append(badge()); else if (!on) old?.remove(); };

export default {
  route: 'hangar', kind: 'screen', css: new URL('./hangar.css', import.meta.url).href, stage: { frame: 'hub', quiet: false },
  create({ router, store, actions, stage, battle, retry, toast = () => {} }) {
    const el = h('section', { class: 'hangar', 'aria-label': 'Hangar' });
    const offs = [];
    let shown = null; // the stage's {kind, parked, look} as last told
    let mode = null; // 'player' | the reason there is none
    let parts = {}; // the elements of the player's hangar, once made
    let who = ''; // what the profile plate shows
    let clock = 0;

    function go(what) {
      const state = store.get();
      const to = tap(state, what);
      if (!to) return;
      if (to.say) { toast(SAY[to.say]); if (!to.open) return; }
      stage?.skip();
      if (to.battle) { battle?.(); return; }
      router.open(to.open, to.params).then((ok) => { if (ok && to.seen) actions.seen(to.seen); }); // NEW goes when the screen is open; an error brings it back
    }

    /** The player's loadout and look onto the stage. The unit on the turntable changes only when it has to. */
    let stale = false; // the player changed while another screen was on top: the stage is told when the hangar shows again
    function stageNow() {
      const { player } = store.get();
      if (!player || !stage) return;
      if (el.hidden) { stale = true; return; } // the unit page (#277) has the turntable now; it puts the hangar's unit back when it goes
      const next = stageOf(player, last());
      const key = JSON.stringify(next);
      if (key === JSON.stringify(shown)) return;
      const was = shown;
      shown = next;
      stage.setLook(next.look);
      stage.setParked(next.parked);
      stage.setFlag(true);
      if (!was || was.kind !== next.kind) stage.show(next.kind, { by: was ? 'stand' : arrival.first(calm()) }); // not awaited: nothing waits for the drive-in
    }

    // a tap on the hangar ends the drive-in at once; a tap (#343: under 8 px, 300 ms) on a unit opens its page or swaps it onto the lift; on the roller door it opens or shuts it (#407)
    let press = null;
    el.addEventListener('pointerdown', (e) => {
      const control = e.target?.closest?.('button, a, input, [role="button"], .player-block'); // the gaps of the plates take no tap (#342)
      press = control && control !== el ? null : { id: e.pointerId, x: e.clientX, y: e.clientY, t: e.timeStamp, drive: !!stage?.busy };
      stage?.skip();
    });
    el.addEventListener('pointerup', (e) => {
      const p = press;
      press = null;
      if (!p || p.id !== e.pointerId || p.drive || !isTap(p, { x: e.clientX, y: e.clientY, t: e.timeStamp })) return;
      const to = tapUnit(store.get(), stage?.unitAt?.(e.clientX, e.clientY));
      if (to?.open) router.open(to.open, to.params);
      else if (to?.door) stage.door?.();
      else if (to?.turntable) { try { localStorage.setItem(TURNTABLE_KEY, to.turntable); } catch { /* no storage: it stays */ } stageNow(); }
    });
    el.addEventListener('pointercancel', () => { press = null; });

    function none(v) {
      mode = v.empty;
      parts = {};
      who = '';
      el.replaceChildren(h('div', { class: 'j-safe' },
        h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => go('menu') })),
        h('div', { class: 'hangar-none' },
          h('p', {}, v.empty === 'offline' ? 'The game needs a connection to start.' : v.empty === 'maintenance' ? '' : 'Opening the hangar…'),
          v.empty === 'offline' ? plate({ label: 'Try again', onTap: () => retry?.() }) : '')));
    }

    function make(v, state) {
      mode = 'player';
      parts.figure = h('img', { class: 'hangar-figure', alt: '' });
      parts.grown = rankFigure('hangar-rf'); // a rank that grows (#484): in place of the other, which is for a rank with one look
      parts.figureTap = h('button', { type: 'button', class: 'hangar-figure-tap', 'aria-label': 'Profile', onclick: () => go('profile') }); // a real button: the stage's turnable() leaves it alone, a drag over it still turns the unit (#342)
      parts.look = plate({ label: 'Change look', size: 's', seamless: true, icon: glyph('brush', 20), onTap: () => go('look') });
      const loadout = loadoutBay({ onTap: () => go('loadout') });
      parts.loadout = loadout.querySelector('.plate');
      parts.bay = battleBay({ onTap: () => go('battle') });
      parts.battle = parts.bay.querySelector('.plate');
      parts.closed = h('div', { class: 'bay-closed', role: 'status', hidden: true });
      parts.bay.append(parts.closed);
      parts.friends = iconButton({ name: 'people', label: 'Friends', onTap: () => go('friends') }); // #399
      parts.player = h('div', { class: 'hangar-player' });
      el.replaceChildren(h('div', { class: 'hangar-figure-box' }, parts.figure), h('div', { class: 'j-safe' },
        parts.figureTap, // inside j-safe and first, so every plate is over it and the check finds nothing over it (#342)
        h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => go('menu') })),
        h('div', { class: 'hangar-friends' }, parts.friends),
        parts.player,
        h('div', { class: 'hangar-look' }, parts.look),
        h('div', { class: 'hangar-loadout' }, loadout),
        h('div', { class: 'hangar-battle' }, parts.bay)));
      el.prepend(parts.grown); // under every button
      parts.asking = 0;
      parts.block = null;
      who = '';
    }

    return {
      el,
      mount() {
        stageNow();
        offs.push(store.on((s) => JSON.stringify(stageOf(s.player, last())), stageNow));
        const offTurn = stage?.turnable?.(el); // drag the hangar to look round it (J03a); the buttons over it stay buttons (#272)
        if (typeof offTurn === 'function') offs.push(offTurn);
        clock = setInterval(() => { const f = !el.hidden && mode === 'player' ? figureView(store.get()) : null; if (f && !f.over) parts.grown.show(f.is); }, FIRE_MS);
      },
      unmount() { clearInterval(clock); for (const off of offs.splice(0)) off(); },
      refresh(state) {
        if (stale && !el.hidden) { stale = false; stageNow(); }
        const v = view(state);
        if (v.empty) { if (mode !== v.empty) none(v); return; }
        if (mode !== 'player') make(v, state);
        const f = v.figure;
        parts.figure.hidden = !!f;
        parts.grown.show(f && !f.over ? f.is : null);
        parts.grown.dataset.place = f?.place ?? '';
        if (!f && parts.figure.getAttribute('src') !== v.plain) parts.figure.src = v.plain;
        const face = { rank: v.rank, look: f?.is.rank === v.rank ? f.is.look - (f.is.moment === 'blast' ? 1 : 0) : 1 }; // the head on the plate goes with the figure; after a promotion it is the new rank's from the first moment, and a new look's comes when he stands there
        const key = `${v.name}|${v.rank}|${v.rp}|${v.bar}|${v.toNextLine}|${face.rank}|${face.look}`;
        if (key !== who) { // the name, the rank or the points: the block is made again (rare); the parts alone are set in place
          who = key;
          parts.block = playerBlock({ ...state.player, face, bar: v.bar, toNext: v.toNextLine }, { onTap: () => go('road'), onParts: () => go('parts') });
          parts.player.replaceChildren(parts.block);
        } else parts.block.setParts(v.parts);
        grey(parts.block.parts, v.look.disabled); // it opens the look, on its camos (#487)
        if (parts.asking !== v.asking) {
          parts.asking = v.asking;
          parts.friends.querySelector('.hangar-asking')?.remove();
          if (v.asking) parts.friends.append(h('span', { class: 'hangar-asking' }, String(Math.min(99, v.asking))));
          parts.friends.setAttribute('aria-label', v.asking ? `Friends, ${v.asking} waiting for your answer` : 'Friends');
        }
        const shut = v.closed ? `${v.closed.head}|${v.closed.line}` : '';
        if ((parts.shut ?? '') !== shut) {
          parts.shut = shut;
          parts.bay.classList.toggle('is-closed', !!shut);
          parts.battle.disabled = parts.battle.inert = !!shut; // under the plate that says why
          parts.closed.hidden = !shut;
          parts.closed.replaceChildren(...(shut ? [h('b', {}, v.closed.head), v.closed.line && h('span', {}, v.closed.line)].filter(Boolean) : []));
        }
        flag(parts.look, v.newLook);
        flag(parts.loadout, v.newLoadout);
        grey(parts.look, v.look.disabled);
        grey(parts.loadout, v.loadout.disabled);
        grey(parts.battle, v.battle.disabled);
        parts.battle.classList.toggle('is-busy', v.battle.busy);
        parts.battle.setAttribute('aria-busy', String(v.battle.busy));
      },
    };
  },
};
