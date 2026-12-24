// #384: the numbers of a battle's speed, the session that follows the battles of a page, and what is read of the device.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LOOK_MS, START_MS, createBattleSpeed, createSpeedSession } from '../src/perf/battle_speed.js';
import { GIVE_UP, createCardProbe } from '../src/perf/card_probe.js';
import { gpuOf, readDevice, refineDevice } from '../src/perf/device.js';
import { cleanRecord, MAX_BYTES } from '../src/perf/speed_record.js';

const feed = (s, ms, n, t = 0, view = 0, units = 0) => { for (let i = 0; i < n; i++) s.frame(ms, t, view, units); };

test('mean, percentiles, lowest second, seconds under 30 and stalls', () => {
  const s = createBattleSpeed();
  // frame times that a float adds exactly, so the seconds fall where they are meant to
  feed(s, 15.625, 576, 1, 100, 5); // 9 s at 64
  feed(s, 50, 20, 40, 300, 30); // one second at 20
  feed(s, 31.25, 32, 50, 80, 8); // one at 32: not under 30
  s.frame(400, 60, 90, 9); // a stall
  feed(s, 24, 25, 60, 90, 9); // ... and the rest of its second: 26 frames
  const got = s.summary();
  assert.deepEqual(got, { frames: 654, secs: 12, fps: 54.5, p50: 16, p95: 31.5, p99: 50.5, lowFps: 20, under30: 2, stalls: 1, stallMax: 400 });
  const held = createBattleSpeed(); // a phone at 30 by its vsync is not under 30
  for (let i = 0; i < 300; i++) held.frame(i % 2 ? 33.4 : 33.3);
  assert.equal(held.summary().under30, 0);
  const slow = s.slowest();
  assert.equal(slow.length, 5);
  assert.deepEqual(slow[0], { t: 40, fps: 20, view: 300, units: 30 });
  assert.ok(slow.every((x, i) => !i || x.fps >= slow[i - 1].fps));
});

test('a gap of seconds is no frame; without a frame there is no summary', () => {
  const s = createBattleSpeed();
  for (const ms of [0, -5, NaN, 2500, 60000]) s.frame(ms);
  assert.equal(s.summary(), null);
  s.frame(300);
  assert.deepEqual([s.summary().frames, s.summary().p99, s.summary().lowFps], [1, 300, undefined]);
});

test("the page's own work in a frame is kept next to the frame time, over all frames and in the slowest seconds: it tells a slow script from a slow graphics chip", () => {
  const s = createBattleSpeed();
  for (let i = 0; i < 128; i++) s.frame(15.625, 1, 100, 5, 5); // 2 s at 64
  for (let i = 0; i < 25; i++) s.frame(40, 40, 130, 30, 30); // one second at 25
  assert.equal(s.summary().work, 9.1); // (128 x 5 + 25 x 30) / 153
  assert.deepEqual(s.slowest()[0], { t: 40, fps: 25, view: 130, units: 30, work: 30 });
  assert.equal(s.slowest()[1].work, 5);
});

const fakePage = () => {
  const sent = [], timers = [];
  const session = createSpeedSession({
    setup: () => ({ device: { app: false, system: 'iOS' }, display: { preset: 'medium', chosen: 'game' } }),
    finish: (ratio) => ({ drawW: 844 * ratio }), send: (id, record) => sent.push([id, record]), version: () => 'abc1234', later: (fn) => timers.push(fn),
  });
  let time = 1000;
  return {
    sent, timers, session,
    /** A battle comes on the page and its first seconds pass, without a frame that counts. */
    begin(id = 'b1') { session.tick(time, id, null, 0, 0, 130, 0, 2, true); time += START_MS; },
    /** `n` drawn frames of `ms`; `drawn` false: frames on demand, which say nothing. */
    run(n, ms, { id = 'b1', result = null, drawn = true, ratio = 2, running = true, work = 6 } = {}) {
      for (let i = 0; i < n; i++) { time += ms; session.tick(time, id, result, drawn ? ms : 0, 12, 130, 7, ratio, running, work); }
    },
  };
};

