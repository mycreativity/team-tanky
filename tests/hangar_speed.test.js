// #445: the hangar's frames in the speed log: the session of a visit, what its record may hold, and the page's facts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOK_MS } from '../src/perf/battle_speed.js';
import { createFrameChain, createHangarSpeed, OPEN_MS } from '../src/perf/hangar_speed.js';
import { cleanHangarRecord, MAX_BYTES, MAX_TEXT } from '../src/perf/speed_record.js';
import { createCardProbe } from '../src/perf/card_probe.js';
import { createDeviceReader } from '../src/perf/page_facts.js';
import { UNIT_KINDS } from '../src/sim/kinds.js';
import { QUALITY_LAYERS } from '../src/render/quality.js';

const page = (probe = null) => {
  const sent = [];
  let rest = 0;
  const session = createHangarSpeed({
    send: (r) => sent.push(r), version: () => 'abc1234', probe,
    display: () => ({ preset: 'low', chosen: 'game', layers: { resolution: 'low' } }), device: (full = true) => { if (full) rest++; return { app: true, system: 'Android' }; },
  });
  let now = 1000;
  return {
    sent, session, get reads() { return rest; },
    /** `n` frames of `ms` that count (0: a frame after a rest). */
    run(n, ms, { stretch = 'rest', screen = 'hub', kind = 'light', parked = 3, work = 4 } = {}) {
      for (let i = 0; i < n; i++) { now += ms || 16; session.begin(); session.frame(now, ms, stretch, screen, kind, parked, work); }
    },
    wait(ms) { now += ms; },
    get now() { return now; },
    flush() { session.flush({ ratio: 1.5, drawW: 1266, drawH: 585, reduced: false }); },
  };
};

test('the stretches are apart, the first seconds are in none of the others, and the slowest seconds say what was on', () => {
  const p = page();
  p.session.opened(p.now, 4321.4);
  p.run(100, 25); // 2.5 s: open
  p.run(1, 300); // still open: within OPEN_MS
  p.wait(500);
  assert.ok(OPEN_MS === 3000);
  p.run(100, 20, { stretch: 'arrive', screen: 'hub', kind: 'heavy', parked: 2 });
  p.run(25, 40, { stretch: 'turn', screen: 'full', kind: 'lynx', parked: 0, work: 30 });
  p.run(125, 16, { stretch: 'rest', screen: 'look' });
  p.flush();
  assert.equal(p.sent.length, 1);
  const r = p.sent[0];
  assert.deepEqual([r.v, r.openMs, r.open.frames, r.arrive.frames, r.turn.frames, r.rest.frames], ['abc1234', 4321, 101, 100, 25, 125]);
  assert.equal(r.speed.frames, 250, 'all but open');
  assert.deepEqual([r.turn.fps, r.turn.work, r.rest.fps], [25, 30, 62.5]);
  const { t, ...slow } = r.slow[0];
  assert.deepEqual(slow, { fps: 25, stretch: 'turn', screen: 'full', kind: 'lynx', parked: 0, work: 30 });
  assert.ok(t >= 5 && t <= 7, `seconds into the visit: ${t}`);
  assert.deepEqual(r.display, { preset: 'low', chosen: 'game', layers: { resolution: 'low' }, ratio: 1.5, drawW: 1266, drawH: 585, reduced: false });
  assert.deepEqual(r.device, { app: true, system: 'Android' });
  assert.deepEqual(cleanHangarRecord(r), r, 'the server keeps every field the page sends');
});

test('a hangar at rest gives no record; nor does a visit with less than a second of frames; the next visit starts from nothing', () => {
  const p = page();
  p.run(500, 0); // every frame after a rest
  p.flush();
  p.run(40, 20); // 0.8 s
  p.flush();
  p.flush();
  assert.equal(p.sent.length, 0);
  p.run(60, 20);
  p.flush();
  p.flush();
  assert.equal(p.sent.length, 1);
  assert.equal(p.sent[0].speed.frames, 60);
  assert.ok(!('openMs' in p.sent[0]) && !('open' in p.sent[0]));
});

