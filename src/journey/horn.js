// The horn of J06 when an opponent is found (#279, the plan's decision 5: a horn and a fade, the painted doors stay). There is no horn in
// assets/audio, so it is made here with Web Audio on the interface bus, as the hangar makes its own sounds (stage/hall_sound.js): two
// low brass tones a third apart, a quick swell, a short hold and a fall. Silent before the first tap and with the sound at zero (the bus).

const TONES = [146.8, 185]; // D3 and F sharp 3
const LENGTH_S = 0.85;

/** `audio` (audio/engine.js). True when it sounded. */
export function playHorn(audio) {
  const graph = audio?.graph?.();
  if (!graph) return false;
  try {
    const { ctx, bus } = graph;
    const t = ctx.currentTime + 0.01;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(0.2, t + 0.05);
    out.gain.setValueAtTime(0.2, t + LENGTH_S - 0.3);
    out.gain.exponentialRampToValueAtTime(0.0005, t + LENGTH_S);
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.setValueAtTime(500, t);
    tone.frequency.linearRampToValueAtTime(1600, t + 0.08); // the swell opens up
    tone.frequency.linearRampToValueAtTime(900, t + LENGTH_S);
    tone.connect(out).connect(bus('interface'));
    for (const f of TONES) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.97, t);
      osc.frequency.linearRampToValueAtTime(f, t + 0.06);
      osc.frequency.linearRampToValueAtTime(f * 0.985, t + LENGTH_S); // it sags a little as the air runs out
      osc.connect(tone);
      osc.start(t);
      osc.stop(t + LENGTH_S + 0.05);
      osc.onended = () => osc.disconnect();
    }
    setTimeout(() => { tone.disconnect(); out.disconnect(); }, (LENGTH_S + 0.2) * 1000);
    return true;
  } catch (err) {
    console.warn('horn:', err);
    return false;
  }
}
