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
//                                   scale {gain, rate} (optional) multiplies its level and playback rate,
//                                   scale.variant >= 0 takes that file (modulo their number) instead of a random one;
//                                   a number as scale is the gain alone.
//                                   A sound with priority in the manifest (hq_blast) is never refused or evicted.
//   audio.play(name)                an interface sound, unplaced (src/audio/cues.js is the usual caller)
//                                   -> true when it started; a sound not loaded yet, a context not
//                                   running (no tap yet, page hidden), the repeat guard or a full
//                                   voice budget skip it silently.
//   audio.loop(name, opts?)         -> {setGain(v, tau?), setRate(r, tau?), setSpot(pan, cutoff, tau?), stop(), playing};
//                                   v multiplies the manifest gain; a tau (seconds) glides to the new value
//                                   (setTargetAtTime), else a 30 ms ramp. opts {spatial: true} puts a low-pass and
//                                   a stereo panner in the chain (setSpot; the engines use it with mix.js place),
//                                   opts {offset} (0..1) starts the loop that share into the file.
//                                   Call it any time: before the tap or before the file is decoded the
//                                   handle waits (remembering its settings) and starts by itself once both
//                                   exist; stop() before that cancels it. Loops are outside the voice budget:
//                                   reserveVoices(n) holds n of the one-shot slots for the engines instead.
//   audio.fadePhrases(seconds)      the interface sounds longer than 1 s (the end phrases) fade out; shorter ones
//                                   (clicks) play on. A quick [Rematch] uses it, so a phrase is never cut. It also opens
//                                   the effects bus again after a result: a new match or a move is coming.
//   audio.graph()                   {ctx, bus(name)} while the context runs, else null: the hangar's own sounds (#272)
//   audio.reserveVoices(n)          the engines in use: one-shots then get the budget less n
//   audio.fadeEffects(on, seconds, after?) the effects bus (combat, engines) fades out or back, `after` seconds from
//                                   now; the ambience bus is not touched. onEvents does it itself: after an 'ended'
//                                   event the bus stays open END_HOLD_S (the HQ goes up, #355) and then fades over
//                                   END_FADE_S. fadePhrases() ([Rematch], a move) brings it back at once; unlock()
//                                   or a shot does once the battle is over (a tap on the map during it does not).
//   audio.setListener(x, z, width, yaw?)  the camera's focus, view width and yaw (camera_rig.js), every frame
//   audio.onEvents(events, kindOf)  the match events, the same lists the combat view gets; kindOf(id)
//                                   is a shooter's kind ('light' / 'heavy'). mix.js eventSound maps
//                                   each event to its sound (shot_light, shot_heavy, hit_armour,
//                                   hit_wreck (a hit that does no damage), miss_land sized by its crater, miss_water, destroyed).
//   audio.has(name)                 true once the sound is decoded (the sound board's status)
//   audio.length(name)              the longest variant's seconds, 0 when not decoded (voice.js)
//   audio.voices                    one-shot voices playing now (?debug: wolfram.audio.voices)
//
// Graph: source -> [low-pass -> panner, world sounds] -> gain -> bus -> master -> limiter -> out.
// A world sound far outside the view is quieter, duller (the low-pass) and a little lower
// (playback rate): mix.js place.
// Manifest sounds with late: true (the commander's voice, #157) are fetched after all the others.
// Sounds on the interface bus are outside the voice budget and its repeat guard (cues.js has its own):
// an interface cue is never refused or evicted for combat noise, and a click never takes a combat slot.
// status().dropped counts the effect sounds the budget or the repeat guard refused or evicted.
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
export const END_HOLD_S = 6; // after the result the effects bus stays open this long: the HQ goes up (#355)
export const END_FADE_S = 3; // and then fades out in this long
const END_REOPEN_MS = (END_HOLD_S + END_FADE_S + 1) * 1000; // the battle plays on until here: a shot or a tap after it is a new match's

/**
 * @param {{phone?: boolean, settings: {getSetting(key): any, onSettingChange(f): () => void},
 *   manifestUrl?: string, fetch?: typeof fetch}} opts
 */
// The status of a response is never trusted: the iOS app (Capacitor's capacitor:// scheme handler)
// answers media files such as .m4a with a plain, non-HTTP response (status 0, ok false), and its
// status may be anything else. A response that resolved has arrived; only an empty body counts as
// not loaded here, and bytes that are not audio fail in decodeAudioData (reported, with the reason).
async function bodyOf(res, what) {
  const buf = await res.arrayBuffer();
  if (buf.byteLength === 0) throw new Error(`${what}: empty body (HTTP ${res.status})`);
  return buf;
}

