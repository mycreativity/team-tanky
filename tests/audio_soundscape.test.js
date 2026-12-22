import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSoundscape } from '../src/audio/soundscape.js';

// a fake audio engine that records every loop and its settings
function fakeAudio() {
  const loops = [];
  return {
    loops, reserved: 0,
    loop(name, opts) {
      const l = { name, opts, gain: 1, rate: 1, pan: 0, cutoff: 0, stopped: false, calls: 0 };
      l.setGain = (v) => { l.gain = v; l.calls++; };
      l.setRate = (r) => { l.rate = r; };
      l.setSpot = (p, c) => { l.pan = p; l.cutoff = c; };
      l.stop = () => { l.stopped = true; };
      loops.push(l);
      return l;
    },
    reserveVoices(n) { this.reserved = n; },
  };
}
const live = (a, name) => a.loops.filter((l) => l.name === name && !l.stopped);
const heightAt = (x) => (x < 0 ? -4 : 6); // shore at x = 0
const unit = (id, x, speed, kind = 'light') => ({ id, kind, x, z: 0, speed, mud: 0, hp: 100 });

test('soundscape: starts three silent beds; the sea follows the camera from the beach inland', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt });
  assert.deepEqual(a.loops.map((l) => l.name), ['sea', 'wind', 'bed']);
  assert.ok(a.loops.every((l) => l.gain === 0));
  s.frame(0, { x: -3, z: 0, width: 80 }, [], false);
  const sea = a.loops[0], bed = a.loops[2];
  assert.ok(sea.gain > 0.5 && bed.gain < 0.5, `beach: sea ${sea.gain}, bed ${bed.gain}`);
  s.frame(100, { x: 300, z: 0, width: 80 }, [], false);
  assert.ok(sea.gain < 0.01 && bed.gain > 0.5, `inland: sea ${sea.gain}, bed ${bed.gain}`);
});

test('soundscape: a level with no sea (sea: false, a level with a field) has no surf even over water below the sea level', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt, sea: false });
  s.frame(0, { x: -3, z: 0, width: 80 }, [], false);
  assert.equal(a.loops[0].gain, 0, 'no sea');
  assert.ok(a.loops[2].gain > 0.5, 'the land bed instead');
});

test('soundscape: the ambience is computed only when the camera moves', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt });
  s.frame(0, { x: 10, z: 0, width: 80 }, [], false);
  const calls = a.loops[0].calls;
  for (let t = 100; t < 1000; t += 100) s.frame(t, { x: 10, z: 0, width: 80 }, [], false);
  assert.equal(a.loops[0].calls, calls);
  s.frame(1000, { x: 12, z: 0, width: 80 }, [], false);
  assert.equal(a.loops[0].calls, calls + 1);
});

test('soundscape: engines for the nearest four tanks only, two loops each, voices reserved', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt });
  const units = [];
  for (let i = 1; i <= 9; i++) units.push(unit(i, 2 + i * 3, 5, i % 2 ? 'light' : 'heavy'));
  for (let t = 0; t < 2000; t += 50) s.frame(t, { x: 0, z: 0, width: 80 }, units, true);
  const engines = a.loops.filter((l) => l.name.startsWith('engine') && !l.stopped);
  assert.equal(engines.length, 8);
  assert.equal(a.reserved, 4);
  assert.ok(engines.every((l) => l.opts.spatial && l.gain > 0));
  assert.deepEqual(engines.map((l) => l.name).sort(), [
    'engine_drive_heavy', 'engine_drive_heavy', 'engine_drive_light', 'engine_drive_light',
    'engine_idle_heavy', 'engine_idle_heavy', 'engine_idle_light', 'engine_idle_light']);
});

test('soundscape: a standing tank sounds idle, a driving one drives; a stopped match silences and frees them', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt });
  const units = [unit(1, 5, 0), unit(2, -5, 8)];
  for (let t = 0; t < 3000; t += 50) s.frame(t, { x: 0, z: 0, width: 80 }, units, true);
  const idle = a.loops.filter((l) => l.name === 'engine_idle_light');
  const drive = a.loops.filter((l) => l.name === 'engine_drive_light');
  assert.equal(idle.length, 2);
  const [standing, moving] = [idle.find((l) => l.gain > 0.5), idle.find((l) => l.gain < 0.05)];
  assert.ok(standing && moving);
  assert.ok(drive.find((l) => l.gain > 0.5) && drive.find((l) => l.gain < 0.05));
  for (let t = 3000; t < 8000; t += 50) s.frame(t, { x: 0, z: 0, width: 80 }, units, false);
  assert.ok(a.loops.filter((l) => l.name.startsWith('engine') && !l.stopped).length === 0, 'all engine loops stopped');
  assert.equal(a.reserved, 0);
});

test('soundscape: updates no more often than ENGINE_MS, and stop() stops everything', () => {
  const a = fakeAudio();
  const s = createSoundscape({ audio: a, heightAt });
  const units = [unit(1, 5, 5)];
  s.frame(0, { x: 0, z: 0, width: 80 }, units, true);
  const calls = a.loops.find((l) => l.name === 'engine_idle_light').calls;
  s.frame(10, { x: 0, z: 0, width: 80 }, units, true);
  s.frame(30, { x: 0, z: 0, width: 80 }, units, true);
  assert.equal(a.loops.find((l) => l.name === 'engine_idle_light').calls, calls);
  s.frame(60, { x: 0, z: 0, width: 80 }, units, true);
  assert.ok(a.loops.find((l) => l.name === 'engine_idle_light').calls > calls);
  s.stop();
  assert.ok(a.loops.every((l) => l.stopped));
});

test('the Gecko beam (#349): a hum that rises with its strength, a click when it breaks, a hiss when it overheats, silent after the match', async () => {
  const { createBeamSounds, HUMS_MAX } = await import('../src/audio/beam_sound.js');
  const loops = [], played = [];
  const audio = { play: (name) => played.push(name), loop: () => { const l = { setGain(v) { l.gain = v; }, setRate(r) { l.rate = r; }, setSpot() {}, stop() { l.stopped = true; } }; loops.push(l); return l; } };
  const b = createBeamSounds({ audio }), at = (x, z, out) => Object.assign(out, { gain: 1, pan: 0, cutoff: 18000, rate: 1 });
  const u = { id: 1, hp: 60, x: 0, z: 0, heat: 0, hot: false, beam: { target: 2, power: 0 } };
  b.update([u], at, true); const low = { ...loops[0] };
  u.beam.power = 1; b.update([u], at, true);
  assert.equal(loops.length, 1); assert.ok(loops[0].rate > low.rate && loops[0].gain > low.gain);
  u.beam = null; b.update([u], at, true); assert.deepEqual(played, ['beam_stop']); assert.ok(loops[0].stopped);
  u.beam = { target: 2, power: 1 }; b.update([u], at, true); u.beam = null; u.hot = true; b.update([u], at, true);
  assert.deepEqual(played, ['beam_stop', 'beam_hiss']);
  b.update(Array.from({ length: 6 }, (_, i) => ({ ...u, id: 10 + i, hot: false, beam: { target: 2, power: 1 } })), at, true); assert.equal(b.count, HUMS_MAX);
  b.update([], at, false); assert.equal(b.count, 0); assert.equal(played.length, 2);
});
