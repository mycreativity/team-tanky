// The menu button (top left) and the settings sheet it opens: a sheet docked right, the full height
// of the screen, in three tabs (issue #107; sheet_tabs.js remembers the last one for the session).
// Sound: Sound and Ambience sliders and a Haptics switch (only where navigator.vibrate exists).
// Display: Quality (Auto, High, Medium, Low), a "Show frame rate" switch and a Full screen row
// (where the browser has it). Game: the rows later tasks add with sheet.addRow(element) (How to
// play, Hints, Battle log, Show hints again: above the Developer row; Leave match with {footer: true}: under every tab)
// and the Developer row that opens the debug panel. The values live in settings.js; the sheet only
// shows them. The head (title, tabs, close) stays; the body scrolls when a tab does not fit. The
// sheet closes with [x], a tap outside it and Escape. It is DOM only and never asks for a canvas
// frame: the match keeps running behind it, and the backdrop is a sibling of the canvas, so a tap
// on the sheet never reaches the map's gestures.

import { fullscreenActive, fullscreenSupported, toggleFullscreen } from './fullscreen.js';
import { QUALITY_CHOICES, qualityPressed } from './settings.js';
import { icon } from './icons.js';
import { createTabs } from './sheet_tabs.js';
import { isApp } from '../platform/app.js';

const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };
/** The sheet's tabs, in order. */
export const SETTINGS_TABS = Object.freeze(['Sound', 'Display', 'Game']);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/**
 * J08h: the Developer row exists in a test build only: with ?debug, on a device that asked for it (localStorage 'tanky.dev' = '1'), in the
 * app (a build that talks to a server it was not served from: its page is on localhost) and on any host but the live game.
 */
export function developerVisible(params, { storage = globalThis.localStorage, hostname = globalThis.location?.hostname ?? '' } = {}) {
  let asked = false;
  try { asked = storage?.getItem('tanky.dev') === '1'; } catch { /* private mode */ }
  return params.has('debug') || asked || !/^team-tanky\./.test(hostname);
}

/**
 * @param {{
 *   settings: {getSetting(k): any, setSetting(k, v): any, onSettingChange(fn): any},
 *   preset: {name: string, source: string},
 *   onPreset: (choice: string) => void,   // 'auto' | 'high' | 'medium' | 'low'; the page reloads
 *   onDeveloper: () => void, developerOpen?: () => boolean, developer?: boolean, // developer false: no Developer row (the live game)
 * }} opts
 */
