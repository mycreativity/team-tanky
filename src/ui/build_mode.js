// The [Build] button, the build sheet and the placement controls (story 09; style.css #build-*). Plain DOM, driven by
// plain data each frame (online_game.js), as the buy panel:
//   - [Build] sits in the buy row, left of the buy buttons (it shows with them: only while this player's match plays),
//     and only when there is a structure kind at all (structures.js STRUCTURES; none until stories 06 and 05).
//   - The sheet: a row above the buy panel with one card per kind: name, price and a state (cardStateInto): 'ready',
//     'short' (dimmed, still tappable: the caller gives the refused cue) or 'full' (greyed, "Max N"). A tap on a card
//     picks the kind (onPick); a tap on [Build] again closes the sheet or leaves placement mode (onToggle); a tap
//     anywhere else closes the sheet (onCancel).
//   - Placement: the line "Tap a green hex to place the <name>" above the buttons, and [✓] [✗] beside the ghost
//     (setConfirmAt, CSS px; null hides them): onConfirm, onCancel.

import { RULES } from '../sim/rules.js';
import { STRUCTURES, capOf } from '../sim/structures.js';

/** A building kind's card picture (rendered with its model by stories 06 and 05; hidden until it exists). */
export const BUILD_IMAGE = (kind) => `assets/ui/building_${kind}.png`;
import { structureName } from './names.js';

const CRANE = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 21V4h13M5 4l4 4M9 4v4M18 4v6"/><path d="M15.5 10h5l-1 3h-3z"/><path d="M3 21h9"/></svg>';

/**
 * A card's look into `out`: `state` 'ready' | 'short' | 'full' | 'locked' and `note` ('Max N' when full, 'Needs <name>'
 * when `missing` names the kind it needs first (structures.js missingUnlock), else '').
 */
export function cardStateInto(kind, money, live, out, missing = null) {
  const cap = capOf(kind), cost = RULES.structure?.[kind]?.cost ?? Infinity;
  out.state = missing ? 'locked' : live >= cap ? 'full' : money >= cost ? 'ready' : 'short';
  out.note = out.state === 'locked' ? `Needs ${structureName(missing)}` : out.state === 'full' ? `Max ${cap}` : '';
  return out;
}

/** The hint line while placing a structure of `kind`. */
export const placeHint = (kind) => `Tap a green hex to place the ${structureName(kind)}`;

/**
 * @param {HTMLElement} buyRow the buy buttons' group (buy_panel.js #buy): [Build] goes first in it
 * @param {HTMLElement} layer the buttons' layer (#controls): the sheet, the line and [✓] [✗]
 */
export function createBuildMode(buyRow, layer, { onToggle, onPick, onConfirm, onCancel }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = 'build-button';
  button.className = 'buy-button';
  button.dataset.ownCue = '';
  button.innerHTML = `${CRANE}<span class="build-label">Build</span>`;
  button.addEventListener('click', () => onToggle());
  buyRow.prepend(button);

  const sheet = document.createElement('div');
  sheet.id = 'build-sheet';
  sheet.setAttribute('role', 'group');
  sheet.setAttribute('aria-label', 'Build');
  sheet.hidden = true;
  const line = document.createElement('div');
  line.id = 'build-hint';
  line.setAttribute('role', 'status');
  line.hidden = true;
  const confirm = document.createElement('div');
  confirm.id = 'build-confirm';
  confirm.hidden = true;
  confirm.innerHTML = '<button type="button" class="build-ok" aria-label="Build here" data-own-cue>✓</button><button type="button" class="build-cancel" aria-label="Cancel">✗</button>';
  confirm.querySelector('.build-ok').addEventListener('click', () => onConfirm());
  confirm.querySelector('.build-cancel').addEventListener('click', () => onCancel());
  layer.append(sheet, line, confirm);
  document.addEventListener('pointerdown', (e) => {
    if (!sheet.hidden && !sheet.contains(e.target) && !button.contains(e.target)) onCancel();
  }, true);

  let cards = [], kindsKey = null;
  const _c = { state: 'ready', note: '' };
  const shown = { sheet: false, hint: '', button: null };

  function buildCards() {
    sheet.textContent = '';
    cards = Object.keys(STRUCTURES).map((kind) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'build-card';
      b.dataset.ownCue = '';
      b.innerHTML = `<img class="build-picture" src="${BUILD_IMAGE(kind)}" alt="" draggable="false"><span class="build-name">${structureName(kind)}</span><span class="build-price">${RULES.structure?.[kind]?.cost ?? ''}</span><span class="build-note"></span>`;
      b.querySelector('.build-picture').addEventListener('error', (e) => { e.target.hidden = true; });
      b.addEventListener('click', () => onPick(kind));
      sheet.appendChild(b);
      return { kind, b, note: b.querySelector('.build-note'), state: null };
    });
  }

  return {
    button, sheet,
    /**
     * `open` the sheet is shown, `placing` the kind being placed (or null), `money` this side's, `live(kind)` its live
     * structures counting against the kind's cap (capCount: the whole group for a turret), `missing(kind)` the kind it still needs (or null). Writes the DOM only on change.
     */
    update({ open = false, placing = null, money = 0, live = () => 0, missing = () => null }) {
      const key = Object.keys(STRUCTURES).join();
      if (key !== kindsKey) { kindsKey = key; buildCards(); }
      const any = cards.length > 0;
      if (any !== shown.button) { shown.button = any; button.hidden = !any; }
      const sheetOn = any && open && !placing;
      if (sheetOn !== shown.sheet) { shown.sheet = sheetOn; sheet.hidden = !sheetOn; }
      button.setAttribute('aria-pressed', String(open || !!placing));
      if (sheetOn) for (const c of cards) {
        cardStateInto(c.kind, money, live(c.kind), _c, missing(c.kind));
        if (_c.state !== c.state) { c.state = _c.state; c.b.dataset.state = _c.state; c.note.textContent = _c.note; c.b.setAttribute('aria-disabled', String(_c.state !== 'ready')); }
      }
      const hint = placing ? placeHint(placing) : '';
      if (hint !== shown.hint) { shown.hint = hint; line.textContent = hint; line.hidden = !hint; }
    },
    /** Flashes [Build] briefly (story 06: a tap on a buy button that needs a Workshop first). */
    flash() {
      button.classList.remove('flash');
      void button.offsetWidth; // restarts the animation
      button.classList.add('flash');
      setTimeout(() => button.classList.remove('flash'), 800);
    },
    /** [✓] [✗] centred at (x, y) CSS px beside the ghost; null hides them. */
    setConfirmAt(p) {
      confirm.hidden = !p;
      if (p) confirm.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
    },
  };
}
