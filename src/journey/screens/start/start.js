// J01: Start (#273). Only for a device without a player (the first time; after signing out, #282). [Start the game] makes a player at once, with a
// call sign of the server, and goes on to J02a. [Sign in] is hidden until #282 makes J01b.

import { h, plate, glyph } from '../../ui/index.js';
import { after } from './model.js';

const SIGN_IN = false; // #282 turns this on, with J01b

export default {
  route: 'start', kind: 'screen', css: new URL('./start.css', import.meta.url).href, stage: { frame: 'dim', quiet: true },
  create({ router, store, actions, toast }) {
    const go = plate({ label: 'Start the game', tone: 'yellow', icon: glyph('play', 24), onTap: start });
    const el = h('section', { class: 'start', 'aria-label': 'Start' },
      h('img', { class: 'start-art', src: 'assets/ui/keyart/forged.jpg', alt: '' }),
      h('div', { class: 'start-shade' }),
      h('div', { class: 'j-safe' },
        h('img', { class: 'start-mark', src: 'assets/ui/mark.svg', alt: '', width: 58, height: 58 }),
        h('h1', { class: 'start-title' }, 'Team ', h('span', {}, 'Tanky')),
        h('p', { class: 'start-line' }, 'Steel, smoke and one valley.'),
        h('p', { class: 'start-hint' }, SIGN_IN ? 'Play right away or sign in to load your progress' : 'Play right away'),
        h('div', { class: 'start-go' }, go),
        SIGN_IN && h('div', { class: 'start-sign' }, plate({ label: 'Sign in', tone: 'steel', onTap: () => router.open('signin') }))));

    async function start() {
      const answer = await actions.createPlayer();
      if (answer.error === 'busy') return;
      const { player } = store.get();
      if (player) { router.replace(after(player)); return; } // also 'exists': the player came with the answer
      toast(answer.error === 'rate' ? 'Too many tries. Wait a minute.' : answer.error === 'offline' ? 'No connection. Nothing changed.' : 'That did not work. Try again.');
    }

    return { el, refresh(state) { go.disabled = state.conn !== 'online' || state.busy === 'player'; go.classList.toggle('is-busy', state.busy === 'player'); } };
  },
};
