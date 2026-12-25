// How to play (style.css #how-to-play): a sheet over the whole screen in two tabs (issue #107;
// sheet_tabs.js remembers the last one for the session). Controls: a card per control with a small
// line drawing (inline SVG, drawn in the interface's tokens by the .htp-* rules) and the ring
// legend as the last card. Tanks: a card per unit kind (its picture, name, where it is built and
// its role, help.js ROLE, and what it is strong and weak against, help.js counterText from RULES.damageTable, issue #164) and the symbol legend under them. The head (title, tabs, close, the goal)
// stays; the cards scroll under it when they do not fit (a small phone). Opened from the settings
// sheet's "How to play" row (the battle's, and the hangar's settings in the journey); closes with [x], a tap outside the cards and
// Escape. The backdrop is a sibling of the canvas, so no tap reaches the map. DOM only; no canvas
// frames are asked for.
// Also the settings rows (makeHintRows, hintActions): "How to play", the "Hints" and "Battle log" on/off switches and "Show hints again", which only resets the seen list.
import { finalTexts, matchLength } from './moments.js';
import { UNIT_NAMES as U, structureName } from './names.js';
import { icon } from './icons.js';
import { unitPicture } from './unit_pictures.js';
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
export const ROLES = `${U.heavy}: long range, holds ground, beats Lynxes and Hares; Jackals up close beat it. ${U.light}: fast, cracks armour up close; a pack of Hares beats it. ${U.artillery}: rocket artillery from the wheeled extension; park it behind your front and deploy it: it fires by itself at what you see from ${RULES.artillery.minRange} to ${RULES.artillery.range} m, best at standing groups. ${U.mortar}: a cheap mortar truck that lobs shells over cover, but needs a spotter (a Hare or a building) to see its target. ${U.lynx}: a light, quick tank with long range that shreds Hares and Beetles and out-ranges a Badger turret; it loses to Bisons and Jackals. ${U.laser}: a small laser vehicle whose beam burns harder the longer it stays on one light unit, then has to cool; Jackals and Bisons beat it. ${U.atgm}: a missile tank hunter; stop it where Bisons come and it sets up and hides by itself, then fires at Bisons first, but not at anything nearer than ${RULES.atgm.minRange} m, and a fast Hare dodges its missile; Hares and Jackals beat it. ${U.airdefence}: air defence from the wheeled extension; deploy it over your base or behind your front and it shoots enemy rockets and shells out of the air, about half of a volley. It has no gun. ${U.uav}: a drone truck from the wheeled extension; let it stand behind your front and its rack opens; tap its button at the right edge, then the ground to watch it or an enemy you see to strike it, and nothing else. Its drones never leave by themselves; tap the grey button to buy new ones when the rack is empty. A Mantis or a Hare shoots drones down. ${U.bomber}: a truck with one large drone; tap the strike button, then a place you see where enemies stand together, and it blows up there, your own units too; pull sideways to bend its route, and tap the grey button to buy the next drone. ${U.howitzer}: a howitzer from the tracked extension that lobs shells ${RULES.howitzer.minRange} to ${RULES.howitzer.range} m over cover at what your units see; keep a Hare in front and keep enemies away from it. ${U.breaker}: a slow heavy breaker from the tracked extension that wrecks buildings and turrets, shoves other units aside and cannot hit aircraft. ${U.raider}: fires six rockets in one burst, best at a ${U.heavy} or a ${U.atgm}, then has nothing to fire for ${RULES.raider.reload} s: drive it away while it reloads. ${U.picket}: digs itself in where it stops and fires only then; what flies straight does half the damage to it. Put it where the enemy has to come past; a ${U.mortar} or a ${U.howitzer} breaks it, a ${U.heavy} fires at it from further off, and while it drives it cannot fire. ${U.superheavy}: the largest tank, one a side; it needs a Plant. Its small gun on the roof fires at light units by itself; ${U.mortar}s and ${U.atgm}s hit it from further off, and a group of ${U.light}s beats it.`;

/** The goal line under the title. */
export const goalText = () => {
  const { seconds, money, hq } = RULES.finalPhase, late = finalTexts();
  const end = seconds > 0 && (money !== 1 || hq !== 1) ? ` ${late.title.replace('Last', 'In the last')}: ${late.sub[0].toLowerCase()}${late.sub.slice(1)}` : '';
  return `Your HQ stands from the start. Destroy the enemy HQ to win; lose yours and you lose: it is never rebuilt. If ${matchLength()} ${matchLength().startsWith('1 ') ? 'runs' : 'run'} out first, the side that did most damage wins: units and buildings both count.${end}`;
};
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
  return `Built at the ${structureName(k.buyAt).toLowerCase()}`;
}
/** The Tanks tab: a card per unit kind in the buy order. */
export const TANK_CARDS = UNIT_KINDS.map((kind) => ({ kind, name: U[kind], at: builtAt(kind), role: (ROLE[kind] ?? '').replace(/\s*Built at the [\w ]+\./, '').replace(/One at a time, built at the wheeled extension\./, 'One at a time.').replace(/ at a time, built at the wheeled extension\./, ' at a time.') })); // the card says where it is built

