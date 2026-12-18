// How to play (style.css #how-to-play): a sheet over the whole screen in two tabs (issue #107;
// sheet_tabs.js remembers the last one for the session). Controls: a card per control with a small
// line drawing (inline SVG, drawn in the interface's tokens by the .htp-* rules) and the ring
// legend as the last card. Tanks: a card per unit kind (its picture, name, where it is built and
// its role, help.js ROLE, and what it is strong and weak against, help.js counterText from RULES.damageTable, issue #164) and the repair line under them. The head (title, tabs, close, the goal)
// stays; the cards scroll under it when they do not fit (a small phone). Opened from the settings
// sheet's "How to play" row (the battle's, and the hangar's settings in the journey); closes with [x], a tap outside the cards and
// Escape. The backdrop is a sibling of the canvas, so no tap reaches the map. DOM only; no canvas
// frames are asked for.
// Also the settings rows (makeHintRows, hintActions): "How to play", the "Hints" and "Battle log" on/off switches and "Show hints again", which only resets the seen list.
import { UNIT_NAMES as U, structureName } from './names.js';
import { icon } from './icons.js';
import { UNITS, buyPicture } from '../render/model_files.js';
import { ROLE, counterText } from './help.js';
import { KINDS, UNIT_KINDS } from '../sim/kinds.js';
import { createTabs } from './sheet_tabs.js';
import { RULES } from '../sim/rules.js';
import { formatPrice } from './money_format.js';
import { legendInto } from './unit_symbols.js';

const TANK = (cls, x, y, flip = 1) =>
  `<g class="htp-tank ${cls}" transform="translate(${x} ${y}) scale(${flip * 1.15} 1.15)"><rect x="-10" y="-6" width="20" height="12" rx="2"/><circle r="4.2"/><path d="M4 0H15"/></g>`;
const TAP = (x, y) => `<g class="htp-tap"><circle cx="${x}" cy="${y}" r="7"/><circle cx="${x}" cy="${y}" r="2.2" class="htp-dot"/></g>`;
const RING = (cls, x, y, r) => `<ellipse class="htp-ring ${cls}" cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.62}"/>`;
const svg = (body) => `<svg viewBox="0 0 120 68" width="120" height="68" aria-hidden="true">${body}</svg>`;

/** The two tanks' roles (polish task 19), one line under the cards. */
export const REPAIR_NOTE = 'A hurt tank can still drive: tap Repair and it goes to your repair bay, waits its turn, drives under the frame and is mended there, paid per hp. No repair bay with power, no repairs.';
export const ROLES = `${U.heavy}: long range, holds ground. ${U.light}: fast, strikes up close and from the side. ${U.artillery}: rocket artillery from an upgraded Workshop; park it behind your front and deploy it: it fires by itself at what you see within 150 m, best at standing groups. ${U.mortar}: a cheap mortar truck that lobs shells over cover, but needs a spotter (a Hare or a building) to see its target. ${U.lynx}: a light, quick tank with long range, a smaller Bison; it loses to a Bison or two Jackals, but out-ranges a Badger turret. ${U.atgm}: a missile tank hunter; stop it where Bisons come and it sets up and hides by itself, then fires at Bisons first; Hares and Jackals beat it. ${U.airdefence}: air defence from an upgraded Workshop; deploy it over your base or behind your front and it shoots enemy rockets and shells out of the air, about half of a volley. It has no gun. ${U.jammer}: a blackout truck from an upgraded Workshop; aim it at a turret line, it charges in plain sight and then switches off all power in a circle for a few seconds: attack in the dark. ${U.uav}: a drone truck from an upgraded Workshop; let it stand behind your front and its rack opens; tap Drone, then the ground to watch it or an enemy you see to strike it. A Mantis or a Hare shoots drones down. ${U.howitzer}: a howitzer from the Tank Works that lobs shells 30 to 95 m over cover at what your units see; keep a Hare in front and keep enemies away from it. ${U.breaker}: a slow heavy breaker that wrecks buildings and turrets, shoves other units aside and cannot hit aircraft; it comes with the Tank Works' level 2. ${REPAIR_NOTE}`;

