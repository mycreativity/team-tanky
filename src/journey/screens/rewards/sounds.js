// The one heavy drum hit of a new rank (J10c, #281), made with Web Audio on the interface bus as the unit page makes its sounds
// (screens/unit/sounds.js): the journey loads no sound files. A low skin that drops in pitch, with a soft knock of the stick.
// Nothing plays before the first tap (the browser's rule) or without the engine (made-up states).

export function createRewardSounds(audio) {
  const graph = () => { try { return audio?.graph?.() ?? null; } catch { return null; } };
  return {
    /** One click of steel: a stop of the rank road is passed (J10e, #453). */
    click() {
      try {
        const g = graph();
        if (!g) return;
        const { ctx } = g, at = ctx.currentTime + 0.005, out = g.bus('interface');
        for (const [f, loud, long] of [[2350, 0.16, 0.07], [3710, 0.09, 0.05], [940, 0.12, 0.04]]) {
          const o = ctx.createOscillator(), v = ctx.createGain();
          o.type = 'triangle'; o.frequency.value = f;
          v.gain.setValueAtTime(0.0001, at); v.gain.exponentialRampToValueAtTime(loud, at + 0.002); v.gain.exponentialRampToValueAtTime(0.0001, at + long);
          o.connect(v).connect(out); o.start(at); o.stop(at + long + 0.02);
        }
      } catch (err) { console.warn('stop sound:', err); }
    },
    drum() {
      try {
        const g = graph();
        if (!g) return;
        const { ctx } = g, at = ctx.currentTime + 0.01, out = g.bus('interface');
        const o = ctx.createOscillator(), v = ctx.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(92, at);
        o.frequency.exponentialRampToValueAtTime(48, at + 0.5);
        v.gain.setValueAtTime(0.0001, at);
        v.gain.exponentialRampToValueAtTime(0.5, at + 0.006);
        v.gain.exponentialRampToValueAtTime(0.0001, at + 1.1);
        o.connect(v).connect(out);
        o.start(at); o.stop(at + 1.2);
        const n = Math.ceil(ctx.sampleRate * 0.05), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
        for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
        const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), k = ctx.createGain();
        src.buffer = buf; f.type = 'lowpass'; f.frequency.value = 900; k.gain.value = 0.3;
        src.connect(f).connect(k).connect(out);
        src.start(at);
      } catch (err) { console.warn('rank sound:', err); } // a sound never stops the page
    },
  };
}
