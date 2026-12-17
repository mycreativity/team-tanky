// What the ground shows while a building is being placed (#235): thin pale square lines under the outline and a few
// squares round it, fading out; muted rust on the squares that are in the way; a small arrow where units drive out.
// Nothing else is coloured. Drawn as ground marks (tank_view.js createGroundMarks: draped on the drawn terrain, over the
// sea too, a constant width on the screen), in a mesh of its own that is only visible while placing.
//
// Cost: the marks are written when the outline, its answer or the zoom step changes (show(model, revision)), and not in
// any other frame; with no outline the mesh is hidden and nothing runs.

import { createGroundMarks } from './tank_view.js';
import { DOORS_OF } from '../sim/doors.js';
import { SQUARE } from '../sim/structures.js';

export const PLACE_LOOK = {
  ring: 3, // squares drawn round the building
  pale: '#efe9dc', // the squares and the outline
  rust: '#b4573b', // a square in the way: muted, not the red of a warning
  arrow: '#f6f1e4',
  alpha: [0.55, 0.32, 0.18, 0.08], // by squares from the building: under it, 1, 2, 3 away
  outlineAlpha: 0.95,
  rustFill: 0.34, rustLine: 0.8,
  linePx: 0.5, outlinePx: 1.1, arrowPx: 1.3, // half widths, CSS px
  cablePx: 1.3, cableAlpha: 0.9, cableMoving: 0.4, // the cable the Mule will lay (#234): pale, rust without power; fainter and straight while the outline moves
  minLinePx: 6, // a square narrower than this on the screen has no lines: only the outline stays
  plannedAlpha: 0.7, plannedFill: 0.1, plannedPx: 1.0, // an ordered place that no Mule has begun: a calm outline, nothing more
  capacity: 8192, // vertices (an HQ with its ring is about 2500)
};

const _f = { x: 0, z: 0, heading: 0, length: SQUARE, width: SQUARE };
const _pt = [{ x: 0, z: 0 }];
const _a = { x: 0, z: 0 };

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

  /** model: {fp, kind, cells: [{x, z}] in the way, cable: power.js cablePreview or null}; the squares are those of the grid the sim uses (cell centres on the level's origin + k * SQUARE, fp snaps to them). */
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
    const lim = model.limits; // 'edge': the squares whose centre is closer to the map edge than this building may be
    if (lim) for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const cx = x0 + (i + 0.5) * SQUARE, cz = z0 + (j + 0.5) * SQUARE;
      if (cx < lim.x0 || cx > lim.x1 || cz < lim.z0 || cz > lim.z1) bad.add(j * nx + i);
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
    const cable = model.cable?.points;
    if (cable) builder.line(cable[0].x, cable[0].z, cable.slice(1), L.cablePx, model.cable.ok ? L.pale : L.rust, model.cable.whole ? L.cableAlpha : L.cableMoving);
    // where units come out: an arrow from the front edge at the build door's lane, outward along the heading
    if (DOORS_OF[model.kind]) {
      const door = DOORS_OF[model.kind][0], c = Math.cos(fp.heading), n = Math.sin(fp.heading), u0 = fp.length / 2 + 0.5, u1 = u0 + 5, v = door.v;
      const at = (u, w) => { _a.x = fp.x + u * c - w * n; _a.z = fp.z + u * n + w * c; return _a; };
      const tail = at(u0, v), tx = tail.x, tz = tail.z, tip = at(u1, v), px = tip.x, pz = tip.z;
      seg(tx, tz, px, pz, L.arrowPx, L.arrow, 0.9);
      for (const k of [1, -1]) {
        const w = at(u1 - 1.5, v + 1.2 * k);
        _pt[0].x = px; _pt[0].z = pz;
        builder.line(w.x, w.z, _pt, L.arrowPx, L.arrow, 0.9);
      }
    }
    builder.end();
  }

  // the own ordered places (jobs.js plannedOf): an outline and a faint fill each, redrawn only when the list changes
  const plan = createGroundMarks(terrainUniforms, 2048);
  plan.mesh.name = 'planned places'; plan.mesh.visible = false;
  let planKey = '';
  function showPlanned(list) {
    let key = '';
    for (const f of list) key += `${f.x},${f.z},${f.dir};`;
    if (key === planKey) return;
    planKey = key;
    plan.mesh.visible = list.length > 0;
    plan.builder.begin();
    for (const f of list) {
      plan.builder.fillRect(f, -0.05, PLACE_LOOK.pale, PLACE_LOOK.plannedFill);
      plan.builder.outlineRect(f, 0, PLACE_LOOK.plannedPx, PLACE_LOOK.pale, PLACE_LOOK.plannedAlpha);
    }
    plan.builder.end();
  }

  return {
    mesh,
    plannedMesh: plan.mesh,
    /** The own ordered places: footprints {x, z, heading, length, width, dir}; the same list draws nothing again. */
    showPlanned,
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
