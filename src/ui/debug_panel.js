// Debug panel, built when first opened (the gear button at the top left, or ?debug): draw calls,
// triangles, the pixel ratio and the preset, a row of preset buttons (high, medium, low;
// choosing one calls onPreset, which reloads with it), a row of buttons per quality layer
// (choosing another level calls onQuality, which reloads with it) and a switch for the grid
// overlay (render/grid_overlay.js). The frame rate is in the always-visible readout (main.js).
// With a tank selected, a `tank` line: its speed, the grade along its heading, the uphill factor
// and whether it sees its attack target, with the chance a shot hits it now (main.js tankLine).

import { QUALITY_LAYERS, PRESET_NAMES } from '../render/quality.js';

const SOURCE_TEXT = { url: 'from the URL', stored: 'remembered', auto: 'picked for this device' };

export function createDebugPanel({
  quality, preset, presetSource = 'auto', grid = false, onGrid = () => {}, onQuality = () => {}, onPreset = () => {},
}) {
  const el = document.createElement('div');
  el.id = 'debug-panel';
  const stats = document.createElement('pre');
  const layers = document.createElement('div');
  layers.className = 'debug-layers';
  const addRow = (name, levels, active, onChoose) => {
    const row = document.createElement('div');
    row.className = 'debug-layer';
    const label = document.createElement('span');
    label.textContent = name;
    row.append(label);
    for (const level of levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = level;
      b.setAttribute('aria-pressed', String(level === active));
      if (level !== active) b.addEventListener('click', () => onChoose(level));
      row.append(b);
    }
    layers.append(row);
    return row;
  };
  addRow('preset', PRESET_NAMES, preset, onPreset).classList.add('debug-preset');
  for (const l of QUALITY_LAYERS) addRow(l.name, l.levels, quality[l.name], (level) => onQuality(l.name, level));
  const toggle = document.createElement('label');
  toggle.className = 'debug-toggle';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = grid;
  box.addEventListener('change', () => onGrid(box.checked));
  toggle.append(box, ' grid (hexes, no-go)');
  el.append(stats, layers, toggle);
  document.body.append(el);
  return {
    element: el,
    setGrid(on) { box.checked = on; },
    setStats({ drawCalls, triangles, ratio, maxRatio, devicePixelRatio, maxTextureSize, wearCell, wearWanted, tank = null, samplers = null, autoStep = null, display = null }) {
      // The GPU's largest texture, and the wear map's cell (?sandbox) with the one asked for
      // when it did not fit (wear_stamp.js wearLayout).
      const wear = wearCell ? `, tracks ${wearCell} m${wearWanted && wearWanted !== wearCell ? ` (wanted ${wearWanted} m)` : ''}` : '';
      stats.textContent =
        `preset    ${preset} (${SOURCE_TEXT[presetSource] ?? presetSource})${autoStep ? `, auto step textures:${autoStep}` : ''}\n` +
        `pixels    ${ratio.toFixed(2)}x of ${maxRatio.toFixed(2)}x (screen ${devicePixelRatio.toFixed(2)}x)\n` +
        `calls     ${drawCalls}\ntriangles ${triangles}\n` +
        `texture   max ${maxTextureSize ?? '?'}${wear}` +
        (samplers ? `\nsamplers  ${samplers.max} of ${samplers.limit} (${samplers.worst})${samplers.max > samplers.limit ? ' OVER' : ''}` : '') +
        (display ? `\ndisplay   ${display}` : '') +
        (tank ? `\ntank      ${tank}` : '');
    },
  };
}
