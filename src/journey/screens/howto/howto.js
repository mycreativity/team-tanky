// How to play (today's card, src/ui/how_to_play.js) as a router entry (#274): the phone's back button, Escape, the card's [x] and a tap
// beside the cards all end in the same place, the router. The card is made once for the page; its own close is taken over for the time
// it is open, so closing it from inside closes the entry too, and an entry that closes first does not close it twice.

import { createHowToPlay } from '../../../ui/how_to_play.js';

let card = null, ask = null; // ask: the open entry's close(), null when none

export default {
  route: 'howto', kind: 'dialog',
  create({ close }) {
    if (!card) {
      card = createHowToPlay();
      const closeCard = card.close;
      card.close = () => { closeCard(); const was = ask; ask = null; was?.(); }; // [x], a tap beside, Escape
      card.hide = closeCard;
    }
    ask = () => close();
    return {
      el: card.element,
      mount() { card.open(); },
      unmount() { ask = null; card.hide(); },
    };
  },
};
