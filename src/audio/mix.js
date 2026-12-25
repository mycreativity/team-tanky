// The audio engine's pure core (no Web Audio; Node tests in tests/audio_mix.test.js). The
// Web Audio layer over it is engine.js.
//
// - place(): where a sound in the world sits in the mix, from the camera (camera_rig.js: a
//   focus point, the view width and the yaw, which turns the world's x and z into right on
//   screen and depth, render/view_yaw.js). In view: full level, panned by its screen x. Outside the view the level falls
//   off with the distance to the view's edge, counted in view widths, so a fight one or two
//   screens away is heard as distant at any zoom; beyond AUDIBLE_WIDTHS it is not played.
//   Zoomed out, single sounds are quieter and duller (a lower low-pass cutoff). Distance
//   dulls more strongly and lowers the pitch a little (rate), so a blast far off is heard as
//   distant: lower and softer.
// - createVoices(): the voice budget (VOICE_BUDGET: 16 on phones, 24 elsewhere) and the
//   repeat guard (one sound is not started twice within REPEAT_MS, so a volley does not stack
//   into one loud click; a louder repeat replaces the earlier one, so a far shot first in the
//   list does not hide a near one). Full, the quietest voice gives way, the oldest among equals; a new
//   sound quieter than every playing one is refused.
// - vary(): a deterministic variant and a small pitch and level spread from a seed.
// - parseManifest(): assets/audio/manifest.json, checked.
// - eventSound(): which sound a match event makes (src/sim/combat.js events): a shot by its
//   shooter's kind, a hit on armour or one that does no damage (a shell landing where its target just died: hit_wreck), a miss on land (sized by its crater) or in
//   the water, a destruction (issue #355: a unit
//   one of the `destroyed` variants by its id, higher and softer when light, lower and louder when heavy, by its armour
//   class; a building `destroyed_building`; the HQ none, the picture plays `hq_blast` at its own moments). A killing hit sounds as well as the 'destroyed' that follows it. A Scorpion's
//   (kind 'artillery', story 01) rockets sound by its kinds.js `shot` ('rocket': shot_rocket); its 'deploy' event
//   (unfolding, on true, or folding back) plays deploy_servo, folding a little lower (DEPLOY_FOLD_RATE). Each rocket of a
//   volley gets the engine's per-play pitch and level spread (vary), so a volley does not machine-gun.

import { STRUCTURE_ID } from '../sim/structures.js';
import { hash2 } from '../sim/rng.js';
import { RULES } from '../sim/rules.js';
import { STRUCTURE_SHOTS, shotOf, armourOf, hasTubes, digs, roofOf } from '../sim/kinds.js';
import { craterAfter } from '../render/combat_fx.js';

export const BUSES = ['effects', 'ambience', 'interface', 'music'];
export const VOICE_BUDGET = { phone: 16, other: 24 };
export const REPEAT_MS = 40;
export const AUDIBLE_WIDTHS = 6; // view widths beyond the view's edge where a sound stops
export const PAN_MAX = 0.8; // never fully in one ear
export const PITCH_SPREAD = 0.05; // playback rate 1 +- this
export const LEVEL_SPREAD = 0.12; // gain 1 +- this
export const DISTANT_PITCH = 0.06; // playback rate this much lower two view widths or more outside the view
const VIEW_HALF_DEPTH = 0.3; // half the ground depth in view, as a share of the view width (phone landscape)
const FALLOFF = 1.5; // gain 1 / (1 + FALLOFF * view widths outside)
const ZOOM_NEAR = 60, ZOOM_FAR = 350; // metres of view width: full level up to near, ZOOM_GAIN at far
const ZOOM_GAIN = 0.5;
const CUTOFF_NEAR = 18000, CUTOFF_FAR = 3000, CUTOFF_MIN = 400; // Hz
const DISTANT_DULL = 3; // cutoff / (1 + this * view widths outside)
// A miss on land is sized by its crater: the light gun's crater sounds at MISS_SMALL, the
// heavy gun's at MISS_BIG (gain and playback rate), others in between or beyond, clamped.

