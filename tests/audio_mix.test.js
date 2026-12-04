import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  place, createVoices, vary, parseManifest, VOICE_BUDGET, REPEAT_MS, AUDIBLE_WIDTHS, PAN_MAX, PITCH_SPREAD, LEVEL_SPREAD, BUSES,
} from '../src/audio/mix.js';

const out = () => ({ gain: 0, pan: 0, cutoff: 0 });

test('placement: a sound in view plays at full level, panned by its screen x', () => {
  // close up (50 m of view width): no zoom fall-off
  const p = place(100, 50, 100, 50, 50, out());
  assert.equal(p.gain, 1);
  assert.equal(p.pan, 0);
  const left = place(80, 50, 100, 50, 50, out());
  const right = place(120, 55, 100, 50, 50, out());
  assert.equal(left.gain, 1);
  assert.equal(right.gain, 1);
  assert.ok(left.pan < -0.5 && left.pan >= -PAN_MAX, `left pan ${left.pan}`);
  assert.ok(right.pan > 0.5 && right.pan <= PAN_MAX, `right pan ${right.pan}`);
  assert.ok(Math.abs(left.pan + right.pan) < 1e-9, 'mirror positions pan alike');
});

test('placement: off screen it falls off with distance, stays audible for several view widths, then is silent', () => {
  const w = 100;
  const gains = [1, 2, 3, 4].map((n) => place(100 + w / 2 + n * w, 50, 100, 50, w, out()).gain);
  for (let i = 1; i < gains.length; i++) assert.ok(gains[i] < gains[i - 1], 'quieter further out');
  assert.ok(gains[0] < 1);
  assert.ok(gains[3] > 0.05, `four view widths out still audible: ${gains[3]}`);
  // pan saturates off screen, to the side the sound is on
  assert.equal(place(100 + 3 * w, 50, 100, 50, w, out()).pan, PAN_MAX);
  assert.equal(place(100 - 3 * w, 50, 100, 50, w, out()).pan, -PAN_MAX);
  // far off behind or ahead (z) also falls off, with no pan
  const behind = place(100, 50 + 2 * w, 100, 50, w, out());
  assert.ok(behind.gain < 1 && behind.gain > 0);
  assert.equal(behind.pan, 0);
  assert.equal(place(100 + (AUDIBLE_WIDTHS + 1) * w, 50, 100, 50, w, out()).gain, 0);
  // the fall-off is in view widths: the same layout at another zoom has the same distance part
  assert.ok(place(100 + 50 * 4, 50, 100, 50, 50, out()).cutoff < place(100, 50, 100, 50, 50, out()).cutoff, 'distance dulls');
});

test('zoom: far out a single sound is quieter and duller than close up', () => {
  const near = place(100, 50, 100, 50, 40, out());
  const far = place(100, 50, 100, 50, 350, out());
  assert.ok(far.gain < near.gain, `${far.gain} < ${near.gain}`);
  assert.ok(far.cutoff < near.cutoff, `${far.cutoff} < ${near.cutoff}`);
  assert.equal(near.gain, 1);
  assert.ok(far.gain >= 0.4, 'still clearly audible zoomed out');
});

test('voice budget: 16 on phones, 24 elsewhere; full, the quietest gives way, then the oldest', () => {
  assert.equal(VOICE_BUDGET.phone, 16);
  assert.equal(VOICE_BUDGET.other, 24);
  const v = createVoices(3);
  assert.equal(v.start('a', 0.5, 0, 10, 'A'), true);
  assert.equal(v.evicted, null);
  v.start('b', 0.2, 1, 10, 'B');
  v.start('c', 0.5, 2, 10, 'C');
  assert.equal(v.count(3), 3);
  assert.equal(v.start('d', 0.6, 3, 10, 'D'), true);
  assert.equal(v.evicted, 'B', 'the quietest gave way');
  assert.equal(v.count(3), 3);
  assert.equal(v.start('e', 0.5, 4, 10, 'E'), true);
  assert.equal(v.evicted, 'A', 'equal level: the oldest gave way');
  // quieter than everything playing: refused, nothing gives way
  assert.equal(v.start('f', 0.1, 5, 10, 'F'), false);
  assert.equal(v.evicted, null);
  // ended voices free their slot without anyone giving way
  assert.equal(v.count(20), 0);
  assert.equal(v.start('g', 0.1, 20, 21, 'G'), true);
  assert.equal(v.evicted, null);
});

