// The How to play card (style.css #how-to-play): the controls on one screen with small line
// drawings (inline SVG, drawn in the interface's tokens by the .htp-* rules), no scrolling at
// 844 x 390 (six cards), and the ring legend and the tanks' roles under them. Opened from the settings sheet's "How to play" row and from the Play card; closes with
// [x], a tap outside the card and Escape. The backdrop is a sibling of the canvas, so no tap
// reaches the map. DOM only; no canvas frames are asked for.
// Also the settings rows (makeHintRows, hintActions): "How to play", the "Hints" on/off switch and "Show hints again", which only resets the seen list.
import { UNIT_NAMES as U } from './names.js';
import { icon } from './icons.js';

const TANK = (cls, x, y, flip = 1) =>
  `<g class="htp-tank ${cls}" transform="translate(${x} ${y}) scale(${flip * 1.15} 1.15)"><rect x="-10" y="-6" width="20" height="12" rx="2"/><circle r="4.2"/><path d="M4 0H15"/></g>`;
const TAP = (x, y) => `<g class="htp-tap"><circle cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="2.2" class="htp-dot"/></g>`;
const RING = (cls, x, y, r) => `<ellipse class="htp-ring ${cls}" cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.62}"/>`;
const svg = (body) => `<svg viewBox="0 0 120 68" width="120" height="68" aria-hidden="true">${body}</svg>`;

/** The two tanks' roles (polish task 19), one line under the cards. */
export const ROLES = `${U.heavy}: long range, holds ground. ${U.light}: fast, strikes up close and from the side. ${U.artillery}: rocket artillery from an upgraded Workshop; scout with a Hare, deploy it, tap Fire, then tap ground you see, far away. A hurt tank can still drive: tap Repair to send it through your base's repair door.`;

/** The goal line under the title. */
export const GOAL = 'Destroy the enemy HQ and its Workshop. If 15 minutes run out first, the side whose buildings took more damage loses.';
/** The ring legend, one line under the cards (it was a card of its own). */
export const RINGS_NOTE = 'Rings: pale, on its way. Amber, attacking (dashed: no sight). Red, no route there.';

const BASE_ART = (x, y, cls) => `<g class="htp-base ${cls}"><rect x="${x - 17}" y="${y - 10}" width="34" height="20" rx="2"/><path d="M${x - 17} ${y - 3}H${x + 17}"/></g>`;
const WRECK = (x, y) => `<g class="htp-wreck" transform="translate(${x} ${y}) scale(1.15 1.15)"><rect x="-10" y="-6" width="20" height="12" rx="2"/><path d="M-5 -3L5 3M5 -3L-5 3"/></g>`;

export const HOW_TO_PLAY = [
  {
    title: 'Select',
    text: 'Tap a tank of yours to select it. Tap it again to let go.',
    art: svg(`${RING('htp-pale', 56, 38, 22)}${TANK('htp-you', 56, 36)}${TAP(70, 40)}`),
  },
  {
    title: 'Move',
    text: 'Tap the ground to send the selected tanks there. Hills slow you down.',
    art: svg(`${RING('htp-pale', 24, 40, 20)}${TANK('htp-you', 24, 40)}<path class="htp-route" d="M50 40H94"/>${RING('htp-pale', 104, 40, 9)}${TAP(104, 40)}`),
  },
  {
    title: 'Attack',
    text: 'Tap an enemy to attack it. You can only hit what you can see.',
    art: svg(`${TANK('htp-you', 20, 40)}${RING('htp-amber', 92, 40, 22)}${TANK('htp-enemy', 92, 38, -1)}${TAP(104, 42)}`),
  },
  {
    title: 'Many tanks',
    text: 'Double tap a tank to select its kind in view. Hold [Box] and drag to select a few. Double tap the ground to let go.',
    art: svg(`${RING('htp-pale', 22, 28, 19)}${TANK('htp-you', 22, 26)}${RING('htp-pale', 60, 46, 19)}${TANK('htp-you', 60, 44)}${RING('htp-pale', 98, 28, 19)}${TANK('htp-you', 98, 26)}`
      + `<g class="htp-tap"><circle cx="76" cy="44" r="6"/><circle cx="76" cy="44" r="10"/></g>`),
  },
  {
    title: 'Buy and build',
    text: 'Tap your HQ to buy units and place buildings. Tap your Workshop for its tanks and its upgrade. Keys: H, W, Esc.',
    art: svg(`${BASE_ART(60, 40, 'htp-you')}${TAP(70, 44)}`),
  },
  {
    title: 'The base',
    text: 'Tap the enemy base to attack it. You must see it to hit it.',
    art: svg(`${TANK('htp-you', 20, 44)}${BASE_ART(92, 36, 'htp-enemy')}<path class="htp-hp" d="M74 18H110"/><path class="htp-hp htp-hp-left" d="M74 18H96"/>${TAP(98, 42)}`),
  },
  {
    title: 'Salvage',
    text: `Wrecks and scrap are worth money. A ${U.salvage} tows one home to your base. The scrapyard in the middle belongs to nobody: fight for it. Tap Automatic to let it work alone.`,
    art: svg(`${WRECK(100, 40)}${TANK('htp-you', 52, 40)}<path class="htp-route" d="M64 40H88"/>${BASE_ART(18, 40, 'htp-you')}<path class="htp-route" d="M38 40H42"/>`),
  },
];

