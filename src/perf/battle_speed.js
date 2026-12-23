// How fast a battle ran (#384). Pure: no DOM and no clock of its own, so Node tests can import it.
//
// createSpeedSession() follows the battles of one page (main.js calls tick() after every frame it draws) and sends one record a
// battle: the running battle and, apart, its first seconds and the seconds after its result in which an HQ blows up.
// Its stretches of frames are stretch.js's.
import { fallAfter } from '../ui/battle_end.js';
import { AFTERMATH } from '../sim/aftermath.js';
import { createBattleSpeed, createLooker } from './stretch.js';

export * from './stretch.js';
export const START_MS = 3000; // the first seconds of a battle on the page: kept apart, they stall while the last things load

/**
 * The records of a page's battles.
 *   setup()   once a battle, when it is first seen: {display, device, prepare}; the first two may be filled in later (device.js); `prepare`: speed_record.js
 *   finish()  at each send: what of the display is read then; gets the last pixel ratio
 *   send(battle, record)
 *   version() the version of the game, or undefined while it is not known
 *   probe     card_probe.js: what the page waits for besides its own script; without one the record does not say
 */
export function createSpeedSession({ setup, finish, send, version = () => undefined, later = (fn, ms) => globalThis.setTimeout(fn, ms), probe = null }) {
  let now = null; // the battle it follows: {id, since, start, main, boom, at, until, dirty, low, last, first}
  const looker = createLooker(probe);

  function flush() {
    if (!now?.dirty) return;
    const speed = now.main.summary();
    if (!speed) return;
    now.dirty = false;
    const start = now.start.summary(), boom = now.boom.summary(), { prepare } = now.at;
    send(now.id, {
      v: version(), ...(start && { start: { ...(prepare > 0 && { prepare: Math.round(prepare) }), secs: start.secs, fps: start.fps, stalls: start.stalls, stallMax: start.stallMax } }), speed, ...(boom && { boom }), slow: now.main.slowest(),
      display: { ...now.at.display, ...finish(now.last), ratioStart: now.first, ratioLow: now.low, ratioEnd: now.last },
      device: now.at.device,
    });
  }

  return {
    flush,
    /** As a drawn frame starts, before anything is drawn (card_probe.js `behind`). */
    begin() { looker.begin(); },
    /**
     * After a drawn frame. `id`: the battle on screen, null without one; `result`: null while it runs; `ms`: the time since the
     * frame before when both were drawn back to back, else 0; `time` ms on the clock of requestAnimationFrame; `running`: the
     * battle is still being played (without a result, only then does a frame count); `work`: frame().
     */
    tick(time, id, result, ms, matchT, view, units, ratio, running = true, work = 0) {
      looker.after(ms > 0);
      if (id === null) { flush(); return; }
      if (now === null || now.id !== id) {
        flush();
        if (result) { now = null; return; } // a battle that was over before this page saw it
        now = { id, since: time, start: createBattleSpeed(), main: createBattleSpeed(), boom: createBattleSpeed(), at: setup(), until: null, dirty: false, first: ratio, low: ratio, last: ratio };
      }
      if (!result) {
        now.until = null;
        if (!(ms > 0) || !running) return; // over for this page without a result here: it left the battle
        if (time - now.since < START_MS) now.start.frame(ms, matchT, view, units, work);
        else looker.frame(now.main, null, ms, matchT, view, units, work);
      } else {
        if (now.until === null) {
          now.until = fallAfter(result) === null ? time : time + AFTERMATH.seconds * 1000;
          const mine = now;
          if (now.until > time) later(() => { if (now === mine) flush(); }, AFTERMATH.seconds * 1000 + 500); // the drawing may have stopped by then
        }
        if (time >= now.until) { flush(); return; }
        if (!(ms > 0)) return;
        looker.frame(now.boom, null, ms, matchT, view, units, work);
      }
      now.dirty = true;
      now.last = ratio;
      if (ratio < now.low) now.low = ratio;
    },
  };
}
