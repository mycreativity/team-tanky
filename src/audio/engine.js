// The audio engine: a thin Web Audio layer over the pure core in mix.js (placement, zoom,
// voice budget, repeat guard, variation, manifest).
//
// API (the page, and tasks 03 to 05):
//   const audio = createAudio({phone, settings: {getSetting, onSettingChange}})
//   audio.unlock()                  call from a tap on [Play], [Rematch] or the map (synchronously, in the
//                                   gesture): makes the one AudioContext. Phones refuse audio before a
//                                   tap, and no context exists before it, so there is no console error.
//   audio.load()                    fetch the manifest and the files in the background (call once the
//                                   level is on screen; again is a no-op). Decoded once the context exists.
//   audio.play(name, {x, z}, scale?) a sound in the world, placed for the camera (setListener);
//                                   scale {gain, rate} (optional) multiplies its level and playback rate
//   audio.play(name)                an interface sound, unplaced
//                                   -> true when it started; a sound not loaded yet, a context not
//                                   running (no tap yet, page hidden), the repeat guard or a full
//                                   voice budget skip it silently.
//   audio.loop(name)                -> {setGain(v), stop(), playing}; v multiplies the manifest gain.
//                                   Call it any time: before the tap or before the file is decoded the
//                                   handle waits (remembering its gain) and starts by itself once both
//                                   exist; stop() before that cancels it. Loops are outside the voice budget.
//   audio.setListener(x, z, width)  the camera's focus and view width (camera_rig.js), every frame
//   audio.onEvents(events, kindOf)  the match events, the same lists the combat view gets; kindOf(id)
//                                   is a shooter's kind ('light' / 'heavy'). mix.js eventSound maps
//                                   each event to its sound (shot_light, shot_heavy, hit_armour,
//                                   hit_wreck, miss_land sized by its crater, miss_water, destroyed).
//   audio.has(name)                 true once the sound is decoded (the sound board's status)
//   audio.voices                    one-shot voices playing now (?debug: tanky.audio.voices)
//
// Graph: source -> [low-pass -> panner, world sounds] -> gain -> bus -> master -> limiter -> out.
// A world sound far outside the view is quieter, duller (the low-pass) and a little lower
// (playback rate): mix.js place.
// Buses (mix.js BUSES): effects, ambience, interface, music. The master follows the `sound`
// setting and the ambience bus the `ambience` setting, live (squared: a slider is heard as
// even steps). Hidden page: the context is suspended; play() starts nothing unless the
// context runs, so nothing is queued while hidden and nothing missed plays on return. The
// context is resumed when the page shows again, and on any later tap (iOS may leave it
// 'interrupted' after a lock). Sounds never ask for a canvas frame.
// An iPhone with its silent switch on plays no Web Audio: the platform's behaviour (README).

import { place, createVoices, vary, parseManifest, eventSound, VOICE_BUDGET, BUSES } from './mix.js';

const MANIFEST_URL = 'assets/audio/manifest.json';
const BACK_QUIET_MS = 600; // after the page shows again, match events are not heard this long (online_view.js hands out the last 0.5 s)
const LIGHT = () => 'light'; // onEvents without a kind lookup
const RAMP = 0.03; // seconds: level changes, a loop's start and stop, a voice that gives way

/**
 * @param {{phone?: boolean, settings: {getSetting(key): any, onSettingChange(f): () => void},
 *   manifestUrl?: string, fetch?: typeof fetch}} opts
 */
