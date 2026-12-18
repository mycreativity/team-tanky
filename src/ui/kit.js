// The interface kit page (?kit, polish task 11): every component of style.css in every state on one page, over a light
// and a dark still of the island (assets/ui/kit-light.jpg: the brightest sand; kit-dark.jpg: the darkest forest), for
// review and for later regressions. Nothing of the game loads.
//
// The page is built from the game's own modules wherever one makes the DOM (the match HUD and its end card, the lobby
// card, the settings sheet, How to play, the buy panel, the build sheet, the options bar, the edge markers, the health
// bars), fed with made-up data, so a change to a module or to its rule in style.css shows here. A component made in
// index.html or by the page itself (the loading screen, the rotate notice, the hint bubble, the tooltip) is written
// out again with the same ids and classes. A "stage" is a box of 844 x 390 px (a phone in landscape) that holds what
// the game puts on the screen with position: fixed (a transform makes the box their frame); the same ids then occur
// in several stages, which is fine for a page that only shows them.
// The .kit-* classes (kit-primary, kit-secondary, kit-control, kit-tile, kit-icon, …) are the bare components: each is
// listed in style.css beside the real elements that share its rule. State classes stand in for what cannot be held
// still: .is-pressed (:active), .is-focus (:focus-visible), .is-disabled, .is-selected.

import { formatPrice } from './money_format.js';
import { ICON_NAMES, icon } from './icons.js';
import { SIDE_COLOR, SELECT_COLOR, TARGET_COLOR } from './sides.js';
import { createMatchHud } from './match_hud.js';
import { createPlayOverlay } from './play_overlay.js';
import { createSettingsSheet } from './settings_sheet.js';
import { createHowToPlay, makeHintRows } from './how_to_play.js';
import { createLeaveRow } from './leave_match.js';
import { createDebugPanel } from './debug_panel.js';
import { PRESETS } from '../render/quality.js';
import { createHud } from './hud.js';
import { createBuyPanel } from './buy_panel.js';
import { createBuildMode } from './build_mode.js';
import { createOptionsBar } from './options_bar.js';
import { createEdgeMarkers } from './edge_markers.js';
import { createHealthBars } from './health_bars.js';
import { helpText } from './help.js';
import { HINTS } from './hints.js';
import { RULES } from '../sim/rules.js';

// A made-up damage table (the values proposed in the wiki's Research-2026-12-12-unit-balance), so the kit shows the strong / weak
// lines (issue #164): the game's own table is 1.0 everywhere until #170, which shows no strong / weak line at all.
const SAMPLE_TABLE = {
  mg: { light: 1.5, medium: 0.5, heavy: 0.25, building: 0.25 },
  auto: { light: 1.5, medium: 1, heavy: 0.5, building: 0.5 },
  ap: { light: 0.75, medium: 1.25, heavy: 1.5, building: 0.75 },
  he: { light: 1, medium: 1, heavy: 1.5, building: 1.5 },
};

const el = (tag, className = '', html = '') => {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (html) e.innerHTML = html;
  return e;
};

const COLOURS = ['--glass', '--glass-solid', '--on-glass', '--on-glass-dim', '--accent', '--accent-press', '--alert', '--warn', '--you', '--enemy',
  '--select', '--target', '--place-pale', '--place-rust', '--team-blue', '--team-brood', '--team-strays'];
const TYPE = [
  ['kit-title', '--text-wordmark', 'Team Tanky', 'Big Shoulders Display 800: wordmark, titles, the primary button. Tall capitals.'],
  ['kit-title', '--text-banner', 'Victory · Defeat · Stalemate', ''],
  ['kit-note', '--text-note', 'Steel, smoke and one valley.', 'Big Shoulders Display: notes and stickers. A few words.'],
  ['kit-body', '--text-body', 'Tap one of your tanks to select it', 'Chivo 500: all other text. 12 px and up.'],
  ['kit-label', '--text-xs', 'You · Enemy · Arena', 'Chivo 700: small capitals labels, 12 px.'],
  ['kit-number', '--text-clock', '14:59  0123456789  +14/s', 'Chivo Mono 600: the clock and every number.'],
];
const STATES = [['', 'rest'], ['is-pressed', 'pressed'], ['is-selected', 'selected'], ['is-disabled', 'disabled'], ['is-focus', 'focus']];

