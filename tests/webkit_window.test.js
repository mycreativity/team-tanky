// What of the WebKit window of first_times.mjs (tools/webkit, #417) can be checked without a Mac: the script it puts in
// the page, and the one line it says where there is no window to be had.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pageScript, webkitMissing } from '../tools/webkit/window.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The injected script, run in a page of stand-ins; what it did to them. */
function inPage(options) {
  const told = [], sources = [];
  class GL {
    createShader(type) { return { type }; }
    shaderSource(shader, code) { sources.push(code); }
  }
  const page = {
    WebGL2RenderingContext: GL, performance, WeakMap, addEventListener: () => {}, console: { error: () => {} },
    document: { addEventListener: () => {} }, MessageChannel: class { port1 = {}; port2 = { postMessage: () => {} }; },
    webkit: { messageHandlers: { error: { postMessage: (m) => told.push(m) } } },
  };
  page.window = page.globalThis = page;
  vm.runInNewContext(pageScript(options), page);
  const gl = new GL();
  for (const type of [0x8B31, 0x8B30]) gl.shaderSource(gl.createShader(type), 'void main() {}');
  return { page, told, sources };
}

test('the script for the page parses, takes over the frames and passes errors on', () => {
  const { page, told, sources } = inPage();
  assert.equal(typeof page.requestAnimationFrame, 'function');
  assert.equal(typeof page.__mark, 'function'); // the recorder of first_times_page.js came along
  page.console.error('boom', 1);
  assert.deepEqual(told, ['boom 1']);
  assert.deepEqual(sources, ['void main() {}', 'void main() {}']); // warm: the game's shaders as they are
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