test('the time the hangar took to open goes once, and with the visit in which it opened', () => {
  const p = page();
  p.session.opened(p.now, 900);
  p.run(100, 20); // 2 s, all of it open
  p.flush();
  assert.deepEqual([p.sent[0].openMs, p.sent[0].open.frames, p.sent[0].speed], [900, 100, undefined]);
  assert.ok(cleanHangarRecord(p.sent[0]), 'a visit of the first seconds only is kept');
  p.wait(10000);
  p.run(100, 20);
  p.flush();
  assert.ok(!('openMs' in p.sent[1]) && !('open' in p.sent[1]));
});

test('the look at the graphics: once a second, never while it opens, and a wait found after a rest is not known', () => {
  const calls = [];
  let behind = 0;
  const probe = { wait: 3, look() { calls.push('look'); return true; }, before: () => behind };
  const p = page(probe);
  p.session.opened(p.now, 100);
  p.run(100, 20); // 2 s of open
  assert.equal(calls.length, 0);
  p.wait(2000);
  p.run(Math.ceil(LOOK_MS / 20), 20, { stretch: 'turn' });
  assert.equal(calls.length, 1);
  behind = 2;
  p.run(1, 20, { stretch: 'turn' }); // the chip has finished it; this frame's time has the look in it
  behind = 0;
  p.run(100, 20, { stretch: 'turn' });
  p.flush();
  const r = p.sent[0];
  assert.deepEqual([r.speed.card, r.speed.behind, r.turn.card, r.turn.behind], [3, 2, 3, 2]);
  assert.equal(r.speed.frames, 109, 'the frame with the look in its time is left out');
  assert.ok(calls.length <= 3);

  const q = page(probe);
  calls.length = 0;
  q.run(20, 20);
  behind = 7;
  q.run(1, 0); // after a rest
  behind = 0;
  q.run(100, 20);
  q.flush();
  assert.equal(q.sent[0].speed.behind, undefined);
});

test('the graphics chip is asked for its name only at a rest or when the record goes', () => {
  const p = page();
  p.run(100, 20);
  assert.equal(p.reads, 0);
  p.session.opened(p.now, 10);
  p.session.rest(p.now); // not while it opens
  assert.equal(p.reads, 0);
  p.session.rest(p.now + OPEN_MS);
  p.session.rest(p.now + OPEN_MS);
  assert.equal(p.reads, 1);
});

test('the server takes only the hangar record\'s fields; names of stretches, screens and units from a list; the largest fits', () => {
  const good = { speed: { fps: 40, frames: 100 } };
  for (const bad of [null, 'x', {}, { speed: { frames: 3 } }, { arrive: { fps: 3 } }, { ...good, filler: 'x'.repeat(MAX_BYTES) }]) assert.equal(cleanHangarRecord(bad), null, JSON.stringify(bad)?.slice(0, 80));
  assert.deepEqual(cleanHangarRecord({
    ...good, name: 'Marten', token: 'secret', player: 'p1', battle: 'b', boom: { fps: 1 }, openMs: -1,
    slow: [{ fps: 5, stretch: 'Marten', screen: 'Marten', kind: 'Marten', parked: 99, units: 3 }],
    display: { ratio: 2, ratioEnd: 2, hz: 60 }, device: { model: 'm', playerId: 'p1' },
  }), { speed: { frames: 100, fps: 40 }, slow: [{ fps: 5 }], display: { ratio: 2 }, device: { model: 'm' } });

  const big = 1234567.8, wide = 'x'.repeat(MAX_TEXT);
  const stretch = { frames: 9999999, secs: 86399.9, fps: 999.9, p50: 9999.5, p95: 9999.5, p99: 9999.5, work: 9999.9, card: 9999.9, behind: 98.9, lowFps: 999.9, under30: 9999999, stalls: 9999999, stallMax: 10000 };
  const full = {
    v: wide, openMs: 599999, open: stretch, arrive: stretch, turn: stretch, rest: stretch, speed: stretch,
    slow: Array.from({ length: 5 }, () => ({ t: 86399, fps: 999.9, stretch: 'arrive', screen: 'first', kind: UNIT_KINDS.reduce((a, b) => (b.length > a.length ? b : a)), parked: 5, work: 9999.9, card: 9999.9, behind: 98.9 })),
    display: { preset: wide, chosen: wide, layers: Object.fromEntries(QUALITY_LAYERS.map((l) => [l.name, 'medium'])), ratioStart: 9.99, ratio: 9.99, drawW: 20000, drawH: 20000, reduced: false },
    device: { app: false, system: wide, version: wide, browser: wide, model: wide, gpu: wide, cores: 1024, memory: 4096, screenW: 20000, screenH: 20000, winW: 20000, winH: 20000, dpr: 9.99, safe: [999.5, 999.5, 999.5, 999.5] },
  };
  assert.ok(big && JSON.stringify(full).length <= MAX_BYTES, `${JSON.stringify(full).length} bytes`);
  assert.deepEqual(cleanHangarRecord(full), full);
});