export function createAudio({ phone = false, settings, manifestUrl = MANIFEST_URL, fetch: get = globalThis.fetch?.bind(globalThis) }) {
  const voices = createVoices(phone ? VOICE_BUDGET.phone : VOICE_BUDGET.other);
  let ctx = null, master = null;
  const buses = {};
  let sounds = new Map(); // name -> manifest entry
  const bytes = new Map(); // name -> [ArrayBuffer] (fetched, not decoded yet)
  const buffers = new Map(); // name -> [AudioBuffer] (every variant decoded)
  let loading = false;
  const waiting = new Set(); // loops asked for before their buffer and the context existed
  let quietUntil = 0; // performance.now() until which onEvents is ignored (back from hidden)
  let lx = 0, lz = 0, lw = 1; // the listener: focus and view width
  let seed = 1;
  const spot = { gain: 0, pan: 0, cutoff: 0, rate: 1 }, variation = { index: 0, rate: 1, gain: 1 };
  const heard = { name: '', gain: 1, rate: 1 }; // onEvents: the sound of one event (mix.js eventSound)

  const level = (key) => { const v = settings.getSetting(key); return v * v; };
  function setLevel(param, v) {
    const t = ctx.currentTime;
    param.cancelScheduledValues(t);
    param.setValueAtTime(param.value, t);
    param.linearRampToValueAtTime(v, t + RAMP);
  }
  const running = () => ctx !== null && ctx.state === 'running' && !document.hidden;
  const resume = () => { if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); };

  function decodeAll() {
    for (const [name, list] of bytes) {
      bytes.delete(name);
      Promise.all(list.map((b) => ctx.decodeAudioData(b)))
        .then((decoded) => { buffers.set(name, decoded); startWaiting(); })
        .catch((err) => console.warn(`audio: ${name} could not be decoded: ${err?.message || err}`));
    }
  }

  async function fetchAll() {
    let json, base;
    try {
      base = new URL(manifestUrl, globalThis.location?.href);
      const res = await get(base);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      json = await res.json();
    } catch (err) {
      console.warn(`audio: no manifest (${err?.message || err}); the game is silent`);
      return;
    }
    const parsed = parseManifest(json);
    for (const p of parsed.problems) console.warn(`audio: manifest: ${p}`);
    sounds = parsed.sounds;
    await Promise.all([...sounds.values()].map(async (s) => {
      try {
        const list = await Promise.all(s.files.map(async (f) => {
          const res = await get(new URL(f, base));
          if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
          return res.arrayBuffer();
        }));
        bytes.set(s.name, list);
        if (ctx) decodeAll();
      } catch (err) {
        console.warn(`audio: ${s.name} not loaded: ${err?.message || err}`);
      }
    }));
  }

  /** Starts a loop record's source once the context and its buffer exist; true when it plays. */
  function startLoop(rec) {
    const list = buffers.get(rec.name);
    if (!ctx || !list) return false;
    const sound = sounds.get(rec.name);
    rec.source = ctx.createBufferSource();
    rec.source.buffer = list[0];
    rec.source.loop = true;
    rec.out = ctx.createGain();
    rec.out.gain.value = 0;
    rec.source.connect(rec.out).connect(buses[sound.bus]);
    rec.source.start();
    setLevel(rec.out.gain, sound.gain * rec.v); // fades in: no click
    return true;
  }
  function startWaiting() {
    for (const rec of waiting) if (startLoop(rec)) waiting.delete(rec);
  }

  function stopVoice(v) {
    const t = ctx.currentTime;
    v.gain.gain.setTargetAtTime(0, t, RAMP / 3);
    try { v.source.stop(t + RAMP); } catch { /* already stopped */ }
  }

  const audio = {
    unlock() {
      if (ctx) { resume(); return; }
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try { ctx = new AC(); } catch (err) { console.warn(`audio: no AudioContext: ${err?.message || err}`); return; }
      const limiter = ctx.createDynamicsCompressor(); // a limiter: many blasts at once do not clip
      limiter.threshold.value = -3;
      limiter.knee.value = 0;
      limiter.ratio.value = 20;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.15;
      limiter.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = level('sound');
      master.connect(limiter);
      for (const name of BUSES) {
        buses[name] = ctx.createGain();
        buses[name].connect(master);
      }
      buses.ambience.gain.value = level('ambience');
      settings.onSettingChange((key) => {
        if (key === 'sound') setLevel(master.gain, level('sound'));
        else if (key === 'ambience') setLevel(buses.ambience.gain, level('ambience'));
      });
      // Older iOS starts a context only once something plays inside the tap: one silent sample.
      const kick = ctx.createBufferSource();
      kick.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      kick.connect(ctx.destination);
      kick.start();
      ctx.resume().catch(() => {});
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) ctx.suspend().catch(() => {});
        else { quietUntil = performance.now() + BACK_QUIET_MS; resume(); }
      });
      // pointerup too: iOS counts the end of a touch as the gesture
      for (const type of ['pointerdown', 'pointerup']) document.addEventListener(type, resume, { capture: true, passive: true });
      decodeAll();
    },

    load() { // not async: called every frame, and an async call allocates a Promise even when it returns at once
      if (loading || !get) return;
      loading = true;
      fetchAll();
    },

    setListener(x, z, width) { lx = x; lz = z; lw = width; },

    play(name, pos, scale) {
      if (!running()) return false; // never queued: a suspended context would play it on return
      const sound = sounds.get(name), list = buffers.get(name);
      if (!list) return false;
      let gain = sound.gain, rate = 1;
      if (scale) { gain *= scale.gain; rate *= scale.rate; }
      if (pos) {
        place(pos.x, pos.z, lx, lz, lw, spot);
        if (spot.gain <= 0) return false;
        gain *= spot.gain;
        rate *= spot.rate;
      }
      vary(seed++, list.length, variation);
      gain *= variation.gain;
      rate *= variation.rate;
      const buffer = list[variation.index];
      const now = ctx.currentTime;
      const source = ctx.createBufferSource();
      const out = ctx.createGain();
      const voice = { source, gain: out };
      if (!voices.start(name, gain, now, now + buffer.duration / rate, voice)) return false;
      if (voices.evicted) stopVoice(voices.evicted);
      source.buffer = buffer;
      source.playbackRate.value = rate;
      out.gain.value = gain;
      if (pos) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = Math.min(spot.cutoff, ctx.sampleRate / 2);
        const panner = ctx.createStereoPanner();
        panner.pan.value = spot.pan;
        source.connect(filter).connect(panner).connect(out);
      } else {
        source.connect(out);
      }
      out.connect(buses[sound.bus]);
      source.onended = () => { voices.release(voice); out.disconnect(); };
      source.start(now);
      return true;
    },

    loop(name) {
      const rec = { name, v: 1, source: null, out: null };
      if (!startLoop(rec)) waiting.add(rec);
      let stopped = false;
      return {
        get playing() { return rec.source !== null && !stopped; },
        setGain(v) {
          if (stopped) return;
          rec.v = v;
          if (rec.out) setLevel(rec.out.gain, sounds.get(name).gain * v);
        },
        stop() {
          if (stopped) return;
          stopped = true;
          waiting.delete(rec);
          if (!rec.source) return;
          setLevel(rec.out.gain, 0);
          rec.source.stop(ctx.currentTime + RAMP);
          rec.source.onended = () => rec.out.disconnect();
        },
      };
    },

    onEvents(events, kindOf = LIGHT) {
      if (!running() || performance.now() < quietUntil) return; // missed sounds never play on return
      for (let i = 0; i < events.length; i++) {
        if (eventSound(events, i, kindOf, heard)) audio.play(heard.name, events[i], heard);
      }
    },

    has(name) { return buffers.has(name); },

    get voices() { return ctx ? voices.count(ctx.currentTime) : 0; },
  };
  return audio;
}
