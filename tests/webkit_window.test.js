// What of the WebKit window of first_times.mjs (tools/webkit, #417) can be checked without a Mac: the script it puts in
// the page, and the one line it says where there is no window to be had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pageScript, waitsForChip, webkitMissing } from '../tools/webkit/window.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The injected script, run in a page of stand-ins; what it did to them. */
function inPage(options) {
  const told = [], sources = [];
  const calls = [], gpu = { done: 0, error: 0, lost: false }; // what the graphics card was asked; how many frames the chip has finished
  class GL {
    createShader(type) { return { type }; }
    shaderSource(shader, code) { sources.push(code); }
    drawElements() { calls.push('draw'); }
    fenceSync() { calls.push('fence'); return { n: calls.filter((c) => c === 'fence').length }; }
    getSyncParameter(fence) { return fence.n <= gpu.done ? 0x9119 : 0x9118; }
    deleteSync() {}
    flush() { calls.push('flush'); }
    getError() { calls.push('error'); return gpu.error; }
    isContextLost() { return gpu.lost; }
  }
  class Canvas {
    constructor(id) { this.id = id; }
    addEventListener(type, f) { this[type] = f; }
    getContext() { return this.gl ??= new GL(); }
  }
  const channel = { port1: {}, port2: { postMessage: () => {} } };
  const page = {
    WebGL2RenderingContext: GL, HTMLCanvasElement: Canvas, performance: { now: () => page.clock }, clock: 0, WeakMap, addEventListener: () => {}, console: { error: () => {} },
    document: { addEventListener: () => {} }, MessageChannel: function () { return channel; },
    webkit: { messageHandlers: { error: { postMessage: (m) => told.push(m) } } },
  };
  page.window = page.globalThis = page;
  vm.runInNewContext(pageScript(options), page);
  const gl = new GL();
  for (const type of [0x8B31, 0x8B30]) gl.shaderSource(gl.createShader(type), 'void main() {}');
  /** The next turn of the page's clock, `ms` later. */
  const turn = (ms = 16) => { page.clock += ms; channel.port1.onmessage(); };
  return { page, told, sources, calls, gpu, turn, Canvas };
}

test('the script for the page parses, takes over the frames and passes errors on', () => {
  const { page, told, sources } = inPage();
  assert.equal(typeof page.requestAnimationFrame, 'function');
  assert.equal(typeof page.__mark, 'function'); // the recorder of first_times_page.js came along
  page.console.error('boom', 1);
  assert.deepEqual(told, ['boom 1']);
  assert.deepEqual(sources, ['void main() {}', 'void main() {}']); // warm: the game's shaders as they are
});

test('every frame of the battle goes to the chip at once, which is three frames behind at most', () => {
  const { page, told, calls, gpu, turn, Canvas } = inPage();
  const canvas = new Canvas('view'), gl = canvas.getContext('webgl2');
  new Canvas('hangar').getContext('webgl2'); // another canvas is left alone
  let drawn = 0;
  const frame = () => { drawn++; gl.drawElements(); page.requestAnimationFrame(frame); };
  page.requestAnimationFrame(frame);
  turn();
  assert.deepEqual(calls, ['draw', 'error', 'fence', 'flush']); // asked first: the fence would wait for the frame's work, unseen
  for (let i = 0; i < 5; i++) turn();
  assert.equal(drawn, 3); // the chip has finished none
  gpu.done = 1;
  for (let i = 0; i < 5; i++) turn();
  assert.equal(drawn, 4);
  gpu.done = 99;
  turn();
  assert.equal(drawn, 5);
  turn(1);
  assert.equal(drawn, 5); // 60 a second at most
  page.__heavy = true;
  turn(1);
  assert.equal(drawn, 6);
  assert.equal(page.__gpu.filter((e) => e.what === 'busy').length, 6); // for the table of first_times.mjs
  assert.deepEqual(told, []);
  gpu.error = 0x502;
  turn();
  assert.deepEqual(told, ['WebGL error 0x502']);
  // a lost context takes its fences along: the page goes on
  gpu.error = gpu.done = 0;
  gpu.lost = true;
  for (let i = 0; i < 5; i++) turn();
  canvas.webglcontextlost();
  gpu.lost = false;
  drawn = 0;
  for (let i = 0; i < 3; i++) turn();
  assert.equal(drawn, 3);
});

test('--heavy finds a wait in every frame and one that comes back now and then, and no other', () => {
  const stage = (name, ...ms) => ({ name, busy: ms.map((x) => ({ ms: x })) }), often = (n, x) => Array(n).fill(x);
  const found = waitsForChip([
    stage('selected', ...often(60, 12)), // a new index buffer in every frame
    stage('fog', ...often(20, 0.3), 13, ...often(20, 0.3), 14, ...often(20, 0.3), 12, ...often(20, 0.3)), // four times a second
    stage('quiet', ...often(80, 0.3), 2.8),
    stage('a hiccup of the computer', ...often(80, 0.3), 25),
    stage('nothing drawn'),
  ]);
  assert.deepEqual(found.map((r) => r.name), ['selected', 'fog']);
  assert.equal(found[1].long, 3);
});

test('cold puts the number of the run in every shader', () => {
  const [vertex, fragment] = inPage({ cold: 4711 }).sources;
  assert.match(vertex, /main\(\) \{ if \(gl_VertexID == -4711\)/);
  assert.match(fragment, /main\(\) \{ if \(gl_FragCoord\.w == -4711\.5\) discard;/);
});

test('without macOS or swiftc it says so in one line and stops with 2', () => {
  assert.match(webkitMissing('linux'), /macOS and swiftc/);
  assert.match(webkitMissing('darwin', { PATH: '' }), /macOS and swiftc/);
  // the whole tool, before it makes a schema or starts a browser; with no PATH there is no swiftc on a Mac either
  const r = spawnSync(process.execPath, [path.join(HERE, 'tools/first_times.mjs'), '--webkit'], { env: { PATH: '' }, encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 2, r.stderr);
  assert.equal(r.stdout, `${webkitMissing('linux')}\n`);
});
