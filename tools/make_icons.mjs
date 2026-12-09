#!/usr/bin/env node
// Renders the app icons in assets/icons/ from the brand's mark (art/brand/mark.svg), with
// headless Chrome over the DevTools protocol (Node only, no packages), as screenshot.mjs does.
//   node tools/make_icons.mjs            write the files
//   CHROME=<path> node tools/make_icons.mjs   use another Chrome binary
//   node tools/make_icons.mjs --check    write nothing; exit 1 when a file on disk differs
// Files:
//   icon.svg                the mark itself (the SVG favicon and the manifest's "any" icon)
//   favicon-32.png          32 px fallback for browsers without SVG icons
//   apple-touch-icon.png    180 px, opaque square (iOS rounds the corners itself)
//   icon-192.png, icon-512.png   the mark on its rounded black tile, transparent corners
//   icon-maskable-512.png   full-bleed black square, the mark scaled to sit inside the
//                           maskable safe zone (a circle of 40 % of the side, from the centre)
// The mark is 180 x 180 units; its drawing reaches 93 units from the point (90, 96) at the
// farthest (the underline's left end), so scale 2.1 on 512 px puts everything within
// 195 px of the centre, inside the 204.8 px safe radius.

import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Same default path as tools/screenshot.mjs (macOS); CHROME=<path> overrides it.
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'assets', 'icons');
const check = process.argv.includes('--check');

const markSvg = fs.readFileSync(path.join(ROOT, 'art', 'brand', 'mark.svg'), 'utf8');
const TILE = '<rect width="180" height="180" rx="40" fill="#0d0e11"/>';
if (!markSvg.includes(TILE)) throw new Error('art/brand/mark.svg no longer starts with the expected tile');
const inner = markSvg.slice(markSvg.indexOf('<defs>'), markSvg.lastIndexOf('</svg>')).replace(TILE, '@@TILE@@').replace(/<title>.*?<\/title>/s, '');
// The inner content is "<defs>..</defs>@@TILE@@ rest": the tile stays outside the transformed group.
function variant(tile, transform) {
  const defsEnd = inner.indexOf('</defs>') + 7;
  const defs = inner.slice(0, defsEnd);
  const rest = inner.slice(defsEnd).replace('@@TILE@@', '');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180" width="100%" height="100%">${defs}${tile}${transform ? `<g transform="${transform}">${rest}</g>` : rest}</svg>`;
}
const FLAT = '<rect width="180" height="180" fill="#0d0e11"/>';
// scale 2.1 / 512 * 180 = 0.73828 in viewBox units, centred on (90, 96) -> (90, 90)
const S = (2.1 * 180) / 512;
const MASK_T = `translate(90 90) scale(${S.toFixed(5)}) translate(-90 -96)`;
const jobs = [
  { file: 'favicon-32.png', size: 32, html: variant(TILE) },
  { file: 'apple-touch-icon.png', size: 180, html: variant(FLAT) },
  { file: 'icon-192.png', size: 192, html: variant(TILE) },
  { file: 'icon-512.png', size: 512, html: variant(TILE) },
  { file: 'icon-maskable-512.png', size: 512, html: variant(FLAT, MASK_T) },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tanky-icons-'));
const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const exited = new Promise((r) => chrome.once('exit', r));
let ws;
async function cleanup() {
  try { ws?.close(); } catch { /* closing anyway */ }
  if (chrome.exitCode === null) chrome.kill();
  await Promise.race([exited, sleep(5000)]);
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

async function main() {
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
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.addEventListener('open', resolve); ws.addEventListener('error', () => reject(new Error('no DevTools connection'))); });
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    pending.set(i, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  await send('Page.enable');
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });

  const files = new Map([['icon.svg', Buffer.from(markSvg)]]);
  for (const { file, size, html } of jobs) {
    await send('Emulation.setDeviceMetricsOverride', { width: size, height: size, deviceScaleFactor: 1, mobile: false });
    const page = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;width:${size}px;height:${size}px;background:transparent;overflow:hidden}</style>${html}`;
    await send('Page.navigate', { url: `data:text/html;base64,${Buffer.from(page).toString('base64')}` });
    await sleep(300);
    const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: size, height: size, scale: 1 } });
    files.set(file, Buffer.from(shot.data, 'base64'));
  }

  let differs = 0;
  for (const [file, body] of files) {
    const dest = path.join(OUT, file);
    const sha = crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
    if (check) {
      const same = fs.existsSync(dest) && fs.readFileSync(dest).equals(body);
      if (!same) differs++;
      console.log(`${same ? 'same   ' : 'DIFFERS'} ${file} ${sha}`);
    } else {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(dest, body);
      console.log(`wrote ${file} ${body.length} bytes ${sha}`);
    }
  }
  return differs ? 1 : 0;
}

let code = 1;
try { code = await main(); } catch (err) { console.error(`make_icons failed: ${err.message || err}`); } finally { await cleanup(); }
process.exit(code);
