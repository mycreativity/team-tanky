// The interface cues: what each tap and turn of the match answers with, a sound (the interface bus,
// unplaced, assets/audio) and a haptic (src/ui/haptics.js). Pure: the page hands in `play` (audio.play),
// `buzz` (haptics.buzz) and the clock, so the mapping and the repeat guard have Node tests
// (tests/cues.test.js).
//
// API (task 08's match moments use the same object):
//   cues.fire(name)               one cue by name (CUES): 'select' 'move' 'attack' 'refused' 'buy' 'button'
//                                 'plateau_taken' 'plateau_lost' 'tank_lost' 'last_minute' 'win' 'lose'
//                                 'draw'. True when it sounded or buzzed; false when the repeat guard
//                                 held it back (the same cue within MIN_GAP_MS) or the name is unknown.
//   cues.select(ids)              a tap's {select: ids}: 'select' once; a double-tap that grows the first
//                                 tank into its kind gives no second cue; an emptied selection none.
//   cues.onEvents(events, side)   match events: 'captured' (any of the capture points) by `side` ->
//                                 plateau_taken, by the other side -> plateau_lost (the cue names are
//                                 older than the three points), `destroyed` of one of `side`'s tanks ->
//                                 tank_lost (once per batch: two points taken at once sound once). A batch with 'ended' gives none of these: the end phrase has it.
//   cues.clock(time, result, side) every frame (or any time): the clock passing 1:00 left gives
//                                 'last_minute' once; the first frame with a result gives win / lose / draw.
//   cues.fadePhrases()            the end phrase fades out (a quick [Rematch]); it is not cut.
// Sound at zero plays nothing (the engine would play it silently otherwise); the haptic has its own setting.

import { RULES } from '../sim/rules.js';

export const MIN_GAP_MS = 100; // no cue repeats faster than ten times a second
export const DOUBLE_TAP_MS = 350; // as selection.js's double-tap window
const LAST_MINUTE = 60; // seconds left
const FADE_S = 0.4;

export const CUES = {
  select: { sound: 'cue_select', haptic: 'tick' },
  move: { sound: 'cue_move', haptic: 'tick' },
  attack: { sound: 'cue_attack', haptic: 'tick' },
  refused: { sound: 'cue_refused', haptic: 'double' },
  buy: { sound: 'cue_move', haptic: 'tick' }, // task 17: a tank bought; the order sound until a buy sound of its own is chosen
  button: { sound: 'cue_button', haptic: null },
  plateau_taken: { sound: 'cue_plateau_taken', haptic: 'long' },
  plateau_lost: { sound: 'cue_plateau_lost', haptic: 'long' },
  tank_lost: { sound: 'cue_tank_lost', haptic: 'long' },
  last_minute: { sound: 'cue_last_minute', haptic: null },
  win: { sound: 'cue_win', haptic: 'long' },
  lose: { sound: 'cue_lose', haptic: 'long' },
  draw: { sound: 'cue_draw', haptic: 'long' },
};

/**
 * @param {{play(name: string): boolean, buzz?(name: string): boolean, soundOn?: () => boolean,
 *   now?: () => number, fadePhrases?: (seconds: number) => void}} env
 */
export function createCues({ play, buzz = () => false, soundOn = () => true, now = () => performance.now(), fadePhrases = () => {} }) {
  const last = new Map(); // cue -> now() of its last firing
  let lastSelect = { ids: [], at: -Infinity };
  let prevLeft = NaN, ended = false;

  function fire(name) {
    const cue = CUES[name];
    if (!cue) return false;
    const t = now();
    if (t - (last.get(name) ?? -Infinity) < MIN_GAP_MS) return false;
    last.set(name, t);
    const sounded = soundOn() && play(cue.sound);
    const buzzed = cue.haptic ? buzz(cue.haptic) : false;
    return sounded || buzzed;
  }

  return {
    fire,

    select(ids) {
      const t = now();
      const prev = lastSelect;
      lastSelect = { ids, at: t };
      if (!ids.length) return false;
      const growsFirstTap = ids.length > 1 && prev.ids.length === 1 && ids.includes(prev.ids[0]) && t - prev.at <= DOUBLE_TAP_MS;
      return growsFirstTap ? false : fire('select');
    },

    onEvents(events, side) {
      let taken = false, lost = false, tank = false;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'ended') return;
        if (e.type === 'captured') { if (e.side === side) taken = true; else lost = true; }
        else if (e.type === 'destroyed' && e.side === side) tank = true;
      }
      if (taken) fire('plateau_taken');
      if (lost) fire('plateau_lost');
      if (tank) fire('tank_lost');
    },

    clock(time, result, side) {
      if (result) {
        prevLeft = NaN;
        if (ended) return;
        ended = true;
        fire(result.winner === 0 || result.winner === 1 ? (result.winner === side ? 'win' : 'lose') : 'draw');
        return;
      }
      ended = false;
      const left = RULES.matchTime - time;
      if (prevLeft > LAST_MINUTE && left <= LAST_MINUTE) fire('last_minute');
      prevLeft = left;
    },

    fadePhrases() { fadePhrases(FADE_S); },
  };
}
