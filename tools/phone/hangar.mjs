#!/usr/bin/env node
// Time the hangar (the hub, a unit's page, the full screen) on an Android phone at the USB cable, before and after a change (#405).
//
//   node tools/phone/hangar.mjs [--before origin/main] [--screens J03b,J04e,J04o] [--presets low,medium] [--seconds 3]
//        [--devtools 9333]
//
// The phone: USB debugging on, unlocked, Chrome installed, held in landscape. The script does the rest over adb: Chrome opens
// the pages of this checkout, and with --before those of that git revision too, through the cable (no Wi-Fi, no firewall). Each
// page is a made-up state (src/journey/debug/states.js), so no game server is needed. --devtools: a browser that listens there
// already, without adb, to try the script on the laptop: those numbers are not a phone's.
//
// Per page: `frame` the median and the worst tenth, in ms, of one drawn frame with the wait for the graphics chip (the camera
// turns a degree a frame, as under a finger); `every` the median and the worst tenth of the time between frames while the picture
// runs freely (33 ms is the floor of rule 12: 30 a second); the calls and triangles of the last frame; the canvas.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values: o } = parseArgs({ options: { before: { type: 'string' }, screens: { type: 'string', default: 'J03b,J04e,J04o' }, presets: { type: 'string', default: 'low,medium' }, seconds: { type: 'string', default: '3' }, devtools: { type: 'string' } } });
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.glb': 'model/gltf-binary', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm' };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const adb = (...a) => execFileSync('adb', a, { encoding: 'utf8' }).trim();

/** The files of this checkout, or of the git revision `rev`, on a port of this computer only. */
async function serve(rev) {
  const read = rev
    ? (file, done) => execFile('git', ['show', `${rev}:${file}`], { cwd: ROOT, encoding: 'buffer', maxBuffer: 1 << 28 }, done)
    : (file, done) => fs.readFile(path.join(ROOT, file), done);
  const server = http.createServer((req, res) => {
    const file = path.posix.normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^\/+/, '') || 'index.html';
    if (file.split('/').some((part) => part.startsWith('.'))) { res.writeHead(403).end(); return; }
    read(file, (err, bytes) => (err ? res.writeHead(404).end() : res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }).end(bytes)));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return { port: server.address().port, close: () => { server.close(); server.closeAllConnections(); } };
}

const inPage = (ms) => `(async () => {
  const { stage } = window.wolframJourney, canvas = [...document.querySelectorAll('canvas')].find((c) => c.getContext('webgl2')), gl = canvas.getContext('webgl2');
  const px = new Uint8Array(4), pick = (list, part) => { const s = [...list].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(s.length * part))].toFixed(1); };
  let calls = 0, tris = 0;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
    const real = gl[name].bind(gl), at = name.startsWith('drawElements') ? 1 : 2;
    gl[name] = (...a) => { calls++; if (a[0] === gl.TRIANGLES) tris += a[at] / 3 * (name.endsWith('Instanced') ? a.at(-1) : 1); return real(...a); };
  }
  const wait = () => { const at = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, at); };
  const look = (deg) => (stage.look ? stage.look({ az: deg }) : stage.setAngle(deg));
  const ask = window.requestAnimationFrame.bind(window);
  const run = (ms, chip) => new Promise((done) => { // every callback of the page is timed; the ones that draw count
    const cost = [], every = []; let last = 0, turn = 0, drawn = null; const from = performance.now();
    window.requestAnimationFrame = (fn) => ask((now) => {
      if (chip) wait();
      calls = tris = 0; const t = performance.now(); fn(now);
      if (!calls) return;
      if (chip) wait();
      cost.push(performance.now() - t); if (last) every.push(now - last); last = now; drawn = { calls, tris };
    });
    const turnOn = () => { if (performance.now() - from > ms) { window.requestAnimationFrame = ask; done({ cost, every, ...drawn }); return; } look(turn = (turn + 1) % 360); ask(turnOn); };
    ask(turnOn);
  });
  await run(500, true);
  const a = await run(${ms}, true), b = await run(${ms}, false);
  if (!a.cost.length || !b.every.length) return null;
  return { frame: [pick(a.cost, .5), pick(a.cost, .9)], every: [pick(b.every, .5), pick(b.every, .9)], calls: a.calls, triangles: Math.round(a.tris), canvas: canvas.width + ' x ' + canvas.height };
})()`;

