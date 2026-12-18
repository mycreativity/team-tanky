// The build sheet and the placement controls (story 09; style.css #build-*). Plain DOM, driven by
// plain data each frame (online_game.js), as the buy panel:
//   - The sheet (story 15): the buildings of the HQ menu (buy_panel.js #build-menu, after its unit tiles in the bottom right dock,
//     issue #106), shown while that menu is open, one 52 px tile per kind, cheap to expensive: its picture on light steel, its
//     price on the dark foot (or the reason in its place), the name in its aria-label, and a state (cardStateInto): 'ready',
//     'short' (dimmed, still tappable: the caller gives the refused cue), 'full' (greyed, "Max N") or 'locked' ("Needs
//     HQ"). A tap on a card picks the kind (onPick), which starts placement and closes the menu.
//   - Placement (#235): the line "Drag the <name>, or tap the ground" above the buttons, and the dock beside the outline
//     (setPlacement, CSS px; null hides it): the reason the spot is refused in a chip, then [turn] [cancel] [OK], each
//     DOCK.button px (ui/placing.js; the dock's place is chosen there, clear of the outline): onTurn, onCancel, onConfirm.

import { BUILDINGS, STRUCTURE_MODEL, buyPicture } from '../render/model_files.js';
import { formatPrice } from './money_format.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURES, capOf } from '../sim/structures.js';

/** A building kind's card picture (rendered with its model by stories 06 and 05; hidden until it exists). */
export const BUILD_IMAGE = (kind) => buyPicture(BUILDINGS, STRUCTURE_MODEL[kind]);
import { structureName } from './names.js';
import { describe } from './help.js';
import { icon } from './icons.js';
import { DOCK, TURNABLE } from './placing.js';


const priceOf = (kind) => RULES.structure?.[kind]?.cost ?? Infinity;
/** The order of the tiles in a Mule's menu (the design's "On the screen"); the HQ's tile is there only while the side has none (issue #236). */
const CARD_ORDER = ['hq', 'workshop', 'tankWorks', 'plant', 'repairBay', 'gunTurret', 'rocketTurret'];
const orderOf = (kind) => { const i = CARD_ORDER.indexOf(kind); return i < 0 ? CARD_ORDER.length : i; };
export const CABLE_NOTE = 'Needs 2 buildings';
/** What `missing` says for a turret while the side has no upgraded Mule (issue #242: only one builds a turret, jobs.js orderBuild). */
export const UPGRADE = 'upgrade';
/** The kind a building of `kind` still needs (`need`: the building its STRUCTURES row needs, unless it comes), or UPGRADE for a turret without an upgraded Mule (`units` the side's). */
export const missingFor = (kind, need, units, side) => need ?? (STRUCTURES[kind]?.group === 'turret' && !units.some((u) => u.side === side && u.kind === 'salvage' && u.hp > 0 && u.upgraded) ? UPGRADE : null);

/**
 * A card's look into `out`: `state` 'ready' | 'short' | 'full' | 'locked' and `note` ('Max N' when full, 'Needs <name>'
 * when `missing` names the kind it needs first (structures.js missingUnlock), else ''). `cost`: what it costs the side now (structures.js placeTerms: the first HQ is free).
 */
export function cardStateInto(kind, money, live, out, missing = null, cost = priceOf(kind)) {
  const cap = capOf(kind);
  out.state = missing ? 'locked' : live >= cap ? 'full' : money >= cost ? 'ready' : 'short';
  out.note = out.state === 'locked' ? (missing === UPGRADE ? 'Needs an upgraded Mule' : `Needs ${structureName(missing)}`) : out.state === 'full' ? `Max ${cap}` : '';
  return out;
}

/** The hint line while placing a structure of `kind`. */
export const placeHint = (kind) => `Drag the ${structureName(kind)}, or tap the ground`;

/**
 * @param {HTMLElement} menu the building menu (buy_panel.js #build-menu): the sheet goes in it, under the units row
 * @param {HTMLElement} layer the buttons' layer (#controls): the line and [✓] [✗]
 */
