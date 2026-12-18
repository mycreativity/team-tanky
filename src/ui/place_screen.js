// What the page does with a placing model (ui/placing.js) every frame, for the sandbox and the online page alike (#235):
// the full check when the outline rests, the outline kept on the screen, the squares on the ground (render/placement_view.js
// through structure_view.setPlacement) and the dock of buttons beside the outline (ui/build_mode.js setPlacement).
// Nothing runs while nothing is placed; and a frame in which nothing changed writes nothing (the view and the DOM compare first).

import { DOCK, dockAt } from './placing.js';

const DOCK_TOP = 56; // px: under the HUD bar
export const SWALLOW_MS = 400; // after [OK] or [cancel] a tap on the dock's place is not a tap on the map: a double tap would send the selected unit there

/**
 * @param {object} placing createPlacing(...)
 * @param {{setPlacement(model, revision, squarePx)}|null} structView
 */
const HINT_W = 280, HINT_H = 42, TOP_Y = 83, BOTTOM_UP = 117; // px: the hint line's size, where it sits at the top and how high above the bottom edge
const area = (b, x0, y0, x1, y1) => Math.max(0, Math.min(b.x1, x1) - Math.max(b.x0, x0)) * Math.max(0, Math.min(b.y1, y1) - Math.max(b.y0, y0));
/** Whether the hint line goes to the bottom centre: when the outline's box covers less of the line there than at the top. */
export function hintBottom(env, box) {
  const x0 = env.width / 2 - HINT_W / 2, x1 = x0 + HINT_W, yb = env.height - BOTTOM_UP;
  return area(box, x0, yb, x1, yb + HINT_H) < area(box, x0, TOP_Y, x1, TOP_Y + HINT_H);
}

export function createPlaceScreen(placing, structView) {
  const dock = { x: 0, y: 0 }, view = { safe: { x0: 0, y0: 0, x1: 0, y1: 0 } };
  let hadDock = false, shown = false, endedAt = -Infinity;
  const gone = { x: 0, y: 0 }; // where the dock stood when placing ended
  return {
    /** Placing ended (confirmed, cancelled, left) at clock `now` ms (performance.now): remember where the dock stood. */
    ended(now) { if (hadDock) { gone.x = dock.x; gone.y = dock.y; endedAt = now; } },
    /** Whether a tap at (x, y) at `now` ms falls on the place of the dock that has just gone (then the page ignores it). */
    swallows(x, y, now) {
      return now - endedAt < SWALLOW_MS && x >= gone.x - 12 && x <= gone.x + DOCK.w + 12 && y >= gone.y - 12 && y <= gone.y + DOCK.h + 12;
    },
    /** One frame at clock `t` seconds; `env` the screen (null without one: no squares' lines, no dock); `buildMode` the DOM (or null). */
    frame(t, env, buildMode) {
      if (!placing.active) {
        if (shown) { shown = false; structView?.setPlacement(null); }
        if (hadDock) { hadDock = false; buildMode?.setPlacement(null); }
        return;
      }
      placing.tick(t);
      let squarePx = 99;
      if (env) {
        placing.keepInView(env);
        if (placing.measure(env)) {
          squarePx = placing.box.squarePx;
          view.safe.x0 = 8; view.safe.y0 = DOCK_TOP; view.safe.x1 = env.width - 8; view.safe.y1 = env.height - 8; // the dock stays under the HUD bar
          dockAt(view, placing.box, hadDock ? dock : null, dock);
          buildMode?.setPlacement(dock, placing.text || placing.note, placing.result.ok, placing.kind, placing.tone);
          hadDock = true;
          if (buildMode?.setHintSpot) buildMode.setHintSpot(hintBottom(env, placing.box, buildMode));
        }
      } else if (buildMode) { buildMode.setPlacement(null); hadDock = false; }
      shown = true;
      structView?.setPlacement(placing.model, placing.revision, squarePx);
    },
  };
}
