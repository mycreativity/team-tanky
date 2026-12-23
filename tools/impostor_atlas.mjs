#!/usr/bin/env node
// Builds the far-tree impostor atlases (issue #87; impostor_layout.js ATLASES: pines, palms) from the trees' near models:
//   node tools/impostor_atlas.mjs [name..]  writes assets/models/<name>_impostor_color.png, <name>_impostor_normal.png
//                                           and <name>_impostor.json, of every atlas or of those named
//   node tools/impostor_atlas.mjs --check   builds into memory and compares with the files: exit 1
//                                           when one differs (the atlas rebuilds identically)
// Rerun it (and tools/write_sizes.mjs) after a tree model changes.
//
// It serves the repository itself (its own server on a free port; no game server needed), opens
// tools/impostors/bake.html in headless Chrome over the DevTools protocol (as tools/screenshot.mjs)
// and writes what the page bakes (layout: src/render/impostor_layout.js; reduction, dilation and
// PNG: tools/impostor_lib.mjs). Chrome draws with SwiftShader (the CPU), not the GPU, so the result
// does not depend on the machine's graphics: the same Chrome gives the same bytes. No packages.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { ATLASES } from '../src/render/impostor_layout.js';
import { encodePng } from './impostor_lib.mjs';

const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'models');
const check = process.argv.includes('--check');
const asked = process.argv.slice(2).filter((a) => !a.startsWith('--'));
for (const a of asked) if (!ATLASES[a]) { console.error(`no atlas ${a}; known: ${Object.keys(ATLASES).join(', ')}`); process.exit(1); }
const names = asked.length ? asked : Object.keys(ATLASES);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.glb': 'model/gltf-binary', '.json': 'application/json' };
const SERVED = ['tools/impostors/', 'tools/impostor_lib.mjs', 'src/render/', 'vendor/', 'assets/models/'];

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/+/, '');
  const file = path.join(ROOT, rel);
  if (!SERVED.some((p) => rel.startsWith(p)) || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-impostor-'));
const chrome = spawn(CHROME, [
  '--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=400,400', 'about:blank',
], { stdio: 'ignore' });
let code = 1;
try {
  let devtools = null;
  for (let i = 0; i < 100 && !devtools; i++) {
    await sleep(100);
    try { devtools = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ }
  }
  if (!devtools) throw new Error('Chrome did not start');
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${devtools}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up */ }
    if (!target) await sleep(100);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', reject); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && ['warning', 'error'].includes(m.params.type)) {
      console.error(`console.${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
    }
    if (m.method === 'Runtime.exceptionThrown') console.error(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/tools/impostors/bake.html` });
  for (let i = 0; i < 200 && !(await evaluate('!!window.bakeReady').catch(() => false)); i++) await sleep(100);
  code = 0;
  for (const { kinds, files: out } of names.map((n) => ATLASES[n])) {
    const { gl, ...meta } = await evaluate(`window.bake(${JSON.stringify(kinds)})`);
    console.error(`baked with ${gl}`);
    const [width, height] = meta.size;
    const bytes = async (name) => {
      const n = width * height * 4, all = new Uint8Array(n), step = 1 << 20;
      for (let from = 0; from < n; from += step) {
        all.set(Buffer.from(await evaluate(`window.chunk(${JSON.stringify(name)}, ${from}, ${Math.min(n, from + step)})`), 'base64'), from);
      }
      return all;
    };
    const deflate = (raw) => zlib.deflateSync(raw, { level: 9 });
    const files = {
      [out.color]: Buffer.from(encodePng(width, height, await bytes('color'), deflate)),
      [out.normal]: Buffer.from(encodePng(width, height, await bytes('normal'), deflate)),
      [out.meta]: Buffer.from(JSON.stringify(meta, null, 1) + '\n'),
    };
    for (const [name, data] of Object.entries(files)) {
      const file = path.join(OUT, name);
      if (check) {
        const same = fs.existsSync(file) && fs.readFileSync(file).equals(data);
        console.log(`${same ? 'same' : 'DIFFERS'} assets/models/${name}`);
        if (!same) code = 1;
      } else {
        fs.writeFileSync(file, data);
        console.log(`assets/models/${name} (${data.length} bytes)`);
      }
    }
  }
  ws.close();
} catch (err) {
  console.error(`impostor atlas failed: ${err.message || err}`);
} finally {
  chrome.kill();
  server.close();
  await sleep(300);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(code);
