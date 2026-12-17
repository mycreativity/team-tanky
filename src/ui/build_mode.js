// The build sheet and the placement controls (story 09; style.css #build-*). Plain DOM, driven by
// plain data each frame (online_game.js), as the buy panel:
//   - The sheet (story 15): the buildings of the HQ menu (buy_panel.js #build-menu, after its unit tiles in the bottom right dock,
//     issue #106), shown while that menu is open, one 52 px tile per kind, cheap to expensive: its picture on light steel, its
//     price on the dark foot (or the reason in its place), the name in its aria-label, and a state (cardStateInto): 'ready',
//     'short' (dimmed, still tappable: the caller gives the refused cue), 'full' (greyed, "Max N") or 'locked' ("Needs
//     HQ"). A tap on a card picks the kind (onPick), which starts placement and closes the menu.
//   - Placement: the line "Tap the ground to place the <name>" above the buttons, and [✓] [✗] beside the ghost
//     (setConfirmAt, CSS px; null hides them): onConfirm, onCancel.

import { BUILDINGS, STRUCTURE_MODEL, buyPicture } from '../render/model_files.js';
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURES, capOf } from '../sim/structures.js';

/** A building kind's card picture (rendered with its model by stories 06 and 05; hidden until it exists). */
export const BUILD_IMAGE = (kind) => buyPicture(BUILDINGS, STRUCTURE_MODEL[kind]);
import { structureName } from './names.js';
import { describe } from './help.js';
import { icon } from './icons.js';


const priceOf = (kind) => RULES.structure?.[kind]?.cost ?? Infinity;

/**
 * A card's look into `out`: `state` 'ready' | 'short' | 'full' | 'locked' and `note` ('Max N' when full, 'Needs <name>'
 * when `missing` names the kind it needs first (structures.js missingUnlock), else ''). `cost`: what it costs the side now (structures.js placeTerms: the first HQ is free).
 */
export function cardStateInto(kind, money, live, out, missing = null, cost = priceOf(kind)) {
  const cap = capOf(kind);
  out.state = missing ? 'locked' : live >= cap ? 'full' : money >= cost ? 'ready' : 'short';
  out.note = out.state === 'locked' ? `Needs ${structureName(missing)}` : out.state === 'full' ? `Max ${cap}` : '';
  return out;
}

/** The hint line while placing a structure of `kind`. */
export const placeHint = (kind) => `Tap the ground to place the ${structureName(kind)}`;

/**
 * @param {HTMLElement} menu the building menu (buy_panel.js #build-menu): the sheet goes in it, under the units row
 * @param {HTMLElement} layer the buttons' layer (#controls): the line and [✓] [✗]
 */
export function createBuildMode(menu, layer, { onPick, onConfirm, onCancel }) {
  const sheet = document.createElement('div');
  sheet.id = 'build-sheet';
  sheet.setAttribute('role', 'group');
  sheet.setAttribute('aria-label', 'Place a building');
  sheet.hidden = true;
  const line = document.createElement('div');
  line.id = 'build-hint';
  line.setAttribute('role', 'status');
  line.hidden = true;
  const confirm = document.createElement('div');
  confirm.id = 'build-confirm';
  confirm.hidden = true;
  confirm.innerHTML = `<button type="button" class="build-ok" aria-label="Build here" data-own-cue>${icon('check')}</button><button type="button" class="build-cancel" aria-label="Cancel">${icon('close')}</button>`;
  confirm.querySelector('.build-ok').addEventListener('click', () => onConfirm());
  confirm.querySelector('.build-cancel').addEventListener('click', () => onCancel());
  menu.appendChild(sheet);
  layer.append(line, confirm);

  let cards = [], kindsKey = null;
  const _c = { state: 'ready', note: '' };
  const shown = { sheet: false, hint: '' };
  let lineTop = false;

  function buildCards() {
    sheet.textContent = '';
    cards = Object.keys(STRUCTURES).sort((a, b) => (b === 'hq') - (a === 'hq') || priceOf(a) - priceOf(b)).map((kind) => { // the HQ, then cheap to expensive
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'build-card';
      b.dataset.ownCue = '';
      b.innerHTML = `<span class="tile-picture" aria-hidden="true"><img class="build-picture" src="${BUILD_IMAGE(kind)}" alt="" draggable="false"></span><span class="build-name" aria-hidden="true">${structureName(kind)}</span><span class="tile-foot"><span class="build-price"></span><span class="build-note"></span></span>`;
      b.querySelector('.build-picture').addEventListener('error', (e) => { e.target.hidden = true; });
      b.addEventListener('click', () => onPick(kind));
      describe(b, `structure:${kind}`); // the long-press tooltip (help.js)
      sheet.appendChild(b);
      return { kind, b, note: b.querySelector('.build-note'), price: b.querySelector('.build-price'), state: null, cost: null };
    });
  }

  return {
    sheet,
    /**
     * `open` the sheet is shown (the HQ menu is open), `placing` the kind being placed (or null), `money` this side's, `live(kind)` its live
     * structures counting against the kind's cap (capCount: the whole group for a turret), `missing(kind)` the kind it still needs (or null),
     * `cost(kind)` its price for this side now. Writes the DOM only on change.
     */
    update({ open = false, placing = null, money = 0, live = () => 0, missing = () => null, cost = priceOf }) {
      const key = Object.keys(STRUCTURES).join();
      if (key !== kindsKey) { kindsKey = key; buildCards(); }
      const sheetOn = cards.length > 0 && open && !placing;
      if (sheetOn !== shown.sheet) { shown.sheet = sheetOn; sheet.hidden = !sheetOn; }
      if (sheetOn) for (const c of cards) {
        const price = cost(c.kind);
        cardStateInto(c.kind, money, live(c.kind), _c, missing(c.kind), price);
        if (_c.state !== c.state || price !== c.cost) {
          c.state = _c.state; c.cost = price; c.price.textContent = price > 0 ? formatPrice(price) : 'Free'; c.b.dataset.state = _c.state; c.note.textContent = _c.note; c.b.setAttribute('aria-disabled', String(_c.state !== 'ready'));
          describe(c.b, `structure:${c.kind}`, _c.note);
          c.b.setAttribute('aria-label', `${structureName(c.kind)}: ${_c.note ? _c.note.toLowerCase() : `place one ${price > 0 ? `for ${formatPrice(price)}` : 'for free'}`}`);
        }
      }
      const hint = placing ? placeHint(placing) : '';
      if (hint !== shown.hint) { shown.hint = hint; line.textContent = hint; line.hidden = !hint; }
    },
    /** [✓] [✗] centred at (x, y) CSS px beside the ghost; null hides them. With the ghost in the lower half of the screen the line moves to the top (.hint-top), so the buttons never sit on its words. */
    setConfirmAt(p) {
      confirm.hidden = !p;
      if (p) confirm.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
      const top = !!p && p.y > (globalThis.innerHeight ?? 0) / 2; // the line keeps to the half of the screen the two buttons are not in
      if (top !== lineTop) { lineTop = top; line.classList.toggle('hint-top', top); }
    },
  };
}
