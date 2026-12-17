// What the ground shows while a building is being placed (#235): thin pale square lines under the outline and a few
// squares round it, fading out; muted rust on the squares that are in the way; a small arrow where units drive out.
// Nothing else is coloured. Drawn as ground marks (tank_view.js createGroundMarks: draped on the drawn terrain, over the
// sea too, a constant width on the screen), in a mesh of its own that is only visible while placing.
//
// Cost: the marks are written when the outline, its answer or the zoom step changes (show(model, revision)), and not in
// any other frame; with no outline the mesh is hidden and nothing runs.

import { createGroundMarks } from './tank_view.js';
import { DOORS_OF, doorPlane } from '../sim/doors.js';
import { SQUARE } from '../sim/structures.js';

export const PLACE_LOOK = {
  ring: 3, // squares drawn round the building
  pale: '#efe9dc', // the squares and the outline
  rust: '#b4573b', // a square in the way: muted, not the red of a warning
  arrow: '#f6f1e4',
  alpha: [0.55, 0.32, 0.18, 0.08], // by squares from the building: under it, 1, 2, 3 away
  outlineAlpha: 0.95,
  rustFill: 0.4, rustLine: 0.8,
  linePx: 0.5, outlinePx: 1.1, arrowPx: 1.3, // half widths, CSS px
  minLinePx: 6, // a square narrower than this on the screen has no lines: only the outline stays
  capacity: 8192, // vertices (an HQ with its ring is about 2500)
};

const _f = { x: 0, z: 0, heading: 0, length: SQUARE, width: SQUARE };
const _pt = [{ x: 0, z: 0 }];
const _pts3 = [{ x: 0, z: 0 }, { x: 0, z: 0 }];

/**
 * @param {object} terrainUniforms terrain_view.js `uniforms`: the marks lie on the drawn ground
 * @returns {{mesh, show(model, revision, squarePx), hide()}}
 */
export function createPlacementView(terrainUniforms) {
  const { mesh, builder } = createGroundMarks(terrainUniforms, PLACE_LOOK.capacity);
  mesh.name = 'placement squares';
  mesh.visible = false;
  let shown = false, lastRev = -1, lastLines = null;

  const seg = (x0, z0, x1, z1, px, hex, alpha) => { _pt[0].x = x1; _pt[0].z = z1; builder.line(x0, z0, _pt, px, hex, alpha); };

  /** model: {fp, kind, cells: [{x, z}] in the way}; the squares are those of the grid the sim uses (cell centres on the level's origin + k * SQUARE, fp snaps to them). */
  function draw(model, lines) {
    const L = PLACE_LOOK, fp = model.fp, N = L.ring;
    const hx = (fp.dir % 2 ? fp.width : fp.length) / 2, hz = (fp.dir % 2 ? fp.length : fp.width) / 2;
    const x0 = fp.x - hx - N * SQUARE, z0 = fp.z - hz - N * SQUARE; // the corner of the drawn area
    const nx = Math.round(hx * 2 / SQUARE) + 2 * N, nz = Math.round(hz * 2 / SQUARE) + 2 * N;
    const dist = (i, j) => Math.max(0, N - i, i - (nx - N - 1), N - j, j - (nz - N - 1)); // squares outside the building
    const alphaOf = (i, j) => (i < 0 || j < 0 || i >= nx || j >= nz ? 0 : L.alpha[Math.min(dist(i, j), L.alpha.length - 1)]);
    builder.begin();
    // the squares in the way
    const bad = new Set();
    for (const c of model.cells) {
      const i = Math.round((c.x - SQUARE / 2 - x0) / SQUARE), j = Math.round((c.z - SQUARE / 2 - z0) / SQUARE);
      if (i >= 0 && j >= 0 && i < nx && j < nz) bad.add(j * nx + i);
    }
    for (const k of bad) {
      const i = k % nx, j = (k - i) / nx;
      _f.x = x0 + (i + 0.5) * SQUARE; _f.z = z0 + (j + 0.5) * SQUARE;
      builder.fillRect(_f, -0.05, L.rust, L.rustFill);
    }
    if (lines) {
      // every edge once: the left edge and the top edge of each square, then the right column's and the bottom row's
      for (let j = 0; j < nz; j++) {
        for (let i = 0; i <= nx; i++) {
          const a = Math.max(alphaOf(i - 1, j), alphaOf(i, j));
          if (a > 0) {
            const hot = bad.has(j * nx + i) || bad.has(j * nx + i - 1);
            seg(x0 + i * SQUARE, z0 + j * SQUARE, x0 + i * SQUARE, z0 + (j + 1) * SQUARE, L.linePx, hot ? L.rust : L.pale, hot ? Math.max(a, L.rustLine * 0.6) : a);
          }
        }
      }
      for (let j = 0; j <= nz; j++) {
        for (let i = 0; i < nx; i++) {
          const a = Math.max(alphaOf(i, j - 1), alphaOf(i, j));
          if (a > 0) {
            const hot = bad.has(j * nx + i) || bad.has((j - 1) * nx + i);
            seg(x0 + i * SQUARE, z0 + j * SQUARE, x0 + (i + 1) * SQUARE, z0 + j * SQUARE, L.linePx, hot ? L.rust : L.pale, hot ? Math.max(a, L.rustLine * 0.6) : a);
          }
        }
      }
    }
    builder.outlineRect(fp, 0, L.outlinePx, L.pale, L.outlineAlpha);
    // where units come out: an arrow from the build door, outward
    if (DOORS_OF[model.kind]) {
      const d = doorPlane({ ...fp, kind: model.kind }, 0), len = 5;
      const tipX = d.x + d.nx * (len + 1), tipZ = d.z + d.nz * (len + 1), bx = d.x + d.nx * 1.2, bz = d.z + d.nz * 1.2;
      seg(bx, bz, tipX, tipZ, L.arrowPx, L.arrow, 0.9);
      for (const s of [1, -1]) {
        _pts3[0].x = tipX - d.nx * 1.5 + d.tx * 1.2 * s; _pts3[0].z = tipZ - d.nz * 1.5 + d.tz * 1.2 * s;
        _pts3[1].x = tipX; _pts3[1].z = tipZ;
        builder.line(_pts3[0].x, _pts3[0].z, _pts3.slice(1), L.arrowPx, L.arrow, 0.9);
      }
    }
    builder.end();
  }

  return {
    mesh,
    /**
     * The marks for `model` ({fp, kind, cells}); redrawn only when `revision` or the lines' state (`squarePx`, the size of
     * one square on the screen) changed. null hides everything.
     */
    show(model, revision, squarePx) {
      if (!model) { this.hide(); return; }
      const lines = squarePx >= PLACE_LOOK.minLinePx;
      if (shown && revision === lastRev && lines === lastLines) return;
      shown = true; lastRev = revision; lastLines = lines;
      draw(model, lines);
      mesh.visible = true;
    },
    hide() {
      if (!shown) return;
      shown = false; lastRev = -1; lastLines = null;
      mesh.visible = false;
    },
  };
}