/** The goal line under the title. */
export const GOAL = 'You start with one Mule and no base. Once your HQ stands, you lose when your HQ, Workshop and Tank Works are all gone, so destroy the enemy\'s. Lose your last Mule before your first HQ stands and you lose at once. If 15 minutes run out first, the side whose HQ, Workshop and Tank Works took more damage loses.';
/** The Tanks tab's line over the symbol list. */
export const SYMBOLS_NOTE = 'Symbols over the units when zoomed out (Settings, Display, Unit symbols when zoomed out):';
/** The ring legend: the Controls tab's last card ("Rings: " is its title). */
export const RINGS_NOTE = 'Rings: yellow, on its way. Orange, attacking (dashed: no sight). Red, no route there.'; // the colours the island draws (src/ui/sides.js SELECT_COLOR, TARGET_COLOR)
const RINGS_CARD = {
  title: 'Rings',
  text: RINGS_NOTE.replace(/^Rings: /, '').replace(/^./, (c) => c.toUpperCase()),
  art: `<svg viewBox="0 0 120 68" width="120" height="68" aria-hidden="true">${['htp-pale', 'htp-amber', 'htp-red'].map((cls, i) => `<ellipse class="htp-ring ${cls}" cx="${22 + 38 * i}" cy="36" rx="15" ry="9.3"/>`).join('')}</svg>`,
};

/** Where a kind is built, for its card on the Tanks tab. */
export function builtAt(kind) {
  const k = KINDS[kind];
  if (!k) return '';
  return k.needLevel > 1 ? `Built at an upgraded ${structureName(k.buyAt)}` : `Built at the ${structureName(k.buyAt)}`;
}
/** The Tanks tab: a card per unit kind in the buy order. */
export const TANK_CARDS = UNIT_KINDS.map((kind) => ({ kind, name: U[kind], at: builtAt(kind), role: (ROLE[kind] ?? '').replace(/\s*Built at the [\w ]+\./, '').replace(/One at a time, built at an upgraded Workshop\./, 'One at a time.').replace(/ at a time, built at an upgraded Workshop\./, ' at a time.') })); // the card says where it is built

