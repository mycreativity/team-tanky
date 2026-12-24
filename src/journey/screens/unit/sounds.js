// The unit page's two sounds (#277), made with Web Audio on the interface bus as the hangar makes its own (stage/hall_sound.js): the
// manifest has no clang, and the journey does not load the battle's sound files.
//   clang   a unit put in the loadout, a camo bought: a short ring of steel, a few partials that do not fit together, with a knock at the start
//   dull    a grey button (J05t): a low, soft click
// Nothing plays before the first tap (the browser's rule) or without the engine (made-up states): then both do nothing.

export function createUnitSounds(audio) {
  const graph = () => { try { return audio?.graph?.() ?? null; } catch { return null; } };
  function tone(g, { freq, at, decay, level, type = 'sine' }) {
    const { ctx } = g, o = ctx.createOscillator(), v = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    v.gain.setValueAtTime(0.0001, at);
    v.gain.exponentialRampToValueAtTime(level, at + 0.004);
    v.gain.exponentialRampToValueAtTime(0.0001, at + decay);
    o.connect(v).connect(g.bus('interface'));
    o.start(at); o.stop(at + decay + 0.05);
  }
  function knock(g, at, level, cutoff) {
    const { ctx } = g, n = Math.ceil(ctx.sampleRate * 0.03), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 4);
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain();
    src.buffer = buf; f.type = 'lowpass'; f.frequency.value = cutoff; v.gain.value = level;
    src.connect(f).connect(v).connect(g.bus('interface'));
    src.start(at);
  }
  const safe = (fn) => () => { try { fn(); } catch (err) { console.warn('unit sound:', err); } }; // a sound never stops the page
  return {
    clang: safe(() => {
      const g = graph();
      if (!g) return;
      const at = g.ctx.currentTime + 0.01;
      knock(g, at, 0.5, 3200);
      for (const [freq, decay, level] of [[392, 0.9, 0.16], [1013, 0.6, 0.08], [1587, 0.45, 0.05], [2281, 0.3, 0.03]]) tone(g, { freq, at, decay, level });
    }),
    dull: safe(() => {
      const g = graph();
      if (!g) return;
      const at = g.ctx.currentTime + 0.005;
      knock(g, at, 0.35, 700);
      tone(g, { freq: 140, at, decay: 0.09, level: 0.12, type: 'triangle' });
    }),
  };
}
