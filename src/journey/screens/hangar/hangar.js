// The hangar's buttons over the stage (#267). Provisional: enough to see the components together and to reach a battle; #274 makes J03.

import { h, plate, iconButton, loadoutPlate, playerBlock, battleBay, badge, glyph } from '../../ui/index.js';
import { rankInfo } from '../../data/ranks.js';

export default {
  route: 'hangar', kind: 'screen', css: new URL('./hangar.css', import.meta.url).href, stage: { frame: 'hub', quiet: false },
  create({ router, battle, retry, stage }) {
    const el = h('section', { class: 'hangar', 'aria-label': 'Hangar' });
    let offTurn = null;
    return {
      el,
      mount() { offTurn = stage?.turnable?.(el) ?? null; }, // drag the hangar to turn the unit (J03a)
      unmount() { offTurn?.(); offTurn = null; },
      refresh({ player, conn, busy }) {
        if (!player) { // the first visit, before the server has answered; without a connection this is the first screen (#273 makes J00c)
          el.replaceChildren(h('div', { class: 'j-safe' }, h('div', { class: 'hangar-none' },
            h('p', {}, conn === 'offline' ? 'The game needs a connection to start.' : conn === 'maintenance' ? '' : 'Opening the hangar…'),
            conn === 'offline' ? plate({ label: 'Try again', onTap: () => retry?.() }) : '')));
          return;
        }
        const offline = conn !== 'online';
        const look = plate({ label: 'Change look', icon: glyph('brush', 20), onTap: () => router.open('look') });
        if (player.news.look) look.append(badge());
        el.replaceChildren(
          h('img', { class: 'hangar-figure', src: rankInfo(player.rank).figure, alt: '' }),
          h('div', { class: 'j-safe' },
            h('div', { class: 'hangar-menu' }, iconButton({ name: 'menu', label: 'Settings', onTap: () => router.open('settings') })),
            h('div', { class: 'hangar-player' }, playerBlock(player, { onTap: () => router.open('profile') })),
            h('div', { class: 'hangar-look' }, look),
            h('div', { class: 'hangar-loadout' }, loadoutPlate({ badge: player.news.loadout, onTap: () => router.open('loadout') })),
            h('div', { class: 'hangar-battle' }, battleBay({ disabled: offline, busy: busy === 'search', onTap: () => battle?.() }))));
      },
    };
  },
};
