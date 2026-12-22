// The Web Audio layer (src/audio/engine.js) against a small fake AudioContext: the voice budget
// is checked before any node is made, level changes cancel what a ramp scheduled (with and
// without cancelAndHoldAtTime, which Safari lacks), and loops asked for before the tap or
// before their file is decoded start by themselves.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createAudio, END_HOLD_S, END_FADE_S } from '../src/audio/engine.js';
import { VOICE_BUDGET } from '../src/audio/mix.js';

/** An AudioParam with a timeline: value is what it holds at the context's currentTime. */
class FakeParam {
  constructor(ctx, v, hold) {
    this.ctx = ctx;
    this.base = v;
    this.events = [];
    if (!hold) this.cancelAndHoldAtTime = undefined; // Safari: no cancelAndHoldAtTime
  }
  // Firefox-like (ctx.lastSetValue): value answers the last value set, not the automated one
  get value() { return this.ctx.lastSetValue ? (this.lastSet ?? this.base) : this.at(this.ctx.currentTime); }
  set value(v) { this.base = v; this.lastSet = v; }
  /** The automated value now, whatever value answers (the tests read this). */
  get actual() { return this.at(this.ctx.currentTime); }
  add(e) {
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].t > e.t) i--;
    this.events.splice(i, 0, e);
  }
  setValueAtTime(v, t) { this.lastSet = v; this.add({ type: 'set', v, t }); }
  linearRampToValueAtTime(v, t) { this.add({ type: 'linear', v, t, from: this.ctx.currentTime }); } // with no event before it, it starts when called
  setTargetAtTime(v, t, tau) { this.add({ type: 'target', v, t, tau }); }
  cancelScheduledValues(t) { this.events = this.events.filter((e) => e.t < t); }
  /**
   * Overwritten with undefined on a param of a context without it. As in the spec (and Chrome):
   * it holds the value with a new event only when it cuts a ramp or follows a set-target; after
   * a finished ramp or a set it only cancels, so a later ramp starts from that old event's time.
   */
  cancelAndHoldAtTime(t) {
    const v = this.at(t);
    const before = this.events.filter((e) => e.t < t), cut = this.events.find((e) => e.t >= t);
    this.events = before;
    if (cut?.type === 'linear' || before.at(-1)?.type === 'target') this.add({ type: 'set', v, t });
  }
  /** The value at time T (Web Audio automation: set, linear ramp from the previous event, set-target). */
  at(T) {
    let f = () => this.base, prevT = null;
    for (const e of this.events) {
      if (prevT === null && e.type === 'linear') prevT = Math.min(e.from, e.t);
      if (e.t > T) {
        if (e.type !== 'linear') break;
        const v0 = f(prevT);
        return v0 + (e.v - v0) * (T - prevT) / (e.t - prevT);
      }
      if (e.type === 'target') {
        const v0 = f(e.t);
        f = (x) => e.v + (v0 - e.v) * Math.exp(-(x - e.t) / e.tau);
      } else {
        const v = e.v;
        f = () => v;
      }
      prevT = e.t;
    }
    return f(T);
  }
}

class FakeNode {
  constructor(ctx, kind) { this.ctx = ctx; this.kind = kind; this.outs = []; ctx.made[kind] = (ctx.made[kind] || 0) + 1; }
  connect(n) { this.outs.push(n); return n; }
  disconnect() { this.outs = []; }
}

let hold = true; // the next context has cancelAndHoldAtTime
let lastSetValue = false; // the next context's params answer value like Firefox
let last = null; // the last context made

