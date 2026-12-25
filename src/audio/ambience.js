// Ambience and tank engines: the pure core (no Web Audio; Node tests in tests/audio_ambience.test.js).
// The layer that plays them is soundscape.js.
//
// - seaShare(): how much sea is near the camera's focus, from the height field at fixed points
//   (the focus and two rings), each point counting by how far under the sea level it is, so the
//   share changes smoothly as the focus moves over a shore.
// - ambienceLevels(): the levels (0..1) of the three beds from that share, the ground height
//   under the focus and the view width: sea (loud on the beach, almost gone on the Tableland),
//   wind (rises a little with height and with zooming out) and the bed of pines and distant
//   birds (inland).
// - engineLevels(): the idle and drive levels, the playback rate and the low-pass cutoff of a
//   tank's engine from its speed, its kind and the mud under it.
// - createEngineSlots(): which tanks have an engine voice (the nearest to the focus, at most
//   `max`; a tank that has one keeps it unless another is clearly nearer), and each voice's
//   smoothed state: it fades in when it is given to a tank, follows the tank's speed, and fades
//   out before it is given to another tank, so switching is never heard as a cut.

import { RULES } from '../sim/rules.js';

export const SEA_LEVEL = 0; // y of the water (src/world/level.js raycastLevel, the water plane)
const SEA_SOFT = 0.5; // m: a point counts fully as sea this far below the sea level and not at all this far above
const RING_RADII = [0.2, 0.5]; // of the view width (at least MIN_RADIUS metres)
const RING_POINTS = 8;
const MIN_RADIUS = 30; // m: the rings at a close zoom still reach past the shore
export const SEA_FULL = 0.5; // share of sea at which the surf is at full level
export const WIND_TOP = 30; // m of ground height at which the wind has risen all it does
const ZOOM_NEAR = 60, ZOOM_FAR = 350; // m of view width (as in mix.js place)

const OFFSETS = [[0, 0]];
for (const r of RING_RADII) {
  for (let i = 0; i < RING_POINTS; i++) {
    const a = (i + (r === RING_RADII[0] ? 0 : 0.5)) / RING_POINTS * 2 * Math.PI;
    OFFSETS.push([r * Math.cos(a), r * Math.sin(a)]);
  }
}
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/**
 * The share (0..1) of sea around (fx, fz) for a view `viewWidth` metres wide: `heightAt(x, z)`
 * (the level's ground height, the sea floor under the sea level) sampled at the focus and two
 * rings of 8 points; a point counts as sea by how far it is under `seaLevel` (soft over +-0.5 m).
 */
export function seaShare(heightAt, fx, fz, viewWidth, seaLevel = SEA_LEVEL) {
  let sum = 0;
  for (let i = 0; i < OFFSETS.length; i++) {
    const o = OFFSETS[i];
    const scale = i === 0 ? 0 : Math.max(MIN_RADIUS / RING_RADII[0], viewWidth);
    const h = heightAt(fx + o[0] * scale, fz + o[1] * scale);
    sum += clamp01((seaLevel + SEA_SOFT - h) / (2 * SEA_SOFT));
  }
  return sum / OFFSETS.length;
}

/**
 * Levels {sea, wind, bed} (0..1, multiplied by each sound's manifest gain) for a sea share, the
 * ground height under the focus (m) and the view width (m), written into `out`.
 */
export function ambienceLevels(share, groundY, viewWidth, out) {
  const zoom = clamp01((viewWidth - ZOOM_NEAR) / (ZOOM_FAR - ZOOM_NEAR));
  const high = clamp01(groundY / WIND_TOP);
  const sea = clamp01(share / SEA_FULL);
  out.sea = sea * sea * (3 - 2 * sea); // smoothstep: no kink where the sea starts
  out.wind = 0.3 + 0.3 * high + 0.25 * zoom;
  const land = 1 - clamp01(share / SEA_FULL);
  out.bed = land * land * (1 - 0.5 * zoom) * (1 - 0.4 * high);
  return out;
}

// ---- Engines

