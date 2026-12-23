// The camera's glide (a tap on an edge marker, an HQ that goes up, the result) and where the view stands behind the result of a battle (#454). They move the rig's
// focus and width; main.js draws. Apart from main.js so that the tests run them on the real rig.

import { viewAxes } from './view_yaw.js';
import { GLIDE, besideCard, glidePoint, glideWidth } from './hq_climax.js';
import { DRIFT, driftAt, widerFor, worstPlace } from './result_view.js';
import { GLIDE_S, glideAt } from '../ui/awareness.js';

/** The glide of `rig`: `on` while it runs; a pan, a zoom and the end of the battle set it off. Times in seconds. */
export function createGlide(rig) {
  const at = { x: 0, z: 0 };
  const g = {
    on: false, x0: 0, z0: 0, x1: 0, z1: 0, w0: 0, w1: null, t0: 0, dur: GLIDE_S,
    /** To (x, z), and to `width` metres across (null: as wide as it is), from `now` on. */
    to(x, z, width, dur, now) { Object.assign(g, { on: true, x0: rig.focus.x, z0: rig.focus.z, x1: x, z1: z, w0: rig.viewWidth, w1: width, t0: now, dur: dur ?? GLIDE_S }); },
    /** One frame: the rig's place at `now`. */
    step(now) {
      if (!g.on) return;
      if (glideAt(g, now, at)) g.on = false;
      rig.focus.x = at.x; rig.focus.z = at.z;
      if (g.w1 !== null) { // the same ease-out as glideAt, for the width
        const k = g.dur > 0 ? Math.min(1, Math.max(0, (now - g.t0) / g.dur)) : 1;
        rig.viewWidth = g.w0 + (g.w1 - g.w0) * (1 - (1 - k) ** 3);
      }
    },
  };
  return g;
}

const CLEAR = 0.04; // shares of the screen: a place this near the card or the screen's edge does not count as seen

/** The view behind the result's card, from open() until close(). */
export function createResultCamera(rig, glide) {
  let s = null; // {x, z, reach, width, share, wider, to, moved: how far the slow movement is, 0 to 1}
  const card = (from, to) => { s.share = besideCard(from, to); s.wider = widerFor(to); s.to = to; rig.covered = s.share > 0 ? to : 0; };
  /** Where the view stands for `place` with the slow movement at `k`: {x, z, width}. */
  function stand(place, k) {
    const axes = viewAxes(rig.yaw), width = s.width * s.wider * (1 - DRIFT.closer * k), at = glidePoint(place, axes, s.share * width, place.reach);
    return { x: at.x + (axes.rx * DRIFT.right + axes.fx * DRIFT.ahead) * k, z: at.z + (axes.rz * DRIFT.right + axes.fz * DRIFT.ahead) * k, width };
  }
  /** Whether a place (x, z) can be shown beside the card, at the start of the slow movement and at its end. */
  const seen = (x, z) => [0, 1].every((k) => {
    const v = stand({ x, z, reach: 1 }, k), p = rig.landsAt(x, z, v);
    const from = s.share > 0 ? s.to : 0;
    return p.u >= from + CLEAR && p.u <= 1 - CLEAR && p.v >= CLEAR && p.v <= 1 - CLEAR;
  });
  return {
    get on() { return s !== null; },
    /** True once the slow movement has come to rest. */
    get rested() { return s !== null && s.moved === 1; },
    /**
     * The card has come, from `from` to `to` over the screen (shares of its width). The view is for `hq` ({x, z, reach}, the one that fell), else for the place with
     * the most destruction (`marks`: worstPlace's lists) of those that can be shown there, else for what the player looked at. Returns that place of destruction, or null.
     */
    open(from, to, hq, marks) {
      s = { width: glideWidth(rig.viewWidth, hq ? hq.reach : 0), moved: 0 };
      card(from, to);
      const worst = hq ? null : worstPlace(marks, rig.focus, seen);
      const at = hq ?? worst ?? rig.focus;
      Object.assign(s, { x: at.x, z: at.z, reach: hq ? hq.reach : 1 }); // reach 1: in the middle of the height, there is no tall fire to leave room for
      return worst;
    },
    /** The screen has turned: the card lies from `from` to `to` now. */
    turn: card,
    /** The glide to where the view stands. */
    glide(dur, now) { const v = stand(s, s.moved); glide.to(v.x, v.z, v.width, dur, now); },
    /** The slow movement, `t` seconds after the card came. */
    drift(t) {
      s.moved = driftAt(t - GLIDE.seconds);
      const v = stand(s, s.moved);
      rig.focus.x = v.x; rig.focus.z = v.z; rig.viewWidth = v.width;
    },
    /** The battle goes from the screen: no glide, no place and no card are left for the next one. */
    close() { s = null; glide.on = false; rig.covered = 0; },
  };
}
