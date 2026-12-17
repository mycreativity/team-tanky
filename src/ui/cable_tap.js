// A tap on a cable (issue #236): the nearest piece of cable within CABLE_TAP_PX of the finger, unless a unit or a building is under it. The runs are
// what power.js runsOf gives the sandbox and protocol.js decodeCable the online page: {id, side, pieces: [{id, hp, x0, z0, x1, z1, via}]}.
// What the tap then means: an own cut piece is mended by a Mule; an enemy piece is attacked by the selected units (the server's `attack` order may name a piece).
import { pieceLine } from '../sim/power.js';

export const CABLE_TAP_PX = 22;

const gap = (px, py, ax, ay, bx, by) => {
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(ax + dx * t - px, ay + dy * t - py);
};

/**
 * The piece nearest the tap (x, y) CSS px: {piece, run, d} or null. `project({x, z}) -> {x, y} | null` puts a ground point on the screen (the page adds the
 * ground's height); `covered` true when a unit or a building is under the tap: then no cable is.
 */
export function cableAt(runs, x, y, project, covered = false, px = CABLE_TAP_PX) {
  if (covered) return null;
  let best = null;
  for (const run of runs) for (const piece of run.pieces) {
    const pts = pieceLine(piece).map(project);
    if (pts.some((p) => !p)) continue;
    for (let i = 1; i < pts.length; i++) {
      const d = gap(x, y, pts[i - 1].x, pts[i - 1].y, pts[i].x, pts[i].y);
      if (d <= px && (!best || d < best.d)) best = { piece, run, d };
    }
  }
  return best;
}

/** What a tap on `hit` ({piece, run}) means for `side`: {mend: pieceId} (own, cut), {attack: pieceId} (the enemy's), or null (an own piece that is whole). */
export function cableAction(hit, side) {
  if (!hit) return null;
  if (hit.piece.side === side) return hit.piece.hp <= 0 ? { mend: hit.piece.id } : null;
  return { attack: hit.piece.id };
}
