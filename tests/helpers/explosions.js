// What the combat view (src/render/combat_view.js) draws of its explosions, read from what the graphics card gets (blast_film_view.js).
import { readFileSync } from 'node:fs';

export const SHEET = JSON.parse(readFileSync(new URL('../../assets/effects/explosion.json', import.meta.url)));

/**
 * Every picture on screen now, the ones drawn first in front: {wave: metres across, shows, x, y, z} or {film, fire: metres across, picture: which one of the film,
 * shows: its opacity, flip, burns: of a fire that goes on, x, y, z, middle: how high over (x, z) `camera` sees the middle of the part that is drawn}.
 */
export function explosionsIn(view, camera) {
  const mesh = view.group.getObjectByName('explosions'), g = mesh.geometry, up = camera.matrixWorld.elements[5], out = []; // up: how long a metre of height is on the screen
  const get = (n, k) => g.attributes[n].array.subarray(k * g.attributes[n].itemSize, (k + 1) * g.attributes[n].itemSize);
  for (let k = 0; mesh.visible && k < g.instanceCount; k++) {
    const at = get('aAt', k), look = get('aLook', k), cell = get('aCells', k), box = get('aBox', k), place = { shows: look[3], x: at[0], y: at[1], z: at[2] };
    if (at[3] < 0) { out.push({ wave: look[0], ...place }); continue; }
    const u = cell[0] * SHEET.width + 1, v = cell[1] * SHEET.height + 1;
    const [film, f] = Object.entries(SHEET.films).find(([, f]) => u > f.x && u < f.x + f.cols * f.cell && v > f.y && v < f.y + Math.ceil(f.at.length / f.cols) * f.cell);
    out.push({ film, fire: look[0] * f.fire, picture: Math.floor((v - f.y) / f.cell) * f.cols + Math.floor((u - f.x) / f.cell), flip: look[2], burns: get('aMore', k)[1] !== 1 || get('aFrame', k)[3] === 0, middle: at[1] + (0.5 - (box[1] + box[3]) / 2) * look[0] / up, ...place }); // tongues of flame are drawn taller, their smoke without fire
  }
  return out;
}
