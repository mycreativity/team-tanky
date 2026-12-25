// The tiles with which a player picks an emote (#503): two by two in a battle (emote_bar.js, J08av), in a row beside the end card (J09h). Style: emotes.css.
import { EMOTES } from '../journey/data/emotes.js';

export const stillOf = (id) => `assets/ui/emotes/${id}.webp`;
const LOCK = '<svg viewBox="0 0 10 12" width="9" height="11" fill="currentColor"><path fill-rule="evenodd" d="M2 5V3.5A3 3 0 0 1 8 3.5V5H9.2V12H0.8V5ZM3.4 5H6.6V3.5A1.6 1.6 0 0 0 3.4 3.5Z"/></svg>';

/** Tiles for `ids`; those not in `owned` have a lock (their tap: `onLocked`). {el, set(ready)}: with `ready` false they do nothing and are dim. */
export function createChoice({ ids, owned, onPick, onLocked = null, doc = document }) {
  const el = doc.createElement('div');
  el.className = 'emote-choice';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Emotes');
  for (const { id, name } of EMOTES) {
    if (!ids.includes(id)) continue;
    const has = owned.includes(id), b = doc.createElement('button'), img = doc.createElement('img');
    b.type = 'button';
    b.className = `emote-tile${has ? '' : ' is-locked'}`;
    b.dataset.emote = id;
    b.dataset.ownCue = ''; // an emote has a sound of its own
    b.setAttribute('aria-label', has ? name : `${name}, locked`);
    img.alt = ''; img.draggable = false; img.decoding = 'async'; img.src = stillOf(id);
    b.append(img);
    if (!has) { const lock = doc.createElement('span'); lock.className = 'emote-lock'; lock.innerHTML = LOCK; b.append(lock); }
    b.addEventListener('click', () => { if (!has) onLocked?.(id); else if (el.dataset.wait === undefined) onPick(id); });
    el.append(b);
  }
  return { el, set(ready) { if (ready) delete el.dataset.wait; else el.dataset.wait = ''; } };
}
