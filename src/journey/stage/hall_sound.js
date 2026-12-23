// The hangar's sounds (#272, J03d and J04h): the unit's own engine loops coming in through the door, the roller door's motor and slats, the lift's hiss and clunk, then
// a soft hall hum. The engine is the game's (audio/ambience.js engineLevels: idle and drive mixed by speed) through the loops of
// audio/engine.js, far and dull at the door (a low-pass) and near and clear on the turntable, panned from the door to the middle.
// The rest (the hall's echo, the brake's squeal and hiss, the suspension's thud, the lift's hydraulics) is made here with Web Audio
// from noise and tones, on the effects bus. Nothing plays before the first tap (the browser's rule): then the drive-in is silent.

import { engineLevels } from '../../audio/ambience.js';
import { KINDS } from '../../sim/kinds.js';

const FADE_S = 0.15; // a tap that ends the drive-in: the engine fades, no cut
const IDLE_S = 2; // idle after it stands, then the hum
const HUM = 0.035;

const halls = new WeakMap(); // ctx -> the hall's echo: a convolver with a made-up 1.6 s tail, mixed under the dry sound
function hallOf({ ctx, bus }) {
  if (!halls.has(ctx)) {
    const n = Math.ceil(ctx.sampleRate * 1.6), ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3.2) * (i < ctx.sampleRate * 0.012 ? 0 : 1); }
    const conv = ctx.createConvolver(); conv.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    const input = ctx.createGain();
    input.connect(bus('effects'));
    input.connect(conv).connect(wet).connect(bus('effects'));
    halls.set(ctx, input);
  }
  return halls.get(ctx);
}