export const ENGINE_SLOTS = 4;
export const ENGINE_TOP = { light: 9, heavy: 6, buggy: 12, mortar: 7, lynx: 8, artillery: 6.5, howitzer: 5.2, breaker: 4.5, superheavy: 4.2, airdefence: 7.5, atgm: 8,
  uav: 7.5, // the Kestrel (#263), a truck as the Mantis
  laser: 8, // the Gecko (#349)
  bomber: 5.6, // the Condor (#375), a heavy truck
  radar: 7, // the Owl (#390), a light vehicle
  raider: 10, // the Fox (#429)
  picket: 5, // the Armadillo (#431)
}; // m/s: the engine at its highest pitch (tests/kinds.test.js: one entry per kind; about 7 x the kind's speedFactor)
const IDLE_TO_DRIVE = 1.5; // m/s over which the idle loop gives way to the driving loop
const ENGINE_PITCH = { buggy: 1.25, breaker: 0.85, superheavy: 0.78, laser: 1.15 }; // the Hare reuses the light engine loops, a higher version of them; the Rhino and the Bear (#433) the heavy ones, lower (#180: a low engine)
const IDLE_RATE = [0.95, 1.05], DRIVE_RATE = [0.8, 1.3]; // playback rate at standstill and at ENGINE_TOP
const REV = 0.06; // playback rate added while accelerating at the kind's RULES[kind].accel (and taken off while braking): the engine revs and settles
const CUTOFF = [9000, 2200]; // Hz at dry and at full mud ("tracks on mud sound duller")
const MIN_LEVEL = 0.02; // an engine quieter than this (after distance) is not worth a voice
const KEEP = 0.75; // a tank with a voice counts as this much nearer than it is (no flip-flop between two at the same distance)

/**
 * The state of one engine from a tank's speed (m/s), kind and mud (0..1), into `out`:
 * idle and drive (0..1, equal power: the sum of squares is 1 at every speed), rate_idle and
 * rate_drive (the loops' playback rates) and cutoff (Hz).
 */
export function engineLevels(speed, kind, mud, out) {
  const s = clamp01(speed / (ENGINE_TOP[kind] ?? ENGINE_TOP.light));
  const x = clamp01(speed / IDLE_TO_DRIVE) * Math.PI / 2;
  out.idle = Math.cos(x);
  out.drive = Math.sin(x) * (0.7 + 0.3 * s);
  const pitch = ENGINE_PITCH[kind] ?? 1;
  out.rateIdle = (IDLE_RATE[0] + (IDLE_RATE[1] - IDLE_RATE[0]) * s) * pitch;
  out.rateDrive = (DRIVE_RATE[0] + (DRIVE_RATE[1] - DRIVE_RATE[0]) * s) * pitch;
  out.cutoff = CUTOFF[0] + (CUTOFF[1] - CUTOFF[0]) * clamp01(mud);
  return out;
}

const smoothing = (dt, tau) => 1 - Math.exp(-dt / tau);
const TAU = { level: 0.25, mix: 0.2, rate: 0.35, out: 0.25, spot: 0.15 };
const MOVING = 0.0005; // summed change per update below which a voice has settled
const SILENT = 0.004; // a fading voice this quiet is free

/**
 * `max` engine voices. update(units, fx, fz, viewWidth, dt, place, on) once per update (a
 * few times a second to many; dt in seconds): `units` {id, kind, x, z, speed, mud, hp},
 * `place(x, z, out)` the mix.js placement for the listener (pan, gain, cutoff); `on` false
 * fades every voice out (no match). Then `slots[i]` is {id, serial, kind, level, idle, drive,
 * rateIdle, rateDrive, pan, cutoff}: id null = free (stop its loops); serial changes whenever
 * the voice was given to another tank (start its loops for `kind`); level is the distance
 * level times the fade; the other fields are smoothed and ready to be applied. `count` is the
 * number of voices in use.
 */