const BASE_ART = (x, y, cls) => `<g class="htp-base ${cls}"><rect x="${x - 17}" y="${y - 10}" width="34" height="20" rx="2"/><path d="M${x - 17} ${y - 3}H${x + 17}"/></g>`;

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
    title: 'Your base',
    text: `You start with your HQ and ${formatPrice(RULES.startMoney)}. Tap your HQ to place buildings: pick one, drag it or tap a spot, and tap Build. You pay as it goes up. A building that falls leaves a ruin for good: nobody builds there again. Keep a Plant ${RULES.build.enemyStart} m from the enemy start.`,
    art: svg(`${BASE_ART(30, 40, 'htp-you')}${TAP(30, 44)}<path class="htp-route" d="M50 40H72"/>${BASE_ART(92, 40, 'htp-you')}`),
  },
  {
    title: 'Power',
    text: `Buildings need power. Your HQ gives ${RULES.power.hq}, a Plant ${RULES.power.plant}, and each building uses ${RULES.power.use}. Without enough power your buildings stop; destroy enemy Plants to stop theirs.`,
    art: svg(`${BASE_ART(22, 40, 'htp-you')}${BASE_ART(60, 40, 'htp-you')}${BASE_ART(98, 40, 'htp-you')}`),
  },
  {
    title: 'Who makes what',
    text: `Build the wheeled extension from the HQ menu for wheeled units: Hare, Fox, Jackal, Beetle and the Scorpion; the tracked extension for tracked ones: Armadillo, Lynx, Viper, Bison, Heron and Rhino. The extensions stand within ${RULES.build.hallRadius} m of your HQ, turrets and Plants within ${RULES.build.hqRadius} m. Tap an extension to buy units.`,
    art: svg(`${BASE_ART(24, 40, 'htp-you')}${BASE_ART(60, 40, 'htp-you')}${BASE_ART(96, 40, 'htp-you')}`),
  },
  {
    title: 'The base',
    text: 'Tap the enemy HQ to attack it. You must see it to hit it. Its extensions are part of it: a hit on one is a hit on the HQ, and they fall together.',
    art: svg(`${TANK('htp-you', 20, 44)}${BASE_ART(92, 36, 'htp-enemy')}<path class="htp-hp" d="M74 18H110"/><path class="htp-hp htp-hp-left" d="M74 18H96"/>${TAP(98, 42)}`),
  },
  {
    title: 'Battle log',
    text: 'The log at the bottom left tells what happens: units and buildings lost or built, your base under attack. Switch it on or off in Settings, under Game: Battle log.',
    art: svg(`<path class="htp-route" d="M12 30H70M12 40H84M12 50H56"/><path class="htp-route" d="M96 40H64"/>${TAP(96, 40)}`),
  },
  // Outside the battle: the player journey (#266, #283). No numbers here: ranks, prices and rewards are tuned on the server (/admin, Progress).
  {
    title: 'Your hangar',
    text: 'Between battles you stand in your hangar. Loadout picks up to six kinds of units for the battle, in any mix of light, medium and heavy. Change look puts your insignia and camo on every unit. Into battle finds you an opponent.',
    art: svg(`${TANK('htp-you', 30, 44)}${TANK('htp-you', 60, 44)}${TANK('htp-you', 90, 44)}<path class="htp-route" d="M14 22H106"/>`),
  },
  {
    title: 'Ranks and parts',
    text: 'After a battle you earn rank points (a win gives the most) and parts for the damage you did. Rank points take you along your Tour of Duty: its stops give units, insignia, camos and parts. Parts buy camos, never for real money. Leaving a battle is a defeat, but you keep the parts from your damage.',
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
  goal.textContent = goalText();
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'htp-close';
  close.innerHTML = icon('close');
  close.setAttribute('aria-label', 'Close how to play');
  const body = document.createElement('div');
  body.className = 'htp-body';
  const tabs = createTabs({ names: ['Controls', 'Tanks'], key: 'wolfram.tab.howToPlay', label: 'How to play', body });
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
    img.src = unitPicture(t.kind);
    img.dataset.unit = t.kind;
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
  tabs.panes.Tanks.append(tanks);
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
export function makeHintRows({ settings, hints, howToPlay, closeSheet, emotes = false }) {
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
  const theirs = emotes ? row('sheet-switch', "Opponent's emotes") : null; // #503: off, and theirs are not shown and not heard; only in the journey, where there are any
  theirs?.setAttribute('role', 'switch');
  theirs?.append(Object.assign(document.createElement('span'), { className: 'sheet-track' }));
  const again = row('sheet-action', 'Show hints again', 'Reset');
  const refresh = () => {
    toggle.setAttribute('aria-checked', String(!!settings.getSetting('hints')));
    log.setAttribute('aria-checked', String(!!settings.getSetting('battleLog')));
    theirs?.setAttribute('aria-checked', String(!!settings.getSetting('foeEmotes')));
  };
  toggle.addEventListener('click', () => { act.toggle(); refresh(); });
  log.addEventListener('click', () => { settings.setSetting('battleLog', !settings.getSetting('battleLog')); refresh(); });
  theirs?.addEventListener('click', () => { settings.setSetting('foeEmotes', !settings.getSetting('foeEmotes')); refresh(); });
  again.addEventListener('click', () => { act.showAgain(); refresh(); });
  refresh();
  return { rows: [open, toggle, log, ...(theirs ? [theirs] : []), again], refresh };
}
