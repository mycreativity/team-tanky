// Debug panel, built when first opened (the gear button at the top left, or ?debug): frame rate, draw calls, triangles, the active quality layers
// and a switch for the grid overlay (honeycomb and no-go areas, render/grid_overlay.js).

import { QUALITY_LAYERS } from '../render/quality.js';

export function createDebugPanel({ quality, grid = false, onGrid = () => {} }) {
  const el = document.createElement('div');
  el.id = 'debug-panel';
  const stats = document.createElement('pre');
  const layers = document.createElement('pre');
  layers.textContent = QUALITY_LAYERS.map((l) => `${l.name.padEnd(9)}${quality[l.name]}`).join('\n');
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
