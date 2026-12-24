#!/usr/bin/env node
// Bakes the painted albedo of a whole level into one texture for the zoomed-out ground (issue #213,
// groundFar:baked): levels/<name>/ground_far.tktx and its sidecar ground_far.json.
//   node tools/textures/bake_ground_far.mjs <level> [--side 0|1] [--texel 0.125] [--block 6x6] [--measure] [--work <dir>]
//     --side     a level with a turned camera (level.json "camera", #221) is baked for the view of this side (view_yaw.js
//                viewYaw): side 0 writes ground_far.*, side 1 ground_far_1.*; without it, side 0's view
//     --texel    metres a texel at the finest level (default 0.125); valley_01 is baked at its own, see README
//     --block    ASTC block size (default: BLOCK below, chosen by --measure; see README)
//     --measure  render and print the PSNR and size per block size; write nothing in the level
//     --work     keep the intermediate files (level_<k>.f32, decoded PNGs) in this folder
// Developer tool, laptop only (macOS Chrome, python3 with numpy and Pillow, astcenc as
// tools/textures/encode_astc.py). The game never runs it.
//
// What is baked: what ALBEDO_PAINTED (src/render/terrain_view.js) gives before light and wear, in
// linear, by the game's own shader in headless Chrome (bake_ground_far.html), at TEXELS_PER_METRE,
// top-down, row 0 at the level's minZ. The camera-dependent parts of that albedo are the layers'
// mip choice, the contrast fade by metres per pixel and rock's side projection; the bake gives
// them the footprint of a game-camera pixel as wide as its texel (terrain_view.js
// bakeGradients), not its own. Because that footprint changes with the zoom, mip levels 0 to
// SHADER_LEVELS - 1 are each rendered at their own texel size (a box filter of level 0 would keep the close-up
// contrast in the far levels); the smaller ones are area averages. Each rendered texel is the mean
// of 2 x 2 shader samples. Not baked: light, the visibility bake, shadows, haze, standing water's
// reflection, wear: the far material draws them live (ALBEDO_FAR). The wet rim around standing
// water is albedo and is baked; the water mask itself is live.
//
// Colour: stored as sRGB ASTC (SRGB8_ALPHA8_ASTC): the GPU decodes to linear before filtering, as
// the ground layers do, so the filtering is the same as the full shader's; 8 bits in sRGB keep the
// darks finer than 8 bits in linear would. The encoder (encode_ground_far.py) converts linear to
// sRGB and reports any albedo above 1 (clipped).

import { spawn, spawnSync } from 'node:child_process';
import { register } from 'node:module';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DEFAULT_TEXEL = 0.125; // metres a texel at level 0 (--texel)
const SHADER_LEVELS = 6; // levels 0..5 (the texel size to 32 times it) by the shader, the rest averaged
const BLOCK = '6x6'; // chosen by --measure
const TILE = 512; // texels a side rendered at a time (twice that in samples)

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const block = flag('--block') ?? BLOCK;
const texel = Number(flag('--texel') ?? DEFAULT_TEXEL);
if (!(texel >= 0.02 && texel <= 1)) { console.error('--texel is metres a texel, 0.02 to 1'); process.exit(2); }
const TEXELS_PER_METRE = 1 / texel;
const sideArg = flag('--side');
if (sideArg !== null && !['0', '1'].includes(sideArg)) { console.error('--side is 0 or 1'); process.exit(2); }
const side = sideArg === null ? 0 : Number(sideArg);
const workArg = flag('--work');
const measure = args.includes('--measure') ? (args.splice(args.indexOf('--measure'), 1), true) : false;
const [name] = args;
if (!name || !/^[A-Za-z0-9_-]+$/.test(name) || !fs.existsSync(path.join(ROOT, 'levels', name, 'level.json'))) {
  console.error('usage: node tools/textures/bake_ground_far.mjs <level> [--side 0|1] [--texel 0.125] [--block 6x6] [--measure] [--work <dir>]');
  process.exit(2);
}
const work = workArg ? path.resolve(workArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-ground-far-'));
fs.mkdirSync(work, { recursive: true });

/** A static server of the repository on a free port, for the bake page only. */
async function serve() {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg' };
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return server;
}

/** Headless Chrome with the bake page open; {evaluate(expression), close()}. */
async function openPage(url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-bake-'));
  const chrome = spawn(CHROME, ['--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
  const exited = new Promise((r) => chrome.once('exit', r));
  const close = async () => { chrome.kill(); await Promise.race([exited, new Promise((r) => setTimeout(r, 5000))]); fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); };
  process.on('exit', () => { if (chrome.exitCode === null) chrome.kill(); });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let port = null;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ } }
  if (!port) throw new Error('Chrome did not start');
  let target;
  for (let i = 0; i < 50 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up */ } if (!target) await sleep(100); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', () => reject(new Error('no DevTools connection'))); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && ['warning', 'error'].includes(m.params.type)) console.error(`page ${m.params.type}: ${m.params.args.map((a) => a.value ?? a.description).join(' ')}`);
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
  await send('Page.enable');
  await send('Page.navigate', { url });
  for (let i = 0; i < 600; i++) { await sleep(100); if (await evaluate('!!window.bake')) break; }
  return { evaluate, close };
}

