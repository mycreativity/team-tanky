#!/usr/bin/env node
// Headless screenshot of the page over the Chrome DevTools protocol (Node only, no packages).
//   node tools/screenshot.mjs "<query>" <out.png> [width,height] [--time] [--eval "<js>"] [--scale n] [--phone] [--profile dir] [--ua "<string>"] [--init "<js>"]
// Usually through tools/screenshot.sh, which has the same arguments.
//
// Why not `chrome --screenshot --virtual-time-budget`: virtual time runs ahead while the page
// waits for off-thread work (the ground textures are decoded with createImageBitmap), so
// the budget ran out before the first frame however large it was. Here the page runs in real
// time: the script waits until <html data-state="ready|error"> (set by main.js after
// everything is loaded and the first frame is drawn), lets two more frames pass, and then
// takes the picture. Console warnings and errors of the page go to stderr.
//
// --eval "<js>"  run this (awaited) after ready, print its JSON result, then take the picture
// --time         time 5 x 60 renders (gl.finish by a 1-pixel read-back; needs ?debug for
//                window.wolfram) and print the median ms per render
// --scale <n>    device pixel ratio of the emulated screen (default 1)
// --full         the whole page, however long (a page that scrolls, such as ?kit)
// --phone        emulate a phone in landscape: 844 x 390 CSS px (unless a size is given), device
//                pixel ratio 3 (unless --scale), mobile viewport, touch and a coarse pointer
// --profile <dir> use (and keep) this Chrome profile folder, so localStorage survives between
//                runs (default: a fresh temporary profile, removed afterwards)
// --ua "<string>" present this user agent (Emulation.setUserAgentOverride), e.g. an Android or iPhone one
// Needs Node 22 or later (global fetch and WebSocket) and the web server on port 8080 (PORT=<n> for another)
// (python3 -m http.server 8080 --bind 127.0.0.1).
// Writes to shots/<out.png> (git-ignored) unless <out.png> is an absolute path. A name ending in
// .jpg or .jpeg is written as a JPEG (quality 82), anything else as a PNG.

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TIMEOUT_MS = Number(process.env.TIMEOUT ?? 90000);
const ATTEMPTS = 3;

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); if (i < 0) return null; const v = args[i + 1]; args.splice(i, 2); return v; };
const evalCode = flag('--eval');
const scaleArg = flag('--scale');
const profileArg = flag('--profile');
const uaArg = flag('--ua');
const initArg = flag('--init'); // js run in every document before its own scripts (Page.addScriptToEvaluateOnNewDocument)
const boolFlag = (name) => { const i = args.indexOf(name); if (i < 0) return false; args.splice(i, 1); return true; };
const time = boolFlag('--time');
const phone = boolFlag('--phone');
const full = boolFlag('--full'); // the whole page, not only the window (a page that scrolls: ?kit)
const scale = Number(scaleArg ?? (phone ? 3 : 1));
const [query, out, size = phone ? '844,390' : '1600,900'] = args;
if (query === undefined || !out) {
  console.error('usage: node tools/screenshot.mjs "<query>" <out.png> [width,height] [--time] [--eval "<js>"] [--scale n] [--phone] [--profile dir] [--ua "<string>"]');
  process.exit(2);
}
const [width, height] = size.split(',').map(Number);
const file = path.isAbsolute(out) ? out : path.join(ROOT, 'shots', path.basename(out));
fs.mkdirSync(path.dirname(file), { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = profileArg ? path.resolve(profileArg) : fs.mkdtempSync(path.join(os.tmpdir(), 'wolfram-shot-'));
if (profileArg) {
  fs.mkdirSync(profile, { recursive: true });
  fs.rmSync(path.join(profile, 'DevToolsActivePort'), { force: true }); // a stale one would point at a dead Chrome
}
// Port 0: Chrome picks a free debugging port and writes it to DevToolsActivePort in its
// profile, so parallel runs never meet each other's page.
const chrome = spawn(CHROME, [
  '--headless=new', '--mute-audio', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars',
  '--enable-unsafe-swiftshader', '--no-first-run', `--window-size=${width},${height}`, 'about:blank',
], { stdio: 'ignore' });
const chromeExited = new Promise((r) => chrome.once('exit', r));

// Chrome never outlives this script, and its profile is removed once Chrome has exited.
let cleaned = false;
function killChrome() {
  if (chrome.exitCode === null && !chrome.killed) chrome.kill();
}
process.on('exit', killChrome);
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  killChrome();
  await Promise.race([chromeExited, sleep(5000)]);
  if (!profileArg) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  else { try { fs.rmSync(path.join(profile, 'DevToolsActivePort')); } catch { /* gone already */ } }
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });

