// The interface cues: what each tap and turn of the match answers with, a sound (the interface bus,
// unplaced, assets/audio) and a haptic (src/ui/haptics.js). Pure: the page hands in `play` (audio.play),
// `buzz` (haptics.buzz) and the clock, so the mapping and the repeat guard have Node tests
// (tests/cues.test.js).
//
// API (task 08's match moments use the same object):
//   cues.fire(name)               one cue by name (CUES): 'select' 'move' 'attack' 'refused' 'buy' 'button'
//                                 'tank_lost' 'last_minute' 'lead' 'contact' 'win' 'lose'
//                                 'draw'. True when it sounded or buzzed; false when the repeat guard
//                                 held it back (the same cue within MIN_GAP_MS) or the name is unknown.
//   cues.select(ids)              a tap's {select: ids}: 'select' once; a double-tap that grows the first
//                                 tank into its kind gives no second cue; an emptied selection none.
//   cues.onEvents(events, side)   match events: `destroyed` of one of `side`'s tanks -> tank_lost
//                                 (once per batch); a damaging hit on `side`'s own HQ -> hq_hit (the old
//                                 plateau-lost sound), at most once per HQ_ALERT_GAP of wall time. A batch
//                                 with 'ended' gives none of these: the end phrase has it.
//   cues.clock(time, result, side) every frame (or any time): the clock passing 1:00 left gives
//                                 'last_minute' once; a result gives win / lose / draw once,
//                                 END_PHRASE_MS after the HQ starts to go up (#355; by `now`, not the match clock), at once
//                                 for a draw on the clock (no HQ goes up). A new match or fadePhrases()
//                                 before then drops it, and so does a page without frames until a second past it.
//   voice (optional env, voice.js): the commander. onEvents and clock feed it (build, warnings, last minute, win / lose);
//                                 the beeps above stay. cues.voice is it, for the pages.
//   cues.fadePhrases()            the end phrase fades out (a quick [Rematch] or a move to another island); it is not
//                                 cut. A second call within the fade does nothing. Returns true when an end phrase
//                                 started in the last PHRASE_MS: a page that is about to unload waits FADE_S for it.
//   A cue whose sound is not decoded yet (env.has: the first click, before the files are in) is tried again
//   every LATE_POLL_MS for LATE_MS, so it still plays when the sound arrives; later it is dropped.
// Sound at zero plays nothing (the engine would play it silently otherwise); the haptic has its own setting.

import { RULES } from '../sim/rules.js';
import { fallAfter } from '../ui/battle_end.js';
import { LATE_S } from '../ui/moments.js';

export const MIN_GAP_MS = 100; // no cue repeats faster than ten times a second
export const HQ_ALERT_GAP_MS = 10000; // as moments.js HQ_ALERT_GAP
export const DOUBLE_TAP_MS = 350; // as selection.js's double-tap window
const LAST_MINUTE = 60; // seconds left
export const FADE_S = 0.4;
export const PHRASE_MS = 4000; // an end phrase (win, lose, draw) is about this long at most
export const END_PHRASE_MS = 3200; // the end phrase comes this long after an HQ starts to go up (ui/battle_end.js fallAfter): not over its explosion (#355)
const END_PHRASE_LATE_MS = 1000; // no frame for this long after that (a hidden page): the phrase is dropped, not played later
export const LATE_MS = 1500; // a cue waits this long for its sound to be decoded
const LATE_POLL_MS = 100;

const PHRASES = new Set(['win', 'lose', 'draw']); // the end phrases (longer than a second)
export const CUES = {
  select: { sound: 'cue_select', haptic: 'tick' },
  move: { sound: 'cue_move', haptic: 'tick' },
  attack: { sound: 'cue_attack', haptic: 'tick' },
  refused: { sound: 'cue_refused', haptic: 'double' },
  buy: { sound: 'cue_move', haptic: 'tick' }, // task 17: a tank bought; the order sound until a buy sound of its own is chosen
  button: { sound: 'cue_button', haptic: null },
  tank_lost: { sound: 'cue_tank_lost', haptic: 'long' },
  hq_hit: { sound: 'cue_plateau_lost', haptic: 'long' }, // your base is hit
  last_minute: { sound: 'cue_last_minute', haptic: null },
  lead: { sound: 'cue_contact', haptic: 'double' }, // issue #356: the lead changed in the final phase (ui/moments.js `led`)
  contact: { sound: 'cue_contact', haptic: null }, // the Owl's radar finds something after a quiet turn (#390, ui/owl.js)
  win: { sound: 'cue_win', haptic: 'long' },
  lose: { sound: 'cue_lose', haptic: 'long' },
  draw: { sound: 'cue_draw', haptic: 'long' },
};

/**
 * @param {{play(name: string): boolean, buzz?(name: string): boolean, soundOn?: () => boolean,
 *   now?: () => number, fadePhrases?: (seconds: number) => void, has?: (sound: string) => boolean,
 *   later?: (fn: () => void, ms: number) => void, voice?: ReturnType<typeof import('./voice.js').createVoice>}} env
 */