/** A section with a heading and a note. */
function section(root, title, note = '') {
  const s = el('section', 'kit-section');
  s.append(el('h2', 'kit-title', title));
  if (note) s.append(el('p', 'kit-text', note));
  root.append(s);
  return s;
}

/** A row of specimens shown twice: over the light ground and over the dark one. `fill(row)` adds the specimens. */
function pair(parent, label, fill, onGlass = false) {
  const wrap = el('div', 'kit-pair');
  wrap.append(el('div', 'kit-label kit-pair-label', label));
  for (const ground of ['light', 'dark']) {
    const row = el('div', `kit-ground kit-ground-${ground}`);
    let target = row;
    if (onGlass) { target = el('div', 'kit-card kit-on-glass'); row.append(target); } // a part that only ever sits on a card or a sheet
    fill(target, ground);
    wrap.append(row);
  }
  parent.append(wrap);
  return wrap;
}

/** A specimen with its state's name under it. */
function specimen(row, node, caption) {
  const box = el('div', 'kit-specimen');
  box.append(node, el('div', 'kit-caption', caption));
  row.append(box);
  return node;
}

/** A phone-sized stage on `ground` ('light' | 'dark') with a caption; the game's fixed layers go in it. */
function stage(parent, caption, ground = 'light') {
  const wrap = el('figure', 'kit-figure');
  const box = el('div', `kit-stage kit-ground-${ground}`);
  wrap.append(box, el('figcaption', 'kit-caption', caption));
  parent.append(wrap);
  return box;
}

/** Moves what a module appended to <body> into `box`. */
const into = (box, ...nodes) => { for (const n of nodes) if (n) box.append(n); };

const button = (cls, text, state) => {
  const b = el('button', `${cls} ${state}`.trim());
  b.type = 'button';
  b.innerHTML = text;
  if (state === 'is-disabled') b.setAttribute('aria-disabled', 'true');
  return b;
};

function tokens(root) {
  const s = section(root, 'Tokens', 'The one block at the top of style.css. Every rule below uses these only (tests/kit_tokens.test.js checks it, and the contrast of each text on its ground).');
  const css = getComputedStyle(document.documentElement);
  const swatches = el('div', 'kit-swatches');
  for (const name of COLOURS) {
    const sw = el('div', 'kit-swatch');
    const chip = el('span', 'kit-chip');
    chip.style.background = `var(${name})`;
    sw.append(chip, el('span', 'kit-caption', `${name}<br>${css.getPropertyValue(name).trim()}`));
    swatches.append(sw);
  }
  s.append(swatches);
  const type = el('div', 'kit-type');
  for (const [cls, size, text, note] of TYPE) {
    const line = el('div', cls, text);
    line.style.fontSize = `var(${size})`;
    type.append(line);
    if (note) type.append(el('div', 'kit-caption', `${note} ${size}: ${css.getPropertyValue(size).trim()}`));
  }
  s.append(type);
  const shapes = el('div', 'kit-swatches');
  for (const name of ['--radius-panel', '--radius-bubble', '--radius-tile', '--radius-pill', '--radius-sticker']) {
    const sw = el('div', 'kit-swatch');
    const chip = el('span', 'kit-chip kit-chip-wide');
    chip.style.borderRadius = `var(${name})`;
    sw.append(chip, el('span', 'kit-caption', `${name}<br>${css.getPropertyValue(name).trim()}`));
    shapes.append(sw);
  }
  for (const name of ['--tap', '--control', '--control-l']) {
    const sw = el('div', 'kit-swatch');
    const chip = el('span', 'kit-chip');
    chip.style.width = chip.style.height = `var(${name})`;
    sw.append(chip, el('span', 'kit-caption', `${name}<br>${css.getPropertyValue(name).trim()}`));
    shapes.append(sw);
  }
  s.append(shapes);
}

function icons(root) {
  const s = section(root, 'Icons', 'src/ui/icons.js: inline SVG on a 24 px grid, 2 px strokes with round ends, drawn in the colour of their tile or line.');
  pair(s, 'Icon tiles', (row) => {
    for (const name of ICON_NAMES) specimen(row, button('kit-icon', icon(name), ''), name);
  });
}