class FakeContext {
  constructor() {
    last = this;
    this.made = {};
    this.time = 0;
    this.all = []; // every buffer source, for onended
    this.sampleRate = 48000;
    this.state = 'suspended';
    this.destination = new FakeNode(this, 'destination');
    this.hold = hold;
    this.lastSetValue = lastSetValue;
  }
  get currentTime() { return this.time; }
  /** Moving the clock ends the sources whose stop time or buffer end has passed: onended, once. */
  set currentTime(t) {
    this.time = t;
    for (const n of this.all) {
      if (!n.started || n.ended) continue;
      const end = Math.min(n.stopped ?? Infinity, n.loop || !n.buffer ? Infinity : n.started.when + n.buffer.duration / n.playbackRate.base);
      if (end <= t) { n.ended = true; n.endedCount = (n.endedCount ?? 0) + 1; n.onended?.(); }
    }
  }
  param(v) { return new FakeParam(this, v, this.hold); }
  resume() { this.state = 'running'; return Promise.resolve(); }
  addEventListener(type, fn) { (this.listeners ||= []).push(fn); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  createGain() { const n = new FakeNode(this, 'gain'); n.gain = this.param(1); return n; }
  createBufferSource() {
    const n = new FakeNode(this, 'source');
    n.playbackRate = this.param(1);
    n.buffer = null; n.loop = false; n.onended = null; n.started = null; n.stopped = null; n.ended = false;
    this.all.push(n);
    n.start = (when = 0, offset = 0) => { n.started = { when, offset }; };
    n.stop = (when = 0) => { if (n.ended) throw new Error('InvalidStateError'); n.stopped = Math.max(when, this.time); };
    return n;
  }
  createBiquadFilter() { const n = new FakeNode(this, 'filter'); n.frequency = this.param(350); n.type = 'lowpass'; return n; }
  createStereoPanner() { const n = new FakeNode(this, 'panner'); n.pan = this.param(0); return n; }
  createDynamicsCompressor() {
    const n = new FakeNode(this, 'compressor');
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = this.param(0);
    return n;
  }
  createBuffer(channels, length, rate) { return { duration: length / rate }; }
  decodeAudioData(b) { return b.bad ? Promise.reject(new Error('bad data')) : Promise.resolve({ duration: b.duration }); }
}

const MANIFEST = {
  sounds: [
    { name: 'boom', files: ['boom1.m4a', 'boom2.m4a'], bus: 'effects', gain: 1 },
    { name: 'click', files: ['click.m4a'], bus: 'interface', gain: 0.5 },
    { name: 'sea', files: ['sea.m4a'], bus: 'ambience', gain: 0.8, loop: true },
    { name: 'engine', files: ['engine.m4a'], bus: 'effects', gain: 0.5, loop: true },
    { name: 'broken', files: ['broken.m4a'], bus: 'effects', gain: 1 },
    { name: 'tick', files: ['tick.m4a'], bus: 'effects', gain: 1 },
    { name: 'phrase', files: ['phrase.m4a'], bus: 'interface', gain: 1 },
    { name: 'hq', files: ['hq.m4a'], bus: 'effects', gain: 1, priority: true },
    { name: 'three', files: ['t1.m4a', 't2.m4a', 't3.m4a'], bus: 'effects', gain: 1 },
  ],
};
const DURATION = { 'boom1.m4a': 10, 'boom2.m4a': 10, 'click.m4a': 0.2, 'sea.m4a': 4, 'engine.m4a': 2, 'tick.m4a': 0.05, 'phrase.m4a': 1.2, 'hq.m4a': 5, 't1.m4a': 1, 't2.m4a': 2, 't3.m4a': 3 };

/** fetch for the manifest and its files; each file's bytes are {duration} (or {bad} for broken.m4a). */
function fakeFetch(manifest = MANIFEST) {
  return async (url) => {
    const name = String(url).split('/').pop();
    if (name === 'manifest.json') return { ok: true, json: async () => manifest };
    return { ok: true, arrayBuffer: async () => (name === 'broken.m4a' ? { bad: true } : { duration: DURATION[name] ?? 1 }) };
  };
}
const settings = { getSetting: () => 1, onSettingChange: () => () => {} };
const flush = () => new Promise((r) => setTimeout(r, 0)); // fetch, decode and their .then chains

let warnings = [];
const warn = console.warn;
beforeEach(() => {
  hold = true;
  lastSetValue = false;
  last = null;
  warnings = [];
  console.warn = (m) => warnings.push(String(m));
  globalThis.AudioContext = FakeContext;
  globalThis.document = { hidden: false, addEventListener() {} };
});
process.on('exit', () => { console.warn = warn; });

async function ready(opts = {}) {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch(opts.manifest), ...opts });
  audio.unlock();
  await flush();
  audio.load();
  await flush();
  await flush();
  return audio;
}
const nodes = (ctx) => Object.entries(ctx.made).filter(([k]) => k !== 'destination' && k !== 'compressor').reduce((n, [, v]) => n + v, 0);