export function createSettingsSheet({ settings, preset, onPreset, onDeveloper, developerOpen = () => false, developer: withDeveloper = true }) {
  const root = el('div');
  root.id = 'settings-sheet';
  root.hidden = true;
  const panel = el('div', 'sheet-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Settings');
  const head = el('div', 'sheet-head');
  const close = el('button', 'sheet-close');
  close.type = 'button';
  close.innerHTML = icon('close');
  close.setAttribute('aria-label', 'Close settings');
  head.append(el('h2', '', 'Settings'), close);
  const body = el('div', 'sheet-body');
  const tabs = createTabs({ names: SETTINGS_TABS, key: 'tanky.tab.settings', label: 'Settings', body });
  head.append(tabs.list);
  const foot = el('div', 'sheet-foot'); // under every tab: what must be one tap away, whichever tab is open (Leave match)
  panel.append(head, body, foot);
  root.append(panel);
  const pane = (name) => {
    const rows = el('div', 'sheet-rows');
    tabs.panes[name].append(rows);
    return rows;
  };
  const sound = pane('Sound'), display = pane('Display'), game = pane('Game');
  let rows = sound;

  const button = el('button');
  button.id = 'menu-button';
  button.type = 'button';
  button.title = 'Menu';
  button.setAttribute('aria-label', 'Menu');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = icon('menu');

  /** A row's label, with an icon in front when `iconName` is given (no row has one today: every row or none). */
  const labelEl = (label, iconName) => {
    const span = el('span', 'sheet-label', label);
    if (iconName) span.insertAdjacentHTML('afterbegin', icon(iconName, 20));
    return span;
  };

  const slider = (label, key, iconName) => {
    const row = el('label', 'sheet-row');
    const input = el('input');
    input.type = 'range';
    input.min = '0';
    input.max = '1';
    input.step = '0.05';
    input.value = String(settings.getSetting(key));
    const fill = () => input.style.setProperty('--value', input.value); // the filled part of the track
    input.addEventListener('input', () => { settings.setSetting(key, Number(input.value)); fill(); });
    fill();
    row.append(labelEl(label, iconName), input);
    rows.append(row);
  };

  const toggle = (label, key) => {
    const row = el('button', 'sheet-row sheet-switch');
    row.type = 'button';
    row.setAttribute('role', 'switch');
    row.append(el('span', 'sheet-label', label), el('span', 'sheet-track'));
    const show = () => row.setAttribute('aria-checked', String(settings.getSetting(key)));
    row.addEventListener('click', () => { settings.setSetting(key, !settings.getSetting(key)); show(); });
    show();
    rows.append(row);
    return row;
  };

  slider('Sound', 'sound');
  slider('Ambience', 'ambience');
  toggle('Voice', 'voice'); // the commander's lines (#157), apart from the Sound level
  if (typeof navigator !== 'undefined' && navigator.vibrate) toggle('Haptics', 'haptics');

  rows = display;
  const quality = el('div', 'sheet-row sheet-wide');
  quality.append(el('span', 'sheet-label', 'Quality'));
  const choices = el('div', 'sheet-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Quality');
  const pressed = qualityPressed(preset);
  for (const choice of QUALITY_CHOICES) {
    const b = el('button', '', QUALITY_LABEL[choice]);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(choice === pressed));
    if (choice !== pressed) b.addEventListener('click', () => onPreset(choice));
    choices.append(b);
  }
  quality.append(choices);
  rows.append(quality);
  toggle('Show frame rate', 'showFps');
  toggle('Unit symbols when zoomed out', 'unitSymbols'); // #260: a small shape over each unit that tells its type; off by default

  if (!isApp() && fullscreenSupported(document)) {
    const row = el('button', 'sheet-row sheet-switch');
    row.type = 'button';
    row.setAttribute('role', 'switch');
    row.append(labelEl('Full screen'), el('span', 'sheet-track'));
    const show = () => row.setAttribute('aria-checked', String(fullscreenActive(document)));
    row.addEventListener('click', () => { toggleFullscreen(document, screen); });
    document.addEventListener('fullscreenchange', show);
    document.addEventListener('webkitfullscreenchange', show);
    show();
    rows.append(row);
  }

  rows = game;
  const developer = el('button', 'sheet-row sheet-action sheet-wide sheet-developer');
  developer.type = 'button';
  const developerState = el('span', 'sheet-value');
  developer.append(el('span', 'sheet-label', 'Developer'), developerState);
  developer.addEventListener('click', () => { api.close(); onDeveloper(); });
  developer.hidden = !withDeveloper;
  rows.append(developer);

  const openers = [];
  const api = {
    element: root,
    /** `fn` runs each time the sheet opens (a row refreshes what it shows). */
    onOpen(fn) { openers.push(fn); },
    button,
    isOpen: () => !root.hidden,
    open() {
      if (!root.hidden) return;
      developerState.textContent = developerOpen() ? 'Hide panel' : 'Show panel';
      for (const fn of openers) fn();
      root.hidden = false;
      tabs.refresh();
      button.setAttribute('aria-expanded', 'true');
      close.focus({ preventScroll: true });
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      button.focus({ preventScroll: true });
    },
    /** The tab shown now, and a way to show another (the kit page, screenshots). */
    tabs,
    /**
     * A row for a later task: `.sheet-row` styled, in `tab` (Game by default), above Developer, or under
     * it with `last`; with `footer` under the tabs, always visible (Leave match).
     */
    addRow(row, { wide = false, tab = 'Game', last = false, footer = false } = {}) {
      row.classList.add('sheet-row');
      if (wide) row.classList.add('sheet-wide');
      if (footer) { foot.append(row); return row; }
      const into = tabs.panes[tab]?.firstChild ?? game;
      if (into === game && !last) game.insertBefore(row, developer); else into.append(row);
      return row;
    },
  };

  button.addEventListener('click', () => (api.isOpen() ? api.close() : api.open()));
  close.addEventListener('click', () => api.close());
  let downOnRoot = false; // a drag from a slider that ends on the backdrop must not close the sheet
  root.addEventListener('pointerdown', (e) => { downOnRoot = e.target === root; });
  root.addEventListener('click', (e) => { if (e.target === root && downOnRoot) api.close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && api.isOpen()) api.close(); });
  document.body.append(button, root);
  return api;
}
