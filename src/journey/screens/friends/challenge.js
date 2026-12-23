// J11c, the question of a friend's challenge (#399): Play now answers true, Not now false, a tap beside it or back nothing (the challenge stays
// in the list and on the people button). src/journey/friends.js opens it and takes the answer. params: {friend, still?: {now, wall}}

import { h, plate, dialog } from '../../ui/index.js';
import { question } from './model.js';

export default {
  route: 'challenge', kind: 'dialog', css: new URL('./friends.css', import.meta.url).href,
  create({ params, store, close }) {
    const line = h('span', {});
    const face = h('img', { class: 'fr-face', alt: '' }), name = h('span', { class: 'fr-name' });
    const el = dialog({ title: ' ', body: h('div', { class: 'ch-who' }, face, h('div', {}, name, line)), onClose: () => close(), actions: [
      plate({ label: 'Play now', tone: 'yellow', onTap: () => close(true) }), plate({ label: 'Not now', onTap: () => close(false) }),
    ] });
    el.classList.add('challenge');
    function draw(state) {
      const f = state.friends?.find((x) => x.id === params.friend.id && x.challenge?.state === 'ask') ?? params.friend; // 'ready to play now' ends after 2 minutes
      const q = question(f, params.still ?? { now: performance.now(), wall: Date.now() });
      el.querySelector('.dialog-title').textContent = q.title;
      if (face.getAttribute('src') !== q.portrait) face.src = q.portrait;
      name.textContent = q.name;
      line.textContent = q.line;
      line.className = `ch-line${q.ready ? ' is-ready' : ''}`;
    }
    draw(store.get());
    return { el, refresh: draw };
  },
};
