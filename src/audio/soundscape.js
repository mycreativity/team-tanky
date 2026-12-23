// The soundscape: the sea, wind and forest beds and the tank engines, played through the audio
// engine (engine.js loop handles). No DOM, no Three.js; the choices and the numbers are in
// ambience.js (pure, tested). Tests drive it with a fake `audio` (tests/audio_soundscape.test.js).
//
// frame(time, focus, units, on, inSight?) once per drawn frame (main.js, after the camera has moved):
//   - the ambience (sea share, wind, bed) is recomputed only when the camera has moved: the
//     focus by more than MOVE_M metres or the view width by more than a share of it; each bed's
//     level glides to its new value (AMBIENCE_TAU seconds), so panning from the beach to the
//     Tableland fades the sea out without a step.
//   - the engines are updated every ENGINE_MS at most: the nearest four tanks get a voice
//     (two loops, idle and driving, crossfaded by speed; ambience.js createEngineSlots), and
//     reserveVoices keeps that many of the one-shot slots for them.
// `focus` {x, z, width, yaw?} is the camera's (camera_rig.js); `units` the live tanks {id, kind, x, z,
// speed, mud, hp}; `inSight` {units, drones} what the side is shown (the Condors' sounds, #375); `on` false (no match, or the result is in) fades the engines out.
// Without a tap (audio.unlock) or before the files are decoded the loops wait, so the
// soundscape can be made at once.

import { place } from './mix.js';
import { seaShare, ambienceLevels, createEngineSlots } from './ambience.js';
import { createBeamSounds } from './beam_sound.js';
import { createBomberSounds } from './bomber_sound.js';
import { hash2 } from '../sim/rng.js';
import { KINDS } from '../sim/kinds.js';

export const AMBIENCE_TAU = 0.4; // seconds: how fast a bed follows its level
export const ENGINE_MS = 50; // the engines are updated this often at most
const ENGINE_TAU = 0.06; // s: the audio parameters follow the slots' (already smoothed) values this closely
const MOVE_M = 0.25; // m: the focus has moved
const ZOOM_SHARE = 0.01; // the view width has changed by this share

export const SOUND_NAMES = {
  sea: 'sea', wind: 'wind', bed: 'bed',
  idle: { light: 'engine_idle_light', heavy: 'engine_idle_heavy' },
  drive: { light: 'engine_drive_light', heavy: 'engine_drive_heavy' },
};

/**
 * @param {{audio, heightAt(x, z): number, names?: typeof SOUND_NAMES}} opts
 *   heightAt: the level's ground height (src/world/level.js sampleHeight), the sea floor under the sea level
 *   sea: false on a level with no sea (a level with a `field`, #221: its pools and oasis are inland water): the surf bed stays silent
 */
export function createSoundscape({ audio, heightAt, names = SOUND_NAMES, sea = true }) {
  const beds = { sea: audio.loop(names.sea), wind: audio.loop(names.wind), bed: audio.loop(names.bed) };
  for (const b of Object.values(beds)) b.setGain(0); // silent until the first frame has set the levels
  const levels = { sea: 0, wind: 0, bed: 0 };
  const slots = createEngineSlots();
  const bound = slots.slots.map(() => ({ serial: 0, idle: null, drive: null }));
  const beams = createBeamSounds({ audio }); // the Geckos' (#349)
  const bombers = createBomberSounds({ audio }); // the Condors' (#375)
  let fx = NaN, fz = NaN, fw = NaN;
  let lastEngines = -Infinity, reserved = -1;
  let lx = 0, lz = 0, lw = 1, lyaw = 0;
  const placeAt = (x, z, out) => place(x, z, lx, lz, lw, out, lyaw);

  /** The ambience at a focus: recomputed when the camera has moved. */
  function ambience(focus) {
    if (Math.abs(focus.x - fx) < MOVE_M && Math.abs(focus.z - fz) < MOVE_M && Math.abs(focus.width - fw) < ZOOM_SHARE * fw) return;
    fx = focus.x; fz = focus.z; fw = focus.width;
    ambienceLevels(sea ? seaShare(heightAt, fx, fz, fw) : 0, heightAt(fx, fz), fw, levels);
    beds.sea.setGain(levels.sea, AMBIENCE_TAU);
    beds.wind.setGain(levels.wind, AMBIENCE_TAU);
    beds.bed.setGain(levels.bed, AMBIENCE_TAU);
  }

  function engines(time, focus, units, on, inSight) {
    if (time - lastEngines < ENGINE_MS) return;
    const dt = lastEngines === -Infinity ? ENGINE_MS / 1000 : (time - lastEngines) / 1000;
    lastEngines = time;
    lx = focus.x; lz = focus.z; lw = focus.width; lyaw = focus.yaw ?? 0;
    slots.update(units, lx, lz, lw, dt, placeAt, on);
    for (let i = 0; i < slots.slots.length; i++) {
      const s = slots.slots[i], b = bound[i];
      if (s.serial !== b.serial || s.id === null) { // another tank, or none: the old loops (already silent) go
        if (b.idle) { b.idle.stop(); b.drive.stop(); b.idle = b.drive = null; }
        b.serial = s.serial;
        if (s.id === null) continue;
        const offset = hash2(s.serial, 1, 3);
        b.idle = audio.loop(names.idle[KINDS[s.kind]?.engine ?? s.kind], { spatial: true, offset });
        b.drive = audio.loop(names.drive[KINDS[s.kind]?.engine ?? s.kind], { spatial: true, offset });
        b.idle.setGain(0);
        b.drive.setGain(0);
      }
      b.idle.setGain(s.idle * s.level, ENGINE_TAU);
      b.drive.setGain(s.drive * s.level, ENGINE_TAU);
      b.idle.setRate(s.rateIdle, ENGINE_TAU);
      b.drive.setRate(s.rateDrive, ENGINE_TAU);
      b.idle.setSpot(s.pan, s.cutoff, ENGINE_TAU);
      b.drive.setSpot(s.pan, s.cutoff, ENGINE_TAU);
    }
    beams.update(units, placeAt, on);
    bombers.update(inSight, placeAt, on);
    const used = slots.count + beams.count + bombers.count;
    if (used !== reserved) { reserved = used; audio.reserveVoices(reserved); }
  }

  return {
    slots,
    levels,
    /** True while an engine is still changing: keep calling frame() (main.js uses a timer once drawing stops). */
    get settling() { return slots.moving; },
    frame(time, focus, units, on, inSight = null) {
      ambience(focus);
      engines(time, focus, units, on, inSight);
    },
    /** The ambience at once, for a focus (the sound board's beach / forest / plateau switch). */
    setFocus(focus) { fx = NaN; ambience(focus); },
    /** Silent until the next frame(): the battle is parked (#267). */
    quiet() {
      fx = NaN;
      for (const b of Object.values(beds)) b.setGain(0, AMBIENCE_TAU);
      for (const b of bound) { b.idle?.setGain(0, AMBIENCE_TAU); b.drive?.setGain(0, AMBIENCE_TAU); }
      beams.stop();
      bombers.stop();
    },
    stop() {
      for (const b of Object.values(beds)) b.stop();
      for (const b of bound) { b.idle?.stop(); b.drive?.stop(); b.idle = b.drive = null; }
      beams.stop();
      bombers.stop();
      audio.reserveVoices(0);
    },
  };
}
