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
  journey = 'off', onJourney = null, // the new player journey (#267): the app has no address bar for ?journey=1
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

  // the numbers: a key column and a value column that wraps under itself (a long tank line)
  const stats = document.createElement('dl');
  stats.className = 'debug-stats';
  tabs.panes.Stats.append(stats);
  let statKeys = '', statValues = []; // the rows shown; rebuilt only when a line comes or goes (samplers, tank)
  const showStats = (lines) => {
    const keys = lines.map(([k]) => k).join(' ');
    if (keys !== statKeys) {
      statKeys = keys;
      stats.replaceChildren();
      statValues = lines.map(([key]) => {
        const dt = document.createElement('dt');
        dt.textContent = key;
        const dd = document.createElement('dd');
        stats.append(dt, dd);
        return dd;
      });
    }
    lines.forEach(([, value, warn = false], i) => {
      const dd = statValues[i];
      if (dd.textContent !== value) dd.textContent = value;
      if (dd.classList.contains('debug-warn') !== warn) dd.classList.toggle('debug-warn', warn);
    });
  };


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
  if (onJourney) addRow('new journey', ['on', 'off'], journey, onJourney);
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
  what.textContent = 'The 2 m squares and the no-go ground over the map.';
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
    setStats({ drawCalls, triangles, ratio, maxRatio, devicePixelRatio, maxTextureSize, wearCell, wearWanted, tank = null, samplers = null, autoStep = null, display = null, textures = null, shadows = null, audio = null }) {
      // The GPU's largest texture, and the wear map's cell (?sandbox) with the one asked for
      // when it did not fit (wear_stamp.js wearLayout).
      const wear = wearCell ? `, tracks ${wearCell} m${wearWanted && wearWanted !== wearCell ? ` (wanted ${wearWanted} m)` : ''}` : '';
      showStats([
        ['preset', `${preset} (${SOURCE_TEXT[presetSource] ?? presetSource})${autoStep ? `, auto step textures:${autoStep}` : ''}`],
        ['pixels', `${ratio.toFixed(2)}x of ${maxRatio.toFixed(2)}x (screen ${devicePixelRatio.toFixed(2)}x)`],
        ['calls', String(drawCalls)],
        ['triangles', String(triangles)],
        ['texture', `max ${maxTextureSize ?? '?'}${wear}`],
        ...(textures ? [['ground', textures]] : []), // #135: ASTC or JPG/PNG, and their GPU memory
        ...(shadows ? [['shadows', shadows]] : []), // #214: the sun's map and the ground shadow mask's size and memory
        ...(samplers ? [['samplers', `${samplers.max} of ${samplers.limit} (${samplers.worst})${samplers.max > samplers.limit ? ' OVER' : ''}`, samplers.max > samplers.limit]] : []),
        ...(display ? [['display', display]] : []),
        ...(audio ? [['audio', `${audio.state}, ${audio.manifest ? `${audio.decoded}/${audio.total} sounds, ${audio.failed} failed, ${audio.interrupted} interrupted, ${audio.dropped} dropped` : 'no manifest'}`, audio.failed > 0 || !audio.manifest]] : []), // #148
        ...(tank ? [['tank', tank]] : []),
      ]);
    },
  };
}