test('budget: a phone holds 16 one-shots; a refused sound makes no Web Audio node', async () => {
  const audio = await ready();
  const ctx = last;
  assert.equal(VOICE_BUDGET.phone, 16);
  for (let i = 0; i < 16; i++) {
    assert.equal(audio.play('boom', null, { gain: 1, rate: 1 }), true, `voice ${i}`);
    ctx.currentTime += 0.05; // past the repeat guard
  }
  assert.equal(audio.voices, 16);
  const before = nodes(ctx);
  assert.equal(audio.play('boom', null, { gain: 0.01, rate: 1 }), false, 'quieter than every voice: refused');
  assert.equal(nodes(ctx), before, 'no node for a refused sound');
});

test('budget: the repeat guard refuses before any node is made', async () => {
  const audio = await ready();
  const ctx = last;
  assert.equal(audio.play('boom'), true);
  const before = nodes(ctx);
  assert.equal(audio.play('boom', null, { gain: 0.5, rate: 1 }), false, 'a quieter repeat within the guard');
  assert.equal(nodes(ctx), before);
});

test('budget: a louder sound in a full budget evicts the quietest, which fades out and stops', async () => {
  const audio = await ready();
  const ctx = last;
  const sources = [];
  const make = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => { const s = make(); sources.push(s); return s; };
  for (let i = 0; i < 16; i++) {
    audio.play('boom', null, { gain: i === 3 ? 0.2 : 0.8, rate: 1 });
    ctx.currentTime += 0.05;
  }
  assert.equal(audio.play('boom', null, { gain: 1, rate: 1 }), true);
  assert.equal(audio.voices, 16);
  const quiet = sources[3];
  assert.ok(quiet.stopped !== null, 'the evicted voice is stopped');
  ctx.currentTime += 0.2;
  const out = quiet.outs[0]; // source -> gain
  assert.ok(out.gain.actual < 0.001, `evicted voice faded: ${out.gain.actual}`);
});

test('budget: an evicted voice ramps to 0 by its stop, ends once and is disconnected; the count stays right', async () => {
  const audio = await ready();
  const ctx = last;
  for (let i = 0; i < 16; i++) {
    audio.play('boom', null, { gain: i === 3 ? 0.2 : 0.8, rate: 1 });
    ctx.currentTime += 0.05;
  }
  const quiet = ctx.all.filter((n) => n.started)[4]; // the kick, then the voices in order
  const out = quiet.outs[0];
  assert.equal(audio.play('boom', null, { gain: 1, rate: 1 }), true);
  assert.equal(audio.voices, 16, 'one in, one out');
  const t = ctx.currentTime;
  assert.ok(Math.abs(quiet.stopped - (t + 0.03)) < 1e-9, 'stopped after the 30 ms ramp');
  ctx.currentTime = quiet.stopped - 1e-9;
  assert.ok(out.gain.actual < 1e-6, `a linear ramp reaches 0 at the stop: ${out.gain.actual}`);
  assert.equal(out.outs.length, 1, 'still connected while it fades');
  ctx.currentTime = t + 0.031;
  assert.equal(quiet.endedCount, 1);
  assert.equal(out.outs.length, 0, 'disconnected once ended');
  assert.equal(audio.voices, 16);
  ctx.currentTime += 20; // every boom (10 s) ends by itself
  assert.equal(audio.voices, 0);
  assert.ok(ctx.all.filter((n) => n.started).every((n) => (n.endedCount ?? 0) <= 1), 'each ends once');
  assert.equal(audio.play('boom'), true, 'the slots are free again');
});

