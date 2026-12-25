// The emotes in a battle (#503; J08av to J08ax): a tap on your own portrait in the top bar opens the ones you have, two by two under it; an emote plays under the
// portrait of who sent it. No new button on the map: only a small mark on the portrait. Made once, when the journey lends the battle its emotes (host.js).
//
//   - a layer of its own (#emote-layer) that takes no taps but on the tiles, so the bar's box, a keep-out for the signs at the edge, stays what it is;
//   - outside the lines under the clock: yours ends at your portrait's right edge, theirs begins at the left edge of their portrait. While the banner of the
//     last minutes stands it plays under that; over the opening banner it is 64 px, not 84 (emotes.css);
//   - the choice goes after a pick, a tap beside it or OPEN_MS; that tap does nothing else on the map;
//   - the places are read when one opens or plays, never per frame.
import { EMOTES } from '../journey/data/emotes.js';
import { createChoice } from './emote_choice.js';

export const OPEN_MS = 4000;

export function createEmoteBar({ hud, emotes, doc = document }) {
  const you = hud.querySelector('.player-you'), faces = { you: hud.querySelector('.player-you .player-face'), enemy: hud.querySelector('.player-enemy .player-face') };
  const make = (tag, cls, into) => { const el = doc.createElement(tag); el.className = cls; into?.append(el); return el; };
  const layer = make('div', '', doc.body);
  layer.id = 'emote-layer';
  const boxes = { you: make('div', 'emote-box is-you', layer), enemy: make('div', 'emote-box is-enemy', layer) };
  const mark = make('span', 'emote-mark', you);
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = '<svg viewBox="0 0 13 12" width="13" height="12"><path d="M3 .75H10A2.25 2.25 0 0 1 12.25 3V6A2.25 2.25 0 0 1 10 8.25H7L4.6 10.9V8.25H3A2.25 2.25 0 0 1 .75 6V3A2.25 2.25 0 0 1 3 .75Z"/><g><circle cx="3.9" cy="4.5" r=".8"/><circle cx="6.5" cy="4.5" r=".8"/><circle cx="9.1" cy="4.5" r=".8"/></g></svg>';
  const open = make('button', 'emote-open', hud);
  open.type = 'button';
  open.setAttribute('aria-label', 'Emotes');
  open.setAttribute('aria-expanded', 'false');
  let choice = null, timer = null, spent = false; // spent: the touch that is down has closed the choice

  /** Where the portraits stand, for the layer's css. */
  function place() {
    const a = faces.you.getBoundingClientRect(), b = faces.enemy.getBoundingClientRect();
    layer.style.setProperty('--you-r', `${Math.round(a.right)}px`);
    layer.style.setProperty('--enemy-l', `${Math.round(b.left)}px`);
  }
  function close() {
    clearTimeout(timer); timer = null;
    if (!choice) return;
    choice.el.remove();
    choice = null;
    open.setAttribute('aria-expanded', 'false');
  }
  doc.addEventListener('pointerdown', (e) => {
    spent = !!choice && !choice.el.contains(e.target) && e.target !== open;
    if (spent) close();
  }, true);
  function show() {
    const ids = emotes.owned();
    if (!ids.length || !emotes.ready) return;
    place();
    choice = createChoice({ ids, owned: ids, doc, onPick(id) { emotes.send(id); close(); } });
    choice.el.dataset.n = ids.length;
    layer.append(choice.el);
    open.setAttribute('aria-expanded', 'true');
    timer = setTimeout(close, OPEN_MS);
  }
  open.addEventListener('click', () => { if (choice) close(); else show(); });
  const ready = (on) => { hud.toggleAttribute('data-emote-wait', !on); open.setAttribute('aria-disabled', String(!on)); if (!on) close(); };
  emotes.onReady(ready);
  emotes.onShow(({ mine, id }) => {
    if (hud.hidden) return false;
    place();
    const box = boxes[mine ? 'you' : 'enemy'];
    box.classList.toggle('is-small', !!doc.querySelector('#match-moments .match-banner.on'));
    return !!emotes.play(box, id);
  });
  // the pictures of the tiles, before the first tap
  for (const { id } of EMOTES) if (emotes.owned().includes(id)) new Image().src = `assets/ui/emotes/${id}.webp`;
  /** Asked for a tap on the map: true when it was the one that closed the choice, and then it orders nothing. A drag or a pinch gives no tap. */
  const swallows = () => { const was = spent; spent = false; return was; };
  return { close, swallows, element: layer };
}