function buttons(root) {
  const s = section(root, 'Buttons', 'Each in rest, pressed, selected, disabled and focus. A press answers within the frame: no transition on it.');
  pair(s, 'Primary (Into battle, Fight again, Try again): hazard yellow, one per screen', (row) => {
    for (const [st, name] of STATES) if (st !== 'is-selected') specimen(row, button('kit-primary', 'Fight again', st), name);
  }, true);
  pair(s, 'Secondary (the arena choice, the quality choice)', (row) => {
    for (const [st, name] of STATES) specimen(row, button('kit-secondary', 'Small', st), name);
  }, true);
  pair(s, 'A control over the island ([Box], the side switch, an option)', (row) => {
    for (const [st, name] of STATES) specimen(row, button('kit-control', 'Repair · 228', st), name);
  });
  pair(s, 'Icon tile (the menu button, close)', (row) => {
    for (const [st, name] of STATES) if (st !== 'is-selected' && st !== 'is-disabled') specimen(row, button('kit-icon', icon('menu'), st), name);
  });
  pair(s, 'Switch and slider (the settings sheet)', (row) => {
    specimen(row, el('span', 'kit-switch'), 'off');
    specimen(row, el('span', 'kit-switch is-selected'), 'on');
    const bar = el('div', 'kit-bar kit-bar-demo', '<div class="kit-bar-fill" style="transform: scaleX(0.62)"></div>');
    specimen(row, bar, 'progress bar');
  }, true);
  pair(s, 'Words: a line, the Host’s bubble, a note, a sticker', (row) => {
    specimen(row, el('div', 'kit-line', 'One minute left'), 'line');
    specimen(row, el('div', 'kit-bubble', HINTS.select.text), 'bubble');
    specimen(row, el('div', 'kit-note', 'Stay tuned.'), 'note');
    specimen(row, el('span', 'kit-sticker', 'live from the arena'), 'sticker');
  });
}

const units = (n, m) => [
  ...Array.from({ length: n }, (_, i) => ({ id: i + 1, side: 0, kind: i % 3 === 2 ? 'heavy' : 'light', hp: i === 1 ? 0 : 50 })),
  ...Array.from({ length: m }, (_, i) => ({ id: 20 + i, side: 1, kind: i % 2 ? 'heavy' : 'light', hp: 50 })),
];
const STATS = [{ destroyed: 4, lost: 2, shots: 120, hits: 71, bought: 7, salvaged: 310000 }, { destroyed: 2, lost: 4, shots: 96, hits: 40, bought: 6, salvaged: 120000 }];

/** The match HUD in `box` with `args` for update(); returns the HUD. */
function hudIn(box, args) {
  const hud = createMatchHud({});
  into(box, hud.element, hud.momentsElement, hud.endElement);
  hud.update({ time: 49, side: 0, units: units(5, 4), hq: [RULES.structure.hq.hp, RULES.structure.hq.hp * 0.8], ...args });
  hud.update({ time: 49, side: 0, units: units(5, 4), hq: [RULES.structure.hq.hp, RULES.structure.hq.hp * 0.8], ...args, ...(args.then ?? {}) }); // a second frame: the turn lines need a frame before
  return hud;
}

/** [Box], the side switch (`sandbox`), the money and the menu button in `box`; returns the #controls layer. Call after hudIn:
 *  the menu button joins the top dock when it follows a shown #match-hud. */
function controlsIn(box, side = 0, money = { money: 340000, rate: 2500, units: units(5, 0) }, sandbox = true) {
  const controls = createHud(sandbox ? { onSide() {} } : {});
  controls.setSide(side);
  into(box, controls.element);
  const menu = button('', icon('menu'), ''); // the settings sheet makes the real one
  menu.id = 'menu-button';
  box.append(menu);
  const buy = createBuyPanel(controls.element, { onBuy() {} });
  buy.update({ side, ...money });
  return { layer: controls.element, buy };
}

function hintIn(box, id, cls = 'hint-on') {
  const hint = el('div', cls);
  hint.id = 'hint';
  hint.dataset.hint = id;
  hint.append(el('span', '', HINTS[id].text));
  box.append(hint);
}