test('budget: a voice that ends by itself during its eviction fade ends once and is released', async () => {
  const audio = await ready();
  const ctx = last;
  for (let i = 0; i < 15; i++) { audio.play('boom', null, { gain: 0.8, rate: 1 }); ctx.currentTime += 0.05; }
  assert.equal(audio.play('tick', null, { gain: 0.2, rate: 1 }), true); // 50 ms long, the quietest
  const tick = ctx.all.at(-1), out = tick.outs[0];
  ctx.currentTime += 0.04; // 10 ms before its end
  assert.equal(audio.play('boom', null, { gain: 1, rate: 1 }), true, 'evicts the tick');
  assert.ok(tick.stopped !== null);
  ctx.currentTime += 0.015; // the tick's own end, inside the 30 ms fade
  assert.equal(tick.endedCount, 1);
  assert.equal(out.outs.length, 0);
  ctx.currentTime += 0.1;
  assert.equal(tick.endedCount, 1, 'not again at the stop time');
  assert.equal(audio.voices, 16);
});

test('phrases: fadePhrases on a phrase that ends by itself mid-fade: one end, disconnected, no error', async () => {
  const audio = await ready();
  const ctx = last;
  assert.equal(audio.play('phrase'), true);
  const src = ctx.all.at(-1), out = src.outs[0];
  ctx.currentTime += 1.0; // 0.2 s left
  audio.fadePhrases(0.4);
  assert.ok(Math.abs(out.gain.actual - 1) < 1e-9, 'the fade starts where it is');
  ctx.currentTime += 0.1;
  assert.ok(out.gain.actual < 1 && out.gain.actual > 0.7, `fading: ${out.gain.actual}`);
  ctx.currentTime += 0.15; // past its own end (1.2 s)
  assert.equal(src.endedCount, 1);
  assert.equal(out.outs.length, 0);
  ctx.currentTime += 1;
  assert.equal(src.endedCount, 1);
  audio.fadePhrases(0.4); // nothing left to fade
});

test('budget: interface sounds are outside it and never refused for combat noise', async () => {
  const audio = await ready();
  const ctx = last;
  for (let i = 0; i < 16; i++) { audio.play('boom'); ctx.currentTime += 0.05; }
  assert.equal(audio.play('click'), true);
  assert.equal(audio.voices, 16);
});