/**
 * @param {{onOpen?: () => void}} [opts]
 * @returns {{element: HTMLElement, open(): void, close(): void, isOpen(): boolean}}
 */
export function createHowToPlay({ onOpen = () => {} } = {}) {
  const root = document.createElement('div');
  root.id = 'how-to-play';
  root.hidden = true;
  const panel = document.createElement('div');
  panel.className = 'htp-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'How to play');
  const head = document.createElement('div');
  head.className = 'htp-head';
  const title = document.createElement('h2');
  title.textContent = 'How to play';
  const goal = document.createElement('p');
  goal.textContent = GOAL;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'htp-close';
  close.innerHTML = icon('close');
  close.setAttribute('aria-label', 'Close how to play');
  head.append(title, goal, close);
  const grid = document.createElement('div');
  grid.className = 'htp-grid';
  for (const item of HOW_TO_PLAY) {
    const cell = document.createElement('section');
    cell.className = 'htp-cell';
    const art = document.createElement('div');
    art.className = 'htp-art';
    art.innerHTML = item.art; // static markup from this file
    const h = document.createElement('h3');
    h.textContent = item.title;
    const p = document.createElement('p');
    p.textContent = item.text;
    cell.append(art, h, p);
    grid.append(cell);
  }
  const roles = document.createElement('p');
  roles.className = 'htp-roles';
  roles.textContent = `${RINGS_NOTE} ${ROLES}`;
  panel.append(head, grid, roles);
  root.append(panel);
  document.body.append(root);

  let returnTo = null;
  const api = {
    element: root,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      onOpen();
      returnTo = document.activeElement;
      root.hidden = false;
      close.focus({ preventScroll: true });
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      returnTo?.focus?.({ preventScroll: true });
    },
  };
  close.addEventListener('click', () => api.close());
  root.addEventListener('click', (e) => { if (e.target === root) api.close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && api.isOpen()) api.close(); });
  return api;
}

/**
 * What the two settings rows do (kept apart from the DOM for Node tests): `toggle` flips the
 * `hints` setting only; `showAgain` brings every hint back (the seen list) and never touches the setting.
 */
export function hintActions({ settings, hints }) {
  return {
    toggle() { settings.setSetting('hints', !settings.getSetting('hints')); },
    showAgain() { hints.reset(); },
  };
}

/**
 * The settings rows of this task, for sheet.addRow: "How to play" (opens the card), the switch
 * "Hints" (the on/off setting) and the row "Show hints again" (brings every hint back; it does
 * not turn hints on).
 * @returns {{rows: HTMLElement[], refresh(): void}} refresh: call when the sheet opens
 */
export function makeHintRows({ settings, hints, howToPlay, closeSheet }) {
  const act = hintActions({ settings, hints });
  const row = (cls, labelText, valueText) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    const label = document.createElement('span');
    label.className = 'sheet-label';
    label.textContent = labelText;
    b.append(label);
    if (valueText !== undefined) {
      const value = document.createElement('span');
      value.className = 'sheet-value';
      value.textContent = valueText;
      b.append(value);
    }
    return b;
  };
  const open = row('sheet-action', 'How to play', 'Open');
  open.addEventListener('click', () => { closeSheet(); howToPlay.open(); });

  const toggle = row('sheet-switch', 'Hints');
  toggle.setAttribute('role', 'switch');
  const track = document.createElement('span');
  track.className = 'sheet-track';
  toggle.append(track);
  const again = row('sheet-action', 'Show hints again', 'Reset');
  const refresh = () => toggle.setAttribute('aria-checked', String(!!settings.getSetting('hints')));
  toggle.addEventListener('click', () => { act.toggle(); refresh(); });
  again.addEventListener('click', () => { act.showAgain(); refresh(); });
  refresh();
  return { rows: [open, toggle, again], refresh };
}
