// The loading progress model (src/level/load_progress.js) and the byte counter (src/level/loading.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProgress, groupOf, STALL_MS, STEPS } from '../src/level/load_progress.js';
import { track, expectSizes, progress as pageProgress } from '../src/level/loading.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`);

test('totals: the bar is bytes received over bytes announced, scaled to the download share', () => {
  const p = createProgress();
  p.expect('levels/a/x.u16', 600);
  p.expect('levels/a/y.png', 400);
  assert.equal(p.fraction(), 0);
  p.bytes('levels/a/x.u16', 300);
  const half = p.fraction(); // 300 of 1000
  p.bytes('levels/a/x.u16', 600);
  p.bytes('levels/a/y.png', 400);
  assert.ok(p.fraction() > half);
  p.done('levels/a/x.u16'); p.done('levels/a/y.png');
  for (let i = 0; i < STEPS; i++) p.step('s');
  assert.ok(p.fraction() < 1, 'only finish() makes it 1 (the first frame)');
  p.finish();
  assert.equal(p.fraction(), 1);
});

test('partial files count by their bytes', () => {
  const p = createProgress();
  p.expect('a', 100); p.expect('b', 100);
  p.bytes('a', 50);
  const f1 = p.fraction();
  p.bytes('b', 50);
  near(p.fraction(), f1 * 2); // 50 -> 100 of 200
});

test('a cached file finishes at once: done without a byte count fills its share', () => {
  const p = createProgress();
  p.expect('a', 100); p.expect('b', 300);
  p.done('b');
  near(p.fraction() / p.fraction(), 1);
  const before = p.fraction();
  p.done('a');
  assert.ok(p.fraction() > before);
  p.bytes('a', 100); // late counts do not break it
  assert.ok(p.fraction() >= before);
});

test('a file bigger than announced never gives more than its share and never goes backwards', () => {
  const p = createProgress();
  p.expect('a', 100); p.expect('b', 100);
  p.bytes('a', 100);
  const f = p.fraction();
  p.bytes('a', 250); // announced 100, really 250
  assert.ok(p.fraction() >= f);
  p.done('a'); p.done('b');
  assert.ok(p.fraction() <= 0.85 + 1e-9);
});

test('a retry that starts the byte count again does not move the bar back', () => {
  const p = createProgress();
  p.expect('a', 1000);
  p.bytes('a', 800);
  const f = p.fraction();
  p.bytes('a', 0); p.bytes('a', 100);
  assert.equal(p.fraction(), f);
});

test('total growing (a file registered late) holds the bar instead of dropping it', () => {
  const p = createProgress();
  p.expect('a', 100);
  p.done('a');
  const f = p.fraction();
  p.expect('b', 1000);
  assert.equal(p.fraction(), f);
  p.bytes('b', 1000); p.done('b');
  assert.equal(p.fraction(), f); // download complete again: same 85 %
  p.step('x');
  assert.ok(p.fraction() > f);
});

test('without sizes: every file weighs the same (a weighted step count)', () => {
  const p = createProgress();
  p.expect('a'); p.expect('b'); p.expect('c'); p.expect('d');
  p.bytes('a', 12345); // no total: bytes mean nothing
  assert.equal(p.fraction(), 0);
  p.done('a'); p.done('b');
  near(p.fraction(), 0.85 / 2);
});

test('a file with no size among known ones is guessed as the mean of the known', () => {
  const p = createProgress();
  p.expect('a', 100); p.expect('b', 300); p.expect('c');
  p.done('a'); p.done('b');
  near(p.fraction(), 0.85 * 400 / 600);
});

test('dropping and only(): files the page will not fetch leave the total', () => {
  const p = createProgress();
  p.expect('assets/models/a.glb', 100); p.expect('assets/models/a_mid.glb', 100); p.expect('levels/x/h', 100);
  p.only('models', ['assets/models/a.glb']);
  p.done('assets/models/a.glb'); p.done('levels/x/h');
  near(p.fraction(), 0.85);
  p.drop('nothing'); // harmless
});

test('settle(group) marks a group done (a texture set that failed and fell back)', () => {
  const p = createProgress();
  p.expect('assets/textures/a.jpg', 100); p.expect('levels/x/h', 100);
  p.settle('ground'); p.done('levels/x/h');
  near(p.fraction(), 0.85);
});

test('the line follows the first group still loading, then the processing step', () => {
  const p = createProgress();
  assert.equal(p.line(), null);
  p.expect('assets/textures/a.jpg', 1); p.expect('assets/models/m.glb', 1); p.expect('levels/x/h', 1);
  assert.equal(p.line(), 'level');
  p.done('levels/x/h');
  assert.equal(p.line(), 'models');
  p.done('assets/models/m.glb');
  assert.equal(p.line(), 'ground');
  p.done('assets/textures/a.jpg');
  assert.equal(p.line(), null);
  p.step('Preparing the ground');
  assert.equal(p.stepText(), 'Preparing the ground');
  assert.equal(groupOf('assets/decals/atlas.png'), 'ground');
  assert.equal(groupOf('assets/compressed/ground.tktx'), 'ground');
  assert.equal(groupOf('x'), 'other');
});

test('processing steps are a fixed share: the bar moves after the last byte', () => {
  const p = createProgress();
  p.expect('a', 10); p.done('a');
  const f = p.fraction();
  p.step('one');
  assert.ok(p.fraction() > f);
});

test('stalled: no bytes (or steps) for STALL_MS, until something arrives', () => {
  let t = 1000;
  const p = createProgress({ now: () => t });
  p.expect('a', 100);
  assert.equal(p.stalled(), false);
  t += STALL_MS - 1;
  assert.equal(p.stalled(), false);
  t += 2;
  assert.equal(p.stalled(), true);
  p.bytes('a', 1);
  assert.equal(p.stalled(), false);
  t += STALL_MS + 1;
  p.finish();
  assert.equal(p.stalled(), false);
});