// A unit's blast by its armour class (kinds.js): in proportion to what blows up (#355). An unknown kind counts as medium.
const UNIT_BLAST = { light: { gain: 0.72, rate: 1.12 }, medium: { gain: 0.92, rate: 1 }, heavy: { gain: 1.15, rate: 0.87 } };
const TUBE_SHOT = { rate: 1.25, gain: 0.7 }; // a Fox's small rocket (#429): the Scorpion's launch, sharper and softer, for six follow each other in 0.6 s
const BEAR_SHOT = { gain: 1.2, rate: 0.84 }, ROOF_SHOT = { gain: 0.35, rate: 1.35 }; // the Bear (#433): its large gun deeper than a Bison's, the small one on its roof a light bark
const DUG_SHOT = { rate: 1.22, gain: 0.8 }; // an Armadillo's short gun (#431): a dry crack, higher and softer than a Jackal's
const DEPLOY_FOLD_RATE = 0.9; // folding back plays the servo a little lower than unfolding
const MISS_SMALL = { gain: 0.75, rate: 1.06 }, MISS_BIG = { gain: 1, rate: 0.94 };

/**
 * Gain (0..1), stereo pan (-PAN_MAX..PAN_MAX), low-pass cutoff (Hz) and playback rate factor
 * of a sound at (x, z) for a camera on (focusX, focusZ) showing viewWidth metres and looking along
 * `yaw` (radians, render/view_yaw.js); written into `out` and returned. Gain 0: too far off, do not play it.
 */
export function place(x, z, focusX, focusZ, viewWidth, out, yaw = 0) {
  const half = viewWidth / 2;
  const wx = x - focusX, wz = z - focusZ, sin = Math.sin(yaw), cos = Math.cos(yaw);
  const dx = wx * cos - wz * sin, dz = wx * sin + wz * cos; // to the right on screen, and towards the camera
  const ox = Math.max(0, Math.abs(dx) - half), oz = Math.max(0, Math.abs(dz) - VIEW_HALF_DEPTH * viewWidth);
  const d = Math.hypot(ox, oz) / viewWidth; // view widths outside the view
  const t = Math.min(1, Math.max(0, (viewWidth - ZOOM_NEAR) / (ZOOM_FAR - ZOOM_NEAR)));
  out.pan = PAN_MAX * Math.min(1, Math.max(-1, dx / half));
  out.gain = d > AUDIBLE_WIDTHS ? 0 : (1 - (1 - ZOOM_GAIN) * t) / (1 + FALLOFF * d);
  out.cutoff = Math.max(CUTOFF_MIN, (CUTOFF_NEAR + (CUTOFF_FAR - CUTOFF_NEAR) * t) / (1 + DISTANT_DULL * d));
  out.rate = 1 - DISTANT_PITCH * Math.min(1, d / 2);
  return out;
}

/**
 * The playing one-shot voices, at most `max`, in fixed slots. Times in seconds.
 * A `priority` sound (hq_blast, #355) is never refused for being quiet and never gives way.
 * start(name, gain, now, endsAt, handle, priority?): true when the sound may play (it then holds a
 * slot until endsAt or release(handle)); `evicted` is then the handle of the voice that gave
 * way for it (stop it), else null. false: refused (repeat guard, or quieter than all).
 */