export function createHallSound(audio) {
  const levels = {};
  let idle = null, driveLoop = null, kind = 'light', hum = null, arrivedAt = 0, timer = 0;
  const graph = () => audio?.graph?.() ?? null; // {ctx, bus(name)} once unlocked, else null
  const loops = (k) => {
    const engine = KINDS[k]?.engine;
    const name = engine === 'heavy' ? 'heavy' : 'light'; // the manifest has the light and the heavy loops
    return [`engine_idle_${name}`, `engine_drive_${name}`];
  };
  function stopEngine(fade = FADE_S) {
    for (const l of [idle, driveLoop]) if (l) { l.setGain(0, fade / 3); setTimeout(() => l.stop(), fade * 1000 + 50); }
    idle = driveLoop = null;
  }
  /** A short burst of filtered noise or a falling tone, through the hall's echo. */
  function burst({ type = 'noise', from = 900, to = 400, q = 1, seconds = 0.3, gain = 0.2, delay = 0, filter = 'bandpass' }) {
    const g = graph();
    if (!g) return;
    const { ctx } = g, t = ctx.currentTime + delay;
    let src;
    if (type === 'noise') {
      const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      src = ctx.createBufferSource(); src.buffer = b;
    } else {
      src = ctx.createOscillator(); src.type = type; src.frequency.setValueAtTime(from, t); src.frequency.exponentialRampToValueAtTime(to, t + seconds);
    }
    const f = ctx.createBiquadFilter(); f.type = filter; f.Q.value = q; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + seconds);
    const v = ctx.createGain(); v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(gain, t + Math.min(0.02, seconds / 4)); v.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    src.connect(f).connect(v).connect(hallOf(g));
    src.start(t); src.stop(t + seconds + 0.05);
  }
  function startHum() {
    if (hum || !graph()) return;
    const g = graph(), { ctx } = g;
    const b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } // brown noise
    const src = ctx.createBufferSource(); src.buffer = b; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    const v = ctx.createGain(); v.gain.setValueAtTime(0, ctx.currentTime); v.gain.linearRampToValueAtTime(HUM, ctx.currentTime + 2.5);
    src.connect(f).connect(v).connect(g.bus('ambience'));
    src.start();
    hum = { src, v, ctx };
  }
  function stopHum() {
    if (!hum) return;
    const { src, v, ctx } = hum;
    v.gain.cancelScheduledValues(ctx.currentTime); v.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    src.stop(ctx.currentTime + 0.6);
    hum = null;
  }
  return {
    drive(k) {
      kind = k;
      stopEngine(0.05);
      clearTimeout(timer);
      if (!audio) return;
      const [i, d] = loops(k);
      idle = audio.loop(i, { spatial: true });
      driveLoop = audio.loop(d, { spatial: true });
      idle.setGain(0); driveLoop.setGain(0);
    },
    /** Every frame of the drive-in: `state` from motion.js driveAt, `ms` since it started. */
    driving(state, ms) {
      if (!idle) return;
      engineLevels(state.speed, kind, 0, levels);
      const near = 1 - state.left / 26.6; // 0 at the door, 1 on the turntable
      const level = 0.25 + 0.75 * near * near;
      idle.setGain(levels.idle * level, 0.05); driveLoop.setGain(levels.drive * level, 0.05);
      idle.setRate(levels.rateIdle, 0.05); driveLoop.setRate(levels.rateDrive, 0.05);
      const pan = -0.45 * (1 - near), cutoff = 900 + 8000 * near * near;
      idle.setSpot(pan, cutoff, 0.05); driveLoop.setSpot(pan, cutoff, 0.05);
      if (ms > 1600 && ms < 1700 && !this.braked) { // the brake bites: a short squeal and a hiss
        this.braked = true;
        burst({ type: 'sawtooth', from: 1900, to: 1500, q: 12, seconds: 0.25, gain: KINDS[kind]?.engine === 'heavy' ? 0.05 : 0.02 });
        burst({ from: 5000, to: 2500, q: 0.7, seconds: 0.45, gain: 0.06, delay: 0.12, filter: 'highpass' });
      }
    },
    arrived() {
      this.braked = false;
      burst({ type: 'sine', from: 90, to: 45, seconds: 0.35, gain: 0.18, filter: 'lowpass' }); // the suspension settles
      arrivedAt = performance.now();
      if (idle) { idle.setGain(0.5, 0.2); driveLoop.setGain(0, 0.15); idle.setRate(1, 0.2); idle.setSpot(0, 9000, 0.2); }
      clearTimeout(timer);
      timer = setTimeout(() => { stopEngine(1.5); startHum(); }, IDLE_S * 1000);
    },
    skip() { this.braked = false; clearTimeout(timer); stopEngine(FADE_S); startHum(); },
    lift(phase) {
      if (phase === 'down') burst({ from: 3500, to: 1200, q: 0.8, seconds: 0.3, gain: 0.05 }); // hydraulic hiss
      else { burst({ from: 2800, to: 900, q: 0.8, seconds: 0.4, gain: 0.05 }); burst({ type: 'square', from: 140, to: 60, seconds: 0.12, gain: 0.08, filter: 'lowpass', delay: 0.02 }); } // hiss, clunk at the top
    },
    /** The roller door (#407): the motor's hum and the slats' rattle for the whole way, a thud at the end. */
    door(phase) {
      if (phase === 'end') { burst({ type: 'sine', from: 80, to: 42, seconds: 0.3, gain: 0.12, filter: 'lowpass' }); burst({ from: 1500, to: 600, q: 0.8, seconds: 0.14, gain: 0.05 }); return; }
      const s = phase === 'up' ? 1.5 : 1.9;
      burst({ type: 'sawtooth', from: phase === 'up' ? 62 : 58, to: phase === 'up' ? 74 : 50, q: 0.7, seconds: s, gain: 0.05, filter: 'lowpass' });
      for (let i = 0, n = Math.round(s * 13); i < n; i++) burst({ from: 2400 + 500 * (i % 3), to: 1100, q: 1.4, seconds: 0.05, gain: 0.018, delay: 0.05 + i / 13 });
    },
    quiet() { clearTimeout(timer); stopEngine(FADE_S); stopHum(); },
    unlock() { audio?.unlock?.(); },
    get arrivedAt() { return arrivedAt; },
  };
}
