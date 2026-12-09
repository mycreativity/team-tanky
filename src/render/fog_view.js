// Fog of war, the picture (t37). Owns the vision texture the haze chunk of every hazed material
// samples (stage.js hazeUniforms uFogTex: terrain, props, water, decals, wrecks, bases, tanks).
// Why in the materials and not a composite pass: the haze chunk already has the world position and
// runs in every island shader, so the fog costs one bilinear texture fetch per fragment there, and
// no extra full-screen pass, render target or depth read (phones).
//
// The texture is RG8, one texel per VISION_CELL (4 m) cell: r the vision of the previous update, g
// of the next; the shader mixes them by uFogT, which this runs 0 to 1 in EASE_S. So the 4 Hz
// updates look continuous. Linear filtering and the soft rim (EDGE metres) make the edge smooth.
// update(units, side, hqs, now) costs a grid fill and a 2 x 62 KB upload at most every UPDATE_S.

import * as THREE from 'three';
import { buildVisionGrid, createVisionGrid } from '../sim/vision.js';
import { hazeUniforms } from './stage.js';

export const FOG_STRENGTH = 0.9; // view constant (not a RULES value): how far fogged ground goes towards its fogged colour (about 40 to 45 % darker overall, see stage.js; owner 7 December 2026: a little denser)
export const UPDATE_S = 0.25; // seconds between vision updates
export const EASE_S = 0.3; // seconds the picture takes to follow an update
const EDGE = 14; // metres, the soft rim of a vision circle

export function createFogView(level) {
  const grid = createVisionGrid(level);
  const { nx, nz } = grid;
  const data = new Uint8Array(nx * nz * 2); // r previous, g next
  const tex = new THREE.DataTexture(data, nx, nz, THREE.RGFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  hazeUniforms.uFogRect.value.set(grid.minX, grid.minZ, 1 / (nx * grid.cell), 1 / (nz * grid.cell));
  const source = { level, tanks: null, hqs: null, structures: null }; // buildVisionGrid reads a match-like object
  let on = false, lastAt = -Infinity, easeStart = 0, animating = false;

  function setOn(v) {
    if (v === on) return;
    on = v;
    hazeUniforms.uFogAmt.value = v ? FOG_STRENGTH : 0;
    hazeUniforms.uFogTex.value = v ? tex : null;
    lastAt = -Infinity;
    if (v) data.fill(0); // the first update shows at once (see below)
  }

  return {
    /** True while the fog is easing (the page must keep drawing). */
    get animating() { return animating; },
    get on() { return on; },
    /** The grid of the last update (a debug read: tanky.fog). */
    grid,
    /**
     * Once per drawn frame. `side` 0 | 1 shows the fog for it, anything else switches it off;
     * `units` the live tanks the page knows, `hqs` the two HQs ({x, z, hp}); `now` seconds; `structures` the known
     * placed buildings (story 09: finished ones of a kind with vision see, as vision.js visibleTo).
     */
    update(units, side, hqs, now, structures = null) {
      const want = side === 0 || side === 1;
      setOn(want);
      if (!want) { animating = false; return; }
      if (now - lastAt >= UPDATE_S) {
        const first = lastAt === -Infinity;
        lastAt = now;
        const t = first ? 1 : Math.min(1, (now - easeStart) / EASE_S);
        source.tanks = units; source.hqs = hqs; source.structures = structures;
        // The picture now becomes the "previous" state, then the new vision is the "next".
        for (let i = 0; i < nx * nz; i++) {
          const prev = first ? 0 : data[2 * i] + (data[2 * i + 1] - data[2 * i]) * t;
          data[2 * i] = prev;
        }
        buildVisionGrid(source, side, grid, EDGE);
        for (let i = 0; i < nx * nz; i++) data[2 * i + 1] = grid.data[i];
        if (first) for (let i = 0; i < nx * nz; i++) data[2 * i] = data[2 * i + 1]; // no fade-in from darkness at the start
        tex.needsUpdate = true;
        easeStart = now;
      }
      const t = Math.min(1, (now - easeStart) / EASE_S);
      hazeUniforms.uFogT.value = t;
      animating = t < 1;
    },
    /** Story 01: `on` while the page aims a Scorpion: the fogged ground is hatched (stage.js uFogAim), not a target. */
    setAim(v) { hazeUniforms.uFogAim.value = v && on ? 1 : 0; },
    dispose() { setOn(false); hazeUniforms.uFogAim.value = 0; tex.dispose(); },
  };
}
