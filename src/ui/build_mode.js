// The build sheet and the placement controls (story 09; style.css #build-*). Plain DOM, driven by
// plain data each frame (online_game.js), as the buy panel:
//   - The sheet (story 15): the buildings of the HQ menu (buy_panel.js #build-menu, after its unit tiles in the bottom right dock,
//     issue #106; #294: the HQ stands from the start, and tapping it opens this menu), shown while that menu is open, one 52 px tile per kind, cheap to expensive: its picture on light steel, its
//     price on the dark foot (or the reason in its place), the name in its aria-label, and a state (cardStateInto): 'ready',
//     'short' (dimmed, still tappable: the caller gives the refused cue), 'full' (greyed, "Max N") or 'locked' ("Needs
//     HQ"). A tap on a card picks the kind (onPick), which starts placing it (every kind, the two extensions too since #400) and closes the menu.
//   - Placing (design J08b, the same for every building): at the bottom right, where the tiles were, the bar with [Turn] (not for a turret,
//     which has no front), [Cancel] and [Build] (setPlacement; onTurn, onCancel, onConfirm); at the bottom left the building's name and what to
//     do; and beside the outline only the reason its place is refused for (setReason: ui/placing.js chipAt says where). The bar never
//     covers the base, so the map keeps to itself what a tap or a drag there does.
//   - The line at the top (#build-hint): a notice, while nothing is placed.

import { BUILDINGS, STRUCTURE_MODEL, buyPicture } from '../render/model_files.js';
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURES, capOf } from '../sim/structures.js';

/** A building kind's card picture (rendered with its model by stories 06 and 05; hidden until it exists). */
export const BUILD_IMAGE = (kind) => buyPicture(BUILDINGS, STRUCTURE_MODEL[kind]);
import { structureName, tileName } from './names.js';
import { describe } from './help.js';
import { icon } from './icons.js';
import { BAR, TURNABLE } from './placing.js';
import { exitsOf } from '../sim/doors.js';

const DOUBLE_TAP_MS = 350; // after the bar came up a tap on it does nothing: it stands where the tiles were, and the second tap of a double tap on one would build or cancel at once

const priceOf = (kind) => RULES.structure?.[kind]?.cost ?? Infinity;
/** The order of the tiles in the HQ's menu (the design's "On the screen"). The HQ has no tile: it stands from the start and is never rebuilt (#294). */
const CARD_ORDER = ['extWheeled', 'extTracked', 'plant', 'gunTurret', 'rocketTurret']; // issue #295: the extensions first
const orderOf = (kind) => { const i = CARD_ORDER.indexOf(kind); return i < 0 ? CARD_ORDER.length : i; };
/** The kind a building of `kind` still needs (`need`: the building its STRUCTURES row needs, unless it comes), else null. Since #294 a turret needs no upgraded Mule; later arguments are ignored. */
export const missingFor = (kind, need) => need ?? null;

/**
 * A card's look into `out`: `state` 'ready' | 'short' | 'full' | 'locked' and `note` ('Max N' when full, 'Needs <name>'
 * when `missing` names the kind it needs first (structures.js missingUnlock), else ''). `cost`: what it costs the side now (structures.js placeTerms).
 */
export function cardStateInto(kind, money, live, out, missing = null, cost = priceOf(kind)) {
  const cap = capOf(kind);
  out.state = missing ? 'locked' : live >= cap ? 'full' : money >= cost ? 'ready' : 'short';
  out.note = out.state === 'locked' ? `Needs ${structureName(missing)}` : out.state === 'full' ? `Max ${cap}` : '';
  return out;
}

/** What to do while placing a `kind` (design J08b), under its name; the arrow is there for a building that units drive out of. */
export const placeLine = (kind) => `Drag it, or tap a spot.${exitsOf(kind).length ? ' Units drive out at the arrow.' : ''}`;

/**
 * @param {HTMLElement} menu the building menu (buy_panel.js #build-menu): the sheet goes in it, under the units row
 * @param {HTMLElement} layer the buttons' layer (#controls): the bar, the name, the reason and the line
 * @param {{onPick(kind), onConfirm(), onCancel(), onTurn?(), onBar?(on: boolean), clock?(): number}} o `onBar`: the bar came or went (the edge markers keep clear of it); `clock` in ms
 */
