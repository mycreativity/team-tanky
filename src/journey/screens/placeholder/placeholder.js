// A stand-in for a screen of another part (#274): Loadout (#276), Change look (#275), the profile (#278). It only says so and goes back,
// so every button of the hangar already opens something. The part that makes the real one changes one line of screens/index.js.

import { h, iconButton, panel } from '../../ui/index.js';

const TITLES = { loadout: 'Loadout', look: 'Change look', profile: 'Profile', unit: 'Unit' };

export function placeholderScreen(route) {
  return {
    route, kind: 'screen', css: new URL('./placeholder.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
    create({ router }) {
      const el = h('section', { class: 'placeholder', 'aria-label': TITLES[route] ?? route },
        h('div', { class: 'j-safe' },
          h('div', { class: 'placeholder-back' }, iconButton({ name: 'prev', label: 'Back', onTap: () => router.back() })),
          panel({ tone: 'glass', class: 'placeholder-box' }, h('h2', { class: 'dialog-title' }, TITLES[route] ?? route), h('p', { class: 'dialog-text' }, 'This screen is not ready yet.'))));
      return { el };
    },
  };
}
