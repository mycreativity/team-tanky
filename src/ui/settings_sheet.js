// The menu button (top left) and the settings sheet it opens: Sound and Ambience sliders, a
// Haptics switch (only where navigator.vibrate exists), Quality (Auto, High, Medium, Low), a
// "Show frame rate" switch, a Full screen row (where the browser has it) and, last, a Developer
// row that opens the debug panel. The values live in settings.js; the sheet only shows them.
// Later tasks add rows with sheet.addRow(element) (they land above the Developer row); they do
// not add corner buttons. The sheet closes with [x], a tap outside it and Escape. It is DOM
// only and never asks for a canvas frame: the match keeps running behind it, and the backdrop
// is a sibling of the canvas, so a tap on the sheet never reaches the map's gestures.

import { fullscreenActive, fullscreenSupported, toggleFullscreen } from './fullscreen.js';
import { QUALITY_CHOICES, qualityPressed } from './settings.js';
import { icon } from './icons.js';
import { isApp } from '../platform/app.js';

const QUALITY_LABEL = { auto: 'Auto', high: 'High', medium: 'Medium', low: 'Low' };

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text) e.textContent = text;
  return e;
}

/**
 * @param {{
 *   settings: {getSetting(k): any, setSetting(k, v): any, onSettingChange(fn): any},
 *   preset: {name: string, source: string},
 *   onPreset: (choice: string) => void,   // 'auto' | 'high' | 'medium' | 'low'; the page reloads
 *   onDeveloper: () => void, developerOpen?: () => boolean,
 * }} opts
 */
export function createSettingsSheet({ settings, preset, onPreset, onDeveloper, developerOpen = () => false }) {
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
  const rows = el('div', 'sheet-rows');
  panel.append(head, rows);
  root.append(panel);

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
    input.addEventListener('input', () => settings.setSetting(key, Number(input.value)));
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
  if (typeof navigator !== 'undefined' && navigator.vibrate) toggle('Haptics', 'haptics');
  toggle('Show frame rate', 'showFps');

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

  const developer = el('button', 'sheet-row sheet-action sheet-wide sheet-developer');
  developer.type = 'button';
  const developerState = el('span', 'sheet-value');
  developer.append(el('span', 'sheet-label', 'Developer'), developerState);
  developer.addEventListener('click', () => { api.close(); onDeveloper(); });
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
      button.setAttribute('aria-expanded', 'true');
      close.focus({ preventScroll: true });
    },
    close() {
      if (root.hidden) return;
      root.hidden = true;
      button.setAttribute('aria-expanded', 'false');
      button.focus({ preventScroll: true });
    },
    /** A row for a later task (How to play, Leave match): `.sheet-row` styled, above Developer. */
    addRow(row, { wide = false } = {}) {
      row.classList.add('sheet-row');
      if (wide) row.classList.add('sheet-wide');
      rows.insertBefore(row, developer);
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