const servers = [['after', await serve(null)]];
if (o.before) servers.unshift(['before', await serve(o.before)]);
const devtools = Number(o.devtools ?? 9333), undo = [];
let ws = null;
try {
  if (!o.devtools) {
    const phones = adb('devices').split('\n').slice(1).filter((l) => /\tdevice$/.test(l));
    if (phones.length !== 1) throw new Error(`${phones.length} phones that adb may use: attach one, unlock it and allow USB debugging`);
    for (const [, s] of servers) { adb('reverse', `tcp:${s.port}`, `tcp:${s.port}`); undo.push(['reverse', '--remove', `tcp:${s.port}`]); }
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', `http://localhost:${servers[0][1].port}/README.md`, 'com.android.chrome');
    await sleep(3000);
    adb('forward', `tcp:${devtools}`, 'localabstract:chrome_devtools_remote'); undo.push(['forward', '--remove', `tcp:${devtools}`]);
    console.log(`phone: ${adb('shell', 'getprop', 'ro.product.model')}, Android ${adb('shell', 'getprop', 'ro.build.version.release')}`);
  }
  const tab = await (await fetch(`http://localhost:${devtools}/json/new?about:blank`, { method: 'PUT' })).json(); // a tab of its own: the owner's stay as they are
  ws = new WebSocket(tab.webSocketDebuggerUrl.replace(/\/\/[^/]*/, `//localhost:${devtools}`));
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('no DevTools')); });
  let id = 0; const asked = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); asked.get(m.id)?.(m); asked.delete(m.id); };
  const send = (method, params = {}) => new Promise((ok) => { asked.set(++id, ok); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => { const { result: r } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'the page threw'); return r?.result?.value; };
  await send('Page.enable'); await send('Page.bringToFront');
  if (o.devtools) await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 3, mobile: true });
  for (const preset of o.presets.split(',')) for (const screen of o.screens.split(',')) for (const [name, s] of servers) {
    const row = `${name.padEnd(6)} ${preset.padEnd(6)} ${screen}`;
    const states = await (await fetch(`http://localhost:${s.port}/src/journey/debug/states.js`)).text();
    if (!new RegExp(`\\b${screen}\\b`).test(states)) { console.log(`${row}  this version has no such screen`); continue; }
    await send('Page.navigate', { url: `http://localhost:${s.port}/?journey=1&screen=${screen}&preset=${preset}&debug` });
    let ready = false;
    for (let i = 0; i < 80 && !ready; i++) { await sleep(500); ready = await ev(`!!(window.wolframJourney?.stage?.kind && !wolframJourney.stage.busy && [...document.querySelectorAll('canvas')].some((c) => c.getContext('webgl2')))`).catch(() => false); }
    if (!ready) { console.log(`${row}  the hangar was not there after 40 s`); continue; }
    await sleep(2000); // the finer model, the hall's pictures, the camera's glide
    const r = await ev(inPage(Number(o.seconds) * 500));
    if (!r) { console.log(`${row}  nothing was drawn`); continue; }
    console.log(`${row}  frame ${r.frame.join(' / ')} ms  every ${r.every.join(' / ')} ms  ${r.calls} calls  ${r.triangles} triangles  ${r.canvas}`);
  }
  await fetch(`http://localhost:${devtools}/json/close/${tab.id}`).catch(() => {});
} catch (err) { console.error(err.message); process.exitCode = 1; } finally {
  ws?.close();
  for (const a of undo) try { adb(...a); } catch { /* the phone is gone already */ }
  for (const [, s] of servers) s.close();
}
