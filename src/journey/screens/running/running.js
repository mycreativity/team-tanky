// J03f, your battle is still running (#279): over the dimmed hangar after the app opens again, or the connection comes back, while a battle
// runs without this page. Back to battle answers 'back', Give up 'giveup' (trip.js asks GIVE_UP first: params.mode 'giveup' answers true or
// false). A dialog of the router: back closes it, and it stays closed until the next welcome or a tap on Into battle.
// params: {battle: Running (+ at: the page's clock when elapsed was known), still?: true}

import { plate, dialog } from '../../ui/index.js';
import { runningText, RUNNING, GIVE_UP } from './model.js';

export default {
  route: 'running', kind: 'dialog', css: new URL('./running.css', import.meta.url).href,
  create({ params = {}, close }) {
    if (params.mode === 'giveup') {
      const el = dialog({ title: GIVE_UP.title, text: GIVE_UP.text, onClose: () => close(false), actions: [
        plate({ label: GIVE_UP.keep, tone: 'yellow', onTap: () => close(false) }),
        plate({ label: GIVE_UP.confirm, onTap: () => close(true) }),
      ] });
      el.classList.add('running');
      return { el };
    }
    const b = params.battle;
    const at = Number.isFinite(b?.at) ? b.at : performance.now();
    const el = dialog({ title: RUNNING.title, text: ' ', actions: [
      plate({ label: RUNNING.back, tone: 'yellow', onTap: () => close('back') }),
      plate({ label: RUNNING.giveUp, onTap: () => close('giveup') }),
    ] });
    el.classList.add('running');
    const text = el.querySelector('.dialog-text');
    let timer = 0;
    const draw = () => { text.textContent = runningText(b, params.still ? 0 : (performance.now() - at) / 1000); };
    return {
      el,
      mount() { draw(); if (!params.still) timer = setInterval(draw, 1000); },
      unmount() { clearInterval(timer); },
    };
  },
};