const BASE_ART = (x, y, cls) => `<g class="htp-base ${cls}"><rect x="${x - 17}" y="${y - 10}" width="34" height="20" rx="2"/><path d="M${x - 17} ${y - 3}H${x + 17}"/></g>`;
const MULE_ART = (x, y) => `<g class="htp-tank htp-you" transform="translate(${x} ${y}) scale(1.15 1.15)"><rect x="-10" y="-6" width="20" height="12" rx="2"/><rect x="-6" y="-9" width="8" height="5"/></g>`;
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
    title: 'Start with one Mule',
    text: `You begin with one Mule, ${formatPrice(RULES.startMoney)} and no base. Tap the HQ tile and place your HQ: the first one is free. Nothing else can be bought before it stands.`,
    art: svg(`${MULE_ART(34, 40)}<path class="htp-route" d="M48 40H70"/>${BASE_ART(92, 40, 'htp-you')}${TAP(92, 44)}`),
  },
  {
    title: 'Build with the Mule',
    text: `Select the Mule and pick a building: you pay the whole price (and any cable) when the Mule sets off, and get it back only if you stop the job before the work starts; the Mule drives there and builds. Buy more Mules at the HQ: every Mule builds, each on its own job. A building that falls leaves a ruin for good: nobody builds there again. Keep ${RULES.build.enemyStart} m from the enemy start with the HQ and a Plant.`,
    art: svg(`${MULE_ART(26, 44)}<path class="htp-route" d="M40 44H62"/>${BASE_ART(86, 34, 'htp-you')}${TAP(86, 38)}`),
  },
  {
    title: 'Power and cables',
    text: `Buildings need power. Your HQ gives ${RULES.power.hq}, a Plant ${RULES.power.plant}, and each building uses ${RULES.power.use}. Power runs along cables a Mule lays; the enemy can cut a cable or destroy a Plant. Tap a cut cable to send a Mule to mend it. The Cable tile joins two buildings so one cut does not stop everything.`,
    art: svg(`${BASE_ART(22, 40, 'htp-you')}<path class="htp-route" d="M42 40H56M64 40H78"/>${BASE_ART(98, 40, 'htp-you')}${TAP(60, 44)}`),
  },
  {
    title: 'Who makes what',
    text: `The HQ makes Mules. The Workshop makes wheeled units: Hare, Jackal, Beetle and, upgraded, the Scorpion and the Mantis. The Tank Works makes tracked tanks: Lynx and Bison. The repair bay mends them and upgrades a Mule; only an upgraded Mule builds turrets. Tap a building to buy.`,
    art: svg(`${BASE_ART(24, 40, 'htp-you')}${BASE_ART(60, 40, 'htp-you')}${BASE_ART(96, 40, 'htp-you')}`),
  },
  {
    title: 'The base',
    text: 'Tap the enemy base to attack it. You must see it to hit it.',
    art: svg(`${TANK('htp-you', 20, 44)}${BASE_ART(92, 36, 'htp-enemy')}<path class="htp-hp" d="M74 18H110"/><path class="htp-hp htp-hp-left" d="M74 18H96"/>${TAP(98, 42)}`),
  },
  {
    title: 'Battle log',
    text: 'The log at the bottom left tells what happens: units and buildings lost or built, your base under attack. Switch it on or off in Settings, under Game: Battle log.',
    art: svg(`<path class="htp-route" d="M12 30H70M12 40H84M12 50H56"/><path class="htp-route" d="M96 40H64"/>${TAP(96, 40)}`),
  },
  {
    title: 'Salvage',
    text: `Wrecks and scrap are worth money. A ${U.salvage} tows one home to your HQ. The scrapyard in the middle belongs to nobody: fight for it. Tap Automatic to let a Mule work alone; a building job or a move order stops it.`,
    art: svg(`${WRECK(100, 40)}${TANK('htp-you', 52, 40)}<path class="htp-route" d="M64 40H88"/>${BASE_ART(18, 40, 'htp-you')}<path class="htp-route" d="M38 40H42"/>`),
  },
  // Outside the battle: the player journey (#266, #283). No numbers here: ranks, prices and rewards are tuned on the server (/admin, Progress).
  {
    title: 'Your hangar',
    text: 'Between battles you stand in your hangar. Loadout picks up to six kinds of units for the battle, in any mix of light, medium and heavy. Change look puts your sticker and camo on every unit. Into battle finds you an opponent.',
    art: svg(`${TANK('htp-you', 30, 44)}${TANK('htp-you', 60, 44)}${TANK('htp-you', 90, 44)}<path class="htp-route" d="M14 22H106"/>`),
  },
  {
    title: 'Ranks and parts',
    text: 'After a battle you earn rank points (a win gives the most) and parts for the damage you did. A new rank gives units, stickers or camos; parts buy units in the hangar, never for real money. Leaving a battle is a defeat, but you keep the parts from your damage.',
    art: svg(`<path class="htp-hp" d="M14 48H106"/><path class="htp-hp htp-hp-left" d="M14 48H72"/>${TANK('htp-you', 60, 26)}`),
  },
];

/**
 * @param {{onOpen?: () => void}} [opts]
 * @returns {{element: HTMLElement, tabs: object, open(): void, close(): void, isOpen(): boolean}}
 */
