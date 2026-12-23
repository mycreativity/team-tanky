// What the page does with a placing model (ui/placing.js) every frame, for the sandbox and the online page alike (#235):
// the full check when the outline rests, the outline kept on the screen, the squares on the ground (render/placement_view.js
// through structure_view.setPlacement), the bar and the title (ui/build_mode.js setPlacement) and the reason beside the outline
// (setReason; design J08b, #400). Nothing runs while nothing is placed; and a frame in which nothing changed writes nothing (the
// view and the DOM compare first).

import { BAR, barWidth, chipAt } from './placing.js';

export const SWALLOW_MS = 400; // after [Build] or [Cancel] a tap where the bar stood is not a tap on the map: a double tap would send the selected unit there
const EDGE = 8; // px the reason keeps from the screen's edge
const THUMB = 12; // px round the bar that count as the bar
const NO_RECTS = Object.freeze([]);

/**
 * @param {object} placing createPlacing(...)
 * @param {{setPlacement(model, revision, squarePx)}|null} structView
 */
export function createPlaceScreen(placing, structView) {
  const chip = { x: 0, y: 0, side: -1 }, view = { x0: EDGE, y0: EDGE, x1: 0, y1: 0 };
  let shown = null, screen = null, dom = null; // the kind whose bar is on the screen, that screen, and the DOM part that shows it
  let endedAt = -Infinity, goneX = 0, goneY = 0; // when placing ended, and the top left of the bar that went
  return {
    /** Placing ended (confirmed, cancelled, left) at clock `now` ms (performance.now): remember where the bar stood, with the phone's safe edges that it keeps clear of (barSize). Before placing.stop(). */
    ended(now) {
      if (!shown || !screen) return;
      const { w, h } = dom?.barSize() ?? { w: barWidth(shown), h: BAR.h };
      endedAt = now; goneX = screen.width - w - THUMB; goneY = screen.height - h - THUMB;
    },
    /** Whether a tap at (x, y) at `now` ms falls on the place of the bar that has just gone, in the bottom right corner (then the page ignores it). */
    swallows: (x, y, now) => now - endedAt < SWALLOW_MS && x >= goneX && y >= goneY,
    /** One frame at clock `t` seconds; `env` the screen (null without one: no squares' lines, no reason); `buildMode` the DOM (or null). */
    frame(t, env, buildMode) {
      if (!placing.active) {
        if (shown) { shown = null; structView?.setPlacement(null); buildMode?.setPlacement(null); buildMode?.setReason(null); }
        return;
      }
      placing.tick(t);
      if (placing.kind !== shown) { shown = placing.kind; chip.side = -1; }
      dom = buildMode;
      buildMode?.setPlacement(shown, placing.result.ok); // first: the outline is kept clear of the bar where it stands (env.avoid measures it)
      let squarePx = 99, said = false;
      if (env) {
        screen = env;
        if (placing.keepInView(env)) buildMode?.setPlacement(shown, placing.result.ok);
        if (placing.measure(env)) {
          squarePx = placing.box.squarePx;
          if (buildMode && placing.text) {
            view.x1 = env.width - EDGE; view.y1 = env.height - EDGE;
            chipAt(view, placing.box, buildMode.reasonSize(placing.text), env.avoid ?? NO_RECTS, chip);
            buildMode.setReason(chip, placing.text, placing.tone);
            said = true;
          }
        }
      }
      if (!said) buildMode?.setReason(null);
      structView?.setPlacement(placing.model, placing.revision, squarePx);
    },
  };
}