export function createEngineSlots(max = ENGINE_SLOTS) {
  const slots = [];
  for (let i = 0; i < max; i++) {
    slots.push({
      id: null, serial: 0, kind: 'light', level: 0, idle: 1, drive: 0, rateIdle: 1, rateDrive: 1, pan: 0, cutoff: 9000, cutoffSpot: 9000,
      prevSpeed: 0, accel: 0, leaving: false, mix: { idle: 1, drive: 0, rateIdle: 1, rateDrive: 1, cutoff: 9000 },
    });
  }
  const chosen = new Array(max).fill(null); // ids
  const score = new Float64Array(64);
  const spot = { pan: 0, gain: 0, cutoff: 0, rate: 1 };
  let serial = 0;
  const state = {
    slots,
    count: 0,
    moving: false, // some voice is still changing (leaving, or following its tank): update again soon
    update(units, fx, fz, viewWidth, dt, place, on = true) {
      dt = Math.min(0.25, Math.max(0.001, dt));
      // 1. the nearest audible tanks, at most `max`
      let nChosen = 0;
      if (on) {
        const n = Math.min(units.length, score.length);
        for (let i = 0; i < n; i++) {
          const u = units[i];
          if (!(u.hp > 0)) { score[i] = Infinity; continue; }
          place(u.x, u.z, spot);
          const gain = spot.gain * spot.gain;
          if (gain < MIN_LEVEL) { score[i] = Infinity; continue; }
          const d = Math.hypot(u.x - fx, u.z - fz);
          score[i] = holds(u.id) ? d * KEEP : d;
        }
        for (let k = 0; k < max; k++) {
          let best = -1;
          for (let i = 0; i < n; i++) if (score[i] < Infinity && (best < 0 || score[i] < score[best])) best = i;
          if (best < 0) break;
          chosen[nChosen++] = units[best].id;
          score[best] = Infinity;
        }
      }
      for (let k = nChosen; k < max; k++) chosen[k] = null;
      // 2. voices of tanks that are no longer chosen leave; tanks chosen without a voice take a free one
      for (const s of slots) s.leaving = s.id !== null && !isChosen(s.id, nChosen);
      for (let k = 0; k < nChosen; k++) {
        const id = chosen[k];
        if (holds(id)) continue;
        const free = slots.find((s) => s.id === null);
        if (!free) continue; // the leaving voices free up within a fraction of a second
        const u = find(units, id);
        free.id = id; free.kind = ENGINE_TOP[u.kind] ? u.kind : 'light'; free.serial = ++serial;
        free.level = 0; free.cutoffSpot = 18000; free.pan = 0; free.prevSpeed = Math.abs(u.speed || 0); free.accel = 0; free.leaving = false;
        engineLevels(Math.abs(u.speed || 0), free.kind, u.mud || 0, free.mix);
        free.idle = free.mix.idle; free.drive = free.mix.drive; free.rateIdle = free.mix.rateIdle; free.rateDrive = free.mix.rateDrive; free.cutoff = free.mix.cutoff;
      }
      // 3. smooth every voice towards its tank
      let count = 0, moving = false;
      for (const s of slots) {
        if (s.id === null) continue;
        const u = find(units, s.id);
        const speed = u && u.hp > 0 ? Math.abs(u.speed || 0) : 0; // negative online while it backs up (#350)
        let target = 0;
        if (!s.leaving && u) {
          place(u.x, u.z, spot);
          target = spot.gain * spot.gain;
          s.pan += (spot.pan - s.pan) * smoothing(dt, TAU.spot);
          s.cutoffSpot = spot.cutoff;
        }
        const before = s.idle + s.drive + s.rateIdle + s.rateDrive + s.level + s.pan * 0.1;
        const acc = (speed - s.prevSpeed) / dt, accel = RULES[s.kind].accel;
        s.prevSpeed = speed;
        s.accel += (Math.max(-accel, Math.min(accel, acc)) - s.accel) * smoothing(dt, TAU.mix);
        engineLevels(speed, s.kind, u ? u.mud || 0 : 0, s.mix);
        const km = smoothing(dt, TAU.mix), kr = smoothing(dt, TAU.rate);
        const rev = REV * s.accel / accel;
        s.idle += (s.mix.idle - s.idle) * km;
        s.drive += (s.mix.drive - s.drive) * km;
        s.rateIdle += (s.mix.rateIdle + rev - s.rateIdle) * kr;
        s.rateDrive += (s.mix.rateDrive + rev - s.rateDrive) * kr;
        s.cutoff += (Math.min(s.mix.cutoff, s.cutoffSpot) - s.cutoff) * km;
        s.level += (target - s.level) * smoothing(dt, s.leaving || target === 0 ? TAU.out : TAU.level);
        if (s.leaving && s.level < SILENT) { s.id = null; s.level = 0; moving = true; continue; }
        if (s.leaving || Math.abs(s.idle + s.drive + s.rateIdle + s.rateDrive + s.level + s.pan * 0.1 - before) > MOVING) moving = true;
        count++;
      }
      state.count = count;
      state.moving = moving || nChosen > count;
      return state;
    },
  };
  function holds(id) { for (const s of slots) if (s.id === id) return true; return false; }
  function isChosen(id, n) { for (let k = 0; k < n; k++) if (chosen[k] === id) return true; return false; }
  function find(units, id) { for (let i = 0; i < units.length; i++) if (units[i].id === id) return units[i]; return null; }
  return state;
}