export function createAudio({ phone = false, settings, manifestUrl = MANIFEST_URL, fetch: get = globalThis.fetch?.bind(globalThis) }) {
  const voices = createVoices(phone ? VOICE_BUDGET.phone : VOICE_BUDGET.other);
  let ctx = null, master = null;
  const buses = {};
  let sounds = new Map(); // name -> manifest entry
  const bytes = new Map(); // name -> [ArrayBuffer] (fetched, not decoded yet)
  const buffers = new Map(); // name -> [AudioBuffer] (every variant decoded)
  let loading = false;
  const info = { state: 'not started', decoded: 0, total: 0, failed: 0, manifest: true, interrupted: 0, dropped: 0 }; // audio.status(); manifest false: it did not load or parse
  const turn = new Map(); // name -> the variant an interface sound played last
  const failed = new Set(); // names of sounds that did not load or decode
  const waiting = new Set(); // loops asked for before their buffer and the context existed
  let endedAt = -Infinity; // performance.now() of the last 'ended' event; the effects bus is faded out since
  let quietUntil = 0; // performance.now() until which onEvents is ignored (back from hidden)
  let lx = 0, lz = 0, lw = 1, lyaw = 0; // the listener: focus, view width and yaw
  let seed = 1;
  const phrases = new Set(); // interface sounds longer than a second, playing: {source, gain}
  const spot = { gain: 0, pan: 0, cutoff: 0, rate: 1 }, variation = { index: 0, rate: 1, gain: 1 };
  const heard = { name: '', gain: 1, rate: 1 }; // onEvents: the sound of one event (mix.js eventSound)

  const level = (key) => { const v = settings.getSetting(key); return v * v; };
  // What glide and setLevel last scheduled on a param: {t0, v0, v1, t1} (a ramp) or {t0, v0, v1, tau}
  // (a glide). Its value now is worked out from this, not read from param.value: Firefox may answer
  // the last value set rather than the automated one, and Chrome answers the last render quantum.
  // Every automation goes through hold(); a param set by .value directly is never automated after.
  const shadows = new WeakMap();
  function shadowValue(param, t) {
    const s = shadows.get(param);
    if (!s) return param.value; // never automated: its value is what was set
    if (s.tau !== undefined) return s.v1 + (s.v0 - s.v1) * Math.exp(-Math.max(0, t - s.t0) / s.tau); // a glide may start later than now
    return t >= s.t1 ? s.v1 : s.v0 + (s.v1 - s.v0) * (t - s.t0) / (s.t1 - s.t0);
  }
  /**
   * Drops what is scheduled on `param` from t on and anchors the value it has at t (returned), so
   * the next ramp or glide starts there: a glide after a ramp (or a glide) is never overruled by
   * the earlier ramp's end, and nothing jumps. cancelAndHoldAtTime (not in Safari or Firefox)
   * adds no event after a finished ramp, so the setValueAtTime is needed either way (else the next
   * linear ramp starts from the old event's time: a step).
   */
  function hold(param, t) {
    const v = shadowValue(param, t);
    if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(t);
    else param.cancelScheduledValues(t);
    param.setValueAtTime(v, t);
    return v;
  }
  /** Glides `param` to v with time constant tau seconds (no click, no steps), starting `after` seconds from now, or ramps in RAMP seconds. */
  function glide(param, v, tau, after = 0) {
    if (!(tau > 0)) { setLevel(param, v); return; }
    const t = ctx.currentTime;
    shadows.set(param, { t0: t + after, v0: hold(param, t), v1: v, tau });
    param.setTargetAtTime(v, t + after, tau);
  }
  /** Ramps `param` to v in `seconds` (RAMP) from where it is now. */
  function setLevel(param, v, seconds = RAMP) {
    const t = ctx.currentTime;
    shadows.set(param, { t0: t, v0: hold(param, t), v1: v, t1: t + seconds });
    param.linearRampToValueAtTime(v, t + seconds);
  }
  const running = () => ctx !== null && ctx.state === 'running' && !document.hidden;
  const resume = () => { if (ctx && ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => {}); };

  function decodeAll() {
    for (const [name, list] of bytes) {
      bytes.delete(name);
      Promise.all(list.map((b) => ctx.decodeAudioData(b)))
        .then((decoded) => { buffers.set(name, decoded); startWaiting(); }, // startWaiting reports its own failures
          (err) => { failed.add(name); console.warn(`audio: ${name} could not be decoded: ${err?.message || err}`); });
    }
  }

  async function fetchAll() {
    let json, base;
    try {
      base = new URL(manifestUrl, globalThis.location?.href);
      const res = await get(base);
      json = await res.json(); // whatever the status: a body that parses is the manifest
    } catch (err) {
      console.warn(`audio: no manifest (${err?.message || err}); the game is silent`);
      info.manifest = false;
      return;
    }
    const parsed = parseManifest(json);
    for (const p of parsed.problems) console.warn(`audio: manifest: ${p}`);
    sounds = parsed.sounds;
    // The commander's voice (late: true) is fetched after everything else: it must not delay the first sounds on a phone.
    const all = [...sounds.values()];
    const fetchSound = async (s) => {
      try {
        const list = await Promise.all(s.files.map(async (f) => {
          const res = await get(new URL(f, base));
          return bodyOf(res, f);
        }));
        bytes.set(s.name, list);
        if (ctx) decodeAll();
      } catch (err) {
        failed.add(s.name);
        console.warn(`audio: ${s.name} not loaded: ${err?.message || err}`);
      }
    };
    await Promise.all(all.filter((s) => !s.late).map(fetchSound));
    await Promise.all(all.filter((s) => s.late).map(fetchSound));
  }

  /** Starts a loop record's source once the context and its buffer exist; true when it plays. */
  function startLoop(rec) {
    const list = buffers.get(rec.name);
    if (!ctx || !list) return false;
    const sound = sounds.get(rec.name);
    rec.source = ctx.createBufferSource();
    rec.source.buffer = list[0];
    rec.source.loop = true;
    rec.source.playbackRate.value = rec.rate;
    rec.out = ctx.createGain();
    rec.out.gain.value = 0;
    if (rec.spatial) {
      rec.filter = ctx.createBiquadFilter();
      rec.filter.type = 'lowpass';
      rec.filter.frequency.value = Math.min(rec.cutoff, ctx.sampleRate / 2);
      rec.panner = ctx.createStereoPanner();
      rec.panner.pan.value = rec.pan;
      rec.source.connect(rec.filter).connect(rec.panner).connect(rec.out);
    } else {
      rec.source.connect(rec.out);
    }
    rec.out.connect(buses[sound.bus]);
    rec.source.start(0, rec.offset * list[0].duration);
    setLevel(rec.out.gain, sound.gain * rec.v); // fades in: no click
    return true;
  }
  /**
   * startLoop that never throws: 'started', 'later' (no context or buffer yet: it waits), or
   * 'failed' (reported, not as a decode failure, and its half-made nodes undone; it never plays).
   */
  function tryStartLoop(rec) {
    try {
      return startLoop(rec) ? 'started' : 'later';
    } catch (err) {
      try { rec.source?.stop(); } catch { /* never started */ }
      try { rec.out?.disconnect(); } catch { /* never connected */ }
      rec.source = rec.out = rec.filter = rec.panner = null;
      console.warn(`audio: loop ${rec.name} could not start: ${err?.message || err}`);
      return 'failed';
    }
  }
  /** Starts the waiting loops that can start now; one that fails is dropped, the others still start. */
  function startWaiting() {
    for (const rec of waiting) if (tryStartLoop(rec) !== 'later') waiting.delete(rec);
  }

  function stopVoice(v) {
    const t = ctx.currentTime;
    setLevel(v.gain.gain, 0); // a linear ramp reaches 0 by the stop: no click
    try { v.source.stop(t + RAMP); } catch { /* already stopped */ }
  }

  const audio = {
    unlock() {
      if (ctx) { resume(); if (performance.now() - endedAt >= END_REOPEN_MS && endedAt > -Infinity) audio.fadeEffects(true, 0.3); return; }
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
      // iOS interrupts the context (call, Siri, notification, another app's audio): count it and
      // resume at once; iOS often allows that without a gesture. The taps below are the fallback.
      let was = ctx.state; // count each move into 'interrupted' once, however the events bunch up
      ctx.addEventListener?.('statechange', () => { if (ctx.state === 'interrupted' && was !== 'interrupted') info.interrupted++; was = ctx.state; resume(); });
      for (const type of ['focus', 'pageshow']) globalThis.addEventListener?.(type, resume);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) ctx.suspend().catch(() => {});
        else { quietUntil = performance.now() + BACK_QUIET_MS; resume(); }
      });
      // pointerup too: iOS counts the end of a touch as the gesture; touchend and click are its real activation events
      for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) document.addEventListener(type, resume, { capture: true, passive: true });
      decodeAll();
    },

    load() { // not async: called every frame, and an async call allocates a Promise even when it returns at once
      if (loading || !get) return;
      loading = true;
      fetchAll().catch((err) => console.warn(`audio: loading failed: ${err?.message || err}`)); // never an unhandled rejection
    },

    setListener(x, z, width, yaw = 0) { lx = x; lz = z; lw = width; lyaw = yaw; },

    play(name, pos, scale) {
      if (!running()) return false; // never queued: a suspended context would play it on return
      const sound = sounds.get(name), list = buffers.get(name);
      if (!list) return false;
      let gain = sound.gain, rate = 1;
      if (typeof scale === 'number') gain *= scale; // a level only (the HQ's beats, #355)
      else if (scale) { gain *= scale.gain; rate *= scale.rate; }
      if (pos) {
        place(pos.x, pos.z, lx, lz, lw, spot, lyaw);
        if (spot.gain <= 0) return false;
        gain *= spot.gain;
        rate *= spot.rate;
      }
      const ui = sound.bus === 'interface';
      if (!ui) { // an interface cue is the same every time: no variation, and no budget
        vary(seed++, list.length, variation);
        gain *= variation.gain;
        rate *= variation.rate;
      }
      let pick = variation.index;
      if (!ui && scale?.variant >= 0) pick = scale.variant % list.length;
      if (ui) { // an interface sound with several variants (the commander's takes) rotates them; a cue has one
        pick = ((turn.get(name) ?? -1) + 1) % list.length;
        turn.set(name, pick);
      }
      const buffer = list[pick];
      const now = ctx.currentTime;
      // the budget and the repeat guard first: a refused sound makes no node. The voice is the
      // handle the budget holds (and evicts or releases), so its nodes are filled in after.
      const voice = { source: null, gain: null };
      if (!ui) {
        if (!voices.start(name, gain, now, now + buffer.duration / rate, voice, sound.priority)) { info.dropped++; return false; }
        if (voices.evicted) { info.dropped++; stopVoice(voices.evicted); }
      }
      const source = voice.source = ctx.createBufferSource();
      const out = voice.gain = ctx.createGain();
      if (ui && buffer.duration > 1) phrases.add(voice);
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
      source.onended = () => { voices.release(voice); phrases.delete(voice); out.disconnect(); };
      source.start(now);
      return true;
    },

    loop(name, opts) {
      const rec = { name, v: 1, rate: 1, spatial: !!opts?.spatial, offset: opts?.offset ?? 0, pan: 0, cutoff: 18000, source: null, out: null, filter: null, panner: null };
      if (tryStartLoop(rec) === 'later') waiting.add(rec);
      let stopped = false;
      return {
        get playing() { return rec.source !== null && !stopped; },
        setGain(v, tau) {
          if (stopped) return;
          rec.v = v;
          if (rec.out) glide(rec.out.gain, sounds.get(name).gain * v, tau);
        },
        setRate(r, tau = 0.1) {
          if (stopped) return;
          rec.rate = r;
          if (rec.source) glide(rec.source.playbackRate, r, tau);
        },
        setSpot(pan, cutoff, tau = 0.1) {
          if (stopped || !rec.spatial) return;
          rec.pan = pan;
          rec.cutoff = cutoff;
          if (rec.panner) { glide(rec.panner.pan, pan, tau); glide(rec.filter.frequency, Math.min(cutoff, ctx.sampleRate / 2), tau); }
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
      const now = performance.now();
      for (let i = 0; i < events.length; i++) {
        const e = events[i];
        if (e.type === 'ended') { endedAt = now; audio.fadeEffects(false, END_FADE_S, END_HOLD_S); continue; }
        if (e.type === 'shot' && endedAt > -Infinity && now - endedAt > END_REOPEN_MS) audio.fadeEffects(true, 0.3); // a new match
        if (eventSound(events, i, kindOf, heard)) audio.play(heard.name, e, heard);
      }
    },

    fadePhrases(seconds = 0.4) {
      if (!ctx) return;
      if (endedAt > -Infinity) audio.fadeEffects(true, 0.3); // [Rematch] or a move: the next battle is heard
      const t = ctx.currentTime;
      for (const v of phrases) {
        setLevel(v.gain.gain, 0, seconds);
        try { v.source.stop(t + seconds); } catch { /* already stopped */ }
      }
      phrases.clear();
    },

    /** The context and the buses for a sound made elsewhere (the hangar's, #272), once unlocked and running; else null. */
    graph() { return running() ? { ctx, bus: (name) => buses[name] } : null; },

    reserveVoices(n) { voices.reserve(n); },

    fadeEffects(on, seconds = 1, after = 0) {
      if (!on) { endedAt = Math.max(endedAt, performance.now()); } else endedAt = -Infinity;
      if (ctx) glide(buses.effects.gain, on ? 1 : 0, seconds / 3, after);
    },

    has(name) { return buffers.has(name); },

    /** The longest variant of a decoded sound in seconds, 0 when it is not decoded (the voice's one-at-a-time rule). */
    length(name) { let m = 0; for (const b of buffers.get(name) ?? []) m = Math.max(m, b.duration); return m; },

    /** What the debug panel shows: the context's state ('not started' before the first tap) and the sound counts. */
    status() {
      info.state = ctx ? ctx.state : 'not started'; info.decoded = buffers.size; info.total = sounds.size; info.failed = failed.size;
      return info; // one object, reused: the panel asks every frame
    },

    get voices() { return ctx ? voices.count(ctx.currentTime) : 0; },
  };
  return audio;
}