function match(root) {
  const s = section(root, 'The match', 'The HUD strip, the money, the controls, the hint bubble, the turn line, the edge markers and the health bars with rank chevrons, on the brightest and the darkest ground.');
  const grid = el('div', 'kit-stages');
  s.append(grid);

  for (const ground of ['light', 'dark']) {
    const box = stage(grid, `HUD, money, [Box], side switch, hint, edge markers, health bars (${ground} ground${ground === 'dark' ? '; you are side 1' : ''})`, ground);
    const side = ground === 'dark' ? 1 : 0;
    hudIn(box, { side });
    controlsIn(box, side);
    hintIn(box, 'move');
    const bars = createHealthBars(box);
    bars.update([{ x: 300, y: 150, fill: 1, tone: 'ok' }, { x: 350, y: 150, fill: 0.45, tone: 'low' }, { x: 400, y: 150, fill: 0.18, tone: 'critical' }, { x: 450, y: 150, fill: 0.6, tone: 'repair' }, { x: 500, y: 150, fill: 0.3, tone: 'ok', progress: 0.5 },
      // issue #169: ranks 1, 2 and 3 at full health (chevrons only), rank 2 damaged (bar and chevrons)
      { x: 300, y: 230, fill: 1, tone: 'ok', rank: 1, bar: false }, { x: 350, y: 230, fill: 1, tone: 'ok', rank: 2, bar: false }, { x: 400, y: 230, fill: 1, tone: 'ok', rank: 3, bar: false }, { x: 450, y: 230, fill: 0.4, tone: 'low', rank: 2, bar: true }, { x: 600, y: 150, fill: 0.7, tone: 'ok', wide: true }]);
    const edge = createEdgeMarkers({ onTap() {}, parent: box });
    const o = box.getBoundingClientRect();
    const at = (x, y, kind, count) => ({ x: o.left + x, y: o.top + y, wx: 0, wz: 0, kind, count, pulse: false });
    edge.layout();
    edge.update([at(818, 110, 'hit', 3), at(818, 160, 'lost', 1), at(818, 210, 'hq', 1), at(818, 260, 'selected', 4)], 4, side);
  }

  let box = stage(grid, 'The opening banner (3 s): the players’ names and the goal, words on the island', 'light');
  hudIn(box, { time: 1 });
  controlsIn(box, 0, undefined, false);
  box = stage(grid, 'The last minute: the clock and the alert line; your base meter low', 'dark');
  hudIn(box, { time: RULES.matchTime - 61, hq: [RULES.structure.hq.hp * 0.2, RULES.structure.hq.hp], then: { time: RULES.matchTime - 59 } });
  controlsIn(box, 0, undefined, false);
  hintIn(box, 'noRoute');
  box = stage(grid, 'An alert line about an attack; the HQ down, the meter shows the Workshop', 'light');
  hudIn(box, { hq: [0, RULES.structure.hq.hp], ws: [0.6, null], then: { hqHit: false, buildingHit: 'Workshop' } });
  controlsIn(box, 0, undefined, false);
  hintIn(box, 'select', 'hint-on hint-top');
  box = stage(grid, 'A unit ranked up (issue #169): the turn line names it', 'dark');
  hudIn(box, { then: { news: { line: 'rankUp', name: 'Jackal #14 reached rank 2' } } });
  controlsIn(box, 0, undefined, false);
  // The bottom dock with units selected (issue #106): the action tiles, the selection's line left of it.
  const actionsIn = (caption, ground, selected, money, note = '', ctx = null, sandbox = false) => {
    const b = stage(grid, caption, ground);
    hudIn(b, { time: ctx?.time ?? 49 });
    const { layer } = controlsIn(b, 0, { money: money ?? 96000, rate: 2500, units: units(8, 0) }, sandbox);
    const bar = createOptionsBar(layer, { onToggle() {} });
    bar.update(selected, money ?? 96000, note);
    return { box: b, layer };
  };
  const hurt = (id, kind, extra = {}) => ({ id, side: 0, kind, hp: RULES[kind].hp * 0.4, ...extra });
  ({ box } = actionsIn('Three Bisons selected, hurt: [Repair] with its price; [Box] held; no side switch (online)', 'dark', [hurt(1, 'heavy'), hurt(2, 'heavy'), hurt(3, 'heavy')], 500000));
  box.querySelector('#select-box').dataset.held = '';
  ({ box } = actionsIn('Two Mules: [Repair] and [Auto] on; a repair line beside the dock; [Box] held on the light ground; the sandbox\'s side switch', 'light',
    [hurt(1, 'salvage', { auto: true, repair: { phase: 'in', k: 0 } }), hurt(2, 'salvage', { auto: true })], 500000, '', null, true));
  box.querySelector('#select-box').dataset.held = '';
  const scorpion = (extra) => [{ id: 1, side: 0, kind: 'artillery', hp: RULES.artillery.hp, reload: 0, ...extra }];
  actionsIn('A Scorpion packed: [Deploy] only (a tap on the ground drives it)', 'dark', scorpion({ deploy: 0 }), 500000);
  actionsIn('A Scorpion deploying: [Fold] on, its line', 'dark', scorpion({ deploy: 1, unfold: 0.4 }), 500000);
  actionsIn('A Scorpion deployed on auto-fire: "Auto"', 'light', scorpion({ deploy: 2 }), 500000);
  actionsIn('A Scorpion reloading: "Auto · Reloading 12 s"', 'dark', scorpion({ deploy: 2, reload: 11.2 }), 500000);
  actionsIn('A Scorpion with only fast drivers in range: "Waiting: targets too fast"', 'light', scorpion({ deploy: 2, wait: 'fast' }), 500000);
  actionsIn('One veteran selected (issue #169): its rank\'s chevrons over "Bison #14 · Rank 3"', 'light', [{ id: 1, side: 0, kind: 'heavy', hp: RULES.heavy.hp, serial: 14, rank: 3 }], 500000);
  actionsIn('A repair paused for want of money: the line in alert', 'dark', [hurt(1, 'light', { repair: { phase: 'in', k: 0 } })], 0);
}