export function createHowToPlay({ onOpen = () => {}, table = undefined } = {}) { // table: a damage table to show (the kit's sample); the game's RULES.damageTable by default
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
  goal.className = 'htp-goal';
  goal.textContent = GOAL;
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'htp-close';
  close.innerHTML = icon('close');
  close.setAttribute('aria-label', 'Close how to play');
  const body = document.createElement('div');
  body.className = 'htp-body';
  const tabs = createTabs({ names: ['Controls', 'Tanks'], key: 'tanky.tab.howToPlay', label: 'How to play', body });
  head.append(title, tabs.list, close, goal);

  const grid = document.createElement('div');
  grid.className = 'htp-grid';
  for (const item of [...HOW_TO_PLAY, RINGS_CARD]) {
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
  tabs.panes.Controls.append(grid);

  const tanks = document.createElement('div');
  tanks.className = 'htp-tanks';
  const counters = []; // [kind, <p>]: the strong / weak lines, written again on open (a rules diff may come after the sheet is made)
  const writeCounters = () => { for (const [kind, p] of counters) { p.textContent = counterText(kind, table, false); p.hidden = !p.textContent; } };
  for (const t of TANK_CARDS) {
    const cell = document.createElement('section');
    cell.className = 'htp-cell htp-tank-card';
    const pic = document.createElement('div');
    pic.className = 'htp-picture';
    const img = document.createElement('img');
    img.src = `./${buyPicture(UNITS, t.kind)}`;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    pic.append(img);
    const h = document.createElement('h3');
    h.textContent = t.name;
    const at = document.createElement('span');
    at.className = 'htp-at';
    at.textContent = t.at;
    const p = document.createElement('p');
    p.textContent = t.role;
    const counter = document.createElement('p');
    counter.className = 'htp-counter';
    counters.push([t.kind, counter]);
    cell.append(pic, h, at, p, counter);
    tanks.append(cell);
  }
  writeCounters();
  const repair = document.createElement('p');
  repair.className = 'htp-roles';
  repair.textContent = REPAIR_NOTE;
  tabs.panes.Tanks.append(tanks, repair);
  const symbolNote = document.createElement('p'); // #260: the symbols of Settings > Display > Unit symbols when zoomed out
  symbolNote.className = 'htp-roles';
  symbolNote.textContent = SYMBOLS_NOTE;
  tabs.panes.Tanks.append(symbolNote);
  legendInto(tabs.panes.Tanks, (k) => U[k] ?? k);
  panel.append(head, body);
  root.append(panel);
  document.body.append(root);

  let returnTo = null;
  const api = {
    element: root,
    tabs,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      onOpen();
      writeCounters();
      returnTo = document.activeElement;
      root.hidden = false;
      tabs.refresh();
      close.focus({ preventScroll: true });
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      returnTo?.focus?.({ preventScroll: true });
    },
  };
  close.addEventListener('click', () => api.close());
  // a tap beside the cards closes it: the sheet's edges and the body's empty foot
  const outside = new Set([root, body, ...Object.values(tabs.panes)]); // not the head or the panel's padding: a tap that misses a tab keeps the sheet
  root.addEventListener('click', (e) => { if (outside.has(e.target)) api.close(); });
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
 * "Hints" (the on/off setting), the switch "Battle log" (#189) and the row "Show hints again" (brings every hint back; it does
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
  const log = row('sheet-switch', 'Battle log'); // #189: the log's only switch ('battleLog'); the log itself has no tab
  log.setAttribute('role', 'switch');
  log.append(Object.assign(document.createElement('span'), { className: 'sheet-track' }));
  const again = row('sheet-action', 'Show hints again', 'Reset');
  const refresh = () => {
    toggle.setAttribute('aria-checked', String(!!settings.getSetting('hints')));
    log.setAttribute('aria-checked', String(!!settings.getSetting('battleLog')));
  };
  toggle.addEventListener('click', () => { act.toggle(); refresh(); });
  log.addEventListener('click', () => { settings.setSetting('battleLog', !settings.getSetting('battleLog')); refresh(); });
  again.addEventListener('click', () => { act.showAgain(); refresh(); });
  refresh();
  return { rows: [open, toggle, log, again], refresh };
}
