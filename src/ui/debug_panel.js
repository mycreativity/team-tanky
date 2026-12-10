// Debug panel, built when first opened (the settings sheet's Developer row, or ?debug): docked left,
// the full height of the screen, in three tabs (issue #107; sheet_tabs.js remembers the last one for
// the session, also across the reload a quality level makes). Stats: draw calls, triangles, the pixel
// ratio and the preset; with a tank selected, a `tank` line: its speed, the grade along its heading,
// the uphill factor and whether it sees its attack target, with the chance a shot hits it now
// (main.js tankLine). Quality: a row of preset buttons (high, medium, low; choosing one calls
// onPreset, which reloads with it) and a row of buttons per quality layer (choosing another level
// calls onQuality, which reloads with it). Overlays: a switch for the grid overlay
// (render/grid_overlay.js). [x] calls onClose. The frame rate is in the always-visible readout (main.js).
// The head leaves room for the menu button, which stays on top of the panel's corner.

import { QUALITY_LAYERS, PRESET_NAMES } from '../render/quality.js';
import { icon } from './icons.js';
import { createTabs } from './sheet_tabs.js';

const SOURCE_TEXT = { url: 'from the URL', stored: 'remembered', auto: 'picked for this device' };
/** The panel's tabs, in order. */
export const DEBUG_TABS = Object.freeze(['Stats', 'Quality', 'Overlays']);

export function createDebugPanel({
  quality, preset, presetSource = 'auto', grid = false, onGrid = () => {}, onQuality = () => {}, onPreset = () => {}, onClose = () => {},
}) {
  const el = document.createElement('div');
  el.id = 'debug-panel';
  el.setAttribute('role', 'region');
  el.setAttribute('aria-label', 'Debug');
  const head = document.createElement('div');
  head.className = 'debug-head';
  const title = document.createElement('span');
  title.className = 'debug-title';
  title.textContent = 'Debug';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'debug-close';
  close.innerHTML = icon('close');
  close.setAttribute('aria-label', 'Close the debug panel');
  close.addEventListener('click', () => onClose());
  const body = document.createElement('div');
  body.className = 'debug-body';
  const tabs = createTabs({ names: DEBUG_TABS, key: 'tanky.tab.debug', label: 'Debug', body });
  head.append(title, close, tabs.list);

  const stats = document.createElement('pre');
  tabs.panes.Stats.append(stats);

  const note = document.createElement('p');
  note.className = 'debug-note';
  note.textContent = 'Choosing a level reloads the page.';
  const layers = document.createElement('div');
  layers.className = 'debug-layers';
  const addRow = (name, levels, active, onChoose) => {
    const row = document.createElement('div');
    row.className = 'debug-layer';
    const label = document.createElement('span');
    label.textContent = name;
    const choices = document.createElement('div');
    choices.className = 'debug-choices';
    row.append(label, choices);
    for (const level of levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = level;
      b.setAttribute('aria-pressed', String(level === active));
      if (level !== active) b.addEventListener('click', () => onChoose(level));
      choices.append(b);
    }
    layers.append(row);
    return row;
  };
  addRow('preset', PRESET_NAMES, preset, onPreset).classList.add('debug-preset');
  for (const l of QUALITY_LAYERS) addRow(l.name, l.levels, quality[l.name], (level) => onQuality(l.name, level));
  tabs.panes.Quality.append(note, layers);

  // the grid overlay: a switch like the settings sheet's, with what it draws under its name
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'debug-toggle';
  toggle.setAttribute('role', 'switch');
  const track = document.createElement('span');
  track.className = 'debug-track';
  const words = document.createElement('span');
  words.className = 'debug-words';
  const name = document.createElement('span');
  name.className = 'debug-name';
  name.textContent = 'Grid';
  const what = document.createElement('span');
  what.className = 'debug-what';
  what.textContent = 'Hexes and the no-go ground over the map.';
  words.append(name, what);
  toggle.append(track, words);
  let gridOn = grid;
  const showGrid = () => toggle.setAttribute('aria-checked', String(gridOn));
  toggle.addEventListener('click', () => { gridOn = !gridOn; showGrid(); onGrid(gridOn); });
  showGrid();
  tabs.panes.Overlays.append(toggle);

  el.append(head, body);
  document.body.append(el);
  return {
    element: el,
    tabs,
    setGrid(on) { gridOn = !!on; showGrid(); },
    setStats({ drawCalls, triangles, ratio, maxRatio, devicePixelRatio, maxTextureSize, wearCell, wearWanted, tank = null, samplers = null, autoStep = null }) {
      // The GPU's largest texture, and the wear map's cell (?sandbox) with the one asked for
      // when it did not fit (wear_stamp.js wearLayout).
      const wear = wearCell ? `, tracks ${wearCell} m${wearWanted && wearWanted !== wearCell ? ` (wanted ${wearWanted} m)` : ''}` : '';
      stats.textContent =
        `preset    ${preset} (${SOURCE_TEXT[presetSource] ?? presetSource})${autoStep ? `, auto step textures:${autoStep}` : ''}\n` +
        `pixels    ${ratio.toFixed(2)}x of ${maxRatio.toFixed(2)}x (screen ${devicePixelRatio.toFixed(2)}x)\n` +
        `calls     ${drawCalls}\ntriangles ${triangles}\n` +
        `texture   max ${maxTextureSize ?? '?'}${wear}` +
        (samplers ? `\nsamplers  ${samplers.max} of ${samplers.limit} (${samplers.worst})${samplers.max > samplers.limit ? ' OVER' : ''}` : '') +
        (tank ? `\ntank      ${tank}` : '');
    },
  };
}