function menus(root) {
  const s = section(root, 'Building menus, placement and tooltips', 'Stories 15, 09 and 18: the HQ and Workshop menus with every buy and build state, the placement line with its two round buttons, the long-press tooltip.');
  const grid = el('div', 'kit-stages');
  s.append(grid);
  const menuIn = (box, args, build = null) => {
    hudIn(box, { time: 200 });
    const { layer, buy } = controlsIn(box, 0, args, false);
    const mode = createBuildMode(buy.menu, layer, { onPick() {}, onConfirm() {}, onCancel() {} });
    buy.update({ side: 0, ...args });
    if (build) mode.update(build);
    return { layer, buy, mode };
  };
  const tip = (box, key, x, y, extra = '') => {
    const t = el('div');
    t.id = 'tooltip';
    t.textContent = [helpText(key, SAMPLE_TABLE), extra].filter(Boolean).join(' ');
    t.style.left = `${x}px`; t.style.top = `${y}px`;
    box.append(t);
  };

  let box = stage(grid, 'HQ menu: ready, short of money, a queue count and build bar; buildings ready, short, locked; the tooltip with strong / weak against (sample table)', 'light');
  menuIn(box, { money: 130000, rate: 2500, units: units(3, 0), menu: 'hq', status: 'Building: Mule 40 % · Queue: 2', build: { hq: { queue: ['salvage', 'salvage'], left: RULES.buildTime.salvage * 0.6, ready: [] } }, levels: { hq: 1 } },
    { open: true, money: 160000, live: () => 0, missing: (k) => (k === 'rocketTurret' ? 'workshop' : null) });
  tip(box, 'unit:salvage', 470, 96);
  box = stage(grid, 'HQ menu at the unit limit ("full") and a full build list ("Max"), on the dark ground', 'dark');
  menuIn(box, { money: 900000, rate: 2500, units: units(RULES.unitCap, 0), menu: 'hq', status: '' },
    { open: true, money: 900000, live: (k) => (k === 'workshop' ? 99 : 0), missing: () => null });
  box = stage(grid, 'Workshop menu: [Upgrade] within reach, a unit being built', 'light');
  menuIn(box, { money: 420000, rate: 2500, units: units(2, 0), menu: 'workshop', levels: { workshop: 1 }, status: 'Building: Hare 20 % · Queue: 2',
    build: { workshop: { queue: ['buggy', 'buggy'], left: RULES.buildTime.buggy * 0.8, ready: [] } }, options: [{ id: 'upgrade', label: `Upgrade · ${formatPrice(RULES.structure.workshop.upgradeCost)}`, price: RULES.structure.workshop.upgradeCost, short: true }] });
  tip(box, 'option:upgrade', 500, 150);
  box = stage(grid, 'Workshop level 2: the Scorpion locked at its maximum, [Rocket rack] short of money', 'light');
  menuIn(box, { money: 120000, rate: 3100, units: [...units(2, 0), { id: 9, side: 0, kind: 'artillery', hp: 50 }], menu: 'workshop', levels: { workshop: 2 }, status: '',
    options: [{ id: 'rack', label: `Rocket rack · ${formatPrice(RULES.structure.workshop.rackCost)}`, price: RULES.structure.workshop.rackCost, short: true }] });
  box = stage(grid, 'Workshop menu: locked (no Workshop of the level), [Upgrade] short of money, the queue full', 'dark');
  menuIn(box, { money: 40000, rate: 2500, units: units(2, 0), menu: 'workshop', levels: { workshop: 0 }, status: 'Upgrading 40 %',
    options: [{ id: 'upgrade', label: `Upgrade · ${formatPrice(RULES.structure.workshop.upgradeCost)}`, price: RULES.structure.workshop.upgradeCost, short: true }] });
  for (const ground of ['light', 'dark']) {
    box = stage(grid, `Placement: the line, [turn] [cancel] [build here] and the reason beside the outline, the squares and the selection marks (${ground} ground)`, ground);
    const { mode } = menuIn(box, { money: 300000, rate: 2500, units: units(2, 0), menu: null }, { open: false, placing: 'gunTurret' });
    mode.setPlacement({ x: 440, y: 120 }, 'Too steep', false, 'workshop');
    box.append(el('div', 'kit-marks', `
      <span class="kit-square"></span><span class="kit-square"></span><span class="kit-square kit-square-no"></span>
      <span class="kit-ring kit-ring-select"></span><span class="kit-ring kit-ring-target"></span><span class="kit-box-select"></span>`));
    box.append(el('div', 'kit-caption kit-marks-note', `Drawn on the terrain in WebGL, not by style.css: squares ${'--place-pale'} (thin, fading out), a square in the way ${'--place-rust'}, selection ${SELECT_COLOR} (hatched), target ${TARGET_COLOR}; the dragged box in your side’s colour ${SIDE_COLOR[0]}.`));
  }
}