export function createBuildMode(menu, layer, { onPick, onConfirm, onCancel, onTurn = () => {}, onBar = () => {}, clock = () => performance.now() }) {
  const sheet = document.createElement('div');
  sheet.id = 'build-sheet';
  sheet.setAttribute('role', 'group');
  sheet.setAttribute('aria-label', 'Place a building');
  sheet.hidden = true;
  const line = document.createElement('div');
  line.id = 'build-hint';
  line.setAttribute('role', 'status');
  line.hidden = true;
  const part = (tag, id, ...children) => { const e = document.createElement(tag); e.id = id; e.hidden = true; e.append(...children); return e; };
  const word = (cls, text = '') => { const e = document.createElement('span'); e.className = cls; e.textContent = text; return e; };
  let since = -Infinity; // when the bar came up
  const button = (cls, picture, size, name, label, press) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.setAttribute('aria-label', label);
    b.innerHTML = icon(picture, size);
    b.append(word('place-word', name));
    b.addEventListener('click', () => { if (clock() - since >= DOUBLE_TAP_MS) press(); });
    return b;
  };
  const turn = button('build-turn', 'turn', 20, 'Turn', 'Turn a quarter (R)', onTurn), cancel = button('build-cancel', 'close', 17, 'Cancel', 'Cancel', onCancel), okBtn = button('build-ok', 'tick', 20, 'Build', 'Build here', onConfirm);
  turn.append(word('place-quarter', '90°'));
  turn.dataset.ownCue = okBtn.dataset.ownCue = '';
  const bar = part('div', 'build-bar', turn, cancel, okBtn);
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', 'Place it');
  bar.style.setProperty('--place-side', `${BAR.side}px`);
  bar.style.setProperty('--place-build', `${BAR.build}px`);
  const what = word('build-what'), how = word('build-how'), title = part('div', 'build-title', what, how);
  title.setAttribute('role', 'status');
  const reason = part('div', 'build-reason');
  reason.setAttribute('role', 'status');
  menu.appendChild(sheet);
  layer.append(line, title, reason, bar);

  let cards = [], kindsKey = null;
  const _c = { state: 'ready', note: '' };
  const shown = { sheet: false, hint: '', kind: null, ok: null, turn: true, reason: false, x: NaN, y: NaN, text: '', tone: null };
  const sizes = new Map(); // a reason -> {w, h}: the chip's size with it, read once

  function buildCards(trial = false) {
    sheet.textContent = '';
    cards = Object.keys(STRUCTURES).filter((kind) => kind !== 'hq' && (trial || !STRUCTURES[kind].trial)).sort((a, b) => orderOf(a) - orderOf(b) || priceOf(a) - priceOf(b)).map((kind) => { // the design's order (no HQ tile); a kind on trial (the Airbase, #265) only in the sandbox
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'build-card';
      b.dataset.ownCue = '';
      b.innerHTML = `<span class="tile-picture" aria-hidden="true">${!STRUCTURE_MODEL[kind] ? `<span class="build-word">${structureName(kind)}</span>` : `<img class="build-picture" src="${BUILD_IMAGE(kind)}" alt="" draggable="false">`}</span><span class="tile-foot"><span class="build-name" aria-hidden="true">${tileName(kind)}</span><span class="build-price"></span><span class="build-note"></span></span>`;
      b.querySelector('.build-picture')?.addEventListener('error', (e) => { e.target.hidden = true; });
      b.addEventListener('click', () => onPick(kind));
      describe(b, `structure:${kind}`); // the long-press tooltip (help.js)
      sheet.appendChild(b);
      return { kind, b, note: b.querySelector('.build-note'), price: b.querySelector('.build-price'), state: null, cost: null, hidden: null };
    });
  }

  return {
    sheet,
    /**
     * `open` the sheet is shown (the HQ menu is open), `placing` the kind being placed (or null), `money` this side's, `live(kind)` its live
     * structures counting against the kind's cap (capCount: the whole group for a turret), `missing(kind)` the kind it still needs (or null),
     * `cost(kind)` its price for this side now, `offered(kind)` whether it has a tile at all (J08ak: a hall that makes nothing of the player's
     * loadout has none, src/journey/data/halls.js; the other tiles close up), `toolLine` a line to show while nothing is placed (a refusal notice, or ''). Writes the DOM only on change.
     */
    update({ trial = false, open = false, placing = null, money = 0, live = () => 0, missing = () => null, cost = priceOf, offered = null, toolLine = '' }) {
      const key = `${Object.keys(STRUCTURES).join()}/${trial}`;
      if (key !== kindsKey) { kindsKey = key; buildCards(trial); }
      const sheetOn = cards.length > 0 && open && !placing;
      if (sheetOn !== shown.sheet) { shown.sheet = sheetOn; sheet.hidden = !sheetOn; }
      if (sheetOn) for (const c of cards) {
        const hidden = !!offered && !offered(c.kind);
        if (hidden !== c.hidden) c.hidden = c.b.hidden = hidden;
        if (hidden) continue;
        const price = cost(c.kind);
        cardStateInto(c.kind, money, live(c.kind), _c, missing(c.kind), price);
        if (_c.state !== c.state || price !== c.cost) {
          c.state = _c.state; c.cost = price; c.price.textContent = price > 0 ? formatPrice(price) : 'Free'; c.b.dataset.state = _c.state; c.note.textContent = _c.note; c.b.setAttribute('aria-disabled', String(_c.state !== 'ready'));
          describe(c.b, `structure:${c.kind}`, _c.note);
          c.b.setAttribute('aria-label', `${structureName(c.kind)}: ${_c.note ? _c.note.toLowerCase() : `place one ${price > 0 ? `for ${formatPrice(price)}` : 'for free'}`}`);
        }
      }
      const hint = placing ? '' : toolLine;
      if (hint !== shown.hint) { shown.hint = hint; line.textContent = hint; line.hidden = !hint; }
    },
    /**
     * What stands on the screen while `kind` is placed (null: nothing any more): the bar, without [Turn] for a kind that does not turn, and its name with what to do. `ok`: whether
     * it fits; [Build] is grey otherwise, still tappable (the refused cue). Writes the DOM only on change.
     */
    setPlacement(kind, ok = true) {
      if (kind !== shown.kind) {
        const was = shown.kind;
        shown.kind = kind;
        if (!was !== !kind) { bar.hidden = title.hidden = !kind; if (kind) since = clock(); onBar(!!kind); }
        if (kind) {
          what.textContent = structureName(kind); how.textContent = placeLine(kind);
          const t = TURNABLE(kind);
          if (t !== shown.turn) { shown.turn = t; turn.hidden = !t; }
        }
      }
      if (kind && ok !== shown.ok) { shown.ok = ok; okBtn.setAttribute('aria-disabled', String(!ok)); okBtn.dataset.state = ok ? 'ready' : 'refused'; }
    },
    /** How much {w, h} (CSS px) of the bottom right corner the bar covers now: on a phone with a camera island or a home line its own edge is wider there (style.css). */
    barSize: () => ({ w: bar.offsetWidth, h: bar.offsetHeight }),
    /** The size {w, h} (CSS px) of the chip with `text` in it: read from the page the first time a reason is said, so that its place can be chosen before it shows. */
    reasonSize(text) {
      let size = sizes.get(text);
      if (!size) {
        shown.text = text; shown.reason = true;
        reason.textContent = text; reason.hidden = false;
        sizes.set(text, size = { w: reason.offsetWidth, h: reason.offsetHeight });
      }
      return size;
    },
    /** The reason the place is refused for, a chip with its top left at `p` ({x, y} CSS px; null: none), `tone` its look ('refused' | 'calm'). Writes the DOM only on change. */
    setReason(p, text = '', tone = 'refused') {
      const on = !!p && !!text;
      if (on !== shown.reason) { shown.reason = on; reason.hidden = !on; }
      if (!on) return;
      const x = Math.round(p.x), y = Math.round(p.y);
      if (x !== shown.x || y !== shown.y) { shown.x = x; shown.y = y; reason.style.transform = `translate(${x}px, ${y}px)`; }
      if (text !== shown.text) { shown.text = text; reason.textContent = text; }
      if (tone !== shown.tone) { shown.tone = tone; reason.dataset.tone = tone; }
    },
  };
}
