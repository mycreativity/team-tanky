// The hangar, the home screen (J03a, b, d, g; #274): the rank's figure, the parts and the player top right, Change look, Loadout and
// Into battle, and the menu. The 3D behind it is the stage's (stage/, #272): this file tells it what to show through its interface
// only and never waits for it, so every button works from the first frame and the drive-in never holds anything up.

import { h, plate, iconButton, loadoutPlate, playerBlock, battleBay, badge, glyph } from '../../ui/index.js';
import { view, tap, stageOf, TURNTABLE_KEY } from './model.js';

let arrived = false; // the drive-in is for the first time on the page; coming back from a menu the unit stands

const last = () => { try { return localStorage.getItem(TURNTABLE_KEY); } catch { return null; } };
const calm = () => document.getElementById('journey')?.classList.contains('is-reduced') || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default {
  route: 'hangar', kind: 'screen', css: new URL('./hangar.css', import.meta.url).href, stage: { frame: 'hub', quiet: false },
  create({ router, store, actions, stage, battle, retry }) {
    const el = h('section', { class: 'hangar', 'aria-label': 'Hangar' });
    const offs = [];
    let shown = null; // the stage's {kind, parked, look} as last told

    function go(what) {
      const to = tap(store.get(), what);
      if (!to) return;
      stage?.skip();
      if (to.battle) { battle?.(); return; }
      router.open(to.open);
      if (to.seen) actions.seen(to.seen);
    }

    /** The player's loadout and look onto the stage. The unit on the turntable changes only when it has to. */
    function stageNow() {
      const { player } = store.get();
      if (!player || !stage) return;
      const next = stageOf(player, last());
      const key = JSON.stringify(next);
      if (key === JSON.stringify(shown)) return;
      const first = !shown || shown.kind !== next.kind;
      shown = next;
      stage.setLook(next.look);
      stage.setParked(next.parked);
      stage.setFlag(true);
      if (first) {
        const by = arrived || calm() ? 'stand' : 'drive';
        arrived = true;
        stage.show(next.kind, { by }); // not awaited: nothing waits for the drive-in
      }
    }

    el.addEventListener('pointerdown', () => stage?.skip()); // a tap on the hangar ends the drive-in at once

    return {
      el,
      mount() {
        stageNow();
        offs.push(store.on((s) => JSON.stringify(stageOf(s.player, last())), stageNow));
      },
      unmount() { for (const off of offs.splice(0)) off(); },
      refresh(state) {
        const v = view(state);
        if (v.empty) { // the first visit, before the server has answered; without a connection this is the first screen (#273 makes J00c)
          el.replaceChildren(h('div', { class: 'j-safe' },
            h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => go('menu') })),
            h('div', { class: 'hangar-none' },
              h('p', {}, v.empty === 'offline' ? 'The game needs a connection to start.' : v.empty === 'maintenance' ? '' : 'Opening the hangar…'),
              v.empty === 'offline' ? plate({ label: 'Try again', onTap: () => retry?.() }) : '')));
          return;
        }
        const look = plate({ label: 'Change look', icon: glyph('brush', 20), onTap: () => go('look') });
        if (v.newLook) look.append(badge());
        el.replaceChildren(
          h('img', { class: 'hangar-figure', src: v.figure, alt: '' }),
          h('div', { class: 'j-safe' },
            h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => go('menu') })),
            h('div', { class: 'hangar-player' }, playerBlock(state.player, { onTap: () => go('profile') })),
            h('div', { class: 'hangar-look' }, look),
            h('div', { class: 'hangar-loadout' }, loadoutPlate({ badge: v.newLoadout, onTap: () => go('loadout') })),
            h('div', { class: 'hangar-battle' }, battleBay({ disabled: v.battle.disabled, busy: v.battle.busy, onTap: () => go('battle') }))));
      },
    };
  },
};