export function createBuildMode(menu, layer, { onPick, onConfirm, onCancel, onTurn = () => {}, onCable = () => {} }) {
  const sheet = document.createElement('div');
  sheet.id = 'build-sheet';
  sheet.setAttribute('role', 'group');
  sheet.setAttribute('aria-label', 'Place a building');
  sheet.hidden = true;
  const line = document.createElement('div');
  line.id = 'build-hint';
  line.setAttribute('role', 'status');
  line.hidden = true;
  const dock = document.createElement('div');
  dock.id = 'build-dock';
  dock.hidden = true;
  dock.style.width = `${DOCK.w}px`;
  dock.style.setProperty('--dock-button', `${DOCK.button}px`);
  dock.innerHTML = `<div class="build-reason" role="status" hidden></div><div class="build-buttons"><button type="button" class="build-turn" aria-label="Turn a quarter (R)" data-own-cue>${icon('rotate')}</button><button type="button" class="build-cancel" aria-label="Cancel">${icon('close')}</button><button type="button" class="build-ok" aria-label="Build here" data-own-cue>${icon('check')}</button></div>`;
  const reason = dock.querySelector('.build-reason'), turn = dock.querySelector('.build-turn'), okBtn = dock.querySelector('.build-ok');
  turn.addEventListener('click', () => onTurn());
  okBtn.addEventListener('click', () => onConfirm());
  dock.querySelector('.build-cancel').addEventListener('click', () => onCancel());
  menu.appendChild(sheet);
  layer.append(line, dock);

  let cards = [], kindsKey = null;
  const _c = { state: 'ready', note: '' };
  const shown = { sheet: false, hint: '', bottom: false, dock: false, x: NaN, y: NaN, text: null, tone: null, ok: null, turn: null };

  function buildCards(trial = false) {
    sheet.textContent = '';
    cards = Object.keys(STRUCTURES).filter((kind) => trial || !STRUCTURES[kind].trial).sort((a, b) => orderOf(a) - orderOf(b) || priceOf(a) - priceOf(b)).map((kind) => { // the HQ, then the design's order; a kind on trial (the Airbase, #265) only in the sandbox
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'build-card';
      b.dataset.ownCue = '';
      b.innerHTML = `<span class="tile-picture" aria-hidden="true">${kind === 'hq' ? icon('hq', 34) : !STRUCTURE_MODEL[kind] ? `<span class="build-word">${structureName(kind)}</span>` : `<img class="build-picture" src="${BUILD_IMAGE(kind)}" alt="" draggable="false">`}</span><span class="build-name" aria-hidden="true">${structureName(kind)}</span><span class="tile-foot"><span class="build-price"></span><span class="build-note"></span></span>`;
      b.querySelector('.build-picture')?.addEventListener('error', (e) => { e.target.hidden = true; });
      b.addEventListener('click', () => onPick(kind));
      describe(b, `structure:${kind}`); // the long-press tooltip (help.js)
      sheet.appendChild(b);
      return { kind, b, note: b.querySelector('.build-note'), price: b.querySelector('.build-price'), state: null, cost: null, hidden: null };
    });
    cableTile.hidden = true;
    sheet.appendChild(cableTile);
  }
  // The Cable tile (issue #236): tap it, then two own buildings; a Mule lays a cable between them.
  const cableTile = document.createElement('button');
  cableTile.type = 'button';
  cableTile.className = 'build-card cable-card';
  cableTile.dataset.ownCue = '';
  cableTile.innerHTML = `<span class="tile-picture" aria-hidden="true">${icon('cable', 30)}</span><span class="tile-foot"><span class="build-price">Join</span><span class="build-note"></span></span>`;
  cableTile.addEventListener('click', () => onCable());
  describe(cableTile, 'option:cable');

  return {
    sheet,
    /**
     * `open` the sheet is shown (the HQ menu is open), `placing` the kind being placed (or null), `money` this side's, `live(kind)` its live
     * structures counting against the kind's cap (capCount: the whole group for a turret), `missing(kind)` the kind it still needs (or null),
     * `cost(kind)` its price for this side now. Writes the DOM only on change.
     */
    update({ trial = false, open = false, placing = null, hint: wantHint = true, money = 0, live = () => 0, missing = () => null, cost = priceOf, start = false, showHq = false, cableOn = false, buildings = 0, toolLine = '' }) {
      const key = `${Object.keys(STRUCTURES).join()}/${trial}`;
      if (key !== kindsKey) { kindsKey = key; buildCards(trial); }
      const sheetOn = cards.length > 0 && open && !placing;
      if (sheetOn !== shown.sheet) { shown.sheet = sheetOn; sheet.hidden = !sheetOn; }
      if (sheetOn) for (const c of cards) {
        const gone = start ? c.kind !== 'hq' : c.kind === 'hq' && !showHq; // no HQ yet: only its tile; later: no tile for the one that stands
        if (gone !== c.hidden) { c.hidden = gone; c.b.hidden = gone; }
        if (gone) continue;
        const price = cost(c.kind);
        cardStateInto(c.kind, money, live(c.kind), _c, missing(c.kind), price);
        if (_c.state !== c.state || price !== c.cost) {
          c.state = _c.state; c.cost = price; c.price.textContent = price > 0 ? formatPrice(price) : 'Free'; c.b.dataset.state = _c.state; c.note.textContent = _c.note; c.b.setAttribute('aria-disabled', String(_c.state !== 'ready'));
          describe(c.b, `structure:${c.kind}`, _c.note);
          c.b.setAttribute('aria-label', `${structureName(c.kind)}: ${_c.note ? _c.note.toLowerCase() : `place one ${price > 0 ? `for ${formatPrice(price)}` : 'for free'}`}`);
        }
      }
      if (sheet.dataset.start !== String(start)) sheet.dataset.start = String(start);
      const cableHidden = start || !sheetOn;
      if (cableHidden !== cableTile.hidden) cableTile.hidden = cableHidden;
      if (!cableHidden) {
        const few = buildings < 2, st = few ? 'locked' : 'ready';
        if (cableTile.dataset.state !== st) { cableTile.dataset.state = st; cableTile.setAttribute('aria-disabled', String(few)); cableTile.querySelector('.build-note').textContent = few ? CABLE_NOTE : ''; cableTile.querySelector('.build-price').hidden = few; cableTile.setAttribute('aria-label', few ? `Cable: ${CABLE_NOTE.toLowerCase()}` : 'Cable: join two of your buildings'); }
        if (cableTile.getAttribute('aria-pressed') !== String(cableOn)) { cableTile.setAttribute('aria-pressed', String(cableOn)); cableTile.classList.toggle('is-selected', cableOn); }
      }
      const hint = placing ? (wantHint ? placeHint(placing) : '') : toolLine; // until the first drag or tap of this placing; else the Cable tool's line
      if (hint !== shown.hint) { shown.hint = hint; line.textContent = hint; line.hidden = !hint; }
    },
    /** The hint line at the top of the screen (default) or at the bottom centre, where the outline is not: the caller decides from the outline's box. */
    setHintSpot(bottom) { if (bottom !== shown.bottom) { shown.bottom = bottom; line.classList.toggle('hint-bottom', bottom); } },
    /**
     * The dock at `p` ({x, y} CSS px, its top left; null hides it): `text` the reason the spot is refused or the price ('' hides the line), `tone` its look ('refused' | 'calm' | 'price'),
     * `ok` whether [OK] may be pressed (it dims otherwise, still tappable: the refused cue), `kind` the kind placed
     * (a turret has no [turn]). Writes the DOM only on change.
     */
    setPlacement(p, text = '', ok = true, kind = null, tone = 'refused') {
      const on = !!p;
      if (on !== shown.dock) { shown.dock = on; dock.hidden = !on; }
      if (!on) return;
      const x = Math.round(p.x), y = Math.round(p.y);
      if (x !== shown.x || y !== shown.y) { shown.x = x; shown.y = y; dock.style.transform = `translate(${x}px, ${y}px)`; }
      if (text !== shown.text) { shown.text = text; reason.textContent = text; reason.hidden = !text; }
      if (tone !== shown.tone) { shown.tone = tone; reason.dataset.tone = tone; }
      if (ok !== shown.ok) { shown.ok = ok; okBtn.setAttribute('aria-disabled', String(!ok)); okBtn.dataset.state = ok ? 'ready' : 'refused'; }
      const t = kind ? TURNABLE(kind) : true;
      if (t !== shown.turn) { shown.turn = t; turn.hidden = !t; }
    },
  };
}
