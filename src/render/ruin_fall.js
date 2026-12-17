// How a building becomes its ruin (#255): inside a burst of dust, so that no jump shows. Plain data and numbers, no three.js; made for
// structure_view.js, which the power task (#234) wires it into together with the ruin models.
//
// A ruin has a model of its own when model_files.js RUINS names it (ruinName near and far, ruinMaskName): drawn as it is, level, without uChar, sink,
// tilt, RUIN_DARK or rubble props, one node `base`, the static caster. Near serves the near and the medium band, far the far one. Every other building, and one whose
// ruin model has not arrived, keeps today's ruin: the standing model burnt, sunk and tilted (ownRuin false).
//
//   const falls = createFalls();
//   falls.onEvents(events, t);            // with the match events the page draws now (the same ones combat_view.js gets); t: wall time in seconds
//   const f = falls.step(s, t);           // every frame for every known structure {id, ruin}
//     f.burst   true in one frame: combatView.collapse(s)  (combat_fx.js emitCollapse)
//     f.ruin    draw the ruin (own or burnt); false: still the standing model, sunk f.sink metres
//     f.falling keep drawing frames
//   falls.reset();                        // a new match
//
// The burst needs both: the structures list says `ruin`, and its 'destroyed' event was played within FALL.keep seconds. They come apart (the list comes 4 times a
// second), in either order. No burst, but the ruin at once, when the building is a ruin at first sight, and when it turns out to be one without an event: after a
// reconnect (online_view.js drops old effects), or when the player comes back to a place he remembered (fog memory) or could not see.

import { hasRuin } from './model_files.js';

/** Seconds: `wait` for the event after the list said ruin, `keep` an event for the list, `swap` from the burst to the ruin (the dust is thick then);
 * `sink` metres the standing model goes down before it. */
export const FALL = { wait: 0.3, keep: 1, swap: 0.3, sink: 1.6 };

/** Whether building `id` (its folder) shows a ruin model of its own; `loaded`: that model and its mask are here. */
export const ownRuin = (id, loaded = true) => loaded && hasRuin(id);

const STANDING = Object.freeze({ ruin: false, sink: 0, burst: false, falling: false });
const RUIN = Object.freeze({ ruin: true, sink: 0, burst: false, falling: false });
const WAITING = Object.freeze({ ruin: false, sink: 0, burst: false, falling: true });

export function createFalls() {
  const items = new Map(); // id -> {down: shown as a ruin, flip: when the list said ruin, start: when the burst began}
  const heard = new Map(); // id -> when its 'destroyed' event was played
  return {
    onEvents(events, t) {
      for (const e of events) if (e.type === 'destroyed' && e.id !== undefined) heard.set(e.id, t);
    },
    step(s, t) {
      let it = items.get(s.id);
      if (!it) items.set(s.id, it = { down: !!s.ruin, flip: null, start: null });
      if (!s.ruin) { it.down = false; it.flip = it.start = null; return STANDING; }
      if (it.down) return RUIN;
      if (it.start === null) {
        it.flip ??= t;
        const at = heard.get(s.id);
        if (at !== undefined && t - at <= FALL.keep) { it.start = t; return { ruin: false, sink: 0, burst: true, falling: true }; }
        if (t - it.flip < FALL.wait) return WAITING;
        it.down = true;
        return RUIN;
      }
      const u = (t - it.start) / FALL.swap;
      if (u >= 1) { it.down = true; heard.delete(s.id); return RUIN; }
      return { ruin: false, sink: FALL.sink * u * u, burst: false, falling: true };
    },
    reset() { items.clear(); heard.clear(); },
  };
}