const server = await serve();
let page;
try {
  page = await openPage(`http://127.0.0.1:${server.address().port}/tools/textures/bake_ground_far.html?level=${name}&side=${side}`);
  const info = await page.evaluate('window.bake.then((b) => ({ frame: b.frame, maxTexture: b.maxTexture, yaw: b.yaw }))');
  const { minX, minZ, width, depth } = info.frame;
  const W = Math.round(width * TEXELS_PER_METRE), H = Math.round(depth * TEXELS_PER_METRE);
  console.log(`${name}${info.yaw ? ` side ${side} (yaw ${info.yaw.toFixed(4)})` : ''}: ${width} x ${depth} m, ${W} x ${H} texels (largest texture here ${info.maxTexture})`);
  const t0 = Date.now();
  for (let k = 0; k < SHADER_LEVELS; k++) {
    const w = Math.max(1, W >> k), h = Math.max(1, H >> k);
    const texelX = width / w, texelZ = depth / h, step = 2 ** k / TEXELS_PER_METRE;
    const image = Buffer.alloc(w * h * 12);
    for (let y = 0; y < h; y += TILE) {
      for (let x = 0; x < w; x += TILE) {
        const tw = Math.min(TILE, w - x), th = Math.min(TILE, h - y);
        const b64 = await page.evaluate(`window.bake.then((b) => b.tile(${JSON.stringify({ x, y, w: tw, h: th, texelX, texelZ, step })}))`);
        const part = Buffer.from(b64, 'base64');
        if (part.length !== tw * th * 12) throw new Error(`tile ${x},${y} of level ${k}: ${part.length} bytes`);
        for (let j = 0; j < th; j++) part.copy(image, ((y + j) * w + x) * 12, j * tw * 12, (j + 1) * tw * 12);
      }
    }
    fs.writeFileSync(path.join(work, `level_${k}.f32`), image);
    console.log(`level ${k}: ${w} x ${h}, ${step} m a pixel`);
  }
  const glError = await page.evaluate('window.bake.then((b) => b.glError())');
  if (glError) throw new Error(`GL error 0x${glError.toString(16)} while baking`);
  console.log(`rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const stem = side === 1 ? 'ground_far_1' : 'ground_far';
  const out = path.join(ROOT, 'levels', name, `${stem}.tktx`);
  const enc = spawnSync('python3', [path.join(ROOT, 'tools/textures/encode_ground_far.py'), work, String(W), String(H), String(SHADER_LEVELS),
    ...(measure ? ['--measure'] : ['--block', block, '--out', out])], { stdio: 'inherit' });
  if (enc.status !== 0) throw new Error('encode_ground_far.py failed');
  if (!measure) {
    register('../../tests/helpers/three_loader.mjs', import.meta.url);
    const { groundFarInputs } = await import('./ground_far_inputs.mjs');
    const [bx, by] = block.split('x').map(Number);
    const meta = { width: W, height: H, minX, minZ, texel: width / W, ...(Math.abs(depth / H - width / W) > 1e-9 ? { texelZ: depth / H } : {}), block: [bx, by], shaderLevels: SHADER_LEVELS, inputs: await groundFarInputs(ROOT, name), ...(info.yaw ? { side, yaw: info.yaw } : {}) };
    fs.writeFileSync(path.join(ROOT, 'levels', name, `${stem}.json`), JSON.stringify(meta, null, 1) + '\n');
    console.log(`levels/${name}/${stem}.tktx ${fs.statSync(out).size} bytes, levels/${name}/${stem}.json`);
  }
} finally {
  await page?.close();
  server.close();
  if (!workArg) fs.rmSync(work, { recursive: true, force: true });
}
process.exit(0);