test('the device is read once; the graphics chip only when it is asked for', () => {
  let asked = 0;
  const gl = { RENDERER: 1, getExtension: () => null, getParameter: () => { asked++; return 'Adreno (TM) 640'; } };
  const read = createDeviceReader(gl, () => ({ app: true, platform: 'android', nav: { userAgent: '' }, screen: { width: 844, height: 390 } }));
  const first = read(false);
  assert.deepEqual([asked, first.gpu, first.system], [0, undefined, 'Android']);
  assert.equal(read(), first);
  assert.deepEqual([first.gpu, read().gpu, asked], ['Adreno (TM) 640', 'Adreno (TM) 640', 1]);
});

test('a visit that ends with a look still open does not end the looks of the page', () => {
  let fences = 0, deleted = 0;
  const gl = { isContextLost: () => false, fenceSync: () => ({ n: ++fences }), deleteSync: () => { deleted++; }, flush() {}, getSyncParameter: () => 1, SYNC_STATUS: 1, SIGNALED: 1, SYNC_GPU_COMMANDS_COMPLETE: 2 };
  const p = page(createCardProbe(gl));
  p.run(Math.ceil(LOOK_MS / 20), 20); // the look falls in the last frame before the rest
  assert.equal(fences, 1);
  p.flush();
  assert.equal(deleted, 1);
  p.run(100, 20);
  p.flush();
  assert.ok(fences > 1, `${fences} looks`);
  assert.equal(p.sent.at(-1).speed.behind, 1);
});

const move = (t, ...samples) => ({ timeStamp: t, ...(samples.length && { getCoalescedEvents: () => samples.map((timeStamp) => ({ timeStamp })) }) });

test('a frame time is known only when the frame before was drawn back to back: the loop asked for it, or a finger kept moving', () => {
  const c = createFrameChain();
  const frame = (now, goesOn = false) => { const ms = c.ms(now); c.drawn(now, goesOn); return ms; };
  assert.equal(frame(1000, true), 0, 'the first frame after a rest');
  assert.equal(frame(1016, true), 16);
  assert.equal(frame(1032), 16, 'the last one of a movement');
  assert.equal(frame(2000), 0, 'woken after a rest');

  // a finger: the first movement of a touch is no frame time, however soon after its start; then one a frame while it keeps moving
  c.touch();
  c.moved(move(3000));
  assert.equal(frame(3010), 0, 'the rest before the touch is not a frame of 1010 ms');
  c.moved(move(3008));
  assert.equal(frame(3026), 16);
  c.touch(); // lifted and down again at once
  c.moved(move(3100));
  assert.equal(frame(3110), 0);

  // a slow finger (samples 40 ms apart) sets the frame rate itself
  c.moved(move(3140));
  assert.equal(frame(3150), 0);
  c.moved(move(3180));
  assert.equal(frame(3190), 0);

  // a slow phone: one event a frame that stands for the samples in it
  c.moved(move(3200, 3192, 3200));
  frame(3240);
  c.moved(move(3250, 3208, 3225, 3250));
  assert.equal(frame(3300), 60);

  // held still, then on: the first movement after the pause does not count, though more come before the frame
  c.moved(move(4000));
  c.moved(move(4008));
  assert.equal(frame(4016), 0);
  c.moved(move(4016));
  assert.equal(frame(4032), 16);

  c.moved(move(4024));
  c.cut(); // put away, a battle, a failed frame
  assert.equal(frame(4048), 0);
});
