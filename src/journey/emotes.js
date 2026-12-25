// The emotes of this page (#503): one player of the pictures (ui/emotes.js), what the server says, and who shows it. The battle (ui/emote_bar.js) gets it
// through host.js, the end screen and the Tour of Duty through the router's context. Pure but for the pictures: app.js gives it the rest.
//
//   emotes.owned()              the ids this player has
//   emotes.load()               the pictures, before the battle: nothing is read or decoded in it. The sounds come with all others (audio/engine.js)
//   emotes.send(id)             to both; false when it cannot go now. The page plays it when the server says so, not before
//   emotes.ready                whether one may be sent now (EMOTE_EVERY after the last; the server counts too)
//   emotes.onShow(fn)           off(): fn({battle, mine, id}) -> true when it showed it. The last to come is asked first: the end screen before the battle under it
//   emotes.onReady(fn)          off(): fn(ready) when it changes
//   emotes.play(box, id, opts)  the picture with its sound; still with reduced motion
import { EMOTE_EVERY, isEmote } from './data/emotes.js';

const ANSWER_MS = 1500; // no echo after this long: the button works again

export function createEmoteService({ link, store, art, wants = () => true, calm = () => false, setTimeout: later = globalThis.setTimeout.bind(globalThis), clearTimeout: cancel = globalThis.clearTimeout.bind(globalThis) }) {
  const shows = [], readies = new Set();
  let ready = true, timer = null;
  function hold(ms) {
    cancel(timer);
    timer = later(() => { ready = true; for (const fn of readies) fn(true); }, ms);
    if (!ready) return;
    ready = false;
    for (const fn of readies) fn(false);
  }
  const owned = () => (store.get().player?.emotes ?? []).filter(isEmote);
  link.on('emote', (m) => {
    if (!isEmote(m.id)) return;
    if (m.mine) hold(EMOTE_EVERY * 1000);
    else if (!wants()) return; // "Opponent's emotes" off: no picture and no sound
    for (const fn of shows.toReversed()) if (fn(m)) return;
  });
  const on = (list, fn) => { list.push(fn); return () => { const i = list.indexOf(fn); if (i >= 0) list.splice(i, 1); }; };
  return {
    owned,
    load: () => art.load(),
    get ready() { return ready; },
    send(id) {
      if (!ready || !owned().includes(id) || !link.emote?.(id)) return false;
      hold(ANSWER_MS);
      return true;
    },
    onShow: (fn) => on(shows, fn),
    onReady(fn) { readies.add(fn); return () => readies.delete(fn); },
    play: (box, id, opts = {}) => art.play(box, id, { still: calm(), ...opts }),
  };
}