export function createVoices(max) {
  const names = new Array(max).fill(null), gains = new Float64Array(max), starts = new Float64Array(max);
  const ends = new Float64Array(max), handles = new Array(max).fill(null);
  const kept = new Array(max).fill(false); // the slot holds a priority sound
  const lastStart = new Map(), lastGain = new Map(), lastHandle = new Map(); // name -> the latest start, for the repeat guard
  let cap = max; // slots open to new sounds: max less the voices held for the engines (reserve)
  const voices = {
    evicted: null,
    /** Holds `n` of the slots for the tank engines: new one-shots use max - n (at least 1); sounds already in a higher slot play out. */
    reserve(n) { cap = Math.max(1, max - Math.max(0, Math.floor(n))); },
    get capacity() { return cap; },
    start(name, gain, now, endsAt, handle, priority = false) {
      voices.evicted = null;
      const last = lastStart.get(name);
      let slot = -1;
      if (last !== undefined && now - last < REPEAT_MS / 1000) {
        if (gain <= lastGain.get(name)) return false;
        slot = handles.indexOf(lastHandle.get(name)); // the louder repeat takes the earlier one's place
      }
      if (slot >= 0 && handles[slot] !== null) {
        voices.evicted = handles[slot];
      } else for (let i = 0; i < cap; i++) {
        if (handles[i] === null || ends[i] <= now) { slot = i; break; }
        if (kept[i]) continue;
        if (slot < 0 || gains[i] < gains[slot] || (gains[i] === gains[slot] && starts[i] < starts[slot])) slot = i;
      }
      if (slot < 0) return false; // every slot holds a priority sound
      if (!voices.evicted && handles[slot] !== null && ends[slot] > now) {
        if (!priority && gain < gains[slot]) return false;
        voices.evicted = handles[slot];
      }
      names[slot] = name; gains[slot] = gain; starts[slot] = now; ends[slot] = endsAt; handles[slot] = handle; kept[slot] = priority;
      lastStart.set(name, now); lastGain.set(name, gain); lastHandle.set(name, handle);
      return true;
    },
    release(handle) {
      for (let i = 0; i < max; i++) if (handles[i] === handle) { handles[i] = null; names[i] = null; }
    },
    /** Voices playing at `now`. */
    count(now) {
      let n = 0;
      for (let i = 0; i < max; i++) if (handles[i] !== null && ends[i] > now) n++;
      return n;
    },
  };
  return voices;
}

/** Variant index (0..variants-1), playback rate and gain factor for `seed`, into `out`. */
export function vary(seed, variants, out) {
  out.index = Math.min(variants - 1, Math.floor(hash2(seed, 0, 0) * variants));
  out.rate = 1 + (2 * hash2(seed, 1, 0) - 1) * PITCH_SPREAD;
  out.gain = 1 + (2 * hash2(seed, 2, 0) - 1) * LEVEL_SPREAD;
  return out;
}

/**
 * The manifest {sounds: [{name, files, bus, gain?, loop?, late?, priority?}]}: Map name -> {name, files, bus,
 * gain (default 1), loop (default false), late, priority (both default false)}, and a list of problems for the entries skipped.
 * `files` are the sound's variants (paths under assets/audio/).
 */
export function parseManifest(json) {
  const sounds = new Map(), problems = [];
  const list = json?.sounds;
  if (!Array.isArray(list)) {
    if (json != null) problems.push('manifest: "sounds" is not a list');
    return { sounds, problems };
  }
  for (const s of list) {
    const name = s?.name;
    if (typeof name !== 'string' || !name) { problems.push('a sound without a name'); continue; }
    if (!Array.isArray(s.files) || !s.files.length || !s.files.every((f) => typeof f === 'string' && f)) { problems.push(`${name}: no files`); continue; }
    if (!BUSES.includes(s.bus)) { problems.push(`${name}: unknown bus "${s.bus}"`); continue; }
    const gain = Number.isFinite(s.gain) && s.gain >= 0 ? s.gain : 1;
    sounds.set(name, { name, files: [...s.files], bus: s.bus, gain, loop: s.loop === true, late: s.late === true, priority: s.priority === true });
  }
  return { sounds, problems };
}

/**
 * The sound of events[k] for a shooter kind lookup `kindOf(id)` ('light' / 'heavy'): its name
 * and a gain and playback rate factor (1 unless sized) and the variant to take (-1: the engine's choice), written into `out`. Returns false for
 * an event that makes no sound.
 */
