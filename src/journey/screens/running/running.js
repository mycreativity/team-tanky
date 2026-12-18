// J03f, your battle is still running (#279): over the dimmed hangar after the app opens again, or the connection comes back, while a battle
// runs without this page. Back to battle answers 'back', Give up 'giveup' (trip.js asks GIVE_UP first: params.mode 'giveup' answers true or
// false). Back (#283) leaves J03f where it is: the battle runs on and the card asks until the player answers (keepsBack); on the question
// of Give up back is Keep fighting (the router closes it with null, which trip.js reads as no).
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
      keepsBack: true,
      back: () => true, // the card stays: Back to battle or Give up
      mount() { draw(); if (!params.still) timer = setInterval(draw, 1000); },
      unmount() { clearInterval(timer); },
    };
  },
};