for (const mode of ['chrome', 'safari', 'firefox']) {
  const withHold = mode === 'chrome';
  const label = { chrome: 'cancelAndHoldAtTime', safari: 'no cancelAndHoldAtTime (Safari)', firefox: 'no cancelAndHoldAtTime, value is the last set (Firefox)' }[mode];
  test(`ramps: a glide during a loop's fade-in reaches its target (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    const h = audio.loop('sea');
    assert.equal(h.playing, true);
    ctx.currentTime += 0.01; // inside the 30 ms fade-in
    h.setGain(0.25, 0.1);
    ctx.currentTime += 2;
    const out = findLoopGain(ctx, h);
    assert.ok(Math.abs(out.gain.actual - 0.8 * 0.25) < 1e-3, `gain ${out.gain.actual}, want 0.2`);
  });

  test(`ramps: a glide holds the level it is at, no jump (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    const h = audio.loop('sea');
    const out = findLoopGain(ctx, h);
    ctx.currentTime += 0.015; // half way up the fade-in
    const before = out.gain.actual;
    h.setGain(0, 1);
    assert.ok(Math.abs(out.gain.actual - before) < 1e-6, `${before} -> ${out.gain.actual}`);
    ctx.currentTime += 0.001;
    assert.ok(out.gain.actual <= before + 1e-6, 'heads down from where it was');
  });

  test(`ramps: a quick change after a glide wins over it (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    const h = audio.loop('sea');
    const out = findLoopGain(ctx, h);
    ctx.currentTime += 1;
    h.setGain(0.1, 2); // a slow glide down
    ctx.currentTime += 0.1;
    h.setGain(1); // then at once (30 ms ramp) back up
    ctx.currentTime += 1;
    assert.ok(Math.abs(out.gain.actual - 0.8) < 1e-6, `gain ${out.gain.actual}`);
  });

  test(`ramps: a glide every frame follows the latest target (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    const h = audio.loop('engine', { spatial: true });
    const out = findLoopGain(ctx, h);
    let g = 0, r = 1;
    for (let i = 0; i < 200; i++) {
      ctx.currentTime += 1 / 60;
      g = 0.5 + 0.5 * Math.sin(i / 10);
      r = 1 + 0.1 * Math.sin(i / 7);
      h.setGain(g, 0.1);
      h.setRate(r);
      h.setSpot(Math.sin(i / 5) * 0.5, 4000);
    }
    ctx.currentTime += 2;
    assert.ok(Math.abs(out.gain.actual - 0.5 * g) < 1e-3, `gain ${out.gain.actual}, want ${0.5 * g}`);
    assert.ok(Math.abs(loopSources(ctx).at(-1).playbackRate.actual - r) < 1e-3);
  });

  test(`ramps: a change long after the fade-in ramps from the level it holds, no step (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    const h = audio.loop('sea'), h2 = audio.loop('engine');
    const out = findLoopGain(ctx, h2);
    ctx.currentTime += 10; // the 30 ms fade-in long done
    h2.setGain(0.5);
    ctx.currentTime += 0.001;
    assert.ok(out.gain.actual > 0.45, `setGain without tau: ${out.gain.actual} 1 ms in, was 0.5`);
    ctx.currentTime += 1;
    assert.ok(Math.abs(out.gain.actual - 0.25) < 1e-6);
    const seaOut = ctx.sources.filter((s) => s.loop)[0].outs[0];
    h.stop();
    ctx.currentTime += 0.001;
    assert.ok(seaOut.gain.actual > 0.75, `stop: ${seaOut.gain.actual} 1 ms in, was 0.8`);
    ctx.currentTime += 0.1;
    assert.ok(seaOut.gain.actual < 1e-6);
  });

  test(`ramps: the effects bus fades out and back after a quick change (${label})`, async () => {
    hold = withHold; lastSetValue = mode === 'firefox';
    const audio = await ready();
    const ctx = last;
    audio.fadeEffects(false, 3);
    ctx.currentTime += 0.5;
    audio.fadeEffects(true, 0.3);
    ctx.currentTime += 2;
    const bus = busGain(ctx, 'effects');
    assert.ok(Math.abs(bus.gain.actual - 1) < 1e-3, `effects ${bus.gain.actual}`);
  });
}

// the loop's gain node: the source's last link (source [-> filter -> panner] -> gain)
function findLoopGain(ctx, h) {
  const node = loopSources(ctx).at(-1);
  let n = node;
  while (n && !n.gain) n = n.outs[0];
  assert.ok(n, 'loop gain');
  return n;
}
function loopSources(ctx) { return ctx.sources ?? []; }
function busGain(ctx, name) { return ctx.buses[name]; }

// Record the context's sources and the buses as they are made (unlock makes the buses in BUSES order).
const Base = FakeContext.prototype.createBufferSource;
FakeContext.prototype.createBufferSource = function () {
  const s = Base.call(this);
  (this.sources ??= []).push(s);
  return s;
};
const BaseGain = FakeContext.prototype.createGain;
FakeContext.prototype.createGain = function () {
  const g = BaseGain.call(this);
  (this.gains ??= []).push(g);
  if (this.gains.length >= 2 && this.gains.length <= 5) { // master, then effects, ambience, interface, music
    this.buses ??= {};
    this.buses[['effects', 'ambience', 'interface', 'music'][this.gains.length - 2]] = g;
  }
  return g;
};

test('pending loops: a loop asked for before the tap starts once the tap and the file are there', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  const h = audio.loop('sea', { offset: 0.5 });
  h.setGain(0.5);
  assert.equal(h.playing, false);
  audio.load();
  await flush(); await flush();
  assert.equal(h.playing, false, 'no context yet');
  audio.unlock();
  await flush(); await flush();
  assert.equal(h.playing, true);
  const ctx = last;
  const src = ctx.sources.find((s) => s.loop);
  assert.equal(src.started.offset, 0.5 * 4, 'starts at its share into the file');
  ctx.currentTime += 1;
  assert.ok(Math.abs(findLoopGain(ctx, h).gain.actual - 0.8 * 0.5) < 1e-6, 'the gain set while waiting');
});

test('pending loops: settings made while waiting are applied at the start (rate, spot)', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  audio.unlock();
  const h = audio.loop('engine', { spatial: true });
  h.setRate(1.3);
  h.setSpot(-0.4, 2000);
  assert.equal(h.playing, false, 'no file yet');
  audio.load();
  await flush(); await flush();
  assert.equal(h.playing, true);
  const ctx = last;
  const src = ctx.sources.find((s) => s.loop);
  assert.equal(src.playbackRate.actual, 1.3);
  const filter = src.outs[0], panner = filter.outs[0];
  assert.equal(filter.frequency.actual, 2000);
  assert.equal(panner.pan.actual, -0.4);
});

test('pending loops: stop() while waiting cancels it; nothing starts later', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  const h = audio.loop('sea');
  h.stop();
  audio.unlock();
  audio.load();
  await flush(); await flush();
  assert.equal(h.playing, false);
  assert.equal((last.sources ?? []).filter((s) => s.loop).length, 0, 'no loop source made');
});

test('pending loops: a loop that cannot start is reported as such, not as a decode failure, and others still start', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  audio.unlock();
  const ctx = last;
  const bad = audio.loop('sea'), good = audio.loop('engine');
  const make = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const s = make(), start = s.start;
    s.start = (...a) => { if (s.buffer?.duration === 4) throw new Error('no start'); start(...a); }; // sea.m4a
    return s;
  };
  audio.load();
  await flush(); await flush();
  assert.equal(good.playing, true, 'the other loop starts');
  assert.equal(bad.playing, false);
  assert.ok(!warnings.some((w) => /sea could not be decoded/.test(w)), warnings.join('\n'));
  assert.ok(warnings.some((w) => /sea/.test(w) && /could not start/.test(w)), warnings.join('\n'));
});

test('loops: a loop that cannot start right away (context and file there) does not throw to the caller', async () => {
  const audio = await ready();
  const ctx = last;
  const make = ctx.createBufferSource.bind(ctx);
  ctx.createBufferSource = () => {
    const s = make(), start = s.start;
    s.start = (...a) => { if (s.buffer?.duration === 4) throw new Error('no start'); start(...a); }; // sea.m4a
    return s;
  };
  let h;
  assert.doesNotThrow(() => { h = audio.loop('sea'); });
  assert.equal(h.playing, false);
  assert.ok(warnings.some((w) => /loop sea could not start/.test(w)), warnings.join('\n'));
  const sea = ctx.all.find((n) => n.buffer?.duration === 4);
  assert.equal(sea.outs[0].outs.length, 0, 'its gain is not left on the bus');
  h.setGain(0.5, 0.1); h.setRate(1.2); h.stop(); // a dead handle is safe to use
  ctx.currentTime += 1;
  const other = audio.loop('engine');
  assert.equal(other.playing, true, 'later loops are not affected');
});

test('loading: a file that does not decode is reported and skipped; a loop for it keeps waiting silently', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  const h = audio.loop('broken');
  audio.unlock();
  audio.load();
  await flush(); await flush();
  assert.equal(h.playing, false);
  h.setGain(0.5);
  h.stop();
  assert.equal(audio.has('broken'), false);
  assert.ok(warnings.some((w) => /broken could not be decoded/.test(w)), warnings.join('\n'));
  assert.equal(audio.play('broken'), false);
  assert.equal(audio.has('boom'), true);
});

test('loading: a manifest URL that does not parse is a warning, never a thrown error', async () => {
  const unhandled = [];
  const onRej = (e) => unhandled.push(e);
  process.on('unhandledRejection', onRej);
  const audio = createAudio({ settings, manifestUrl: 'http://[bad', fetch: fakeFetch() });
  audio.load();
  await flush(); await flush();
  process.off('unhandledRejection', onRej);
  assert.equal(unhandled.length, 0);
  assert.ok(warnings.some((w) => /no manifest/.test(w)), warnings.join('\n'));
  assert.equal(audio.status().manifest, false, 'the debug panel shows no manifest, not a healthy 0/0');
});

test('loading: a sound file URL that does not parse skips that sound only', async () => {
  const manifest = { sounds: [...MANIFEST.sounds, { name: 'odd', files: ['http://[x'], bus: 'effects' }] };
  const audio = await ready({ manifest });
  assert.equal(audio.has('odd'), false);
  assert.equal(audio.has('boom'), true);
  assert.ok(warnings.some((w) => /odd not loaded/.test(w)), warnings.join('\n'));
});

test('loading: the status of a response is ignored (status 0, 404, opaque); decodable bytes load, an empty body does not', async () => {
  const base = fakeFetch();
  const fetch = async (url) => {
    const name = String(url).split('/').pop();
    const res = await base(url);
    if (name === 'manifest.json') return { ...res, ok: false, status: 0 }; // the manifest parses whatever the status
    if (name === 'click.m4a') return { ...res, ok: false, status: 0, type: 'opaque' };
    if (name === 'sea.m4a') return { ok: false, status: 0, type: 'basic', arrayBuffer: async () => ({ byteLength: 0 }) };
    return { ...res, ok: false, status: 404, type: 'basic' };
  };
  const audio = await ready({ fetch });
  assert.equal(audio.has('boom'), true);
  assert.equal(audio.has('click'), true);
  assert.equal(audio.has('sea'), false);
  assert.ok(warnings.some((w) => /sea not loaded: sea.m4a: empty body \(HTTP 0\)/.test(w)), warnings.join('\n'));
});

test('status: not started before the tap; then the context state and the decoded, total and failed counts', async () => {
  const audio = createAudio({ phone: true, settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  assert.deepEqual({ ...audio.status() }, { state: 'not started', decoded: 0, total: 0, failed: 0, manifest: true, interrupted: 0, dropped: 0 });
  audio.unlock();
  audio.load();
  await flush(); await flush();
  const st = audio.status();
  assert.equal(st.state, last.state);
  assert.equal(st.total, MANIFEST.sounds.length);
  assert.equal(st.failed, 1, 'broken.m4a does not decode');
  assert.equal(st.decoded, st.total - 1);
  assert.equal(st.manifest, true);
  assert.equal(audio.status(), st, 'one object: no allocation per frame');
});

test('play: nothing before the tap, nothing while hidden; no context and no error before a tap', async () => {
  const audio = createAudio({ settings, manifestUrl: 'http://test/assets/audio/manifest.json', fetch: fakeFetch() });
  audio.load();
  await flush(); await flush();
  assert.equal(last, null, 'no AudioContext before the tap');
  assert.equal(audio.play('boom'), false);
  audio.unlock();
  await flush(); await flush();
  assert.equal(audio.play('boom'), true);
  last.currentTime += 0.1;
  globalThis.document.hidden = true;
  assert.equal(audio.play('boom'), false);
});

test('an interruption while visible is counted and resumed at once; hidden is not resumed', async () => {
  const audio = await ready();
  const ctx = last;
  let resumed = 0;
  ctx.resume = () => { resumed++; return Promise.resolve(); };
  ctx.state = 'interrupted';
  for (const fn of ctx.listeners) fn();
  assert.equal(resumed, 1);
  assert.equal(audio.status().interrupted, 1);
  globalThis.document.hidden = true;
  ctx.state = 'suspended';
  for (const fn of ctx.listeners) fn();
  assert.equal(resumed, 1, 'hidden: stays suspended');
  assert.equal(audio.status().interrupted, 1);
});

test('an interface sound plays with the budget full of effects; dropped effects are counted', async () => {
  const audio = await ready();
  for (let i = 0; i < 16; i++) { assert.equal(audio.play('boom', null, { gain: 1, rate: 1 }), true); last.currentTime += 0.05; }
  assert.equal(audio.status().dropped, 0);
  assert.equal(audio.play('boom', null, { gain: 0.1, rate: 1 }), false, 'quieter than all: refused');
  assert.equal(audio.status().dropped, 1);
  assert.equal(audio.play('click'), true, 'an interface cue never waits for a free slot');
  assert.equal(audio.play('phrase'), true);
  assert.equal(audio.status().dropped, 1);
});

// #355: the seconds after the result
/** The effects bus's gain node: source -> gain -> bus. */
function effectsBus(audio, ctx) { audio.play('tick'); return ctx.all.at(-1).outs[0].outs[0]; }
async function ended() {
  const real = performance.now.bind(performance);
  let skew = 0;
  performance.now = () => real() + skew;
  const audio = await ready();
  const ctx = last;
  const bus = effectsBus(audio, ctx);
  ctx.currentTime += 1;
  audio.onEvents([{ type: 'ended', winner: 0 }]);
  return { audio, ctx, bus, pass(s) { skew += s * 1000; ctx.currentTime += s; }, done() { performance.now = real; } };
}

test('end (#355): the effects bus stays open while the HQ goes up and only then fades; aftermath shots and taps do not stop that', async (t) => {
  assert.equal(END_HOLD_S, 6);
  assert.equal(END_FADE_S, 3);
  const r = await ended();
  t.after(r.done);
  r.pass(5.9);
  assert.ok(Math.abs(r.bus.gain.actual - 1) < 1e-9, `still open: ${r.bus.gain.actual}`);
  r.audio.unlock(); // a tap on the map
  r.pass(1.1);
  r.audio.onEvents([{ type: 'shot', id: 1 }]); // the battle plays on
  r.pass(END_HOLD_S + END_FADE_S - 7);
  assert.ok(r.bus.gain.actual < 0.1, `faded: ${r.bus.gain.actual}`);
});

test('end (#355): a new match that starts earlier opens the bus again, by [Rematch] during the hold or the fade, or a tap later', async (t) => {
  for (const [at, how] of [[2, 'rematch'], [7, 'rematch'], [12, 'tap'], [12, 'shot']]) {
    const r = await ended();
    t.after(r.done);
    r.pass(at);
    if (how === 'rematch') { r.audio.unlock(); r.audio.fadePhrases(0.4); }
    else if (how === 'tap') r.audio.unlock();
    else r.audio.onEvents([{ type: 'shot', id: 1 }]);
    r.pass(10);
    assert.ok(r.bus.gain.actual > 0.99 && r.bus.gain.actual < 1.001, `${how} at ${at} s: ${r.bus.gain.actual}`);
    r.done();
  }
});

test('hq_blast (#355): played however full the budget is, and nothing pushes it out', async () => {
  const audio = await ready();
  const ctx = last;
  for (let i = 0; i < 16; i++) { audio.play('boom'); ctx.currentTime += 0.05; }
  assert.equal(audio.play('hq', null, { gain: 0.05, rate: 1 }), true);
  const hq = ctx.all.at(-1);
  for (let i = 0; i < 30; i++) { ctx.currentTime += 0.05; audio.play('boom', null, { gain: 2, rate: 1 }); }
  assert.equal(hq.stopped, null);
});

test('variants (#355): a given variant is taken, modulo the number of files', async () => {
  const audio = await ready();
  const ctx = last;
  for (const [variant, want] of [[0, 1], [1, 2], [5, 3], [1234567, 2]]) {
    assert.equal(audio.play('three', null, { gain: 1, rate: 1, variant }), true);
    assert.equal(ctx.all.at(-1).buffer.duration, want, `variant ${variant}`);
    ctx.currentTime += 0.1;
  }
});

test('play (#355): a number as scale is the level alone', async () => {
  const audio = await ready();
  const ctx = last;
  assert.equal(audio.play('hq', { x: 0, z: 0 }, 0.6), true);
  const out = ctx.all.at(-1).outs[0].outs[0].outs[0]; // source -> filter -> panner -> gain
  assert.ok(Number.isFinite(out.gain.value) && out.gain.value > 0.5 && out.gain.value < 0.7, `gain ${out.gain.value}`);
});