// Three made-up islands for the start screen's cards (the game has one today: src/net/levels.js); all show island_03's picture.
const PICTURE = 'assets/levels/island_03.jpg';
const LEVELS = [
  { name: 'a', label: 'Large', title: 'Longreach', blurb: 'Long drives, room to flank.', picture: PICTURE },
  { name: 'b', label: 'Small', title: 'Twin Coves', blurb: 'Two bays, one ridge between.', picture: PICTURE },
  { name: 'c', label: 'Tiny', title: 'Tableland', blurb: 'Short drives. Three roads meet at the plateau.', picture: PICTURE },
];

function lobby(root) {
  const s = section(root, 'The lobby', 'Every state listed in src/ui/play_overlay.js.');
  const grid = el('div', 'kit-stages');
  s.append(grid);
  let n = 0; // each menu stage shows the next key art of the pool
  const overlayIn = (box, state) => {
    const k = n++;
    const o = createPlayOverlay({ onPlay() {}, onRematch() {}, onHowToPlay() {}, onSettings() {}, rand: () => ((k % 5) + 0.5) / 5 });
    o.set(state);
    into(box, o.backdrop, o.element);
    return o;
  };
  const base = { connected: true, levels: LEVELS, choice: 'b' };
  overlayIn(stage(grid, 'connecting: the menu over the key art, the buttons greyed', 'light'), { ...base, connected: false, state: null });
  overlayIn(stage(grid, 'idle with three islands: the choice under the level line (the chosen one lit), the two buttons, How to play and Settings', 'dark'), { ...base, state: 'idle' });
  overlayIn(stage(grid, 'idle with one island (the game today): the level line names it, no choice', 'dark'), { ...base, levels: [LEVELS[2]], choice: 'c', state: 'idle' });
  overlayIn(stage(grid, 'idle, the arena already chosen by the other player: which island', 'light'), { ...base, state: 'idle', locked: true, matchLevel: 'a' });
  overlayIn(stage(grid, 'Play tapped: joining', 'dark'), { ...base, state: 'idle', joining: true });
  overlayIn(stage(grid, 'waiting: the island strip, You VS the empty seat, the sweep never fills', 'light'), { ...base, state: 'waiting', side: 0 });
  overlayIn(stage(grid, 'loading: moving to the match’s level', 'dark'), { ...base, state: 'idle', loading: true });
  let box = stage(grid, 'full: a third visitor watches ("On air", the live dot, which island) at the bottom', 'light');
  overlayIn(box, { ...base, state: 'full', matchLevel: 'b' });
  box = stage(grid, 'playing, the connection lost: the small banner under the HUD', 'dark');
  hudIn(box, {});
  overlayIn(box, { connected: false, state: 'playing', side: 0 });
  overlayIn(stage(grid, 'ended, without the match HUD: the overlay’s own card (won)', 'light'),
    { ...base, state: 'ended', side: 0, result: { winner: 0, reason: 'base' }, endChoice: 'b' });
  overlayIn(stage(grid, 'ended, rematch asked: the button greyed, the choice locked', 'dark'),
    { ...base, state: 'ended', side: 0, rematch: [true, false], result: { winner: 1, reason: 'damage' }, endChoice: 'c', endLocked: true });
  delete document.documentElement.dataset.lobby; // the overlay's page-wide mark: style.css hides [Box] and the menus by it
}

