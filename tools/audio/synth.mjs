// Offline synthesis for the interface sounds (task 05): tones and noise, summed, as float samples.
// Used by sounds.mjs for a layer with a `synth` spec; the layer's `af` (ffmpeg) filters it afterwards.
// Pure and deterministic (noise is seeded), so a rebuild gives the same file. Node tests:
// tests/audio_synth.test.js.
//
// spec: {len: seconds, parts: [part]}. A part:
//   kind    'tone' | 'noise'
//   at      start, seconds (default 0)
//   amp     linear level (default 1)
//   attack  seconds of linear rise (default 0.002)
//   decay   seconds until the level has fallen 60 dB (exponential, default 0.1)
//   tone:   freq Hz; freq2 (optional) the pitch after `glide` seconds (default decay), glided exponentially;
//           partials [[ratio, amp], ...] (default [[1, 1]]): overtones of a struck bar or a bell are
//           inharmonic (ratios like 2.76, 5.4), a wooden or radio-like note has few
//   noise:  seed (default 1); white noise (shape it with the layer's `af`, e.g. bandpass)

const LN1000 = Math.log(1000);

/** The samples (Float32Array, mono, `sr` Hz) of `spec`. */
export function synthesize(spec, sr) {
  if (!spec?.parts?.length) throw new Error('synth: no parts');
  const out = new Float32Array(Math.round(spec.len * sr));
  for (const p of spec.parts) {
    if (p.kind !== 'tone' && p.kind !== 'noise') throw new Error(`synth: unknown kind ${p.kind}`);
    const start = Math.round((p.at ?? 0) * sr);
    const amp = p.amp ?? 1, attack = Math.max(1, Math.round((p.attack ?? 0.002) * sr)), decay = p.decay ?? 0.1;
    const n = Math.min(out.length - start, Math.round(Math.min(spec.len - (p.at ?? 0), decay * 1.2) * sr));
    const rng = p.kind === 'noise' ? mulberry32(p.seed ?? 1) : null;
    const partials = p.partials ?? [[1, 1]];
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const env = amp * Math.min(1, (i + 1) / attack) * Math.exp(-LN1000 * t / decay);
      let v;
      if (rng) {
        v = rng() * 2 - 1;
      } else {
        const f = p.freq2 ? p.freq * (p.freq2 / p.freq) ** Math.min(1, t / (p.glide ?? decay)) : p.freq;
        phase += 2 * Math.PI * f / sr;
        v = 0;
        for (const [ratio, a] of partials) v += a * Math.sin(phase * ratio);
      }
      out[start + i] += v * env;
    }
  }
  return out;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