test('only the running battle and the seconds in which an HQ blows up count; it is sent once', () => {
  const p = fakePage();
  p.run(60, 16, { id: null }); // the hangar, or no battle yet
  p.begin();
  p.run(100, 20);
  p.run(30, 500, { drawn: false }); // nothing moves
  p.run(50, 20, { ratio: 1.5 });
  assert.equal(p.sent.length, 0, 'never during the fight');
  const lost = { reason: 'base', outcome: 'loss', winner: 1 };
  p.run(201, 40, { result: lost, ratio: 1.75, work: 18 }); // 8 s, and the frame that finds them over
  assert.equal(p.sent.length, 1);
  p.run(100, 100, { result: lost }); // after them: not counted
  p.timers.forEach((fn) => fn());
  p.session.flush();
  assert.equal(p.sent.length, 1);
  const [id, record] = p.sent[0];
  assert.equal(id, 'b1');
  assert.deepEqual([record.speed.frames, record.speed.fps, record.boom.frames, record.boom.fps], [150, 50, 200, 25]);
  assert.deepEqual([record.speed.work, record.boom.work, record.slow[0].work], [6, 18, 6]);
  assert.deepEqual([record.display.ratioStart, record.display.ratioLow, record.display.ratioEnd, record.display.drawW], [2, 1.5, 1.75, 844 * 1.75]);
  assert.deepEqual(cleanRecord(record), record, 'the server keeps every field the page sends');
});

test('the first seconds of a battle are kept apart: what stalls while it starts says nothing about the fight', () => {
  const p = fakePage();
  p.run(1, 700); // the battle's first frame
  p.run(40, 60);
  p.session.flush();
  assert.equal(p.sent.length, 0, 'left before the fight: no record');
  p.run(200, 20);
  p.session.flush();
  const { start, speed } = p.sent[0][1];
  assert.deepEqual([start.stalls, start.stallMax], [1, 700]);
  assert.ok(start.secs >= 3 && start.secs < 4 && start.fps < 30, JSON.stringify(start));
  assert.deepEqual([speed.fps, speed.lowFps, speed.under30, speed.stalls], [50, 50, 0, 0]);
  assert.deepEqual(cleanRecord(p.sent[0][1]), p.sent[0][1], 'the server keeps it');
});

