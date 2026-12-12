// The commander's voice (#157): a few lines for building and warnings, never annoying. Pure like cues.js: the page
// hands in `play` (audio.play), `length` (audio.length: seconds of a line), `enabled` (the Voice and Sound settings)
// and the clock, so the rules have Node tests (tests/voice.test.js). Lines: voice_lines.js.
//
//   voice.say(moment)             a line of the moment, true when it plays now. False: voice off, the moment's cooldown,
//                                 a line already playing (dropped; a warning waits for it, one at a time), or the
//                                 sound is not decoded yet (the voice loads last).
//   voice.onEvents(events, side)  match events of `side`'s own: queued (build started), built (unit ready), placed,
//                                 finished / upgraded (structure done), a damaging hit on the own HQ (base under attack),
//                                 destroyed (unit lost). Never the other side's; a batch with 'ended' gives none.
// A line is never the same twice in a row for its moment; a burst of events gives one line (the cooldown).
// No voice on order taps (select, move, attack): the owner's rule.

import { MOMENTS } from './voice_lines.js';

export { MOMENTS };
const PAUSE_MS = 400; // silence after a line before the next
// the order of a batch: what matters most speaks first, the rest is dropped while it plays
const ORDER = ['base_attack', 'unit_lost', 'structure_done', 'unit_ready', 'building_placed', 'build_started'];

/**
 * @param {{play(name: string): boolean, length?(name: string): number, enabled?: () => boolean, now?: () => number,
 *   rand?: () => number, later?: (fn: () => void, ms: number) => void}} env
 */
export function createVoice({ play, length = () => 2, enabled = () => true, now = () => performance.now(), rand = Math.random, later = (fn, ms) => setTimeout(fn, ms) }) {
  const lastAt = new Map(), lastLine = new Map();
  let busyUntil = -Infinity, waiting = false;

  function speak(moment, t) {
    const { lines } = MOMENTS[moment];
    const last = lastLine.get(moment);
    const pool = lines.length > 1 ? lines.filter((l) => l !== last) : lines;
    const line = pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
    if (!play(line)) return false;
    lastAt.set(moment, t);
    lastLine.set(moment, line);
    busyUntil = t + Math.max(0, length(line)) * 1000 + PAUSE_MS;
    return true;
  }

  function say(moment) {
    const m = MOMENTS[moment];
    if (!m || !enabled()) return false;
    const t = now();
    if (t - (lastAt.get(moment) ?? -Infinity) < m.gap) return false;
    if (t < busyUntil) {
      if (m.warn && !waiting) { // a warning waits for the line that is playing: one place in the queue
        waiting = true;
        later(() => { waiting = false; say(moment); }, busyUntil - t + 20);
      }
      return false;
    }
    return speak(moment, t);
  }

  return {
    say,

    onEvents(events, side) {
      const got = new Set();
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'ended') return;
        if (e.type === 'hit') { if (e.id === -1 - side && e.damage > 0) got.add('base_attack'); continue; }
        if (e.side !== side) continue;
        if (e.type === 'queued') got.add('build_started');
        else if (e.type === 'built') got.add('unit_ready');
        else if (e.type === 'placed') got.add('building_placed');
        else if (e.type === 'finished' || e.type === 'upgraded') got.add('structure_done');
        else if (e.type === 'destroyed' && e.kind !== 'hq') got.add('unit_lost');
      }
      for (const moment of ORDER) if (got.has(moment)) say(moment);
    },
  };
}
