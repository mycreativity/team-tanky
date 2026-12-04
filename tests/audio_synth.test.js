import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize } from '../tools/audio/synth.mjs';

const SR = 44100;
const peak = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

test('a tone: the length, a decaying envelope, deterministic', () => {
  const spec = { len: 0.3, parts: [{ kind: 'tone', freq: 440, decay: 0.1, attack: 0.002 }] };
  const a = synthesize(spec, SR), b = synthesize(spec, SR);
  assert.equal(a.length, Math.round(0.3 * SR));
  assert.deepEqual(a, b);
  const head = peak(a.slice(0, 2000)), tail = peak(a.slice(-2000));
  assert.ok(head > 0.5 && tail < head * 0.01, `head ${head}, tail ${tail}`);
});

test('partials add overtones; a glide moves the pitch; parts are placed with at', () => {
  const zero = (x) => { let n = 0; for (let i = 1; i < x.length; i++) if (x[i - 1] < 0 && x[i] >= 0) n++; return n; };
  const down = synthesize({ len: 0.4, parts: [{ kind: 'tone', freq: 400, freq2: 200, glide: 0.4, decay: 5 }] }, SR);
  const half = down.length / 2;
  assert.ok(zero(down.slice(0, half)) > zero(down.slice(half)) * 1.3, 'falling pitch');
  const late = synthesize({ len: 0.5, parts: [{ kind: 'tone', freq: 300, decay: 0.05, at: 0.25 }] }, SR);
  assert.equal(peak(late.slice(0, Math.round(0.24 * SR))), 0, 'silent before at');
  assert.ok(peak(late.slice(Math.round(0.25 * SR))) > 0.5);
  const rich = synthesize({ len: 0.1, parts: [{ kind: 'tone', freq: 200, decay: 1, partials: [[1, 1], [3, 0.5]] }] }, SR);
  const pure = synthesize({ len: 0.1, parts: [{ kind: 'tone', freq: 200, decay: 1 }] }, SR);
  assert.notDeepEqual(rich, pure);
});

test('noise is seeded: the same seed repeats, another differs; amp scales', () => {
  const p = (seed, amp = 1) => synthesize({ len: 0.05, parts: [{ kind: 'noise', seed, amp, decay: 0.02 }] }, SR);
  assert.deepEqual(p(1), p(1));
  assert.notDeepEqual(p(1), p(2));
  assert.ok(Math.abs(peak(p(1, 0.5)) - peak(p(1)) / 2) < 1e-6);
});

test('a spec without parts, or an unknown kind, is an error', () => {
  assert.throws(() => synthesize({ len: 0.1, parts: [] }, SR));
  assert.throws(() => synthesize({ len: 0.1, parts: [{ kind: 'bell' }] }, SR));
});