test('with the first seconds goes how long the page made ready for its battles (render/prewarm.js, #359): nothing is drawn meanwhile, so no frame time tells', () => {
  const record = (prepare) => {
    const sent = [], session = createSpeedSession({ setup: () => ({ prepare, device: { app: true }, display: { preset: 'low' } }), finish: () => ({}), send: (id, r) => sent.push(r), version: () => 'abc1234' });
    for (let t = 0; t < 6000; t += 40) session.tick(t, 'b1', null, t && 40, t / 1000, 130, 7, 2);
    session.flush();
    return sent[0];
  };
  const known = record(1234.6), start = known.start;
  assert.deepEqual([start.prepare, start.stalls, start.stallMax], [1235, 0, 0], 'apart from the stalls');
  assert.deepEqual(cleanRecord(known), known, 'the server keeps it');
  for (const prepare of [undefined, null]) assert.ok(!('prepare' in record(prepare).start), 'nothing was made ready: nothing is said');
  for (const prepare of ['long', -1, 1e6, Infinity]) assert.ok(!('prepare' in cleanRecord({ ...known, start: { ...start, prepare } }).start), `the server does not take ${prepare}`);
  assert.ok(/return \{ prepare: prewarm\?\.ms, device, display/.test(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8')), 'and the page hands it over');
});

test('put away, left and come back: the later record holds the whole battle; no explosion, no boom', () => {
  const p = fakePage();
  p.begin();
  p.run(100, 20);
  p.session.flush(); // put away
  p.session.flush(); // nothing new
  p.run(100, 20);
  p.run(1, 20, { id: null }); // left
  p.run(100, 20); // and back to the same battle
  p.run(5, 20, { result: { reason: 'server', winner: null } });
  assert.deepEqual(p.sent.map(([, r]) => [r.speed.frames, r.boom]), [[100, undefined], [200, undefined], [300, undefined]]);
  p.begin('b2');
  p.run(10, 20, { id: 'b2' });
  p.session.flush();
  assert.equal(p.sent.at(-1)[1].speed.frames, 10, 'another battle starts from nothing');
  p.run(10, 20, { id: 'b3', result: { reason: 'base' } }); // over before this page saw it
  p.session.flush();
  assert.equal(p.sent.length, 4);
});

test('a page that left gets no result: its frames after that do not count; the frames before a late result start no explosion', () => {
  const left = fakePage();
  left.begin();
  left.run(100, 20);
  left.run(100, 20, { running: false });
  left.session.flush();
  assert.equal(left.sent[0][1].speed.frames, 100);
  const hq = fakePage();
  hq.begin();
  hq.run(100, 20);
  hq.run(5, 20, { running: false }); // 'ended' is said a moment before the result shows
  hq.run(50, 20, { running: false, result: { reason: 'base', winner: 0 } });
  hq.session.flush();
  assert.deepEqual([hq.sent[0][1].speed.frames, hq.sent[0][1].boom.frames], [100, 50]);
});

test('the server keeps only known fields within their limits', () => {
  const good = { speed: { fps: 55, frames: 10 } };
  assert.equal(cleanRecord(null), null);
  assert.equal(cleanRecord({ speed: { frames: 1 } }), null, 'without a frame rate it says nothing');
  assert.equal(cleanRecord({ ...good, filler: 'x'.repeat(MAX_BYTES) }), null, 'too large');
  const got = cleanRecord({
    ...good, name: 'Marten', token: 'secret', player: 'p1', boom: { fps: -1, under30: 2.5 },
    device: { gpu: 'g'.repeat(200), cores: 1e9, app: 'yes', safe: [1, 2, 3, 4, 5], memory: Infinity, playerId: 'p1' },
    display: { layers: { water: 'low', name: 'Marten' }, preset: 7 },
    slow: [{ fps: 10, who: 'Marten' }, {}, 'x', ...Array.from({ length: 9 }, () => ({ fps: 1 }))],
  });
  assert.deepEqual(got, {
    speed: { frames: 10, fps: 55 }, slow: [{ fps: 10 }, { fps: 1 }, { fps: 1 }].slice(0, got.slow.length),
    display: { layers: { water: 'low' } }, device: { gpu: 'g'.repeat(64), safe: [1, 2, 3, 4] },
  });
});

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const APPVIEW = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36';
const WEBVIEW = 'Mozilla/5.0 (Linux; Android 12; GM1903 Build/SKQ1.211113.001; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/139.0.7258.1 Mobile Safari/537.36';

test('the device: an iPhone in Safari and in the app, Android in Chrome and in the app', async () => {
  const env = { nav: { userAgent: IPHONE, hardwareConcurrency: 6, maxTouchPoints: 5 }, screen: { width: 393, height: 852 }, width: 852, height: 393, dpr: 3, safe: () => [0, 59, 21, 59] };
  assert.deepEqual(readDevice(env), { app: false, system: 'iOS', version: '26.0', model: 'iPhone', browser: 'Safari 26', cores: 6, screenW: 393, screenH: 852, winW: 852, winH: 393, dpr: 3, safe: [0, 59, 21, 59] });
  const app = readDevice({ ...env, app: true, platform: 'ios', nav: { userAgent: APPVIEW } });
  assert.deepEqual([app.browser, app.system, app.version, app.app], ['app', 'iOS', '18.5', true]);
  const newer = readDevice({ ...env, app: true, platform: 'ios', nav: { userAgent: APPVIEW.replace('18_5', '18_7') } }); // an iPhone 16 with iOS 27.2.1 (#420)
  assert.equal(newer.version, '18.7+');
  const nav = { userAgent: ANDROID, deviceMemory: 8, userAgentData: { getHighEntropyValues: async () => ({ model: 'Pixel 7', platformVersion: '14.0.0' }) } };
  const chrome = readDevice({ nav });
  assert.deepEqual([chrome.system, chrome.version, chrome.model, chrome.browser, chrome.memory], ['Android', '10', undefined, 'Chrome 139', 8]);
  await refineDevice(chrome, nav);
  assert.deepEqual([chrome.model, chrome.version], ['Pixel 7', '14.0.0']);
  const oneplus = readDevice({ app: true, platform: 'android', nav: { userAgent: WEBVIEW } });
  assert.deepEqual([oneplus.model, oneplus.version, oneplus.browser], ['GM1903', '12', 'app']);
  await refineDevice(oneplus, { userAgentData: { getHighEntropyValues: async () => { throw new Error('no'); } } });
  assert.equal(oneplus.model, 'GM1903');
});

test('the graphics chip, shortened; a context that does not tell', () => {
  const gl = (name) => ({ RENDERER: 1, getExtension: () => null, getParameter: () => name });
  assert.equal(gpuOf(gl('ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Pro, Unspecified Version)')), 'Apple M3 Pro');
  assert.equal(gpuOf(gl('ANGLE (Qualcomm, Adreno (TM) 640, OpenGL ES 3.2)')), 'Adreno (TM) 640');
  assert.equal(gpuOf(gl('Apple GPU')), 'Apple GPU');
  assert.equal(gpuOf({ getExtension: () => { throw new Error('lost'); } }), undefined);
});

/** A graphics card whose process needs `busy` ms for a frame and whose chip has reached the fences up to `done`. */
function card() {
  const c = { clock: 0, busy: 0, done: 0, made: 0, lost: false, asked: [], SYNC_STATUS: 1, SIGNALED: 2, SYNC_GPU_COMMANDS_COMPLETE: 3 };
  return Object.assign(c, {
    isContextLost: () => c.lost,
    getError() { c.asked.push('error'); c.clock += c.busy; return 0; },
    fenceSync() { c.asked.push('fence'); return { n: ++c.made }; },
    flush() { c.asked.push('flush'); },
    getSyncParameter(fence) { c.asked.push('look'); return fence.n <= c.done ? c.SIGNALED : 0; },
    deleteSync() { c.asked.push('drop'); },
  });
}

test('a look at one frame: how long the graphics process went on with it, and how many frames later the chip had finished it (#421)', () => {
  const gl = card(), probe = createCardProbe(gl, { timed: true, now: () => gl.clock });
  assert.equal(probe.before(), 0);
  gl.busy = 7;
  assert.deepEqual([probe.look(), probe.wait], [true, 7]);
  assert.deepEqual(gl.asked.splice(0), ['error', 'fence', 'flush']);
  assert.deepEqual([probe.before(), probe.look(), probe.before(), probe.look()], [0, false, 0, false], 'one look at a time: the chip is still at it');
  gl.done = 1;
  assert.equal(probe.before(), 3);
  assert.deepEqual(gl.asked.splice(0), ['look', 'look', 'look', 'drop']);
  assert.deepEqual([probe.before(), probe.before(), gl.asked], [0, 0, []], 'without a look nothing is asked of the graphics card');
  assert.equal(probe.look(), true);
  gl.done = 2;
  assert.equal(probe.before(), 1);
});

test('Chrome is never made to wait: there a look is only a fence', () => {
  const gl = card(), probe = createCardProbe(gl, { now: () => gl.clock });
  gl.busy = 180; // what an overloaded chip has still to do
  assert.deepEqual([probe.look(), probe.wait, gl.clock], [true, -1, 0]);
  assert.deepEqual(gl.asked, ['fence', 'flush']);
  const g = probed({ card: -1, behind: 5 });
  g.play(1 + START_MS / 20);
  g.play(400);
  g.session.flush();
  assert.deepEqual([g.sent[0].speed.card, g.sent[0].speed.behind, g.sent[0].slow[0].card, g.sent[0].slow[0].behind], [undefined, 5, undefined, 5]);
  assert.equal(g.sent[0].speed.frames, 401, 'and no frame time is left out');
});

test('a fence that is never reached is given up, and a lost context takes it along', () => {
  const gl = card(), probe = createCardProbe(gl, { timed: true, now: () => gl.clock });
  probe.look();
  for (let i = 0; i < GIVE_UP; i++) assert.equal(probe.before(), 0);
  assert.equal(gl.asked.at(-1), 'drop');
  assert.equal(probe.look(), true);
  gl.lost = true;
  gl.asked.length = 0;
  assert.deepEqual([probe.before(), probe.before(), probe.look()], [0, 0, false]);
  gl.lost = false;
  assert.deepEqual([probe.before(), gl.asked], [0, []]);
  assert.equal(probe.look(), true);
});

test('one look a second, early in it; a slow second shows its own look or none', () => {
  const s = createBattleSpeed();
  /** A second of 25 frames of 40 ms; `behind` comes in after frame `at` (0: never). */
  const second = (t, ms, behind, at) => { for (let i = 1; i <= 25; i++) { s.frame(40, t, 130, 30, 9); if (ms >= 0 && s.wantsLook()) { assert.equal(i, LOOK_MS / 40); s.look(ms); } if (i === at) s.behind(behind); } };
  second(1, 12, 2, 16);
  second(2, -1);
  assert.equal(s.wantsLook(), false, 'a new second');
  second(3, 2, 1, 14);
  second(4, 6); // the chip had not finished it when the second was over
  s.behind(9);
  second(5, -1);
  const of = (t) => s.slowest().find((x) => x.t === t);
  assert.deepEqual(of(1), { t: 1, fps: 25, view: 130, units: 30, work: 9, card: 12, behind: 2 });
  assert.deepEqual(of(3), { t: 3, fps: 25, view: 130, units: 30, work: 9, card: 2, behind: 1 });
  assert.deepEqual([of(2), of(4), of(5)].map(({ card: c, behind }) => [c, behind]), [[undefined, undefined], [6, undefined], [undefined, undefined]]);
  assert.deepEqual([s.summary().card, s.summary().behind], [6.7, 4], 'the mean of all looks');
});

/** A session whose probe waits `card` ms a look (-1: Chrome) and sees the chip finish `behind` frames later; `play(frames, ms, result)` draws. */
function probed({ card: wait = 5, behind = 2 } = {}) {
  const sent = [], looks = [];
  let clock = 0, open = 0, id = 'b';
  const probe = { before: () => (open && ++open > behind ? ((open = 0), behind) : 0), look() { if (open) return false; open = 1; looks.push(clock); return true; }, wait };
  const session = createSpeedSession({ setup: () => ({}), finish: () => ({}), send: (battle, r) => sent.push(r), later: () => {}, probe });
  return { session, sent, looks, id(v) { id = v; }, play(frames, ms = 20, result = null, running = true) { for (let i = 0; i < frames; i++) { clock += ms || 5000; session.begin(); session.tick(clock, id, result, ms, clock / 1000, 90, 4, 2, running); } } };
}

test('only a battle that is being played is looked at, after its first seconds, and the seconds in which an HQ blows up', () => {
  const g = probed();
  g.id(null);
  g.play(300); // the hangar
  g.id('b');
  g.play(START_MS / 20);
  assert.deepEqual(g.looks, []);
  g.play(150);
  assert.equal(g.looks.length, 3, 'one a second');
  g.play(100, 20, { winner: 0, reason: 'base' });
  assert.equal(g.looks.length, 5);
  g.play(100, 20, null, false);
  g.id(null);
  g.play(100);
  assert.equal(g.looks.length, 5);
  assert.deepEqual([g.sent.at(-1).speed.card, g.sent.at(-1).speed.behind, g.sent.at(-1).boom.card, g.sent.at(-1).boom.behind], [5, 2, 5, 2]);
});

test('the look is not in the log as a slow frame, and frames that were not drawn back to back say nothing of the chip', () => {
  const g = probed({ card: 12, behind: 1 });
  g.play(1 + START_MS / 20);
  let before = 0;
  for (let i = 0; i < 400; i++) { const n = g.looks.length; g.play(1, n > before ? 32 : 20); before = n; } // the look makes the frame after it 12 ms longer
  g.session.flush();
  assert.ok(g.looks.length >= 7);
  assert.deepEqual([g.sent[0].speed.p99, g.sent[0].speed.fps, g.sent[0].speed.behind], [20.5, 50, 1]);
  const h = probed({ behind: 1 });
  h.play(1 + START_MS / 20);
  while (!h.looks.length) h.play(1);
  h.play(1, 0); // put away and back: the chip has long finished it
  h.play(1);
  h.session.flush();
  assert.deepEqual([h.sent[0].speed.card, h.sent[0].speed.behind], [5, undefined]);
});

test('the server keeps what was waited for within limits; a record of an older page has none', () => {
  const got = cleanRecord({ speed: { fps: 30, card: 12.5, behind: 2.1 }, slow: [{ fps: 20, card: -1, behind: 3 }, { fps: 21, card: 4, behind: 1000 }] });
  assert.deepEqual(got, { speed: { fps: 30, card: 12.5, behind: 2.1 }, slow: [{ fps: 20, behind: 3 }, { fps: 21, card: 4 }] });
  assert.deepEqual(cleanRecord({ speed: { fps: 30 } }), { speed: { fps: 30 } });
});

test('main.js names the version: the commit in a browser, the id of its files in the app, which has no version.txt (#422)', () => {
  const facts = readFileSync(new URL('../src/perf/page_facts.js', import.meta.url), 'utf8'); // the hangar's records take it from there too (#445)
  assert.match(readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), /send: host\.onSpeed, version, probe/);
  assert.match(facts, /isApp\(\) \? runningBundle\(\)\.then\(\(id\) => id && `app \$\{id\.slice\(0, 7\)\}`\)/);
  assert.deepEqual(cleanRecord({ v: 'app effcf2d', speed: { fps: 30 } }), { v: 'app effcf2d', speed: { fps: 30 } });
});

test('main.js looks as a drawn frame starts, after the frames it skips and before it draws; a wait for the graphics card is no script', () => {
  const main = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8'), at = (s) => { const i = main.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('!frameCap.draw(time, lastFrameAt)') < at('speed?.begin();'));
  assert.ok(at('speed?.begin();') < at('play.frame(time,'));
  // The frame's own first lines, run with a clock that stands still but for the wait: from begin() to where its script starts to count.
  const [start, name] = /speed\?\.begin\(\);[^]*?const (\w+) = [^\n]*/.exec(main), tick = /speed\?\.tick\([^\n]*/.exec(main)[0];
  const run = (speed) => { // `drawn`: the script of this frame takes 5 ms
    let now = 1000, reads = 0;
    const performance = { now: () => { reads++; return now; } }, names = ['time', 'play', 'frameMs', 'rig', 'resolution'];
    new Function('speed', 'performance', 'drawn', ...names, `${start}\ndrawn();\n${tick}`)(speed && speed((ms) => { now += ms; }), performance, () => { now += 5; }, 0, { units: [] }, 16, {}, {});
    return reads;
  };
  let work = null;
  run((wait) => ({ begin: () => wait(30), tick: (...a) => { work = a.at(-1); } }));
  assert.equal(work, 5, 'the 30 ms that begin() waited are not in it');
  assert.ok(run(null) <= 1, 'without the speed log a frame reads the clock once at most: the result needs it for its next frame');
  assert.match(main, /probe: createCardProbe\(stage\.renderer\.getContext\(\), \{ timed: WEBKIT \}\)/);
});