function endCards(root) {
  const s = section(root, 'The end card', 'Win over the victory picture, lose over the defeat picture, draw over the dimmed island, with the reasons and the statistics; the arena choice under [Fight again] online.');
  const grid = el('div', 'kit-stages');
  s.append(grid);
  const cases = [
    ['win, every enemy building destroyed', 'light', { winner: 0, reason: 'base' }, 0, true],
    ['lose, on time by damage', 'dark', { winner: 1, reason: 'damage' }, 0, false],
    ['draw, both sides at the same moment', 'light', { winner: null, reason: 'draw' }, 0, false],
    ['win as side 1, with the arena choice; lost, on the dark ground', 'dark', { winner: 0, reason: 'base' }, 1, true],
  ];
  for (const [caption, ground, result, side, choice] of cases) {
    const box = stage(grid, caption, ground, true);
    const hud = hudIn(box, { time: 400, side, result, stats: STATS });
    if (choice) {
      const row = el('div', 'level-choice');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', 'Arena');
      LEVELS.forEach((l, i) => { const b = button('', l.label, ''); b.setAttribute('aria-pressed', String(i === 1)); if (side === 1) b.disabled = true; row.append(b); });
      hud.endElement.querySelector('.match-end-card').append(row);
    }
    if (side === 1) hud.endElement.querySelector('.match-end-rematch').disabled = true;
  }
}

