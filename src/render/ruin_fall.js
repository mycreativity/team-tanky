// How a building becomes its ruin (#255): inside a burst of dust, so that no jump shows. Plain data and numbers, no three.js; made for
// structure_view.js and, for the HQ, base_view.js.
//
// A ruin has a model of its own when model_files.js RUINS names it (ruinName near and far, ruinMaskName): drawn as it is, level, without uChar, sink,
// tilt, RUIN_DARK or rubble props, one node `base`, the static caster. Near serves the near and the medium band, far the far one. Every other building, and one whose
// ruin model has not arrived, keeps today's ruin: the standing model burnt, sunk and tilted (ownRuin false).
//
//   const falls = createFalls();
//   falls.onEvents(events, t);            // with the match events the page draws now (the same ones combat_view.js gets); t: wall time in seconds
//   const f = falls.step(s, t);           // every frame for every known structure {id, ruin}
//     f.burst    true in one frame: combatView.collapse(s)  (combat_fx.js emitCollapse)
//     f.ruin     draw the ruin (own or burnt)
//     f.standing draw the standing model, f.sink (0..1) times its own height down into the ground. Both for FALL.drop seconds: the ruin appears inside
//                the blast while the roof, the stack and the dome come down into it, so nothing vanishes from one frame to the next
//     f.falling  keep drawing frames (and the shadows: the standing model's goes down with it); from the burst on without `lights`, lamp and steam
//   falls.reset();                        // a new match
//
// The burst needs both: the structures list says `ruin`, and its 'destroyed' event was played within FALL.keep seconds. They come apart (the list comes 4 times a
// second), in either order. No burst, but the ruin at once, when the building is a ruin at first sight, and when it turns out to be one without an event: after a
// reconnect (online_view.js drops old effects), or when the player comes back to a place he remembered (fog memory) or could not see.

import { isBuildingId } from '../sim/structures.js';
import { hasRuin } from './model_files.js';

/** Seconds: `wait` for the event after the list said ruin (the list leads by online play's INTERP_DELAY), `keep` an event for the list; from the burst,
 * `show` until the ruin is there (the blast covers it then) and `drop` until the standing model is all the way down. */
export const FALL = { wait: 0.3, keep: 1, show: 0.1, drop: 0.9 };

/** Whether building `id` (its folder) shows a ruin model of its own; `loaded`: that model and its mask are here. */
export const ownRuin = (id, loaded = true) => loaded && hasRuin(id);

const state = (ruin, standing, sink = 0, burst = false, falling = false) => ({ ruin, standing, sink, burst, falling });
const STANDING = Object.freeze(state(false, true)), WAITING = Object.freeze(state(false, true, 0, false, true)), RUIN = Object.freeze(state(true, false));

/** `times`: FALL's shape; base_view.js gives the HQ, the highest building, a longer `drop`. */
export function createFalls(times = FALL) {
  const items = new Map(); // id -> {down: shown as a ruin, flip: when the list said ruin, start: when the burst began}
  const heard = new Map(); // id -> when its 'destroyed' event was played
  return {
    onEvents(events, t) {
      for (const e of events) if (e.type === 'destroyed' && isBuildingId(e.id)) heard.set(e.id, t);
    },
    step(s, t) {
      let it = items.get(s.id);
      if (!it) items.set(s.id, it = { down: !!s.ruin, flip: null, start: null });
      if (!s.ruin) { it.down = false; it.flip = it.start = null; return STANDING; }
      if (it.down) return RUIN;
      if (it.start === null) {
        it.flip ??= t;
        const at = heard.get(s.id);
        if (at !== undefined && t - at <= times.keep) { it.start = t; return state(false, true, 0, true, true); }
        if (t - it.flip < times.wait) return WAITING;
        it.down = true;
        return RUIN;
      }
      const age = t - it.start, u = age / times.drop;
      if (u >= 1) { it.down = true; heard.delete(s.id); return RUIN; }
      return state(age >= times.show, true, u * u, false, true);
    },
    reset() { items.clear(); heard.clear(); },
  };
}
