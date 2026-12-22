// The Gecko's beam as sound (issue #349; wiki Spec-2026-12-22-gecko-design): a soft hum that rises in pitch and level with the beam's strength, a short click
// when it breaks and a hiss when the vehicle overheats. soundscape.js calls it with the engines; tests drive it with a fake `audio`.

export const HUMS_MAX = 3; // hums at once: the loudest beams
export const BEAM_SOUNDS = { hum: 'beam_hum', stop: 'beam_stop', hiss: 'beam_hiss' };
const RATE = [0.75, 1.6], LEVEL = [0.35, 1]; // of the hum, cold and hot
const TAU = 0.08; // s

/** @param {{audio, names?: typeof BEAM_SOUNDS}} opts */
export function createBeamSounds({ audio, names = BEAM_SOUNDS }) {
  const hums = new Map(); // unit id -> its loop
  const before = new Map(); // unit id -> {on, hot} at the last update
  const spot = { gain: 0, pan: 0, cutoff: 18000, rate: 1 };

  function silence() {
    for (const h of hums.values()) h.stop();
    hums.clear(); before.clear();
  }

  return {
    get count() { return hums.size; },
    /** `placeAt(x, z, out)`: mix.js place for the camera; `on` false (no match, or the result is in): silent. */
    update(units, placeAt, on) {
      if (!on) { if (before.size) silence(); return; }
      const loud = [], seen = new Set();
      for (const u of units) {
        if (u.heat === undefined || !(u.hp > 0)) continue; // no Gecko, or a dead one
        const was = before.get(u.id), now = { on: !!u.beam, hot: u.hot === true };
        seen.add(u.id);
        before.set(u.id, now);
        if (was && now.hot && !was.hot) audio.play(names.hiss, u);
        else if (was?.on && !now.on) audio.play(names.stop, u);
        if (!now.on) continue;
        placeAt(u.x, u.z, spot);
        const p = u.beam.power, level = spot.gain * (LEVEL[0] + (LEVEL[1] - LEVEL[0]) * p);
        if (level > 0) loud.push({ id: u.id, level, rate: spot.rate * (RATE[0] + (RATE[1] - RATE[0]) * p), pan: spot.pan, cutoff: spot.cutoff });
      }
      for (const id of before.keys()) if (!seen.has(id)) before.delete(id);
      loud.sort((a, b) => b.level - a.level);
      loud.length = Math.min(loud.length, HUMS_MAX);
      for (const [id, h] of hums) if (!loud.some((l) => l.id === id)) { h.stop(); hums.delete(id); }
      for (const l of loud) {
        let h = hums.get(l.id);
        if (!h) { h = audio.loop(names.hum, { spatial: true }); h.setGain(0); hums.set(l.id, h); }
        h.setGain(l.level, TAU); h.setRate(l.rate, TAU); h.setSpot(l.pan, l.cutoff, TAU);
      }
    },
    stop: silence,
  };
}