function sheets(root) {
  const s = section(root, 'Sheets and screens', 'The settings sheet and the debug panel in their tabs, How to play, the loading screen (also its error), the rotate notice, the page’s message and the quality note.');
  const grid = el('div', 'kit-stages');
  s.append(grid);

  // The settings sheet, one stage per tab (issue #107); the Game tab with the Leave match row (online, seated),
  // once plain and once asking.
  const values = { sound: 0.8, ambience: 0.6, haptics: true, showFps: false, hints: true, battleLog: true };
  const settings = { getSetting: (k) => values[k], setSetting: (k, v) => { values[k] = v; }, onSettingChange() {} };
  const settingsIn = (caption, tab, asking = false) => {
    const box = stage(grid, caption, 'light');
    const sheet = createSettingsSheet({ settings, preset: { name: 'medium', source: 'auto' }, onPreset() {}, onDeveloper() {} });
    const leave = createLeaveRow({ seated: () => true, leave: () => 'sent', closeSheet() {} });
    sheet.addRow(leave.element, { wide: true, last: true });
    const rows = makeHintRows({ settings, hints: { reset() {} }, howToPlay: { open() {} }, closeSheet() {} });
    for (const row of rows.rows) sheet.addRow(row);
    sheet.open();
    sheet.tabs.select(tab);
    if (asking) leave.ask(); // the question opens over the sheet (src/ui/leave_match.js)
    into(box, sheet.button, sheet.element);
    requestAnimationFrame(() => sheet.tabs.refresh());
  };
  settingsIn('The settings sheet: Sound (sliders; Haptics only where the phone can vibrate)', 'Sound');
  settingsIn('The settings sheet: Display (the quality choice, switches off; Full screen where the browser has it)', 'Display');
  settingsIn('The settings sheet: Game (rows, a switch on, Developer, Leave the battle)', 'Game');
  settingsIn('The settings sheet: Game, Leave match asking first; the body scrolls', 'Game', true);

  // The debug panel (Developer), one stage per tab.
  for (const tab of ['Stats', 'Quality', 'Overlays']) {
    const box = stage(grid, `The debug panel: ${tab}`, 'dark');
    const panel = createDebugPanel({ quality: { ...PRESETS.high }, preset: 'high', presetSource: 'auto', grid: tab === 'Overlays' });
    panel.setStats({ drawCalls: 412, triangles: 1843210, ratio: 2, maxRatio: 2, devicePixelRatio: 3, maxTextureSize: 16384, wearCell: 0.25,
      shadows: 'sun map 4096, 17 taps; ground taps, no mask',
      samplers: { max: 14, limit: 16, worst: 'terrain' }, tank: '#3 heavy 6.20 m/s, grade +4 %, x0.86, target 21 in sight, hit 72 %' });
    panel.tabs.select(tab);
    into(box, panel.element);
    requestAnimationFrame(() => panel.tabs.refresh());
  }

  // How to play, both tabs.
  for (const tab of ['Controls', 'Tanks']) {
    const box = stage(grid, `How to play: ${tab}${tab === 'Tanks' ? ' (strong / weak against by a sample table)' : ''}`, 'dark');
    const how = createHowToPlay({ table: SAMPLE_TABLE });
    how.open();
    how.tabs.select(tab);
    into(box, how.element);
    requestAnimationFrame(() => how.tabs.refresh());
  }

  let box;
  const loadingIn = (b, error) => {
    const l = el('div', error ? 'is-error' : '', `
      <img id="loading-mark" src="./assets/ui/mark.svg" alt="" width="72" height="72">
      <h1 id="loading-title">Team <span class="wordmark-accent">Tanky</span></h1>
      <div id="loading-bar"><div id="loading-fill" style="transform: scaleX(0.62)"></div></div>
      <p id="loading-line">${error ? 'levels/island_03/height.u16 could not be loaded (404)' : 'Loading trees and rocks…'}</p>
      <p id="loading-aside" aria-hidden="true">Stay tuned.</p>
      <button id="loading-retry" type="button"${error ? '' : ' hidden'}>Try again</button>`);
    l.id = 'loading';
    b.append(l);
  };
  loadingIn(stage(grid, 'The loading screen', 'dark'), false);
  loadingIn(stage(grid, 'The loading screen: a file failed', 'dark'), true);

  box = stage(grid, 'The rotate notice (a phone held upright)', 'dark');
  const rotate = el('div', '', `${icon('rotate', 56)}<p>Turn your phone sideways. The arena is wide.</p>`);
  rotate.id = 'rotate';
  rotate.style.display = 'flex';
  box.append(rotate);

  box = stage(grid, 'The page’s message (a file failed after the first frame) and the quality note', 'light');
  const message = el('div', '', 'levels/island_03/bake.png could not be loaded (404)<button type="button">Try again</button>');
  message.id = 'message';
  const note = el('div', 'note-on', 'Lighter ground for smoother play <button type="button">Reload</button>');
  note.id = 'note';
  box.append(message, note);
}

/** Builds the kit page in place of the game. */
export async function openKitPage() {
  document.documentElement.classList.add('kit-on');
  for (const id of ['view', 'vignette', 'message', 'note', 'rotate']) document.getElementById(id)?.remove();
  const root = el('main');
  root.id = 'kit';
  root.append(el('h1', 'kit-title', 'Team <span class="wordmark-accent">Tanky</span> interface kit'));
  root.append(el('p', 'kit-text', 'Every component of style.css in every state, over the island’s brightest sand and darkest forest. A stage is a phone in landscape: 844 x 390 px. wiki Art-Brand is the source.'));
  document.body.append(root);
  if (new URLSearchParams(location.search).get('kit') !== 'journey') for (const part of [tokens, icons, buttons, match, menus, lobby, endCards, sheets]) part(root);
  await (await import('../journey/ui/kit_page.js')).addJourneyKit(root); // the screens outside the battle (#267); ?kit=journey shows only them
  for (const key of ['tanky.tab.settings', 'tanky.tab.debug', 'tanky.tab.howToPlay']) try { sessionStorage.removeItem(key); } catch { /* none */ } // the kit's tabs are not the player's
  document.activeElement?.blur?.();
  scrollTo(0, 0);
  await document.fonts?.ready;
}