export function eventSound(events, k, kindOf, out) {
  const e = events[k];
  out.gain = 1;
  out.rate = 1;
  out.variant = -1;
  const big = e.blast > 0 ? 1 + e.blast / 10 : 1; // a splash shell lands louder and deeper
  switch (e.type) {
    case 'shot': { if (e.x === undefined && e.id === undefined) return false; /* a hidden shooter's shot has no muzzle to place it (#167) */ const kind = kindOf(e.id); out.name = `shot_${shotOf(kind) ?? 'light'}`; out.rate = STRUCTURE_SHOTS[kind]?.rate ?? 1; if (hasTubes(kind)) { out.rate = TUBE_SHOT.rate; out.gain = TUBE_SHOT.gain; } else if (digs(kind)) { out.rate = DUG_SHOT.rate; out.gain = DUG_SHOT.gain; } else if (roofOf(kind)) { const s = e.roof ? ROOF_SHOT : BEAR_SHOT; if (e.roof) out.name = 'shot_light'; out.rate = s.rate; out.gain = s.gain; } return true; } // a turret's gun a little higher (story 05), a Fox's rocket higher and softer (#429)
    case 'hit': if (e.beam) return false; /* a Gecko's beam hums by itself (#349, soundscape.js) */ out.name = e.damage > 0 ? 'hit_armour' : 'hit_wreck'; out.gain = big; out.rate = 1 / big; return true;
    case 'droneShot': if (e.x === undefined) return false; out.name = 'shot_mg'; return true; // issue #263: a Hare's burst at a drone
    case 'droneDown': if (e.kind === 'bomber') { out.name = 'destroyed'; out.gain = 0.6; out.rate = 1.2; return true; } /* #375: it bursts into flames */ out.name = 'hit_wreck'; out.gain = 0.7; out.rate = 1.3; return true; // issue #263: a drone shot down, a small pop in the air
    case 'droneHit': case 'strikeHit': out.name = 'hit_armour'; out.gain = 0.5; out.rate = 1.2; return true; // issue #375: a Condor's drone hit and still flying
    case 'strikeDown': out.name = 'destroyed'; out.gain = 0.8; return true; // issue #437: a Vulture burns and falls
    case 'strikeBomb': out.name = 'bomb_blast'; out.gain = 0.7; out.rate = 1.16 + 0.05 * Math.sin(e.x + 2 * e.z); return true; // eight in a row, lighter than a Condor's, no two the same
    case 'bombBlast': out.name = 'bomb_blast'; return true; // issue #375: its explosion, the deepest and loudest of any unit
    case 'deploy': out.name = 'deploy_servo'; out.rate = e.on === false ? DEPLOY_FOLD_RATE : 1; return true; // story 01: the Scorpion's legs and pod
    case 'destroyed': { // a unit's 'exploded' (#294, its scorch mark) comes with it and makes no sound of its own
      if (e.kind === 'hq') return false;
      if (e.id >= STRUCTURE_ID) { out.name = 'destroyed_building'; return true; }
      const size = UNIT_BLAST[armourOf(e.kind)] ?? UNIT_BLAST.medium;
      out.name = 'destroyed';
      out.gain = size.gain;
      out.rate = size.rate;
      if (e.id >= 0) out.variant = e.id;
      return true;
    }
    case 'miss': {
      if (e.water) { out.name = 'miss_water'; return true; }
      out.name = 'miss_land';
      const CRATER_SMALL = RULES.light.crater, CRATER_BIG = RULES.heavy.crater; // read at use (?admin overrides)
      const s = Math.min(1, Math.max(0, (craterAfter(events, k, (CRATER_SMALL + CRATER_BIG) / 2) - CRATER_SMALL) / (CRATER_BIG - CRATER_SMALL)));
      out.gain = MISS_SMALL.gain + (MISS_BIG.gain - MISS_SMALL.gain) * s;
      out.rate = MISS_SMALL.rate + (MISS_BIG.rate - MISS_SMALL.rate) * s;
      out.gain *= big; out.rate /= big;
      return true;
    }
    default: return false;
  }
}
