// Debug panel, only built with ?debug: frame rate, draw calls, triangles and the active quality layers.

import { QUALITY_LAYERS } from '../render/quality.js';

export function createDebugPanel({ quality }) {
  const el = document.createElement('div');
  el.id = 'debug-panel';
  const stats = document.createElement('pre');
  const layers = document.createElement('pre');
  layers.textContent = QUALITY_LAYERS.map((l) => `${l.name.padEnd(9)}${quality[l.name]}`).join('\n');
  el.append(stats, layers);
  document.body.append(el);
  return {
    element: el,
    setStats({ fps, ms, drawCalls, triangles }) {
      stats.textContent =
        `${fps.toFixed(0)} fps  ${ms.toFixed(1)} ms\ncalls     ${drawCalls}\ntriangles ${triangles}`;
    },
  };
}
