// What the page does with a placing model (ui/placing.js) every frame, for the sandbox and the online page alike (#235):
// the full check when the outline rests, the outline kept on the screen, the squares on the ground (render/placement_view.js
// through structure_view.setPlacement) and the dock of buttons beside the outline (ui/build_mode.js setPlacement).
// Nothing runs while nothing is placed; and a frame in which nothing changed writes nothing (the view and the DOM compare first).

import { dockAt } from './placing.js';

/**
 * @param {object} placing createPlacing(...)
 * @param {{setPlacement(model, revision, squarePx)}|null} structView
 */
export function createPlaceScreen(placing, structView) {
  const dock = { x: 0, y: 0 }, view = { safe: null };
  let hadDock = false, shown = false;
  return {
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
          view.safe = env.safe;
          dockAt(view, placing.box, hadDock ? dock : null, dock);
          buildMode?.setPlacement(dock, placing.text, placing.result.ok, placing.kind);
          hadDock = true;
        }
      } else if (buildMode) { buildMode.setPlacement(null); hadDock = false; }
      shown = true;
      structView?.setPlacement(placing.model, placing.revision, squarePx);
    },
  };
}
