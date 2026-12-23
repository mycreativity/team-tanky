// The Condor's sounds that go on (issue #375; wiki Spec-2026-12-22-condor-design): the motor of its rail (and of the Owl's mast, #390), the launch, a new drone locked on the rail, and its
// drone in the air: a heavy propeller that rises, with a howl over it, in the dive. soundscape.js calls it with the engines; tests drive it with a fake `audio`.
//
// It hears only what this side is shown: `inSight` {units, drones} of the page's play, the units and the drones that are drawn. A drone that is lost from
// sight falls silent, and a truck that was not in sight just before says nothing of its launch (render/bomber_fx.js createTruckWatch). The explosion and the
// hits are events (mix.js eventSound).

import { isBomber, isRadar } from '../sim/kinds.js';
import { createTruckWatch } from '../render/bomber_fx.js';

export const BOMBER_SOUNDS = Object.freeze({ prop: 'bomber_prop', howl: 'bomber_howl', rail: 'bomber_rail', launch: 'bomber_launch', loaded: 'bomber_loaded' });
export const RAILS_MAX = 2; // rail motors at once: the loudest. The drones all sound: at most four fly (two trucks a side), and each is a warning
const PROP = { rate: [0.92, 1.55], level: [0.7, 1] }; // level flight, the end of the dive
const HOWL = { rate: [0.6, 1.5], level: 1 };
const RAIL = { up: [0.92, 1.12], down: 0.8 }; // the motor labours up and runs easy down
const MAST = { rate: 1.45, level: 0.6 }; // the Owl's mast (#390) has the same motor, but lighter: higher and softer
const TAU = 0.09; // s

/** What a drone sounds like at `dive` (-1..1; below 0 it climbs), into `out` {prop, propRate, howl, howlRate}. */
export function droneSound(dive, out = {}) {
  const k = Math.min(1, Math.max(0, dive || 0)), climb = Math.min(1, Math.max(0, -(dive || 0)));
  out.prop = PROP.level[0] + (PROP.level[1] - PROP.level[0]) * Math.max(k, climb);
  out.propRate = PROP.rate[0] + (PROP.rate[1] - PROP.rate[0]) * k + 0.1 * climb; // full power on the rail and in the climb
  out.howl = HOWL.level * Math.sqrt(k);
  out.howlRate = HOWL.rate[0] + (HOWL.rate[1] - HOWL.rate[0]) * k;
  return out;
}

/** @param {{audio, names?: typeof BOMBER_SOUNDS}} opts */
export function createBomberSounds({ audio, names = BOMBER_SOUNDS }) {
  const loops = new Map(); // key ('prop 7', 'howl 7', 'rail 12') -> its loop
  const want = new Map(); // key -> {name, level, rate, pan, cutoff} of this update
  const watch = createTruckWatch(), spot = { gain: 0, pan: 0, cutoff: 18000, rate: 1 }, tone = {}, rails = [];
  const on = { launch: (u) => audio.play(names.launch, u), loaded: (u) => audio.play(names.loaded, u) };
  const ask = (key, name, level, rate) => { if (level > 0.004) want.set(key, { name, level: level * spot.gain, rate: rate * spot.rate, pan: spot.pan, cutoff: spot.cutoff }); };

  function silence() {
    for (const l of loops.values()) l.stop();
    loops.clear(); watch.reset();
  }

  return {
    get count() { return loops.size; },
    /** `placeAt(x, z, out)`: mix.js place for the camera; `active` false (no match, or it is at rest): silent. */
    update(inSight, placeAt, active) {
      if (!active || !inSight) { if (loops.size) silence(); else watch.reset(); return; }
      want.clear();
      watch.update(inSight.units, on);
      for (const d of inSight.drones) {
        if (d.kind !== 'bomber') continue;
        placeAt(d.x, d.z, spot);
        if (!(spot.gain > 0)) continue;
        droneSound(d.dive, tone);
        ask(`prop ${d.id}`, names.prop, tone.prop, tone.propRate);
        ask(`howl ${d.id}`, names.howl, tone.howl, tone.howlRate);
      }
      rails.length = 0;
      for (const u of inSight.units) if ((isBomber(u.kind) || isRadar(u.kind)) && u.hp > 0 && (u.deploy === 1 || u.deploy === 3)) { placeAt(u.x, u.z, spot); if (spot.gain > 0) rails.push({ u, gain: spot.gain }); }
      rails.sort((a, b) => b.gain - a.gain);
      for (const { u } of rails.slice(0, RAILS_MAX)) {
        placeAt(u.x, u.z, spot);
        const rate = u.deploy === 1 ? RAIL.up[0] + (RAIL.up[1] - RAIL.up[0]) * (u.unfold ?? 0) : RAIL.down;
        if (isRadar(u.kind)) ask(`rail ${u.id}`, names.rail, MAST.level, rate * MAST.rate); else ask(`rail ${u.id}`, names.rail, 1, rate);
      }
      for (const [key, l] of loops) if (!want.has(key)) { l.stop(); loops.delete(key); }
      for (const [key, w] of want) {
        let l = loops.get(key);
        if (!l) { l = audio.loop(w.name, { spatial: true }); l.setGain(0); loops.set(key, l); }
        l.setGain(w.level, TAU); l.setRate(w.rate, TAU); l.setSpot(w.pan, w.cutoff, TAU);
      }
    },
    stop: silence,
  };
}
