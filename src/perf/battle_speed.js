// How fast a battle ran (#384). Pure: no DOM and no clock of its own, so Node tests can import it.
//
// createBattleSpeed() takes the frame times of one stretch: a histogram for the mean and the percentiles, and whole seconds
// (of drawn time) for the lowest second, the seconds under 30 and what was going on in the five slowest. frame() allocates nothing.
//
// createSpeedSession() follows the battles of one page (main.js calls tick() after every frame it draws) and sends one record a
// battle: the running battle and, apart, its first seconds and the seconds after its result in which an HQ blows up.
import { fallAfter } from '../ui/battle_end.js';
import { AFTERMATH } from '../sim/aftermath.js';

export const BIN_MS = 0.5;
export const BINS = 500; // up to 250 ms; the one after them holds everything longer
export const GAP_MS = 2000; // a longer gap is no frame: a tab that comes back
export const STALL_MS = 100;
export const UNDER_FPS = 29.5; // a second "under 30": a phone held at 30 by its vsync measures 29.9 to 30.1
export const SLOWEST = 5;
export const START_MS = 3000; // the first seconds of a battle on the page: kept apart, they stall while the last things load

const r1 = (v) => Math.round(v * 10) / 10;

export function createBattleSpeed() {
  const hist = new Uint32Array(BINS + 1);
  const sFps = new Float64Array(SLOWEST), sT = new Float64Array(SLOWEST), sView = new Float64Array(SLOWEST), sUnits = new Float64Array(SLOWEST), sWork = new Float64Array(SLOWEST);
  let frames = 0, total = 0, longest = 0, stalls = 0, stallMax = 0;
  let secMs = 0, secFrames = 0, seconds = 0, low = Infinity, under = 0, slow = 0, works = 0, secWork = 0;

  /** The frame time that the share `p` of all frames stays within. */
  function within(p) {
    const need = Math.ceil(p * frames - 1e-9);
    let seen = 0;
    for (let i = 0; i < BINS; i++) { seen += hist[i]; if (seen >= need) return (i + 1) * BIN_MS; }
    return r1(longest);
  }

  return {
    /**
     * One frame time `ms`; `t`, `view`, `units`: the match second, the width of the view and the units, for the slowest seconds. `work`: the ms of it in which the
     * page's own script ran; the rest is the graphics chip, the browser and waiting for the screen.
     */
    frame(ms, t = 0, view = 0, units = 0, work = 0) {
      if (!(ms > 0) || ms > GAP_MS) return;
      const bin = Math.floor(ms / BIN_MS);
      hist[bin < BINS ? bin : BINS]++;
      frames++;
      total += ms;
      if (ms > longest) longest = ms;
      if (ms > STALL_MS) { stalls++; if (ms > stallMax) stallMax = ms; }
      works += work;
      secMs += ms;
      secWork += work;
      secFrames++;
      if (secMs < 1000) return;
      const fps = (secFrames * 1000) / secMs;
      seconds++;
      if (fps < low) low = fps;
      if (fps < UNDER_FPS) under += Math.max(1, Math.round(secMs / 1000));
      let at = slow;
      if (slow < SLOWEST) slow++;
      else { at = 0; for (let i = 1; i < SLOWEST; i++) if (sFps[i] > sFps[at]) at = i; if (fps >= sFps[at]) at = -1; }
      if (at >= 0) { sFps[at] = fps; sT[at] = t; sView[at] = view; sUnits[at] = units; sWork[at] = secWork / secFrames; }
      secMs = 0;
      secWork = 0;
      secFrames = 0;
    },
    /** The numbers so far (speed_record.js `stretch`); null without a frame. */
    summary() {
      if (!frames) return null;
      return {
        frames, secs: r1(total / 1000), fps: r1((frames * 1000) / total), p50: within(0.5), p95: within(0.95), p99: within(0.99),
        ...(works && { work: r1(works / frames) }), ...(seconds && { lowFps: r1(low) }), under30: under, stalls, stallMax: Math.round(stallMax),
      };
    },
    /** The five slowest seconds, the slowest first. */
    slowest() {
      return Array.from({ length: slow }, (_, i) => ({ t: Math.round(sT[i]), fps: r1(sFps[i]), view: Math.round(sView[i]), units: sUnits[i], ...(sWork[i] && { work: r1(sWork[i]) }) })).sort((a, b) => a.fps - b.fps);
    },
  };
}

/**
 * The records of a page's battles.
 *   setup()   once a battle, when it is first seen: {display, device, prepare}; the first two may be filled in later (device.js); `prepare`: speed_record.js
 *   finish()  at each send: what of the display is read then; gets the last pixel ratio
 *   send(battle, record)
 *   version() the version of the game, or undefined while it is not known
 */
export function createSpeedSession({ setup, finish, send, version = () => undefined, later = (fn, ms) => globalThis.setTimeout(fn, ms) }) {
  let now = null; // the battle it follows: {id, since, start, main, boom, at, until, dirty, low, last, first}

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
    /**
     * After a drawn frame. `id`: the battle on screen, null without one; `result`: null while it runs; `ms`: the time since the
     * frame before when both were drawn back to back, else 0; `time` ms on the clock of requestAnimationFrame; `running`: the
     * battle is still being played (without a result, only then does a frame count); `work`: frame().
     */
    tick(time, id, result, ms, matchT, view, units, ratio, running = true, work = 0) {
      if (id === null) { flush(); return; }
      if (now === null || now.id !== id) {
        flush();
        if (result) { now = null; return; } // a battle that was over before this page saw it
        now = { id, since: time, start: createBattleSpeed(), main: createBattleSpeed(), boom: createBattleSpeed(), at: setup(), until: null, dirty: false, first: ratio, low: ratio, last: ratio };
      }
      if (!result) {
        now.until = null;
        if (!(ms > 0) || !running) return; // over for this page without a result here: it left the battle
        (time - now.since < START_MS ? now.start : now.main).frame(ms, matchT, view, units, work);
      } else {
        if (now.until === null) {
          now.until = fallAfter(result) === null ? time : time + AFTERMATH.seconds * 1000;
          const mine = now;
          if (now.until > time) later(() => { if (now === mine) flush(); }, AFTERMATH.seconds * 1000 + 500); // the drawing may have stopped by then
        }
        if (time >= now.until) { flush(); return; }
        if (!(ms > 0)) return;
        now.boom.frame(ms, matchT, view, units, work);
      }
      now.dirty = true;
      now.last = ratio;
      if (ratio < now.low) now.low = ratio;
    },
  };
}