test('repeat guard: the same sound is not started twice within REPEAT_MS; other sounds are', () => {
  assert.ok(REPEAT_MS >= 20 && REPEAT_MS <= 80);
  const v = createVoices(8);
  assert.equal(v.start('shot', 1, 1, 2, 1), true);
  assert.equal(v.start('shot', 1, 1 + (REPEAT_MS - 1) / 1000, 2, 2), false);
  assert.equal(v.start('hit', 1, 1 + 0.001, 2, 3), true);
  assert.equal(v.start('shot', 1, 1 + (REPEAT_MS + 1) / 1000, 2, 4), true);
  assert.equal(v.count(1.5), 3);
});

test('repeat guard: a louder repeat within REPEAT_MS replaces the earlier voice; a quieter or equal one is refused', () => {
  const v = createVoices(8);
  assert.equal(v.start('shot', 0.1, 1, 2, 'far'), true); // a fight far off, first in the list
  assert.equal(v.start('shot', 0.9, 1.005, 2, 'near'), true); // the one on screen
  assert.equal(v.evicted, 'far');
  assert.equal(v.count(1.01), 1);
  assert.equal(v.start('shot', 0.9, 1.01, 2, 'again'), false, 'equal level: refused');
  assert.equal(v.start('shot', 0.2, 1.02, 2, 'quiet'), false);
  assert.equal(v.evicted, null);
  assert.equal(v.count(1.03), 1);
});

test('voices: release frees a slot by its handle (a voice stopped early)', () => {
  const v = createVoices(2);
  v.start('a', 1, 0, 10, 'A');
  v.start('b', 1, 1, 10, 'B');
  v.release('A');
  assert.equal(v.count(2), 1);
  assert.equal(v.start('c', 0.1, 2, 10, 'C'), true);
  assert.equal(v.evicted, null);
});

test('variation: deterministic per seed, every variant reachable, small pitch and level spread', () => {
  const a = vary(42, 3, {}), b = vary(42, 3, {});
  assert.deepEqual(a, b);
  const seen = new Set();
  for (let s = 0; s < 200; s++) {
    const r = vary(s, 3, {});
    seen.add(r.index);
    assert.ok(Number.isInteger(r.index) && r.index >= 0 && r.index < 3);
    assert.ok(Math.abs(r.rate - 1) <= PITCH_SPREAD + 1e-12);
    assert.ok(Math.abs(r.gain - 1) <= LEVEL_SPREAD + 1e-12);
  }
  assert.equal(seen.size, 3);
  assert.notDeepEqual(vary(1, 3, {}), vary(2, 3, {}));
  assert.equal(vary(7, 1, {}).index, 0);
});

test('manifest: valid entries kept with defaults, bad ones skipped with a reason', () => {
  const { sounds, problems } = parseManifest({
    sounds: [
      { name: 'shot', files: ['a.m4a', 'b.m4a'], bus: 'effects', gain: 0.7 },
      { name: 'wind', files: ['w.m4a'], bus: 'ambience', loop: true },
      { name: 'bad-bus', files: ['x.m4a'], bus: 'nope' },
      { name: 'no-files', files: [], bus: 'effects' },
      { files: ['y.m4a'], bus: 'effects' },
    ],
  });
  assert.deepEqual([...sounds.keys()], ['shot', 'wind']);
  assert.deepEqual(sounds.get('shot'), { name: 'shot', files: ['a.m4a', 'b.m4a'], bus: 'effects', gain: 0.7, loop: false });
  assert.deepEqual(sounds.get('wind'), { name: 'wind', files: ['w.m4a'], bus: 'ambience', gain: 1, loop: true });
  assert.equal(problems.length, 3);
  assert.deepEqual(BUSES, ['effects', 'ambience', 'interface', 'music']);
  assert.equal(parseManifest(null).sounds.size, 0);
  assert.equal(parseManifest({ sounds: 'x' }).problems.length, 1);
});