test('track counts the bytes of a response and still reads as the same response', async () => {
  const body = new Uint8Array(100000).fill(7);
  pageProgress.expect('t/a.bin', 100000);
  const r = track(new Response(body, { status: 200, headers: { 'Content-Type': 'image/png' } }), './t/a.bin');
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.equal(r.status, 200);
  const out = new Uint8Array(await r.arrayBuffer());
  assert.equal(out.length, 100000);
  assert.equal(out[99999], 7);
  assert.ok(pageProgress.fraction() > 0);
});

test('track leaves a response with no body (a test double) alone, and HTTP errors too', () => {
  const fake = { ok: true, status: 200 };
  assert.equal(track(fake, 'x'), fake);
  const bad = new Response('no', { status: 404 });
  assert.equal(track(bad, 'x'), bad);
});

test('a body that fails half way fails the read, not the bar', async () => {
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(5)); c.error(new Error('reset')); } });
  const r = track(new Response(stream, { status: 200 }), 'y');
  await assert.rejects(r.arrayBuffer(), /reset/);
});

test('expectSizes registers the level, its models, the tanks and (painted) the ground; a missing list registers nothing', async () => {
  const lists = {
    'levels/z/sizes.json': { files: { 'levels/z/level.json': 10, 'levels/z/height.u16': 90 }, models: ['pine_a'] },
    'assets/sizes.json': { files: {
      'assets/models/pine_a.glb': 100, 'assets/models/rock_x.glb': 5000, 'assets/models/units/light/light_lod1.glb': 50,
      'assets/textures/grass.jpg': 200, 'assets/decals/atlas.png': 300,
    } },
  };
  const fetchFn = async (url) => (lists[url] ? new Response(JSON.stringify(lists[url])) : new Response('no', { status: 404 }));
  const into = createProgress();
  assert.equal(await expectSizes('z', { textures: false, fetchFn, into }), true);
  // level 100 + pine_a 100 + tank 50 = 250 announced; the unused rock and (textures off) the ground are not counted
  into.done('levels/z/level.json'); into.done('levels/z/height.u16');
  near(into.fraction(), 0.85 * 100 / 250);
  const withGround = createProgress();
  await expectSizes('z', { fetchFn, into: withGround });
  withGround.done('levels/z/level.json'); withGround.done('levels/z/height.u16');
  near(withGround.fraction(), 0.85 * 100 / 750);
  const none = createProgress();
  assert.equal(await expectSizes('nope', { fetchFn: async () => { throw new Error('offline'); }, into: none }), false);
  assert.equal(none.hasFiles, false);
});

test('stalled: false once the download is complete, however long the steps take', () => {
  let t = 1000;
  const p = createProgress({ now: () => t });
  p.expect('a', 100); p.done('a');
  t += STALL_MS + 1;
  assert.equal(p.stalled(), false);
});

test('expectSizes with compressed (#135) registers the ASTC files and the atlas list, not the JPG/PNG', async () => {
  const lists = {
    'levels/z/sizes.json': { files: { 'levels/z/level.json': 100 }, models: [] },
    'assets/sizes.json': { files: {
      'assets/textures/grass.jpg': 200, 'assets/decals/atlas.png': 300, 'assets/decals/atlas.json': 10,
      'assets/compressed/ground.tktx': 40, 'assets/compressed/ground.json': 5, 'assets/compressed/atlas.tktx': 20, 'assets/compressed/tread.png': 5,
    } },
  };
  const fetchFn = async (url) => (lists[url] ? new Response(JSON.stringify(lists[url])) : new Response('no', { status: 404 }));
  const seen = new Map();
  await expectSizes('z', { compressed: true, fetchFn, into: { expect: (p, n) => seen.set(p, n) } });
  assert.deepEqual([...seen.keys()].sort(), ['assets/compressed/atlas.tktx', 'assets/compressed/ground.json', 'assets/compressed/ground.tktx',
    'assets/compressed/tread.png', 'assets/decals/atlas.json', 'levels/z/level.json']);
  const plain = new Map();
  await expectSizes('z', { fetchFn, into: { expect: (p, n) => plain.set(p, n) } });
  assert.ok(plain.has('assets/textures/grass.jpg') && plain.has('assets/decals/atlas.png') && !plain.has('assets/compressed/ground.tktx'));
});

test('expectSizes starts both list fetches at once, so the page can start its own fetches beside them', () => {
  const asked = [];
  const fetchFn = (url) => { asked.push(url); return new Promise(() => {}); }; // never answers
  expectSizes('z', { fetchFn, into: createProgress() });
  assert.deepEqual(asked, ['levels/z/sizes.json', 'assets/sizes.json'], 'both asked before anything resolved');
});

test('sizes that arrive after the first bytes grow the total and the bar does not go back', async () => {
  const into = createProgress();
  track(new Response(new Uint8Array(40), { status: 200 }), 'levels/z/level.json');
  into.bytes('levels/z/level.json', 40); // the page's first fetch, before the lists
  into.done('levels/z/level.json');
  const before = into.fraction();
  const fetchFn = async (url) => new Response(JSON.stringify(url.startsWith('levels') ? { files: { 'levels/z/level.json': 40, 'levels/z/height.u16': 960 }, models: [] } : { files: {} }));
  await expectSizes('z', { fetchFn, into });
  assert.ok(into.fraction() >= before, 'never down');
  into.bytes('levels/z/height.u16', 480);
  assert.ok(into.fraction() >= before, 'still never down with the new total');
  into.done('levels/z/height.u16');
  near(into.fraction(), 0.85, 'all done');
});
