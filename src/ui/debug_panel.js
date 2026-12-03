// Debug panel, built when first opened (the gear button at the top left, or ?debug): frame rate,
// draw calls, triangles, a row of buttons per quality layer (choosing another level calls
// onQuality, which reloads with it) and a switch for the grid overlay (render/grid_overlay.js).

import { QUALITY_LAYERS } from '../render/quality.js';

export function createDebugPanel({ quality, grid = false, onGrid = () => {}, onQuality = () => {} }) {
  const el = document.createElement('div');
  el.id = 'debug-panel';
  const stats = document.createElement('pre');
  const layers = document.createElement('div');
  layers.className = 'debug-layers';
  for (const l of QUALITY_LAYERS) {
    const row = document.createElement('div');
    row.className = 'debug-layer';
    const label = document.createElement('span');
    label.textContent = l.name;
    row.append(label);
    for (const level of l.levels) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = level;
      b.setAttribute('aria-pressed', String(level === quality[l.name]));
      if (level !== quality[l.name]) b.addEventListener('click', () => onQuality(l.name, level));
      row.append(b);
    }
    layers.append(row);
  }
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
    setStats({ fps, ms, drawCalls, triangles }) {
      stats.textContent =
        `${fps.toFixed(0)} fps  ${ms.toFixed(1)} ms\ncalls     ${drawCalls}\ntriangles ${triangles}`;
    },
  };
}