let ws;
async function run() {
  let port = null;
  for (let i = 0; i < 100 && !port; i++) {
    await sleep(100);
    try { port = Number(fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]); } catch { /* not yet */ }
  }
  if (!port) throw new Error('Chrome did not start');
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* not up yet */ }
    if (!target) await sleep(100);
  }
  if (!target) throw new Error('Chrome has no page to drive');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', () => reject(new Error('no DevTools connection'))); });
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
  const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }))?.result?.value;

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: scale, mobile: phone,
    ...(phone ? { screenWidth: width, screenHeight: height, screenOrientation: { type: 'landscapePrimary', angle: 90 } } : {}),
  });
  if (uaArg) await send('Emulation.setUserAgentOverride', { userAgent: uaArg });
  if (initArg) await send('Page.addScriptToEvaluateOnNewDocument', { source: initArg });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); // also (pointer: coarse)
  // A busy dev server sometimes drops a connection; when that hits one of the page's
  // modules the page never starts. So the page is loaded again (ATTEMPTS in all) when it
  // has not reported a state within its share of the time.
  let state = '';
  for (let attempt = 1; attempt <= ATTEMPTS && !state; attempt++) {
    if (attempt > 1) console.error(`attempt ${attempt}: the page did not report ready, loading it again`);
    await send('Page.navigate', { url: `http://localhost:${process.env.PORT ?? 8080}/?${query}` });
    const t0 = Date.now();
    while (!state && Date.now() - t0 < TIMEOUT_MS / ATTEMPTS) {
      await sleep(150);
      state = (await evaluate('document.documentElement.dataset.state || ""')) || '';
    }
  }
  // Two more frames, so what was drawn is also on screen.
  await evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))');
  if (evalCode) console.log('eval:', JSON.stringify(await evaluate(evalCode)));
  if (time) {
    console.log('ms per render:', await evaluate(`(() => { const t = window.wolfram; if (!t) return 'needs ?debug';
      const gl = t.renderer.getContext(), px = new Uint8Array(4);
      const one = () => { t.renderer.render(t.scene, t.camera); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
      for (let i = 0; i < 20; i++) one();
      const runs = [];
      for (let k = 0; k < 5; k++) { const s = performance.now(); for (let i = 0; i < 60; i++) one(); runs.push((performance.now() - s) / 60); }
      runs.sort((a, b) => a - b);
      return runs[2].toFixed(2) + ' (median of 5 x 60, ' + gl.drawingBufferWidth + ' x ' + gl.drawingBufferHeight + ')'; })()`));
  }
  let clip;
  if (full) {
    const h = await evaluate('Math.ceil(document.documentElement.scrollHeight)');
    clip = { x: 0, y: 0, width, height: h, scale: 1 };
  }
  const jpeg = /\.jpe?g$/i.test(file); // a .jpg name: a JPEG at quality 82 (the island cards' pictures, report shots)
  const shot = await send('Page.captureScreenshot', { format: jpeg ? 'jpeg' : 'png', ...(jpeg ? { quality: 82 } : {}), ...(clip ? { clip, captureBeyondViewport: true } : {}) });
  if (!shot?.data) throw new Error('no screenshot data');
  fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
  if (!state) { console.error(`${file} (warning: the page never reported ready)`); return 1; }
  console.log(file);
  return 0;
}

let code = 1;
const deadline = setTimeout(() => { console.error(`${file} (warning: no answer within ${TIMEOUT_MS + 15000} ms)`); cleanup().then(() => process.exit(1)); }, TIMEOUT_MS + 15000);
try {
  code = await run();
} catch (err) {
  console.error(`screenshot failed: ${err.message || err}`);
} finally {
  clearTimeout(deadline);
  try { ws?.close(); } catch { /* closing anyway */ }
  await cleanup();
}
process.exit(code);