export function createCues({ play, buzz = () => false, soundOn = () => true, now = () => performance.now(), fadePhrases = () => {}, has = null, later = (fn, ms) => setTimeout(fn, ms), voice = null }) {
  const last = new Map(); // cue -> now() of its last firing
  let lastSelect = { ids: [], at: -Infinity };
  let prevLeft = NaN, ended = false, lastHqAlert = -Infinity, lastFade = -Infinity, phraseAt = -Infinity, fadingUntil = -Infinity;
  let due = null; // the end phrase still to come: {end, at}

  // One pending retry per sound: a newer request replaces the older (taps before the decode do not pile up
  // and sound together). It gives up at once when the sound is decoded but play() still says no (the context
  // is suspended or the page hidden: that must not play on return) and keeps MIN_GAP_MS.
  const pending = new Map(); // sound -> the token of its one pending retry
  function playLate(name, sound, since) {
    const token = {};
    pending.set(sound, token);
    const attempt = () => {
      if (pending.get(sound) !== token) return; // replaced by a newer request
      const t = now();
      if (t - since > LATE_MS || !soundOn()) { pending.delete(sound); return; }
      if (t - (lastLate.get(sound) ?? -Infinity) >= MIN_GAP_MS && play(sound)) {
        lastLate.set(sound, t);
        if (PHRASES.has(name)) phraseAt = t;
        pending.delete(sound);
        return;
      }
      if (has(sound)) { pending.delete(sound); return; } // decoded, still refused: not for later
      later(attempt, LATE_POLL_MS);
    };
    later(attempt, LATE_POLL_MS);
  }
  const lastLate = new Map(); // sound -> when a retry last played it

  function fire(name) {
    const cue = CUES[name];
    if (!cue) return false;
    const t = now();
    if (t - (last.get(name) ?? -Infinity) < MIN_GAP_MS) return false;
    last.set(name, t);
    const sounded = soundOn() && play(cue.sound);
    if (!sounded && has && soundOn() && !has(cue.sound)) playLate(name, cue.sound, t);
    if (sounded && PHRASES.has(name)) phraseAt = t;
    const buzzed = cue.haptic ? buzz(cue.haptic) : false;
    return sounded || buzzed;
  }

  return {
    fire,
    voice, // the commander (voice.js), or null: onEvents and clock feed it, the pages call voice.say for a refused buy

    select(ids) {
      const t = now();
      const prev = lastSelect;
      lastSelect = { ids, at: t };
      if (!ids.length) return false;
      // the second tap of a double tap: the kind (several tanks) or, with only one tank of its kind, the same tank again
      const growsFirstTap = prev.ids.length === 1 && ids.includes(prev.ids[0]) && t - prev.at <= DOUBLE_TAP_MS;
      return growsFirstTap ? false : fire('select');
    },

    onEvents(events, side) {
      voice?.onEvents(events, side); // the commander's own rules; the beeps below stay
      let tank = false, hq = false, done = false;
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'ended') return;
        if ((e.type === 'finished' || e.type === 'upgraded') && e.side === side) done = true; // an own building finished (story 09) or upgraded (story 06): a soft clank
        else if (e.type === 'destroyed' && e.kind !== 'hq' && e.side === side) tank = true; // a unit or a placed building lost
        else if (e.type === 'hit' && e.kind === 'hq' && e.side === side && e.damage > 0) hq = true;
      }
      if (done) fire('button');
      if (tank) fire('tank_lost');
      if (hq && now() - lastHqAlert >= HQ_ALERT_GAP_MS) { lastHqAlert = now(); fire('hq_hit'); }
    },

    clock(time, result, side) {
      if (result) {
        prevLeft = NaN;
        if (!ended) {
          ended = true;
          const won = result.winner === 0 || result.winner === 1, fall = fallAfter(result);
          const end = won ? (result.winner === side ? 'win' : 'lose') : 'draw';
          due = { end, at: now() + (fall === null ? 0 : fall * 1000 + END_PHRASE_MS) };
        }
        if (due && now() >= due.at) {
          const { end, at } = due;
          due = null;
          if (now() - at <= END_PHRASE_LATE_MS) {
            fire(end);
            voice?.say(end); // no line for a draw
          }
        }
        return;
      }
      ended = false;
      due = null;
      const left = RULES.matchTime - time;
      if (prevLeft > LAST_MINUTE && left <= LAST_MINUTE && left > LAST_MINUTE - LATE_S) { fire('last_minute'); voice?.say('last_minute'); }
      prevLeft = left;
    },

    fadePhrases() {
      due = null; // [Rematch] or a move before the phrase came: it does not come
      const t = now();
      if (t - lastFade < FADE_S * 1000) return t < fadingUntil; // fade once (the HUD and the online page both ask); a phrase is still fading
      lastFade = t;
      fadePhrases(FADE_S);
      const playing = t - phraseAt < PHRASE_MS;
      phraseAt = -Infinity;
      fadingUntil = playing ? t + FADE_S * 1000 : -Infinity;
      return playing;
    },
  };
}
