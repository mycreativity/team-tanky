// The hangar, the home screen (J03a, b, d, g; #274): the rank's figure, the parts and the player top right, Change look, Loadout and
// Into battle, and the menu. The 3D behind it is the stage's (stage/, #272): this file tells it what to show through its interface
// only and never waits for it, so every button works from the first frame and the drive-in never holds anything up.
// The DOM is made once and then updated where something changed, so a focus or a drag in a sheet over it is never lost.

import { h, plate, iconButton, loadoutBay, playerBlock, battleBay, badge, glyph } from '../../ui/index.js';
import { dismiss, messageOf } from '../../switches.js';
import { view, tap, tapUnit, isTap, stageOf, arrival, SAY, TURNTABLE_KEY } from './model.js';

const kept = () => { try { return localStorage; } catch { return null; } };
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
    let gone = null; // the message that was taken away, also without storage

    function go(what) {
      const state = store.get();
      const to = tap(state, what);
      if (!to) return;
      if (to.say) { toast(SAY[to.say]); if (!to.open) return; }
      stage?.skip();
      if (to.battle) { battle?.(); return; }
      router.open(to.open).then((ok) => { if (ok && to.seen) actions.seen(to.seen); }); // NEW goes when the screen is open; an error brings it back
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
      const control = e.target?.closest?.('button, a, input, [role="button"], .j-short, .player-block'); // the pill and the gaps of the plates take no tap (#342)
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

    /** J03j (#480): the owner's message, until its time is over or the cross. */
    function tell(state) {
      const of = messageOf(state, kept()), m = of?.id === gone ? null : of, key = m ? `${m.id}|${m.text}` : '';
      if (key === parts.told) return;
      parts.told = key;
      parts.message.hidden = !m;
      parts.message.replaceChildren(...(m ? [h('p', {}, m.text), h('button', { type: 'button', 'aria-label': 'Take this message away', onclick: () => { gone = m.id; dismiss(m, kept()); tell(store.get()); } }, h('span', { 'aria-hidden': 'true' }, '\u00d7'))] : []));
    }

    function make(v, state) {
      mode = 'player';
      parts.figure = h('img', { class: 'hangar-figure', alt: '' });
      parts.figureTap = h('button', { type: 'button', class: 'hangar-figure-tap', 'aria-label': 'Profile', onclick: () => go('profile') }); // a real button: the stage's turnable() leaves it alone, a drag over it still turns the unit (#342)
      parts.pill = h('p', { class: 'j-short', role: 'status', hidden: true });
      parts.look = plate({ label: 'Change look', size: 's', seamless: true, icon: glyph('brush', 20), onTap: () => go('look') });
      const loadout = loadoutBay({ onTap: () => go('loadout') });
      parts.loadout = loadout.querySelector('.plate');
      parts.bay = battleBay({ onTap: () => go('battle') });
      parts.battle = parts.bay.querySelector('.plate');
      parts.closed = h('div', { class: 'bay-closed j-cut', role: 'status', hidden: true });
      parts.bay.append(parts.closed);
      parts.message = h('div', { class: 'hangar-message j-cut', role: 'status', hidden: true });
      parts.told = '';
      parts.friends = iconButton({ name: 'people', label: 'Friends', onTap: () => go('friends') }); // #399
      parts.player = h('div', { class: 'hangar-player' });
      el.replaceChildren(parts.figure, h('div', { class: 'j-safe' },
        parts.figureTap, // inside j-safe and first, so every plate is over it and the check finds nothing over it (#342)
        h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => go('menu') })),
        h('div', { class: 'hangar-friends' }, parts.friends),
        parts.player,
        parts.message,
        h('div', { class: 'hangar-look' }, parts.look),
        h('div', { class: 'hangar-loadout' }, loadout),
        h('div', { class: 'hangar-battle' }, parts.bay)));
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
      },
      unmount() { for (const off of offs.splice(0)) off(); },
      refresh(state) {
        if (stale && !el.hidden) { stale = false; stageNow(); }
        const v = view(state);
        if (v.empty) { if (mode !== v.empty) none(v); return; }
        if (mode !== 'player') make(v, state);
        if (parts.figure.getAttribute('src') !== v.figure) parts.figure.src = v.figure;
        const key = `${v.name}|${v.rank}|${v.rp}|${v.bar}|${v.toNextLine}`;
        if (key !== who) { // the name, the rank or the points: the block is made again (rare); the parts alone are set in place
          who = key;
          parts.block = playerBlock({ ...state.player, bar: v.bar, toNext: v.toNextLine }, { onTap: () => go('profile'), onParts: () => go('parts') });
          parts.player.replaceChildren(parts.block, parts.pill);
        } else parts.block.setParts(v.parts);
        grey(parts.block.parts, v.loadout.disabled); // the parts plate is the Loadout button's twin (#342)
        parts.pill.hidden = !v.short;
        parts.pill.textContent = v.short ?? '';
        if (parts.asking !== v.asking) {
          parts.asking = v.asking;
          parts.friends.querySelector('.hangar-asking')?.remove();
          if (v.asking) parts.friends.append(h('span', { class: 'hangar-asking' }, String(Math.min(99, v.asking))));
          parts.friends.setAttribute('aria-label', v.asking ? `Friends, ${v.asking} waiting for your answer` : 'Friends');
        }
        tell(state);
        el.classList.toggle('has-pill', !!v.short);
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
