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
export const LOOK_MS = 200; // so far into each second one frame is looked at (card_probe.js): the chip has finished it before the second is over, also at 15 frames a second
export const START_MS = 3000; // the first seconds of a battle on the page: kept apart, they stall while the last things load

const r1 = (v) => Math.round(v * 10) / 10;

export function createBattleSpeed() {
  const hist = new Uint32Array(BINS + 1);
  const sFps = new Float64Array(SLOWEST), sT = new Float64Array(SLOWEST), sView = new Float64Array(SLOWEST), sUnits = new Float64Array(SLOWEST), sWork = new Float64Array(SLOWEST);
  const sCard = new Float64Array(SLOWEST), sBehind = new Float64Array(SLOWEST);
  let frames = 0, total = 0, longest = 0, stalls = 0, stallMax = 0;
  let cards = 0, cardN = 0, secCard = -1, behinds = 0, behindN = 0, secBehind = 0, secLook = false;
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
      if (at >= 0) { sFps[at] = fps; sT[at] = t; sView[at] = view; sUnits[at] = units; sWork[at] = secWork / secFrames; sCard[at] = secCard; sBehind[at] = secBehind; }
      secMs = 0;
      secWork = 0;
      secFrames = 0;
      secCard = -1;
      secBehind = 0;
      secLook = false;
    },
    /** Is it time for the look of the second under way? */
    wantsLook: () => secMs >= LOOK_MS && !secLook,
    /** That look: the ms the graphics process went on with the frame, -1 when that was not timed; and, a few frames on, how many frames later the chip had finished it. */
    look(ms) { secLook = true; if (ms >= 0) { cards += ms; cardN++; secCard = ms; } },
    behind(n) { behinds += n; behindN++; if (secLook) secBehind = n; }, // else it is about the second before
    /** The numbers so far (speed_record.js `stretch`); null without a frame. */
    summary() {
      if (!frames) return null;
      return {
        frames, secs: r1(total / 1000), fps: r1((frames * 1000) / total), p50: within(0.5), p95: within(0.95), p99: within(0.99),
        ...(works && { work: r1(works / frames) }), ...(cardN && { card: r1(cards / cardN) }), ...(behindN && { behind: r1(behinds / behindN) }), ...(seconds && { lowFps: r1(low) }), under30: under, stalls, stallMax: Math.round(stallMax),
      };
    },
    /** The five slowest seconds, the slowest first. */
    slowest() {
      return Array.from({ length: slow }, (_, i) => ({ t: Math.round(sT[i]), fps: r1(sFps[i]), view: Math.round(sView[i]), units: sUnits[i], ...(sWork[i] && { work: r1(sWork[i]) }), ...(sCard[i] >= 0 && { card: r1(sCard[i]) }), ...(sBehind[i] && { behind: sBehind[i] }) })).sort((a, b) => a.fps - b.fps);
    },
  };
}

/**
 * The look at the graphics (card_probe.js) for a session of frames, the battle's and the hangar's (#445). One look a second of drawn
 * time of `stretch`; `part`, when given, is a second stretch the same look counts for.
 */
export function createLooker(probe) {
  let looked = null, also = null; // the stretches of the frame the probe has looked at, until the chip has finished that frame
  let behind = 0; // that it has, found as this frame started: how many frames later
  let skip = false; // this frame's time has the look in it

  return {
    /** As a drawn frame starts, before anything is drawn (card_probe.js `behind`). */
    begin() { behind = looked ? probe.before() : 0; },
    /** What begin() found, for the frame now drawn; `known` false: it came after a pause, so it is not known how long it took. */
    after(known = false) {
      if (behind) {
        if (known) { looked.behind(behind); also?.behind(behind); }
        looked = also = null;
        behind = 0;
      }
    },
    /** One frame of `stretch` (and of `part`), and the look at it when it is time for one. */
    frame(stretch, part, ms, t, view, units, work) {
      this.after(true);
      if (skip) skip = false;
      else { stretch.frame(ms, t, view, units, work); part?.frame(ms, t, view, units, work); }
      if (!probe || !stretch.wantsLook() || !probe.look()) return;
      stretch.look(probe.wait);
      part?.look(probe.wait);
      looked = stretch;
      also = part;
      skip = probe.wait >= 0;
    },
    /** The stretches are gone: what was looked at counts for nothing. */
    drop() { looked = also = null; behind = 0; skip = false; },
  };
}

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
